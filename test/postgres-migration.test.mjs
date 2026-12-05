import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,realpath} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import net from 'node:net';
import pg from 'pg';
import {PGlite} from '@electric-sql/pglite';
import {createLocalDatabase} from '../src/local-db.mjs';
import {nativeCluster,projectRoot} from '../scripts/native-db.mjs';
import {migrateSchema,importSnapshot} from '../scripts/postgres-local.mjs';
test('PGlite migration preserves records, refuses overwrite and survives native restart',{timeout:90000},async()=>{
  const base=join(projectRoot,'local-data');await mkdir(base,{recursive:true});const root=await mkdtemp(join(base,'migration-test-'));
  let cluster,client,source;
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  try{
    const db=await createLocalDatabase(join(root,'source'));await db.close();source=new PGlite(join(root,'source'));
    const id=randomUUID();await source.query('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[id,'migration@example.test','synthetic-hash','迁移 Test']);
    await source.query('INSERT INTO auth_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval \'1 day\')',[randomUUID(),id,randomUUID(),'synthetic']);
    await source.close();source=null;
    cluster=await nativeCluster(join(root,'target'),port,'migration_test');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();await migrateSchema(client);await cluster.provisionRoles();
    const counts=await importSnapshot(client,join(root,'source'));assert.equal(counts.users,1);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM auth_sessions')).rows[0].n,0);
    assert.equal((await client.query('SELECT display_name FROM users')).rows[0].display_name,'迁移 Test');
    await assert.rejects(()=>importSnapshot(client,join(root,'source')),/empty target/);
    await client.end();client=null;await cluster.stop();cluster=null;
    cluster=await nativeCluster(join(root,'target'),port,'migration_test');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();await migrateSchema(client);
    assert.equal((await client.query('SELECT id FROM users')).rows[0].id,id);
    console.log('PASS: copied data, revoked sessions, overwrite protection and restart persistence.');
  }finally{
    if(source)await source.close();if(client)await client.end();if(cluster)await cluster.stop();
    const actual=await realpath(root),allowed=await realpath(base);if(!actual.startsWith(allowed+sep)||!actual.includes('migration-test-'))throw new Error('Unsafe cleanup path');await rm(actual,{recursive:true,force:true});
  }
});

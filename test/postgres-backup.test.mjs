import {shutdownWithBackup} from '../scripts/shutdown-backup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm,realpath} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import net from 'node:net';
import pg from 'pg';
import {projectRoot,nativeCluster} from '../scripts/native-db.mjs';
import {migrateSchema} from '../scripts/postgres-local.mjs';
import {createPostgresBackup,verifyPostgresBackup,restorePostgresBackup,usePostgresDirectory} from '../scripts/postgres-backup.mjs';
import {activeHome} from '../scripts/postgres-paths.mjs';
import {lockLocalData} from '../src/local-data-lock.mjs';

test('offline PostgreSQL backup and isolated restore',{timeout:120000},async t=>{
  const base=join(projectRoot,'local-data');await mkdir(base,{recursive:true});const root=await mkdtemp(join(base,'backup-test-'));
  const source=join(root,'source'),backup=join(root,'snapshot'),restored=join(root,'restored');let cluster,client;
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  try{
    cluster=await nativeCluster(source,port,'preorder_tracker');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();await migrateSchema(client);await cluster.provisionRoles();
    const user=randomUUID();await client.query('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[user,'backup@example.test','synthetic-hash','Backup Test']);
    await client.query('INSERT INTO auth_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval \'1 day\')',[randomUUID(),user,randomUUID(),'synthetic']);
    await client.query('INSERT INTO password_reset_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval \'1 day\')',[randomUUID(),user,'synthetic-reset']);
    await mkdir(join(source,'private-attachments/empty'),{recursive:true});await writeFile(join(source,'private-attachments/proof'),'synthetic attachment');
    await t.test('running database is refused',()=>assert.rejects(()=>createPostgresBackup(source,backup),/running|shutdown/));
    await client.end();client=null;await cluster.stop();cluster=null;
    await t.test('runtime lock is respected',async()=>{const unlock=await lockLocalData(join(source,'runtime'));try{await assert.rejects(()=>createPostgresBackup(source,backup),/in use/);}finally{await unlock();}});
    await t.test('clean backup includes database and attachment inventory',async()=>{await createPostgresBackup(source,backup);const m=await verifyPostgresBackup(backup);assert.ok(m.files.some(f=>f.path==='credentials.json'));assert.ok(m.directories.includes('private-attachments/empty'));});
    await t.test('shutdown auto-backup creates and verifies a separate complete snapshot',async()=>{
      const result=await shutdownWithBackup({source,backupRoot:join(root,'automatic'),enabled:true,close:async()=>{assert.equal(cluster,null);},log:()=>{}});
      const m=await verifyPostgresBackup(result.directory);assert.ok(m.files.some(f=>f.path==='private-attachments/proof'));assert.ok(result.files>0);
    });
    await t.test('existing backup cannot be overwritten',()=>assert.rejects(()=>createPostgresBackup(source,backup),/exist/i));
    await t.test('tampered attachment is refused',async()=>{const p=join(backup,'private-attachments/proof');await writeFile(p,'tampered');await assert.rejects(()=>verifyPostgresBackup(backup),/integrity/);await writeFile(p,'synthetic attachment');});
    await t.test('unsafe manifest paths are refused',async()=>{const p=join(backup,'manifest.json'),original=await readFile(p,'utf8'),m=JSON.parse(original);m.files[0].path='../escape';await writeFile(p,JSON.stringify(m));try{await assert.rejects(()=>restorePostgresBackup(backup,restored),/manifest/);}finally{await writeFile(p,original);}});
    await t.test('restore preserves data and attachments but invalidates sessions',async()=>{
      await restorePostgresBackup(backup,restored);
      assert.equal(await readFile(join(restored,'private-attachments/proof'),'utf8'),'synthetic attachment');
      const original=JSON.parse(await readFile(join(source,'credentials.json'),'utf8')),copy=JSON.parse(await readFile(join(restored,'credentials.json'),'utf8'));assert.notEqual(original.secret,copy.secret);
      cluster=await nativeCluster(restored,port,'preorder_tracker');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();
      assert.equal((await client.query('SELECT id FROM users')).rows[0].id,user);
      assert.equal((await client.query('SELECT count(*)::int AS n FROM auth_sessions WHERE revoked_at IS NULL')).rows[0].n,0);
      assert.equal((await client.query('SELECT count(*)::int AS n FROM password_reset_tokens WHERE used_at IS NULL')).rows[0].n,0);
      await client.end();client=null;await cluster.stop();cluster=null;
      await verifyPostgresBackup(backup);
    });
    await t.test('existing restore target cannot be overwritten',()=>assert.rejects(()=>restorePostgresBackup(backup,restored),/exist/i));
    await t.test('explicit activation and rollback select only stopped verified directories',async()=>{
      const selection=join(root,'selection.json'),gate=join(root,'selection');await writeFile(selection,JSON.stringify({directory:source}));await writeFile(join(source,'migration-report.json'),'{}');
      const unlock=await lockLocalData(join(source,'runtime'));try{await assert.rejects(()=>usePostgresDirectory(restored,selection,gate),/in use/);}finally{await unlock();}
      assert.equal(await activeHome(selection),await realpath(source));
      await usePostgresDirectory(restored,selection,gate);assert.equal(await activeHome(selection),await realpath(restored));
      await usePostgresDirectory(source,selection,gate);assert.equal(await activeHome(selection),await realpath(source));
    });
    await t.test('original database remains unchanged',async()=>{cluster=await nativeCluster(source,port,'preorder_tracker');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();assert.equal((await client.query('SELECT count(*)::int AS n FROM auth_sessions WHERE revoked_at IS NULL')).rows[0].n,1);});
  }finally{
    if(client)await client.end();if(cluster)await cluster.stop();
    const actual=await realpath(root),allowed=await realpath(base);if(!actual.startsWith(allowed+sep)||!actual.includes('backup-test-'))throw new Error('Unsafe cleanup path');await rm(actual,{recursive:true,force:true});
  }
});

test('retained 18.4 backup restores and upgrades without replacing its source',{timeout:90000},async()=>{
  const base=join(projectRoot,'local-data');const root=await mkdtemp(join(base,'backup-test-legacy-'));const source=join(root,'source'),backup=join(root,'backup'),restored=join(root,'restored');let cluster,client;
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  try{
    cluster=await nativeCluster(source,port,'preorder_tracker','postgres (PostgreSQL) 18.4');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();await migrateSchema(client);await cluster.provisionRoles();
    const id=randomUUID();await client.query('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[id,'legacy-backup@example.test','synthetic','Legacy']);await client.end();client=null;await cluster.stop();cluster=null;
    await createPostgresBackup(source,backup,'postgres (PostgreSQL) 18.4');await verifyPostgresBackup(backup);await restorePostgresBackup(backup,restored);
    cluster=await nativeCluster(restored,port,'preorder_tracker');client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();assert.match((await client.query('select version()')).rows[0].version,/18\.7/);assert.equal((await client.query('select id from users')).rows[0].id,id);
  }finally{if(client)await client.end();if(cluster)await cluster.stop();const actual=await realpath(root),allowed=await realpath(base);if(!actual.startsWith(allowed+sep)||!actual.includes('backup-test-legacy-'))throw new Error('Unsafe cleanup');await rm(actual,{recursive:true,force:true});}
});

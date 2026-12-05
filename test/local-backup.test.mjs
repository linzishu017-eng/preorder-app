import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir,mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { resolve,join,sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createLocalDatabase } from '../src/local-db.mjs';
import { createBackup,restoreBackup } from '../scripts/local-backup.mjs';
import { startLocalApi } from '../scripts/dev-local.mjs';

test('offline backup restores records and files without restoring sessions',async t=>{
  const allowed=resolve('local-data');await mkdir(allowed,{recursive:true});
  const root=await mkdtemp(join(allowed,'backup-test-')),source=join(root,'source'),backup=join(root,'backup'),restored=join(root,'restored');
  let db;const user=randomUUID(),product=randomUUID(),session=randomUUID(),reset=randomUUID();
  try {
    db=await createLocalDatabase(join(source,'database'));
    await db.auth(async tx=>{
      await tx.query('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[user,'backup@example.test','synthetic-hash','Backup fixture']);
      await tx.query('INSERT INTO auth_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval \'1 day\')',[session,user,randomUUID(),'synthetic-session-hash']);
      await tx.query('INSERT INTO password_reset_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval \'1 day\')',[reset,user,'synthetic-reset-hash']);
    });
    await db.business(user,tx=>tx.query('INSERT INTO products(id,user_id,name,updated_at) VALUES($1,$2,$3,now())',[product,user,'Restored product']));
    await mkdir(join(source,'private-attachments'));await writeFile(join(source,'private-attachments','fixture-file'),'synthetic attachment');
    await writeFile(join(source,'auth-secret'),'synthetic-secret-not-for-backup');
    await t.test('running database blocks backups and a second writer',async()=>{
      await assert.rejects(()=>createBackup(source,backup),/in use/);
      await assert.rejects(()=>createLocalDatabase(join(source,'database')),/in use/);
    });
    await db.close();db=null;
    await createBackup(source,backup);
    await t.test('never overwrites existing destinations',async()=>{
      await assert.rejects(()=>createBackup(source,backup),{code:'EEXIST'});
      await assert.rejects(()=>restoreBackup(backup,source),{code:'EEXIST'});
    });
    await restoreBackup(backup,restored);
    await t.test('restored database and attachments are usable and credentials are not copied',async()=>{
      db=await createLocalDatabase(join(restored,'database'));
      assert.equal((await db.business(user,tx=>tx.one('SELECT name FROM products WHERE id=$1',[product]))).name,'Restored product');
      assert.ok((await db.auth(tx=>tx.one('SELECT revoked_at FROM auth_sessions WHERE id=$1',[session]))).revoked_at);
      assert.ok((await db.auth(tx=>tx.one('SELECT used_at FROM password_reset_tokens WHERE id=$1',[reset]))).used_at);
      assert.equal(await readFile(join(restored,'private-attachments','fixture-file'),'utf8'),'synthetic attachment');
      await assert.rejects(()=>readFile(join(backup,'auth-secret')),{code:'ENOENT'});
      await db.close();db=null;
    });
    await t.test('corrupt files fail integrity validation',async()=>{
      await writeFile(join(backup,'private-attachments','fixture-file'),'corrupted');
      await assert.rejects(()=>restoreBackup(backup,join(root,'corrupt-restore')),/integrity/);
    });
    await t.test('restored workspace starts using the local API entry point',async()=>{
      const previousDir=process.env.LOCAL_DATA_DIR,previousPort=process.env.PORT;
      let close;
      try {
        process.env.LOCAL_DATA_DIR=restored;process.env.PORT='0';
        close=await startLocalApi();
        assert.ok((await readFile(join(restored,'auth-secret'),'utf8')).length>32);
      }finally {
        if(close)await close();
        if(previousDir===undefined)delete process.env.LOCAL_DATA_DIR;else process.env.LOCAL_DATA_DIR=previousDir;
        if(previousPort===undefined)delete process.env.PORT;else process.env.PORT=previousPort;
      }
    });
    await t.test('manifest traversal is rejected',async()=>{
      const manifest=JSON.parse(await readFile(join(backup,'manifest.json'),'utf8'));manifest.files[0].path='database/../../escape';
      await writeFile(join(backup,'manifest.json'),JSON.stringify(manifest));
      await assert.rejects(()=>restoreBackup(backup,join(root,'unsafe-restore')),/Unsafe/);
    });
  }finally {
    if(db)await db.close();
    const actual=realpathSync(root),base=realpathSync(allowed);
    if(!actual.startsWith(base+sep)||!actual.includes('backup-test-'))throw new Error('Refusing unsafe test cleanup.');
    await rm(actual,{recursive:true,force:true});
  }
});

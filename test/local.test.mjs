import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir,mkdtemp,rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { resolve,sep } from 'node:path';
import { createLocalDatabase } from '../src/local-db.mjs';

test('local development data survives restart and migrations do not rerun',async()=>{
  const root=resolve('local-data');await mkdir(root,{recursive:true});const directory=await mkdtemp(resolve(root,'persistence-test-'));
  let db;
  try {
    db=await createLocalDatabase(directory);const id=randomUUID();
    await db.auth(tx=>tx.query('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[id,'persistence@example.test','test-only-hash','Persistent User']));
    await db.close();db=await createLocalDatabase(directory);
    assert.equal((await db.auth(tx=>tx.one('SELECT display_name FROM users WHERE id=$1',[id]))).display_name,'Persistent User');
    await assert.rejects(()=>db.business(randomUUID(),tx=>tx.rows('SELECT id FROM users')),error=>error.code==='SESSION_EXPIRED');
    const otherId=randomUUID();
    await db.auth(tx=>tx.query('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[otherId,'other-persistence@example.test','test-only-hash','Other User']));
    assert.deepEqual(await db.business(otherId,tx=>tx.rows('SELECT id FROM users')),[{id:otherId}]);
  }finally {
    // Node's native async realpath can return EPERM in the Windows sandbox.
    // The JS implementation still resolves symlinks before validating cleanup.
    if(db)await db.close();const target=realpathSync(directory),allowed=realpathSync(root);
    if(!target.startsWith(allowed+sep)||!target.includes('persistence-test-'))throw new Error('Refusing cleanup outside test directory.');
    await rm(target,{recursive:true,force:true});
  }
});

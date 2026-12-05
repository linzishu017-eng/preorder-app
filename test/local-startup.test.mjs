import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {mkdir,mkdtemp,writeFile,rm,access} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';
import {startLocalApi} from '../scripts/dev-local.mjs';

test('local startup failures release the database lease and allow retry',async t=>{
  const allowed=resolve('local-data');await mkdir(allowed,{recursive:true});
  const root=await mkdtemp(join(allowed,'startup-test-'));
  const prior={dir:process.env.LOCAL_DATA_DIR,port:process.env.PORT};
  let blocker,close;
  try {
    process.env.LOCAL_DATA_DIR=root;process.env.PORT='0';
    await writeFile(join(root,'private-attachments'),'Synthetic invalid storage path');
    await t.test('storage initialization failure releases the lock',async()=>{
      await assert.rejects(()=>startLocalApi());
      await assert.rejects(()=>access(join(root,'database.lock')),{code:'ENOENT'});
    });
    await rm(join(root,'private-attachments'));
    blocker=net.createServer();await new Promise((done,reject)=>{blocker.once('error',reject);blocker.listen(0,'localhost',done);});
    process.env.PORT=String(blocker.address().port);
    await t.test('port collision releases the lock before returning',async()=>{
      await assert.rejects(()=>startLocalApi(),{code:'EADDRINUSE'});
      await assert.rejects(()=>access(join(root,'database.lock')),{code:'ENOENT'});
    });
    await new Promise(done=>blocker.close(done));blocker=null;
    process.env.PORT='0';
    await t.test('retry starts successfully and close is idempotent',async()=>{
      close=await startLocalApi();await Promise.all([close(),close()]);close=null;
      await assert.rejects(()=>access(join(root,'database.lock')),{code:'ENOENT'});
    });
  }finally {
    if(close)await close();if(blocker)await new Promise(done=>blocker.close(done));
    if(prior.dir===undefined)delete process.env.LOCAL_DATA_DIR;else process.env.LOCAL_DATA_DIR=prior.dir;
    if(prior.port===undefined)delete process.env.PORT;else process.env.PORT=prior.port;
    const target=realpathSync(root),base=realpathSync(allowed);
    if(!target.startsWith(base+sep)||!target.includes('startup-test-'))throw new Error('Unsafe test cleanup path.');
    await rm(target,{recursive:true,force:true});
  }
});

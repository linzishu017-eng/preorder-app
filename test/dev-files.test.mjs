import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

test('development frontend serves UI but never private workspace files',async()=>{
  const base=resolve('local-data');await mkdir(base,{recursive:true});
  const root=await mkdtemp(join(base,'dev-files-test-')),file=join(root,'auth-secret');
  const sentinel='synthetic-private-marker-never-a-real-secret';let server;
  try {
    await writeFile(file,sentinel);
    server=await createServer({configFile:fileURLToPath(new URL('../frontend/vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'silent'});
    await server.listen();const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
    const page=await fetch(origin);assert.equal(page.status,200);assert.match(await page.text(),/id="root"/);
    const main=await fetch(origin+'/src/main.jsx');assert.equal(main.status,200);
    const privateFile=await fetch(origin+'/@fs/'+file.replaceAll('\\','/'),{headers:{Origin:'http://localhost:9876'}});
    assert.ok([403,404].includes(privateFile.status),'private workspace file must be blocked');
    assert.ok(!(await privateFile.text()).includes(sentinel));
    assert.notEqual(privateFile.headers.get('access-control-allow-origin'),'http://localhost:9876');
  }finally {
    if(server)await server.close();const target=realpathSync(root),allowed=realpathSync(base);
    if(!target.startsWith(allowed+sep)||!target.includes('dev-files-test-'))throw new Error('Unsafe cleanup path');
    await rm(target,{recursive:true,force:true});
  }
});

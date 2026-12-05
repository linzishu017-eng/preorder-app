import { createServer } from 'vite';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { testDatabase } from '../test/helpers/database.mjs';
import { createApp } from '../src/app.mjs';
import { privateStorage } from '../src/attachments.mjs';
const db=await testDatabase(),root=await mkdtemp(join(tmpdir(),'preorder-ui-'));
// Use one explicit loopback family for the browser, API and proxy on Windows.
const host='127.0.0.1',frontendOrigin=`http://${host}:5175`,apiOrigin=`http://${host}:3012`;
const config={secret:randomBytes(48).toString('hex'),frontendOrigin,apiOrigin,secureCookies:false,userRateLimit:10000,storage:privateStorage(root),resetDelivery:async()=>{}};
const api=createApp({db,config,onError:e=>console.error(e.message)}).listen(3012,host);
await new Promise((resolve,reject)=>{api.once('listening',resolve);api.once('error',reject);});
const web=await createServer({configFile:fileURLToPath(new URL('../frontend/vite.config.mjs',import.meta.url)),server:{host,port:5175,proxy:{'/api':{target:apiOrigin,changeOrigin:false}}}});await web.listen();console.log(`Isolated UI test workspace: ${frontendOrigin}`);
let stopping=false;
async function close(){if(stopping)return;stopping=true;await web.close();await new Promise(r=>api.close(r));await db.close();await rm(root,{recursive:true,force:true});}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await close();process.exit(0);});
if(process.argv.includes('--check')){
  try {
    const page=await fetch(frontendOrigin,{signal:AbortSignal.timeout(5000)});
    if(!page.ok || !(await page.text()).includes('id="root"'))throw new Error('Frontend HTTP check failed.');
    const health=await fetch(frontendOrigin+'/api/health',{signal:AbortSignal.timeout(5000)});
    if(!health.ok || (await health.json()).message!=='API is available.')throw new Error('API proxy check failed.');
    console.log('PASS: frontend HTTP and proxied API health.');
  }finally{await close();}
}

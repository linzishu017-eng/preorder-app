import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { resolve,sep } from 'node:path';
import { createLocalDatabase } from '../src/local-db.mjs';
import { createApp } from '../src/app.mjs';
import { privateStorage,cleanupPrivateStorage } from '../src/attachments.mjs';
import { localResetOutbox } from '../src/reset-outbox.mjs';
import { startAccountCleanup } from '../src/account-cleanup.mjs';

export async function startLocalApi(){
if(process.env.NODE_ENV==='production') throw new Error('Local development mode cannot run in production.');
const root=process.env.LOCAL_DATA_DIR?pathToFileURL(resolve(process.env.LOCAL_DATA_DIR)+sep):new URL('../local-data/development-v19/',import.meta.url);await mkdir(root,{recursive:true});
const secretFile=new URL('auth-secret',root);let secret;
try {secret=await readFile(secretFile,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;secret=randomBytes(48).toString('base64url');await writeFile(secretFile,secret,{flag:'wx',mode:0o600});}
const db=await createLocalDatabase(fileURLToPath(new URL('database/',root)));
let server,stopCleanup;
try {
const port=Number(process.env.PORT||3001);
const resetDelivery=localResetOutbox(fileURLToPath(new URL('reset-outbox/',root)));
const storage=privateStorage(fileURLToPath(new URL('private-attachments/',root)));
await cleanupPrivateStorage(db,storage);
const app=createApp({db,config:{secret,frontendOrigin:'http://localhost:5173',secureCookies:false,apiOrigin:`http://localhost:${port}`,storage,resetDelivery,onResetDeliveryError:()=>console.error('Local password recovery delivery failed.')},onError:()=>console.error('API request failed. No private request data was logged.')});
server=app.listen(port,'localhost');
server.requestTimeout=30000;server.headersTimeout=10000;
await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
console.log(`Local API: http://localhost:${server.address().port}/api/health\nData directory: ${fileURLToPath(root)}\nThis is a single-connection development database.\nPress Ctrl+C to stop.`);
stopCleanup=startAccountCleanup(db,storage,()=>console.error('Account cleanup failed; it will retry.'));
let closing;
return ()=>closing??=(async()=>{await new Promise(resolve=>server.close(resolve));await stopCleanup();await db.close();})();
} catch(error) {
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  if(stopCleanup)await stopCleanup();
  await db.close();
  throw error;
}
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]){
 const close=await startLocalApi();
 for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{await close();process.exit(0);});
}

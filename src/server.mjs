import {localBackupStatus} from './backup-status.mjs';
import {fileURLToPath} from 'node:url';
import { createDatabase } from './db.mjs';
import { createApp } from './app.mjs';
import { privateStorage,cleanupPrivateStorage } from './attachments.mjs';
import { localResetOutbox } from './reset-outbox.mjs';
import { startAccountCleanup } from './account-cleanup.mjs';

const required=['APP_DATABASE_URL','AUTH_DATABASE_URL','AUTH_SECRET','FRONTEND_ORIGIN'];
for(const name of required) if(!process.env[name]) throw new Error(`Missing ${name}. Configure the project .env first.`);
const origin=new URL(process.env.FRONTEND_ORIGIN);
if(origin.origin!==process.env.FRONTEND_ORIGIN) throw new Error('FRONTEND_ORIGIN must be an origin without a path or trailing slash.');
const local=process.env.NODE_ENV!=='production' && origin.hostname==='localhost' && origin.protocol==='http:';
if(!local && origin.protocol!=='https:') throw new Error('HTTPS is required except for localhost development.');
const db=createDatabase({appUrl:process.env.APP_DATABASE_URL,authUrl:process.env.AUTH_DATABASE_URL});
try {await db.checkRoles();} catch {await db.close();throw new Error('Database startup check failed. Verify connectivity and separate restricted roles.');}
const apiOrigin=process.env.API_ORIGIN;
if(apiOrigin && (new URL(apiOrigin).origin!==apiOrigin || (!local && new URL(apiOrigin).protocol!=='https:')))throw new Error('API_ORIGIN must be a secure origin without a path.');
const storage=process.env.PRIVATE_STORAGE_DIR?privateStorage(process.env.PRIVATE_STORAGE_DIR):undefined;
if(storage && !apiOrigin)throw new Error('API_ORIGIN is required when private storage is configured.');
if(storage)await cleanupPrivateStorage(db,storage);
if(process.env.RESET_OUTBOX_DIR && process.env.NODE_ENV==='production')throw new Error('The reset outbox is development-only. Configure a real delivery adapter for production.');
const resetDelivery=process.env.RESET_OUTBOX_DIR?localResetOutbox(process.env.RESET_OUTBOX_DIR):undefined;
const app=createApp({db,config:{backupStatus:local?()=>localBackupStatus(fileURLToPath(new URL('../../backups/',import.meta.url))):undefined,secret:process.env.AUTH_SECRET,frontendOrigin:origin.origin,secureCookies:!local,apiOrigin,storage,resetDelivery,onResetDeliveryError:()=>console.error('Password recovery delivery failed.')},onError:()=>console.error('API request failed. No request data was logged.')});
const server=app.listen(Number(process.env.PORT||3001),process.env.HOST||'localhost',()=>console.log(`Preorder Tracker API is listening on port ${process.env.PORT||3001}.`));
server.requestTimeout=30000;server.headersTimeout=10000;
const stopCleanup=startAccountCleanup(db,storage,()=>console.error('Account cleanup failed; it will retry.'));
let stopping=false;
function shutdown(){
 if(stopping)return;stopping=true;
 server.close(async()=>{try{await stopCleanup();await db.close();process.exit(0);}catch{process.exit(1);}});
 setTimeout(()=>process.exit(1),10000).unref();
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
process.on('message',message=>{if(message?.type==='shutdown')shutdown();});

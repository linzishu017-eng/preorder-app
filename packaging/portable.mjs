import {mkdir,readdir,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import express from 'express';
import pg from 'pg';
import {nativeCluster} from '../scripts/native-db.mjs';
import {lockLocalData} from '../src/local-data-lock.mjs';
import {createPostgresBackup,verifyPostgresBackup,restorePostgresBackup} from '../scripts/postgres-backup.mjs';
import {stopRequest,shutdownWithBackup} from '../scripts/shutdown-backup.mjs';
import {createDatabase} from '../src/db.mjs';
import {createApp} from '../src/app.mjs';
import {privateStorage,cleanupPrivateStorage} from '../src/attachments.mjs';
import {localResetOutbox} from '../src/reset-outbox.mjs';
import {startAccountCleanup} from '../src/account-cleanup.mjs';
import {localBackupStatus} from '../src/backup-status.mjs';
const project=fileURLToPath(new URL('../',import.meta.url)),root=resolve(project,'..');
const home=join(project,'local-data/postgresql'),backups=join(root,'backups');
const port=5180,origin=`http://localhost:${port}`;
process.env.TEMP=join(root,'temp');process.env.TMP=process.env.TEMP;
await mkdir(process.env.TEMP,{recursive:true});await mkdir(backups,{recursive:true});
async function migrations(client){
 await client.query('CREATE TABLE IF NOT EXISTS local_schema_migrations(name text PRIMARY KEY,checksum text NOT NULL)');
 for(const name of (await readdir(join(project,'prisma/migrations'))).filter(n=>/^\d/.test(n)).sort()){
  const sql=await readFile(join(project,'prisma/migrations',name,'migration.sql'),'utf8'),checksum=createHash('sha256').update(sql).digest('hex');
  const old=(await client.query('SELECT checksum FROM local_schema_migrations WHERE name=$1',[name])).rows[0];
  if(old&&old.checksum!==checksum)throw Error('An applied migration changed. Restore the matching application version.');
  if(!old){await client.query('BEGIN');try{await client.query(sql);await client.query('INSERT INTO local_schema_migrations VALUES($1,$2)',[name,checksum]);await client.query('COMMIT');}catch(e){await client.query('ROLLBACK');throw e;}}
 }
}
async function serve(){
 const stopping=stopRequest();let unlock,cluster,admin,db,server,stopCleanup,normal=false;
 const enter=chunk=>{if(chunk.includes('\n')||chunk.includes('\r'))process.emit('SIGINT');};
 const message=m=>{if(m?.type==='shutdown')process.emit('SIGINT');};
 process.on('message',message);
 try{
  const web=express();web.disable('x-powered-by');
  // Reserve the application port before touching the database.
  let ready=false;
  web.use((req,res,next)=>{if(req.headers.host!==`localhost:${port}`)return res.sendStatus(403);if(req.get('Origin')&&req.get('Origin')!==origin)return res.sendStatus(403);if(!ready)return res.status(503).send('Starting database. Please refresh shortly.');next();});
  server=web.listen(port,'localhost');await new Promise((ok,fail)=>{server.once('listening',ok);server.once('error',fail);});
  unlock=await lockLocalData(join(home,'runtime'));
  cluster=await nativeCluster(home,55440,'preorder_tracker');
  admin=new pg.Client({connectionString:cluster.adminUrl});await admin.connect();await migrations(admin);await cluster.provisionRoles();
  db=createDatabase({appUrl:cluster.appUrl,authUrl:cluster.authUrl});await db.checkRoles();
  const storage=privateStorage(join(home,'private-attachments'));await cleanupPrivateStorage(db,storage);
  const api=createApp({db,config:{secret:cluster.credentials.secret,frontendOrigin:origin,secureCookies:false,apiOrigin:origin,storage,resetDelivery:localResetOutbox(join(home,'reset-outbox')),backupStatus:()=>localBackupStatus(backups)},onError:()=>console.error('API request failed. No request data was logged.')});
  web.use((req,res,next)=>req.path==='/api'||req.path.startsWith('/api/')?api(req,res,next):next());
  web.use(express.static(join(project,'frontend/dist'),{dotfiles:'deny',index:'index.html'}));
  stopCleanup=startAccountCleanup(db,storage,()=>console.error('Account cleanup failed; it will retry.'));
  ready=true;console.log(`READY ${origin}\nCreate your own account in the browser.\nPress ENTER or Ctrl+C once to stop and back up. Keep this window open until backup completes.`);
  process.stdin.setEncoding('utf8');process.stdin.on('data',enter);process.stdin.resume();
  if(process.send)process.send({type:'ready',url:origin});
  if(!process.argv.includes('--no-browser')){const browser=spawn('rundll32.exe',['url.dll,FileProtocolHandler',origin],{windowsHide:true,stdio:'ignore'});browser.on('error',()=>console.log(`Open ${origin} manually.`));browser.unref();}
  await stopping.promise;normal=true;
 }finally{
  process.stdin.removeListener('data',enter);process.stdin.pause();process.removeListener('message',message);
  try{await shutdownWithBackup({source:home,backupRoot:backups,enabled:normal,close:async()=>{
   if(server?.listening)await new Promise((ok,fail)=>{server.close(e=>e?fail(e):ok());server.closeIdleConnections();});
   if(stopCleanup)await stopCleanup();if(db)await db.close();if(admin)await admin.end();if(cluster)await cluster.stop();if(unlock)await unlock();
  }});}finally{stopping.dispose();}
  if(process.connected)process.disconnect();
 }
}
try{
 const [command,...args]=process.argv.slice(2);
 if(command==='verify'&&args.length===1){const m=await verifyPostgresBackup(args[0]);console.log(`Verified ${m.files.length} files.`);}
 else if(command==='restore'&&args.length===2){console.log(await restorePostgresBackup(args[0],args[1]));console.log('Restore verified. The live database was not replaced.');}
 else if(!command||command==='--no-browser')await serve();
 else throw Error('Usage: Start.cmd, or portable.mjs verify BACKUP, or restore BACKUP NEW_DIRECTORY');
}catch(error){console.error('Startup or backup failed:',error.message);process.exitCode=1;if(process.connected)process.disconnect();}

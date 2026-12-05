import {mkdir,readdir,lstat,readFile,writeFile,copyFile,realpath,unlink,rename} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {resolve,join,dirname,basename,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';
import pg from 'pg';
import {projectRoot,nativeCluster,run} from './native-db.mjs';
import {lockLocalData} from '../src/local-data-lock.mjs';
import {activeHome,selector,selectionLock,localDirectory} from './postgres-paths.mjs';
import {nativeBinaries} from './postgres-binaries.mjs';

const taskRoot=resolve(projectRoot,'../..'),localRoot=join(projectRoot,'local-data');
const storageRoot='Z:\\下载\\GPT';
const format='preorder-postgresql-offline-v1';
const inside=(base,path)=>{const r=relative(base,path);return !isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep);};
async function regular(path,directory){const s=await lstat(path);if(s.isSymbolicLink()||(directory?!s.isDirectory():!s.isFile()))throw new Error('Only regular files and directories are supported.');return s;}
async function exists(path){try{await lstat(path);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function storedPath(path,newPath=false){
  path=resolve(path);const actual=newPath?join(await realpath(dirname(path)),basename(path)):await realpath(path);
  if(!inside(await realpath(storageRoot),actual))throw new Error('Backup and restore files must remain under Z:\\下载\\GPT.');
  if(!newPath)await regular(path,true);return actual;
}
async function digest(path){const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex');}
async function inventory(root,prefix=''){
  const files=[],directories=[];
  for(const entry of await readdir(join(root,prefix),{withFileTypes:true})){
    const name=prefix?prefix+'/'+entry.name:entry.name,path=join(root,name),s=await lstat(path);
    if(s.isSymbolicLink())throw new Error('Symbolic links and external tablespaces are not supported.');
    if(s.isDirectory()){directories.push(name);const nested=await inventory(root,name);files.push(...nested.files);directories.push(...nested.directories);}
    else if(s.isFile())files.push(name);else throw new Error('Unsupported backup file type.');
  }
  return {files:files.sort(),directories:directories.sort()};
}
async function binaries(expectedVersion){
  const mod=await nativeBinaries(expectedVersion);
  return {postgres:mod.postgres,control:join(dirname(mod.pg_ctl),'pg_controldata'+(process.platform==='win32'?'.exe':''))};
}
async function version(expectedVersion){return (await run((await binaries(expectedVersion)).postgres,['--version'])).trim();}
async function stopped(root){
  if(await exists(join(root,'pgdata/postmaster.pid')))throw new Error('PostgreSQL is running or has an unresolved shutdown. Stop the application cleanly first.');
}
async function freePort(){const probe=net.createServer();await new Promise((r,j)=>{probe.once('error',j);probe.listen(0,'127.0.0.1',r);});const port=probe.address().port;await new Promise(r=>probe.close(r));return port;}
async function copyInventory(source,destination,files,directories){
  for(const name of directories)await mkdir(join(destination,name),{recursive:true});
  const records=[];
  for(const name of files){
    const from=join(source,name),to=join(destination,name);await mkdir(dirname(to),{recursive:true});await copyFile(from,to,1);
    const size=(await regular(to,false)).size,sha256=await digest(to);
    if(size!==(await regular(from,false)).size||sha256!==await digest(from))throw new Error('File changed while copying. Backup is incomplete.');
    records.push({path:name,size,sha256});
  }
  return records;
}
export async function createPostgresBackup(source,destination,runtimeVersion){
  source=await storedPath(source);destination=await storedPath(destination,true);
  if(inside(source,destination)||inside(destination,source))throw new Error('Source and backup paths must be separate.');
  if(await exists(destination))throw new Error('Backup destination already exists.');
  const unlock=await lockLocalData(join(source,'runtime'));
  try{
    await regular(join(source,'pgdata'),true);await regular(join(source,'credentials.json'),false);await stopped(source);
    // The bundled distribution has no pg_controldata. A maintenance-only boot and
    // clean pg_ctl shutdown validates the cluster and checkpoints it before copying.
    const maintenance=await nativeCluster(source,await freePort(),'preorder_tracker',runtimeVersion);await maintenance.stop();
    await mkdir(destination); // Never overwrite an existing backup.
    const data=await inventory(source,'pgdata');data.directories.unshift('pgdata');data.files.push('credentials.json');
    if(await exists(join(source,'private-attachments'))){await regular(join(source,'private-attachments'),true);const attachments=await inventory(source,'private-attachments');data.files.push(...attachments.files);data.directories.push('private-attachments',...attachments.directories);}
    const files=await copyInventory(source,destination,data.files.sort(),data.directories.sort());
    const manifest={format,createdAt:new Date().toISOString(),platform:process.platform,arch:process.arch,binaryVersion:await version(runtimeVersion),database:'preorder_tracker',directories:data.directories.sort(),files};
    // Only a fully copied backup receives a completion manifest.
    await writeFile(join(destination,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
    await verifyPostgresBackup(destination);return {directory:destination,files:files.length};
  }finally{await unlock();}
}
function safeName(name,directory=false){
  if(typeof name!=='string'||name.includes('\\')||name.split('/').some(p=>!p||p==='.'||p==='..'||! /^[A-Za-z0-9_.-]+$/.test(p)))return false;
  return directory?/^(pgdata|private-attachments)(\/|$)/.test(name):name==='credentials.json'||/^(pgdata|private-attachments)\//.test(name);
}
export async function verifyPostgresBackup(source){
  source=await storedPath(source);await regular(join(source,'manifest.json'),false);
  const m=JSON.parse(await readFile(join(source,'manifest.json'),'utf8'));
  if(m.format!==format||m.database!=='preorder_tracker'||!Array.isArray(m.files)||!Array.isArray(m.directories)||m.platform!==process.platform||m.arch!==process.arch)throw new Error('Unsupported backup format or platform.');
  const current=await version();
  if(m.binaryVersion!==current){
    if(!/^postgres \(PostgreSQL\) 18\./.test(m.binaryVersion)||!/^postgres \(PostgreSQL\) 18\./.test(current)||await version(m.binaryVersion)!==m.binaryVersion)throw new Error('Unsupported PostgreSQL backup version.');
  }
  const names=new Set(),dirs=new Set();
  for(const f of m.files){if(!safeName(f.path)||names.has(f.path)||!Number.isSafeInteger(f.size)||f.size<0||! /^[a-f0-9]{64}$/.test(f.sha256))throw new Error('Invalid backup file manifest.');names.add(f.path);}
  for(const d of m.directories){if(!safeName(d,true)||dirs.has(d)||names.has(d))throw new Error('Invalid backup directory manifest.');dirs.add(d);}
  if(!names.has('credentials.json')||!names.has('pgdata/PG_VERSION')||!names.has('pgdata/global/pg_control')||names.has('pgdata/postmaster.pid'))throw new Error('Incomplete or running database backup.');
  const actual=await inventory(source);const payload=actual.files.filter(f=>f!=='manifest.json');
  if(payload.length!==names.size||payload.some(f=>!names.has(f))||actual.directories.length!==dirs.size||actual.directories.some(d=>!dirs.has(d)))throw new Error('Backup inventory does not match its manifest.');
  for(const f of m.files)if((await regular(join(source,f.path),false)).size!==f.size||await digest(join(source,f.path))!==f.sha256)throw new Error('Backup integrity check failed.');
  return m;
}
export async function restorePostgresBackup(source,destination){
  source=await storedPath(source);destination=await storedPath(destination,true);
  if(!inside(await realpath(localRoot),destination)||destination===await realpath(localRoot))throw new Error('Restore into a new directory inside this project local-data.');
  if(inside(source,destination)||inside(destination,source))throw new Error('Backup and restore paths must be separate.');
  const manifest=await verifyPostgresBackup(source);await mkdir(destination); // Refuse even an existing empty target.
  await writeFile(join(destination,'restore-in-progress'), 'Do not start this incomplete restore.\n',{flag:'wx'});
  const unlock=await lockLocalData(join(destination,'runtime'));let cluster,client;
  try{
    const copied=await copyInventory(source,destination,manifest.files.map(f=>f.path),manifest.directories);
    const expected=new Map(manifest.files.map(f=>[f.path,f]));for(const f of copied)if(f.sha256!==expected.get(f.path).sha256||f.size!==expected.get(f.path).size)throw new Error('Backup changed during restore.');
    const currentVersion=await version(),legacy=manifest.binaryVersion===currentVersion?undefined:manifest.binaryVersion;
    cluster=await nativeCluster(destination,await freePort(),'preorder_tracker',legacy);client=new pg.Client({connectionString:cluster.adminUrl});await client.connect();
    // Restore is isolated: no API, email delivery, or account cleanup runs here.
    await client.query('BEGIN');try{await client.query('UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now())');await client.query('UPDATE password_reset_tokens SET used_at=coalesce(used_at,now())');await client.query('COMMIT');}catch(e){await client.query('ROLLBACK');throw e;}
    await client.end();client=null;await cluster.stop();cluster=null;
    if(legacy){cluster=await nativeCluster(destination,await freePort(),'preorder_tracker');await cluster.stop();cluster=null;}
    const credentialsFile=join(destination,'credentials.json'),credentials=JSON.parse(await readFile(credentialsFile,'utf8'));credentials.secret=randomBytes(48).toString('base64url');await writeFile(credentialsFile,JSON.stringify(credentials),{mode:0o600});
    await writeFile(join(destination,'restore-report.json'),JSON.stringify({restoredAt:new Date().toISOString(),source,backupCreatedAt:manifest.createdAt,sessions:'revoked',activated:false},null,2),{flag:'wx'});
    await unlink(join(destination,'restore-in-progress'));
    return {directory:destination,activated:false,message:'Restore verified. Existing database unchanged. Sign in again after activation.'};
  }finally{if(client)await client.end();if(cluster)await cluster.stop();await unlock();}
}
export async function usePostgresDirectory(destination,selectionFile=selector,gate=selectionLock){
  destination=await localDirectory(destination);await storedPath(destination);
  selectionFile=await storedPath(selectionFile,true);await storedPath(gate,true);
  const releaseSelection=await lockLocalData(gate);const releases=[];
  try{
    const current=await activeHome(selectionFile);
    for(const root of new Set([current,destination]))releases.push(await lockLocalData(join(root,'runtime')));
    if(await exists(join(destination,'restore-in-progress')))throw new Error('Incomplete restore cannot be activated.');
    if(!await exists(join(destination,'restore-report.json'))&&!await exists(join(destination,'migration-report.json')))throw new Error('Only a completed migration or restore can be activated.');
    await regular(join(destination,'credentials.json'),false);await stopped(destination);
    if(await exists(join(current,'pgdata')))await stopped(current);
    const temp=selectionFile+'.'+randomBytes(8).toString('hex')+'.tmp';
    await writeFile(temp,JSON.stringify({directory:destination,previousDirectory:current,changedAt:new Date().toISOString()},null,2),{flag:'wx'});
    await rename(temp,selectionFile);
    return {directory:destination,previousDirectory:current,message:'Selected database changed. Run npm run dev. No database was overwritten.'};
  }finally{for(const release of releases.reverse())await release();await releaseSelection();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.env.TEMP=join(taskRoot,'temp');process.env.TMP=process.env.TEMP;process.env.npm_config_cache=join(taskRoot,'cache/npm');await mkdir(process.env.TEMP,{recursive:true});
  try{
    const [action,source,destination,...extra]=process.argv.slice(2);if(extra.length)throw new Error('Too many arguments.');
    if(action==='create'){
      if(destination)throw new Error('Usage: npm run backup:postgres [-- new-backup-directory]');
      const {home}=await import('./postgres-local.mjs');const base=join(taskRoot,'outputs/backups');await mkdir(base,{recursive:true});
      console.log(JSON.stringify(await createPostgresBackup(home,source||join(base,'postgresql-'+new Date().toISOString().replaceAll(':','-')))));
    }else if(action==='verify'&&source&&!destination){const m=await verifyPostgresBackup(source);console.log(JSON.stringify({verified:true,files:m.files.length,createdAt:m.createdAt}));}
    else if(action==='restore'&&source&&destination)console.log(JSON.stringify(await restorePostgresBackup(source,destination)));
    else if(action==='use'&&source&&!destination)console.log(JSON.stringify(await usePostgresDirectory(source)));
    else throw new Error('Usage: create [new-backup-directory] | verify backup-directory | restore backup-directory new-local-data-directory');
  }catch(e){console.error('PostgreSQL backup:',e.message);process.exitCode=1;}
}

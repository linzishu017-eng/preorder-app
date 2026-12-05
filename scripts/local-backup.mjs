import { mkdir,readdir,lstat,readFile,writeFile,copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve,join,relative,isAbsolute,sep,dirname,basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockLocalData } from '../src/local-data-lock.mjs';
import { createLocalDatabase } from '../src/local-db.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const inside=(root,path)=>{const rel=relative(root,path);return rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel));};
const canonicalDestination=path=>join(realpathSync(dirname(resolve(path))),basename(resolve(path)));
async function files(root,prefix='') {
  const result=[];
  for(const entry of await readdir(join(root,prefix),{withFileTypes:true})) {
    const name=prefix?`${prefix}/${entry.name}`:entry.name;
    if(entry.isSymbolicLink())throw new Error('Backup does not accept symbolic links.');
    if(entry.isDirectory())result.push(...await files(root,name));
    else if(entry.isFile())result.push(name);
    else throw new Error('Backup contains an unsupported file type.');
  }
  return result.sort();
}
async function requireDirectory(path) {
  const info=await lstat(path);
  if(!info.isDirectory()||info.isSymbolicLink())throw new Error('Expected a regular directory.');
}
async function copyDirectories(source,destination) {
  await mkdir(destination,{recursive:true});
  for(const entry of await readdir(source,{withFileTypes:true})) {
    if(entry.isSymbolicLink())throw new Error('Backup does not accept symbolic links.');
    if(entry.isDirectory())await copyDirectories(join(source,entry.name),join(destination,entry.name));
  }
}
async function copy(source,destination,name) {
  const path=join(destination,name);await mkdir(resolve(path,'..'),{recursive:true});
  await copyFile(join(source,name),path,1); // COPYFILE_EXCL: never overwrite.
}
export async function createBackup(source,destination) {
  source=realpathSync(source);destination=canonicalDestination(destination);
  if(inside(source,destination)||inside(destination,source))throw new Error('Source and backup directories must be separate.');
  await requireDirectory(source);await requireDirectory(join(source,'database'));
  const unlock=await lockLocalData(join(source,'database'));
  try {
    await mkdir(destination); // Existing destinations are deliberately rejected.
    const manifest={format:'preorder-local-backup-v1',createdAt:new Date().toISOString(),files:[]};
    for(const section of ['database','private-attachments']) {
      try {await requireDirectory(join(source,section));}catch(e){if(section==='private-attachments'&&e.code==='ENOENT')continue;throw e;}
      await copyDirectories(join(source,section),join(destination,section));
      for(const path of await files(join(source,section))) {
        const name=`${section}/${path}`;await copy(source,destination,name);
        const bytes=await readFile(join(destination,name));manifest.files.push({path:name,size:bytes.length,sha256:hash(bytes)});
      }
    }
    // Secrets and password-reset outbox are not copied. Restored sessions are revoked.
    await writeFile(join(destination,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
    return {directory:destination,files:manifest.files.length};
  }finally {await unlock();}
}
export async function restoreBackup(source,destination) {
  source=realpathSync(source);destination=canonicalDestination(destination);
  if(inside(source,destination)||inside(destination,source))throw new Error('Backup and restore directories must be separate.');
  await requireDirectory(source);
  const manifest=JSON.parse(await readFile(join(source,'manifest.json'),'utf8'));
  if(manifest.format!=='preorder-local-backup-v1'||!Array.isArray(manifest.files)||!manifest.files.length)throw new Error('Invalid backup manifest.');
  const seen=new Set();
  for(const file of manifest.files) {
    if(typeof file.path!=='string'||! /^(database|private-attachments)\/[A-Za-z0-9_./-]+$/.test(file.path)||file.path.split('/').some(p=>!p||p==='.'||p==='..')||seen.has(file.path))throw new Error('Unsafe backup path.');
    seen.add(file.path);
  }
  const actual=(await files(source)).filter(name=>name!=='manifest.json');
  if(actual.length!==seen.size||actual.some(name=>!seen.has(name))||!actual.some(name=>name.startsWith('database/')))throw new Error('Backup file inventory does not match manifest.');
  await mkdir(destination);
  await copyDirectories(source,destination);
  for(const file of manifest.files) {
    await copy(source,destination,file.path);
    const bytes=await readFile(join(destination,file.path));
    if(bytes.length!==file.size||hash(bytes)!==file.sha256)throw new Error('Backup integrity check failed. Do not use the partial restore directory.');
  }
  const db=await createLocalDatabase(join(destination,'database'));
  try {
    await db.auth(async tx=>{
      await tx.query('UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now())');
      await tx.query('UPDATE password_reset_tokens SET used_at=coalesce(used_at,now())');
    });
  }finally {await db.close();}
  return {directory:destination,files:seen.size};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [action,source,destination,...extra]=process.argv.slice(2);
  try {
    if(!['create','restore'].includes(action)||!source||!destination||extra.length)throw new Error('Usage: node scripts/local-backup.mjs <create|restore> <source-directory> <new-destination-directory>');
    console.log(JSON.stringify(await (action==='create'?createBackup:restoreBackup)(source,destination)));
  }catch(error){console.error(error.message);process.exitCode=1;}
}

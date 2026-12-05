import {readdir,lstat,readFile} from 'node:fs/promises';import {join} from 'node:path';
export async function localBackupStatus(root){
 let entries;try{entries=await readdir(root,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return {available:true,backups:[]};throw e;}
 const backups=[];
 for(const entry of entries.filter(e=>e.isDirectory()&&e.name.startsWith('postgresql-')).sort((a,b)=>b.name.localeCompare(a.name)).slice(0,200)){
  const dir=join(root,entry.name),file=join(dir,'manifest.json');if((await lstat(dir)).isSymbolicLink())continue;
  try{const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>5*1024*1024)continue;const m=JSON.parse(await readFile(file,'utf8'));if(m.format!=='preorder-postgresql-offline-v1'||!Number.isFinite(Date.parse(m.createdAt)))continue;backups.push({createdAt:new Date(m.createdAt).toISOString(),status:'COMPLETED',verified:false});}
  catch(e){if(e.code==='ENOENT'||e instanceof SyntaxError)backups.push({createdAt:(await lstat(dir)).mtime.toISOString(),status:'INCOMPLETE',verified:false});else throw e;}
 }
 return {available:true,backups:backups.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,20)};
}


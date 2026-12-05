import {readFile} from 'node:fs/promises';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const project=fileURLToPath(new URL('../',import.meta.url));
export async function nativeBinaries(expectedVersion){
  const platform=process.platform==='win32'?'windows':process.platform;
  if(!expectedVersion)return import(`@embedded-postgres/${platform}-${process.arch}`);
  const registry=JSON.parse(await readFile(new URL('../runtime-compat.json',import.meta.url),'utf8'));
  const entry=registry[expectedVersion];
  if(!entry)throw new Error('No retained runtime is registered for this backup version.');
  const path=resolve(project,entry),root=resolve(project,'../..'),rel=relative(root,path);
  if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw new Error('Retained runtime must remain inside the Z task directory.');
  return import(pathToFileURL(path).href);
}

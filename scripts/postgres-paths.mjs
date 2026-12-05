import {readFile,realpath,lstat} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {projectRoot} from './native-db.mjs';
export const localRoot=join(projectRoot,'local-data');
export const selector=join(localRoot,'postgres-active.json');
export const selectionLock=join(localRoot,'postgres-selection');
export async function localDirectory(path){
  path=resolve(path);const root=await realpath(localRoot),actual=await realpath(path),r=relative(root,actual);
  if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r)||(await lstat(path)).isSymbolicLink())throw new Error('Database directory must be a regular directory inside project local-data.');
  return actual;
}
export async function activeHome(selectionFile=selector){
  try{const config=JSON.parse(await readFile(selectionFile,'utf8'));if(typeof config.directory!=='string')throw new Error('Invalid active database selection.');return await localDirectory(config.directory);}
  catch(e){if(e.code==='ENOENT'){
    // A selector pointing to a missing database must never silently create a replacement.
    try{await lstat(selectionFile);}catch(missing){if(missing.code==='ENOENT')return join(localRoot,'postgresql');throw missing;}
  }throw e;}
}

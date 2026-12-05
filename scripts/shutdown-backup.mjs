import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createPostgresBackup} from './postgres-backup.mjs';

// Keep parent signal handlers installed throughout cleanup and backup.
// Keep the terminal open; console signals can also reach child processes.
export function stopRequest(emitter=process){
 let resolve,requested=false;
 const promise=new Promise(r=>{resolve=r;});
 const stop=()=>{requested=true;resolve();};
 emitter.on('SIGINT',stop);emitter.on('SIGTERM',stop);
 return {promise,get requested(){return requested;},dispose(){emitter.removeListener('SIGINT',stop);emitter.removeListener('SIGTERM',stop);}};
}
export async function stopApi(child){
 if(!child||child.exitCode!==null||child.signalCode!==null)return;
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cleanup();reject(new Error('API did not stop cleanly. Automatic backup was skipped.'));},15000);
  const cleanup=()=>{clearTimeout(timer);child.removeListener('exit',done);};
  const done=()=>{cleanup();resolve();};child.once('exit',done);
  if(child.connected)child.send({type:'shutdown'},error=>{if(error&&child.exitCode===null){cleanup();reject(error);}});
  else{cleanup();reject(new Error('API shutdown channel is unavailable. Automatic backup was skipped.'));}
 });
}
export async function shutdownWithBackup({close,source,backupRoot,enabled,backup=createPostgresBackup,log=console.log}){
 await close(); // Never copy until API, database and lease are all closed.
 if(!enabled)return null;
 await mkdir(backupRoot,{recursive:true});
 const destination=join(backupRoot,'postgresql-'+new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8));
 log('Website stopped. Creating and verifying automatic backup. Keep this terminal open...');
 const result=await backup(source,destination);
 log('Automatic backup verified: '+result.directory);
 return result;
}

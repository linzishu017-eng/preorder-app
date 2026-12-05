import { mkdir,rmdir } from 'node:fs/promises';
import { realpathSync,existsSync } from 'node:fs';
import { resolve,dirname,basename,join } from 'node:path';

// A shared exclusive lease for the local database and offline backup operations.
// Never break a stale lease automatically: another process may still be writing.
export async function lockLocalData(dataDir) {
  const target=resolve(dataDir);
  await mkdir(dirname(target),{recursive:true});
  const canonical=existsSync(target)?realpathSync(target):join(realpathSync(dirname(target)),basename(target));
  const path=canonical+'.lock';
  try {await mkdir(path);} catch(error) {
    if(error.code==='EEXIST')throw new Error('Local data is in use. Stop the application before backup or restore. If it crashed, confirm all app processes are stopped before removing the database.lock directory.');
    throw error;
  }
  let released=false;
  return async()=>{if(!released){await rmdir(path);released=true;}};
}

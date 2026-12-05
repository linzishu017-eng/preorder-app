// Processes only accounts with a database-verified elapsed grace period.
// File keys survive account deletion in a durable queue and are retried on failure.
export async function cleanupExpiredAccounts(db,storage,{limit=25}={}) {
  const accounts=await db.auth(tx=>tx.rows('SELECT id FROM users WHERE deletion_due_at<=now() ORDER BY deletion_due_at,id LIMIT $1',[limit]));
  let purged=0,filesRemoved=0;
  for(const account of accounts){
    const result=await db.auth(tx=>tx.one('SELECT purge_expired_account($1) AS purged',[account.id]));
    if(result.purged)purged++;
  }
  if(storage){
    const files=await db.auth(tx=>tx.rows('SELECT storage_key FROM account_file_cleanup ORDER BY created_at,storage_key LIMIT $1',[limit*100]));
    for(const file of files){
      await storage.remove(file.storage_key);
      await db.auth(tx=>tx.query('DELETE FROM account_file_cleanup WHERE storage_key=$1',[file.storage_key]));
      filesRemoved++;
    }
  }
  return {purged,filesRemoved};
}
export function startAccountCleanup(db,storage,onError=()=>{}) {
  let running=null,stopped=false;
  const run=()=>{
    if(stopped||running)return running;
    running=cleanupExpiredAccounts(db,storage).catch(onError).finally(()=>{running=null;});
    return running;
  };
  const timer=setInterval(run,60000);timer.unref();
  run();
  return async()=>{stopped=true;clearInterval(timer);await running;};
}

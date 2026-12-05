import { readFile,readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { sqlClient,initializeTransaction } from './db.mjs';
import { lockLocalData } from './local-data-lock.mjs';
import {join} from 'node:path';

// Local development only. Production uses separate PostgreSQL LOGIN accounts in db.mjs.
export async function createLocalDatabase(dataDir) {
  const { PGlite }=await import('@electric-sql/pglite');
  const unlock=await lockLocalData(dataDir);
  let engine;
  try {
    try{const major=(await readFile(join(dataDir,'PG_VERSION'),'utf8')).trim();if(major!=='19')throw new Error('This legacy PGlite directory requires migration. Use development-v19 or the retained old runtime; do not overwrite the old data.');}catch(e){if(e.code!=='ENOENT')throw e;}
    engine=new PGlite(dataDir);
    await engine.exec('CREATE TABLE IF NOT EXISTS local_schema_migrations (name text PRIMARY KEY, checksum text NOT NULL)');
    const root=new URL('../prisma/migrations/',import.meta.url);
    for(const name of (await readdir(root)).filter(x=>/^\d/.test(x)).sort()) {
      const sql=await readFile(new URL(`${name}/migration.sql`,root),'utf8'),checksum=createHash('sha256').update(sql).digest('hex');
      const existing=(await engine.query('SELECT checksum FROM local_schema_migrations WHERE name=$1',[name])).rows[0];
      if(existing && existing.checksum!==checksum) throw new Error('An applied local migration has changed. Add a new migration instead.');
      if(!existing) await engine.transaction(async tx=>{await tx.exec(sql);await tx.query('INSERT INTO local_schema_migrations VALUES($1,$2)',[name,checksum]);});
    }
    await engine.exec(await readFile(new URL('../prisma/setup-roles.sql',import.meta.url),'utf8'));
  } catch(e) {try {if(engine)await engine.close();} finally {await unlock();}throw e;}
  let queue=Promise.resolve();
  function transaction(role,userId,fn) {
    const operation=queue.then(()=>engine.transaction(async client=>{
      const tx=sqlClient(client);await tx.query(`SET LOCAL ROLE ${role}`);await initializeTransaction(tx,userId);return fn(tx);
    }));
    queue=operation.catch(()=>{});return operation;
  }
  return {business:(id,fn)=>transaction('preorder_app',id,fn),read:(id,fn)=>transaction('preorder_app',id,fn),auth:fn=>transaction('preorder_auth',null,fn),close:async()=>{await queue;await engine.close();await unlock();}};
}

import { readFile,readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { sqlClient,initializeTransaction } from '../../src/db.mjs';

export async function testDatabase() {
  const engine=new PGlite();
  const root=new URL('../../prisma/migrations/',import.meta.url);
  for(const name of (await readdir(root)).filter(x=>/^\d/.test(x)).sort()) await engine.exec(await readFile(new URL(`${name}/migration.sql`,root),'utf8'));
  await engine.exec(await readFile(new URL('../../prisma/setup-roles.sql',import.meta.url),'utf8'));
  // PGlite has one connection. This mutex models that restriction, NOT native PostgreSQL concurrency.
  let queue=Promise.resolve();
  function transaction(role,userId,fn) {
    const operation=queue.then(()=>engine.transaction(async client=>{
      const tx=sqlClient(client);await tx.query(`SET LOCAL ROLE ${role}`);await initializeTransaction(tx,userId);return fn(tx);
    }));
    queue=operation.catch(()=>{});return operation;
  }
  return {business:(id,fn)=>transaction('preorder_app',id,fn),auth:fn=>transaction('preorder_auth',null,fn),engine,close:()=>engine.close()};
}

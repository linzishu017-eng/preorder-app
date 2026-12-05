import {stopRequest,stopApi,shutdownWithBackup} from './shutdown-backup.mjs';
import {mkdir,readFile,writeFile,readdir,cp,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import net from 'node:net';
import pg from 'pg';
import {nativeCluster,projectRoot} from './native-db.mjs';
import {createBackup} from './local-backup.mjs';
import {lockLocalData} from '../src/local-data-lock.mjs';
import {activeHome,selectionLock} from './postgres-paths.mjs';

export const home=await activeHome();
const taskRoot=resolve(projectRoot,'../..');
const hash=value=>createHash('sha256').update(value).digest('hex');
const quote=value=>'"'+value.replaceAll('"','""')+'"';
async function exists(path){try{await access(path);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
export async function available(port,host='127.0.0.1'){
  const server=net.createServer();await new Promise((ok,fail)=>{server.once('error',()=>fail(new Error(`Port ${port} is occupied. Stop the existing application first.`)));server.listen(port,host,ok);});await new Promise(r=>server.close(r));
}
export async function migrateSchema(client){
  await client.query('CREATE TABLE IF NOT EXISTS local_schema_migrations(name text PRIMARY KEY,checksum text NOT NULL)');
  const root=join(projectRoot,'prisma/migrations');
  for(const name of (await readdir(root)).filter(n=>/^\d/.test(n)).sort()){
    const sql=await readFile(join(root,name,'migration.sql'),'utf8'),checksum=hash(sql);
    const old=(await client.query('SELECT checksum FROM local_schema_migrations WHERE name=$1',[name])).rows[0];
    if(old&&old.checksum!==checksum)throw new Error('An applied migration changed. Add a new migration instead.');
    if(!old){await client.query('BEGIN');try{await client.query(sql);await client.query('INSERT INTO local_schema_migrations VALUES($1,$2)',[name,checksum]);await client.query('COMMIT');}catch(e){await client.query('ROLLBACK');throw e;}}
  }
}
export async function importSnapshot(client,sourceDatabase,SourceEngine){
  const PGlite=SourceEngine||(await import('@electric-sql/pglite')).PGlite;const source=new PGlite(sourceDatabase),counts={};
  try{
    await source.exec("SET TIME ZONE 'UTC'");await client.query("SET TIME ZONE 'UTC'");
    const tables=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('local_schema_migrations','local_imports') ORDER BY tablename")).rows.map(r=>r.tablename);
    await client.query('BEGIN');
    try{
      for(const table of tables)if((await client.query(`SELECT 1 FROM ${quote(table)} LIMIT 1`)).rowCount)throw new Error('Migration requires an empty target database. Existing data will not be overwritten.');
      await client.query("SET LOCAL session_replication_role='replica'");
      for(const table of tables){
        // Existing browser sessions and recovery tokens deliberately do not survive migration.
        if(['auth_sessions','password_reset_tokens'].includes(table))continue;
        const rows=(await source.query(`SELECT to_jsonb(t)::text AS record FROM ${quote(table)} t`)).rows.map(r=>r.record).sort();
        for(const row of rows)await client.query(`INSERT INTO ${quote(table)} SELECT * FROM json_populate_record(NULL::${quote(table)},$1::json)`,[row]);
        const copied=(await client.query(`SELECT to_jsonb(t)::text AS record FROM ${quote(table)} t`)).rows.map(r=>r.record).sort();
        if(hash(JSON.stringify(rows))!==hash(JSON.stringify(copied)))throw new Error(`Data verification failed for ${table}.`);
        counts[table]=rows.length;
      }
      await client.query("SET LOCAL session_replication_role='origin'");
      const constraints=(await client.query("SELECT conrelid::regclass::text AS tab,conname,pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace")).rows;
      for(const c of constraints){await client.query(`ALTER TABLE ${quote(c.tab)} DROP CONSTRAINT ${quote(c.conname)}`);await client.query(`ALTER TABLE ${quote(c.tab)} ADD CONSTRAINT ${quote(c.conname)} ${c.def} NOT VALID`);await client.query(`ALTER TABLE ${quote(c.tab)} VALIDATE CONSTRAINT ${quote(c.conname)}`);}
      await client.query('CREATE TABLE IF NOT EXISTS local_imports(id integer PRIMARY KEY,completed_at timestamptz NOT NULL DEFAULT now(),counts jsonb NOT NULL)');
      await client.query('INSERT INTO local_imports(id,counts) VALUES(1,$1)',[JSON.stringify(counts)]);
      await client.query('COMMIT');return counts;
    }catch(e){await client.query('ROLLBACK');throw e;}
  }finally{await source.close();}
}
export async function startPostgres(){
  const releaseSelection=await lockLocalData(selectionLock);let unlock;
  try{
    if(resolve(await activeHome())!==resolve(home))throw new Error('Database selection changed. Retry the command.');
    if(await exists(join(home,'restore-in-progress')))throw new Error('This restore is incomplete and cannot be started.');
    await mkdir(home,{recursive:true});unlock=await lockLocalData(join(home,'runtime'));
  }finally{await releaseSelection();}
  let cluster,admin;
  try{
    await available(55432);cluster=await nativeCluster(home,55432,'preorder_tracker');
    admin=new pg.Client({connectionString:cluster.adminUrl});await admin.connect();await migrateSchema(admin);await cluster.provisionRoles();
    return {cluster,admin,close:async()=>{await admin.end();await cluster.stop();await unlock();}};
  }catch(e){if(admin)await admin.end();if(cluster)await cluster.stop();await unlock();throw e;}
}
async function setup(){
  const source=resolve(projectRoot,'local-data/development');
  const stamp=new Date().toISOString().replaceAll(':','-');
  const backups=join(taskRoot,'outputs/backups');await mkdir(backups,{recursive:true});
  const backup=join(backups,'before-postgresql-'+stamp);
  await createBackup(source,backup);
  console.log('Offline source backup completed.');
  const snapshot=join(taskRoot,'work','postgres-import-'+stamp);await mkdir(snapshot,{recursive:true});await cp(join(backup,'database'),join(snapshot,'database'),{recursive:true,errorOnExist:true,force:false});
  const runtime=await startPostgres();
  try{
    if((await runtime.admin.query("SELECT to_regclass('public.local_imports') AS name")).rows[0].name)throw new Error('Migration was already completed. Use npm run dev.');
    const manifest=JSON.parse(await readFile(join(backup,'manifest.json'),'utf8'));
    for(const entry of manifest.files.filter(x=>x.path.startsWith('private-attachments/'))){
      const bytes=await readFile(join(backup,entry.path));if(hash(bytes)!==entry.sha256)throw new Error('Attachment backup integrity check failed.');
      const target=join(home,entry.path);await mkdir(resolve(target,'..'),{recursive:true});
      if(await exists(target)){if(hash(await readFile(target))!==entry.sha256)throw new Error('Target attachment differs; refusing to overwrite.');}
      else await writeFile(target,bytes,{flag:'wx',mode:0o600});
    }
    const counts=await importSnapshot(runtime.admin,join(snapshot,'database'));
    await writeFile(join(home,'migration-report.json'),JSON.stringify({completedAt:new Date().toISOString(),backup,counts,sessions:'revoked; sign in again'},null,2),{flag:'wx'});
    console.log('Migration verified. Row counts:',JSON.stringify(counts));
  }finally{await runtime.close();}
}
async function serve(check=false){
  await available(3001,'localhost');await available(5173,'localhost');
  const stopping=stopRequest();let runtime,api,web,normalStop=false;
  try{
    runtime=await startPostgres();
    if(!(await runtime.admin.query("SELECT to_regclass('public.local_imports') AS name")).rows[0].name)throw new Error('Run npm run postgres:setup to migrate existing data first.');
    api=spawn(process.execPath,['src/server.mjs'],{cwd:projectRoot,windowsHide:true,stdio:['ignore','inherit','inherit','ipc'],env:{...process.env,APP_DATABASE_URL:runtime.cluster.appUrl,AUTH_DATABASE_URL:runtime.cluster.authUrl,AUTH_SECRET:runtime.cluster.credentials.secret,FRONTEND_ORIGIN:'http://localhost:5173',API_ORIGIN:'http://localhost:3001',HOST:'localhost',PORT:'3001',NODE_ENV:'development',PRIVATE_STORAGE_DIR:join(home,'private-attachments'),RESET_OUTBOX_DIR:join(home,'reset-outbox')}});
    let failure;api.once('error',e=>{failure=e;});
    let ready=false;for(let i=0;i<100;i++){if(failure||api.exitCode!==null)throw failure||new Error('API exited during startup.');try{const r=await fetch('http://localhost:3001/api/health',{signal:AbortSignal.timeout(500)});if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
    if(!ready)throw new Error('API startup timed out.');
    const {createServer}=await import('vite');web=await createServer({configFile:join(projectRoot,'frontend/vite.config.mjs')});await web.listen();web.printUrls();
    if(check){
      const page=await fetch('http://localhost:5173');const health=await fetch('http://localhost:5173/api/health');
      if(!page.ok||!(await page.text()).includes('id="root"')||!health.ok||(await health.json()).message!=='API is available.')throw new Error('Frontend/proxy verification failed.');
      console.log('PASS: persistent PostgreSQL, restricted roles, frontend and proxied API health.');return;
    }
    console.log('Persistent PostgreSQL: 127.0.0.1:55432/preorder_tracker. Press Ctrl+C to stop and back up automatically. Keep the terminal open until backup is verified.');
    const outcome=await Promise.race([stopping.promise.then(()=>({normal:true})),new Promise(resolve=>api.once('exit',code=>resolve({normal:code===0||stopping.requested})))]);
    if(!outcome.normal)throw new Error('API stopped unexpectedly. Automatic backup was skipped.');
    normalStop=true;
  }finally{
    try{
      await shutdownWithBackup({source:home,backupRoot:join(taskRoot,'outputs/backups'),enabled:normalStop&&!check,close:async()=>{
        if(web)await web.close();await stopApi(api);if(runtime)await runtime.close();
      }});
    }finally{stopping.dispose();}
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const temp=join(taskRoot,'temp');await mkdir(temp,{recursive:true});process.env.TEMP=temp;process.env.TMP=temp;process.env.npm_config_cache=join(taskRoot,'cache/npm');
  try{if(process.argv[2]==='setup')await setup();else await serve(process.argv.includes('--check'));}catch(e){console.error('Local PostgreSQL:',e.message);process.exitCode=1;}
}

import { spawn } from 'node:child_process';
import { mkdir,writeFile,readFile,unlink,access } from 'node:fs/promises';
import { resolve,join,relative,sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {nativeBinaries} from './postgres-binaries.mjs';

export const projectRoot=fileURLToPath(new URL('../',import.meta.url));
export async function run(file,args,options={}) {
  return new Promise((done,reject)=>{
    const child=spawn(file,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],...options});
    let output='';
    child.stdout.on('data',b=>{output+=b;});child.stderr.on('data',b=>{output+=b;});
    child.on('error',reject);
    // pg_ctl can exit while the PostgreSQL service still holds inherited pipe handles
    // on Windows. Waiting for `close` then waits for the entire service to stop.
    child.on('exit',code=>{
      child.stdout.destroy();child.stderr.destroy();
      code===0?done(output):reject(new Error(`Local database command failed (${code}). ${output}`));
    });
  });
}
export async function nativeCluster(directory,port,database='postgres',runtimeVersion) {
  if(!/^[a-z][a-z0-9_]*$/.test(database))throw new Error('Invalid local database name.');
  const platform=process.platform==='win32'?'windows':process.platform;
  let {initdb,pg_ctl}=await nativeBinaries(runtimeVersion);
  const root=resolve(projectRoot,'local-data');directory=resolve(directory);
  if(!directory.startsWith(root+ (process.platform==='win32'?'\\':'/'))) throw new Error('Local database directory must be inside project local-data.');
  await mkdir(directory,{recursive:true});
  // PostgreSQL's Windows bootstrap embeds ANSI installation paths in UTF-8 SQL.
  // A temporary ASCII drive alias keeps every physical file in this project.
  let alias;
  const subst=process.platform==='win32'?join(process.env.SystemRoot,'System32','subst.exe'):null;
  const releaseAlias=async()=>{if(alias){await run(subst,[alias,'/D']);alias=null;}};
  if(process.platform==='win32'&&/[^\x00-\x7f]/.test(projectRoot)) {
    for(const letter of ['R','S','T','U','V','W','X','Y']) {
      try {await access(`${letter}:\\`);continue;}catch(e){if(e.code!=='ENOENT')throw e;}
      try {await run(subst,[`${letter}:`,resolve(projectRoot,'../..')]);alias=`${letter}:`;break;}catch{/* Another process may have claimed this drive. */}
    }
    if(!alias)throw new Error('Native PostgreSQL requires a free temporary drive letter (R through Y).');
    const mapped=path=>{const rel=relative(resolve(projectRoot,'../..'),resolve(path));if(rel.startsWith('..'+sep)||rel==='..'||rel.includes(':'))throw new Error('Native database path is outside the task directory.');return join(alias+'\\',rel);};
    try {directory=mapped(directory);initdb=mapped(initdb);pg_ctl=mapped(pg_ctl);}catch(e){await releaseAlias();throw e;}
  }
  let started=false,stopDatabase;
  try {
  const credentialsPath=join(directory,'credentials.json'),data=join(directory,'pgdata');
  let credentials;
  try {credentials=JSON.parse(await readFile(credentialsPath,'utf8'));}
  catch(e) {if(e.code!=='ENOENT') throw e;credentials={admin:randomBytes(32).toString('hex'),app:randomBytes(32).toString('hex'),auth:randomBytes(32).toString('hex'),secret:randomBytes(48).toString('base64url')};await writeFile(credentialsPath,JSON.stringify(credentials),{flag:'wx',mode:0o600});}
  let initialized=true;try {await access(join(data,'PG_VERSION'));}catch {initialized=false;}
  if(!initialized) {
    const passwordFile=join(directory,'init-password');
    await writeFile(passwordFile,credentials.admin,{mode:0o600});
    try {await run(initdb,['-D',data,'-U','postgres',`--pwfile=${passwordFile}`,'--auth=scram-sha-256','--encoding=UTF8','--locale=C']);}
    finally {await unlink(passwordFile);}
  }
  await run(pg_ctl,['-D',data,'-l',join(directory,'postgres.log'),'-o',`-p ${port} -h 127.0.0.1 -c max_connections=40`,'-t','20','-w','start']);
  started=true;stopDatabase=()=>run(pg_ctl,['-D',data,'-m','fast','-w','stop']);
  const url=(user,password,name=database)=>`postgresql://${user}:${password}@127.0.0.1:${port}/${name}`;
  if(database!=='postgres'){
    const admin=new pg.Client({connectionString:url('postgres',credentials.admin,'postgres')});await admin.connect();
    try{if(!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[database])).rowCount)await admin.query(`CREATE DATABASE "${database}"`);}finally{await admin.end();}
  }
  return {
    credentials,adminUrl:url('postgres',credentials.admin),
    appUrl:url('tracker_app_login',credentials.app),authUrl:url('tracker_auth_login',credentials.auth),
    stop:async()=>{await stopDatabase();started=false;await releaseAlias();},
    async provisionRoles() {
      const admin=new pg.Client({connectionString:url('postgres',credentials.admin)});await admin.connect();
      try {
        await admin.query(await readFile(new URL('../prisma/setup-roles.sql',import.meta.url),'utf8'));
        // Passwords are server-generated hex, never user input or command-line arguments.
        for(const [login,role,password] of [['tracker_app_login','preorder_app',credentials.app],['tracker_auth_login','preorder_auth',credentials.auth]]) {
          if(!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[login])).rowCount) await admin.query(`CREATE ROLE ${login} LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${password}'`);
          await admin.query(`GRANT ${role} TO ${login}`);
        }
      } finally {await admin.end();}
    },
  };
  }catch(error){if(started)await stopDatabase();await releaseAlias();throw error;}
}



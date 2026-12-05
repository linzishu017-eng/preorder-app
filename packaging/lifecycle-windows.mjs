import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {readFile,readdir,access} from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=process.argv[2];if(!root)throw Error('Supply isolated test package path.');
const child=spawn(join(root,'runtime/node.exe'),[join(root,'app/packaging/portable.mjs'),'--no-browser'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe','ipc'],env:{...process.env,TEMP:join(root,'temp'),TMP:join(root,'temp')}});
let output='';child.stdout.on('data',x=>{output+=x;process.stdout.write(x);});child.stderr.on('data',x=>{output+=x;process.stderr.write(x);});
const exited=new Promise((ok,fail)=>{child.on('error',fail);child.on('exit',code=>ok(code));});
try{
 await Promise.race([new Promise(ok=>child.on('message',m=>{if(m?.type==='ready')ok();})),exited.then(code=>{throw Error('Exited before ready '+code);}),new Promise((_,fail)=>{setTimeout(()=>fail(Error('Startup timeout')),60000).unref();})]);
 const r=await fetch('http://localhost:5180/api/auth/login',{method:'POST',headers:{Origin:'http://localhost:5180','Content-Type':'application/json'},body:JSON.stringify({email:'portable-a@example.test',password:'Portable isolated test 123!'})});
 assert.equal(r.status,200,'Account must survive restart');
 const data=await r.json();const products=await fetch('http://localhost:5180/api/products',{headers:{Authorization:'Bearer '+data.accessToken}});assert.ok((await products.json()).items.some(p=>p.name==='Portable test product'));
 child.stdin.write('\n');
 assert.equal(await exited,0);assert.match(output,/Automatic backup verified:/);
 const backups=await readdir(join(root,'backups'));assert.ok(backups.length);
 const m=JSON.parse(await readFile(join(root,'backups',backups.sort().at(-1),'manifest.json'),'utf8'));assert.ok(m.files.length>100);
 await assert.rejects(access(join(root,'app/local-data/postgresql/runtime.lock')));await assert.rejects(access(join(root,'app/local-data/postgresql/pgdata/postmaster.pid')));
 console.log('PASS: persisted login/product, ENTER shutdown, verified backup, database stopped and lease released.');
}finally{if(child.exitCode===null&&child.connected)child.send({type:'shutdown'});await exited;}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
const origin='http://localhost:5180';
const page=await fetch(origin);assert.equal(page.status,200);assert.match(await page.text(),/id="root"/);
assert.equal((await fetch(origin+'/app/local-data/postgresql/credentials.json')).status,404);
assert.equal((await fetch(origin+'/api/health',{headers:{Origin:'https://untrusted.example'}})).status,403);
const hostStatus=await new Promise((ok,fail)=>{http.get(origin+'/api/health',{headers:{Host:'untrusted.example'}},r=>{r.resume();r.on('end',()=>ok(r.statusCode));}).on('error',fail);});assert.equal(hostStatus,403);
async function request(path,body,token){const r=await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers:{Origin:origin,...(body?{'Content-Type':'application/json','Idempotency-Key':randomUUID()}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json()};}
const password='Portable isolated test 123!';
const a=await request('/auth/register',{email:'portable-a@example.test',password,displayName:'Portable A',defaultCurrency:'MYR',timeZone:'Asia/Singapore'});assert.equal(a.status,201,JSON.stringify(a.body));
const b=await request('/auth/register',{email:'portable-b@example.test',password,displayName:'Portable B',defaultCurrency:'MYR',timeZone:'Asia/Singapore'});assert.equal(b.status,201);
const token=a.body.accessToken;
const product=await request('/products',{name:'Portable test product'},token);assert.equal(product.status,201);
assert.equal((await request('/products/'+product.body.id,undefined,b.body.accessToken)).status,404);
const login=await request('/auth/login',{email:'portable-a@example.test',password});assert.equal(login.status,200);
assert.equal((await request('/local/backup-status',undefined,token)).status,200);
console.log('PASS: bundled static UI, secret path rejection, Host/Origin checks, registration, login, product creation, owner isolation and backup-status API.');

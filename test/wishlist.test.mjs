import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.mjs';
import {testDatabase} from './helpers/database.mjs';
import {validate} from '../src/validation.mjs';
test('Wishlist privacy, filtering, versions, atomic conversion and retry protection',async()=>{
 const db=await testDatabase(),errors=[],origin='http://localhost:5173';
 const server=createApp({db,config:{secret:'wishlist-test-secret-at-least-32-bytes',frontendOrigin:origin,userRateLimit:10000},onError:e=>errors.push(e)}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));let user;
 async function req(path,body,method=body?'POST':'GET',who=user,key=randomUUID()){const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method,headers:{Origin:origin,'Content-Type':'application/json','Idempotency-Key':key,...(who?{Authorization:`Bearer ${who.accessToken}`}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json(),replayed:r.headers.get('idempotency-replayed')};}
 async function ok(...args){const r=await req(...args);assert.ok(r.status<300,JSON.stringify(r.body)+errors.map(e=>e.stack).join());return r.body;}
 try{
 const register=email=>({email,password:'Wishlist test password!',displayName:'Wishlist QA',defaultCurrency:'MYR',timeZone:'UTC'});
 user=await ok('/auth/register',register('wish@example.test'));const other=await ok('/auth/register',register('other-wish@example.test'));
 const seller=await ok('/sellers',{name:'Store'}),product=await ok('/products',{name:'Figure'});
 const body={name:'Planned Figure',brand:'Example',currency:'MYR',priority:'HIGH',expectedPrice:'123.45',sellerId:seller.id};
 const createKey=randomUUID(),a=await ok('/wishlist',body,'POST',user,createKey);validate('WishlistItem',a);assert.equal(a.expectedPrice,'123.45');assert.equal((await req('/wishlist',body,'POST',user,createKey)).replayed,'true');
 assert.equal((await req('/wishlist',undefined,'GET',null)).status,401);
 assert.equal((await req('/wishlist/'+a.id,undefined,'GET',other)).status,404);assert.equal((await ok('/wishlist',undefined,'GET',other)).items.length,0);
 assert.equal((await req('/wishlist',body,'POST',other)).status,404);
 const b=await ok('/wishlist',{name:'Second',currency:'USD',priority:'LOW'});
 assert.equal((await ok('/wishlist?priority=HIGH&q=example')).items[0].id,a.id);
 const first=await ok('/wishlist?limit=1');assert.ok(first.page.hasMore);assert.equal((await ok('/wishlist?limit=1&cursor='+encodeURIComponent(first.page.nextCursor))).items.length,1);
 assert.equal((await req('/wishlist?limit=1&priority=HIGH&cursor='+encodeURIComponent(first.page.nextCursor))).status,422);
 const patched=await ok('/wishlist/'+a.id,{version:a.version,expectedPrice:null,notes:'Updated'},'PATCH');assert.equal(patched.expectedPrice,null);
 assert.equal((await req('/wishlist/'+a.id,{version:a.version,name:'Stale'},'PATCH')).status,409);
 let archived=await ok('/wishlist/'+b.id+'/archive',{version:b.version});assert.equal((await ok('/wishlist')).items.length,1);assert.equal((await ok('/wishlist?archived=true')).items[0].id,b.id);
 const preorder={sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'100.00'}],initialPayment:{type:'FINAL',amount:'150.00',method:'CASH',paidOn:'2026-01-01'}};
 assert.equal((await req('/wishlist/'+b.id+'/convert',{version:archived.version,preorder})).status,409);
 await ok('/wishlist/'+b.id+'/restore',{version:archived.version});
 assert.equal((await req('/wishlist/'+a.id+'/convert',{version:patched.version,preorder:{...preorder,discount:'200.00'}})).status,422);
 assert.equal((await ok('/wishlist/'+a.id)).convertedPreorderId,null);assert.equal((await ok('/preorders')).items.length,0);
 const key=randomUUID(),conversion={version:patched.version,preorder};
 const results=await Promise.all([req('/wishlist/'+a.id+'/convert',conversion,'POST',user,key),req('/wishlist/'+a.id+'/convert',conversion,'POST',user,key)]);
 assert.deepEqual(results.map(r=>r.status),[201,201],JSON.stringify(results)+errors.map(e=>e.stack).join());assert.deepEqual(results[0].body,results[1].body);validate('Preorder',results[0].body);assert.equal(results[0].body.summary.balance,'-50.00');
 assert.equal((await ok('/preorders')).items.length,1);assert.equal((await ok('/wishlist/'+a.id)).convertedPreorderId,results[0].body.id);
 assert.equal((await req('/wishlist/'+a.id+'/convert',conversion)).status,409);
 assert.equal((await req('/wishlist/'+a.id+'/convert',conversion,'POST',other,key)).status,404);
 assert.equal((await req('/wishlist/'+a.id,{version:patched.version+1,name:'Change converted'},'PATCH')).status,409);
 assert.deepEqual(errors,[]);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});

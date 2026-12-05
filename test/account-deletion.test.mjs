import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {testDatabase} from './helpers/database.mjs';
import {createApp} from '../src/app.mjs';
import {cleanupExpiredAccounts} from '../src/account-cleanup.mjs';

test('Account suspension, recovery and durable purge',async t=>{
 const db=await testDatabase(),errors=[],origin='http://localhost:5173';
 const server=createApp({db,config:{secret:'account-deletion-test-secret-32-bytes-long',frontendOrigin:origin,secureCookies:false,userRateLimit:1000},onError:e=>errors.push(e)}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const base=`http://127.0.0.1:${server.address().port}/api`,password='Test account password 123!';
 let user,other,product;
 async function req(path,body,session=user){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','Idempotency-Key':randomUUID(),...(session?{Authorization:'Bearer '+session.accessToken}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json()};}
 const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
 const creds={email:'deletion@example.test',password},deletion={...creds,confirmation:'DELETE'};
 try{
  user=ok(await req('/auth/register',{...creds,displayName:'Deletion test',defaultCurrency:'MYR',timeZone:'Asia/Singapore'},null),201);
  other=ok(await req('/auth/register',{...creds,email:'retained@example.test',displayName:'Other',defaultCurrency:'MYR',timeZone:'Asia/Singapore'},null),201);
  product=ok(await req('/products',{name:'Private figure'}),201);
  const seller=ok(await req('/sellers',{name:'Private store'}),201);
  const order=ok(await req('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'100.00'}],initialPayment:{type:'FINAL',amount:'100.00',method:'CASH',paidOn:'2026-01-01'}}),201);
  const unit=ok(await req('/inventory?ownershipStatus=INCOMING&preorderId='+order.id)).items[0];
  ok(await req('/preorders/'+order.id+'/receive',{preorderVersion:order.version,unitIds:[unit.id],receivedOn:'2026-01-02',condition:'NEW'}));
  ok(await req('/sales',{unitIds:[unit.id],saleDate:'2026-01-03',salePrice:'150.00'}),201);
  await t.test('password and explicit confirmation required; ordinary role cannot purge',async()=>{
   assert.equal((await req('/auth/delete-account',{...deletion,password:'wrong'})).status,401);
   assert.equal((await req('/auth/delete-account',{...deletion,confirmation:'delete'})).status,422);
   await assert.rejects(()=>db.business(user.user.id,tx=>tx.query('SELECT purge_expired_account($1)',[user.user.id])),/permission denied/);
   assert.equal((await db.auth(tx=>tx.one('SELECT purge_expired_account($1) AS value',[user.user.id]))).value,false);
  });
  let deadline;
  await t.test('deactivation revokes sessions and preserves deadline on retry',async()=>{
   const result=ok(await req('/auth/delete-account',deletion));deadline=result.deletionDueAt;
   assert.equal(ok(await req('/auth/delete-account',deletion)).deletionDueAt,deadline);
   assert.equal((await req('/me')).status,401);
   assert.equal((await req('/products',{name:'Blocked'})).status,401);
   assert.equal((await req('/auth/login',creds)).body.error.code,'ACCOUNT_PENDING_DELETION');
   ok(await req('/me',undefined,other));
   await assert.rejects(()=>db.business(user.user.id,tx=>tx.query('SELECT 1')),/sign in again/i);
   assert.deepEqual(await cleanupExpiredAccounts(db),{purged:0,filesRemoved:0});
  });
  await t.test('explicit recovery preserves data but never revives old sessions',async()=>{
   const old=user;user=ok(await req('/auth/restore-account',creds));
   assert.equal((await req('/me',undefined,old)).status,401);
   assert.equal(ok(await req('/products/'+product.id)).name,'Private figure');
   assert.equal((await req('/auth/restore-account',creds)).status,409);
  });
  const key=randomUUID();
  await t.test('expired recovery is rejected; purge removes only the due owner',async()=>{
   ok(await req('/auth/delete-account',deletion));
   // Test-only clock fixture: modify the isolated in-memory database as its administrator.
   await db.engine.query("UPDATE users SET deletion_requested_at=now()-interval '31 days',deletion_due_at=now()-interval '1 day' WHERE id=$1",[user.user.id]);
   const attachment=randomUUID();
   await db.engine.query("INSERT INTO attachments(id,user_id,product_id,storage_key,original_filename,mime_type,size_bytes) VALUES($1,$2,$3,$4,'test.png','image/png',10)",[attachment,user.user.id,product.id,key]);
   await db.engine.query('UPDATE products SET image_attachment_id=$1 WHERE id=$2',[attachment,product.id]);
   assert.equal((await req('/auth/restore-account',creds)).status,410);
   const result=await cleanupExpiredAccounts(db);assert.equal(result.purged,1);
   assert.equal((await db.engine.query('SELECT id FROM users WHERE id=$1',[user.user.id])).rows.length,0);
   for(const table of ['products','sellers','preorders','payment_entries','sales','sale_items','inventory_units','attachments','activity_events','auth_sessions','idempotency_requests']){
    assert.equal((await db.engine.query(`SELECT id FROM ${table} WHERE user_id=$1`,[user.user.id])).rows.length,0,table);
   }
   ok(await req('/me',undefined,other));
  });
  await t.test('file cleanup retries after failure and is repeat-safe',async()=>{
   await assert.rejects(()=>cleanupExpiredAccounts(db,{remove:async()=>{throw Error('simulated disk failure');}}),/simulated/);
   const removed=[];
   assert.equal((await cleanupExpiredAccounts(db,{remove:async k=>removed.push(k)})).filesRemoved,1);
   assert.deepEqual(removed,[key]);
   assert.deepEqual(await cleanupExpiredAccounts(db,{remove:async()=>assert.fail('already removed')}),{purged:0,filesRemoved:0});
  });
  assert.deepEqual(errors,[]);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});

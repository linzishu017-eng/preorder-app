import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { createApp } from '../src/app.mjs';
import { testDatabase } from './helpers/database.mjs';
import { contract } from '../src/validation.mjs';
import { createThrottle } from '../src/auth.mjs';

const ajv=new Ajv({strict:false});addFormats(ajv);ajv.addSchema(contract,'contract');
function conforms(name,body) {const fn=ajv.getSchema(`contract#/components/schemas/${name}`);assert.ok(fn(body),JSON.stringify(fn.errors));}
const origin='http://localhost:5173',password='A strong test password 123';
const payment=amount=>({type:'ADDITIONAL',amount,paidOn:'2026-01-02',method:'BANK_TRANSFER'});
test('HTTP API: login, catalog, preorders, payments and retry semantics',async t=>{
  const db=await testDatabase(),errors=[];
  const app=createApp({db,config:{secret:'test-only-secret-that-is-longer-than-32-bytes',frontendOrigin:origin,secureCookies:false,userRateLimit:10000},onError:e=>errors.push(e)});
  const server=app.listen(0,'localhost');await new Promise(r=>server.once('listening',r));
  const base=`http://localhost:${server.address().port}/api`;
  async function request(path,{method='GET',body,user,key,headers={}}={}) {
    const h={Origin:origin,...headers};
    if(user) h.Authorization=`Bearer ${user.accessToken}`;
    if(key) h['Idempotency-Key']=key;
    if(body!==undefined) h['Content-Type']='application/json';
    const response=await fetch(base+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});
    const data=response.status===204?null:await response.json();
    assert.ok(response.headers.get('x-request-id'));assert.match(response.headers.get('cache-control'),/no-store/);
    if(response.status>=400) conforms('Error',data);
    return {status:response.status,body:data,headers:response.headers};
  }
  const create=(path,body,user,key=randomUUID())=>request(path,{method:'POST',body,user,key});
  const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  let a,b,aCookie,order,product,seller;
  try {
    await t.test('registers isolated users and rejects duplicate email',async()=>{
      for(const label of ['a','b']) {
        const r=await create('/auth/register',{email:`${label}@example.test`,password,displayName:label,defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'});
        const user=ok(r,201);conforms('AuthResult',user);
        assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.match(r.headers.get('set-cookie'),/SameSite=Lax/);
        if(label==='a'){a=user;aCookie=r.headers.get('set-cookie').split(';')[0];}else b=user;
      }
      const duplicate=await create('/auth/register',{email:' A@example.test ',password,displayName:'A',defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'});
      assert.equal(duplicate.status,409);
      assert.equal((await request('/me')).status,401);
      conforms('User',ok(await request('/me',{user:a})));
    });
    await t.test('rejects invalid origin, credentials, UTF-8 password length, time zone and extra fields',async()=>{
      assert.equal((await request('/auth/login',{method:'POST',body:{email:'a@example.test',password},headers:{Origin:'https://evil.example'}})).status,403);
      assert.equal((await create('/auth/login',{email:'a@example.test',password:'wrong'})).status,401);
      const registration={email:'c@example.test',password,displayName:'C',defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'};
      assert.equal((await create('/auth/register',{...registration,password:'界'.repeat(25)})).status,422);
      assert.equal((await create('/auth/register',{...registration,timeZone:'Invalid/Zone'})).status,422);
      assert.equal((await create('/auth/register',{...registration,userId:a.user.id})).status,422);
    });
    await t.test('creates catalog and replays equivalent null defaults',async()=>{
      const key=randomUUID();const r=await create('/products',{name:'Collector Figure',brand:'Studio'},a,key);product=ok(r,201);conforms('Product',product);
      const again=await create('/products',{brand:'Studio',name:'Collector Figure',notes:null,description:null,sku:null,variant:null,category:null},a,key);
      assert.deepEqual(ok(again,201),product);assert.equal(again.headers.get('idempotency-replayed'),'true');
      assert.equal((await create('/products',{name:'Different'},a,key)).status,409);
      seller=ok(await create('/sellers',{name:'Figure Store'},a),201);conforms('Seller',seller);
    });
    await t.test('requires keys and rejects unknown fields, unsafe URLs and empty patches',async()=>{
      assert.equal((await request('/products',{method:'POST',user:a,body:{name:'No key'}})).status,400);
      assert.equal((await create('/products',{name:'Wrong',userId:b.user.id},a)).status,422);
      assert.equal((await create('/sellers',{name:'Wrong',website:'javascript:alert(1)'},a)).status,422);
      assert.equal((await request(`/products/${product.id}`,{method:'PATCH',user:a,key:randomUUID(),body:{version:1}})).status,422);
    });
    await t.test('creates order, physical units and initial deposit atomically',async()=>{
      const body={sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:3,unitPrice:'333.33'}],otherPurchaseFee:'0.01',initialPayment:{...payment('300.00'),type:'DEPOSIT'}};
      const key=randomUUID();order=ok(await create('/preorders',body,a,key),201);conforms('Preorder',order);
      assert.equal(order.summary.orderTotal,'1000.00');assert.equal(order.summary.balance,'700.00');assert.equal(order.summary.paymentStatus,'DEPOSIT_PAID');
      assert.deepEqual(ok(await create('/preorders',body,a,key),201),order);
      const rows=await db.business(a.user.id,tx=>tx.rows('SELECT acquisition_cost_minor FROM inventory_units WHERE user_id=$1',[a.user.id]));
      assert.equal(rows.length,3);assert.equal(rows.reduce((s,r)=>s+BigInt(r.acquisition_cost_minor),0n),100000n);
    });
    await t.test('returns identical not-found errors for foreign and absent resources',async()=>{
      for(const path of [`/preorders/${order.id}`,`/products/${product.id}`,`/sellers/${seller.id}`,`/preorders/${order.id}/payments`]) {
        const r=await request(path,{user:b});assert.equal(r.status,404);assert.equal(r.body.error.code,'RESOURCE_NOT_FOUND');
      }
      const foreign=await create(`/preorders/${order.id}/payments`,payment('10.00'),b);
      const absent=await create(`/preorders/${randomUUID()}/payments`,payment('10.00'),b);
      assert.equal(foreign.status,404);assert.deepEqual({...foreign.body.error,requestId:''},{...absent.body.error,requestId:''});
      assert.equal((await create('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'1.00'}]},b)).status,404);
      for(const path of ['/products','/sellers','/preorders','/payments']) assert.equal(ok(await request(path,{user:b})).items.length,0);
    });
    await t.test('allows overpayment and returns original result after later payments',async()=>{
      const first=ok(await create(`/preorders/${order.id}/payments`,payment('500.00'),a),201);assert.equal(first.summary.balance,'200.00');
      const key=randomUUID();const r=await create(`/preorders/${order.id}/payments`,payment('300.00'),a,key);const body=ok(r,201);conforms('PaymentResult',body);
      assert.equal(body.summary.balance,'-100.00');assert.equal(body.summary.paymentStatus,'OVERPAID');
      await create(`/preorders/${order.id}/payments`,payment('1.00'),a);
      const replay=await create(`/preorders/${order.id}/payments`,payment('300.00'),a,key);assert.deepEqual(ok(replay,201),body);
      assert.equal((await create(`/preorders/${order.id}/payments`,payment('301.00'),a,key)).status,409);
      assert.equal(ok(await request(`/preorders/${order.id}`,{user:a})).summary.balance,'-101.00');
    });
    await t.test('same-key concurrent HTTP submissions yield one payment, distinct keys both persist',async()=>{
      const key=randomUUID(),path=`/preorders/${order.id}/payments`;
      const results=await Promise.all(Array.from({length:4},()=>create(path,payment('2.00'),a,key)));
      results.forEach(r=>ok(r,201));assert.equal(new Set(results.map(r=>r.body.payment.id)).size,1);
      const distinct=await Promise.all([create(path,payment('2.00'),a),create(path,payment('2.00'),a)]);
      assert.notEqual(ok(distinct[0],201).payment.id,ok(distinct[1],201).payment.id);
    });
    await t.test('rejects malformed money, future/invalid dates and extra balance without reserving key',async()=>{
      const path=`/preorders/${order.id}/payments`;
      for(const amount of ['0.00','-1.00','1e2','1.1',1,' 1.00','1000000000000.00']) assert.equal((await create(path,payment(amount),a)).status,422);
      for(const paidOn of ['2026-02-30','2999-01-01']) assert.equal((await create(path,{...payment('1.00'),paidOn},a)).status,422);
      assert.equal((await create(path,{...payment('1.00'),balance:'0.00'},a)).status,422);
      const key=randomUUID();assert.equal((await create(path,payment('0.00'),a,key)).status,422);ok(await create(path,payment('1.00'),a,key),201);
    });
    await t.test('refund cap rolls back reservation and allows corrected retry',async()=>{
      const key=randomUUID(),path=`/preorders/${order.id}/refunds`;
      const body={amount:'99999.00',paidOn:'2026-01-02',method:'CASH'};
      assert.equal((await create(path,body,a,key)).status,422);
      const r=ok(await create(path,{...body,amount:'108.00'},a,key),201);assert.equal(r.summary.balance,'0.00');
    });
    await t.test('metadata retry precedes stale-version check and keeps snapshots',async()=>{
      const current=ok(await request(`/preorders/${order.id}`,{user:a}));
      const key=randomUUID(),body={version:current.version,notes:'Updated note'},path=`/preorders/${order.id}`;
      const updated=ok(await request(path,{method:'PATCH',user:a,key,body}));
      assert.deepEqual(ok(await request(path,{method:'PATCH',user:a,key,body})),updated);
      assert.equal((await request(path,{method:'PATCH',user:a,key:randomUUID(),body})).status,409);
      ok(await request(`/products/${product.id}`,{method:'PATCH',user:a,key:randomUUID(),body:{version:product.version,name:'Renamed'}}));
      assert.equal(ok(await request(path,{user:a})).lines[0].productNameSnapshot,'Collector Figure');
    });
    await t.test('corrects and voids ledger entries with full-ledger validation',async()=>{
      const p=ok(await create(`/preorders/${order.id}/payments`,payment('20.00'),a),201);
      const key=randomUUID(),body={preorderVersion:p.preorderVersion,reason:'Recorded wrong amount',replacement:payment('10.00')};
      const corrected=ok(await create(`/payments/${p.payment.id}/corrections`,body,a,key));assert.equal(corrected.summary.balance,'-10.00');
      assert.deepEqual(ok(await create(`/payments/${p.payment.id}/corrections`,body,a,key)),corrected);
      assert.ok(ok(await request(`/payments/${p.payment.id}`,{user:a})).voidedAt);
      const v=ok(await create(`/payments/${corrected.payment.id}/void`,{preorderVersion:corrected.preorderVersion,reason:'Duplicate real-world entry'},a));assert.equal(v.summary.balance,'0.00');
      assert.equal((await request(`/payments/${p.payment.id}`,{user:b})).status,404);
    });
    await t.test('rolls back invalid initial payment with no orphan order, units or idempotency reservation',async()=>{
      const before=await db.business(a.user.id,tx=>tx.one('SELECT count(*)::int AS count FROM preorders'));
      const r=await create('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'1.00'}],initialPayment:{...payment('1.00'),paidOn:'2999-01-01'}},a);
      assert.equal(r.status,422);
      assert.deepEqual(await db.business(a.user.id,tx=>tx.one('SELECT count(*)::int AS count FROM preorders')),before);
    });
    await t.test('supports cancellation settlement with refunds, rejects new payments',async()=>{
      const o=ok(await create('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'1000.00'}],initialPayment:payment('500.00')},a),201);
      const cancelled=ok(await create(`/preorders/${o.id}/cancel`,{version:o.version,cancelledOn:'2026-01-02',retainedLoss:'200.00',reason:'Order cancelled',refund:{amount:'300.00',paidOn:'2026-01-02',method:'CASH'}},a));
      assert.equal(cancelled.summary.refundExpected,'0.00');assert.equal(cancelled.deadline.status,'NOT_APPLICABLE');
      assert.equal((await create(`/preorders/${o.id}/payments`,payment('1.00'),a)).status,409);
      assert.equal((await create(`/preorders/${o.id}/refunds`,{amount:'1.00',paidOn:'2026-01-02',method:'CASH'},a)).status,422);
    });
    await t.test('pagination is signed, scoped to user and bound to filters',async()=>{
      for(const name of ['Second Figure','Third Figure']) ok(await create('/products',{name},a),201);
      const first=ok(await request('/products?limit=1',{user:a}));conforms('ProductPage',first);assert.equal(first.page.hasMore,true);
      const next=ok(await request(`/products?limit=1&cursor=${first.page.nextCursor}`,{user:a}));assert.notEqual(next.items[0].id,first.items[0].id);
      assert.equal((await request(`/products?limit=1&cursor=${first.page.nextCursor}`,{user:b})).status,422);
      assert.equal((await request(`/products?limit=2&cursor=${first.page.nextCursor}`,{user:a})).status,422);
      assert.equal((await request('/products?unknown=x',{user:a})).status,422);
      assert.equal(ok(await request('/preorders?paymentStatus=FULLY_PAID',{user:a})).items.length,1);
      conforms('PaymentPage',ok(await request('/payments?includeVoided=true',{user:a})));
    });
    await t.test('archive/restore and pricing correction preserve existing payment history',async()=>{
      const current=ok(await request(`/products/${product.id}`,{user:a}));
      const archived=ok(await create(`/products/${product.id}/archive`,{version:current.version},a));
      const body={sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:2,unitPrice:'100.00'}],initialPayment:payment('150.00')};
      assert.equal((await create('/preorders',body,a)).status,409);
      ok(await create(`/products/${product.id}/restore`,{version:archived.version},a));
      let o=ok(await create('/preorders',body,a),201);
      o=ok(await create(`/preorders/${o.id}/goods-status`,{version:o.version,status:'MERCHANT_RECEIVED',merchantReceivedOn:'2026-01-02'},a));
      assert.equal(o.summary.paymentStatus,'FINAL_PAYMENT_PENDING');
      assert.equal((await create(`/preorders/${o.id}/goods-status`,{version:o.version,status:'WAITING_PRODUCTION'},a)).status,409);
      const correction={version:o.version,unitPrices:o.lines.map(l=>({lineId:l.id,unitPrice:'50.00'})),discount:'0.00',purchaseShipping:'0.01',otherPurchaseFee:'0.00',depositRequired:null,reason:'Corrected original price'};
      o=ok(await create(`/preorders/${o.id}/pricing-corrections`,correction,a));
      assert.equal(o.summary.balance,'-49.99');assert.equal(o.summary.netPaid,'150.00');
      const units=await db.business(a.user.id,tx=>tx.rows('SELECT acquisition_cost_minor FROM inventory_units WHERE preorder_line_id=$1',[o.lines[0].id]));
      assert.equal(units.reduce((s,u)=>s+BigInt(u.acquisition_cost_minor),0n),10001n);
    });
    await t.test('void cannot make net paid negative and refund correction is direction-specific',async()=>{
      const o=ok(await create('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'100.00'}]},a),201);
      const paid=ok(await create(`/preorders/${o.id}/payments`,payment('100.00'),a),201);
      const refund=ok(await create(`/preorders/${o.id}/refunds`,{amount:'80.00',paidOn:'2026-01-02',method:'CASH'},a),201);
      assert.equal((await create(`/payments/${paid.payment.id}/void`,{preorderVersion:refund.preorderVersion,reason:'Invalid removal'},a)).status,422);
      assert.equal(ok(await request(`/payments/${paid.payment.id}`,{user:a})).voidedAt,null);
      const replacement={amount:'50.00',paidOn:'2026-01-02',method:'CASH'};
      const corrected=ok(await create(`/refunds/${refund.payment.id}/corrections`,{preorderVersion:refund.preorderVersion,reason:'Actual refund was lower',replacement},a));
      assert.equal(corrected.summary.netPaid,'50.00');
      assert.equal((await create(`/payments/${corrected.payment.id}/corrections`,{preorderVersion:corrected.preorderVersion,reason:'Wrong direction',replacement:payment('50.00')},a)).status,409);
    });
    await t.test('transport errors and unsupported fields remain English JSON errors',async()=>{
      let response=await fetch(base+'/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{'});assert.equal(response.status,400);conforms('Error',await response.json());
      response=await fetch(base+'/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:'text'});assert.equal(response.status,415);
      response=await fetch(base+'/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({text:'x'.repeat(270000)})});assert.equal(response.status,413);
      conforms('Message',ok(await request('/health')));
    });
    await t.test('refresh requires CSRF; rotates cookie; reuse revokes family and access',async()=>{
      const login=await create('/auth/login',{email:'a@example.test',password});const auth=ok(login);
      const cookie=login.headers.get('set-cookie').split(';')[0];
      const csrf=ok(await request('/auth/csrf',{headers:{Cookie:cookie}}));assert.equal(csrf.csrfToken,auth.csrfToken);
      const browserCsrf=await fetch(base+'/auth/csrf',{headers:{Cookie:cookie,Referer:origin+'/workspace'}});assert.equal(browserCsrf.status,200);assert.equal((await browserCsrf.json()).csrfToken,auth.csrfToken);
      for(const Referer of ['https://evil.example/',origin+'.evil.example/','not-a-url']){const denied=await fetch(base+'/auth/csrf',{headers:{Cookie:cookie,Referer}});assert.equal(denied.status,403);}
      assert.equal((await fetch(base+'/auth/csrf',{headers:{Cookie:cookie}})).status,403);
      assert.equal((await request('/auth/refresh',{method:'POST',headers:{Cookie:cookie}})).status,400);
      assert.equal((await request('/auth/refresh',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':'wrong'}})).status,403);
      const headers={Cookie:cookie,'X-CSRF-Token':auth.csrfToken};
      const rotated=ok(await request('/auth/refresh',{method:'POST',headers}));conforms('AuthResult',rotated);
      assert.equal((await request('/me',{user:auth})).status,401);
      assert.equal((await request('/me',{user:rotated})).status,200);
      assert.equal((await request('/auth/refresh',{method:'POST',headers})).status,401);
      assert.equal((await request('/me',{user:rotated})).status,401);
    });
    await t.test('logout revokes session and clears cookie',async()=>{
      const r=await request('/auth/logout',{method:'POST',headers:{Cookie:aCookie,'X-CSRF-Token':a.csrfToken}});assert.equal(r.status,204);
      assert.match(r.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
      assert.equal((await request('/me',{user:a})).status,401);
    });
    assert.deepEqual(errors,[],'No unexpected server errors.');
  } finally {await new Promise(r=>server.close(r));await db.close();}
});

test('throttle returns Retry-After and expires its window',()=>{
  let time=1000;const throttle=createThrottle(()=>time);throttle('key',1,60);
  assert.throws(()=>throttle('key',1,60),e=>e.status===429&&e.retryAfter===60);
  time+=60000;throttle('key',1,60);
});

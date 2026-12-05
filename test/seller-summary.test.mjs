import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.mjs';
import {testDatabase} from './helpers/database.mjs';
import {validate} from '../src/validation.mjs';
import {minor} from '../src/money.mjs';

test('Seller statistics: equal item allocation, exact cents, ledger and isolation',async()=>{
 const db=await testDatabase(),errors=[],origin='http://localhost:5173';
 const server=createApp({db,config:{secret:'seller-summary-test-secret-at-least-32-bytes',frontendOrigin:origin,userRateLimit:10000},onError:e=>errors.push(e)}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 let user;
 async function req(path,body,who=user){const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','Idempotency-Key':randomUUID(),...(who?{Authorization:`Bearer ${who.accessToken}`}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json()};}
 async function ok(path,body){const r=await req(path,body);assert.ok(r.status<300,JSON.stringify(r));return r.body;}
 const sum=async seller=>{const s=await ok(`/sellers/${seller.id}/summary`);validate('SellerSummary',s);return s;};
 const totals=s=>s.totalsByCurrency.find(t=>t.currency==='MYR');
 try{
  user=await ok('/auth/register',{email:'summary-a@example.test',password:'Summary password 123!',displayName:'A',defaultCurrency:'MYR',timeZone:'Asia/Singapore'});
  const other=(await req('/auth/register',{email:'summary-b@example.test',password:'Summary password 123!',displayName:'B',defaultCurrency:'MYR',timeZone:'Asia/Singapore'},null)).body;
  const a=await ok('/sellers',{name:'A'}),b=await ok('/sellers',{name:'B'}),p=await ok('/products',{name:'Product'});
  assert.deepEqual(await sum(a),{preorderCount:0,completedOrderCount:0,totalsByCurrency:[]});
  assert.equal((await req(`/sellers/${a.id}/summary`,undefined,null)).status,401);
  assert.equal((await req(`/sellers/${a.id}/summary`,undefined,other)).status,404);
  assert.equal((await req(`/sellers/${randomUUID()}/summary`,undefined,other)).status,404);
  assert.equal((await req(`/sellers/${a.id}/summary?unknown=1`)).status,422);
  const pay=amount=>({type:'FINAL',amount,paidOn:'2026-01-02',method:'CASH'});
  const order=async(s,quantity,price,paid,currency='MYR')=>ok('/preorders',{sellerId:s.id,currency,orderDate:'2026-01-01',lines:[{productId:p.id,quantity,unitPrice:price}],...(paid?{initialPayment:pay(paid)}:{})});
  const oa=await order(a,2,'100.00','250.00'),ob=await order(b,1,'200.00','200.00');
  await order(a,1,'40.00',null);await order(a,1,'7.00',null,'USD');
  assert.equal(totals(await sum(a)).toPay,'40.00');assert.equal(totals(await sum(a)).overpaid,'50.00');
  const units=[];
  for(const o of [oa,ob]){const list=await ok(`/inventory?ownershipStatus=INCOMING&preorderId=${o.id}`);units.push(...list.items);await ok(`/preorders/${o.id}/receive`,{preorderVersion:o.version,unitIds:list.items.map(u=>u.id),receivedOn:'2026-01-03',condition:'NEW'});}
  assert.equal((await sum(a)).completedOrderCount,1);assert.equal(totals(await sum(a)).inventoryCost,'200.00');
  const sale=await ok('/sales',{unitIds:units.map(u=>u.id),saleDate:'2026-01-04',salePrice:'470.01',sellingFee:'20.00',shippingFee:'0.00',otherCost:'0.00'});
  const first=units.slice().sort((x,y)=>x.id.localeCompare(y.id))[0];
  const profitA=10000n+(first.sellerId===a.id?1n:0n),profitB=-5000n+(first.sellerId===b.id?1n:0n);
  assert.equal(minor(totals(await sum(a)).realizedProfit),profitA);assert.equal(minor(totals(await sum(b)).realizedProfit),profitB);
  assert.equal(profitA+profitB,minor(sale.profit));assert.equal(totals(await sum(a)).inventoryCost,'0.00');
  await ok(`/sales/${sale.id}/void`,{version:sale.version,reason:'QA void'});
  assert.equal(totals(await sum(a)).realizedProfit,'0.00');assert.equal(totals(await sum(a)).inventoryCost,'200.00');
  const negative=await ok('/sales',{unitIds:units.map(u=>u.id),saleDate:'2026-01-04',salePrice:'0.00',sellingFee:'0.01',shippingFee:'0.00',otherCost:'0.00'});
  assert.equal(minor(totals(await sum(a)).realizedProfit),-20000n-(first.sellerId===a.id?1n:0n));
  assert.equal(minor(totals(await sum(a)).realizedProfit)+minor(totals(await sum(b)).realizedProfit),minor(negative.profit));
  await ok(`/preorders/${oa.id}/refunds`,{amount:'50.00',paidOn:'2026-01-05',method:'CASH'});
  assert.equal(totals(await sum(a)).netPaid,'200.00');assert.equal(totals(await sum(a)).overpaid,'0.00');
  const cancelled=await order(b,1,'90.00','60.00');
  await ok(`/preorders/${cancelled.id}/cancel`,{version:cancelled.version,cancelledOn:'2026-01-05',retainedLoss:'10.00',reason:'QA cancellation'});
  await ok(`/preorders/${cancelled.id}/refunds`,{amount:'50.00',paidOn:'2026-01-05',method:'CASH'});
  const sb=await sum(b);assert.equal(sb.preorderCount,2);assert.equal(sb.completedOrderCount,1);assert.equal(totals(sb).netPaid,'210.00');assert.equal(totals(sb).toPay,'0.00');
  assert.equal((await sum(a)).totalsByCurrency.find(t=>t.currency==='USD').toPay,'7.00');
  const extra=await ok(`/preorders/${oa.id}/payments`,pay('10.00'));
  assert.equal(totals(await sum(a)).netPaid,'210.00');
  await ok(`/payments/${extra.payment.id}/void`,{preorderVersion:extra.preorderVersion,reason:'Duplicate entry'});
  assert.equal(totals(await sum(a)).netPaid,'200.00');
  assert.equal(totals(await sum(a)).overpaid,'0.00');
  const multi=await ok('/preorders',{sellerId:a.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:p.id,quantity:2,unitPrice:'10.00'},{productId:p.id,quantity:1,unitPrice:'30.00'}],initialPayment:pay('10.00')});
  await ok(`/preorders/${multi.id}/payments`,pay('5.00'));
  assert.equal(totals(await sum(a)).netPaid,'215.00');
  assert.equal(totals(await sum(a)).toPay,'75.00');
  assert.deepEqual(errors,[]);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.mjs';
import {testDatabase} from './helpers/database.mjs';
import {encodeCsv,csvCell,dateRange} from '../src/reports.mjs';
import {validate} from '../src/validation.mjs';

test('CSV escaping, formula protection and hard row limit',()=>{
 assert.equal(csvCell('=1+1'),'"\'=1+1"');assert.equal(csvCell(' \t@SUM(1)'),'"\' \t@SUM(1)"');assert.equal(csvCell('a,"b"\nc'),'"a,""b""\nc"');
 assert.ok(encodeCsv(['id'],Array.from({length:10000},()=>['x'])).startsWith('\uFEFF'));
 assert.throws(()=>encodeCsv(['id'],Array.from({length:10001},()=>['x'])),e=>e.code==='EXPORT_LIMIT_EXCEEDED');
 assert.throws(()=>dateRange({from:'2020-01-01'},{timeZone:'UTC'}));assert.throws(()=>dateRange({from:'2020-01-01',to:'2030-01-02'},{timeZone:'UTC'}));
});
test('Reports and exports: exact totals, filters, lifecycle and isolation',async()=>{
 const db=await testDatabase(),errors=[],origin='http://localhost:5173',server=createApp({db,config:{secret:'reports-test-secret-at-least-32-bytes',frontendOrigin:origin,userRateLimit:10000},onError:e=>errors.push(e)}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));let user;
 async function req(path,body,who=user){const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','Idempotency-Key':randomUUID(),...(who?{Authorization:`Bearer ${who.accessToken}`}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,headers:r.headers,body:r.headers.get('content-type')?.includes('text/csv')?await r.text():await r.json()};}
 async function ok(path,body){const r=await req(path,body);assert.ok(r.status<300,JSON.stringify(r.body)+errors.map(e=>e.message).join());return r.body;}
 const report=async(kind,extra='')=>{const r=await ok(`/reports/${kind}?currency=MYR${extra}`);validate('Report',r);return r;};
 try{
 user=await ok('/auth/register',{email:'reports@example.test',password:'Reports test password!',displayName:'Reports',defaultCurrency:'MYR',timeZone:'Asia/Singapore'});
 const other=(await req('/auth/register',{email:'other-reports@example.test',password:'Reports test password!',displayName:'Other',defaultCurrency:'MYR',timeZone:'UTC'},null)).body;
 const seller=await ok('/sellers',{name:'=Secret Store'}),product=await ok('/products',{name:'Figure',category:'Figures'});
 const pay=amount=>({type:'FINAL',amount,paidOn:'2026-01-02',method:'CASH',reference:'=1+1'});
 const order=await ok('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:2,unitPrice:'100.00'}],initialPayment:pay('300.00')});
 await ok(`/preorders/${order.id}/refunds`,{amount:'50.00',paidOn:'2026-01-03',method:'CASH'});
 const extra=await ok(`/preorders/${order.id}/payments`,pay('10.00'));await ok(`/payments/${extra.payment.id}/void`,{preorderVersion:extra.preorderVersion,reason:'Test duplicate'});
 assert.deepEqual((await report('spending','&from=2026-01-01&to=2026-01-31')).rows,[{label:'2026-01',currency:'MYR',count:2,amount:'250.00'}]);
 assert.equal((await report('outstanding')).rows.length,0);assert.equal((await report('aging')).rows.length,0);
 assert.equal((await report('preorder-status')).rows[0].count,1);assert.equal((await report('preorder-status')).rows[0].amount,'0.00');
 const units=(await ok(`/inventory?ownershipStatus=INCOMING&preorderId=${order.id}`)).items,current=await ok(`/preorders/${order.id}`);
 await ok(`/preorders/${order.id}/receive`,{preorderVersion:current.version,unitIds:units.map(u=>u.id),receivedOn:'2026-01-04',condition:'NEW'});
 assert.equal((await report('inventory')).rows[0].amount,'200.00');
 const sale=await ok('/sales',{unitIds:[units[0].id],saleDate:'2026-01-05',salePrice:'150.01',sellingFee:'10.00'});
 const sales=await report('sales','&from=2026-01-01&to=2026-01-31');assert.equal(sales.rows.find(r=>r.label.startsWith('PROFIT:')).amount,'40.01');assert.equal((await report('inventory')).rows[0].amount,'100.00');
 await ok(`/sales/${sale.id}/void`,{version:sale.version,reason:'Test void'});assert.equal((await report('sales','&from=2026-01-01&to=2026-01-31')).rows.length,0);
 const debt=await ok('/preorders',{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',finalPaymentDueDate:'2026-01-10',lines:[{productId:product.id,quantity:1,unitPrice:'25.00'}]});
 assert.equal((await report('outstanding')).rows[0].amount,'25.00');assert.equal((await report('aging')).rows[0].label,'OVERDUE_31_PLUS');
 assert.equal((await ok('/reports/spending?currency=USD&from=2026-01-01&to=2026-01-31')).rows.length,0);
 for(const path of ['/reports/spending','/reports/spending?currency=MYR&from=2026-01-01','/reports/inventory?currency=MYR&from=2026-01-01&to=2026-01-31','/exports/payments?unknown=x','/exports/payments?from=2020-01-01&to=2031-01-01'])assert.equal((await req(path)).status,422,path);
 assert.equal((await req('/reports/spending?currency=MYR',undefined,null)).status,401);
 for(const entity of ['preorders','inventory','sales','payments']){
  const result=await req(`/exports/${entity}?currency=MYR`);assert.equal(result.status,200,entity+errors.map(e=>e.message).join());assert.match(result.headers.get('content-disposition'),/attachment/);assert.match(result.headers.get('cache-control'),/no-store/);assert.ok(result.body.includes('MYR'));
  const foreign=await req(`/exports/${entity}`,undefined,other);assert.equal(foreign.status,200);assert.equal(foreign.body.trim().split('\r\n').length,1);
 }
 assert.ok((await ok('/exports/preorders')).includes("'=Secret Store"));assert.ok((await ok('/exports/payments')).includes("'=1+1"));assert.ok((await ok('/exports/payments')).includes('FINAL'));
 assert.equal((await ok('/exports/payments?from=2025-01-01&to=2025-12-31')).trim().split('\r\n').length,1);
 assert.equal((await req('/exports/users')).status,404);assert.equal((await req('/reports/spending?currency=MYR&from=2026-01-01&to=2026-01-31',undefined,other)).body.rows.length,0);
 await ok(`/preorders/${debt.id}/cancel`,{version:debt.version,cancelledOn:'2026-01-11',retainedLoss:'0.00',reason:'Test'});assert.equal((await report('outstanding')).rows.length,0);
 assert.deepEqual(errors,[]);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});



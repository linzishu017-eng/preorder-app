import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { createApp } from '../src/app.mjs';
import { contract } from '../src/validation.mjs';
import { testDatabase } from './helpers/database.mjs';

test('Shipping, receipt, inventory and resale HTTP lifecycle',async t=>{
  const db=await testDatabase(),errors=[],origin='http://localhost:5173';
  const ajv=new Ajv({strict:false});addFormats(ajv);ajv.addSchema(contract,'contract');
  const check=(name,value)=>{const v=ajv.getSchema(`contract#/components/schemas/${name}`);assert.ok(v(value),JSON.stringify(v.errors));return value;};
  const server=createApp({db,config:{secret:'lifecycle-test-secret-longer-than-32-bytes',frontendOrigin:origin,secureCookies:false,userRateLimit:10000},onError:e=>errors.push(e)}).listen(0,'localhost');
  await new Promise(r=>server.once('listening',r));
  const base=`http://localhost:${server.address().port}/api`;
  let a,b,product,seller,order,units,shipment,sale;
  async function req(path,{method='GET',body,user=a,key=randomUUID()}={}) {
    const r=await fetch(base+path,{method,headers:{Origin:origin,...(user?{Authorization:`Bearer ${user.accessToken}`}:{ }),'Content-Type':'application/json','Idempotency-Key':key},body:body===undefined?undefined:JSON.stringify(body)});
    const data=r.status===204?null:await r.json();if(r.status>=400)check('Error',data);
    return {status:r.status,body:data,headers:r.headers};
  }
  const post=(path,body,options={})=>req(path,{method:'POST',body,...options});
  const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const get=async(path)=>ok(await req(path));
  const incoming=async id=>(await get(`/inventory?ownershipStatus=INCOMING&preorderId=${id}`)).items;
  const newOrder=async(quantity=3,currency='MYR',paid=true)=>ok(await post('/preorders',{sellerId:seller.id,currency,orderDate:'2026-01-01',lines:[{productId:product.id,quantity,unitPrice:'100.00'}],...(paid?{initialPayment:{type:'FINAL',amount:`${quantity*100}.00`,paidOn:'2026-01-02',method:'CASH'}}:{})}),201);
  const sellBody=ids=>({unitIds:ids,saleDate:'2026-01-05',salePrice:'200.00',sellingFee:'10.00',shippingFee:'5.00',otherCost:'2.00'});
  try {
    for(const label of ['a','b']) {
      const u=ok(await post('/auth/register',{email:`life-${label}@example.test`,password:'Lifecycle password 123',displayName:label,defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'},{user:null}),201);
      if(label==='a')a=u;else b=u;
    }
    product=ok(await post('/products',{name:'Figure',brand:'Studio',category:'Collectibles'}),201);seller=ok(await post('/sellers',{name:'Store'}),201);
    order=await newOrder();units=await incoming(order.id);assert.equal(units.length,3);units.forEach(u=>check('InventoryUnit',u));
    await t.test('shipment unit ownership, duplicate IDs and payment prerequisites',async()=>{
      assert.equal((await post(`/preorders/${order.id}/shipments`,{unitIds:[units[0].id,units[0].id]})).status,422);
      assert.equal((await post(`/preorders/${order.id}/shipments`,{unitIds:[units[0].id,units[0].id.toUpperCase()]})).status,422);
      assert.equal((await post(`/preorders/${order.id}/shipments`,{unitIds:[units[0].id]},{user:b})).status,404);
      const unpaid=await newOrder(1,'MYR',false),unpaidUnits=await incoming(unpaid.id);
      assert.equal((await post(`/preorders/${unpaid.id}/shipments`,{unitIds:[unpaidUnits[0].id]})).status,409);
      assert.equal((await post(`/preorders/${order.id}/shipments`,{unitIds:[unpaidUnits[0].id]})).status,404);
      const receipt=ok(await post(`/preorders/${unpaid.id}/receive`,{preorderVersion:unpaid.version,unitIds:[unpaidUnits[0].id],receivedOn:'2026-01-03',condition:'NEW'}));
      assert.equal(receipt.preorder.summary.balance,'100.00');assert.equal(receipt.units[0].ownershipStatus,'IN_STOCK');
    });
    await t.test('assigns physical units once and replays creation',async()=>{
      const key=randomUUID(),body={unitIds:[units[0].id,units[1].id],courier:'Local Courier'};
      shipment=check('Shipment',ok(await post(`/preorders/${order.id}/shipments`,body,{key}),201));
      assert.equal(shipment.status,'PREPARING');assert.equal(shipment.trackingNumber,null);
      assert.deepEqual(ok(await post(`/preorders/${order.id}/shipments`,body,{key}),201),shipment);
      assert.equal((await post(`/preorders/${order.id}/shipments`,{unitIds:[units[0].id]})).status,409);
      check('ShipmentPage',await get(`/preorders/${order.id}/shipments`));
    });
    await t.test('shipping moves forward with optional tracking and dates',async()=>{
      shipment=ok(await req(`/shipments/${shipment.id}`,{method:'PATCH',body:{version:shipment.version,status:'SHIPPED'}}));
      assert.equal((await get(`/preorders/${order.id}`)).goodsStatus,'SHIPPED');
      assert.equal((await req(`/shipments/${shipment.id}`,{method:'PATCH',body:{version:shipment.version,status:'PREPARING'}})).status,409);
      assert.equal((await req(`/shipments/${shipment.id}`,{method:'DELETE',body:{version:shipment.version}})).status,409);
      assert.equal((await req(`/shipments/${shipment.id}`,{user:b})).status,404);
    });
    await t.test('partial receipt updates existing units and same-key retry replays before version',async()=>{
      const current=await get(`/preorders/${order.id}`),body={preorderVersion:current.version,unitIds:[units[0].id],receivedOn:'2026-01-03',condition:'NEW'},key=randomUUID();
      const result=check('ReceiveResult',ok(await post(`/preorders/${order.id}/receive`,body,{key})));
      assert.equal(result.preorder.goodsStatus,'IN_TRANSIT');assert.equal(result.units[0].ownershipStatus,'IN_STOCK');
      assert.deepEqual(ok(await post(`/preorders/${order.id}/receive`,body,{key})),result);
      assert.equal((await post(`/preorders/${order.id}/receive`,{...body,preorderVersion:result.preorder.version})).status,409);
      assert.equal((await incoming(order.id)).length,2);
      assert.equal((await get(`/shipments/${shipment.id}`)).status,'IN_TRANSIT');
    });
    await t.test('last assigned receipt completes shipment; direct receipt completes order',async()=>{
      let current=await get(`/preorders/${order.id}`);
      ok(await post(`/preorders/${order.id}/receive`,{preorderVersion:current.version,unitIds:[units[1].id],receivedOn:'2026-01-04',condition:'OPENED'}));
      const delivered=await get(`/shipments/${shipment.id}`);assert.equal(delivered.status,'DELIVERED');assert.equal(delivered.actualDeliveryOn,'2026-01-04');
      current=await get(`/preorders/${order.id}`);assert.equal(current.goodsStatus,'IN_TRANSIT');
      const done=ok(await post(`/preorders/${order.id}/receive`,{preorderVersion:current.version,unitIds:[units[2].id],receivedOn:'2026-01-04',condition:'NEW'}));
      assert.equal(done.preorder.goodsStatus,'DELIVERED');assert.equal(done.units[0].shipmentId,null);
      assert.equal((await db.business(a.user.id,tx=>tx.one('SELECT count(*)::int AS n FROM inventory_units WHERE preorder_line_id=$1',[order.lines[0].id]))).n,3);
    });
    await t.test('inventory lists filter and paginate without exposing other owners',async()=>{
      const result=check('InventoryUnitPage',await get(`/inventory?preorderId=${order.id}&limit=1&sort=acquisitionCost:asc`));assert.equal(result.page.hasMore,true);
      const next=await get(`/inventory?preorderId=${order.id}&limit=1&sort=acquisitionCost:asc&cursor=${result.page.nextCursor}`);assert.notEqual(next.items[0].id,result.items[0].id);
      assert.equal((await req(`/inventory/${units[0].id}`,{user:b})).status,404);
      assert.equal(ok(await req('/inventory',{user:b})).items.length,0);
      assert.equal((await get(`/inventory?preorderId=${order.id}&q=Figure&brand=Studio&category=Collectibles&minCost=100.00&maxCost=100.00`)).items.length,3);
      assert.equal((await req('/inventory?minCost=2.00&maxCost=1.00')).status,422);
      let unit=await get(`/inventory/${units[0].id}`);
      unit=check('InventoryUnit',ok(await req(`/inventory/${unit.id}`,{method:'PATCH',body:{version:unit.version,condition:'OPENED',notes:'Checked packaging'}})));
      assert.equal(unit.condition,'OPENED');
      assert.equal((await req(`/inventory/${unit.id}`,{method:'PATCH',body:{version:unit.version,acquisitionCost:'0.00'}})).status,422);
    });
    await t.test('resale records fees and cost snapshot, computes exact profit and prevents resale',async()=>{
      const body=sellBody([units[0].id]),key=randomUUID();sale=check('Sale',ok(await post('/sales',body,{key}),201));
      assert.equal(sale.totalAcquisitionCost,'100.00');assert.equal(sale.netProceeds,'183.00');assert.equal(sale.profit,'83.00');
      assert.deepEqual(ok(await post('/sales',body,{key}),201),sale);
      assert.equal((await post('/sales',body)).status,409);
      const unit=await get(`/inventory/${units[0].id}`);assert.equal(unit.ownershipStatus,'SOLD');assert.equal(unit.activeSaleId,sale.id);assert.equal(unit.daysHeld,2);
      assert.equal((await req(`/sales/${sale.id}`,{user:b})).status,404);
      assert.equal((await post('/sales',sellBody([units[1].id]),{user:b})).status,404);
      check('SalePage',await get('/sales?profit=POSITIVE&category=Collectibles&q=Figure'));
    });
    await t.test('sale correction rolls back on invalid replacement and preserves history on success',async()=>{
      assert.equal((await post(`/sales/${sale.id}/corrections`,{version:sale.version,reason:'Wrong date',replacement:{...sellBody([units[0].id]),saleDate:'2025-01-01'}})).status,422);
      assert.equal((await get(`/sales/${sale.id}`)).voidedAt,null);assert.equal((await get(`/inventory/${units[0].id}`)).activeSaleId,sale.id);
      const old=sale;const body={version:sale.version,reason:'Corrected price',replacement:{unitIds:[units[0].id,units[1].id],saleDate:'2026-01-05',salePrice:'150.00'}},key=randomUUID();
      sale=check('Sale',ok(await post(`/sales/${old.id}/corrections`,body,{key})));
      assert.equal(sale.profit,'-50.00');assert.ok((await get(`/sales/${old.id}`)).voidedAt);
      assert.deepEqual(ok(await post(`/sales/${old.id}/corrections`,body,{key})),sale);
      assert.equal((await get('/sales?profit=NEGATIVE')).items[0].id,sale.id);
    });
    await t.test('sale void restores stock once and old sale remains queryable',async()=>{
      const body={version:sale.version,reason:'Sale did not complete'},key=randomUUID();
      const result=check('Sale',ok(await post(`/sales/${sale.id}/void`,body,{key})));assert.ok(result.voidedAt);
      assert.deepEqual(ok(await post(`/sales/${sale.id}/void`,body,{key})),result);
      assert.equal((await post(`/sales/${sale.id}/void`,{...body,version:result.version})).status,409);
      assert.equal((await get(`/inventory/${units[0].id}`)).ownershipStatus,'IN_STOCK');
      assert.equal((await get('/sales')).items.length,0);assert.equal((await get('/sales?includeVoided=true')).items.length,2);
    });
    await t.test('rejects mixed currency, duplicate units and future sales; allows zero-price disposal',async()=>{
      const foreign=await newOrder(1,'USD'),u=(await incoming(foreign.id))[0];
      ok(await post(`/preorders/${foreign.id}/receive`,{preorderVersion:foreign.version,unitIds:[u.id],receivedOn:'2026-01-03',condition:'NEW'}));
      assert.equal((await post('/sales',sellBody([units[0].id,u.id]))).status,422);
      assert.equal((await post('/sales',sellBody([units[0].id,units[0].id]))).status,422);
      assert.equal((await post('/sales',{...sellBody([units[0].id]),saleDate:'2999-01-01'})).status,422);
      assert.equal(ok(await post('/sales',{unitIds:[u.id],saleDate:'2026-01-04',salePrice:'0.00'}),201).profit,'-100.00');
    });
    await t.test('unsent shipment deletion releases assignment and retries return 204',async()=>{
      const o=await newOrder(1),u=(await incoming(o.id))[0];
      const s=ok(await post(`/preorders/${o.id}/shipments`,{unitIds:[u.id]}),201),key=randomUUID(),options={method:'DELETE',body:{version:s.version},key};
      await db.business(a.user.id,tx=>tx.query("INSERT INTO notifications(id,user_id,preorder_id,shipment_id,kind,scheduled_for) VALUES($1,$2,$3,$4,'SHIPMENT_DELIVERY_SOON','2026-01-05')",[randomUUID(),a.user.id,o.id,s.id]));
      ok(await req(`/shipments/${s.id}`,options),204);ok(await req(`/shipments/${s.id}`,options),204);
      assert.equal((await req(`/shipments/${s.id}`,{...options,user:b})).status,404);
      assert.equal((await req(`/shipments/${s.id}`)).status,404);assert.equal((await get(`/inventory/${u.id}`)).shipmentId,null);
      ok(await post(`/preorders/${o.id}/shipments`,{unitIds:[u.id]}),201);
    });
    await t.test('non-sale transfer keeps history and fixes holding duration',async()=>{
      const u=await get(`/inventory/${units[2].id}`),body={version:u.version,transferredOn:'2026-01-06',reason:'Gift to a friend'};
      const result=check('InventoryUnit',ok(await post(`/inventory/${u.id}/transfer`,body)));assert.equal(result.ownershipStatus,'TRANSFERRED');assert.equal(result.daysHeld,2);
      assert.equal((await post('/sales',sellBody([u.id]))).status,409);
    });
    assert.deepEqual(errors,[]);
  }finally {await new Promise(r=>server.close(r));await db.close();}
});

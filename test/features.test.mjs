import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,rm,readdir,utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { PDFDocument,PDFName,PDFString } from 'pdf-lib';
import { createApp } from '../src/app.mjs';
import { privateStorage,cleanupPrivateStorage } from '../src/attachments.mjs';
import { digest } from '../src/idempotency.mjs';
import { contract } from '../src/validation.mjs';
import { today } from '../src/money.mjs';
import { testDatabase } from './helpers/database.mjs';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

test('Overview, search, account, reminders and private attachments',async t=>{
  const db=await testDatabase(),root=await mkdtemp(join(tmpdir(),'preorder-features-')),delivered=[],errors=[];
  const config={secret:'features-secret-at-least-thirty-two-bytes',frontendOrigin:'http://localhost:5173',secureCookies:false,userRateLimit:10000,storage:privateStorage(root),resetDelivery:async m=>delivered.push(m)};
  const server=createApp({db,config,onError:e=>{errors.push(e);console.error(e);}}).listen(0,'localhost');await new Promise(r=>server.once('listening',r));config.apiOrigin=`http://localhost:${server.address().port}`;
  const ajv=new Ajv({strict:false});addFormats(ajv);ajv.addSchema(contract,'contract');
  const check=(name,value)=>{const v=ajv.getSchema(`contract#/components/schemas/${name}`);assert.ok(v(value),JSON.stringify(v.errors));return value;};
  let a,b,p,s,o,pay;
  const password='Original password 123!';
  async function req(path,{method='GET',body,user=a,key=randomUUID(),form}={}){
    const r=await fetch(config.apiOrigin+'/api'+path,{method,headers:{Origin:config.frontendOrigin,...(user?{Authorization:`Bearer ${user.accessToken}`}:{ }),'Idempotency-Key':key,...(!form?{'Content-Type':'application/json'}:{})},body:form||(body===undefined?undefined:JSON.stringify(body))});
    return {status:r.status,body:r.status===204?null:await r.json(),headers:r.headers};
  }
  const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const post=(path,body,opts={})=>req(path,{method:'POST',body,...opts});
  const get=async(path,opts)=>ok(await req(path,opts));
  try {
    for(const email of ['features-a@example.test','features-b@example.test']){const u=ok(await post('/auth/register',{email,password,displayName:'Collector',defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'},{user:null}),201);if(!a)a=u;else b=u;}
    p=ok(await post('/products',{name:'Blue Figure',brand:'Studio'}),201);s=ok(await post('/sellers',{name:'Blue Store'}),201);
    const day=today(a.user.timeZone);
    const orderBody={sellerId:s.id,currency:'MYR',orderDate:'2026-01-01',finalPaymentDueDate:day,lines:[{productId:p.id,quantity:1,unitPrice:'200.00'}]};
    o=ok(await post('/preorders',orderBody),201);
    ok(await post('/preorders',{...orderBody,initialPayment:{type:'FINAL',amount:'300.00',paidOn:'2026-01-01',method:'CASH'}}),201);
    await t.test('overview separates debt and overpayment, preserves currency and owner boundaries',async()=>{
      const view=check('Overview',await get('/overview'));assert.equal(view.incoming,2);assert.equal(view.owned,0);
      assert.equal(view.totalsByCurrency[0].toPay,'200.00');assert.equal(view.totalsByCurrency[0].overpaid,'100.00');assert.equal(view.totalsByCurrency[0].netPaid,'300.00');
      assert.equal(view.upcoming.length,1);assert.equal(view.upcoming[0].preorderId,o.id);
      const empty=check('Overview',await get('/overview',{user:b}));assert.equal(empty.incoming,0);assert.deepEqual(empty.totalsByCurrency,[]);
      ok(await post('/preorders',{...orderBody,currency:'USD'}),201);assert.equal((await get('/overview')).totalsByCurrency.length,2);
    });
    await t.test('search validates required parameters and binds cursors to owner and filters',async()=>{
      assert.equal((await req('/search')).status,422);
      const first=check('SearchHitPage',await get('/search?q=Blue&limit=1'));assert.equal(first.page.hasMore,true);
      const cursor=encodeURIComponent(first.page.nextCursor),next=await get('/search?q=Blue&limit=1&cursor='+cursor);assert.notEqual(first.items[0].id,next.items[0].id);
      assert.equal((await req('/search?q=Blue&limit=1&cursor='+cursor,{user:b})).status,422);
      assert.equal((await req('/search?q=Other&limit=1&cursor='+cursor)).status,422);
      assert.equal((await get('/search?q=Blue',{user:b})).items.length,0);assert.equal((await get('/search?q=Blue&entityType=PRODUCT')).items.length,1);
      check('ActivityPage',await get('/activity?from=2020-01-01&to=2099-01-01'));
    });
    await t.test('preferences, reminder refresh, read replay and payment resolution',async()=>{
      let pref=check('Preferences',await get('/me/preferences'));assert.equal(pref.dueSoonDays,3);
      const key=randomUUID(),body={version:pref.version,dueSoonDays:5};pref=ok(await req('/me/preferences',{method:'PATCH',body,key}));assert.deepEqual(ok(await req('/me/preferences',{method:'PATCH',body,key})),pref);
      assert.equal((await req('/me/preferences',{method:'PATCH',body})).status,409);
      let list=check('NotificationPage',await get('/notifications'));const n=list.items.find(n=>n.preorderId===o.id);assert.equal(n.kind,'PAYMENT_DUE_TODAY');
      assert.deepEqual((await get('/notifications')).items.map(n=>n.id),list.items.map(n=>n.id));
      const readKey=randomUUID(),marked=ok(await post(`/notifications/${n.id}/read`,undefined,{key:readKey}));assert.ok(marked.readAt);assert.deepEqual(ok(await post(`/notifications/${n.id}/read`,undefined,{key:readKey})),marked);
      assert.equal((await post(`/notifications/${n.id}/read`,undefined,{user:b})).status,404);
      const result=ok(await post(`/preorders/${o.id}/payments`,{type:'FINAL',amount:'300.00',paidOn:'2026-01-01',method:'CASH'}),201);pay=result.payment;
      list=await get('/notifications');assert.ok(list.items.find(x=>x.id===n.id).resolvedAt);
      pref=ok(await req('/me/preferences',{method:'PATCH',body:{version:pref.version,inAppReminders:false}}));assert.equal((await get('/notifications?unreadOnly=true')).items.length,0);
    });
    await t.test('profile version checks and defaults do not rewrite historical currencies',async()=>{
      const key=randomUUID(),body={version:a.user.version,displayName:'Updated collector',defaultCurrency:'USD'};
      const updated=check('User',ok(await req('/me',{method:'PATCH',body,key})));assert.equal(updated.displayName,body.displayName);
      assert.deepEqual(ok(await req('/me',{method:'PATCH',body,key})),updated);assert.equal((await req('/me',{method:'PATCH',body})).status,409);
      assert.equal((await get(`/preorders/${o.id}`)).currency,'MYR');assert.equal((await get('/me',{user:b})).displayName,'Collector');
    });
    await t.test('overview tracks receipt, sale costs and voided profit without multiplying ledger totals',async()=>{
      const stockOrder=ok(await post('/preorders',{...orderBody,lines:[{productId:p.id,quantity:2,unitPrice:'100.00'}]}),201);
      const units=(await get(`/inventory?ownershipStatus=INCOMING&preorderId=${stockOrder.id}`)).items;
      ok(await post(`/preorders/${stockOrder.id}/receive`,{preorderVersion:stockOrder.version,unitIds:units.map(u=>u.id),receivedOn:'2026-01-02',condition:'NEW'}));
      const sale=ok(await post('/sales',{unitIds:[units[0].id],saleDate:'2026-01-03',salePrice:'200.00',sellingFee:'10.00'}),201);
      let view=check('Overview',await get('/overview')),totals=view.totalsByCurrency.find(x=>x.currency==='MYR');assert.equal(view.owned,1);assert.equal(totals.inventoryCost,'100.00');assert.equal(totals.realizedProfit,'90.00');assert.equal(totals.sold,1);assert.equal(totals.salesRevenue,'200.00');assert.equal(view.recentSales[0].id,sale.id);assert.ok(view.recentSales[0].units[0].productName);assert.deepEqual((await get('/overview',{user:b})).recentSales,[]);
      assert.equal(totals.netPaid,'600.00');
      ok(await post(`/sales/${sale.id}/void`,{version:sale.version,reason:'Cancelled resale'}));view=await get('/overview');totals=view.totalsByCurrency.find(x=>x.currency==='MYR');assert.equal(view.owned,2);assert.equal(totals.inventoryCost,'200.00');assert.equal(totals.realizedProfit,'0.00');assert.equal(totals.sold,0);assert.equal(totals.salesRevenue,'0.00');assert.deepEqual(view.recentSales,[]);
      const bundle=ok(await post('/sales',{unitIds:units.map(u=>u.id),saleDate:'2026-01-04',salePrice:'150.00',sellingFee:'5.00'}),201);view=check('Overview',await get('/overview'));totals=view.totalsByCurrency.find(x=>x.currency==='MYR');assert.equal(totals.sold,2);assert.equal(totals.salesRevenue,'150.00');assert.equal(totals.realizedProfit,'-55.00');assert.equal(view.recentSales[0].units.length,2);assert.equal(view.totalsByCurrency.find(x=>x.currency==='USD').salesRevenue,'0.00');ok(await post('/sales/'+bundle.id+'/void',{version:bundle.version,reason:'Regression cleanup'}));
    });
    await t.test('reminders respect dates, preference windows and cancellation',async()=>{
      const yesterday=new Date(Date.parse(day)-86400000).toISOString().slice(0,10),tomorrow=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
      let target=ok(await post('/preorders',{...orderBody,finalPaymentDueDate:yesterday}),201);
      let pref=await get('/me/preferences');pref=ok(await req('/me/preferences',{method:'PATCH',body:{version:pref.version,inAppReminders:true,dueSoonDays:0}}));
      let n=(await get('/notifications')).items.find(n=>n.preorderId===target.id && !n.resolvedAt);assert.equal(n.kind,'PAYMENT_OVERDUE');
      target=ok(await req(`/preorders/${target.id}`,{method:'PATCH',body:{version:target.version,finalPaymentDueDate:tomorrow}}));assert.ok((await get('/notifications')).items.find(x=>x.id===n.id).resolvedAt);
      assert.equal((await get('/notifications?unreadOnly=true')).items.some(x=>x.preorderId===target.id),false);
      pref=ok(await req('/me/preferences',{method:'PATCH',body:{version:pref.version,dueSoonDays:2}}));n=(await get('/notifications?unreadOnly=true')).items.find(x=>x.preorderId===target.id);assert.equal(n.kind,'PAYMENT_DUE_SOON');
      const before=(await get('/overview')).incoming;ok(await post(`/preorders/${target.id}/cancel`,{version:target.version,cancelledOn:day,retainedLoss:'0.00',reason:'No longer wanted'}));
      assert.equal((await get('/overview')).incoming,before-1);assert.ok((await get('/notifications')).items.find(x=>x.id===n.id).resolvedAt);
    });
    await t.test('private image/PDF upload, validation, replay, access and deletion',async()=>{
      const png=await sharp({create:{width:4,height:4,channels:3,background:'blue'}}).png().toBuffer();
      const upload=(bytes,type='image/png',parentType='PRODUCT',parentId=p.id,opts={})=>{const form=new FormData();form.set('parentType',parentType);form.set('parentId',parentId);form.set('file',new Blob([bytes],{type}),'proof');return req('/attachments',{method:'POST',form,...opts});};
      const key=randomUUID(),attachment=check('Attachment',ok(await upload(png,'image/png','PRODUCT',p.id,{key}),201));
      assert.deepEqual(ok(await upload(png,'image/png','PRODUCT',p.id,{key}),201),attachment);assert.equal((await readdir(root)).length,1);
      assert.equal((await upload(png,'image/png','PRODUCT',p.id,{user:b})).status,404);assert.equal((await upload(Buffer.from('not an image'))).status,422);
      const red=await sharp({create:{width:4,height:4,channels:3,background:'red'}}).png().toBuffer();assert.equal((await upload(red,'image/png','PRODUCT',p.id,{key})).status,409);
      assert.equal((await upload(Buffer.alloc(5*1024*1024+1))).status,413);assert.equal((await upload(Buffer.alloc(10*1024*1024+2),'application/pdf','PAYMENT',pay.id)).status,413);
      assert.equal((await req('/attachments')).status,422);check('AttachmentPage',await get(`/attachments?parentType=PRODUCT&parentId=${p.id}`));
      const link=check('AttachmentLink',await get(`/attachments/${attachment.id}/access`));assert.equal((await fetch(link.url)).status,401);
      assert.equal((await fetch(link.url,{headers:{Authorization:`Bearer ${b.accessToken}`}})).status,404);assert.equal((await fetch(link.url,{headers:{Authorization:`Bearer ${a.accessToken}`}})).status,200);
      const badLink=new URL(link.url);badLink.searchParams.set('expires','1000000000');assert.equal((await fetch(badLink,{headers:{Authorization:`Bearer ${a.accessToken}`}})).status,404);
      assert.equal((await get(`/products/${p.id}`)).imageAttachmentId,attachment.id);
      const replacement=ok(await upload(red),201);assert.equal((await get(`/products/${p.id}`)).imageAttachmentId,replacement.id);
      const delKey=randomUUID();ok(await req(`/attachments/${attachment.id}`,{method:'DELETE',key:delKey}),204);ok(await req(`/attachments/${attachment.id}`,{method:'DELETE',key:delKey}),204);
      assert.equal((await get(`/products/${p.id}`)).imageAttachmentId,replacement.id);ok(await req(`/attachments/${replacement.id}`,{method:'DELETE'}),204);
      assert.equal((await get(`/products/${p.id}`)).imageAttachmentId,null);assert.equal((await readdir(root)).length,0);assert.equal((await fetch(link.url,{headers:{Authorization:`Bearer ${a.accessToken}`}})).status,404);
      const pdf=await PDFDocument.create();pdf.addPage();const bytes=await pdf.save();assert.equal((await upload(bytes,'application/pdf')).status,422);
      assert.ok(pay,'Payment result includes payment');const proof=ok(await upload(bytes,'application/pdf','PAYMENT',pay.id),201);
      pdf.catalog.set(PDFName.of('OpenAction'),pdf.context.obj({S:PDFName.of('JavaScript'),JS:PDFString.of('app.alert(1)')}));assert.equal((await upload(await pdf.save(),'application/pdf','PAYMENT',pay.id)).status,422);
      assert.equal((await upload(Buffer.from('%PDF-fake'),'application/pdf','PAYMENT',pay.id)).status,422);
      const activeKey=(await readdir(root))[0],orphan=await config.storage.put(Buffer.from('orphan')),young=await config.storage.put(Buffer.from('in-flight'));
      const old=new Date(Date.now()-2*86400000);await utimes(join(root,activeKey),old,old);await utimes(join(root,orphan),old,old);
      assert.equal(await cleanupPrivateStorage(db,config.storage),1);assert.deepEqual(new Set(await readdir(root)),new Set([activeKey,young]));
      await config.storage.remove(young);assert.equal((await get(`/attachments?parentType=PAYMENT&parentId=${pay.id}`)).items[0].id,proof.id);
    });
    await t.test('expired reset links leave current sessions valid and hashes do not expose tokens',async()=>{
      ok(await post('/auth/forgot-password',{email:b.user.email},{user:null}),202);const message=delivered.pop();
      const row=await db.auth(tx=>tx.one('SELECT * FROM password_reset_tokens WHERE token_hash=$1',[digest(message.token)]));assert.equal(row.token_hash,digest(message.token));assert.notEqual(row.token_hash,message.token);
      await db.auth(tx=>tx.query("UPDATE password_reset_tokens SET expires_at=now()-interval '1 minute' WHERE id=$1",[row.id]));
      assert.equal((await post('/auth/reset-password',{token:message.token,newPassword:'Expired recovery password 123!'},{user:null})).status,422);assert.equal((await req('/me',{user:b})).status,200);
    });
    await t.test('password reset is generic, single use, revokes sessions and never returns tokens',async()=>{
      const known=await post('/auth/forgot-password',{email:a.user.email},{user:null}),unknown=await post('/auth/forgot-password',{email:'nobody@example.test'},{user:null});assert.equal(known.status,202);assert.deepEqual(known.body,unknown.body);
      assert.equal(delivered.length,1);assert.ok(!JSON.stringify(known.body).includes(delivered[0].token));const newPassword='Changed password 123!';
      ok(await post('/auth/reset-password',{token:delivered[0].token,newPassword},{user:null}));assert.equal((await req('/me')).status,401);assert.equal((await post('/auth/reset-password',{token:delivered[0].token,newPassword},{user:null})).status,422);
      assert.equal((await post('/auth/login',{email:a.user.email,password},{user:null})).status,401);a=ok(await post('/auth/login',{email:a.user.email,password:newPassword},{user:null}));
      assert.equal((await post('/me/password',{currentPassword:'wrong',newPassword:'Another password 123!'})).status,401);ok(await post('/me/password',{currentPassword:newPassword,newPassword:'Another password 123!'}));assert.equal((await req('/me')).status,401);assert.equal((await req('/me',{user:b})).status,200);
    });
    assert.deepEqual(errors,[]);
  } finally {await new Promise(r=>server.close(r));await db.close();await rm(root,{recursive:true,force:true});}
});

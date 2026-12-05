import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir,mkdtemp,readFile,readdir,rm,realpath } from 'node:fs/promises';
import { resolve,sep } from 'node:path';
import net from 'node:net';
import pg from 'pg';
import { nativeCluster,projectRoot } from '../scripts/native-db.mjs';
import { createDatabase } from '../src/db.mjs';
import { createApp } from '../src/app.mjs';
import { privateStorage } from '../src/attachments.mjs';
import { today } from '../src/money.mjs';
import sharp from 'sharp';
import {cleanupExpiredAccounts} from '../src/account-cleanup.mjs';

test('Native PostgreSQL: separate connections and independent API instances',{timeout:60000},async t=>{
  const root=resolve(projectRoot,'local-data');await mkdir(root,{recursive:true});
  const directory=await mkdtemp(resolve(root,'native-test-'));
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  let cluster,db,db2,admin;const servers=[];
  try {
    console.log('Starting isolated PostgreSQL cluster...');
    cluster=await nativeCluster(directory,port);
    console.log('PostgreSQL is ready. Applying migrations...');
    admin=new pg.Client({connectionString:cluster.adminUrl});await admin.connect();
    const migrations=new URL('../prisma/migrations/',import.meta.url);
    for(const name of (await readdir(migrations)).filter(x=>/^\d/.test(x)).sort()) await admin.query(await readFile(new URL(`${name}/migration.sql`,migrations),'utf8'));
    await cluster.provisionRoles();
    console.log('Migrations and restricted accounts are ready. Starting API checks...');
    db=createDatabase(cluster);db2=createDatabase(cluster);await db.checkRoles();await db2.checkRoles();
    const unsafe=createDatabase({appUrl:cluster.adminUrl,authUrl:cluster.adminUrl});
    try {await assert.rejects(()=>unsafe.checkRoles(),/Unsafe/);}finally {await unsafe.close();}
    const delivered=[],errors=[],config={secret:cluster.credentials.secret,frontendOrigin:'http://localhost:5173',secureCookies:false,userRateLimit:1000,storage:privateStorage(resolve(directory,'attachments')),resetDelivery:async m=>delivered.push(m)};
    for(const database of [db,db2]) {const server=createApp({db:database,config,onError:e=>errors.push(e)}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));servers.push(server);}
    config.apiOrigin=`http://127.0.0.1:${servers[0].address().port}`;
    let round=0;
    async function request(path,{body,user,key=randomUUID(),method='POST',form}={}) {
      const server=servers[round++%2];
      const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method,headers:{Origin:config.frontendOrigin,...(!form?{'Content-Type':'application/json'}:{}),'Idempotency-Key':key,...(user?{Authorization:`Bearer ${user.accessToken}`}:{})},body:form||(body===undefined?undefined:JSON.stringify(body))});
      return {status:r.status,body:r.status===204?null:await r.json(),headers:r.headers};
    }
    const ok=(r,status=201)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
    const user=ok(await request('/auth/register',{body:{email:'native@example.test',password:'A native test password 123',displayName:'Native',defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'}}));
    const other=ok(await request('/auth/register',{body:{email:'other@example.test',password:'A native test password 123',displayName:'Other',defaultCurrency:'MYR',timeZone:'Asia/Kuala_Lumpur'}}));
    const product=ok(await request('/products',{user,body:{name:'Figure'}}));const seller=ok(await request('/sellers',{user,body:{name:'Store'}}));
    const order=ok(await request('/preorders',{user,body:{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'200.00'}]}}));
    const payment=amount=>({type:'ADDITIONAL',amount,paidOn:'2026-01-02',method:'CASH'});
    const path=`/preorders/${order.id}/payments`;
    await t.test('same key across two servers persists one ledger row and identical response',async()=>{
      const key=randomUUID();const results=await Promise.all(Array.from({length:8},()=>request(path,{user,key,body:payment('300.00')})));
      for(const r of results) assert.deepEqual(ok(r),results[0].body);
      assert.equal(results.filter(r=>r.headers.get('idempotency-replayed')==='true').length,7);
      assert.equal(results[0].body.summary.balance,'-100.00');
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM payment_entries WHERE preorder_id=$1',[order.id])).rows[0].n,1);
    });
    await t.test('distinct concurrent keys both persist under parent-row lock',async()=>{
      const results=await Promise.all([request(path,{user,body:payment('1.00')}),request(path,{user,body:payment('1.00')})]);
      assert.notEqual(ok(results[0]).payment.id,ok(results[1]).payment.id);
      assert.equal(ok(await request(`/preorders/${order.id}`,{user,method:'GET'}),200).summary.netPaid,'302.00');
    });
    await t.test('concurrent excessive refunds permit only one and fully roll back loser',async()=>{
      const body={amount:'200.00',paidOn:'2026-01-02',method:'CASH'};
      const results=await Promise.all([request(`/preorders/${order.id}/refunds`,{user,body}),request(`/preorders/${order.id}/refunds`,{user,body})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[201,422]);
      assert.equal(ok(await request(`/preorders/${order.id}`,{user,method:'GET'}),200).summary.netPaid,'102.00');
    });
    await t.test('same key with different bodies produces one conflict',async()=>{
      const key=randomUUID();const results=await Promise.all([request(path,{user,key,body:payment('2.00')}),request(path,{user,key,body:payment('3.00')})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal(results.find(r=>r.status===409).body.error.code,'IDEMPOTENCY_CONFLICT');
    });
    await t.test('pooled connections retain no previous owner identity',async()=>{
      const results=await Promise.all(Array.from({length:10},(_,i)=>request(`/preorders/${order.id}`,{user:i%2?user:other,method:'GET'})));
      results.forEach((r,i)=>assert.equal(r.status,i%2?200:404));
      const connection=new pg.Client({connectionString:cluster.appUrl});await connection.connect();
      try {assert.equal((await connection.query('SELECT count(*)::int AS n FROM preorders')).rows[0].n,0);await assert.rejects(()=>connection.query('SELECT password_hash FROM users'),e=>e.code==='42501');}finally{await connection.end();}
    });
    await t.test('lock timeout rolls back request and retry uses the same key successfully',async()=>{
      const locker=new pg.Client({connectionString:cluster.appUrl});await locker.connect();
      const key=randomUUID();
      try {
        await locker.query('BEGIN');await locker.query("SELECT set_config('app.user_id',$1,true)",[user.user.id]);await locker.query('SELECT id FROM preorders WHERE id=$1 FOR UPDATE',[order.id]);
        const blocked=await request(path,{user,key,body:payment('4.00')});assert.equal(blocked.status,409);assert.equal(blocked.headers.get('retry-after'),'1');
        await locker.query('ROLLBACK');
        ok(await request(path,{user,key,body:payment('4.00')}));
      }finally {await locker.query('ROLLBACK');await locker.end();}
    });
    await t.test('competing shipment assignments cannot allocate the same unit twice',async()=>{
      const o=ok(await request('/preorders',{user,body:{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'0.00'}]}}));
      const page=ok(await request(`/inventory?ownershipStatus=INCOMING&preorderId=${o.id}`,{user,method:'GET'}),200),unit=page.items[0];
      const results=await Promise.all([request(`/preorders/${o.id}/shipments`,{user,body:{unitIds:[unit.id]}}),request(`/preorders/${o.id}/shipments`,{user,body:{unitIds:[unit.id]}})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM shipment_lines WHERE preorder_line_id=$1',[unit.preorderLineId])).rows[0].n,1);
    });
    await t.test('simultaneous receipt retries do not duplicate stock; different keys conflict',async()=>{
      const o=ok(await request('/preorders',{user,body:{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:2,unitPrice:'0.00'}]}}));
      const units=ok(await request(`/inventory?ownershipStatus=INCOMING&preorderId=${o.id}`,{user,method:'GET'}),200).items;
      const body={preorderVersion:o.version,unitIds:[units[0].id],receivedOn:'2026-01-03',condition:'NEW'},key=randomUUID();
      const results=await Promise.all([request(`/preorders/${o.id}/receive`,{user,body,key}),request(`/preorders/${o.id}/receive`,{user,body,key})]);
      assert.deepEqual(ok(results[0],200),ok(results[1],200));
      const next={...body,preorderVersion:results[0].body.preorder.version,unitIds:[units[1].id]};
      const distinct=await Promise.all([request(`/preorders/${o.id}/receive`,{user,body:next}),request(`/preorders/${o.id}/receive`,{user,body:next})]);
      assert.deepEqual(distinct.map(r=>r.status).sort(),[200,409]);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM inventory_units WHERE preorder_line_id=$1',[o.lines[0].id])).rows[0].n,2);
    });
    await t.test('two sales racing for one unit have one winner; void restores it once',async()=>{
      const o=ok(await request('/preorders',{user,body:{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'10.00'}]}}));
      const unit=ok(await request(`/inventory?ownershipStatus=INCOMING&preorderId=${o.id}`,{user,method:'GET'}),200).items[0];
      ok(await request(`/preorders/${o.id}/receive`,{user,body:{preorderVersion:o.version,unitIds:[unit.id],receivedOn:'2026-01-03',condition:'NEW'}}),200);
      const body={unitIds:[unit.id],saleDate:'2026-01-04',salePrice:'20.00'};
      const results=await Promise.all([request('/sales',{user,body}),request('/sales',{user,body})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);const sale=results.find(r=>r.status===201).body;
      const key=randomUUID(),voidBody={version:sale.version,reason:'Buyer cancelled'};
      const voids=await Promise.all([request(`/sales/${sale.id}/void`,{user,key,body:voidBody}),request(`/sales/${sale.id}/void`,{user,key,body:voidBody})]);
      assert.deepEqual(ok(voids[0],200),ok(voids[1],200));
      const stock=ok(await request(`/inventory/${unit.id}`,{user,method:'GET'}),200);assert.equal(stock.ownershipStatus,'IN_STOCK');assert.equal(stock.activeSaleId,null);
    });
    await t.test('profile updates with the same version have one winner across servers',async()=>{
      const body={version:user.user.version,displayName:'Updated name'};
      const results=await Promise.all([request('/me',{user,method:'PATCH',body}),request('/me',{user,method:'PATCH',body})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
      const view=ok(await request('/overview',{user,method:'GET'}),200);assert.ok(view.totalsByCurrency.length);
    });
    await t.test('concurrent reminder refresh produces one current reminder',async()=>{
      const due=ok(await request('/preorders',{user,body:{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',finalPaymentDueDate:today('Asia/Kuala_Lumpur'),lines:[{productId:product.id,quantity:1,unitPrice:'200.00'}]}}));
      const results=await Promise.all([request('/notifications',{user,method:'GET'}),request('/notifications',{user,method:'GET'})]);
      const a=ok(results[0],200).items.filter(n=>n.preorderId===due.id),b=ok(results[1],200).items.filter(n=>n.preorderId===due.id);assert.equal(a.length,1);assert.deepEqual(a,b);
      await Promise.all([request(`/preorders/${due.id}/payments`,{user,body:payment('200.00')}),request('/notifications',{user,method:'GET'})]);
      const resolved=ok(await request('/notifications',{user,method:'GET'}),200).items.find(n=>n.id===a[0].id);assert.ok(resolved.resolvedAt);
    });
    await t.test('same-key file uploads create one object and deletion retries remove it once',async()=>{
      const png=await sharp({create:{width:2,height:2,channels:3,background:'blue'}}).png().toBuffer(),key=randomUUID();
      const upload=()=>{const form=new FormData();form.set('parentType','PRODUCT');form.set('parentId',product.id);form.set('file',new Blob([png],{type:'image/png'}),'proof.png');return request('/attachments',{user,key,form});};
      const results=await Promise.all([upload(),upload()]),attachment=ok(results[0]);assert.deepEqual(attachment,ok(results[1]));
      assert.equal((await readdir(resolve(directory,'attachments'))).length,1);
      const delKey=randomUUID(),deletions=await Promise.all([request(`/attachments/${attachment.id}`,{user,key:delKey,method:'DELETE'}),request(`/attachments/${attachment.id}`,{user,key:delKey,method:'DELETE'})]);
      deletions.forEach(r=>ok(r,204));assert.equal((await readdir(resolve(directory,'attachments'))).length,0);
    });
    await t.test('wishlist conversion across servers creates one order for same or competing keys',async()=>{
      const preorder={sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:1,unitPrice:'20.00'}]};
      for(const sameKey of [true,false]){
        const item=ok(await request('/wishlist',{user,body:{name:'Native wish',currency:'MYR',priority:'HIGH'}}));
        const key=randomUUID(),body={version:item.version,preorder},path='/wishlist/'+item.id+'/convert';
        const results=await Promise.all([request(path,{user,body,key}),request(path,{user,body,key:sameKey?key:randomUUID()})]);
        assert.deepEqual(results.map(r=>r.status).sort(),sameKey?[201,201]:[201,409]);
        if(sameKey)assert.deepEqual(results[0].body,results[1].body);
        const count=await admin.query('SELECT count(*)::int AS n FROM preorders WHERE id=(SELECT converted_preorder_id FROM wishlist_items WHERE id=$1)',[item.id]);assert.equal(count.rows[0].n,1);
      }
    });
    await t.test('batch receipt retries across servers do not duplicate stock',async()=>{
      const o=ok(await request('/preorders',{user,body:{sellerId:seller.id,currency:'MYR',orderDate:'2026-01-01',lines:[{productId:product.id,quantity:2,unitPrice:'12.00'}]}}));
      const key=randomUUID(),body={action:'receive',orders:[{id:o.id,version:o.version}],receivedOn:'2026-01-02',condition:'NEW'};
      const results=await Promise.all([request('/preorders/batch',{user,key,body}),request('/preorders/batch',{user,key,body})]);assert.deepEqual(ok(results[0],200),ok(results[1],200));
      const inventory=ok(await request('/inventory?preorderId='+o.id,{user,method:'GET'}),200);assert.equal(inventory.items.length,2);
      const archive={action:'archive',orders:[{id:o.id,version:results[0].body.items[0].version}]};const competing=await Promise.all([request('/preorders/batch',{user,body:archive}),request('/preorders/batch',{user,body:archive})]);assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
    });
    await t.test('competing imports serialize and create one source record',async()=>{
      const body={kind:'preorders',rows:[{externalId:'native-import-1',orderNumber:'NATIVE-IMPORT',seller:'Store',product:'Figure',quantity:'1',unitPrice:'12.00',currency:'MYR',orderDate:'2026-01-01'}]};
      const preview=ok(await request('/imports/preview',{user,body}),200);assert.equal(preview.rows[0].status,'ready');
      const commit={...body,previewToken:preview.previewToken};const results=await Promise.all([request('/imports/commit',{user,body:commit}),request('/imports/commit',{user,body:commit})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
      assert.equal((await admin.query('SELECT count(*)::int n FROM preorders WHERE user_id=$1 AND import_key=$2',[user.user.id,'native-import-1'])).rows[0].n,1);
    });
    await t.test('a reset token can be consumed by only one API instance',async()=>{
      ok(await request('/auth/forgot-password',{body:{email:user.user.email}}),202);
      const body={token:delivered.at(-1).token,newPassword:'A different native password 123'};
      const results=await Promise.all([request('/auth/reset-password',{body}),request('/auth/reset-password',{body})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,422]);
      assert.equal((await request('/me',{user,method:'GET'})).status,401);assert.equal((await request('/me',{user:other,method:'GET'})).status,200);
    });
    await t.test('account deletion and restore serialize across servers; expiry purges once',async()=>{
      const credentials={email:'native-delete@example.test',password:'Native delete password 123'};
      const pending=ok(await request('/auth/register',{body:{...credentials,displayName:'Delete',defaultCurrency:'MYR',timeZone:'Asia/Singapore'}}));
      const item=ok(await request('/products',{user:pending,body:{name:'Deletion fixture'}}));
      const body={...credentials,confirmation:'DELETE'};
      const deletions=await Promise.all([request('/auth/delete-account',{body}),request('/auth/delete-account',{body})]);
      assert.equal(ok(deletions[0],200).deletionDueAt,ok(deletions[1],200).deletionDueAt);
      assert.equal((await request('/me',{user:pending,method:'GET'})).status,401);
      const restores=await Promise.all([request('/auth/restore-account',{body:credentials}),request('/auth/restore-account',{body:credentials})]);
      assert.deepEqual(restores.map(r=>r.status).sort(),[200,409]);
      const restored=restores.find(r=>r.status===200).body;
      assert.equal(ok(await request('/products/'+item.id,{user:restored,method:'GET'}),200).name,'Deletion fixture');
      ok(await request('/auth/delete-account',{body}),200);
      await admin.query("UPDATE users SET deletion_requested_at=now()-interval '31 days',deletion_due_at=now()-interval '1 day' WHERE id=$1",[pending.user.id]);
      const purges=await Promise.all([cleanupExpiredAccounts(db,config.storage),cleanupExpiredAccounts(db2,config.storage)]);
      assert.equal(purges.reduce((n,r)=>n+r.purged,0),1);
      assert.equal((await admin.query('SELECT id FROM products WHERE user_id=$1',[pending.user.id])).rows.length,0);
      assert.equal((await request('/me',{user:other,method:'GET'})).status,200);
    });
    assert.deepEqual(errors,[]);
  } finally {
    for(const server of servers) await new Promise(r=>server.close(r));
    if(db) await db.close();if(db2) await db2.close();if(admin) await admin.end();if(cluster) await cluster.stop();
    const target=await realpath(directory),allowed=await realpath(root);
    if(!target.startsWith(allowed+sep) || !target.includes('native-test-')) throw new Error('Refusing cleanup outside the test directory.');
    await rm(target,{recursive:true,force:true});
  }
});

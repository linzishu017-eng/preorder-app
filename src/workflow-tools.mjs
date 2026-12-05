import {owned,update,audit} from './db.mjs';
import {version,invalid,fail} from './errors.mjs';
import {receive} from './lifecycle.mjs';
import {orderOutput,createOrder,addPayment} from './orders.mjs';
import {input} from './validation.mjs';
import {digest,canonical} from './idempotency.mjs';
import {createHmac} from 'node:crypto';
import {minor,total,pastDate} from './money.mjs';

export async function batchOrders(tx,user,body){
 if(new Set(body.orders.map(o=>o.id)).size!==body.orders.length)invalid('Duplicate orders are not allowed.');
 const result=[];let unitCount=0;
 for(const item of [...body.orders].sort((a,b)=>a.id.localeCompare(b.id))){
  const order=await owned(tx,'preorders',item.id,user.id,true);version(order,item.version);
  if(body.action==='receive'){
   if(!body.receivedOn||!body.condition)invalid('Choose a receipt date and condition.');
   const units=await tx.rows("SELECT u.id FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id WHERE l.preorder_id=$1 AND u.user_id=$2 AND u.ownership_status='INCOMING' ORDER BY u.id",[item.id,user.id]);
   unitCount+=units.length;if(unitCount>1000)invalid('Process at most 1000 units at a time.');
   if(!units.length)fail(409,'INVALID_STATE','An order has no incoming units. Refresh the selection.');
   const received=await receive(tx,user,item.id,input('ReceiveInput',{unitIds:units.map(u=>u.id),preorderVersion:item.version,receivedOn:body.receivedOn,condition:body.condition,notes:null}));result.push(received.preorder);
  }else{
   const row=await update(tx,'preorders',item.id,user.id,{archived_at:body.action==='archive'?new Date():null});
   await audit(tx,user.id,body.action==='archive'?'PREORDER_ARCHIVED':'PREORDER_RESTORED',item.id);result.push(await orderOutput(tx,row,user));
  }
 }
 return {items:result};
}
const decimal=s=>/^\d+(\.\d{1,2})?$/.test(s||'')?`${BigInt(s.split('.')[0])}.${(s.split('.')[1]||'').padEnd(2,'0')}`:s;
const token=(secret,user,body,rows)=>createHmac('sha256',secret).update(canonical({owner:user.id,kind:body.kind,rows:body.rows,plan:rows})).digest('hex');
async function named(tx,table,name,user){const rows=await tx.rows(`SELECT * FROM ${table} WHERE user_id=$1 AND lower(name)=lower($2) AND archived_at IS NULL`,[user.id,name]);if(rows.length!==1)invalid('Use one unique active product or seller name from your catalog.');return rows[0];}
export async function previewImport(tx,user,body,secret){
 const groups=new Map();
 for(const [index,row] of body.rows.entries()){const key=row.externalId.trim();if(!key)invalid('External ID is required.');if(!groups.has(key))groups.set(key,[]);groups.get(key).push({row,index:index+2});}
 const plans=[];
 for(const [key,group] of groups){
  try{
   const r=group[0].row;let payload,target=null;
   if(body.kind==='preorders'){
    const shared=['seller','currency','orderDate','orderNumber','purchaseShipping','discount','otherPurchaseFee','notes'];
    if(group.some(g=>shared.some(k=>(g.row[k]||'')!==(r[k]||''))))invalid('Lines with the same external ID must have matching order details.');
    const seller=await named(tx,'sellers',r.seller,user),lines=[];
    for(const g of group){const product=await named(tx,'products',g.row.product,user);lines.push({productId:product.id,quantity:Number(g.row.quantity),unitPrice:decimal(g.row.unitPrice)});}
    payload=input('PreorderInput',{sellerId:seller.id,orderNumber:r.orderNumber||key,currency:r.currency,orderDate:r.orderDate,discount:decimal(r.discount||'0'),purchaseShipping:decimal(r.purchaseShipping||'0'),otherPurchaseFee:decimal(r.otherPurchaseFee||'0'),notes:r.notes||null,lines});
    if(lines.reduce((n,l)=>n+l.quantity,0)>1000)invalid('An order may contain at most 1000 units.');
    total({discount_minor:minor(payload.discount),purchase_shipping_minor:minor(payload.purchaseShipping),other_purchase_fee_minor:minor(payload.otherPurchaseFee)},lines.map(l=>({quantity:l.quantity,unit_price_minor:minor(l.unitPrice)})));
   }else{
    if(group.length!==1)invalid('Each payment needs a unique external ID.');
    const orders=await tx.rows('SELECT * FROM preorders WHERE user_id=$1 AND order_number=$2',[user.id,r.orderNumber]);
    if(orders.length!==1)invalid('Use an order number that matches exactly one existing preorder.');
    target=orders[0];if(target.lifecycle!=='ACTIVE')invalid('Cancelled orders cannot accept new payments.');
    payload=input('PaymentInput',{type:r.type||'ADDITIONAL',amount:decimal(r.amount),paidOn:r.paidOn,method:r.method||'OTHER',reference:r.reference||null,notes:r.notes||null});pastDate(payload.paidOn,user.timeZone);
   }
   const hash=digest(canonical({payload,target:target?.id||null})),table=body.kind==='preorders'?'preorders':'payment_entries';
   const existing=await tx.one(`SELECT id,import_hash FROM ${table} WHERE user_id=$1 AND import_key=$2`,[user.id,key]);
   if(existing&&existing.import_hash!==hash)invalid('This external ID was already imported with different values.');
   if(!existing){
    const similar=body.kind==='preorders'?await tx.one('SELECT id FROM preorders WHERE user_id=$1 AND order_number=$2',[user.id,payload.orderNumber]):await tx.one("SELECT id FROM payment_entries WHERE user_id=$1 AND preorder_id=$2 AND amount_minor=$3 AND paid_on=$4 AND direction='PAYMENT' AND voided_at IS NULL AND reference IS NOT DISTINCT FROM $5",[user.id,target.id,minor(payload.amount).toString(),payload.paidOn,payload.reference]);
    if(similar)invalid('A matching record already exists. Check it before importing.');
   }
   if(!existing&&plans.some(p=>p.status==='ready'&&(body.kind==='preorders'?p.payload.orderNumber===payload.orderNumber:p.targetId===target.id&&p.payload.amount===payload.amount&&p.payload.paidOn===payload.paidOn&&p.payload.reference===payload.reference)))invalid('A matching record already exists. Check it before importing.');
   plans.push({externalId:key,row:group[0].index,status:existing?'duplicate':'ready',payload,targetId:target?.id||null,targetVersion:target?.version||null,hash});
  }catch(e){if(!e.status)throw e;plans.push({externalId:key,row:group[0].index,status:'error',message:e.message,fields:e.fields||[]});}
 }
 if(body.kind==='preorders'&&plans.filter(p=>p.status==='ready').reduce((n,p)=>n+p.payload.lines.reduce((sum,l)=>sum+l.quantity,0),0)>1000)invalid('Process at most 1000 units at a time.');
 return {rows:plans,previewToken:token(secret,user,body,plans)};
}
export async function commitImport(tx,user,body,secret){
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`import:${user.id}`]);
 const preview=await previewImport(tx,user,body,secret);
 if(!body.previewToken||preview.previewToken!==body.previewToken)fail(409,'STALE_PREVIEW','Import preview changed. Preview the file again.');
 if(preview.rows.some(r=>r.status==='error'))invalid('Fix all import errors before confirming.');
 const targets=new Map(preview.rows.filter(r=>r.status==='ready'&&r.targetId).map(r=>[r.targetId,r.targetVersion]));
 for(const [id,expected] of [...targets].sort((a,b)=>a[0].localeCompare(b[0])))version(await owned(tx,'preorders',id,user.id,true),expected);
 const items=[];let skipped=0;
 for(const row of preview.rows){if(row.status==='duplicate'){skipped++;continue;}const payload={...row.payload,_importKey:row.externalId,_importHash:row.hash};if(body.kind==='preorders'){items.push(await createOrder(tx,user,payload));}else{items.push((await addPayment(tx,user,row.targetId,payload,'PAYMENT')).payment);}}
 return {created:items.length,skipped,ids:items.map(r=>r.id)};
}


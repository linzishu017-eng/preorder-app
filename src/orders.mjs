import { randomUUID } from 'node:crypto';
import { insert,update,owned,audit } from './db.mjs';
import { fail,version,invalid } from './errors.mjs';
import { minor,money,total,summary,deadline,allocate,dateOnly,timestamp,pastDate } from './money.mjs';

export async function orderParts(tx,id,userId) {
  const lines=await tx.rows('SELECT * FROM preorder_lines WHERE preorder_id=$1 AND user_id=$2 ORDER BY id',[id,userId]);
  const entries=await tx.rows('SELECT * FROM payment_entries WHERE preorder_id=$1 AND user_id=$2',[id,userId]);
  return {lines,entries};
}
export async function orderOutput(tx,row,user) {
  const {lines,entries}=await orderParts(tx,row.id,user.id);
  const sum=summary(row,lines,entries);
  const preferences=await tx.one('SELECT due_soon_days FROM user_preferences WHERE user_id=$1',[user.id]);
  return {id:row.id,createdAt:timestamp(row.created_at),updatedAt:timestamp(row.updated_at),version:row.version,sellerId:row.seller_id,
    archivedAt:timestamp(row.archived_at),orderNumber:row.order_number,currency:row.currency,orderDate:dateOnly(row.order_date),expectedMerchantArrival:dateOnly(row.expected_merchant_arrival),finalPaymentDueDate:dateOnly(row.final_payment_due_date),
    discount:money(row.discount_minor),purchaseShipping:money(row.purchase_shipping_minor),otherPurchaseFee:money(row.other_purchase_fee_minor),depositRequired:row.deposit_required_minor==null?null:money(row.deposit_required_minor),notes:row.notes,
    lifecycle:row.lifecycle,goodsStatus:row.goods_status,merchantReceivedOn:dateOnly(row.merchant_received_on),cancelledOn:dateOnly(row.cancelled_on),cancellationReason:row.cancellation_reason,
    lines:lines.map(l=>({id:l.id,productId:l.product_id,quantity:l.quantity,unitPrice:money(l.unit_price_minor),productNameSnapshot:l.product_name_snapshot,variantSnapshot:l.variant_snapshot,subtotal:money(BigInt(l.quantity)*BigInt(l.unit_price_minor))})),
    summary:sum,deadline:deadline(row,sum,user.timeZone,preferences?.due_soon_days??3)};
}
const pricingFields=b=>({discount_minor:minor(b.discount).toString(),purchase_shipping_minor:minor(b.purchaseShipping).toString(),other_purchase_fee_minor:minor(b.otherPurchaseFee).toString(),deposit_required_minor:b.depositRequired==null?null:minor(b.depositRequired).toString()});
export async function preorderOwnership(tx,userId,body) {
  await owned(tx,'sellers',body.sellerId,userId);
  for(const id of [...new Set(body.lines.map(l=>l.productId))].sort()) await owned(tx,'products',id,userId);
}
export async function createOrder(tx,user,body) {
  const seller=await owned(tx,'sellers',body.sellerId,user.id,true);
  if(seller.archived_at) fail(409,'INVALID_STATE','Archived sellers cannot be used for new orders.');
  const products=new Map();
  for(const id of [...new Set(body.lines.map(l=>l.productId))].sort()) {
    const p=await owned(tx,'products',id,user.id,true);
    if(p.archived_at) fail(409,'INVALID_STATE','Archived products cannot be used for new orders.');products.set(id,p);
  }
  if(body.lines.reduce((s,l)=>s+l.quantity,0)>1000) invalid('An order may contain at most 1000 units.');
  const data={import_key:body._importKey||null,import_hash:body._importHash||null,user_id:user.id,seller_id:body.sellerId,order_number:body.orderNumber,currency:body.currency,order_date:body.orderDate,expected_merchant_arrival:body.expectedMerchantArrival,final_payment_due_date:body.finalPaymentDueDate,...pricingFields(body),notes:body.notes,updated_at:new Date()};
  total(data,body.lines.map(l=>({quantity:l.quantity,unit_price_minor:minor(l.unitPrice)})));
  const order=await insert(tx,'preorders',data);
  const lines=[];
  for(const l of body.lines) {
    const p=products.get(l.productId);
    lines.push(await insert(tx,'preorder_lines',{user_id:user.id,preorder_id:order.id,product_id:p.id,product_name_snapshot:p.name,variant_snapshot:p.variant,quantity:l.quantity,unit_price_minor:minor(l.unitPrice).toString(),updated_at:new Date()}));
  }
  const units=allocate(lines,total(order,lines));
  // One SQL statement for up to 1000 units; avoids 1000 database round trips.
  const payload=units.map(u=>({id:randomUUID(),line:u.lineId,number:u.unitNumber,cost:u.cost.toString()}));
  await tx.query(`INSERT INTO inventory_units(id,user_id,preorder_line_id,unit_number,acquisition_cost_minor,updated_at)
    SELECT x.id,$1,x.line,x.number,x.cost,now() FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,line uuid,number int,cost bigint)`,[user.id,JSON.stringify(payload)]);
  if(body.initialPayment) await insertPayment(tx,user,order,body.initialPayment,'PAYMENT');
  await audit(tx,user.id,'PREORDER_CREATED',order.id,{unitCount:units.length});
  return orderOutput(tx,order,user);
}
export async function editOrder(tx,user,id,body,action) {
  let order=await owned(tx,'preorders',id,user.id,true);version(order,body.version);
  const {lines,entries}=await orderParts(tx,id,user.id);
  if(order.lifecycle==='CANCELLED' && action!=='settlement') fail(409,'INVALID_STATE','This order is cancelled.');
  let data={};
  if(!action) {
    const map={orderNumber:'order_number',notes:'notes',expectedMerchantArrival:'expected_merchant_arrival',finalPaymentDueDate:'final_payment_due_date'};
    for(const [k,v] of Object.entries(body)) if(k!=='version') data[map[k]]=v;
  } else if(action==='goods-status') {
    const states=['PREORDERED','WAITING_PRODUCTION','WAITING_MERCHANT_ARRIVAL','MERCHANT_RECEIVED','WAITING_SHIPMENT'];
    if(!states.includes(order.goods_status) || states.indexOf(body.status)<=states.indexOf(order.goods_status)) fail(409,'INVALID_STATE','Merchant progress must move forward.');
    const received=body.merchantReceivedOn??dateOnly(order.merchant_received_on);
    if(body.status==='MERCHANT_RECEIVED' && !received) invalid('Merchant received date is required.');
    if(states.indexOf(body.status)<3 && received) invalid('This stage cannot have a merchant received date.');
    pastDate(received,user.timeZone);
    data={goods_status:body.status,merchant_received_on:received};
  } else if(action==='pricing-corrections') {
    const shipment=await tx.one('SELECT id FROM shipments WHERE user_id=$1 AND preorder_id=$2 LIMIT 1',[user.id,id]);
    const held=await tx.one("SELECT u.id FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id WHERE l.preorder_id=$1 AND l.user_id=$2 AND u.ownership_status<>'INCOMING' LIMIT 1",[id,user.id]);
    if(shipment||held) fail(409,'FINANCIAL_HISTORY_LOCKED','Pricing cannot change after shipping or receipt.');
    if(body.unitPrices.length!==lines.length || new Set(body.unitPrices.map(l=>l.lineId)).size!==lines.length || body.unitPrices.some(l=>!lines.some(x=>x.id===l.lineId))) invalid('Include each existing order line exactly once.');
    data=pricingFields(body);
    for(const line of lines) line.unit_price_minor=minor(body.unitPrices.find(l=>l.lineId===line.id).unitPrice).toString();
    const costs=allocate(lines,total({...order,...data},lines));
    for(const line of lines) await update(tx,'preorder_lines',line.id,user.id,{unit_price_minor:line.unit_price_minor});
    await tx.query(`UPDATE inventory_units u SET acquisition_cost_minor=x.cost,updated_at=now(),version=version+1
      FROM jsonb_to_recordset($1::jsonb) AS x(line uuid,number int,cost bigint)
      WHERE u.user_id=$2 AND u.preorder_line_id=x.line AND u.unit_number=x.number`,[JSON.stringify(costs.map(c=>({line:c.lineId,number:c.unitNumber,cost:c.cost.toString()}))),user.id]);
  } else if(action==='cancel') {
    pastDate(body.cancelledOn,user.timeZone);
    const blocked=await tx.one(`SELECT id FROM shipments WHERE user_id=$1 AND preorder_id=$2 AND status NOT IN ('NOT_SHIPPED','PREPARING')
      UNION ALL SELECT u.id FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id WHERE l.user_id=$1 AND l.preorder_id=$2 AND u.ownership_status<>'INCOMING' LIMIT 1`,[user.id,id]);
    if(blocked) fail(409,'INVALID_STATE','Only unshipped, incoming orders can be cancelled.');
    if(body.refund) entries.push(await insertPayment(tx,user,order,body.refund,'REFUND'));
    data={lifecycle:'CANCELLED',cancelled_on:body.cancelledOn,cancelled_at:new Date(),cancellation_reason:body.reason,retained_loss_minor:minor(body.retainedLoss).toString()};
    summary({...order,...data},lines,entries);
    await tx.query(`UPDATE inventory_units SET shipment_line_id=NULL,ownership_status='CANCELLED',updated_at=now(),version=version+1 WHERE user_id=$1 AND preorder_line_id IN(SELECT id FROM preorder_lines WHERE user_id=$1 AND preorder_id=$2)`,[user.id,id]);
    await tx.query('DELETE FROM shipment_lines WHERE user_id=$1 AND shipment_id IN(SELECT id FROM shipments WHERE user_id=$1 AND preorder_id=$2)',[user.id,id]);
  } else if(action==='settlement') {
    if(order.lifecycle!=='CANCELLED') fail(409,'INVALID_STATE','Only cancelled orders have a cancellation settlement.');
    data={retained_loss_minor:minor(body.retainedLoss).toString()};summary({...order,...data},lines,entries);
  }
  order=await update(tx,'preorders',id,user.id,data);
  await audit(tx,user.id,action?`PREORDER_${action.replaceAll('-','_').toUpperCase()}`:'PREORDER_UPDATED',id,{reason:body.reason??null});
  await resolveNotifications(tx,user.id,order,lines,entries);
  return orderOutput(tx,order,user);
}
export function paymentOutput(row,currency) {
  return {id:row.id,preorderId:row.preorder_id,direction:row.direction,type:row.payment_type,amount:money(row.amount_minor),paidOn:dateOnly(row.paid_on),method:row.method,reference:row.reference,notes:row.notes,currency,voidedAt:timestamp(row.voided_at),voidReason:row.void_reason,createdAt:timestamp(row.created_at)};
}
async function insertPayment(tx,user,order,body,direction) {
  pastDate(body.paidOn,user.timeZone);
  if(direction==='PAYMENT' && order.lifecycle==='CANCELLED') fail(409,'INVALID_STATE','Cancelled orders cannot accept new payments.');
  const row=await insert(tx,'payment_entries',{import_key:body._importKey||null,import_hash:body._importHash||null,user_id:user.id,preorder_id:order.id,direction,payment_type:direction==='REFUND'?'REFUND':body.type,amount_minor:minor(body.amount).toString(),paid_on:body.paidOn,method:body.method,reference:body.reference,notes:body.notes});
  await audit(tx,user.id,direction==='PAYMENT'?'PAYMENT_RECORDED':'REFUND_RECORDED',order.id,{paymentId:row.id,amount:body.amount});
  return row;
}
async function resolveNotifications(tx,userId,order,lines,entries) {
  const s=summary(order,lines,entries);
  if(order.lifecycle==='CANCELLED'||minor(s.balance)<=0n) await tx.query("UPDATE notifications SET resolved_at=coalesce(resolved_at,now()) WHERE user_id=$1 AND preorder_id=$2 AND kind IN ('PAYMENT_DUE_SOON','PAYMENT_DUE_TODAY','PAYMENT_OVERDUE')",[userId,order.id]);
  return s;
}
export async function addPayment(tx,user,id,body,direction) {
  let order=await owned(tx,'preorders',id,user.id,true);
  const {lines,entries}=await orderParts(tx,id,user.id);
  const row=await insertPayment(tx,user,order,body,direction);entries.push(row);
  const sum=await resolveNotifications(tx,user.id,order,lines,entries);
  order=await update(tx,'preorders',id,user.id,{notes:order.notes});
  return {payment:paymentOutput(row,order.currency),summary:sum,preorderVersion:order.version};
}
export async function changePayment(tx,user,id,body,action,direction) {
  const entry=await owned(tx,'payment_entries',id,user.id);
  let order=await owned(tx,'preorders',entry.preorder_id,user.id,true);
  const current=await owned(tx,'payment_entries',id,user.id);
  version(order,body.preorderVersion);
  if(current.voided_at) fail(409,'INVALID_STATE','This entry is already voided.');
  if(direction && current.direction!==direction) fail(409,'INVALID_STATE','Use the correction endpoint for this entry direction.');
  await tx.query('UPDATE payment_entries SET voided_at=now(),void_reason=$1 WHERE id=$2 AND user_id=$3',[body.reason,id,user.id]);
  let result=await owned(tx,'payment_entries',id,user.id);
  if(action==='corrections') {
    // Replacing an existing payment is an audited correction, including on a cancelled order.
    result=await insertPayment(tx,user,{...order,lifecycle:'ACTIVE'},body.replacement,current.direction);
  }
  const {lines,entries}=await orderParts(tx,order.id,user.id);
  const sum=await resolveNotifications(tx,user.id,order,lines,entries);
  order=await update(tx,'preorders',order.id,user.id,{notes:order.notes});
  await audit(tx,user.id,action==='void'?'PAYMENT_VOIDED':'PAYMENT_CORRECTED',order.id,{originalPaymentId:id,replacementPaymentId:action==='void'?null:result.id,reason:body.reason});
  return {payment:paymentOutput(result,order.currency),summary:sum,preorderVersion:order.version};
}

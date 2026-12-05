import { owned,insert,update,audit } from './db.mjs';
import { fail,invalid,version,notFound } from './errors.mjs';
import { dateOnly,timestamp,today,pastDate,minor,money,summary,bounded,MAX } from './money.mjs';
import { orderParts,orderOutput } from './orders.mjs';

export async function unitOwnership(tx,user,ids,preorderId) {
  const rows=await tx.rows(`SELECT u.*,l.preorder_id FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id WHERE u.user_id=$1 AND u.id=ANY($2::uuid[])`,[user.id,ids]);
  if(rows.length!==ids.length || (preorderId && rows.some(u=>u.preorder_id!==preorderId))) notFound();
  return rows;
}
async function lockUnits(tx,user,ids) {
  return tx.rows('SELECT * FROM inventory_units WHERE user_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',[user.id,[...ids].sort()]);
}
function active(order) {if(order.lifecycle!=='ACTIVE')fail(409,'INVALID_STATE','This order is cancelled.');}
export async function shipmentOutput(tx,row,user) {
  const units=await tx.rows('SELECT u.id FROM inventory_units u JOIN shipment_lines l ON l.id=u.shipment_line_id AND l.user_id=u.user_id WHERE l.shipment_id=$1 AND l.user_id=$2 ORDER BY u.id',[row.id,user.id]);
  return {id:row.id,createdAt:timestamp(row.created_at),updatedAt:timestamp(row.updated_at),version:row.version,courier:row.courier,trackingNumber:row.tracking_number,shippedOn:dateOnly(row.shipped_on),expectedDeliveryOn:dateOnly(row.expected_delivery_on),notes:row.notes,preorderId:row.preorder_id,status:row.status,actualDeliveryOn:dateOnly(row.actual_delivery_on),unitIds:units.map(u=>u.id)};
}
export async function inventoryOutput(tx,row,user) {
  const line=await owned(tx,'preorder_lines',row.preorder_line_id,user.id),order=await owned(tx,'preorders',line.preorder_id,user.id);
  let end=today(user.timeZone),shipmentId=null;
  if(row.active_sale_id) end=dateOnly((await owned(tx,'sales',row.active_sale_id,user.id)).sale_date);
  if(row.ownership_status==='TRANSFERRED') {
    const event=await tx.one("SELECT safe_details FROM activity_events WHERE user_id=$1 AND inventory_unit_id=$2 AND event_type='INVENTORY_TRANSFERRED' ORDER BY occurred_at DESC,id DESC LIMIT 1",[user.id,row.id]);
    end=event?.safe_details.transferredOn||end;
  }
  if(row.shipment_line_id) shipmentId=(await owned(tx,'shipment_lines',row.shipment_line_id,user.id)).shipment_id;
  return {id:row.id,createdAt:timestamp(row.created_at),updatedAt:timestamp(row.updated_at),version:row.version,preorderId:order.id,preorderLineId:line.id,imageAttachmentId:(await owned(tx,'products',line.product_id,user.id)).image_attachment_id,productId:line.product_id,productName:line.product_name_snapshot,variant:line.variant_snapshot,sellerId:order.seller_id,currency:order.currency,unitNumber:row.unit_number,ownershipStatus:row.ownership_status,acquisitionCost:money(row.acquisition_cost_minor),receivedOn:dateOnly(row.received_on),condition:row.condition,shipmentId,activeSaleId:row.active_sale_id,notes:row.notes,daysHeld:row.received_on?Math.max(0,Math.round((Date.parse(end)-Date.parse(dateOnly(row.received_on)))/86400000)):null};
}
async function refreshOrderProgress(tx,user,order) {
  const units=await tx.rows('SELECT u.* FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id WHERE l.preorder_id=$1 AND l.user_id=$2',[order.id,user.id]);
  const shipments=await tx.rows('SELECT status FROM shipments WHERE preorder_id=$1 AND user_id=$2',[order.id,user.id]);
  let status=order.goods_status;
  if(units.length && units.every(u=>u.received_on)) status='DELIVERED';
  else if(units.some(u=>u.received_on) || shipments.some(s=>['IN_TRANSIT','DELIVERED'].includes(s.status))) status='IN_TRANSIT';
  else if(shipments.some(s=>s.status==='SHIPPED')) status='SHIPPED';
  return update(tx,'preorders',order.id,user.id,{goods_status:status});
}
export async function createShipment(tx,user,id,body) {
  const order=await owned(tx,'preorders',id,user.id,true);active(order);
  const parts=await orderParts(tx,id,user.id);
  if(minor(summary(order,parts.lines,parts.entries).balance)>0n) fail(409,'INVALID_STATE','Settle the order balance before assigning a shipment.');
  await unitOwnership(tx,user,body.unitIds,id);
  const units=await lockUnits(tx,user,body.unitIds);
  if(units.some(u=>u.ownership_status!=='INCOMING'||u.shipment_line_id)) fail(409,'UNIT_NOT_AVAILABLE','A unit is already received or assigned to a shipment.');
  pastDate(body.shippedOn,user.timeZone);
  const shipment=await insert(tx,'shipments',{user_id:user.id,preorder_id:id,courier:body.courier,tracking_number:body.trackingNumber,shipped_on:body.shippedOn,expected_delivery_on:body.expectedDeliveryOn,notes:body.notes,updated_at:new Date()});
  for(const lineId of [...new Set(units.map(u=>u.preorder_line_id))].sort()) {
    const selected=units.filter(u=>u.preorder_line_id===lineId);
    const line=await insert(tx,'shipment_lines',{user_id:user.id,shipment_id:shipment.id,preorder_line_id:lineId,quantity:selected.length});
    await tx.query('UPDATE inventory_units SET shipment_line_id=$1,updated_at=now(),version=version+1 WHERE user_id=$2 AND id=ANY($3::uuid[])',[line.id,user.id,selected.map(u=>u.id)]);
  }
  await refreshOrderProgress(tx,user,order);await audit(tx,user.id,'SHIPMENT_CREATED',id,{shipmentId:shipment.id,unitIds:body.unitIds});
  return shipmentOutput(tx,shipment,user);
}
export async function editShipment(tx,user,id,body,remove=false) {
  const peek=await owned(tx,'shipments',id,user.id);
  const order=await owned(tx,'preorders',peek.preorder_id,user.id,true);
  const row=await owned(tx,'shipments',id,user.id,true);version(row,body.version);
  if(remove) {
    const units=await tx.rows('SELECT u.* FROM inventory_units u JOIN shipment_lines l ON l.id=u.shipment_line_id AND l.user_id=u.user_id WHERE l.shipment_id=$1 AND l.user_id=$2 ORDER BY u.id FOR UPDATE OF u',[id,user.id]);
    if(!['NOT_SHIPPED','PREPARING'].includes(row.status)||units.some(u=>u.received_on))fail(409,'INVALID_STATE','Only unsent shipments without received units can be removed.');
    await tx.query('UPDATE inventory_units SET shipment_line_id=NULL,updated_at=now(),version=version+1 WHERE user_id=$1 AND shipment_line_id IN(SELECT id FROM shipment_lines WHERE user_id=$1 AND shipment_id=$2)',[user.id,id]);
    await tx.query('DELETE FROM notifications WHERE shipment_id=$1 AND user_id=$2',[id,user.id]);
    await tx.query('DELETE FROM shipment_lines WHERE shipment_id=$1 AND user_id=$2',[id,user.id]);
    await tx.query('DELETE FROM shipments WHERE id=$1 AND user_id=$2',[id,user.id]);
    await audit(tx,user.id,'SHIPMENT_REMOVED',order.id,{shipmentId:id});await refreshOrderProgress(tx,user,order);return null;
  }
  active(order);
  if(row.status==='DELIVERED')fail(409,'INVALID_STATE','Delivered shipments cannot be changed.');
  const stages=['NOT_SHIPPED','PREPARING','SHIPPED','IN_TRANSIT'];
  if(body.status && stages.indexOf(body.status)<stages.indexOf(row.status))fail(409,'INVALID_STATE','Shipment progress cannot move backwards.');
  pastDate(body.shippedOn,user.timeZone);
  const names={courier:'courier',trackingNumber:'tracking_number',shippedOn:'shipped_on',expectedDeliveryOn:'expected_delivery_on',notes:'notes',status:'status'};
  const data=Object.fromEntries(Object.entries(body).filter(([k])=>k!=='version').map(([k,v])=>[names[k],v]));
  const result=await update(tx,'shipments',id,user.id,data);await refreshOrderProgress(tx,user,order);await audit(tx,user.id,'SHIPMENT_UPDATED',order.id,{shipmentId:id});return shipmentOutput(tx,result,user);
}
export async function receive(tx,user,id,body) {
  const order=await owned(tx,'preorders',id,user.id,true);active(order);version(order,body.preorderVersion);
  await unitOwnership(tx,user,body.unitIds,id);const units=await lockUnits(tx,user,body.unitIds);
  if(units.some(u=>u.ownership_status!=='INCOMING'))fail(409,'UNIT_NOT_AVAILABLE','A selected unit has already been received.');
  pastDate(body.receivedOn,user.timeZone);
  await tx.query("UPDATE inventory_units SET ownership_status='IN_STOCK',received_on=$1,condition=$2,notes=$3,updated_at=now(),version=version+1 WHERE user_id=$4 AND id=ANY($5::uuid[])",[body.receivedOn,body.condition,body.notes,user.id,body.unitIds]);
  const shipments=await tx.rows('SELECT DISTINCT s.* FROM shipments s JOIN shipment_lines l ON l.shipment_id=s.id AND l.user_id=s.user_id WHERE s.user_id=$1 AND l.id=ANY($2::uuid[]) ORDER BY s.id',[user.id,units.map(u=>u.shipment_line_id).filter(Boolean)]);
  for(const shipment of shipments) {
    const assigned=await tx.rows('SELECT u.received_on FROM inventory_units u JOIN shipment_lines l ON l.id=u.shipment_line_id AND l.user_id=u.user_id WHERE l.shipment_id=$1 AND l.user_id=$2',[shipment.id,user.id]);
    const complete=assigned.length&&assigned.every(u=>u.received_on);
    await update(tx,'shipments',shipment.id,user.id,{status:complete?'DELIVERED':'IN_TRANSIT',actual_delivery_on:complete?assigned.map(u=>dateOnly(u.received_on)).sort().at(-1):null});
    if(complete)await tx.query('UPDATE notifications SET resolved_at=coalesce(resolved_at,now()) WHERE shipment_id=$1 AND user_id=$2',[shipment.id,user.id]);
  }
  const updatedOrder=await refreshOrderProgress(tx,user,order);await audit(tx,user.id,'UNITS_RECEIVED',id,{unitIds:body.unitIds,receivedOn:body.receivedOn});
  const result=[];for(const unitId of body.unitIds)result.push(await inventoryOutput(tx,await owned(tx,'inventory_units',unitId,user.id),user));
  return {preorder:await orderOutput(tx,updatedOrder,user),units:result};
}
export async function editInventory(tx,user,id,body,transfer=false) {
  const row=await owned(tx,'inventory_units',id,user.id,true);version(row,body.version);
  let data;
  if(transfer) {
    if(row.ownership_status!=='IN_STOCK')fail(409,'UNIT_NOT_AVAILABLE','Only in-stock units can be transferred.');
    pastDate(body.transferredOn,user.timeZone);
    if(body.transferredOn<dateOnly(row.received_on))invalid('Transfer date cannot precede receipt.');
    data={ownership_status:'TRANSFERRED'};
  } else {
    if(body.condition && !row.received_on)fail(409,'INVALID_STATE','Record receipt before setting the item condition.');
    data=Object.fromEntries(Object.entries(body).filter(([k])=>k!=='version'));
  }
  const result=await update(tx,'inventory_units',id,user.id,data);
  await insert(tx,'activity_events',{user_id:user.id,inventory_unit_id:id,event_type:transfer?'INVENTORY_TRANSFERRED':'INVENTORY_UPDATED',safe_details:JSON.stringify(transfer?{transferredOn:body.transferredOn,reason:body.reason}:{fields:Object.keys(data)})});
  return inventoryOutput(tx,result,user);
}
export async function saleOutput(tx,row,user) {
  const items=await tx.rows('SELECT si.*,l.product_name_snapshot,l.variant_snapshot FROM sale_items si JOIN inventory_units u ON u.id=si.inventory_unit_id AND u.user_id=si.user_id JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id WHERE si.sale_id=$1 AND si.user_id=$2 ORDER BY si.inventory_unit_id',[row.id,user.id]);
  const cost=bounded(items.reduce((s,i)=>s+BigInt(i.acquisition_cost_snapshot_minor),0n));
  const net=BigInt(row.sale_price_minor)-BigInt(row.selling_fee_minor)-BigInt(row.shipping_fee_minor)-BigInt(row.other_cost_minor),profit=net-cost;
  if(net < -MAX || net>MAX || profit < -MAX || profit>MAX)fail(422,'INVALID_AMOUNT','Sale totals exceed the supported range.');
  return {id:row.id,createdAt:timestamp(row.created_at),updatedAt:timestamp(row.updated_at),version:row.version,saleDate:dateOnly(row.sale_date),platform:row.platform,buyer:row.buyer,salePrice:money(row.sale_price_minor),sellingFee:money(row.selling_fee_minor),shippingFee:money(row.shipping_fee_minor),otherCost:money(row.other_cost_minor),notes:row.notes,currency:row.currency,units:items.map(i=>({unitId:i.inventory_unit_id,productName:i.product_name_snapshot,variant:i.variant_snapshot,acquisitionCostSnapshot:money(i.acquisition_cost_snapshot_minor)})),totalAcquisitionCost:money(cost),netProceeds:money(net),profit:money(profit),voidedAt:timestamp(row.voided_at)};
}
export async function createSale(tx,user,body) {
  await unitOwnership(tx,user,body.unitIds);const units=await lockUnits(tx,user,body.unitIds);
  if(units.some(u=>u.ownership_status!=='IN_STOCK'))fail(409,'UNIT_NOT_AVAILABLE','A selected unit is not available for sale.');
  pastDate(body.saleDate,user.timeZone);
  if(units.some(u=>body.saleDate<dateOnly(u.received_on)))invalid('Sale date cannot precede receipt.');
  const currencies=await tx.rows('SELECT DISTINCT o.currency FROM preorders o JOIN preorder_lines l ON l.preorder_id=o.id AND l.user_id=o.user_id WHERE o.user_id=$1 AND l.id=ANY($2::uuid[])',[user.id,units.map(u=>u.preorder_line_id)]);
  if(currencies.length!==1)fail(422,'CURRENCY_MISMATCH','All sold units must use the same currency.');
  const row=await insert(tx,'sales',{user_id:user.id,currency:currencies[0].currency,sale_date:body.saleDate,platform:body.platform,buyer:body.buyer,sale_price_minor:minor(body.salePrice).toString(),selling_fee_minor:minor(body.sellingFee).toString(),shipping_fee_minor:minor(body.shippingFee).toString(),other_cost_minor:minor(body.otherCost).toString(),notes:body.notes,updated_at:new Date()});
  for(const unit of units)await insert(tx,'sale_items',{user_id:user.id,sale_id:row.id,inventory_unit_id:unit.id,acquisition_cost_snapshot_minor:unit.acquisition_cost_minor});
  await tx.query("UPDATE inventory_units SET ownership_status='SOLD',active_sale_id=$1,updated_at=now(),version=version+1 WHERE user_id=$2 AND id=ANY($3::uuid[])",[row.id,user.id,body.unitIds]);
  await insert(tx,'activity_events',{user_id:user.id,sale_id:row.id,event_type:'SALE_CREATED',safe_details:JSON.stringify({unitIds:body.unitIds})});return saleOutput(tx,row,user);
}
export async function changeSale(tx,user,id,body,correction=false) {
  const sale=await owned(tx,'sales',id,user.id,true);version(sale,body.version);
  if(sale.voided_at)fail(409,'INVALID_STATE','This sale is already voided.');
  const items=await tx.rows('SELECT inventory_unit_id FROM sale_items WHERE sale_id=$1 AND user_id=$2',[id,user.id]);
  const ids=items.map(i=>i.inventory_unit_id);
  // Lock the union once in stable order, including replacement units, before releasing any stock.
  await lockUnits(tx,user,[...new Set([...ids,...(body.replacement?.unitIds||[])])]);
  const current=await tx.rows('SELECT id FROM inventory_units WHERE user_id=$1 AND id=ANY($2::uuid[]) AND active_sale_id=$3',[user.id,ids,id]);
  if(current.length!==ids.length)fail(409,'INVALID_STATE','Sale inventory has changed.');
  await tx.query("UPDATE inventory_units SET ownership_status='IN_STOCK',active_sale_id=NULL,updated_at=now(),version=version+1 WHERE user_id=$1 AND active_sale_id=$2",[user.id,id]);
  const voided=await update(tx,'sales',id,user.id,{voided_at:new Date()});
  let result=correction?await createSale(tx,user,body.replacement):await saleOutput(tx,voided,user);
  await insert(tx,'activity_events',{user_id:user.id,sale_id:id,event_type:correction?'SALE_CORRECTED':'SALE_VOIDED',safe_details:JSON.stringify({reason:body.reason,replacementSaleId:correction?result.id:null})});return result;
}

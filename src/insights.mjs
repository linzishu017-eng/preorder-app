import { randomUUID } from 'node:crypto';
import { digest,canonical,cursorCodec } from './idempotency.mjs';
import { owned } from './db.mjs';
import { money,timestamp,dateOnly,today } from './money.mjs';
import { orderOutput } from './orders.mjs';
import { inventoryOutput,saleOutput } from './lifecycle.mjs';
import { preferences } from './accounts.mjs';

// Aggregate each ledger independently before joining, so line counts cannot multiply payments.
export const orderCTE=`WITH amounts AS (
 SELECT o.*,coalesce(l.cost,0)-o.discount_minor+o.purchase_shipping_minor+o.other_purchase_fee_minor AS total,coalesce(p.net,0) AS net
 FROM preorders o
 LEFT JOIN (SELECT preorder_id,sum(quantity::numeric*unit_price_minor) AS cost FROM preorder_lines WHERE user_id=$1 GROUP BY preorder_id) l ON l.preorder_id=o.id
 LEFT JOIN (SELECT preorder_id,sum(CASE WHEN direction='PAYMENT' THEN amount_minor ELSE -amount_minor END) AS net FROM payment_entries WHERE user_id=$1 AND voided_at IS NULL GROUP BY preorder_id) p ON p.preorder_id=o.id
 WHERE o.user_id=$1
)`;
const eventsCTE=orderCTE+`,events AS (
 SELECT id AS preorder_id,NULL::uuid AS shipment_id,'FINAL_PAYMENT' AS kind,final_payment_due_date AS date,coalesce(order_number,'Final payment') AS title,currency,total-net AS amount FROM amounts WHERE lifecycle='ACTIVE' AND total>net AND final_payment_due_date IS NOT NULL
 UNION ALL SELECT id,NULL::uuid,'MERCHANT_ARRIVAL',expected_merchant_arrival,coalesce(order_number,'Merchant arrival'),currency,NULL::numeric FROM amounts WHERE lifecycle='ACTIVE' AND merchant_received_on IS NULL AND goods_status IN ('PREORDERED','WAITING_PRODUCTION','WAITING_MERCHANT_ARRIVAL') AND expected_merchant_arrival IS NOT NULL
 UNION ALL SELECT s.preorder_id,s.id,'SHIPMENT_DELIVERY',s.expected_delivery_on,coalesce(s.tracking_number,'Shipment delivery'),o.currency,NULL::numeric FROM shipments s JOIN amounts o ON o.id=s.preorder_id WHERE s.user_id=$1 AND o.lifecycle='ACTIVE' AND s.status<>'DELIVERED' AND s.expected_delivery_on IS NOT NULL
)`;
const words=s=>s.toLowerCase().replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())+'.';
export const activityOutput=r=>({id:r.id,eventType:r.event_type,occurredAt:timestamp(r.occurred_at),preorderId:r.preorder_id,inventoryUnitId:r.inventory_unit_id,saleId:r.sale_id,message:words(r.event_type)});
export const notificationOutput=r=>({id:r.id,kind:r.kind,message:words(r.kind),preorderId:r.preorder_id,shipmentId:r.shipment_id,scheduledFor:dateOnly(r.scheduled_for),readAt:timestamp(r.read_at),resolvedAt:timestamp(r.resolved_at)});

// The source is internal SQL. All filters and cursor values remain bound parameters.
export async function page(tx,user,q,path,secret,source,args,output) {
  const {cursor,...filters}=q,sort=q.sort||'createdAt:desc',asc=sort.endsWith(':asc'),codec=cursorCodec(secret);
  const binding=digest(canonical({user:user.id,path,filters:{...filters,sort}}));
  const params=[...args],arg=v=>{params.push(v);return `$${params.length}`;};
  let where='true';
  if(cursor){const c=codec.decode(cursor,binding);where=`(r.created_at,r.id,r.tie)${asc?'>':'<'}(${arg(c.value)}::timestamptz,${arg(c.id)}::uuid,${arg(c.tie||'')})`;}
  const limit=q.limit||20,rows=await tx.rows(`SELECT * FROM (${source}) r WHERE ${where} ORDER BY r.created_at ${asc?'ASC':'DESC'},r.id ${asc?'ASC':'DESC'},r.tie ${asc?'ASC':'DESC'} LIMIT ${arg(limit+1)}`,params);
  const visible=rows.slice(0,limit),last=visible.at(-1),hasMore=rows.length>limit;
  return {items:visible.map(output),page:{hasMore,nextCursor:hasMore?codec.encode({binding,id:last.id,value:timestamp(last.created_at),tie:last.tie}):null}};
}
export async function activity(tx,user,q,secret) {
  const args=[user.id],where=['user_id=$1'];
  const add=(sql,v)=>{args.push(v);where.push(sql.replace('?',`$${args.length}`));};
  if(q.preorderId){await owned(tx,'preorders',q.preorderId,user.id);add('preorder_id=?',q.preorderId);}
  if(q.from||q.to){args.push(user.timeZone);const zone=`$${args.length}::text`;if(q.from)add(`(occurred_at AT TIME ZONE ${zone})::date>=?::date`,q.from);if(q.to)add(`(occurred_at AT TIME ZONE ${zone})::date<=?::date`,q.to);}
  return page(tx,user,q,'/activity',secret,`SELECT *,''::text AS tie FROM activity_events WHERE ${where.join(' AND ')}`,args,activityOutput);
}
export async function overview(tx,user) {
  const counts=await tx.one("SELECT count(*) FILTER(WHERE u.ownership_status='IN_STOCK')::int AS owned,count(*) FILTER(WHERE u.ownership_status='INCOMING' AND o.lifecycle='ACTIVE')::int AS incoming FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id WHERE u.user_id=$1",[user.id]);
  const totals=await tx.rows(orderCTE+`,parts AS (
    SELECT currency,sum(CASE WHEN lifecycle='ACTIVE' THEN greatest(total-net,0) ELSE 0 END) AS to_pay,sum(CASE WHEN lifecycle='ACTIVE' THEN greatest(net-total,0) ELSE 0 END) AS overpaid,0::numeric AS inventory_cost,sum(net) AS net_paid,0::numeric AS profit FROM amounts GROUP BY currency
    UNION ALL SELECT o.currency,0,0,sum(u.acquisition_cost_minor),0,0 FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id WHERE u.user_id=$1 AND u.ownership_status='IN_STOCK' GROUP BY o.currency
    UNION ALL SELECT s.currency,0,0,0,0,sum(s.sale_price_minor-s.selling_fee_minor-s.shipping_fee_minor-s.other_cost_minor-coalesce(c.cost,0)) FROM sales s LEFT JOIN (SELECT sale_id,sum(acquisition_cost_snapshot_minor) AS cost FROM sale_items WHERE user_id=$1 GROUP BY sale_id)c ON c.sale_id=s.id WHERE s.user_id=$1 AND s.voided_at IS NULL GROUP BY s.currency
  ) SELECT currency,sum(to_pay) AS to_pay,sum(overpaid) AS overpaid,sum(inventory_cost) AS inventory_cost,sum(net_paid) AS net_paid,sum(profit) AS profit FROM parts GROUP BY currency ORDER BY currency`,[user.id]);
  const salesTotals=await tx.rows('SELECT currency,sum(sale_price_minor) AS revenue FROM sales WHERE user_id=$1 AND voided_at IS NULL GROUP BY currency',[user.id]);
  const soldCounts=await tx.rows('SELECT s.currency,count(*)::int AS sold FROM sale_items i JOIN sales s ON s.id=i.sale_id AND s.user_id=i.user_id WHERE s.user_id=$1 AND s.voided_at IS NULL GROUP BY s.currency',[user.id]);
  const recentSales=[];for(const row of await tx.rows('SELECT * FROM sales WHERE user_id=$1 AND voided_at IS NULL ORDER BY sale_date DESC,created_at DESC,id DESC LIMIT 5',[user.id]))recentSales.push(await saleOutput(tx,row,user));
  const current=today(user.timeZone),rows=await tx.rows(eventsCTE+` SELECT * FROM events WHERE kind='FINAL_PAYMENT' OR date>=$2::date ORDER BY date,preorder_id,kind,shipment_id LIMIT 20`,[user.id,current]);
  const upcoming=rows.map(r=>({kind:r.kind,preorderId:r.preorder_id,shipmentId:r.shipment_id,date:dateOnly(r.date),title:r.title,currency:r.currency,amount:r.amount==null?null:money(r.amount),overdueDays:Math.max(0,Math.round((Date.parse(current)-Date.parse(dateOnly(r.date)))/86400000))}));
  const preorders=[],inventory=[];
  for(const r of await tx.rows("SELECT * FROM preorders WHERE user_id=$1 AND lifecycle='ACTIVE' ORDER BY updated_at DESC,id DESC LIMIT 5",[user.id]))preorders.push(await orderOutput(tx,r,user));
  for(const r of await tx.rows("SELECT * FROM inventory_units WHERE user_id=$1 AND ownership_status='IN_STOCK' ORDER BY updated_at DESC,id DESC LIMIT 8",[user.id]))inventory.push(await inventoryOutput(tx,r,user));
  return {...counts,recentSales,totalsByCurrency:totals.map(r=>({currency:r.currency,sold:soldCounts.find(s=>s.currency===r.currency)?.sold||0,salesRevenue:money(salesTotals.find(s=>s.currency===r.currency)?.revenue||0),toPay:money(r.to_pay),overpaid:money(r.overpaid),inventoryCost:money(r.inventory_cost),netPaid:money(r.net_paid),realizedProfit:money(r.profit)})),upcoming,preorders,inventory,recentActivity:(await tx.rows('SELECT * FROM activity_events WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 10',[user.id])).map(activityOutput)};
}
export async function search(tx,user,q,secret) {
  const source=`WITH hits AS (
    SELECT id,created_at,'PRODUCT' AS tie,name AS title,coalesce(brand,'') AS subtitle,concat_ws(' ',name,brand,category,sku) AS haystack FROM products WHERE user_id=$1
    UNION ALL SELECT id,created_at,'SELLER',name,coalesce(platform,''),concat_ws(' ',name,platform) FROM sellers WHERE user_id=$1
    UNION ALL SELECT o.id,o.created_at,'PREORDER',coalesce(o.order_number,'Preorder'),s.name,concat_ws(' ',o.order_number,s.name,(SELECT string_agg(concat_ws(' ',l.product_name_snapshot,p.brand),' ') FROM preorder_lines l JOIN products p ON p.id=l.product_id AND p.user_id=l.user_id WHERE l.preorder_id=o.id AND l.user_id=$1),(SELECT string_agg(tracking_number,' ') FROM shipments WHERE preorder_id=o.id AND user_id=$1)) FROM preorders o JOIN sellers s ON s.id=o.seller_id AND s.user_id=o.user_id WHERE o.user_id=$1
    UNION ALL SELECT u.id,u.created_at,'INVENTORY',l.product_name_snapshot,u.ownership_status::text,concat_ws(' ',l.product_name_snapshot,p.brand,o.order_number,s.name,sh.tracking_number) FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id JOIN products p ON p.id=l.product_id AND p.user_id=l.user_id JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id JOIN sellers s ON s.id=o.seller_id AND s.user_id=o.user_id LEFT JOIN shipment_lines sl ON sl.id=u.shipment_line_id AND sl.user_id=u.user_id LEFT JOIN shipments sh ON sh.id=sl.shipment_id AND sh.user_id=sl.user_id WHERE u.user_id=$1
    UNION ALL SELECT s.id,s.created_at,'SALE','Sale',coalesce(s.platform,''),concat_ws(' ',s.platform,s.buyer,(SELECT string_agg(concat_ws(' ',l.product_name_snapshot,p.brand),' ') FROM sale_items si JOIN inventory_units u ON u.id=si.inventory_unit_id AND u.user_id=si.user_id JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id JOIN products p ON p.id=l.product_id AND p.user_id=l.user_id WHERE si.sale_id=s.id AND si.user_id=$1)) FROM sales s WHERE s.user_id=$1
  ) SELECT * FROM hits WHERE strpos(lower(haystack),lower($2))>0 AND ($3::text IS NULL OR tie=$3)`;
  return page(tx,user,q,'/search',secret,source,[user.id,q.q.trim(),q.entityType||null],r=>({entityType:r.tie,id:r.id,title:r.title,subtitle:r.subtitle}));
}
export async function notifications(tx,user,q,secret) {
  // Serializes refreshes across processes. Row locks match payment/order lock ordering.
  await tx.query('SELECT pg_advisory_xact_lock($1::bigint)',[BigInt.asIntN(64,BigInt('0x'+digest(`reminders:${user.id}`).slice(0,16))).toString()]);
  const prefs=await preferences(tx,user),current=today(user.timeZone);
  await tx.rows('SELECT id FROM preorders WHERE user_id=$1 ORDER BY id FOR UPDATE',[user.id]);
  await tx.rows('SELECT id FROM shipments WHERE user_id=$1 ORDER BY id FOR UPDATE',[user.id]);
  const rows=prefs.inAppReminders?await tx.rows(eventsCTE+` SELECT * FROM events WHERE date<=$2::date+$3::int AND (kind='FINAL_PAYMENT' OR date>=$2::date)`,[user.id,current,prefs.dueSoonDays]):[];
  const active=[];
  for(const r of rows){
    const d=dateOnly(r.date),kind=r.kind==='FINAL_PAYMENT'?(d<current?'PAYMENT_OVERDUE':d===current?'PAYMENT_DUE_TODAY':'PAYMENT_DUE_SOON'):r.kind==='MERCHANT_ARRIVAL'?'MERCHANT_ARRIVAL_SOON':'SHIPMENT_DELIVERY_SOON';
    await tx.query('INSERT INTO notifications(id,user_id,preorder_id,shipment_id,kind,scheduled_for) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[randomUUID(),user.id,r.preorder_id,r.shipment_id,kind,d]);
    const n=await tx.one('UPDATE notifications SET resolved_at=NULL WHERE user_id=$1 AND preorder_id=$2 AND shipment_id IS NOT DISTINCT FROM $3::uuid AND kind=$4 AND scheduled_for=$5 RETURNING id',[user.id,r.preorder_id,r.shipment_id,kind,d]);active.push(n.id);
  }
  await tx.query('UPDATE notifications SET resolved_at=now() WHERE user_id=$1 AND resolved_at IS NULL AND NOT(id=ANY($2::uuid[]))',[user.id,active]);
  return page(tx,user,q,'/notifications',secret,`SELECT *,''::text AS tie FROM notifications WHERE user_id=$1 ${q.unreadOnly?'AND read_at IS NULL AND resolved_at IS NULL':''}`,[user.id],notificationOutput);
}
export async function markRead(tx,user,id) {return notificationOutput(await tx.one('UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING *',[id,user.id]));}

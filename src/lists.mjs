import {wishlistOutput} from './wishlist.mjs';
import { digest,canonical,cursorCodec } from './idempotency.mjs';
import { dateOnly,timestamp } from './money.mjs';
import { uuid } from './validation.mjs';
import { owned } from './db.mjs';
import { catalogOutput } from './catalog.mjs';
import { orderOutput,paymentOutput } from './orders.mjs';

export async function list(tx,user,table,q,path,secret,parentId) {
  const params=[user.id],where=['r.user_id=$1'];
  const arg=v=>{params.push(v);return `$${params.length}`;};
  const add=(sql,v)=>where.push(sql.replace('?',arg(v)));
  let joins='',select='r.*';
  if(table==='products'||table==='sellers'||table==='wishlist_items') {
    where.push(`r.archived_at IS ${q.archived?'NOT ':''}NULL`);
    if(q.priority) add('r.priority=?',q.priority);
    if(q.brand) add('r.brand=?',q.brand);
    if(q.category) add('r.category=?',q.category);
    if(q.q) { const p=arg(q.q);where.push(`(strpos(lower(r.name),lower(${p}))>0${table!=='sellers'?` OR strpos(lower(coalesce(r.brand,'')),lower(${p}))>0`:''})`); }
  } else if(table==='preorders') {
    joins=`JOIN sellers s ON s.id=r.seller_id AND s.user_id=r.user_id
      LEFT JOIN LATERAL (SELECT coalesce(sum(l.quantity*l.unit_price_minor),0) AS subtotal FROM preorder_lines l WHERE l.user_id=r.user_id AND l.preorder_id=r.id) costs ON true
      LEFT JOIN LATERAL (SELECT coalesce(sum(CASE WHEN p.direction='PAYMENT' THEN p.amount_minor ELSE -p.amount_minor END),0) AS net,
      coalesce(bool_and(p.payment_type='DEPOSIT') FILTER(WHERE p.direction='PAYMENT'),false) AS deposits FROM payment_entries p WHERE p.user_id=r.user_id AND p.preorder_id=r.id AND p.voided_at IS NULL) paid ON true`;
    add('r.lifecycle=?',q.lifecycle||'ACTIVE');
    where.push(`r.archived_at IS ${q.archived?'NOT ':''}NULL`);
    if(q.productId){await owned(tx,'products',q.productId,user.id);const p=arg(q.productId);where.push(`EXISTS(SELECT 1 FROM preorder_lines l WHERE l.preorder_id=r.id AND l.user_id=r.user_id AND l.product_id=${p})`);}
    if(q.sellerId) {await owned(tx,'sellers',q.sellerId,user.id);add('r.seller_id=?',q.sellerId);}
    if(q.goodsStatus) add('r.goods_status=?',q.goodsStatus);
    if(q.currency) add('r.currency=?',q.currency);
    for(const [k,col,op] of [['orderFrom','order_date','>='],['orderTo','order_date','<='],['dueFrom','final_payment_due_date','>='],['dueTo','final_payment_due_date','<=']]) if(q[k]) add(`r.${col}${op}?`,q[k]);
    if(q.category) {const p=arg(q.category);where.push(`EXISTS(SELECT 1 FROM preorder_lines l JOIN products pr ON pr.id=l.product_id AND pr.user_id=l.user_id WHERE l.preorder_id=r.id AND l.user_id=r.user_id AND pr.category=${p})`);}
    if(q.q) {const p=arg(q.q);where.push(`(strpos(lower(coalesce(r.order_number,'')),lower(${p}))>0 OR strpos(lower(s.name),lower(${p}))>0 OR EXISTS(SELECT 1 FROM preorder_lines l JOIN products pr ON pr.id=l.product_id AND pr.user_id=l.user_id WHERE l.preorder_id=r.id AND l.user_id=r.user_id AND (strpos(lower(l.product_name_snapshot),lower(${p}))>0 OR strpos(lower(coalesce(pr.brand,'')),lower(${p}))>0)) OR EXISTS(SELECT 1 FROM shipments sh WHERE sh.preorder_id=r.id AND sh.user_id=r.user_id AND strpos(lower(coalesce(sh.tracking_number,'')),lower(${p}))>0))`);}
    if(q.paymentStatus) {
      const balance='costs.subtotal-r.discount_minor+r.purchase_shipping_minor+r.other_purchase_fee_minor-paid.net';
      add(`(CASE WHEN r.lifecycle='CANCELLED' THEN 'CANCELLED' WHEN ${balance}<0 THEN 'OVERPAID' WHEN ${balance}=0 THEN 'FULLY_PAID' WHEN paid.net=0 THEN 'UNPAID' WHEN r.merchant_received_on IS NOT NULL THEN 'FINAL_PAYMENT_PENDING' WHEN paid.deposits THEN 'DEPOSIT_PAID' ELSE 'PARTIALLY_PAID' END)=?`,q.paymentStatus);
    }
  } else {
    joins='JOIN preorders o ON o.id=r.preorder_id AND o.user_id=r.user_id';select='r.*,o.currency';
    const parent=parentId||q.preorderId;
    if(parent) {await owned(tx,'preorders',parent,user.id);add('r.preorder_id=?',parent);}
    if(!q.includeVoided) where.push('r.voided_at IS NULL');
    if(q.type) add('r.payment_type=?',q.type);
    if(q.method) add('r.method=?',q.method);
    if(q.currency) add('o.currency=?',q.currency);
    if(q.from) add('r.paid_on>=?',q.from);
    if(q.to) add('r.paid_on<=?',q.to);
  }
  const sort=q.sort||'createdAt:desc',column=sort.startsWith('orderDate')?'order_date':'created_at',asc=sort.endsWith(':asc');
  const {cursor,...filters}=q,codec=cursorCodec(secret);
  const binding=digest(canonical({userId:user.id,path,filters:{...filters,sort},parentId:parentId||null}));
  if(cursor) {const c=codec.decode(cursor,binding);uuid(c.id);const value=arg(c.value),id=arg(c.id);where.push(`(r.${column},r.id)${asc?'>':'<'}(${value},${id})`);}
  const limit=q.limit||20;
  // created_at has millisecond precision in the schema, matching cursor timestamps exactly.
  const rows=await tx.rows(`SELECT ${select} FROM ${table} r ${joins} WHERE ${where.join(' AND ')} ORDER BY r.${column} ${asc?'ASC':'DESC'},r.id ${asc?'ASC':'DESC'} LIMIT ${arg(limit+1)}`,params);
  const hasMore=rows.length>limit,visible=rows.slice(0,limit),last=visible.at(-1),items=[];
  for(const row of visible) items.push(table==='wishlist_items'?wishlistOutput(row):table==='preorders'?await orderOutput(tx,row,user):table==='payment_entries'?paymentOutput(row,row.currency):catalogOutput(table,row));
  return {items,page:{hasMore,nextCursor:hasMore?codec.encode({binding,id:last.id,value:column==='order_date'?dateOnly(last[column]):timestamp(last[column])}):null}};
}

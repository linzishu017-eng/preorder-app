import { owned } from './db.mjs';
import { canonical,digest,cursorCodec } from './idempotency.mjs';
import { dateOnly,timestamp,minor } from './money.mjs';
import { shipmentOutput,inventoryOutput,saleOutput } from './lifecycle.mjs';

export async function lifecycleList(tx,user,kind,q,path,secret,parentId) {
  const params=[user.id],where=['r.user_id=$1'];const arg=value=>{params.push(value);return `$${params.length}`;};
  const filter=(expression,value)=>where.push(expression.replace('?',arg(value)));
  let table,joins='',map,sortColumns={createdAt:'r.created_at'};
  if(kind==='shipments') {
    table='shipments';map=shipmentOutput;await owned(tx,'preorders',parentId,user.id);filter('r.preorder_id=?',parentId);
  } else if(kind==='inventory') {
    table='inventory_units';map=inventoryOutput;
    joins='JOIN preorder_lines l ON l.id=r.preorder_line_id AND l.user_id=r.user_id JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id JOIN products p ON p.id=l.product_id AND p.user_id=l.user_id';
    sortColumns={...sortColumns,acquisitionCost:'r.acquisition_cost_minor',receivedOn:'r.received_on'};
    filter('r.ownership_status=?',q.ownershipStatus||'IN_STOCK');
    if(q.preorderId){await owned(tx,'preorders',q.preorderId,user.id);filter('o.id=?',q.preorderId);}
    if(q.sellerId){await owned(tx,'sellers',q.sellerId,user.id);filter('o.seller_id=?',q.sellerId);}
    for(const [key,col] of [['category','p.category'],['brand','p.brand'],['currency','o.currency']])if(q[key])filter(`${col}=?`,q[key]);
    for(const [key,col,op] of [['receivedFrom','r.received_on','>='],['receivedTo','r.received_on','<='],['minCost','r.acquisition_cost_minor','>='],['maxCost','r.acquisition_cost_minor','<=']])if(q[key])filter(`${col}${op}?`,key.endsWith('Cost')?minor(q[key]).toString():q[key]);
    if(q.q){const p=arg(q.q);where.push(`(strpos(lower(l.product_name_snapshot),lower(${p}))>0 OR strpos(lower(coalesce(p.brand,'')),lower(${p}))>0)`);}
  } else {
    table='sales';map=saleOutput;sortColumns={...sortColumns,saleDate:'r.sale_date'};
    if(!q.includeVoided)where.push('r.voided_at IS NULL');
    for(const [key,col] of [['platform','platform'],['currency','currency']])if(q[key])filter(`r.${col}=?`,q[key]);
    if(q.from)filter('r.sale_date>=?',q.from);if(q.to)filter('r.sale_date<=?',q.to);
    const nested='FROM sale_items i JOIN inventory_units u ON u.id=i.inventory_unit_id AND u.user_id=i.user_id JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id JOIN products p ON p.id=l.product_id AND p.user_id=l.user_id WHERE i.sale_id=r.id AND i.user_id=r.user_id';
    if(q.category)where.push(`EXISTS(SELECT 1 ${nested} AND p.category=${arg(q.category)})`);
    if(q.q){const p=arg(q.q);where.push(`(strpos(lower(coalesce(r.buyer,'')),lower(${p}))>0 OR strpos(lower(coalesce(r.platform,'')),lower(${p}))>0 OR EXISTS(SELECT 1 ${nested} AND strpos(lower(l.product_name_snapshot),lower(${p}))>0))`);}
    if(q.profit) {
      const op={POSITIVE:'>',NEGATIVE:'<',ZERO:'='}[q.profit];
      where.push(`(r.sale_price_minor-r.selling_fee_minor-r.shipping_fee_minor-r.other_cost_minor-(SELECT coalesce(sum(i.acquisition_cost_snapshot_minor),0) FROM sale_items i WHERE i.sale_id=r.id AND i.user_id=r.user_id))${op}0`);
    }
  }
  const sort=q.sort||'createdAt:desc',[field,direction]=sort.split(':'),column=sortColumns[field],asc=direction==='asc',op=asc?'>':'<';
  const {cursor,...filters}=q,codec=cursorCodec(secret),binding=digest(canonical({userId:user.id,path,parentId:parentId||null,filters:{...filters,sort}}));
  if(cursor) {
    const c=codec.decode(cursor,binding),id=arg(c.id);
    if(c.value==='')where.push(`(${column} IS NULL AND r.id${op}${id})`);
    else {const value=arg(c.value);where.push(`((${column},r.id)${op}(${value},${id}) OR ${column} IS NULL)`);}
  }
  const limit=q.limit||20;
  const rows=await tx.rows(`SELECT r.* FROM ${table} r ${joins} WHERE ${where.join(' AND ')} ORDER BY ${column} ${asc?'ASC':'DESC'} NULLS LAST,r.id ${asc?'ASC':'DESC'} LIMIT ${arg(limit+1)}`,params);
  const hasMore=rows.length>limit,visible=rows.slice(0,limit),items=[];
  for(const row of visible)items.push(await map(tx,row,user));
  const last=visible.at(-1),raw=last?.[column.split('.')[1]];
  const value=raw==null?'':field==='createdAt'?timestamp(raw):field==='acquisitionCost'?String(raw):dateOnly(raw);
  return {items,page:{hasMore,nextCursor:hasMore?codec.encode({binding,id:last.id,value}):null}};
}

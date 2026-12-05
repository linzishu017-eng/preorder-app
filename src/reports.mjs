import { orderCTE } from './insights.mjs';
import { money,today,dateOnly,timestamp } from './money.mjs';
import { invalid,fail,notFound } from './errors.mjs';
import { preferences } from './accounts.mjs';

export const reportKinds=['spending','inventory','outstanding','sales','aging','preorder-status'];
export function dateRange(q,user,kind) {
  const dated=!kind||['spending','sales'].includes(kind);
  if(!dated&&(q.from||q.to))invalid('This snapshot report does not accept date filters.');
  if(Boolean(q.from)!==Boolean(q.to))invalid('Provide both from and to.');
  if(q.from&&(q.from>q.to||Number(q.to.slice(0,4))-Number(q.from.slice(0,4))>10||q.to>`${Number(q.from.slice(0,4))+10}${q.from.slice(4)}`))invalid('Date range must be ordered and at most 10 years.');
  const year=today(user.timeZone).slice(0,4);
  return {from:q.from||(kind&&dated?`${year}-01-01`:null),to:q.to||(kind&&dated?`${year}-12-31`:null)};
}
const inventorySource=`FROM inventory_units u JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id JOIN products p ON p.id=l.product_id AND p.user_id=l.user_id`;
const saleSource=`FROM sales s LEFT JOIN (SELECT sale_id,sum(acquisition_cost_snapshot_minor) cost FROM sale_items WHERE user_id=$1 GROUP BY sale_id) c ON c.sale_id=s.id`;
export async function report(tx,user,kind,q) {
  const range=dateRange(q,user,kind),args=[user.id,q.currency];let rows;
  if(kind==='spending')rows=await tx.rows(`SELECT to_char(p.paid_on,'YYYY-MM') label,count(*)::int count,sum(CASE WHEN p.direction='PAYMENT' THEN p.amount_minor ELSE -p.amount_minor END) amount FROM payment_entries p JOIN preorders o ON o.id=p.preorder_id AND o.user_id=p.user_id WHERE p.user_id=$1 AND o.currency=$2 AND p.voided_at IS NULL AND p.paid_on BETWEEN $3::date AND $4::date GROUP BY 1 ORDER BY 1`,[...args,range.from,range.to]);
  else if(kind==='inventory')rows=await tx.rows(`SELECT coalesce(p.category,'Uncategorized') label,count(*)::int count,sum(u.acquisition_cost_minor) amount ${inventorySource} WHERE u.user_id=$1 AND o.currency=$2 AND u.ownership_status='IN_STOCK' GROUP BY 1 ORDER BY 1`,args);
  else if(kind==='sales'){
    const data=await tx.rows(`SELECT to_char(s.sale_date,'YYYY-MM') AS sale_month,count(*)::int count,sum(s.sale_price_minor) revenue,sum(coalesce(c.cost,0)) cost,sum(s.sale_price_minor::numeric-s.selling_fee_minor-s.shipping_fee_minor-s.other_cost_minor-coalesce(c.cost,0)) profit ${saleSource} WHERE s.user_id=$1 AND s.currency=$2 AND s.voided_at IS NULL AND s.sale_date BETWEEN $3::date AND $4::date GROUP BY 1 ORDER BY 1`,[...args,range.from,range.to]);
    rows=data.flatMap(r=>['revenue','profit','cost'].map(key=>({label:`${key.toUpperCase()}:${r.sale_month}`,count:r.count,amount:r[key]})));
  }else{
    const data=await tx.rows(orderCTE+` SELECT goods_status,final_payment_due_date,total-net balance FROM amounts WHERE currency=$2 AND lifecycle='ACTIVE'`,args),groups=new Map(),current=today(user.timeZone),soon=(await preferences(tx,user)).dueSoonDays;
    for(const r of data){const balance=BigInt(r.balance);if(kind!=='preorder-status'&&balance<=0n)continue;const due=dateOnly(r.final_payment_due_date),days=due?Math.round((Date.parse(due)-Date.parse(current))/86400000):null;
      const label=kind==='preorder-status'?r.goods_status:kind==='aging'?(days===null?'NO_DEADLINE':days>=0?'NOT_DUE':days>=-7?'OVERDUE_1_7':days>=-30?'OVERDUE_8_30':'OVERDUE_31_PLUS'):(days===null?'NO_DEADLINE':days<0?'OVERDUE':days===0?'DUE_TODAY':days<=soon?'DUE_SOON':'UPCOMING');
      const g=groups.get(label)||{label,count:0,amount:0n};g.count++;g.amount+=balance>0n?balance:0n;groups.set(label,g);
    }rows=[...groups.values()].sort((a,b)=>a.label.localeCompare(b.label));
  }
  return {kind:kind.replaceAll('-','_').toUpperCase(),...range,generatedAt:new Date().toISOString(),rows:rows.map(r=>({label:r.label,currency:q.currency,count:r.count,amount:money(r.amount)}))};
}

// Quote every cell, preserve embedded quotes/newlines, and neutralize spreadsheet formulas.
export function csvCell(value){let s=String(value??'');if(/^[\s\uFEFF]*[=+@-]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
export function encodeCsv(headers,rows){if(rows.length>10000)fail(422,'EXPORT_LIMIT_EXCEEDED','Export exceeds 10000 rows. Narrow the date range or currency.');return '\uFEFF'+[headers,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';}
export async function exportCsv(tx,user,entity,q){
  if(!['preorders','inventory','sales','payments'].includes(entity))notFound();
  const range=dateRange(q,user),args=[user.id,q.currency||null,range.from,range.to];
  const filter=(currency,date)=>`($2::text IS NULL OR ${currency}::text=$2) AND ($3::date IS NULL OR ${date} BETWEEN $3::date AND $4::date)`;
  let rows,headers,values;
  if(entity==='preorders'){
    rows=await tx.rows(orderCTE+` SELECT a.*,s.name seller FROM amounts a JOIN sellers s ON s.id=a.seller_id AND s.user_id=a.user_id WHERE ${filter('a.currency','a.order_date')} ORDER BY a.order_date,a.id LIMIT 10001`,args);
    headers=['id','orderNumber','seller','currency','orderDate','lifecycle','goodsStatus','total','netPaid','balance'];values=rows.map(r=>[r.id,r.order_number,r.seller,r.currency,dateOnly(r.order_date),r.lifecycle,r.goods_status,money(r.total),money(r.net),money(BigInt(r.total)-BigInt(r.net))]);
  }else if(entity==='inventory'){
    rows=await tx.rows(`SELECT u.*,l.product_name_snapshot,o.currency ${inventorySource} WHERE u.user_id=$1 AND ${filter('o.currency','u.received_on')} ORDER BY u.id LIMIT 10001`,args);
    headers=['id','product','currency','ownershipStatus','receivedOn','acquisitionCost'];values=rows.map(r=>[r.id,r.product_name_snapshot,r.currency,r.ownership_status,dateOnly(r.received_on),money(r.acquisition_cost_minor)]);
  }else if(entity==='sales'){
    rows=await tx.rows(`SELECT s.*,coalesce(c.cost,0) cost ${saleSource} WHERE s.user_id=$1 AND ${filter('s.currency','s.sale_date')} ORDER BY s.sale_date,s.id LIMIT 10001`,args);
    headers=['id','currency','saleDate','salePrice','sellingFee','shippingFee','otherCost','acquisitionCost','profit','voidedAt'];values=rows.map(r=>[r.id,r.currency,dateOnly(r.sale_date),money(r.sale_price_minor),money(r.selling_fee_minor),money(r.shipping_fee_minor),money(r.other_cost_minor),money(r.cost),money(BigInt(r.sale_price_minor)-BigInt(r.selling_fee_minor)-BigInt(r.shipping_fee_minor)-BigInt(r.other_cost_minor)-BigInt(r.cost)),timestamp(r.voided_at)]);
  }else{
    rows=await tx.rows(`SELECT p.*,o.currency FROM payment_entries p JOIN preorders o ON o.id=p.preorder_id AND o.user_id=p.user_id WHERE p.user_id=$1 AND ${filter('o.currency','p.paid_on')} ORDER BY p.paid_on,p.id LIMIT 10001`,args);
    headers=['id','preorderId','currency','direction','type','amount','paidOn','method','reference','voidedAt'];values=rows.map(r=>[r.id,r.preorder_id,r.currency,r.direction,r.payment_type,money(r.amount_minor),dateOnly(r.paid_on),r.method,r.reference,timestamp(r.voided_at)]);
  }
  return encodeCsv(headers,values);
}




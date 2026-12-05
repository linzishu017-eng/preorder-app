import { owned } from './db.mjs';
import { money } from './money.mjs';

export async function sellerSummary(tx,user,id) {
  await owned(tx,'sellers',id,user.id);
  // Aggregate lines and payments separately so multiple lines cannot multiply the ledger.
  const orders=await tx.rows(`SELECT o.currency,o.lifecycle,o.goods_status,
    coalesce(l.cost,0)-o.discount_minor+o.purchase_shipping_minor+o.other_purchase_fee_minor AS total,
    coalesce(p.net,0) AS net
    FROM preorders o
    LEFT JOIN (SELECT preorder_id,sum(quantity::numeric*unit_price_minor) cost FROM preorder_lines WHERE user_id=$1 GROUP BY preorder_id) l ON l.preorder_id=o.id
    LEFT JOIN (SELECT preorder_id,sum(CASE WHEN direction='PAYMENT' THEN amount_minor ELSE -amount_minor END) net FROM payment_entries WHERE user_id=$1 AND voided_at IS NULL GROUP BY preorder_id) p ON p.preorder_id=o.id
    WHERE o.user_id=$1 AND o.seller_id=$2`,[user.id,id]);
  const totals=new Map();
  const group=currency=>{if(!totals.has(currency))totals.set(currency,{toPay:0n,overpaid:0n,inventoryCost:0n,netPaid:0n,realizedProfit:0n});return totals.get(currency);};
  let completedOrderCount=0;
  for(const o of orders){
    const t=group(o.currency),net=BigInt(o.net),balance=BigInt(o.total)-net;
    t.netPaid+=net;
    if(o.lifecycle==='ACTIVE'){
      if(balance>0n)t.toPay+=balance;else t.overpaid-=balance;
      if(o.goods_status==='DELIVERED'&&balance<=0n)completedOrderCount++;
    }
  }
  const inventory=await tx.rows(`SELECT o.currency,sum(u.acquisition_cost_minor) cost FROM inventory_units u
    JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id
    JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id
    WHERE u.user_id=$1 AND o.seller_id=$2 AND u.ownership_status='IN_STOCK' GROUP BY o.currency`,[user.id,id]);
  for(const r of inventory)group(r.currency).inventoryCost=BigInt(r.cost);
  // Split net proceeds across ALL physical units in each sale, before filtering by seller.
  // Remainder cents go to ascending unit UUIDs; negative proceeds use the same signed rule.
  const shares=await tx.rows(`WITH units AS (
    SELECT s.currency,o.seller_id,i.acquisition_cost_snapshot_minor cost,
      s.sale_price_minor::numeric-s.selling_fee_minor-s.shipping_fee_minor-s.other_cost_minor net,
      count(*) OVER(PARTITION BY s.id) n,row_number() OVER(PARTITION BY s.id ORDER BY i.inventory_unit_id) position
    FROM sales s JOIN sale_items i ON i.sale_id=s.id AND i.user_id=s.user_id
    JOIN inventory_units u ON u.id=i.inventory_unit_id AND u.user_id=i.user_id
    JOIN preorder_lines l ON l.id=u.preorder_line_id AND l.user_id=u.user_id
    JOIN preorders o ON o.id=l.preorder_id AND o.user_id=l.user_id
    WHERE s.user_id=$1 AND s.voided_at IS NULL
  ) SELECT currency,sum(sign(net)*(trunc(abs(net)/n)+CASE WHEN position<=mod(abs(net),n) THEN 1 ELSE 0 END)-cost) profit
    FROM units WHERE seller_id=$2 GROUP BY currency`,[user.id,id]);
  for(const r of shares)group(r.currency).realizedProfit=BigInt(r.profit);
  return {preorderCount:orders.length,completedOrderCount,totalsByCurrency:[...totals].sort(([a],[b])=>a.localeCompare(b)).map(([currency,values])=>({currency,...Object.fromEntries(Object.entries(values).map(([key,value])=>[key,money(value)]))}))};
}

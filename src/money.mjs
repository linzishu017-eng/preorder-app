import { fail } from './errors.mjs';
export const MAX=99999999999999n;
export const minor = value => BigInt(value.replace('.',''));
export function money(value) { const n=BigInt(value),a=n<0n?-n:n; return `${n<0n?'-':''}${a/100n}.${String(a%100n).padStart(2,'0')}`; }
export function bounded(n) { if(n<0n || n>MAX) fail(422,'INVALID_AMOUNT','The resulting amount is outside the supported range.'); return n; }
export const dateOnly = value => value == null ? null : typeof value==='string' ? value.slice(0,10) : value.toISOString().slice(0,10);
export const timestamp = value => value == null ? null : new Date(value).toISOString();
export function today(zone,now=new Date()) { const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value])); return `${p.year}-${p.month}-${p.day}`; }
export function pastDate(value,zone) { if(value && value>today(zone)) fail(422,'INVALID_DATE','The recorded date cannot be in the future.'); }
export function total(order,lines) {
  const subtotal=bounded(lines.reduce((sum,l)=>sum+BigInt(l.quantity)*BigInt(l.unit_price_minor),0n));
  const discount=BigInt(order.discount_minor);
  if(discount>subtotal) fail(422,'INVALID_AMOUNT','Discount cannot exceed the subtotal.');
  const result=bounded(subtotal-discount+BigInt(order.purchase_shipping_minor)+BigInt(order.other_purchase_fee_minor));
  if(order.deposit_required_minor!=null && BigInt(order.deposit_required_minor)>result) fail(422,'INVALID_AMOUNT','Required deposit cannot exceed the order total.');
  return result;
}
export function summary(order,lines,entries) {
  const active=entries.filter(p=>!p.voided_at),out=active.filter(p=>p.direction==='PAYMENT');
  const gross=bounded(out.reduce((s,p)=>s+BigInt(p.amount_minor),0n));
  const refunded=bounded(active.filter(p=>p.direction==='REFUND').reduce((s,p)=>s+BigInt(p.amount_minor),0n));
  const net=gross-refunded;
  if(net<0n) fail(422,'REFUND_EXCEEDS_NET_PAID','Refunds cannot exceed recorded payments.');
  bounded(net);
  const loss=BigInt(order.retained_loss_minor||0);
  if(order.lifecycle==='CANCELLED' && loss>net) fail(422,'INVALID_SETTLEMENT','Net paid cannot be less than retained loss.');
  const orderTotal=total(order,lines),balance=orderTotal-net;
  const status=order.lifecycle==='CANCELLED'?'CANCELLED':balance<0n?'OVERPAID':balance===0n?'FULLY_PAID':net===0n?'UNPAID':order.merchant_received_on?'FINAL_PAYMENT_PENDING':out.every(p=>p.payment_type==='DEPOSIT')?'DEPOSIT_PAID':'PARTIALLY_PAID';
  return {orderTotal:money(orderTotal),grossPaid:money(gross),refunded:money(refunded),netPaid:money(net),balance:money(balance),paymentStatus:status,refundExpected:money(order.lifecycle==='CANCELLED'?net-loss:0n),retainedLoss:money(loss)};
}
export function deadline(order,payment,zone,dueSoonDays=3) {
  let status,daysRemaining=null,daysOverdue=0;
  if(order.lifecycle==='CANCELLED') status='NOT_APPLICABLE';
  else if(minor(payment.balance)<=0n) status='COMPLETED';
  else if(!order.final_payment_due_date) status='NO_DEADLINE';
  else { daysRemaining=Math.round((Date.parse(dateOnly(order.final_payment_due_date))-Date.parse(today(zone)))/86400000);daysOverdue=Math.max(0,-daysRemaining);status=daysRemaining<0?'OVERDUE':daysRemaining===0?'DUE_TODAY':daysRemaining<=dueSoonDays?'DUE_SOON':'UPCOMING'; }
  return {status,daysRemaining,daysOverdue};
}
// Proportional per-unit allocation; largest remainder, stable line UUID/unit-number tie break.
export function allocate(lines,amount) {
  const units=lines.slice().sort((a,b)=>a.id.localeCompare(b.id)).flatMap(l=>Array.from({length:l.quantity},(_,i)=>({lineId:l.id,unitNumber:i+1,weight:BigInt(l.unit_price_minor)})));
  let weight=units.reduce((s,u)=>s+u.weight,0n);
  if(weight===0n) { for(const u of units) u.weight=1n;weight=BigInt(units.length); }
  for(const u of units) {u.cost=amount*u.weight/weight;u.remainder=amount*u.weight%weight;}
  let remainder=amount-units.reduce((s,u)=>s+u.cost,0n);
  for(const u of units.slice().sort((a,b)=>a.remainder>b.remainder?-1:a.remainder<b.remainder?1:0)) { if(remainder===0n) break;u.cost++;remainder--; }
  return units;
}

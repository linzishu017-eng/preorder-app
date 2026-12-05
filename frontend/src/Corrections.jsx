import { tr } from "./i18n";
import { useEffect, useState } from 'react';
import { allPages, request } from './api';
import { ActionForm, Button, ErrorBox, Field, Loading, Modal, amount, dateNow, moneyInput, useData } from './ui';
const methods = ['BANK_TRANSFER', 'CREDIT_CARD', 'CASH', 'DUITNOW', 'TOUCH_N_GO', 'PAYPAL', 'OTHER'];
const Reason = () => <Field label={tr("Reason for correction")} name="reason" required maxLength={500} type="textarea" />;
export default function CorrectionDialog({
  kind,
  orderId,
  payment,
  sale,
  user,
  onClose,
  onDone
}) {
  const [revision, setRevision] = useState(0);
  const state = useData(kind === 'sale' ? `/sales/${sale.id}` : `/preorders/${orderId}`, revision);
  const title = {
    payment: payment?.direction === 'REFUND' ? 'Correct refund' : 'Correct payment',
    pricing: 'Adjust pricing',
    settlement: 'Edit cancellation settlement',
    sale: 'Correct sale'
  }[kind];
  const reload = () => setRevision(v => v + 1);
  return <Modal title={tr(title)} onClose={onClose}>
    {state.loading ? <Loading /> : state.error ? <ErrorBox error={state.error} retry={reload} /> : <>
      <p className="hint">{tr("Your original history is preserved. Enter a reason so the change can be traced.")}</p>
      {kind === 'payment' ? <PaymentCorrection order={state.data} payment={payment} user={user} onDone={onDone} /> : kind === 'pricing' ? <PricingCorrection order={state.data} onDone={onDone} /> : kind === 'settlement' ? <SettlementCorrection order={state.data} onDone={onDone} /> : <SaleCorrection sale={state.data} user={user} onDone={onDone} />}
      <p className="hint">{tr("If this record has changed elsewhere, reload its latest values before editing again.")}</p>
      <Button type="button" onClick={reload}>{tr("Reload latest values")}</Button>
    </>}
  </Modal>;
}
function PaymentCorrection({
  order,
  payment: p,
  user,
  onDone
}) {
  const refund = p.direction === 'REFUND';
  return <ActionForm path={`/${refund ? 'refunds' : 'payments'}/${p.id}/corrections`} label={tr("Save correction")} build={b => ({
    preorderVersion: order.version,
    reason: b.reason,
    replacement: {
      ...(!refund ? {
        type: b.type
      } : {}),
      amount: moneyInput(b.amount),
      paidOn: b.paidOn,
      method: b.method,
      reference: b.reference || null,
      notes: b.notes || null
    }
  })} onDone={onDone}>
    <p>{tr("Current entry:") + " "}{amount(p.amount, order.currency)}{tr(". Saving voids this entry and records its replacement. Existing proofs stay with the original entry.")}</p>
    {!refund && <Field label={tr("Payment type")} name="type" options={['DEPOSIT', 'ADDITIONAL', 'FINAL']} defaultValue={p.type} />}
    <div className="form-grid">
      <Field label={tr("Amount")} name="amount" defaultValue={p.amount} inputMode="decimal" required />
      <Field label={tr("Payment date")} name="paidOn" type="date" defaultValue={p.paidOn} max={dateNow(user.timeZone)} required />
    </div>
    <Field label={tr("Payment method")} name="method" options={methods} defaultValue={p.method} />
    <Field label={tr("Reference")} name="reference" defaultValue={p.reference || ''} maxLength={200} />
    <Field label={tr("Notes")} name="notes" defaultValue={p.notes || ''} type="textarea" maxLength={4000} />
    <Reason />
  </ActionForm>;
}
function PricingCorrection({
  order: o,
  onDone
}) {
  return <ActionForm path={`/preorders/${o.id}/pricing-corrections`} label={tr("Save pricing")} build={b => ({
    version: o.version,
    unitPrices: o.lines.map(l => ({
      lineId: l.id,
      unitPrice: moneyInput(b['price-' + l.id])
    })),
    discount: moneyInput(b.discount),
    purchaseShipping: moneyInput(b.purchaseShipping),
    otherPurchaseFee: moneyInput(b.otherPurchaseFee),
    depositRequired: b.depositRequired.trim() ? moneyInput(b.depositRequired) : null,
    reason: b.reason
  })} onDone={onDone}>
    <p>{tr("Current total:") + " "}{amount(o.summary.orderTotal, o.currency)}{tr(". Prices can change only before shipment or receipt. Quantities and recorded payments stay unchanged.")}</p>
    {o.lines.map((l, i) => <Field key={l.id} label={tr("Unit price {p0} — {p1} (quantity {p2})", {
      p0: i + 1,
      p1: l.productNameSnapshot,
      p2: l.quantity
    })} name={'price-' + l.id} defaultValue={l.unitPrice} inputMode="decimal" required />)}
    <div className="form-grid">
      <Field label={tr("Discount")} name="discount" defaultValue={o.discount} inputMode="decimal" required />
      <Field label={tr("Purchase shipping")} name="purchaseShipping" defaultValue={o.purchaseShipping} inputMode="decimal" required />
      <Field label={tr("Other purchase fee")} name="otherPurchaseFee" defaultValue={o.otherPurchaseFee} inputMode="decimal" required />
      <Field label={tr("Required deposit (optional)")} name="depositRequired" defaultValue={o.depositRequired || ''} inputMode="decimal" />
    </div><Reason />
  </ActionForm>;
}
function SettlementCorrection({
  order: o,
  onDone
}) {
  return <ActionForm path={`/preorders/${o.id}/settlement`} label={tr("Save settlement")} build={b => ({
    version: o.version,
    retainedLoss: moneyInput(b.retainedLoss),
    reason: b.reason
  })} onDone={onDone}>
    <p>{tr("Refund still expected:") + " "}{amount(o.summary.refundExpected, o.currency)}{tr(". Set the amount the seller keeps. Record money actually refunded using Record refund.")}</p>
    <Field label={tr("Retained loss")} name="retainedLoss" defaultValue={o.summary.retainedLoss} inputMode="decimal" required />
    <Reason />
  </ActionForm>;
}
function SaleCorrection({
  sale: s,
  user,
  onDone
}) {
  const [units, setUnits] = useState(null),
    [error, setError] = useState(null),
    [selected, setSelected] = useState(s.units.map(u => u.unitId));
  useEffect(() => {
    let alive = true;
    Promise.all([allPages('/inventory?ownershipStatus=IN_STOCK'), Promise.all(s.units.map(u => request('/inventory/' + u.unitId)))]).then(([stock, original]) => {
      if (alive) setUnits([...new Map([...original, ...stock].map(u => [u.id, u])).values()]);
    }).catch(e => {
      if (alive) setError(e);
    });
    return () => {
      alive = false;
    };
  }, [s.id]);
  if (s.voidedAt) return <ErrorBox error={new Error('This sale is already voided. Open the current sale from the list.')} />;
  if (error) return <ErrorBox error={error} />;
  if (!units) return <Loading />;
  return <ActionForm path={`/sales/${s.id}/corrections`} label={tr("Save correction")} build={b => {
    if (!selected.length) throw new Error('Select at least one item.');
    return {
      version: s.version,
      reason: b.reason,
      replacement: {
        unitIds: selected,
        saleDate: b.saleDate,
        salePrice: moneyInput(b.salePrice),
        sellingFee: moneyInput(b.sellingFee),
        shippingFee: moneyInput(b.shippingFee),
        otherCost: moneyInput(b.otherCost),
        platform: b.platform || null,
        buyer: b.buyer || null,
        notes: b.notes || null
      }
    };
  }} onDone={onDone}>
    <p>{tr("Saving replaces this sale and recalculates profit. Unselected original items return to stock. Choose items in one currency.")}</p>
    <div className="unit-picker">{units.map(u => <label className="check unit-check" key={u.id}><input type="checkbox" checked={selected.includes(u.id)} onChange={e => setSelected(v => e.target.checked ? [...v, u.id] : v.filter(id => id !== u.id))} />{u.productName}{" " + tr("· Unit") + " "}{u.unitNumber} · {u.currency}</label>)}</div>
    <div className="form-grid">
      <Field label={tr("Sale date")} name="saleDate" type="date" defaultValue={s.saleDate} max={dateNow(user.timeZone)} required />
      <Field label={tr("Sale price")} name="salePrice" defaultValue={s.salePrice} inputMode="decimal" required />
      <Field label={tr("Selling fee")} name="sellingFee" defaultValue={s.sellingFee} inputMode="decimal" required />
      <Field label={tr("Shipping fee")} name="shippingFee" defaultValue={s.shippingFee} inputMode="decimal" required />
      <Field label={tr("Other cost")} name="otherCost" defaultValue={s.otherCost} inputMode="decimal" required />
      <Field label={tr("Platform")} name="platform" defaultValue={s.platform || ''} maxLength={200} />
      <Field label={tr("Buyer")} name="buyer" defaultValue={s.buyer || ''} maxLength={200} />
    </div>
    <Field label={tr("Notes")} name="notes" defaultValue={s.notes || ''} type="textarea" maxLength={4000} /><Reason />
  </ActionForm>;
}

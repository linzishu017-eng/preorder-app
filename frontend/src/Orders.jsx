import OrderWorkspace from './OrderWorkspace';
import { tr } from "./i18n";
import CorrectionDialog from './Corrections';
import { useState, useEffect } from 'react';
import { ArrowLeft, Plus, Trash2, Package, Truck, CreditCard } from 'lucide-react';
import { allPages, request } from './api';
import { dateLabel, useData, Heading, Button, Empty, ErrorBox, Loading, Field, ActionForm, Modal, Table, Pager, usePages, Badge, amount, human, currencies, dateNow, moneyInput } from './ui';
import Attachments from './Attachments';
export const methods = ['BANK_TRANSFER', 'CREDIT_CARD', 'CASH', 'DUITNOW', 'TOUCH_N_GO', 'PAYPAL', 'OTHER'];
export function PaymentFields({
  user,
  refund = false,
  prefix = ''
}) {
  return <>{!refund && <Field label={tr("Payment type")} name={prefix + 'type'} options={['DEPOSIT', 'ADDITIONAL', 'FINAL']} defaultValue="DEPOSIT" />}<div className="form-grid"><Field label={tr("Amount")} name={prefix + 'amount'} required inputMode="decimal" placeholder="0.00" /><Field label={tr("Payment date")} name={prefix + 'paidOn'} type="date" required defaultValue={dateNow(user.timeZone)} max={dateNow(user.timeZone)} /></div><Field label={tr("Payment method")} name={prefix + 'method'} options={methods} /><Field label={tr("Reference")} name={prefix + 'reference'} maxLength={200} /><Field label={tr("Notes")} name={prefix + 'notes'} type="textarea" maxLength={4000} /></>;
}
function paymentBody(b, refund = false) {
  return {
    ...(!refund ? {
      type: b.type
    } : {}),
    amount: moneyInput(b.amount),
    paidOn: b.paidOn,
    method: b.method,
    reference: b.reference || null,
    notes: b.notes || null
  };
}
export function NewOrder({
  user,
  onClose,
  onDone,
  wishlist
}) {
  const [options, setOptions] = useState(null),
    [error, setError] = useState(null),
    [lines, setLines] = useState([crypto.randomUUID()]),
    [initial, setInitial] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([allPages('/products'), allPages('/sellers')]).then(([products, sellers]) => {
      if (alive) setOptions({
        products,
        sellers
      });
    }).catch(e => {
      if (alive) setError(e);
    });
    return () => {
      alive = false;
    };
  }, []);
  return <Modal title={wishlist ? tr("Convert wishlist to preorder") : tr("New preorder")} onClose={onClose}><ErrorBox error={error} />{!options && !error ? <Loading /> : options && (!options.products.length || !options.sellers.length) ? <Empty title={tr("Set up your catalog first")} description={tr("Add at least one product and one seller before creating a preorder.")} action={<Button onClick={onClose}>{tr("Back to workspace")}</Button>} /> : options && <ActionForm path={wishlist ? `/wishlist/${wishlist.id}/convert` : "/preorders"} label={wishlist ? tr("Convert to preorder") : tr("Create preorder")} build={b => {
      const preorder = {
        sellerId: b.sellerId,
        currency: b.currency,
        orderDate: b.orderDate,
        orderNumber: b.orderNumber || null,
        finalPaymentDueDate: b.finalPaymentDueDate || null,
        expectedMerchantArrival: b.expectedMerchantArrival || null,
        discount: moneyInput(b.discount || '0'),
        purchaseShipping: moneyInput(b.purchaseShipping || '0'),
        otherPurchaseFee: moneyInput(b.otherPurchaseFee || '0'),
        notes: b.notes || null,
        lines: lines.map(id => ({
          productId: b['product-' + id],
          quantity: Number(b['quantity-' + id]),
          unitPrice: moneyInput(b['price-' + id])
        })),
        ...(initial ? {
          initialPayment: {
            type: b['initial-type'],
            amount: moneyInput(b['initial-amount']),
            paidOn: b['initial-paidOn'],
            method: b['initial-method'],
            reference: b['initial-reference'] || null,
            notes: b['initial-notes'] || null
          }
        } : {})
      };
      return wishlist ? {
        version: wishlist.version,
        preorder
      } : preorder;
    }} onDone={onDone}>{wishlist && <p className="hint">{tr("Choose the product for") + " "}{wishlist.name}{tr(". Review all order details before converting. This creates one preorder and keeps the wishlist history.")}</p>}<div className="form-grid"><Field label={tr("Seller")} name="sellerId" defaultValue={wishlist?.sellerId || undefined} required options={options.sellers.map(s => ({
          value: s.id,
          label: s.name
        }))} /><Field label={tr("Currency")} name="currency" options={currencies.map(c => ({
          value: c,
          label: c
        }))} defaultValue={wishlist?.currency || user.defaultCurrency} /><Field label={tr("Order number")} name="orderNumber" maxLength={200} /><Field label={tr("Order date")} name="orderDate" type="date" required defaultValue={dateNow(user.timeZone)} /></div><h3>{tr("Products")}</h3>{lines.map((id, i) => <div className="order-line-form" key={id}><Field label={tr("Product {p0}", {
          p0: i + 1
        })} name={'product-' + id} options={options.products.map(p => ({
          value: p.id,
          label: p.name + (p.variant ? ' · ' + p.variant : '')
        }))} required /><Field label={tr("Quantity")} name={'quantity-' + id} type="number" min="1" max="1000" defaultValue="1" required /><Field label={tr("Unit price")} name={'price-' + id} defaultValue={i === 0 ? wishlist?.expectedPrice || '' : ''} inputMode="decimal" placeholder="0.00" required />{lines.length > 1 && <button className="icon-button" type="button" aria-label={tr("Remove product {p0}", {
          p0: i + 1
        })} onClick={() => setLines(v => v.filter(x => x !== id))}><Trash2 size={16} /></button>}</div>)}<Button type="button" icon={Plus} disabled={lines.length >= 100} onClick={() => setLines(v => [...v, crypto.randomUUID()])}>{tr("Add product line")}</Button><div className="form-grid separated"><Field label={tr("Discount")} name="discount" inputMode="decimal" defaultValue="0.00" /><Field label={tr("Purchase shipping")} name="purchaseShipping" inputMode="decimal" defaultValue="0.00" /><Field label={tr("Other purchase fee")} name="otherPurchaseFee" inputMode="decimal" defaultValue="0.00" /><Field label={tr("Final payment due")} name="finalPaymentDueDate" type="date" /><Field label={tr("Expected merchant arrival")} name="expectedMerchantArrival" type="date" /></div><Field label={tr("Order notes")} name="notes" type="textarea" maxLength={4000} /><label className="check"><input type="checkbox" checked={initial} onChange={e => setInitial(e.target.checked)} />{tr("Record an initial payment")}</label>{initial && <PaymentFields user={user} prefix="initial-" />}</ActionForm>}</Modal>;
}
export default function Orders({
  user,
  go,
  id,
  onNew
}) {
  return id ? <OrderDetail user={user} id={id} go={go} /> : <OrderWorkspace user={user} go={go} onNew={onNew} />;
}
function OrderList({
  go,
  onNew
}) {
  const [q, setQ] = useState(''),
    [lifecycle, setLife] = useState('ACTIVE'),
    [rev, setRev] = useState(0);
  const pages = usePages();
  const {
    data,
    loading,
    error
  } = useData(`/preorders?lifecycle=${lifecycle}${q.length >= 2 ? '&q=' + encodeURIComponent(q) : ''}${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`, rev);
  return <><Heading title={tr("Preorders")} description={tr("Every deposit, deadline and delivery in one place.")} action={<Button primary icon={Plus} onClick={onNew}>{tr("New preorder")}</Button>} /><div className="toolbar"><input aria-label={tr("Search preorders")} placeholder={tr("Search orders, products or sellers…")} value={q} onChange={e => {
        setQ(e.target.value);
        pages.reset();
      }} /><select aria-label={tr("Order lifecycle")} value={lifecycle} onChange={e => {
        setLife(e.target.value);
        pages.reset();
      }}><option value="ACTIVE">{tr("Active orders")}</option><option value="CANCELLED">{tr("Cancelled orders")}</option></select></div><ErrorBox error={error} retry={() => setRev(rev + 1)} />{loading ? <Loading /> : data && <section className="panel"><Table items={data.items} columns={[{
        label: tr("Preorder"),
        render: o => <><strong>{o.orderNumber || o.lines[0]?.productNameSnapshot || 'Preorder'}</strong><small>{dateLabel(o.orderDate)} · {o.lines.reduce((n, l) => n + l.quantity, 0)}{" " + tr("items")}</small></>
      }, {
        label: tr("Goods"),
        render: o => <Badge value={o.goodsStatus} />
      }, {
        label: tr("Payment"),
        render: o => <Badge value={o.summary.paymentStatus} />
      }, {
        label: tr("Balance"),
        money: true,
        render: o => amount(o.summary.balance, o.currency)
      }, {
        label: tr("Due date"),
        render: o => <>{o.finalPaymentDueDate ? dateLabel(o.finalPaymentDueDate) : tr("Not set")}{o.deadline.daysOverdue > 0 && <small className="danger">{o.deadline.daysOverdue}{" " + tr("days overdue")}</small>}</>
      }]} onRow={o => go('preorders/' + o.id)} /><Pager page={data.page} {...pages.props} /></section>}</>;
}
function OrderDetail({
  user,
  id,
  go
}) {
  const [revision, setRev] = useState(0),
    [extra, setExtra] = useState(null),
    [extraError, setExtraError] = useState(null),
    [action, setAction] = useState(null),
    [selected, setSelected] = useState([]),
    [tab, setTab] = useState('Payments'),
    [correction, setCorrection] = useState(null);
  const {
    data: o,
    loading,
    error
  } = useData('/preorders/' + id, revision);
  useEffect(() => {
    let alive = true;
    setExtra(null);
    setExtraError(null);
    Promise.all([allPages(`/preorders/${id}/payments?includeVoided=true`), allPages(`/preorders/${id}/shipments`), allPages(`/inventory?preorderId=${id}&ownershipStatus=INCOMING`)]).then(([payments, shipments, units]) => {
      if (alive) setExtra({
        payments,
        shipments,
        units
      });
    }).catch(e => {
      if (alive) setExtraError(e);
    });
    return () => {
      alive = false;
    };
  }, [id, revision]);
  const done = () => {
    setCorrection(null);
    setAction(null);
    setSelected([]);
    setRev(v => v + 1);
  };
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} retry={done} />;
  const open = name => {
    setSelected([]);
    setAction({
      name
    });
  };
  const available = extra?.units.filter(u => action?.name === 'Create shipment' ? !u.shipmentId : true) || [];
  return <><button className="text-button back" onClick={() => go('preorders')}><ArrowLeft size={15} />{tr("All preorders")}</button><Heading title={o.orderNumber || o.lines[0]?.productNameSnapshot || 'Preorder'} description={tr("Ordered {p0} · {p1}", {
      p0: dateLabel(o.orderDate),
      p1: o.currency
    })} action={<Button onClick={() => open('Edit order')}>{tr("Edit order")}</Button>} /><div className="row-actions"><Badge value={o.goodsStatus} /><Badge value={o.summary.paymentStatus} /></div><div className="metrics separated">{[['Order total', o.summary.orderTotal], ['Net paid', o.summary.netPaid], ['Balance', o.summary.balance], ['Refund expected', o.summary.refundExpected]].map(([k, v]) => <section key={k}><span>{tr(k)}</span><strong>{amount(v, o.currency)}</strong></section>)}</div><div className="toolbar wrap">{o.lifecycle === 'CANCELLED' ? <Button onClick={() => setCorrection({
        kind: 'settlement'
      })}>{tr("Edit settlement")}</Button> : <Button onClick={() => setCorrection({
        kind: 'pricing'
      })}>{tr("Adjust pricing")}</Button>}<Button primary icon={CreditCard} onClick={() => open('Record payment')} disabled={o.lifecycle === 'CANCELLED'}>{tr("Record payment")}</Button><Button onClick={() => open('Record refund')}>{tr("Record refund")}</Button><Button icon={Package} onClick={() => open('Receive items')} disabled={!extra?.units.length || o.lifecycle === 'CANCELLED'}>{tr("Receive items")}</Button><Button icon={Truck} onClick={() => open('Create shipment')} disabled={!extra?.units.length || o.lifecycle === 'CANCELLED'}>{tr("Create shipment")}</Button><Button onClick={() => open('Update goods status')} disabled={o.lifecycle === 'CANCELLED'}>{tr("Update goods status")}</Button>{o.lifecycle !== 'CANCELLED' && <Button onClick={() => open('Cancel order')}>{tr("Cancel order")}</Button>}</div><section className="panel"><div className="panel-heading"><h2>{tr("Order items")}</h2><span className="hint">{tr("Final payment due:") + " "}{o.finalPaymentDueDate ? dateLabel(o.finalPaymentDueDate) : tr("Not set")}</span></div><Table items={o.lines} columns={[{
        label: tr("Product"),
        render: l => <><strong>{l.productNameSnapshot}</strong><small>{l.variantSnapshot}</small></>
      }, {
        label: tr("Quantity"),
        render: l => l.quantity
      }, {
        label: tr("Unit price"),
        money: true,
        render: l => amount(l.unitPrice, o.currency)
      }, {
        label: tr("Subtotal"),
        money: true,
        render: l => amount(l.subtotal, o.currency)
      }]} />{o.notes && <p className="panel-note">{o.notes}</p>}</section><div className="tabs">{['Payments', 'Shipments'].map(t => <button key={t} className={tab === t ? 'selected' : ''} onClick={() => setTab(t)}>{tr(t)}</button>)}</div><ErrorBox error={extraError} retry={done} />{!extra && !extraError ? <Loading /> : extra && <section className="panel">{tab === 'Payments' ? <Table items={extra.payments} emptyTitle={tr("No payments recorded")} columns={[{
        label: tr("Date"),
        render: p => dateLabel(p.paidOn)
      }, {
        label: tr("Type"),
        render: p => <>{human(p.type)}{p.voidedAt && <small>{tr("Voided")}</small>}</>
      }, {
        label: tr("Method"),
        render: p => human(p.method)
      }, {
        label: tr("Amount"),
        money: true,
        render: p => amount(p.amount, o.currency)
      }, {
        label: tr("Actions"),
        render: p => <div className="row-actions"><Button onClick={() => setAction({
            name: 'Payment proof',
            payment: p
          })}>{tr("Proof")}</Button>{!p.voidedAt && <><Button onClick={() => setCorrection({
              kind: 'payment',
              payment: p
            })}>{tr("Correct")}</Button><Button onClick={() => setAction({
              name: 'Void payment',
              payment: p
            })}>{tr("Void")}</Button></>}</div>
      }]} /> : <Table items={extra.shipments} emptyTitle={tr("No shipments yet")} columns={[{
        label: tr("Courier"),
        render: s => s.courier || 'Not set'
      }, {
        label: tr("Tracking"),
        render: s => s.trackingNumber || 'Not set'
      }, {
        label: tr("Status"),
        render: s => <Badge value={s.status} />
      }, {
        label: tr("Expected delivery"),
        render: s => s.expectedDeliveryOn ? dateLabel(s.expectedDeliveryOn) : 'Not set'
      }, {
        label: tr("Actions"),
        render: s => <Button disabled={s.status === 'DELIVERED'} onClick={() => setAction({
          name: 'Edit shipment',
          shipment: s
        })}>{tr("Edit")}</Button>
      }]} />}</section>}{correction && <CorrectionDialog {...correction} orderId={id} user={user} onClose={() => setCorrection(null)} onDone={done} />} {action && <Modal title={tr(action.name)} onClose={() => setAction(null)}>{['Record payment', 'Record refund'].includes(action.name) ? <ActionForm path={`/preorders/${id}/${action.name === 'Record refund' ? 'refunds' : 'payments'}`} build={b => paymentBody(b, action.name === 'Record refund')} label={tr(action.name)} onDone={done}><p className="hint">{tr("Recording a payment does not move money. Overpayments are allowed.")}</p><PaymentFields user={user} refund={action.name === 'Record refund'} /></ActionForm> : action.name === 'Payment proof' ? <Attachments parentType="PAYMENT" parentId={action.payment.id} /> : action.name === 'Void payment' ? <ActionForm path={`/payments/${action.payment.id}/void`} build={b => ({
        preorderVersion: o.version,
        reason: b.reason
      })} onDone={done} label={tr("Void payment")}><p>{tr("This keeps the original record in history and recalculates the balance.")}</p><Field label={tr("Reason")} name="reason" required maxLength={500} /></ActionForm> : action.name === 'Edit order' ? <ActionForm path={`/preorders/${id}`} method="PATCH" build={b => ({
        version: o.version,
        orderNumber: b.orderNumber || null,
        finalPaymentDueDate: b.finalPaymentDueDate || null,
        expectedMerchantArrival: b.expectedMerchantArrival || null,
        notes: b.notes || null
      })} onDone={done}><Field label={tr("Order number")} name="orderNumber" defaultValue={o.orderNumber || ''} /><Field label={tr("Final payment due")} name="finalPaymentDueDate" type="date" defaultValue={o.finalPaymentDueDate || ''} /><Field label={tr("Expected merchant arrival")} name="expectedMerchantArrival" type="date" defaultValue={o.expectedMerchantArrival || ''} /><Field label={tr("Notes")} name="notes" type="textarea" defaultValue={o.notes || ''} /></ActionForm> : action.name === 'Cancel order' ? <ActionForm path={`/preorders/${id}/cancel`} build={b => ({
        version: o.version,
        cancelledOn: b.cancelledOn,
        retainedLoss: moneyInput(b.retainedLoss),
        reason: b.reason
      })} label={tr("Cancel order")} onDone={done}><p>{tr("This cancels the preorder. Any refund is recorded separately.")}</p><Field label={tr("Cancellation date")} name="cancelledOn" type="date" required defaultValue={dateNow(user.timeZone)} /><Field label={tr("Retained loss")} name="retainedLoss" defaultValue="0.00" required inputMode="decimal" /><Field label={tr("Reason")} name="reason" required maxLength={500} /></ActionForm> : action.name === 'Update goods status' ? <ActionForm path={`/preorders/${id}/goods-status`} build={b => ({
        version: o.version,
        status: b.status,
        merchantReceivedOn: b.merchantReceivedOn || null
      })} onDone={done}><Field label={tr("Goods status")} name="status" options={['WAITING_PRODUCTION', 'WAITING_MERCHANT_ARRIVAL', 'MERCHANT_RECEIVED', 'WAITING_SHIPMENT']} /><Field label={tr("Merchant received date")} name="merchantReceivedOn" type="date" defaultValue={o.merchantReceivedOn || ''} /><p className="hint">{tr("Progress must move forward. A received date is required for Merchant received.")}</p></ActionForm> : action.name === 'Edit shipment' ? <ActionForm path={`/shipments/${action.shipment.id}`} method="PATCH" build={b => ({
        version: action.shipment.version,
        status: b.status,
        courier: b.courier || null,
        trackingNumber: b.trackingNumber || null,
        expectedDeliveryOn: b.expectedDeliveryOn || null,
        shippedOn: b.shippedOn || null
      })} onDone={done}><Field label={tr("Status")} name="status" defaultValue={action.shipment.status} options={['PREPARING', 'SHIPPED', 'IN_TRANSIT']} /><Field label={tr("Courier")} name="courier" defaultValue={action.shipment.courier || ''} /><Field label={tr("Tracking number")} name="trackingNumber" defaultValue={action.shipment.trackingNumber || ''} /><Field label={tr("Shipped on")} name="shippedOn" type="date" defaultValue={action.shipment.shippedOn || ''} /><Field label={tr("Expected delivery")} name="expectedDeliveryOn" type="date" defaultValue={action.shipment.expectedDeliveryOn || ''} /></ActionForm> : <ActionForm path={`/preorders/${id}/${action.name === 'Receive items' ? 'receive' : 'shipments'}`} label={tr(action.name)} build={b => {
        if (!selected.length) throw new Error('Select at least one item.');
        return action.name === 'Receive items' ? {
          preorderVersion: o.version,
          unitIds: selected,
          receivedOn: b.receivedOn,
          condition: b.condition
        } : {
          unitIds: selected,
          courier: b.courier || null,
          trackingNumber: b.trackingNumber || null,
          expectedDeliveryOn: b.expectedDeliveryOn || null
        };
      }} onDone={done}><h3>{tr("Select items")}</h3>{available.map(u => <label className="check unit-check" key={u.id}><input type="checkbox" checked={selected.includes(u.id)} onChange={e => setSelected(v => e.target.checked ? [...v, u.id] : v.filter(x => x !== u.id))} />{u.productName}{" " + tr("· Unit") + " "}{u.unitNumber}</label>)}{!available.length && <p>{tr("No eligible items available.")}</p>}{action.name === 'Receive items' ? <><Field label={tr("Received on")} name="receivedOn" type="date" required defaultValue={dateNow(user.timeZone)} /><Field label={tr("Condition")} name="condition" options={['NEW', 'OPENED', 'DAMAGED', 'USED', 'OTHER']} /></> : <><p className="hint">{tr("The order must be fully paid before creating a shipment.")}</p><Field label={tr("Courier")} name="courier" /><Field label={tr("Tracking number")} name="trackingNumber" /><Field label={tr("Expected delivery")} name="expectedDeliveryOn" type="date" /></>}</ActionForm>}</Modal>}</>;
}



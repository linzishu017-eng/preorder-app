import { tr } from "./i18n";
import { useState } from 'react';
import { useData, Loading, ErrorBox, Empty, amount } from './ui';
export default function SellerSummary({
  id
}) {
  const [revision, setRevision] = useState(0);
  const {
    data,
    loading,
    error
  } = useData(`/sellers/${id}/summary`, revision);
  return <section className="separated" aria-label={tr("Seller statistics")}>
    <h3>{tr("Seller statistics")}</h3>
    {loading ? <Loading /> : error ? <ErrorBox error={error} retry={() => setRevision(v => v + 1)} /> : data && <>
      <p className="hint">{data.preorderCount}{" " + tr("preorders ·") + " "}{data.completedOrderCount}{" " + tr("completed")}</p>
      <p className="hint">{tr("Completed means all items received and fully paid. Cancelled orders are excluded from outstanding balances.")}</p>
      {!data.totalsByCurrency.length ? <Empty title={tr("No orders with this seller yet")} /> : data.totalsByCurrency.map(t => <section className="panel padded separated" key={t.currency}>
        <h3>{t.currency}</h3>
        <dl>{[['Net paid', 'netPaid'], ['To pay', 'toPay'], ['Overpaid', 'overpaid'], ['Inventory cost', 'inventoryCost'], ['Realized profit', 'realizedProfit']].map(([label, key]) => <div className="section-line" key={key}><dt>{tr(label)}</dt><dd>{amount(t[key], t.currency)}</dd></div>)}</dl>
      </section>)}
      <p className="hint">{tr("Net sale proceeds are split equally per item, then each item's purchase cost is deducted. Remainder cents follow a fixed item order. Voided sales are excluded.")}</p>
    </>}
  </section>;
}

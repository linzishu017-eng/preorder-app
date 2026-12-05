import MonthlyTrends from './MonthlyTrends';
import { tr, getLanguage } from "./i18n";
import { useState, useRef } from 'react';
import { csvDownload } from './api';
import { useData, Button, ErrorBox, Loading, Empty, amount, human, currencies, dateNow } from './ui';
const kinds = ['spending', 'sales', 'inventory', 'outstanding', 'aging', 'preorder-status'];
function save(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const cell = v => '"' + String(v ?? '').replace(/^[\s\uFEFF]*[=+@-]/u, m => "'" + m).replaceAll('"', '""') + '"';
export default function Reports({
  user
}) {
  const [kind, setKind] = useState('spending'),
    [currency, setCurrency] = useState(user.defaultCurrency),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [applied, setApplied] = useState({
      kind: 'spending',
      currency: user.defaultCurrency,
      from: '',
      to: ''
    }),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false),
    [entity, setEntity] = useState('preorders'),
    lock = useRef(false);
  const dated = ['spending', 'sales'].includes(kind),
    q = new URLSearchParams({
      currency: applied.currency,
      ...(applied.from ? {
        from: applied.from,
        to: applied.to
      } : {})
    }),
    {
      data,
      loading,
      error: loadError
    } = useData(`/reports/${applied.kind}?${q}`, revision);
  const validateDates = () => {
    if (Boolean(from) !== Boolean(to)) throw new Error('Choose both start and end dates.');
    if (from > to) throw new Error('Start date must not follow end date.');
  };
  async function download() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      validateDates();
      const query = new URLSearchParams({
        currency,
        ...(from ? {
          from,
          to
        } : {})
      });
      save(await csvDownload(`/exports/${entity}?${query}`), `${entity}-${currency}-${dateNow(user.timeZone)}.csv`);
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const revenue = data?.rows.filter(r => r.label.startsWith('REVENUE:')).reduce((n, r) => n + BigInt(r.amount.replace('.', '')), 0n) || 0n,
    profit = data?.rows.filter(r => r.label.startsWith('PROFIT:')).reduce((n, r) => n + BigInt(r.amount.replace('.', '')), 0n) || 0n;
  const margin = revenue === 0n ? 'N/A' : `${profit < 0n ? '-' : ''}${(profit < 0n ? -profit : profit) * 10000n / revenue / 100n}.${String((profit < 0n ? -profit : profit) * 10000n / revenue % 100n).padStart(2, '0')}%`;
  return <div className="reports-page"><div className="page-heading"><div><h1>{tr("Reports & exports")}</h1><p>{tr("Understand your collection, one currency at a time.")}</p></div></div>
 <section className="panel padded"><form onSubmit={e => {
        e.preventDefault();
        setError(null);
        try {
          if (dated) validateDates();
          setApplied({
            kind,
            currency,
            from: dated ? from : '',
            to: dated ? to : ''
          });
          setRevision(v => v + 1);
        } catch (e) {
          setError(e);
        }
      }}>
 <div className="form-grid"><label>{tr("Report")}<select value={kind} onChange={e => setKind(e.target.value)}>{kinds.map(k => <option key={k} value={k}>{human(k.replaceAll('-', '_'))}</option>)}</select></label><label>{tr("Currency")}<select value={currency} onChange={e => setCurrency(e.target.value)}>{currencies.map(c => <option key={c}>{c}</option>)}</select></label><label>{tr("From")}<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label><label>{tr("To")}<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label></div>
 <p className="hint">{dated ? tr("Leave dates empty for the current calendar year.") : tr("This report shows the current snapshot; dates apply only to record exports.")}{" " + tr("Date ranges can span up to 10 years.")}</p><Button primary>{tr("Apply report filters")}</Button></form><ErrorBox error={error} /></section>
 <section className="panel padded separated"><h2>{human(applied.kind.replaceAll('-', '_'))} · {applied.currency}</h2>{loading ? <Loading /> : loadError ? <ErrorBox error={loadError} retry={() => setRevision(v => v + 1)} /> : data && <><p className="hint">{data.from ? `${data.from} — ${data.to}` : tr("Current snapshot")}{" " + tr("· Generated") + " "}{new Date(data.generatedAt).toLocaleString(getLanguage())}</p>{applied.kind === 'sales' && <p>{tr("Profit margin:") + " "}{margin}</p>}{!data.rows.length ? <Empty title={tr("No matching records")} /> : <div className="table-scroll" tabIndex="0"><table><thead><tr><th>{tr("Group")}</th><th>{tr("Count")}</th><th>{tr("Amount")}</th></tr></thead><tbody>{data.rows.map(r => <tr key={r.label}><td>{applied.kind === 'inventory' ? r.label : r.label.split(':').map((part, index) => index === 0 ? human(part) : part).join(': ')}</td><td>{r.count}</td><td>{amount(r.amount, r.currency)}</td></tr>)}</tbody></table></div>}<Button onClick={() => save(new Blob(['\uFEFF' + [['kind', 'from', 'to', 'label', 'currency', 'count', 'amount'], ...data.rows.map(r => [data.kind, data.from, data.to, r.label, r.currency, r.count, r.amount])].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'], {
          type: 'text/csv;charset=utf-8'
        }), `${applied.kind}-${applied.currency}-report.csv`)}>{tr("Download report CSV")}</Button></>}</section>
 <MonthlyTrends currency={applied.currency} from={applied.from} to={applied.to} user={user}/><section className="panel padded separated"><h2>{tr("Export records")}</h2><p className="hint">{tr("Uses the currency and dates above. Maximum 10,000 records. Dates filter order date, receipt date, sale date or payment date. Voided sales and payments remain in exports for audit.")}</p><label>{tr("Records")}<select value={entity} onChange={e => setEntity(e.target.value)}>{['preorders', 'inventory', 'sales', 'payments'].map(e => <option key={e} value={e}>{human(e)}</option>)}</select></label><Button disabled={busy} onClick={download}>{busy ? tr("Preparing CSV…") : tr("Download records CSV")}</Button></section></div>;
}




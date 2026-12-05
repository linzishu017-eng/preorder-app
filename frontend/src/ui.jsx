import { tr } from "./i18n";
import { useState, useEffect, useRef } from 'react';
import { Package, Plus, X, ArrowUpRight, RefreshCw, LoaderCircle } from 'lucide-react';
import { request, mutate, currentSession } from './api';
export const human = s => s ? tr(String(s).toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())) : '—';
export function amount(value, currency = 'MYR') {
  if (value == null) return '—';
  const [whole, fraction = '00'] = String(value).split('.');
  return `${currency === 'MYR' ? 'RM' : currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}
export function dateLabel(value) {
  if (!value) return '—';
  const [y, m, d] = value.split('-');
  const format = currentSession()?.user.dateFormat;
  return format === 'DD/MM/YYYY' ? `${d}/${m}/${y}` : format === 'MM/DD/YYYY' ? `${m}/${d}/${y}` : value;
}
export function dateNow(zone = 'Asia/Kuala_Lumpur') {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function moneyInput(value) {
  const v = String(value).trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(v)) throw new Error('Enter an amount with up to two decimal places.');
  const [w, f = ''] = v.split('.');
  return `${BigInt(w)}.${f.padEnd(2, '0')}`;
}
export function useData(path, revision = 0) {
  const [state, set] = useState({
    loading: true,
    data: null,
    error: null
  });
  useEffect(() => {
    const controller = new AbortController();
    set({
      loading: true,
      data: null,
      error: null
    });
    request(path, {
      signal: controller.signal
    }).then(data => set({
      loading: false,
      data,
      error: null
    })).catch(error => {
      if (error.name !== 'AbortError') set({
        loading: false,
        data: null,
        error
      });
    });
    return () => controller.abort();
  }, [path, revision]);
  return state;
}
export function Button({
  children,
  primary = false,
  icon: Icon,
  ...props
}) {
  return <button className={primary ? 'button primary' : 'button'} {...props}>{Icon && <Icon size={16} />} {children}</button>;
}
export function Heading({
  title,
  description,
  action
}) {
  return <header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</header>;
}
export function Empty({
  title = tr('Nothing here yet'),
  description,
  action,
  icon: Icon = Package
}) {
  return <div className="empty"><span className="empty-icon"><Icon size={26} strokeWidth={1.4} /></span><h3>{title}</h3>{description && <p>{description}</p>}{action}</div>;
}
export function ErrorBox({
  error,
  retry
}) {
  if (!error) return null;
  return <div className="error-box" role="alert"><strong>{error.code === 'VERSION_CONFLICT' ? tr("This record has changed. Reload before editing again.") : tr(error.message || String(error))}</strong>{error.fields?.map((f, i) => <small key={i}>{f.field}: {tr(f.message)}</small>)}{retry && <Button onClick={retry} icon={RefreshCw}>{tr("Try again")}</Button>}</div>;
}
export function Loading() {
  return <div className="loading" role="status"><LoaderCircle className="spin" size={18} />{" " + tr("Loading your workspace…")}</div>;
}
export function Badge({
  value
}) {
  const v = value || 'UNKNOWN',
    tone = /OVERDUE|CANCELLED|DAMAGED/.test(v) ? 'red' : /OVERPAID|DUE_TODAY|PENDING/.test(v) ? 'amber' : /FULLY_PAID|IN_STOCK|DELIVERED|COMPLETED/.test(v) ? 'green' : '';
  return <span className={'badge ' + tone}><i />{human(v)}</span>;
}
export function Field({
  label,
  name,
  options,
  type = 'text',
  ...props
}) {
  return <label className="field"><span>{label}</span>{options ? <select name={name} aria-label={label} {...props}>{options.map(o => <option key={typeof o === 'string' ? o : o.value} value={typeof o === 'string' ? o : o.value}>{typeof o === 'string' ? human(o) : o.label}</option>)}</select> : type === 'textarea' ? <textarea name={name} {...props} /> : <input name={name} type={type} {...props} />}</label>;
}
export function Modal({
  title,
  onClose,
  children
}) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return <dialog ref={ref} className="modal" onCancel={e => {
    e.preventDefault();
    onClose();
  }}><header><h2>{title}</h2><button className="icon-button" aria-label={tr("Close dialog")} onClick={onClose}><X size={20} /></button></header>{children}</dialog>;
}
export function ActionForm({
  path,
  method = 'POST',
  build,
  onDone,
  children,
  label = tr('Save changes'),
  onSubmit
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    lock = useRef(false),
    uncertain = useRef(null);
  return <form onSubmit={async e => {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const body = uncertain.current ?? build(Object.fromEntries(new FormData(e.currentTarget)));
      uncertain.current = body;
      const result = onSubmit ? await onSubmit(body) : await mutate(path, body, method);
      uncertain.current = null;
      onDone?.(result);
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.code !== 'OPERATION_IN_PROGRESS') uncertain.current = null;
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }}><ErrorBox error={error} />{error && uncertain.current && <p className="hint">{tr("Retry keeps the same submission to prevent duplicates.")}</p>}<fieldset disabled={busy || !!(error && uncertain.current)}>{children}</fieldset><footer className="form-footer"><Button primary disabled={busy} icon={busy ? LoaderCircle : undefined}>{busy ? tr("Saving…") : error && uncertain.current ? tr("Retry submission") : label}</Button></footer></form>;
}
export function Table({
  columns,
  items,
  emptyTitle = tr('No records yet'),
  onRow
}) {
  if (!items.length) return <Empty title={emptyTitle} />;
  return <div className="table-scroll" tabIndex="0"><table><thead><tr>{columns.map(c => <th key={tr(c.label)} className={c.money ? 'numeric' : ''}>{tr(c.label)}</th>)}{onRow && <th><span className="sr-only">{tr("Details")}</span></th>}</tr></thead><tbody>{items.map(row => <tr key={row.id}>{columns.map(c => <td key={tr(c.label)} className={c.money ? 'numeric' : ''}>{c.render(row)}</td>)}{onRow && <td><button className="icon-button" aria-label={tr("Open {p0}", {
              p0: row.orderNumber || row.name || row.productName || 'record'
            })} onClick={() => onRow(row)}><ArrowUpRight size={17} /></button></td>}</tr>)}</tbody></table></div>;
}
export function Pager({
  page,
  next,
  back,
  canBack
}) {
  return <div className="pager"><Button disabled={!canBack} onClick={back}>{tr("Previous")}</Button><Button disabled={!page?.hasMore} onClick={() => next(page.nextCursor)}>{tr("Next")}</Button></div>;
}
export function usePages() {
  const [cursors, set] = useState([]);
  return {
    cursor: cursors.at(-1),
    reset: () => set([]),
    props: {
      canBack: !!cursors.length,
      next: c => set(v => [...v, c]),
      back: () => set(v => v.slice(0, -1))
    }
  };
}
export const currencies = ['MYR', 'USD', 'SGD', 'GBP', 'CNY', 'EUR'];
export { Plus };


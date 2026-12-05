import { tr } from "./i18n";
import { useState, useEffect } from 'react';
import { request, allPages } from './api';
import { NewOrder } from './Orders';
import { useData, Heading, Button, ErrorBox, Loading, Field, ActionForm, Modal, Table, Pager, usePages, amount, currencies, moneyInput, dateLabel } from './ui';
export default function Wishlist({
  user,
  go
}) {
  const [revision, setRevision] = useState(0),
    [q, setQ] = useState(''),
    [priority, setPriority] = useState(''),
    [archived, setArchived] = useState(false),
    [editing, setEditing] = useState(null),
    [selected, setSelected] = useState(null),
    [converting, setConverting] = useState(null),
    [reloadError, setReloadError] = useState(null);
  const pages = usePages(),
    query = new URLSearchParams({
      archived,
      ...(q.trim().length >= 2 ? {
        q
      } : {}),
      ...(priority ? {
        priority
      } : {}),
      ...(pages.cursor ? {
        cursor: pages.cursor
      } : {})
    });
  const {
    data,
    loading,
    error
  } = useData('/wishlist?' + query, revision);
  const [sellers, setSellers] = useState(null),
    [sellerError, setSellerError] = useState(null);
  useEffect(() => {
    let alive = true;
    allPages('/sellers').then(items => {
      if (alive) setSellers({
        items
      });
    }).catch(e => {
      if (alive) setSellerError(e);
    });
    return () => {
      alive = false;
    };
  }, [revision]);
  const done = () => {
    setEditing(null);
    setSelected(null);
    setRevision(v => v + 1);
  };
  async function reload(item) {
    try {
      const fresh = await request('/wishlist/' + item.id);
      setEditing(fresh);
      setReloadError(null);
    } catch (e) {
      setReloadError(e);
    }
  }
  return <><Heading title={tr("Wishlist")} description={tr("Keep future pieces in view, then turn a plan into a preorder.")} action={<Button primary onClick={() => setEditing({})}>{tr("Add wishlist item")}</Button>} />
 <div className="toolbar wrap"><input aria-label={tr("Search wishlist")} placeholder={tr("Search name or brand…")} value={q} onChange={e => {
        setQ(e.target.value);
        pages.reset();
      }} /><select aria-label={tr("Filter priority")} value={priority} onChange={e => {
        setPriority(e.target.value);
        pages.reset();
      }}><option value="">{tr("All priorities")}</option>{['HIGH', 'MEDIUM', 'LOW'].map(p => <option key={p}>{p}</option>)}</select><label className="check"><input type="checkbox" checked={archived} onChange={e => {
          setArchived(e.target.checked);
          pages.reset();
        }} />{tr("Archived")}</label></div>
 <ErrorBox error={error} retry={() => setRevision(v => v + 1)} />{loading ? <Loading /> : data && <section className="panel"><Table items={data.items} emptyTitle={tr("Your wishlist is empty")} columns={[{
        label: tr("Item"),
        render: r => <><strong>{r.name}</strong><small>{r.brand || 'No brand'} · {r.convertedPreorderId ? tr("Converted") : tr("Planned")}</small></>
      }, {
        label: tr("Priority"),
        render: r => r.priority
      }, {
        label: tr("Expected price"),
        money: true,
        render: r => r.expectedPrice == null ? 'Not set' : amount(r.expectedPrice, r.currency)
      }, {
        label: tr("Expected release"),
        render: r => r.expectedReleaseOn ? dateLabel(r.expectedReleaseOn) : 'Not set'
      }, {
        label: tr("Actions"),
        render: r => <div className="row-actions"><Button onClick={() => setSelected(r)}>{tr("Details")}</Button>{!r.convertedPreorderId && <Button onClick={() => setEditing(r)}>{tr("Edit")}</Button>}{r.convertedPreorderId ? <Button onClick={() => go('preorders/' + r.convertedPreorderId)}>{tr("Open preorder")}</Button> : !r.archivedAt && <Button onClick={() => setConverting(r)}>{tr("Convert to preorder")}</Button>}</div>
      }]} /><Pager page={data.page} {...pages.props} /></section>}
 {editing && <Modal title={editing.id ? tr("Edit wishlist item") : tr("Add wishlist item")} onClose={() => setEditing(null)}><ErrorBox error={sellerError} /><ErrorBox error={reloadError} />{editing.id && <Button onClick={() => reload(editing)}>{tr("Reload latest values")}</Button>}<ActionForm key={editing.id + '-' + editing.version} path={'/wishlist' + (editing.id ? '/' + editing.id : '')} method={editing.id ? 'PATCH' : 'POST'} build={b => ({
        ...(editing.id ? {
          version: editing.version
        } : {}),
        name: b.name,
        brand: b.brand || null,
        currency: b.currency,
        expectedPrice: b.expectedPrice ? moneyInput(b.expectedPrice) : null,
        expectedReleaseOn: b.expectedReleaseOn || null,
        sellerId: b.sellerId || null,
        priority: b.priority,
        notes: b.notes || null
      })} onDone={done}>
 <Field label={tr("Name")} name="name" required maxLength={200} defaultValue={editing.name || ''} /><Field label={tr("Brand")} name="brand" maxLength={200} defaultValue={editing.brand || ''} /><div className="form-grid"><Field label={tr("Currency")} name="currency" options={currencies.map(c => ({
            value: c,
            label: c
          }))} defaultValue={editing.currency || user.defaultCurrency} /><Field label={tr("Expected price")} name="expectedPrice" inputMode="decimal" defaultValue={editing.expectedPrice || ''} /><Field label={tr("Expected release")} name="expectedReleaseOn" type="date" defaultValue={editing.expectedReleaseOn || ''} /><Field label={tr("Priority")} name="priority" options={['LOW', 'MEDIUM', 'HIGH']} defaultValue={editing.priority || 'MEDIUM'} /></div><Field label={tr("Seller")} name="sellerId" defaultValue={editing.sellerId || ''} options={[{
          value: '',
          label: tr("Not selected")
        }, ...(editing.sellerId && !sellers?.items.some(s => s.id === editing.sellerId) ? [{
          value: editing.sellerId,
          label: tr("Current seller")
        }] : []), ...(sellers?.items || []).map(s => ({
          value: s.id,
          label: s.name
        }))]} /><Field label={tr("Notes")} name="notes" type="textarea" maxLength={4000} defaultValue={editing.notes || ''} /></ActionForm></Modal>}
 {selected && <Modal title={selected.name} onClose={() => setSelected(null)}><p>{selected.notes || 'No notes.'}</p>{selected.convertedPreorderId && <Button onClick={() => go('preorders/' + selected.convertedPreorderId)}>{tr("Open preorder")}</Button>}<ActionForm path={`/wishlist/${selected.id}/${selected.archivedAt ? 'restore' : 'archive'}`} build={() => ({
        version: selected.version
      })} label={selected.archivedAt ? tr("Restore item") : tr("Archive item")} onDone={done}><p className="hint">{tr("Archiving hides this item from the active wishlist. Its history and any linked preorder remain available.")}</p></ActionForm></Modal>}
 {converting && <NewOrder user={user} wishlist={converting} onClose={() => setConverting(null)} onDone={order => {
      setConverting(null);
      go('preorders/' + order.id);
    }} />}</>;
}

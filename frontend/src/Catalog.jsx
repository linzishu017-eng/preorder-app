import { tr } from "./i18n";
import SellerSummary from './SellerSummary';
import { request } from './api';
import { useState } from 'react';
import { useData, Heading, Button, Empty, ErrorBox, Loading, Field, ActionForm, Modal, Table, Pager, usePages, Plus } from './ui';
import Attachments, { ProductImage } from './Attachments';
export default function Catalog({
  kind
}) {
  const products = kind === 'products',
    title = products ? 'Products' : 'Sellers';
  const [rev, setRev] = useState(0),
    [q, setQ] = useState(''),
    [archived, setArchived] = useState(false),
    [modal, setModal] = useState(null),
    [selected, setSelected] = useState(null);
  const pages = usePages();
  const path = `/${kind}?archived=${archived}${q.length >= 2 ? '&q=' + encodeURIComponent(q) : ''}${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`;
  const {
    data,
    loading,
    error
  } = useData(path, rev);
  const done = () => {
    setModal(null);
    setRev(v => v + 1);
  };
  const fields = products ? ['name', 'brand', 'category', 'variant', 'sku', 'description', 'notes'] : ['name', 'platform', 'contact', 'website', 'notes'];
  return <><Heading title={tr(title)} description={products ? tr("The pieces that make your collection.") : tr("Keep your trusted stores in one place.")} action={<Button primary icon={Plus} onClick={() => setModal({})}>{products ? tr("Add product") : tr("Add seller")}</Button>} /><div className="toolbar"><input aria-label={tr("Search {p0}", {
        p0: tr(title)
      })} placeholder={tr("Search {p0}…", {
        p0: tr(title)
      })} value={q} onChange={e => {
        setQ(e.target.value);
        pages.reset();
      }} /><label className="check"><input type="checkbox" checked={archived} onChange={e => {
          setArchived(e.target.checked);
          pages.reset();
        }} />{tr("Archived")}</label></div><ErrorBox error={error} retry={() => setRev(v => v + 1)} />{loading ? <Loading /> : data && <section className="panel"><Table items={data.items} emptyTitle={tr("No {p0} yet", {
        p0: tr(title)
      })} columns={[{
        label: products ? 'Product' : 'Seller',
        render: r => <div className="name-cell">{products && <ProductImage id={r.imageAttachmentId} />}<div><strong>{r.name}</strong><small>{products ? r.variant : r.platform}</small></div></div>
      }, {
        label: products ? 'Brand' : 'Contact',
        render: r => products ? r.brand || '—' : r.contact || '—'
      }, {
        label: products ? 'Category' : 'Website',
        render: r => products ? r.category || '—' : r.website ? <a href={r.website} target="_blank" rel="noreferrer">{tr("Visit website")}</a> : '—'
      }, {
        label: tr("Actions"),
        render: r => <div className="row-actions"><Button onClick={() => setModal(r)}>{tr("Edit")}</Button><Button onClick={() => setSelected(r)}>{tr("Details")}</Button></div>
      }]} /><Pager page={data.page} {...pages.props} /></section>}{modal && <Modal title={tr((modal.id ? 'Edit' : 'Add') + (products ? ' product' : ' seller'))} onClose={() => setModal(null)}><ActionForm path={`/${kind}${modal.id ? '/' + modal.id : ''}`} method={modal.id ? 'PATCH' : 'POST'} build={b => ({
        ...Object.fromEntries(fields.map(k => [k, b[k] || null])),
        ...(modal.id ? {
          version: modal.version
        } : {})
      })} onDone={done}>{fields.map(f => <Field key={f} name={f} label={f === 'sku' ? tr("SKU") : tr(f[0].toUpperCase() + f.slice(1))} type={['description', 'notes'].includes(f) ? 'textarea' : f === 'website' ? 'url' : 'text'} defaultValue={modal[f] || ''} required={f === 'name'} maxLength={['description', 'notes'].includes(f) ? 4000 : f === 'website' ? 2048 : 200} />)}</ActionForm></Modal>}{selected && <Modal title={selected.name} onClose={() => {
      setSelected(null);
      setRev(v => v + 1);
    }}>{fields.filter(f => selected[f]).map(f => <p key={f}><strong>{tr(f[0].toUpperCase() + f.slice(1))}: </strong>{selected[f]}</p>)}{!products && <SellerSummary key={selected.id} id={selected.id} />}{products && <Attachments parentType="PRODUCT" parentId={selected.id} onChange={async () => {
        setRev(v => v + 1);
        try {
          setSelected(await request('/products/' + selected.id));
        } catch {
          setSelected(null);
        }
      }} />}<ActionForm path={`/${kind}/${selected.id}/${selected.archivedAt ? 'restore' : 'archive'}`} build={() => ({
        version: selected.version
      })} label={selected.archivedAt ? tr("Restore record") : tr("Archive record")} onDone={() => {
        setSelected(null);
        setRev(v => v + 1);
      }}><p className="hint">{tr("Archiving hides this record from new orders. Existing history stays intact.")}</p></ActionForm></Modal>}</>;
}

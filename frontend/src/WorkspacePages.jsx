import {BackupPanel} from './Help';
import LanguagePicker from './LanguagePicker';
import { tr } from "./i18n";
import AccountDeletion from './AccountDeletion';
import CorrectionDialog from './Corrections';
import { useState, useEffect } from 'react';
import { Search, Check, Plus } from 'lucide-react';
import { dateLabel, useData, Heading, Button, ErrorBox, Loading, Field, ActionForm, Modal, Table, Pager, usePages, Badge, amount, human, dateNow, moneyInput, currencies } from './ui';
import { allPages, request, updateUser, forgetSession, mutate } from './api';
import Attachments, {ProductImage} from './Attachments';
export function Payments({
  go
}) {
  const [rev, setRev] = useState(0),
    [proof, setProof] = useState(null),
    [voided, setVoided] = useState(false);
  const pages = usePages();
  const {
    data,
    error,
    loading
  } = useData(`/payments?includeVoided=${voided}${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`, rev);
  return <><Heading title={tr("Payments")} description={tr("A clear record of money paid and refunded.")} /><div className="toolbar"><label className="check"><input type="checkbox" checked={voided} onChange={e => {
          setVoided(e.target.checked);
          pages.reset();
        }} />{tr("Include voided records")}</label></div><ErrorBox error={error} retry={() => setRev(rev + 1)} />{loading ? <Loading /> : data && <section className="panel"><Table items={data.items} columns={[{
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
        render: p => amount(p.amount, p.currency)
      }, {
        label: tr("Reference"),
        render: p => p.reference || '—'
      }, {
        label: tr("Actions"),
        render: p => <div className="row-actions"><Button onClick={() => go('preorders/' + p.preorderId)}>{tr("Order")}</Button><Button onClick={() => setProof(p)}>{tr("Proof")}</Button></div>
      }]} /><Pager page={data.page} {...pages.props} /></section>}{proof && <Modal title={tr("Payment proof")} onClose={() => setProof(null)}><Attachments parentType="PAYMENT" parentId={proof.id} /></Modal>}</>;
}
export function Inventory({
  user,
  go
}) {
  const [status, setStatus] = useState('IN_STOCK'),
    [q, setQ] = useState(''),
    [rev, setRev] = useState(0),
    [edit, setEdit] = useState(null);
  const pages = usePages();
  const {
    data,
    loading,
    error
  } = useData(`/inventory?ownershipStatus=${status}${q.length >= 2 ? '&q=' + encodeURIComponent(q) : ''}${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`, rev);
  return <><Heading title={tr("Inventory")} description={tr("Every piece, from incoming to in your hands.")} /><div className="toolbar"><input aria-label={tr("Search inventory")} placeholder={tr("Search your inventory…")} value={q} onChange={e => {
        setQ(e.target.value);
        pages.reset();
      }} /><select aria-label={tr("Ownership status")} value={status} onChange={e => {
        setStatus(e.target.value);
        pages.reset();
      }}>{['IN_STOCK', 'INCOMING', 'SOLD', 'TRANSFERRED', 'CANCELLED'].map(s => <option key={s} value={s}>{human(s)}</option>)}</select></div><ErrorBox error={error} retry={() => setRev(rev + 1)} />{loading ? <Loading /> : data && <section className="panel"><Table items={data.items} columns={[{
        label: tr("Item"),
        render: u => <><ProductImage id={u.imageAttachmentId} name={u.productName}/><strong>{u.productName}</strong><small>{u.variant || 'Unit ' + u.unitNumber}</small></>
      }, {
        label: tr("Status"),
        render: u => <Badge value={u.ownershipStatus} />
      }, {
        label: tr("Acquisition cost"),
        money: true,
        render: u => amount(u.acquisitionCost, u.currency)
      }, {
        label: tr("Received"),
        render: u => dateLabel(u.receivedOn)
      }, {
        label: tr("Actions"),
        render: u => <div className="row-actions"><Button onClick={() => go('preorders/' + u.preorderId)}>{tr("Order")}</Button><Button onClick={() => setEdit({
            unit: u,
            transfer: false
          })}>{tr("Edit")}</Button>{u.ownershipStatus === 'IN_STOCK' && <Button onClick={() => setEdit({
            unit: u,
            transfer: true
          })}>{tr("Transfer")}</Button>}</div>
      }]} /><Pager page={data.page} {...pages.props} /></section>}{edit && <Modal title={edit.transfer ? tr("Transfer item") : tr("Edit item")} onClose={() => setEdit(null)}><ActionForm path={`/inventory/${edit.unit.id}${edit.transfer ? '/transfer' : ''}`} method={edit.transfer ? 'POST' : 'PATCH'} build={b => edit.transfer ? {
        version: edit.unit.version,
        transferredOn: b.transferredOn,
        reason: b.reason
      } : {
        version: edit.unit.version,
        ...(b.condition ? {
          condition: b.condition
        } : {}),
        notes: b.notes || null
      }} onDone={() => {
        setEdit(null);
        setRev(rev + 1);
      }}>{edit.transfer ? <><p>{tr("This removes the item from your held stock without recording a sale.")}</p><Field label={tr("Transfer date")} name="transferredOn" type="date" required defaultValue={dateNow(user.timeZone)} /><Field label={tr("Reason")} name="reason" required maxLength={500} /></> : <><Field label={tr("Condition")} name="condition" defaultValue={edit.unit.condition || ''} options={[{
            value: '',
            label: tr("Not set")
          }, ...['NEW', 'OPENED', 'DAMAGED', 'USED', 'OTHER']]} /><Field label={tr("Notes")} name="notes" type="textarea" defaultValue={edit.unit.notes || ''} /></>}</ActionForm></Modal>}</>;
}
export function Sales({
  user,
  go
}) {
  const [correction, setCorrection] = useState(null);
  const [rev, setRev] = useState(0),
    [modal, setModal] = useState(null),
    [units, setUnits] = useState(null),
    [selected, setSelected] = useState([]),
    [setupError, setSetupError] = useState(null);
  const pages = usePages();
  const {
    data,
    error,
    loading
  } = useData(`/sales?includeVoided=true${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`, rev);
  const create = async () => {
    setModal({
      new: true
    });
    setSelected([]);
    setUnits(null);
    setSetupError(null);
    try {
      setUnits(await allPages('/inventory?ownershipStatus=IN_STOCK'));
    } catch (e) {
      setSetupError(e);
    }
  };
  return <><Heading title={tr("Sales")} description={tr("Resale history, costs and realized profit.")} action={<Button primary icon={Plus} onClick={create}>{tr("Record sale")}</Button>} /><ErrorBox error={error} retry={() => setRev(rev + 1)} />{loading ? <Loading /> : data && <section className="panel"><Table items={data.items} columns={[{
        label: tr("Date"),
        render: s => dateLabel(s.saleDate)
      }, {
        label: tr("Platform"),
        render: s => s.platform || '—'
      }, {
        label: tr("Items"),
        render: s => <><strong>{s.units.map(u => u.productName).join(', ')}</strong><small>{tr("Items: {p0}", {p0: s.units.length})}</small><button className="text-button" onClick={() => go('sales/' + s.id)}>{tr("View details")}</button></>
      }, {
        label: tr("Sale price"),
        money: true,
        render: s => amount(s.salePrice, s.currency)
      }, {
        label: tr("Profit"),
        money: true,
        render: s => amount(s.profit, s.currency)
      }, {
        label: tr("Status"),
        render: s => s.voidedAt ? 'Voided' : <div className="row-actions"><Button onClick={() => setCorrection(s)}>{tr("Correct sale")}</Button><Button onClick={() => setModal(s)}>{tr("Void sale")}</Button></div>
      }]} /><Pager page={data.page} {...pages.props} /></section>}{correction && <CorrectionDialog kind="sale" sale={correction} user={user} onClose={() => setCorrection(null)} onDone={() => {
      setCorrection(null);
      setRev(v => v + 1);
    }} />}{modal && <Modal title={modal.new ? tr("Record sale") : tr("Void sale")} onClose={() => setModal(null)}><ErrorBox error={setupError} />{modal.new && !units && !setupError ? <Loading /> : <ActionForm path={modal.new ? '/sales' : `/sales/${modal.id}/void`} label={modal.new ? tr("Record sale") : tr("Void sale")} build={b => {
        if (!modal.new) return {
          version: modal.version,
          reason: b.reason
        };
        if (!selected.length) throw new Error('Select at least one item.');
        return {
          unitIds: selected,
          saleDate: b.saleDate,
          salePrice: moneyInput(b.salePrice),
          sellingFee: moneyInput(b.sellingFee || '0'),
          shippingFee: moneyInput(b.shippingFee || '0'),
          otherCost: moneyInput(b.otherCost || '0'),
          platform: b.platform || null,
          buyer: b.buyer || null
        };
      }} onDone={() => {
        setModal(null);
        setRev(rev + 1);
      }}>{modal.new ? <><p className="hint">{tr("Select available items in the same currency.")}</p><div className="unit-picker">{units?.map(u => <label className="check unit-check" key={u.id}><input type="checkbox" checked={selected.includes(u.id)} onChange={e => setSelected(v => e.target.checked ? [...v, u.id] : v.filter(id => id !== u.id))} />{u.productName}{" " + tr("· Unit") + " "}{u.unitNumber} · {u.currency}</label>)}{units?.length === 0 && <p>{tr("No items in stock. Receive an order first.")}</p>}</div><div className="form-grid"><Field label={tr("Sale date")} name="saleDate" type="date" required defaultValue={dateNow(user.timeZone)} /><Field label={tr("Sale price")} name="salePrice" required inputMode="decimal" /><Field label={tr("Selling fee")} name="sellingFee" defaultValue="0.00" inputMode="decimal" /><Field label={tr("Shipping fee")} name="shippingFee" defaultValue="0.00" inputMode="decimal" /><Field label={tr("Other cost")} name="otherCost" defaultValue="0.00" inputMode="decimal" /><Field label={tr("Platform")} name="platform" /><Field label={tr("Buyer")} name="buyer" /></div></> : <><p>{tr("This preserves the sale history and restores the items to stock.")}</p><Field name="reason" label={tr("Reason")} required maxLength={500} /></>}</ActionForm>}</Modal>}</>;
}
export function Notifications({
  go
}) {
  const [rev, setRev] = useState(0),
    [unread, setUnread] = useState(false),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(null);
  const pages = usePages(),
    state = useData(`/notifications?unreadOnly=${unread}${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`, rev);
  return <><Heading title={tr("Notifications")} description={tr("A little nudge for what is coming next.")} action={<Button onClick={() => setRev(rev + 1)}>{tr("Refresh reminders")}</Button>} /><label className="check toolbar"><input type="checkbox" checked={unread} onChange={e => {
        setUnread(e.target.checked);
        pages.reset();
      }} />{tr("Unread only")}</label><ErrorBox error={error || state.error} />{state.loading ? <Loading /> : state.data && <section className="panel"><Table items={state.data.items} emptyTitle={tr("You're all caught up")} columns={[{
        label: tr("Reminder"),
        render: n => <><strong>{tr(n.message)}</strong><small>{n.resolvedAt ? tr("Resolved") : n.readAt ? tr("Read") : tr("Unread")}</small></>
      }, {
        label: tr("Date"),
        render: n => dateLabel(n.scheduledFor)
      }, {
        label: tr("Actions"),
        render: n => <div className="row-actions">{n.preorderId && <Button onClick={() => go('preorders/' + n.preorderId)}>{tr("Open order")}</Button>}{!n.readAt && <Button icon={Check} disabled={busy === n.id} onClick={async () => {
            setBusy(n.id);
            try {
              await mutate(`/notifications/${n.id}/read`, undefined);
              setRev(v => v + 1);
            } catch (e) {
              setError(e);
            } finally {
              setBusy(null);
            }
          }}>{tr("Mark read")}</Button>}</div>
      }]} /><Pager page={state.data.page} {...pages.props} /></section>}</>;
}
export function Settings({
  user
}) {
  const [rev, setRev] = useState(0),
    [message, setMessage] = useState('');
  const prefs = useData('/me/preferences', rev),
    profile = useData('/me', rev);
  return <><Heading title={tr("Settings")} description={tr("Make this workspace your own.")} />{message && <div className="notice" role="status">{tr(message)}</div>}<div className="settings-grid"><section className="panel padded"><h2>{tr('Language')}</h2><p>{tr('Choose your interface language. Saved on this browser.')}</p><LanguagePicker/></section><section className="panel padded"><h2>{tr("Profile")}</h2>{profile.loading ? <Loading /> : profile.error ? <ErrorBox error={profile.error} /> : <ActionForm key={profile.data.version} path="/me" method="PATCH" build={b => ({
          ...b,
          version: profile.data.version
        })} onDone={u => {
          updateUser(u);
          setRev(v => v + 1);
          setMessage('Profile saved. Existing order currencies remain unchanged.');
        }}><Field label={tr("Display name")} name="displayName" defaultValue={profile.data.displayName} required maxLength={100} /><Field label={tr("Default currency")} name="defaultCurrency" defaultValue={profile.data.defaultCurrency} options={currencies.map(c => ({
            value: c,
            label: c
          }))} /><Field label={tr("Time zone")} name="timeZone" defaultValue={profile.data.timeZone} required /><Field label={tr("Date format")} name="dateFormat" defaultValue={profile.data.dateFormat} options={['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'].map(x => ({
            value: x,
            label: x
          }))} /></ActionForm>}</section><section className="panel padded"><h2>{tr("Reminders")}</h2>{prefs.loading ? <Loading /> : prefs.error ? <ErrorBox error={prefs.error} /> : <ActionForm key={prefs.data.version} path="/me/preferences" method="PATCH" build={b => ({
          version: prefs.data.version,
          inAppReminders: b.inAppReminders === 'on',
          dueSoonDays: Number(b.dueSoonDays)
        })} onDone={() => {
          setRev(rev + 1);
          setMessage('Reminder preferences saved.');
        }}><label className="check"><input name="inAppReminders" type="checkbox" defaultChecked={prefs.data.inAppReminders} />{tr("Enable in-app reminders")}</label><Field label={tr("Days before a due date")} name="dueSoonDays" type="number" min="0" max="30" required defaultValue={prefs.data.dueSoonDays} /><p className="hint">{tr("Reminders update when you open Notifications. Email and push notifications are not enabled.")}</p></ActionForm>}</section><section className="panel padded"><h2>{tr("Change password")}</h2><ActionForm build={b => b} onSubmit={b => request('/me/password', {
          method: 'POST',
          body: b
        })} onDone={() => forgetSession()} label={tr("Change password")}><Field label={tr("Current password")} name="currentPassword" type="password" required autoComplete="current-password" /><Field label={tr("New password")} name="newPassword" type="password" required minLength={12} maxLength={72} autoComplete="new-password" /><p className="hint">{tr("Changing your password signs out all sessions, including this one.")}</p></ActionForm></section><BackupPanel/><AccountDeletion user={user} /></div></>;
}
export function GlobalSearch({
  query,
  go
}) {
  const [q, setQ] = useState(query || ''),
    [term, setTerm] = useState(query || ''),
    [rev, setRev] = useState(0);
  return <><Heading title={tr("Search")} description={tr("Find something in your collection.")} /><form className="toolbar" onSubmit={e => {
      e.preventDefault();
      setTerm(q.trim());
      setRev(rev + 1);
    }}><input aria-label={tr("Search everything")} placeholder={tr("Products, brands, sellers or tracking numbers…")} value={q} onChange={e => setQ(e.target.value)} minLength={2} maxLength={100} required /><Button primary icon={Search}>{tr("Search")}</Button></form>{term.length >= 2 && <SearchResults key={term + rev} term={term} go={go} />}</>;
}
function SearchResults({
  term,
  go
}) {
  const pages = usePages();
  const {
    data,
    error,
    loading
  } = useData('/search?q=' + encodeURIComponent(term) + (pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''));
  return loading ? <Loading /> : error ? <ErrorBox error={error} /> : <section className="panel"><Table items={data.items} columns={[{
      label: tr("Result"),
      render: r => <><strong>{r.title}</strong><small>{r.subtitle}</small></>
    }, {
      label: tr("Type"),
      render: r => human(r.entityType)
    }]} onRow={r => go({
      PREORDER: 'preorders',
      PRODUCT: 'products',
      SELLER: 'sellers',
      INVENTORY: 'inventory',
      SALE: 'sales'
    }[r.entityType] + '/' + r.id)} /><Pager page={data.page} {...pages.props} /></section>;
}

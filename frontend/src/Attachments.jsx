import { tr } from "./i18n";
import { useState, useRef, useEffect } from 'react';
import { Upload, Download, Trash2, Image } from 'lucide-react';
import { useData, ErrorBox, Button, Loading, ActionForm, Modal, Pager, usePages } from './ui';
import { request, attachmentBlob } from './api';
export function ProductImage({id,name=''}) {
 const [url,setUrl]=useState(null),[error,setError]=useState(false),[open,setOpen]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{let alive=true,object;setUrl(null);setError(false);setOpen(false);if(id)attachmentBlob(id).then(blob=>{object=URL.createObjectURL(blob);if(alive)setUrl(object);else URL.revokeObjectURL(object);}).catch(()=>{if(alive)setError(true);});return()=>{alive=false;if(object)URL.revokeObjectURL(object);};},[id,revision]);
 return <>{url?<button className="image-button" type="button" aria-label={tr('View image')} onClick={()=>setOpen(true)}><img className="product-image" src={url} alt={name||tr('Product')} loading="lazy"/></button>:<span className="product-image placeholder" role="img" aria-label={tr(error?'Image unavailable':'No image')}><Image size={20}/></span>}{error&&<button className="text-button" onClick={()=>setRevision(v=>v+1)}>{tr('Retry image')}</button>}{open&&url&&<Modal title={name||tr('Product image')} onClose={()=>setOpen(false)}><img className="image-preview" src={url} alt={name||tr('Product')}/></Modal>}</>;
}
export default function Attachments({
  parentType,
  parentId,
  onChange
}) {
  const [revision, setRev] = useState(0),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false),
    [remove, setRemove] = useState(null);
  const pages = usePages();
  const pending = useRef(null),
    input = useRef();
  const {
    data,
    loading,
    error: loadError
  } = useData(`/attachments?parentType=${parentType}&parentId=${parentId}${pages.cursor ? '&cursor=' + encodeURIComponent(pages.cursor) : ''}`, revision);
  async function upload(file) {
    if (!file || busy) return;
    const cap = (parentType === 'PRODUCT' ? 5 : 10) * 1024 * 1024;
    if (file.size > cap) {
      setError(new Error(`File must be at most ${cap / 1024 / 1024} MiB.`));
      return;
    }
    setBusy(true);
    setError(null);
    pending.current ??= {
      file,
      key: crypto.randomUUID()
    };
    const form = new FormData();
    form.set('parentType', parentType);
    form.set('parentId', parentId);
    form.set('file', pending.current.file);
    try {
      await request('/attachments', {
        method: 'POST',
        body: form,
        key: pending.current.key
      });
      pending.current = null;
      input.current.value = '';
      setRev(v => v + 1);
      onChange?.();
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.code !== 'OPERATION_IN_PROGRESS') pending.current = null;
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return <section className="attachment-section"><div className="panel-heading"><h3>{parentType === 'PRODUCT' ? tr("Product images") : tr("Payment proof")}</h3><Button icon={Upload} disabled={busy || !!pending.current} onClick={() => input.current.click()}>{tr("Upload")}</Button></div><p className="hint">{parentType === 'PRODUCT' ? tr("JPEG or PNG, up to 5 MiB. New uploads become the primary image.") : tr("JPEG, PNG or static PDF, up to 10 MiB. Files are private.")}</p><input ref={input} type="file" hidden accept={parentType === 'PRODUCT' ? 'image/jpeg,image/png' : 'image/jpeg,image/png,application/pdf'} onChange={e => upload(e.target.files[0])} /><ErrorBox error={error || loadError} />{pending.current && !busy && <Button onClick={() => upload(pending.current.file)}>{tr("Retry upload")}</Button>}{loading ? <Loading /> : !data?.items.length ? <p className="hint">{tr("No attachments yet.")}</p> : data.items.map(a => <div className="attachment-row" key={a.id}><span className="grow">{a.filename}<small>{Math.ceil(a.sizeBytes / 1024)}{" " + tr("KB")}</small></span><Button icon={Download} onClick={async () => {
        try {
          const blob = await attachmentBlob(a.id),
            url = URL.createObjectURL(blob),
            link = document.createElement('a');
          link.href = url;
          link.download = a.filename;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
          setError(e);
        }
      }}>{tr("Download")}</Button><button className="icon-button" aria-label={tr("Delete {p0}", {
        p0: a.filename
      })} onClick={() => setRemove(a)}><Trash2 size={16} /></button></div>)}{data && <Pager page={data.page} {...pages.props} />} {remove && <Modal title={tr("Delete attachment")} onClose={() => setRemove(null)}><p>{tr("This removes access to") + " "}{remove.filename}.</p><ActionForm path={`/attachments/${remove.id}`} method="DELETE" build={() => undefined} label={tr("Delete attachment")} onDone={() => {
        setRemove(null);
        setRev(v => v + 1);
        onChange?.();
      }} /></Modal>}</section>;
}

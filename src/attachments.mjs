import Busboy from 'busboy';
import sharp from 'sharp';
import { PDFDocument,PDFDict,PDFArray,PDFName } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { mkdir,writeFile,readFile,unlink,readdir,stat } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { fail,invalid,notFound } from './errors.mjs';
import { uuid,validate } from './validation.mjs';
import { owned,insert,audit } from './db.mjs';
import { digest,idempotent,mac,equal } from './idempotency.mjs';
import { timestamp } from './money.mjs';
import { page } from './insights.mjs';

export function privateStorage(directory) {
  const root=resolve(directory),path=key=>{if(!/^[0-9a-f-]{36}$/.test(key))throw new Error('Invalid internal storage key.');return join(root,key);};
  return {
    async put(bytes){await mkdir(root,{recursive:true});const key=randomUUID();await writeFile(path(key),bytes,{flag:'wx',mode:0o600});return key;},
    get:key=>readFile(path(key)),
    async list(){await mkdir(root,{recursive:true});const entries=await readdir(root,{withFileTypes:true}),result=[];for(const e of entries)if(e.isFile()&&/^[0-9a-f-]{36}$/.test(e.name)){try{result.push({key:e.name,modifiedAt:(await stat(path(e.name))).mtimeMs});}catch(error){if(error.code!=='ENOENT')throw error;}}return result;},
    async remove(key){try{await unlink(path(key));}catch(e){if(e.code!=='ENOENT')throw e;}},
  };
}
export async function cleanupPrivateStorage(db,storage,now=Date.now()) {
  // Only old files are candidates, so in-flight uploads cannot be swept before commit.
  // Authentication role lists IDs only; attachment reads still run with each owner's RLS.
  const files=(await storage.list()).filter(f=>f.modifiedAt<now-86400000);
  if(!files.length)return 0;
  // Pending accounts retain all files during their recovery window. The account
  // cleanup worker deletes their files using its durable queue after expiry.
  if(await db.auth(tx=>tx.one('SELECT id FROM users WHERE deletion_requested_at IS NOT NULL LIMIT 1')))return 0;
  const retained=new Set();
  for(const user of await db.auth(tx=>tx.rows('SELECT id FROM users'))) {
    const rows=await db.business(user.id,tx=>tx.rows('SELECT storage_key FROM attachments WHERE user_id=$1 AND deleted_at IS NULL',[user.id]));
    for(const r of rows)retained.add(r.storage_key);
  }
  let removed=0;for(const f of files)if(!retained.has(f.key)){await storage.remove(f.key);removed++;}return removed;
}
const output=r=>({id:r.id,parentType:r.product_id?'PRODUCT':'PAYMENT',parentId:r.product_id||r.payment_entry_id,filename:r.original_filename,mimeType:r.mime_type,sizeBytes:r.size_bytes,createdAt:timestamp(r.created_at)});
const parent=(tx,user,type,id)=>owned(tx,type==='PRODUCT'?'products':'payment_entries',id,user.id);
async function multipart(req) {
  if(!req.is('multipart/form-data'))fail(415,'UNSUPPORTED_MEDIA_TYPE','Use multipart/form-data.');
  return new Promise((resolveUpload,reject)=>{
    // Busboy emits partsLimit when the limit is reached, including the final valid part.
    let parser;try{parser=Busboy({headers:req.headers,limits:{fileSize:10*1024*1024+1,files:1,fields:2,parts:4,fieldSize:100}});}catch{reject(new Error('Invalid multipart boundary.'));return;}
    const fields={},chunks=[];let info,bad=false,oversized=false,size=0;
    parser.on('field',(name,value,meta)=>{if(!['parentType','parentId'].includes(name)||name in fields||meta.valueTruncated)bad=true;fields[name]=value;});
    parser.on('file',(name,stream,fileInfo)=>{if(name!=='file'||info)bad=true;info=fileInfo;stream.on('limit',()=>oversized=true);stream.on('data',chunk=>{size+=chunk.length;chunks.push(chunk);});stream.on('error',reject);});
    for(const event of ['filesLimit','fieldsLimit','partsLimit'])parser.on(event,()=>bad=true);
    parser.on('error',()=>reject(Object.assign(new Error('Malformed multipart upload.'),{uploadInvalid:true})));
    req.on('aborted',()=>reject(Object.assign(new Error('Upload aborted.'),{uploadInvalid:true})));
    parser.on('close',()=>{if(oversized)reject(Object.assign(new Error('File exceeds the upload limit.'),{uploadOversized:true}));else if(bad||!info||!size||!['PRODUCT','PAYMENT'].includes(fields.parentType)||!fields.parentId)reject(Object.assign(new Error('Upload requires one supported file and a valid parent.'),{uploadInvalid:true}));else resolveUpload({...fields,...info,bytes:Buffer.concat(chunks)});});
    req.pipe(parser);
  });
}
export async function sanitizeFile(file) {
  const cap=(file.parentType==='PRODUCT'?5:10)*1024*1024;
  if(file.bytes.length>cap)fail(413,'PAYLOAD_TOO_LARGE','File exceeds the upload limit.');
  if(!file.filename || file.filename.length>255 || /[\x00-\x1f\x7f]/.test(file.filename))invalid('Invalid filename.');
  let bytes;
  try {
    if(['image/jpeg','image/png'].includes(file.mimeType)){
      const decoder=sharp(file.bytes,{limitInputPixels:25000000,failOn:'warning'}),meta=await decoder.metadata();
      if(meta.format!==(file.mimeType==='image/png'?'png':'jpeg')||(meta.pages||1)!==1)throw new Error();
      bytes=await (file.mimeType==='image/png'?decoder.rotate().png():decoder.rotate().jpeg({quality:90})).toBuffer();
    } else if(file.mimeType==='application/pdf' && file.parentType==='PAYMENT') {
      if(!file.bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Error();
      const doc=await PDFDocument.load(file.bytes,{ignoreEncryption:false,throwOnInvalidObject:true});
      if(doc.getPageCount()<1||doc.getPageCount()>100)throw new Error();
      const forbidden=new Set(['JavaScript','JS','AA','A','OpenAction','Launch','RichMedia','EmbeddedFiles','EmbeddedFile','Filespec','AcroForm','XFA','GoToR','SubmitForm','ImportData','URI','Movie','Sound','Rendition']);
      const seen=new Set();
      const inspect=value=>{
        if(!value||seen.has(value))return;seen.add(value);
        if(value instanceof PDFName && forbidden.has(value.decodeText()))throw new Error();
        if(value instanceof PDFDict)for(const [key,v] of value.entries()){inspect(key);inspect(v);}
        else if(value instanceof PDFArray)for(const v of value.asArray())inspect(v);
        else if(value.dict)inspect(value.dict);
      };
      for(const [,obj] of doc.context.enumerateIndirectObjects())inspect(obj);
      bytes=Buffer.from(await doc.save());
    } else throw new Error();
  } catch {invalid('Use a valid JPEG, PNG, or static payment PDF without active content.');}
  if(!bytes.length||bytes.length>cap)fail(413,'PAYLOAD_TOO_LARGE','Processed file exceeds the upload limit.');
  return bytes;
}
export function registerAttachments({app,route,read,write,db,config}) {
  const requireStore=()=>{if(!config.storage||!config.apiOrigin)fail(503,'SERVICE_UNAVAILABLE','Private attachment storage is not configured.');};
  read('/attachments',async(tx,user,id,q)=>{const pid=uuid(q.parentId);await parent(tx,user,q.parentType,pid);return page(tx,user,q,'/attachments',config.secret,`SELECT *,''::text AS tie FROM attachments WHERE user_id=$1 AND ${q.parentType==='PRODUCT'?'product_id':'payment_entry_id'}=$2 AND deleted_at IS NULL`,[user.id,pid],output);});
  app.post('/api/attachments',route(async(req,res)=>{
    requireStore();if(Object.keys(req.query).length)invalid('Unknown query parameter.');
    if(!req.get('Idempotency-Key'))fail(400,'MISSING_IDEMPOTENCY_KEY','Idempotency-Key is required.');const key=uuid(req.get('Idempotency-Key'));
    let file;try{file=await multipart(req);}catch(e){if(e.uploadOversized)fail(413,'PAYLOAD_TOO_LARGE','File exceeds the upload limit.');if(e.uploadInvalid||/boundary/i.test(e.message))invalid('Malformed upload.');throw e;}
    file.parentId=uuid(file.parentId);
    await db.business(req.user.id,tx=>parent(tx,req.user,file.parentType,file.parentId));
    const bytes=await sanitizeFile(file),body={parentType:file.parentType,parentId:file.parentId,filename:file.filename,mimeType:file.mimeType,sha256:digest(file.bytes)};
    let stored,result;
    try {
      result=await db.business(req.user.id,async tx=>{
        await parent(tx,req.user,file.parentType,file.parentId);
        return idempotent(tx,{userId:req.user.id,key,method:'POST',path:'/api/attachments',body,status:201},async()=>{
          if(file.parentType==='PRODUCT')await owned(tx,'products',file.parentId,req.user.id,true);
          stored=await config.storage.put(bytes);
          const row=await insert(tx,'attachments',{user_id:req.user.id,storage_key:stored,original_filename:file.filename,mime_type:file.mimeType,size_bytes:bytes.length,product_id:file.parentType==='PRODUCT'?file.parentId:null,payment_entry_id:file.parentType==='PAYMENT'?file.parentId:null});
          if(file.parentType==='PRODUCT')await tx.query('UPDATE products SET image_attachment_id=$1,updated_at=now(),version=version+1 WHERE id=$2 AND user_id=$3',[row.id,file.parentId,req.user.id]);
          await audit(tx,req.user.id,'ATTACHMENT_UPLOADED');return validate('Attachment',output(row));
        });
      });
    } catch(e){
      // A dropped connection during COMMIT can have an ambiguous outcome. Remove only
      // after a fresh owner-scoped lookup confirms no committed metadata references it.
      if(stored)try {const row=await db.business(req.user.id,tx=>tx.one('SELECT id FROM attachments WHERE user_id=$1 AND storage_key=$2',[req.user.id,stored]));if(!row)await config.storage.remove(stored);}catch { /* The age-based sweep recovers leftovers. */ }
      throw e;
    }
    if(result.replayed)res.set('Idempotency-Replayed','true');res.status(result.status).json(result.body);
  }));
  read('/attachments/:id/access',async(tx,user,id)=>{
    requireStore();const row=await owned(tx,'attachments',id,user.id);if(row.deleted_at)notFound();
    const expires=Math.floor(Date.now()/1000)+60,signature=mac(config.secret,`attachment:${user.id}:${id}:${expires}`);
    return {url:`${config.apiOrigin}/api/attachments/${id}/content?expires=${expires}&signature=${signature}`,expiresAt:new Date(expires*1000).toISOString()};
  });
  app.get('/api/attachments/:id/content',route(async(req,res)=>{
    requireStore();const id=uuid(req.params.id),{expires,signature}=req.query;
    if(Object.keys(req.query).some(k=>!['expires','signature'].includes(k))||typeof expires!=='string'||!/^\d{10}$/.test(expires)||Number(expires)<=Date.now()/1000||Number(expires)>Date.now()/1000+61||!equal(signature,mac(config.secret,`attachment:${req.user.id}:${id}:${expires}`)))notFound();
    const row=await db.business(req.user.id,async tx=>{const r=await owned(tx,'attachments',id,req.user.id);if(r.deleted_at)notFound();return r;});
    let bytes;try{bytes=await config.storage.get(row.storage_key);}catch(e){if(e.code==='ENOENT')notFound();throw e;}
    res.set({'Content-Type':row.mime_type,'Content-Disposition':`attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(row.original_filename).replaceAll("'",'%27')}`,'Content-Security-Policy':"sandbox; default-src 'none'"}).send(bytes);
  }));
  write('delete','/attachments/:id',null,204,(tx,user,id)=>owned(tx,'attachments',id,user.id),async(tx,user,id)=>{
    const peek=await owned(tx,'attachments',id,user.id);
    if(peek.product_id)await owned(tx,'products',peek.product_id,user.id,true);
    const row=await owned(tx,'attachments',id,user.id,true);
    await tx.query('UPDATE products SET image_attachment_id=NULL,updated_at=now(),version=version+1 WHERE user_id=$1 AND image_attachment_id=$2',[user.id,id]);
    await tx.query('UPDATE attachments SET deleted_at=coalesce(deleted_at,now()) WHERE id=$1 AND user_id=$2',[id,user.id]);
    await audit(tx,user.id,'ATTACHMENT_DELETED');return null;
  },null,async(user,id)=>{
    const row=await db.business(user.id,tx=>owned(tx,'attachments',id,user.id));
    if(row.deleted_at && config.storage)await config.storage.remove(row.storage_key);
  });
}

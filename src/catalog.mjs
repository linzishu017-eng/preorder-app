import { insert, update, owned, audit } from './db.mjs';
import { version, fail } from './errors.mjs';
import { timestamp } from './money.mjs';
export const fields={products:['name','brand','category','variant','sku','description','notes'],sellers:['name','platform','contact','website','notes']};
export function catalogOutput(table,row) {
  return {id:row.id,createdAt:timestamp(row.created_at),updatedAt:timestamp(row.updated_at),version:row.version,
    ...Object.fromEntries(fields[table].map(k=>[k,row[k]])),archivedAt:timestamp(row.archived_at),...(table==='products'?{imageAttachmentId:row.image_attachment_id}:{})};
}
export async function createCatalog(tx,userId,table,body) {
  const row=await insert(tx,table,{user_id:userId,...body,updated_at:new Date()});
  await audit(tx,userId,table==='products'?'PRODUCT_CREATED':'SELLER_CREATED',null,{resourceId:row.id});
  return catalogOutput(table,row);
}
export async function editCatalog(tx,userId,table,id,body,action) {
  const current=await owned(tx,table,id,userId,true);version(current,body.version);
  let data;
  if(action) {
    if((action==='archive')===!!current.archived_at) fail(409,'INVALID_STATE',`The record is already ${action==='archive'?'archived':'active'}.`);
    data={archived_at:action==='archive'?new Date():null};
  } else data=Object.fromEntries(Object.entries(body).filter(([k])=>k!=='version'));
  const row=await update(tx,table,id,userId,data);
  await audit(tx,userId,`${table==='products'?'PRODUCT':'SELLER'}_${action?action.toUpperCase():'UPDATED'}`,null,{resourceId:id});
  return catalogOutput(table,row);
}

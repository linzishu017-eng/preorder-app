import {insert,update,owned,audit} from './db.mjs';
import {version,fail} from './errors.mjs';
import {minor,money,dateOnly,timestamp} from './money.mjs';
import {createOrder,preorderOwnership} from './orders.mjs';
const fields={name:'name',brand:'brand',currency:'currency',expectedReleaseOn:'expected_release_on',sellerId:'seller_id',priority:'priority',notes:'notes',expectedPrice:'expected_price_minor'};
export function wishlistOutput(r){return {id:r.id,version:r.version,createdAt:timestamp(r.created_at),updatedAt:timestamp(r.updated_at),name:r.name,brand:r.brand,currency:r.currency,expectedPrice:r.expected_price_minor==null?null:money(r.expected_price_minor),expectedReleaseOn:dateOnly(r.expected_release_on),sellerId:r.seller_id,priority:r.priority,notes:r.notes,archivedAt:timestamp(r.archived_at),convertedPreorderId:r.converted_preorder_id};}
async function values(tx,user,body){
 if(body.sellerId){const s=await owned(tx,'sellers',body.sellerId,user.id,true);if(s.archived_at)fail(409,'INVALID_STATE','Choose an active seller.');}
 return Object.fromEntries(Object.entries(fields).filter(([k])=>k in body).map(([k,col])=>[col,k==='expectedPrice'&&body[k]!=null?minor(body[k]):body[k]]));
}
export async function createWishlist(tx,user,id,body){const r=await insert(tx,'wishlist_items',{user_id:user.id,...await values(tx,user,body),updated_at:new Date()});await audit(tx,user.id,'WISHLIST_CREATED',null,{resourceId:r.id});return wishlistOutput(r);}
export async function editWishlist(tx,user,id,body,action){
 const r=await owned(tx,'wishlist_items',id,user.id,true);version(r,body.version);
 if(r.converted_preorder_id&&!action)fail(409,'INVALID_STATE','Converted wishlist items cannot be edited.');
 if(action&&(action==='archive')===!!r.archived_at)fail(409,'INVALID_STATE','The item is already in this archive state.');
 const data=action?{archived_at:action==='archive'?new Date():null}:await values(tx,user,body);
 const result=await update(tx,'wishlist_items',id,user.id,data);await audit(tx,user.id,'WISHLIST_'+(action?action.toUpperCase():'UPDATED'),null,{resourceId:id});return wishlistOutput(result);
}
export async function convertWishlist(tx,user,id,body){
 const r=await owned(tx,'wishlist_items',id,user.id,true);version(r,body.version);
 if(r.archived_at||r.converted_preorder_id)fail(409,'INVALID_STATE','Only active, unconverted wishlist items can become preorders.');
 await preorderOwnership(tx,user.id,body.preorder);
 const order=await createOrder(tx,user,body.preorder);
 await update(tx,'wishlist_items',id,user.id,{converted_preorder_id:order.id});
 await audit(tx,user.id,'WISHLIST_CONVERTED',order.id,{resourceId:id});return order;
}

import {batchOrders,previewImport,commitImport} from './workflow-tools.mjs';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { ApiError,fail,notFound } from './errors.mjs';
import { input,uuid,queryInput,validate } from './validation.mjs';
import { createAuth,createThrottle } from './auth.mjs';
import { idempotent } from './idempotency.mjs';
import { databaseError,owned } from './db.mjs';
import { catalogOutput,createCatalog,editCatalog } from './catalog.mjs';
import { orderOutput,preorderOwnership,createOrder,editOrder,paymentOutput,addPayment,changePayment } from './orders.mjs';
import { list } from './lists.mjs';
import { unitOwnership,shipmentOutput,inventoryOutput,saleOutput,createShipment,editShipment,receive,editInventory,createSale,changeSale } from './lifecycle.mjs';
import { lifecycleList } from './lifecycle-lists.mjs';
import { editProfile,preferences,editPreferences } from './accounts.mjs';
import { overview,search,activity,notifications,markRead } from './insights.mjs';
import { registerAttachments } from './attachments.mjs';
import { sellerSummary } from './seller-summary.mjs';
import {wishlistOutput,createWishlist,editWishlist,convertWishlist} from './wishlist.mjs';
import { reportKinds,report,exportCsv } from './reports.mjs';

export function createApp({db,config,onError=()=>{}}) {
  if(!config.secret || Buffer.byteLength(config.secret)<32) throw new Error('AUTH_SECRET must contain at least 32 bytes.');
  const app=express(),auth=createAuth(db,config),throttle=createThrottle();
  app.disable('x-powered-by');app.disable('etag');app.set('case sensitive routing',true);app.set('strict routing',true);
  const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
  app.use((req,res,next)=>{
    req.requestId=randomUUID();res.set({'X-Request-Id':req.requestId,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    const origin=req.get('Origin');
    if(origin && origin!==config.frontendOrigin) return next(new ApiError(403,'ORIGIN_REJECTED','Request origin is not allowed.'));
    if(origin) res.set({'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Vary':'Origin','Access-Control-Expose-Headers':'X-Request-Id, Idempotency-Replayed, Retry-After'});
    if(req.method==='OPTIONS') {res.set({'Access-Control-Allow-Methods':'GET, POST, PATCH, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, Idempotency-Key, X-CSRF-Token'});return res.status(204).end();}
    if(['POST','PATCH','DELETE'].includes(req.method) && (Number(req.get('Content-Length')||0)>0 || req.get('Transfer-Encoding')) && !req.is('application/json') && !(req.method==='POST' && req.path==='/api/attachments' && req.is('multipart/form-data'))) return next(new ApiError(415,'UNSUPPORTED_MEDIA_TYPE','Use application/json.'));
    next();
  });
  app.use(express.json({limit:'256kb',strict:true}));
  // Unknown query parameters are rejected even on single-resource and authentication endpoints.
  app.use((req,res,next)=>{
    if(req.path.startsWith('/api/auth/') && Object.keys(req.query).length) return next(new ApiError(422,'VALIDATION_FAILED','Unknown query parameter.'));
    if(['/api/auth/refresh','/api/auth/logout'].includes(req.path) && req.body && Object.keys(req.body).length) return next(new ApiError(422,'VALIDATION_FAILED','This endpoint does not accept body fields.'));
    if(req.path.startsWith('/api/auth/')) {try {throttle(`auth-ip:${req.ip}`,60,60);}catch(e){return next(e);}}
    next();
  });
  app.get('/api/health',route(async(req,res)=>{queryInput('/health',req.query);res.json({message:'API is available.'});}));
  auth.registerRoutes(app,route,throttle);
  // Keep authentication middleware separate from the two-argument route wrapper.
  app.use('/api',async(req,res,next)=>{
    try { req.user=await auth.authenticate(req);throttle(`user:${req.user.id}`,config.userRateLimit||120,60);next(); } catch(e) {next(e);}
  });
  const read=(path,fn)=>app.get(`/api${path}`,route(async(req,res)=>{
    if(req.params.id) req.params.id=uuid(req.params.id);
    const template=path.replace(':id','{id}'),q=queryInput(template,req.query);
    const body=await (db.read||db.business)(req.user.id,tx=>fn(tx,req.user,req.params.id,q,req));res.json(body);
  }));
  const write=(method,path,schema,status,ownership,fn,responseSchema,afterCommit)=>app[method](`/api${path}`,route(async(req,res)=>{
    if(req.params.id) req.params.id=uuid(req.params.id);
    if(Object.keys(req.query).length) fail(422,'VALIDATION_FAILED','Unknown query parameter.');
    if(schema && !req.is('application/json')) fail(415,'UNSUPPORTED_MEDIA_TYPE','Use application/json.');
    if(!schema && req.body && Object.keys(req.body).length) fail(422,'VALIDATION_FAILED','This endpoint does not accept body fields.');
    const body=schema?input(schema,req.body):{};
    if(!req.get('Idempotency-Key')) fail(400,'MISSING_IDEMPOTENCY_KEY','Idempotency-Key is required.');
    const key=uuid(req.get('Idempotency-Key'));
    const canonicalPath=`/api${path.replace(':id',req.params.id||'')}`;
    const result=await db.business(req.user.id,async tx=>{
      // Check ownership before replay, but state/version validation only after replay.
      await ownership(tx,req.user,req.params.id,body,key);
      return idempotent(tx,{userId:req.user.id,key,method:method.toUpperCase(),path:canonicalPath,body,status},async()=>{
        const output=await fn(tx,req.user,req.params.id,body);
        if(responseSchema) validate(responseSchema,output);
        return output;
      });
    });
    if(afterCommit)await afterCommit(req.user,req.params.id);
    if(result.replayed) res.set('Idempotency-Replayed','true');
    if(result.status===204)res.status(204).end();else res.status(result.status).json(result.body);
  }));
  read('/me',async(tx,user)=>({id:user.id,email:user.email,displayName:user.displayName,defaultCurrency:user.defaultCurrency,timeZone:user.timeZone,dateFormat:user.dateFormat,version:user.version}));
  write('patch','/me','ProfilePatch',200,async()=>{},editProfile,'User');
  read('/me/preferences',preferences);
  write('patch','/me/preferences','PreferencesPatch',200,async()=>{},editPreferences,'Preferences');
  read('/overview',overview);
  app.get('/api/local/backup-status',route(async(req,res)=>{queryInput('/local/backup-status',req.query);res.json(config.backupStatus?await config.backupStatus():{available:false,backups:[]});}));
  read('/sellers/:id/summary',sellerSummary);
  for(const kind of reportKinds)read(`/reports/${kind}`,async(tx,user,id,q)=>validate('Report',await report(tx,user,kind,q)));
  app.get('/api/exports/:entity',route(async(req,res)=>{
    const q=queryInput('/exports/{entity}',req.query);
    const csv=await (db.read||db.business)(req.user.id,tx=>exportCsv(tx,req.user,req.params.entity,q));
    res.set('Cache-Control','no-store').set('Content-Disposition',`attachment; filename="${req.params.entity}.csv"`).type('text/csv; charset=utf-8').send(csv);
  }));
  read('/search',(tx,user,id,q)=>search(tx,user,q,config.secret));
  read('/activity',(tx,user,id,q)=>activity(tx,user,q,config.secret));
  app.get('/api/notifications',route(async(req,res)=>{const q=queryInput('/notifications',req.query);res.json(await db.business(req.user.id,tx=>notifications(tx,req.user,q,config.secret)));}));
  write('post','/notifications/:id/read',null,200,(tx,user,id)=>owned(tx,'notifications',id,user.id),markRead,'Notification');
  for(const table of ['products','sellers']) {
    const name=table==='products'?'Product':'Seller',owner=(tx,user,id)=>owned(tx,table,id,user.id);
    read(`/${table}`,(tx,user,id,q)=>list(tx,user,table,q,`/${table}`,config.secret));
    read(`/${table}/:id`,async(tx,user,id)=>catalogOutput(table,await owned(tx,table,id,user.id)));
    write('post',`/${table}`,`${name}Input`,201,async()=>{},(tx,user,id,body)=>createCatalog(tx,user.id,table,body),name);
    write('patch',`/${table}/:id`,`${name}Patch`,200,owner,(tx,user,id,body)=>editCatalog(tx,user.id,table,id,body),name);
    for(const action of ['archive','restore']) write('post',`/${table}/:id/${action}`,'VersionInput',200,owner,(tx,user,id,body)=>editCatalog(tx,user.id,table,id,body,action),name);
  }
  const wishOwner=(tx,user,id)=>owned(tx,'wishlist_items',id,user.id);
  read('/wishlist',(tx,user,id,q)=>list(tx,user,'wishlist_items',q,'/wishlist',config.secret));
  read('/wishlist/:id',async(tx,user,id)=>wishlistOutput(await wishOwner(tx,user,id)));
  write('post','/wishlist','WishlistInput',201,async()=>{},createWishlist,'WishlistItem');
  write('patch','/wishlist/:id','WishlistPatch',200,wishOwner,editWishlist,'WishlistItem');
  for(const action of ['archive','restore'])write('post',`/wishlist/:id/${action}`,'VersionInput',200,wishOwner,(tx,user,id,body)=>editWishlist(tx,user,id,body,action),'WishlistItem');
  write('post','/wishlist/:id/convert','WishlistConversionInput',201,wishOwner,convertWishlist,'Preorder');
  const orderOwner=(tx,user,id)=>owned(tx,'preorders',id,user.id);
  read('/preorders',(tx,user,id,q)=>list(tx,user,'preorders',q,'/preorders',config.secret));
  write('post','/preorders/batch','BatchOrderInput',200,async(tx,user,id,body)=>{for(const o of body.orders)await owned(tx,'preorders',o.id,user.id);},(tx,user,id,body)=>batchOrders(tx,user,body));
  app.post('/api/imports/preview',route(async(req,res)=>{if(Object.keys(req.query).length)fail(422,'VALIDATION_FAILED','Unknown query parameter.');const body=input('ImportInput',req.body);res.json(await (db.read||db.business)(req.user.id,tx=>previewImport(tx,req.user,body,config.secret)));}));
  write('post','/imports/commit','ImportInput',200,async()=>{},(tx,user,id,body)=>commitImport(tx,user,body,config.secret));
  read('/preorders/:id',async(tx,user,id)=>orderOutput(tx,await owned(tx,'preorders',id,user.id),user));
  write('post','/preorders','PreorderInput',201,(tx,user,id,body)=>preorderOwnership(tx,user.id,body),(tx,user,id,body)=>createOrder(tx,user,body),'Preorder');
  write('patch','/preorders/:id','PreorderPatch',200,orderOwner,(tx,user,id,body)=>editOrder(tx,user,id,body),'Preorder');
  for(const [action,schema] of [['pricing-corrections','PricingInput'],['goods-status','GoodsInput'],['cancel','CancelInput'],['settlement','SettlementInput']])
    write('post',`/preorders/:id/${action}`,schema,200,orderOwner,(tx,user,id,body)=>editOrder(tx,user,id,body,action),'Preorder');
  for(const [path,schema,direction] of [['payments','PaymentInput','PAYMENT'],['refunds','RefundInput','REFUND']])
    write('post',`/preorders/:id/${path}`,schema,201,orderOwner,(tx,user,id,body)=>addPayment(tx,user,id,body,direction),'PaymentResult');
  read('/preorders/:id/payments',(tx,user,id,q)=>list(tx,user,'payment_entries',q,'/preorders/{id}/payments',config.secret,id));
  read('/payments',(tx,user,id,q)=>list(tx,user,'payment_entries',q,'/payments',config.secret));
  read('/payments/:id',async(tx,user,id)=>{const p=await owned(tx,'payment_entries',id,user.id);const o=await owned(tx,'preorders',p.preorder_id,user.id);return paymentOutput(p,o.currency);});
  for(const [path,action,schema,direction] of [['payments','void','PaymentVoidInput',null],['payments','corrections','PaymentCorrectionInput','PAYMENT'],['refunds','corrections','RefundCorrectionInput','REFUND']])
    write('post',`/${path}/:id/${action}`,schema,200,(tx,user,id)=>owned(tx,'payment_entries',id,user.id),(tx,user,id,body)=>changePayment(tx,user,id,body,action,direction),'PaymentResult');
  const unitsForOrder=async(tx,user,id,body)=>{await orderOwner(tx,user,id);await unitOwnership(tx,user,body.unitIds,id);};
  const shipmentOwner=(tx,user,id)=>owned(tx,'shipments',id,user.id);
  const inventoryOwner=(tx,user,id)=>owned(tx,'inventory_units',id,user.id);
  const saleOwner=(tx,user,id)=>owned(tx,'sales',id,user.id);
  read('/preorders/:id/shipments',(tx,user,id,q)=>lifecycleList(tx,user,'shipments',q,'/preorders/{id}/shipments',config.secret,id));
  write('post','/preorders/:id/shipments','ShipmentInput',201,unitsForOrder,createShipment,'Shipment');
  read('/shipments/:id',async(tx,user,id)=>shipmentOutput(tx,await shipmentOwner(tx,user,id),user));
  write('patch','/shipments/:id','ShipmentPatch',200,shipmentOwner,editShipment,'Shipment');
  write('delete','/shipments/:id','VersionInput',204,async(tx,user,id,body,key)=>{
    const row=await tx.one('SELECT id FROM shipments WHERE id=$1 AND user_id=$2',[id,user.id]);
    // A committed deletion response is an owner-scoped tombstone for retry authorization.
    if(!row && !await tx.one('SELECT id FROM idempotency_requests WHERE user_id=$1 AND operation=$2 AND key=$3 AND completed_at IS NOT NULL',[user.id,`DELETE /api/shipments/${id}`,key]))notFound();
  },(tx,user,id,body)=>editShipment(tx,user,id,body,true));
  write('post','/preorders/:id/receive','ReceiveInput',200,unitsForOrder,receive,'ReceiveResult');
  read('/inventory',(tx,user,id,q)=>lifecycleList(tx,user,'inventory',q,'/inventory',config.secret));
  read('/inventory/:id',async(tx,user,id)=>inventoryOutput(tx,await inventoryOwner(tx,user,id),user));
  write('patch','/inventory/:id','InventoryPatch',200,inventoryOwner,editInventory,'InventoryUnit');
  write('post','/inventory/:id/transfer','TransferInput',200,inventoryOwner,(tx,user,id,body)=>editInventory(tx,user,id,body,true),'InventoryUnit');
  read('/sales',(tx,user,id,q)=>lifecycleList(tx,user,'sales',q,'/sales',config.secret));
  read('/sales/:id',async(tx,user,id)=>saleOutput(tx,await saleOwner(tx,user,id),user));
  write('post','/sales','SaleInput',201,(tx,user,id,body)=>unitOwnership(tx,user,body.unitIds),(tx,user,id,body)=>createSale(tx,user,body),'Sale');
  write('post','/sales/:id/void','ReasonInput',200,saleOwner,(tx,user,id,body)=>changeSale(tx,user,id,body),'Sale');
  write('post','/sales/:id/corrections','SaleCorrectionInput',200,async(tx,user,id,body)=>{await saleOwner(tx,user,id);await unitOwnership(tx,user,body.replacement.unitIds);},(tx,user,id,body)=>changeSale(tx,user,id,body,true),'Sale');
  registerAttachments({app,route,read,write,db,config});
  app.use((req,res,next)=>{try {notFound();}catch(e){next(e);}});
  app.use((error,req,res,next)=>{
    if(res.headersSent) return next(error);
    let e=databaseError(error);
    if(e.type==='entity.parse.failed') e=new ApiError(400,'MALFORMED_REQUEST','Malformed JSON request.');
    if(e.type==='entity.too.large') e=new ApiError(413,'PAYLOAD_TOO_LARGE','Request body is too large.');
    if(!(e instanceof ApiError)) {onError(e);e=new ApiError(500,'INTERNAL_ERROR','An unexpected error occurred.');}
    if(e.retryAfter) res.set('Retry-After',String(e.retryAfter));
    res.status(e.status).json({error:{code:e.code,message:e.message,requestId:req.requestId,fields:e.fields}});
  });
  return app;
}


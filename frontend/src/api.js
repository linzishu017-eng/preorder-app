let session=null,refreshing=null,sessionGeneration=0;
const listeners=new Set();
const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('preorder-session'):null;
export function subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}
export function currentSession(){return session;}
function setSession(value,broadcast=true){if((session?.user.id||null)!==(value?.user.id||null))sessionGeneration++;session=value;for(const fn of listeners)fn(value);if(broadcast)channel?.postMessage({type:value?'session':'logout',value});}
channel?.addEventListener('message',e=>{if(e.data.type==='session'||e.data.type==='logout')setSession(e.data.value||null,false);});
export class ApiError extends Error {constructor(message,status=0,code='',fields=[]){super(message);Object.assign(this,{status,code,fields});}}
function sessionContext(){return {generation:sessionGeneration,owner:session?.user.id||null};}
function checkSession(context){if(context.generation!==sessionGeneration||context.owner!==(session?.user.id||null))throw new ApiError('Your session changed. Reopen the form and try again.',409,'SESSION_CHANGED');}
async function parse(response){if(response.status===204)return null;let data;try{data=await response.json();}catch{throw new ApiError('The server returned an unreadable response. Please try again.',response.status);}
 if(!response.ok)throw new ApiError(data.error?.message||'The request could not be completed.',response.status,data.error?.code,data.error?.fields||[]);return data;}
async function raw(path,{method='GET',body,key,headers={},signal}={}){
  try{return await fetch('/api'+path,{method,credentials:'include',signal,headers:{...(session?.accessToken?{Authorization:`Bearer ${session.accessToken}`} : {}),...(body!==undefined && !(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{}),...headers},body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)});}catch(e){if(e.name==='AbortError')throw e;throw new ApiError('Unable to reach the server. Check your connection and retry.');}
}
export async function restoreSession(){
 if(refreshing)return refreshing;
 const context=sessionContext();
 const run=async()=>{checkSession(context);const csrf=await parse(await raw('/auth/csrf'));checkSession(context);const result=await parse(await raw('/auth/refresh',{method:'POST',headers:{'X-CSRF-Token':csrf.csrfToken}}));checkSession(context);setSession(result);return result;};
 refreshing=(navigator.locks?navigator.locks.request('preorder-refresh',run):run()).catch(e=>{if(e.status===401&&context.generation===sessionGeneration)setSession(null);throw e;}).finally(()=>{refreshing=null;});return refreshing;
}
async function sessionResponse(path,options,context){checkSession(context);let response=await raw(path,options);checkSession(context);if(response.status===401&&!path.startsWith('/auth/')&&session){await restoreSession();checkSession(context);response=await raw(path,options);checkSession(context);}return response;}
export async function request(path,options={}){const context=sessionContext();const result=await parse(await sessionResponse(path,options,context));checkSession(context);return result;}
export async function csvDownload(path){const context=sessionContext();const response=await sessionResponse(path,{},context);if(!response.ok)await parse(response);if(!context.owner)throw new ApiError('Please sign in again.',401);if(!response.headers.get('content-type')?.includes('text/csv'))throw new ApiError('The server did not return a CSV file.');const blob=await response.blob();checkSession(context);return blob;}
export async function signIn(mode,body){const context=sessionContext();const result=await request('/auth/'+mode,{method:'POST',body});checkSession(context);setSession(result);return result;}
export async function signOut(){const context=sessionContext();const run=async()=>{checkSession(context);const csrf=await parse(await raw('/auth/csrf'));checkSession(context);await parse(await raw('/auth/logout',{method:'POST',headers:{'X-CSRF-Token':csrf.csrfToken}}));};try{await (navigator.locks?navigator.locks.request('preorder-refresh',run):run());}catch(e){if(e.status!==401)throw e;}checkSession(context);setSession(null);}
export function forgetSession(){setSession(null);}
export function updateUser(user){if(session&&session.user.id===user.id)setSession({...session,user});}
export async function attachmentBlob(id){const context=sessionContext();const link=await request(`/attachments/${id}/access`);checkSession(context);const url=new URL(link.url);if(!/^\/api\/attachments\/[0-9a-f-]+\/content$/.test(url.pathname))throw new ApiError('Invalid attachment URL.');const response=await sessionResponse(url.pathname.slice(4)+url.search,{},context);if(!response.ok)await parse(response);const blob=await response.blob();checkSession(context);return blob;}
export async function allPages(path){const context=sessionContext();let cursor,items=[];do{checkSession(context);const data=await request(path+(path.includes('?')?'&':'?')+'limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));checkSession(context);items.push(...data.items);cursor=data.page.nextCursor;}while(cursor);return items;}
// Persist only opaque request hashes and keys, never form contents or access tokens.
// sessionStorage survives a reload in this tab; successful intentional actions release their keys.
const pending=new Map(),pendingStorage='preorder-pending-v1';let pendingOwner=null;
function savePending(){
 try{sessionStorage.setItem(pendingStorage,JSON.stringify({owner:pendingOwner,entries:[...pending]}));}
 catch{throw new ApiError('Unable to save submission recovery information. Enable browser session storage before submitting.');}
}
subscribe(value=>{
 const owner=value?.user.id||null;
 if(owner===pendingOwner&&owner!==null)return;
 pending.clear();pendingOwner=owner;
 try{
  const saved=JSON.parse(sessionStorage.getItem(pendingStorage)||'null');
  if(owner&&saved?.owner===owner&&Array.isArray(saved.entries)){
   for(const entry of saved.entries)if(Array.isArray(entry)&&/^[a-f0-9]{64}$/.test(entry[0])&&typeof entry[1]==='string')pending.set(entry[0],entry[1]);
  }else sessionStorage.removeItem(pendingStorage);
 }catch{/* A write check below prevents sending an unrecoverable submission. */}
});
export async function mutate(path,body,method='POST'){
 const context=sessionContext();
 const owner=session?.user.id;
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([owner,path,method,body])));
 const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 checkSession(context);if(!owner)throw new ApiError('Your session changed. Reopen the form and try again.',401);
 const key=pending.get(fingerprint)||crypto.randomUUID();pending.set(fingerprint,key);
 savePending(); // Must complete before the request can reach the server.
 const release=()=>{if(pendingOwner===owner&&pending.get(fingerprint)===key){pending.delete(fingerprint);try{savePending();}catch(e){pending.set(fingerprint,key);throw e;}}};
 try{const result=await request(path,{method,body,key});release();return result;}catch(e){if(e.status>=400&&e.status<500&&e.code!=='OPERATION_IN_PROGRESS')release();throw e;}
}

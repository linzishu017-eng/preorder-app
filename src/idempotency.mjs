import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { fail, invalid } from './errors.mjs';
import { insert } from './db.mjs';
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export const digest = value => createHash('sha256').update(value).digest('hex');
export const mac = (secret,value) => createHmac('sha256',secret).update(value).digest('base64url');
export function equal(a,b) { return typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b)); }
export async function idempotent(tx,{userId,key,method,path,body,status},fn) {
  const operation=`${method} ${path}`;
  const hash=digest(canonical({method,path,body}));
  // Database-wide transaction lock coordinates all API processes, not only one Node instance.
  await tx.query('SELECT pg_advisory_xact_lock($1::bigint)',[BigInt.asIntN(64,BigInt('0x'+digest(`${userId}:${operation}:${key}`).slice(0,16))).toString()]);
  const old=await tx.one('SELECT * FROM idempotency_requests WHERE user_id=$1 AND operation=$2 AND key=$3',[userId,operation,key]);
  if (old) {
    if (old.request_hash!==hash) fail(409,'IDEMPOTENCY_CONFLICT','This key was already used with a different request.');
    if (!old.completed_at) fail(409,'OPERATION_IN_PROGRESS','The operation is still in progress.');
    return {status:old.response_status,body:old.response_body,replayed:true};
  }
  const reservation=await insert(tx,'idempotency_requests',{user_id:userId,operation,key,request_hash:hash});
  const result=await fn();
  await tx.query('UPDATE idempotency_requests SET response_status=$1,response_body=$2::jsonb,completed_at=now() WHERE id=$3 AND user_id=$4',[status,JSON.stringify(result),reservation.id,userId]);
  return {status,body:result,replayed:false};
}
export function cursorCodec(secret) {
  return {
    encode(payload) { const data=Buffer.from(canonical(payload)).toString('base64url'); return `${data}.${mac(secret,data)}`; },
    decode(token,binding) {
      try {
        const [data,sig,...rest]=token.split('.');
        if (rest.length || !equal(sig,mac(secret,data))) throw new Error();
        const value=JSON.parse(Buffer.from(data,'base64url').toString());
        if (value.binding!==binding || typeof value.id!=='string' || typeof value.value!=='string') throw new Error();
        return value;
      } catch { invalid('Invalid or mismatched pagination cursor.'); }
    },
  };
}

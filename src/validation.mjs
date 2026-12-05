import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { parse as parseYaml } from 'yaml';
import { ApiError, invalid } from './errors.mjs';

// This is a trusted, bundled file generated with many repeated YAML aliases, never uploaded input.
export const contract = parseYaml(readFileSync(new URL('../docs/openapi.yaml', import.meta.url), 'utf8'), { maxAliasCount: -1 });
// Compile the existing contract into strict Zod validators rather than maintaining a second field list.
function compile(s) {
  if (s.$ref) return compile(contract.components.schemas[s.$ref.split('/').at(-1)]);
  let v;
  if (s.enum) v = z.union(s.enum.map(x => z.literal(x)));
  else if (s.type === 'object') {
    v = z.strictObject(Object.fromEntries(Object.entries(s.properties || {}).map(([k, x]) =>
      [k, (s.required || []).includes(k) ? compile(x) : compile(x).optional()])));
  } else if (s.type === 'array') {
    v = z.array(compile(s.items));
    if (s.minItems != null) v = v.min(s.minItems);
    if (s.maxItems != null) v = v.max(s.maxItems);
    if (s.uniqueItems) v = v.refine(items=>new Set(items.map(x=>JSON.stringify(x).toLowerCase())).size===items.length,'Duplicate items are not allowed.');
  } else if (s.type === 'integer' || s.type === 'number') {
    v = s.type === 'integer' ? z.number().int() : z.number();
    if (s.minimum != null) v = v.min(s.minimum);
    if (s.maximum != null) v = v.max(s.maximum);
  } else if (s.type === 'boolean') v = z.boolean();
  else {
    v = z.string();
    if (s.minLength != null) v = v.min(s.minLength);
    if (s.maxLength != null) v = v.max(s.maxLength);
    if (s.pattern) v = v.regex(new RegExp(s.pattern));
    if (s.format === 'uuid') v = v.uuid();
    if (s.format === 'email') v = v.email();
    if (s.format === 'date') v = v.refine(x => /^\d{4}-\d{2}-\d{2}$/.test(x) && x.slice(0,4) !== '0000' && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x, 'Enter a valid calendar date.');
    if (s.format === 'date-time') v = v.refine(x => !Number.isNaN(Date.parse(x)), 'Enter a valid timestamp.');
    if (s.format === 'uri') v = v.refine(x => { try { return ['https:', 'http:'].includes(new URL(x).protocol); } catch { return false; } }, 'Use an HTTP or HTTPS URL.');
  }
  return s.nullable ? v.nullable() : v;
}
const validators = new Map();
export function validate(name, value) {
  if (!validators.has(name)) validators.set(name, compile(contract.components.schemas[name]));
  const result = validators.get(name).safeParse(value);
  if (!result.success) throw new ApiError(422, 'VALIDATION_FAILED', 'Request validation failed.', result.error.issues.map(x => ({ field: x.path.join('.'), code: 'INVALID_VALUE', message: x.message })));
  return result.data;
}
export function input(name, value) {
  const clean = (x, key = '') => {
    if (Array.isArray(x)) return x.map(v => clean(v,key==='unitIds'?'id':''));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k,v]) => [k,clean(v,k)]));
    if (typeof x !== 'string') return x;
    if (/password/i.test(key)) return x;
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x)) invalid('Control characters are not allowed.');
    if (['name','displayName','reason','email','timeZone'].includes(key)) x = x.trim();
    if (key === 'email') x = x.toLowerCase();
    if ((key === 'id' || key.endsWith('Id')) && /^[0-9a-f-]{36}$/i.test(x)) x = x.toLowerCase();
    if (x.trim() === '') invalid('Use null instead of an empty value.');
    if (key === 'timeZone') { try { new Intl.DateTimeFormat('en', { timeZone:x }); } catch { invalid('Enter a valid IANA time zone.'); } }
    return x;
  };
  const body = validate(name, clean(value));
  for (const key of ['password','newPassword']) if (key in body && name !== 'LoginInput' && Buffer.byteLength(body[key], 'utf8') > 72) invalid('Password must be at most 72 UTF-8 bytes.');
  if (name.endsWith('Patch') && Object.keys(body).length < 2) invalid('Include at least one editable field.');
  // Normalize create defaults before hashing so omitted and explicit defaults replay identically.
  if (name.endsWith('Input') && !name.includes('Patch')) {
    const schema = contract.components.schemas[name];
    for (const [k,s] of Object.entries(schema.properties || {})) {
      if (!(k in body) && s.nullable) body[k] = null;
    }
  }
  if (name === 'PreorderInput') {
    for (const k of ['discount','purchaseShipping','otherPurchaseFee']) body[k] ??= '0.00';
    if (body.initialPayment) body.initialPayment = input('PaymentInput', body.initialPayment);
  }
  if (name === 'SaleInput') for(const k of ['sellingFee','shippingFee','otherCost']) body[k] ??= '0.00';
  if (body.replacement) body.replacement = input(name === 'SaleCorrectionInput' ? 'SaleInput' : name === 'PaymentCorrectionInput' ? 'PaymentInput' : 'RefundInput',body.replacement);
  if (name === 'WishlistConversionInput') body.preorder = input('PreorderInput',body.preorder);
  if (body.refund) body.refund = input('RefundInput',body.refund);
  return body;
}
export function uuid(value) { const r = z.string().uuid().safeParse(value); if (!r.success) invalid('Enter a valid UUID.'); return value.toLowerCase(); }
export function queryInput(path, values) {
  const defs = (contract.paths[path]?.get?.parameters || []).filter(x => x.in === 'query');
  const out = {};
  for(const def of defs) if(def.required && !(def.name in values)) invalid(`Missing query parameter: ${def.name}.`);
  for (const [k,v] of Object.entries(values)) {
    const def = defs.find(x=>x.name===k);
    if (!def || typeof v !== 'string') invalid('Unknown or repeated query parameter.');
    let val = v;
    if (def.schema.type === 'integer') val = /^\d+$/.test(v) ? Number(v) : NaN;
    if (def.schema.type === 'boolean') val = v === 'true' ? true : v === 'false' ? false : v;
    if (!compile(def.schema).safeParse(val).success) invalid(`Invalid query parameter: ${k}.`);
    if (k === 'q' && val.trim().length < 2) invalid('Search must contain at least two characters.');
    out[k] = val;
  }
  for (const [a,b] of [['from','to'],['orderFrom','orderTo'],['dueFrom','dueTo'],['receivedFrom','receivedTo']]) if (out[a] && out[b] && out[a] > out[b]) invalid('Date range start must not follow its end.');
  if(out.minCost && out.maxCost && BigInt(out.minCost.replace('.',''))>BigInt(out.maxCost.replace('.',''))) invalid('Minimum cost cannot exceed maximum cost.');
  return out;
}

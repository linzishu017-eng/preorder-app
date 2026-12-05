import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Exercise the shipped client, with transport faults and a tiny idempotent server.
test('frontend retries preserve identity after connection failures and lost responses', async () => {
  const source = await readFile(new URL('../frontend/src/api.js', import.meta.url), 'utf8');
  const originalFetch = globalThis.fetch;
  const originalChannel = globalThis.BroadcastChannel;
  const originalStorage = globalThis.sessionStorage;
  const storage = new Map();
  globalThis.sessionStorage = {getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
  globalThis.BroadcastChannel = undefined;
  let owner = 'owner-a', fault = '', rows = [], calls = [], saved = new Map();
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/login') return Response.json({user:{id:owner},accessToken:owner});
    const body = JSON.parse(options.body), key = options.headers['Idempotency-Key'];
    calls.push({key,body,owner:options.headers.Authorization});
    if (fault === 'before') { fault=''; throw new TypeError('Connection unavailable'); }
    if (fault === 'validation') { fault=''; return Response.json({error:{message:'Invalid amount',code:'VALIDATION_ERROR'}},{status:422}); }
    const scope=options.headers.Authorization+key;
    if (!saved.has(scope)) { const row={id:rows.length+1,...body}; rows.push(row); saved.set(scope,row); }
    if (fault === 'after') { fault=''; throw new TypeError('Response lost after commit'); }
    return Response.json(saved.get(scope));
  };
  try {
    const api = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
    await api.signIn('login',{});
    const body={amount:'100.00'};
    fault='before';
    await assert.rejects(api.mutate('/payments',body), /Unable to reach/);
    assert.equal(rows.length,0);
    await api.mutate('/payments',body);
    assert.equal(calls[0].key,calls[1].key);
    assert.equal(rows.length,1);
    fault='after';
    await assert.rejects(api.mutate('/payments',body), /Unable to reach/);
    assert.equal(rows.length,2);
    const replay=await api.mutate('/payments',body);
    assert.equal(replay.id,2);
    assert.equal(calls[2].key,calls[3].key);
    assert.notEqual(calls[1].key,calls[2].key,'intentional next payment uses a new key');
    assert.equal(rows.length,2,'lost response retry must not insert another payment');
    fault='validation';
    await assert.rejects(api.mutate('/payments',body), /Invalid amount/);
    await api.mutate('/payments',body);
    assert.notEqual(calls[4].key,calls[5].key,'definitive validation failure releases the key');
    fault='before';
    await assert.rejects(api.mutate('/payments',body));
    owner='owner-b'; await api.signIn('login',{});
    await api.mutate('/payments',body);
    assert.notEqual(calls[6].key,calls[7].key,'pending operations cannot cross accounts');
    assert.equal(calls[7].owner,'Bearer owner-b');
    fault='after';
    await assert.rejects(api.mutate('/payments',{amount:'123.00',notes:'Private note'}));
    const beforeReload=rows.length,oldKey=calls.at(-1).key;
    assert.ok(!JSON.stringify([...storage]).includes('Private note'),'form contents are not persisted');
    const reloaded=await import('data:text/javascript;base64,'+Buffer.from(source+'\n// Reloaded document').toString('base64'));
    await reloaded.signIn('login',{});
    await reloaded.mutate('/payments',{amount:'123.00',notes:'Private note'});
    assert.equal(calls.at(-1).key,oldKey,'reload reuses the unresolved submission key');
    assert.equal(rows.length,beforeReload,'reloading after a committed response loss cannot duplicate the row');
    await reloaded.mutate('/payments',{amount:'123.00',notes:'Private note'});
    assert.notEqual(calls.at(-1).key,oldKey,'a confirmed intentional next action receives a fresh key');
    const beforeBlocked=calls.length;
    globalThis.sessionStorage.setItem=()=>{throw new Error('Storage unavailable');};
    await assert.rejects(reloaded.mutate('/payments',{amount:'88.00'}),/session storage/);
    assert.equal(calls.length,beforeBlocked,'storage failures stop the request before it can commit');
  } finally { globalThis.fetch=originalFetch; globalThis.BroadcastChannel=originalChannel; globalThis.sessionStorage=originalStorage; }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('in-flight browser work cannot cross account changes',async t=>{
  const original={fetch:globalThis.fetch,channel:globalThis.BroadcastChannel,storage:globalThis.sessionStorage};
  globalThis.BroadcastChannel=undefined;
  const storage=new Map();
  globalThis.sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const source=await readFile(new URL('../frontend/src/api.js',import.meta.url),'utf8');
  const api=await import('data:text/javascript;base64,'+Buffer.from(source+'\n// session boundary tests').toString('base64'));
  let respond,started,endpoint='/api/products',status=401,calls=[];
  const user=id=>({user:{id,displayName:id},accessToken:id});
  globalThis.fetch=async(path,options)=>{
    if(path==='/api/auth/login')return Response.json(user(JSON.parse(options.body).email));
    if(path==='/api/auth/csrf')return Response.json({csrfToken:'synthetic'});
    if(path==='/api/auth/refresh')return Response.json(user('B'));
    calls.push({path,authorization:options.headers.Authorization,body:options.body});
    if(path===endpoint){started();return new Promise(resolve=>{respond=()=>resolve(Response.json(status===200?{id:'A',displayName:'Private A'}:{error:{message:'Expired'}},{status}));});}
    return Response.json({});
  };
  try {
    await t.test('expired A write is never retried as B',async()=>{
      await api.signIn('login',{email:'A'});calls=[];endpoint='/api/products';status=401;
      const ready=new Promise(r=>{started=r;});
      const pending=api.mutate('/products',{name:'Private A product'});
      const rejection=assert.rejects(pending,/session changed/i);
      await ready;await api.signIn('login',{email:'B'});
      // A buggy retry must resolve instead of hanging the test.
      endpoint='/disabled';respond();await rejection;
      assert.equal(calls.length,1);assert.equal(calls[0].authorization,'Bearer A');
    });
    await t.test('late successful A response is discarded after B login',async()=>{
      await api.signIn('login',{email:'A'});calls=[];endpoint='/api/me';status=200;
      const ready=new Promise(r=>{started=r;});
      const pending=api.request('/me');const rejection=assert.rejects(pending,/session changed/i);
      await ready;await api.signIn('login',{email:'B'});respond();await rejection;
      api.updateUser({id:'A',displayName:'Private A'});
      assert.equal(api.currentSession().user.id,'B');assert.equal(api.currentSession().accessToken,'B');
    });
    await t.test('late refresh cannot replace a newer login',async()=>{
      await api.signIn('login',{email:'A'});
      let finish,mark;const ready=new Promise(r=>{mark=r;});
      globalThis.fetch=async(path,options)=>{
        if(path==='/api/auth/login')return Response.json(user(JSON.parse(options.body).email));
        if(path==='/api/auth/csrf')return Response.json({csrfToken:'synthetic'});
        mark();return new Promise(r=>{finish=()=>r(Response.json(user('A')));});
      };
      const pending=api.restoreSession();const rejection=assert.rejects(pending,/session changed/i);
      await ready;await api.signIn('login',{email:'B'});finish();await rejection;
      assert.equal(api.currentSession().user.id,'B');
    });
    for(const kind of ['CSV','attachment'])await t.test(`late ${kind} download is discarded after account change`,async()=>{
      let finish,mark;const ready=new Promise(r=>{mark=r;});
      globalThis.fetch=async(path,options)=>{
        if(path==='/api/auth/login')return Response.json(user(JSON.parse(options.body).email));
        if(path.endsWith('/access'))return Response.json({url:'http://localhost/api/attachments/abc-123/content?token=synthetic'});
        return {ok:true,status:200,headers:new Headers({'content-type':'text/csv'}),blob:()=>{mark();return new Promise(r=>{finish=()=>r(new Blob(['Private A']));});}};
      };
      await api.signIn('login',{email:'A'});
      const pending=kind==='CSV'?api.csvDownload('/reports/export'):api.attachmentBlob('abc-123');
      const rejection=assert.rejects(pending,/session changed/i);
      await ready;await api.signIn('login',{email:'B'});finish();await rejection;
    });
    await t.test('same-account refresh still retries successfully',async()=>{
      let attempts=0;
      globalThis.fetch=async(path,options)=>{
        if(path==='/api/auth/login'||path==='/api/auth/refresh')return Response.json(user('B'));
        if(path==='/api/auth/csrf')return Response.json({csrfToken:'synthetic'});
        attempts++;return attempts===1?Response.json({error:{message:'Expired'}},{status:401}):Response.json({ok:true});
      };
      assert.deepEqual(await api.request('/products'),{ok:true});assert.equal(attempts,2);
    });
  }finally {globalThis.fetch=original.fetch;globalThis.BroadcastChannel=original.channel;globalThis.sessionStorage=original.storage;}
});

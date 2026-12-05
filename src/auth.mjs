import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { fail, ApiError } from './errors.mjs';
import { insert } from './db.mjs';
import { digest, mac, equal } from './idempotency.mjs';
import { input } from './validation.mjs';

export const profile = u => ({id:u.id,email:u.email_normalized,displayName:u.display_name,defaultCurrency:u.default_currency,timeZone:u.time_zone,dateFormat:u.date_format,version:u.version});
export function createAuth(db,config) {
  const signingKey=new TextEncoder().encode(config.secret);
  const issuer='preorder-tracker',audience='preorder-tracker-web';
  const csrf=s=>mac(config.secret,`csrf:${s.id}:${s.refresh_token_hash}`);
  const dummyHash=bcrypt.hashSync('Timing padding password only',12);
  const cookieOptions={httpOnly:true,secure:config.secureCookies,sameSite:'lax',path:'/api/auth'};
  function origin(req) { if(req.get('Origin')!==config.frontendOrigin) fail(403,'ORIGIN_REJECTED','Request origin is not allowed.'); }
  function cookie(req) {
    const values=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('refresh_token='));
    if(values.length!==1) fail(401,'SESSION_EXPIRED','Please sign in again.');
    const token=values[0].slice(14);
    if(!/^[A-Za-z0-9_-]{43}$/.test(token)) fail(401,'SESSION_EXPIRED','Please sign in again.');
    return token;
  }
  async function session(tx,user,familyId=randomUUID(),expires=new Date(Date.now()+30*86400000)) {
    const token=randomBytes(32).toString('base64url');
    const row=await insert(tx,'auth_sessions',{user_id:user.id,family_id:familyId,refresh_token_hash:digest(token),expires_at:expires});
    return {row,token,user};
  }
  async function result(s,res) {
    const accessToken=await new SignJWT({sid:s.row.id}).setProtectedHeader({alg:'HS256'}).setSubject(s.user.id).setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime('15m').sign(signingKey);
    res.cookie('refresh_token',s.token,{...cookieOptions,expires:new Date(s.row.expires_at)});
    return {accessToken,tokenType:'Bearer',expiresIn:900,csrfToken:csrf(s.row),user:profile(s.user)};
  }
  async function authenticate(req) {
    const token=req.get('Authorization');
    if(!token?.startsWith('Bearer ')) fail(401,'UNAUTHORIZED','Sign in to continue.');
    let claims;
    try { claims=(await jwtVerify(token.slice(7),signingKey,{issuer,audience,algorithms:['HS256']})).payload; }
    catch { fail(401,'UNAUTHORIZED','Invalid or expired access token.'); }
    if(typeof claims.sub!=='string' || typeof claims.sid!=='string' || !/^[0-9a-f-]{36}$/i.test(claims.sub) || !/^[0-9a-f-]{36}$/i.test(claims.sid)) fail(401,'UNAUTHORIZED','Invalid access token.');
    const user=await db.auth(tx=>tx.one(`SELECT u.* FROM users u JOIN auth_sessions s ON s.user_id=u.id WHERE u.id=$1 AND s.id=$2 AND s.revoked_at IS NULL AND s.expires_at>now()`,[claims.sub,claims.sid]));
    if(!user || user.deletion_requested_at) fail(401,'SESSION_EXPIRED','Please sign in again.');
    // Do not retain the password hash in business request context.
    return {...profile(user),sessionId:claims.sid};
  }
  async function refreshSession(req,mode) {
    // Same-origin browser GET requests omit Origin; validate the exact Referer origin instead.
    if(mode==='csrf' && !req.get('Origin')){
      let refererOrigin;try{refererOrigin=new URL(req.get('Referer')).origin;}catch{}
      if(refererOrigin!==config.frontendOrigin)fail(403,'ORIGIN_REJECTED','Request origin is not allowed.');
    }else origin(req);
    const token=cookie(req),csrfHeader=req.get('X-CSRF-Token');
    if(mode!=='csrf' && !csrfHeader) fail(400,'MISSING_CSRF_TOKEN','X-CSRF-Token is required.');
    const outcome=await db.auth(async tx=>{
      // Find owner first, then consistently lock user before session (also used by password changes/login).
      const peek=await tx.one('SELECT user_id FROM auth_sessions WHERE refresh_token_hash=$1',[digest(token)]);
      if(!peek) return {expired:true};
      const user=await tx.one('SELECT * FROM users WHERE id=$1 FOR UPDATE',[peek.user_id]);
      const row=await tx.one('SELECT * FROM auth_sessions WHERE refresh_token_hash=$1 FOR UPDATE',[digest(token)]);
      if(!user || !row)return {expired:true};
      if(mode!=='csrf' && !equal(csrfHeader,csrf(row))) fail(403,'CSRF_FAILED','CSRF verification failed.');
      if(!user || user.deletion_requested_at || row.revoked_at || new Date(row.expires_at)<=new Date()) {
        if(row.revoked_at && mode==='refresh') await tx.query('UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=$1 AND family_id=$2',[row.user_id,row.family_id]);
        return {expired:true}; // Commit family revocation before returning an error.
      }
      if(mode==='csrf') return {csrfToken:csrf(row)};
      if(mode==='logout') { await tx.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND family_id=$2',[row.user_id,row.family_id]);return {}; }
      const next=await session(tx,user,row.family_id,new Date(row.expires_at));
      await tx.query('UPDATE auth_sessions SET revoked_at=now(),last_used_at=now(),replaced_by_id=$1 WHERE id=$2',[next.row.id,row.id]);
      return next;
    });
    if(outcome.expired) fail(401,'SESSION_EXPIRED','Please sign in again.');
    return outcome;
  }
  function registerRoutes(app,route,throttle) {
    for(const action of ['delete-account','restore-account']) app.post('/api/auth/'+action,route(async(req,res)=>{
      origin(req);const body=input(action==='delete-account'?'AccountDeletionInput':'LoginInput',req.body);
      throttle(`login-ip:${req.ip}`,50,900);throttle(`login:${digest(body.email)}:${req.ip}`,10,900);
      const user=await db.auth(tx=>tx.one('SELECT * FROM users WHERE email_normalized=$1',[body.email]));
      const valid=await bcrypt.compare(body.password,user?.password_hash||dummyHash);
      if(!user||!valid||Buffer.byteLength(body.password)>72)fail(401,'INVALID_CREDENTIALS','Email or password is incorrect.');
      const outcome=await db.auth(async tx=>{
        const current=await tx.one('SELECT * FROM users WHERE id=$1 FOR UPDATE',[user.id]);
        if(!current||current.password_hash!==user.password_hash)fail(401,'INVALID_CREDENTIALS','Email or password is incorrect.');
        if(action==='restore-account'){
          if(!current.deletion_due_at)fail(409,'ACCOUNT_NOT_PENDING_DELETION','This account is active. Sign in normally.');
          const eligible=await tx.one('SELECT id FROM users WHERE id=$1 AND deletion_due_at>now()',[user.id]);
          if(!eligible)fail(410,'ACCOUNT_RECOVERY_EXPIRED','The 30-day recovery period has ended.');
          const restored=await tx.one('UPDATE users SET deletion_requested_at=NULL,deletion_due_at=NULL,updated_at=now(),version=version+1 WHERE id=$1 RETURNING *',[user.id]);
          return session(tx,restored);
        }
        const pending=await tx.one(`UPDATE users SET deletion_requested_at=coalesce(deletion_requested_at,now()),
          deletion_due_at=coalesce(deletion_due_at,now()+interval '30 days'),updated_at=now(),version=version+1 WHERE id=$1 RETURNING deletion_due_at`,[user.id]);
        await tx.query('UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=$1',[user.id]);
        await tx.query('UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',[user.id]);
        return {message:'Account deactivated. Restore it within 30 days to cancel deletion.',deletionDueAt:new Date(pending.deletion_due_at).toISOString()};
      });
      if(action==='restore-account')res.json(await result(outcome,res));
      else res.clearCookie('refresh_token',cookieOptions).json(outcome);
    }));
    app.post('/api/auth/forgot-password',route(async(req,res)=>{
      const started=Date.now();origin(req);const body=input('EmailInput',req.body);
      throttle(`forgot:${digest(body.email)}:${req.ip}`,3,3600);
      if(!config.resetDelivery) fail(503,'SERVICE_UNAVAILABLE','Password recovery is not configured.');
      const token=randomBytes(32).toString('base64url');
      const delivery=await db.auth(async tx=>{
        const user=await tx.one('SELECT id,email_normalized FROM users WHERE email_normalized=$1 FOR UPDATE',[body.email]);
        if(!user)return null;
        const expiresAt=new Date(Date.now()+30*60000);
        await insert(tx,'password_reset_tokens',{user_id:user.id,token_hash:digest(token),expires_at:expiresAt});
        return {email:user.email_normalized,token,expiresAt:expiresAt.toISOString()};
      });
      // Delivery is deliberately injected; the API never includes the token in its response.
      if(delivery) {try {await config.resetDelivery(delivery);}catch { config.onResetDeliveryError?.(); }}
      // Equal minimum duration hides ordinary local lookup/outbox timing differences.
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,250-(Date.now()-started))));
      res.status(202).json({message:'If the account exists, password reset instructions will be sent.'});
    }));
    app.post('/api/auth/reset-password',route(async(req,res)=>{
      origin(req);const body=input('ResetInput',req.body);throttle(`reset:${req.ip}`,10,900);
      const hash=await bcrypt.hash(body.newPassword,12);
      await db.auth(async tx=>{
        const peek=await tx.one('SELECT user_id FROM password_reset_tokens WHERE token_hash=$1',[digest(body.token)]);
        if(!peek)fail(422,'INVALID_RESET_TOKEN','Reset link is invalid or expired.');
        await tx.one('SELECT id FROM users WHERE id=$1 FOR UPDATE',[peek.user_id]);
        const row=await tx.one('SELECT * FROM password_reset_tokens WHERE token_hash=$1 FOR UPDATE',[digest(body.token)]);
        if(!row || row.used_at || new Date(row.expires_at)<=new Date())fail(422,'INVALID_RESET_TOKEN','Reset link is invalid or expired.');
        await tx.query('UPDATE users SET password_hash=$1,updated_at=now(),version=version+1 WHERE id=$2',[hash,peek.user_id]);
        await tx.query('UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',[peek.user_id]);
        await tx.query('UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=$1',[peek.user_id]);
      });
      res.clearCookie('refresh_token',cookieOptions).json({message:'Password reset. Sign in with your new password.'});
    }));
    app.post('/api/me/password',route(async(req,res)=>{
      origin(req);if(Object.keys(req.query).length)fail(422,'VALIDATION_FAILED','Unknown query parameter.');
      const user=await authenticate(req),body=input('PasswordInput',req.body);throttle(`password:${user.id}`,5,900);
      const hash=await bcrypt.hash(body.newPassword,12);
      await db.auth(async tx=>{
        const row=await tx.one('SELECT * FROM users WHERE id=$1 FOR UPDATE',[user.id]);
        const active=await tx.one('SELECT id FROM auth_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()',[user.sessionId,user.id]);
        if(!active)fail(401,'SESSION_EXPIRED','Please sign in again.');
        if(Buffer.byteLength(body.currentPassword)>72 || !await bcrypt.compare(body.currentPassword,row.password_hash))fail(401,'INVALID_CREDENTIALS','Current password is incorrect.');
        await tx.query('UPDATE users SET password_hash=$1,updated_at=now(),version=version+1 WHERE id=$2',[hash,user.id]);
        await tx.query('UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=$1',[user.id]);
        await tx.query('UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',[user.id]);
      });
      res.clearCookie('refresh_token',cookieOptions).json({message:'Password changed. Sign in again.'});
    }));
    app.post('/api/auth/register',route(async(req,res)=>{
      origin(req);const body=input('RegisterInput',req.body);
      throttle(`register:${req.ip}`,10,900);
      const hash=await bcrypt.hash(body.password,12);
      let s;
      try { s=await db.auth(async tx=>{
        const user=await insert(tx,'users',{email_normalized:body.email,password_hash:hash,display_name:body.displayName,default_currency:body.defaultCurrency,time_zone:body.timeZone,updated_at:new Date()});
        return session(tx,user);
      }); } catch(e) { if(e.code==='23505') fail(409,'EMAIL_ALREADY_REGISTERED','This email is already registered.');throw e; }
      res.status(201).json(await result(s,res));
    }));
    app.post('/api/auth/login',route(async(req,res)=>{
      origin(req);const body=input('LoginInput',req.body);
      throttle(`login-ip:${req.ip}`,50,900);throttle(`login:${digest(body.email)}:${req.ip}`,10,900);
      const user=await db.auth(tx=>tx.one('SELECT * FROM users WHERE email_normalized=$1',[body.email]));
      const valid=await bcrypt.compare(body.password,user?.password_hash||dummyHash);
      if(!user || !valid || Buffer.byteLength(body.password)>72) fail(401,'INVALID_CREDENTIALS','Email or password is incorrect.');
      const s=await db.auth(async tx=>{
        const current=await tx.one('SELECT * FROM users WHERE id=$1 FOR UPDATE',[user.id]);
        if(!current || current.password_hash!==user.password_hash) fail(401,'INVALID_CREDENTIALS','Email or password is incorrect.');
        if(current.deletion_requested_at)fail(403,'ACCOUNT_PENDING_DELETION','This account is deactivated. Use Restore account within 30 days of requesting deletion.');
        return session(tx,current);
      });
      res.json(await result(s,res));
    }));
    app.get('/api/auth/csrf',route(async(req,res)=>{res.json(await refreshSession(req,'csrf'));}));
    app.post('/api/auth/refresh',route(async(req,res)=>{res.json(await result(await refreshSession(req,'refresh'),res));}));
    app.post('/api/auth/logout',route(async(req,res)=>{await refreshSession(req,'logout');res.clearCookie('refresh_token',cookieOptions).status(204).end();}));
  }
  return {authenticate,registerRoutes,origin,cookieOptions};
}
// Single-process bounded fixed-window throttle; deployment with replicas needs a shared store.
export function createThrottle(now=()=>Date.now()) {
  const windows=new Map();
  return (key,limit,seconds)=>{
    const time=now();
    if(windows.size>10000) for(const [k,v] of windows) if(v.until<=time) windows.delete(k);
    let w=windows.get(key);
    if(!w || w.until<=time) { if(windows.size>=20000 && !w) throw new ApiError(429,'RATE_LIMITED','Too many requests. Try again later.',[],60);w={count:0,until:time+seconds*1000};windows.set(key,w); }
    if(++w.count>limit) throw new ApiError(429,'RATE_LIMITED','Too many requests. Try again later.',[],Math.max(1,Math.ceil((w.until-time)/1000)));
  };
}

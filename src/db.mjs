import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { ApiError, notFound } from './errors.mjs';

// Keep date-only business values independent of the machine's time zone.
pg.types.setTypeParser(1082, value => value);
export function sqlClient(client) {
  return {
    query: (sql, args = []) => client.query(sql, args),
    rows: async (sql, args = []) => (await client.query(sql,args)).rows,
    one: async (sql, args = []) => (await client.query(sql,args)).rows[0],
  };
}
export async function initializeTransaction(tx, userId, readOnly=false) {
  await tx.query("SET LOCAL lock_timeout = '5s'");
  await tx.query("SET LOCAL statement_timeout = '15s'");
  if (userId) {
    await tx.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    // Serialize writes with account suspension/purge; a pre-authenticated request
    // cannot commit new data after suspension has committed.
    const user=await tx.one(`SELECT id,deletion_requested_at FROM users WHERE id=$1${readOnly?'':' FOR SHARE'}`,[userId]);
    if(!user || user.deletion_requested_at)throw new ApiError(401,'SESSION_EXPIRED','Please sign in again.');
  }
}
export function createDatabase({ appUrl, authUrl }) {
  const appPool = new pg.Pool({ connectionString:appUrl, max:10, connectionTimeoutMillis:5000 });
  const authPool = new pg.Pool({ connectionString:authUrl, max:5, connectionTimeoutMillis:5000 });
  for (const pool of [appPool,authPool]) pool.on('error', () => console.error('Database pool connection failed.'));
  async function transaction(pool, userId, fn, readOnly=false) {
    const client = await pool.connect();
    try {
      await client.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN ISOLATION LEVEL READ COMMITTED');
      const tx = sqlClient(client);
      await initializeTransaction(tx,userId,readOnly);
      const result = await fn(tx);
      await client.query('COMMIT'); return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  return {
    business: (userId,fn) => transaction(appPool,userId,fn),
    read: (userId,fn) => transaction(appPool,userId,fn,true),
    auth: fn => transaction(authPool,null,fn),
    async checkRoles() {
      for (const [pool,expected,forbidden] of [[appPool,'preorder_app','preorder_auth'],[authPool,'preorder_auth','preorder_app']]) {
        const { rows:[r] } = await pool.query(`SELECT r.rolsuper,r.rolbypassrls, pg_has_role(current_user,$1,'MEMBER') AS expected,
          pg_has_role(current_user,$2,'MEMBER') AS forbidden,
          EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND pg_has_role(current_user,c.relowner,'MEMBER')) AS owns
          FROM pg_roles r WHERE r.rolname=current_user`,[expected,forbidden]);
        if (!r?.expected || r.forbidden || r.rolsuper || r.rolbypassrls || r.owns) throw new Error('Unsafe database role configuration. Use separate restricted runtime accounts.');
      }
    },
    close: () => Promise.all([appPool.end(),authPool.end()]),
  };
}
// Table/column names below are internal constants; every client value remains a bound parameter.
export async function insert(tx, table, data) {
  const row = {id:randomUUID(), ...data};
  const columns = Object.keys(row);
  return tx.one(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,Object.values(row));
}
export async function update(tx,table,id,userId,data) {
  const columns=Object.keys(data);
  return tx.one(`UPDATE ${table} SET ${columns.map((k,i)=>`${k}=$${i+1}`).join(',')}, updated_at=now(), version=version+1 WHERE id=$${columns.length+1} AND user_id=$${columns.length+2} RETURNING *`,[...Object.values(data),id,userId]);
}
export async function owned(tx,table,id,userId,lock=false) {
  const row=await tx.one(`SELECT * FROM ${table} WHERE id=$1 AND user_id=$2${lock?' FOR UPDATE':''}`,[id,userId]);
  if (!row) notFound(); return row;
}
export async function audit(tx,userId,type,preorderId=null,details={}) {
  return insert(tx,'activity_events',{user_id:userId,event_type:type,preorder_id:preorderId,safe_details:JSON.stringify(details)});
}
export function databaseError(error) {
  if (error.code==='55P03' || error.code==='40P01' || error.code==='40001') return new ApiError(409,'OPERATION_IN_PROGRESS','Another operation is in progress. Retry with the same key.',[],1);
  return error;
}

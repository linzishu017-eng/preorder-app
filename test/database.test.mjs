import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

test('PostgreSQL migrations and private-data invariants', async t => {
  const db = new PGlite(); // Ephemeral in-memory PostgreSQL; no network/database credentials.
  const id=()=>randomUUID();
  const q=(sql,args=[])=>db.query(sql,args);
  async function asUser(user,fn) {
    await db.exec('BEGIN; SET LOCAL ROLE preorder_app;');
    try { await q("SELECT set_config('app.user_id',$1,true)",[user]);const result=await fn();await db.exec('COMMIT');return result; }
    catch(e){await db.exec('ROLLBACK');throw e;}
  }
  async function denied(fn,code){await assert.rejects(fn,e=>e.code===code);}
  try {
    const migrations = (await fs.readdir(new URL('../prisma/migrations/', import.meta.url))).filter(name => /^\d/.test(name)).sort();
    for (const name of migrations) {
      await db.exec(await fs.readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
    }
    await db.exec(await fs.readFile(new URL('../prisma/setup-roles.sql',import.meta.url),'utf8'));
    const a=id(),b=id(),seller=id(),product=id(),order=id(),line=id();
    for (const [u,email] of [[a,'a@example.test'],[b,'b@example.test']])await q('INSERT INTO users(id,email_normalized,password_hash,display_name,updated_at) VALUES($1,$2,$3,$4,now())',[u,email,'test-only-hash',email]);
    await asUser(a,async()=>{
      await q('INSERT INTO sellers(id,user_id,name,updated_at) VALUES($1,$2,$3,now())',[seller,a,'Demo Seller']);
      await q('INSERT INTO products(id,user_id,name,updated_at) VALUES($1,$2,$3,now())',[product,a,'Demo Product']);
      await q("INSERT INTO preorders(id,user_id,seller_id,currency,order_date,updated_at) VALUES($1,$2,$3,'MYR','2026-09-23',now())",[order,a,seller]);
      await q('INSERT INTO preorder_lines(id,user_id,preorder_id,product_id,product_name_snapshot,quantity,unit_price_minor,updated_at) VALUES($1,$2,$3,$4,$5,1,100000,now())',[line,a,order,product,'Demo Product']);
    });
    const pay=async(amount,direction='PAYMENT',type='ADDITIONAL')=>q("INSERT INTO payment_entries(id,user_id,preorder_id,direction,payment_type,amount_minor,paid_on,method) VALUES($1,$2,$3,$4,$5,$6,'2026-09-23','BANK_TRANSFER') RETURNING id",[id(),a,order,direction,type,amount]);
    const balance=async()=> (await q(`SELECT (SELECT sum(quantity*unit_price_minor) FROM preorder_lines WHERE preorder_id=$1) - coalesce(sum(CASE WHEN direction='PAYMENT' THEN amount_minor ELSE -amount_minor END),0) AS balance FROM payment_entries WHERE preorder_id=$1 AND voided_at IS NULL`,[order])).rows[0].balance;
    await t.test('allows overpayment and computes a negative balance',async()=>asUser(a,async()=>{
      await pay(30000);await pay(50000);await pay(30000);assert.equal(BigInt(await balance()),-10000n);
    }));
    await t.test('refund direction restores zero balance',async()=>asUser(a,async()=>{await pay(10000,'REFUND','REFUND');assert.equal(BigInt(await balance()),0n);}));
    await t.test('rejects zero/negative payments and mismatched refund type',async()=>{
      for(const amount of [0,-1])await denied(()=>asUser(a,()=>pay(amount)),'23514');
      await denied(()=>asUser(a,()=>pay(1,'REFUND','ADDITIONAL')),'23514');
    });
    await t.test('B cannot read or update A records; no identity sees zero rows',async()=>{
      await asUser(b,async()=>{assert.equal((await q('SELECT * FROM preorders')).rows.length,0);assert.equal((await q('UPDATE preorders SET notes=$1 WHERE id=$2 RETURNING id',['bad',order])).rows.length,0);});
      await asUser('',async()=>assert.equal((await q('SELECT * FROM preorders')).rows.length,0));
    });
    await t.test('blocks forged ownership and same-user order linked to another user seller',async()=>{
      await denied(()=>asUser(b,()=>q("INSERT INTO preorders(id,user_id,seller_id,currency,order_date,updated_at) VALUES($1,$2,$3,'MYR',current_date,now())",[id(),a,seller])),'42501');
      await denied(()=>asUser(b,()=>q("INSERT INTO preorders(id,user_id,seller_id,currency,order_date,updated_at) VALUES($1,$2,$3,'MYR',current_date,now())",[id(),b,seller])),'23503');
    });
    await t.test('runtime cannot read password hashes or refresh tokens',async()=>{
      await denied(()=>asUser(a,()=>q('SELECT password_hash FROM users')),'42501');
      await denied(()=>asUser(a,()=>q('SELECT * FROM auth_sessions')),'42501');
      await asUser(a,async()=>assert.equal((await q('SELECT id,display_name FROM users')).rows.length,1));
    });
    await t.test('transaction-local user context does not survive commit',async()=>{
      await db.exec('BEGIN; SET LOCAL ROLE preorder_app;');
      assert.equal((await q('SELECT * FROM preorders')).rows.length,0);await db.exec('COMMIT');
    });
    await t.test('idempotency uniqueness prevents a duplicate reservation',async()=>{
      const key=id(),operation=`POST:/preorders/${order}/payments`;
      const insert=()=>q('INSERT INTO idempotency_requests(id,user_id,operation,key,request_hash) VALUES($1,$2,$3,$4,$5)',[id(),a,operation,key,'hash']);
      await asUser(a,insert);await denied(()=>asUser(a,insert),'23505');
    });
    await t.test('financial history cannot be silently edited or deleted',async()=>{
      await denied(()=>asUser(a,()=>q('UPDATE payment_entries SET amount_minor=1 WHERE user_id=$1',[a])),'23514');
      await denied(()=>asUser(a,()=>q('DELETE FROM payment_entries WHERE user_id=$1',[a])),'42501');
      const payment=(await asUser(a,()=>q("SELECT id FROM payment_entries WHERE direction='PAYMENT' LIMIT 1"))).rows[0].id;
      await denied(()=>asUser(a,()=>q('UPDATE payment_entries SET voided_at=now() WHERE id=$1',[payment])),'23514');
      await asUser(a,()=>q("UPDATE payment_entries SET voided_at=now(),void_reason='Correction' WHERE id=$1",[payment]));
      await denied(()=>asUser(a,()=>q('UPDATE payment_entries SET voided_at=NULL,void_reason=NULL WHERE id=$1',[payment])),'23514');
    });
    await t.test('stock units are unique and SOLD requires an active sale',async()=>{
      const make=()=>q('INSERT INTO inventory_units(id,user_id,preorder_line_id,unit_number,acquisition_cost_minor,updated_at) VALUES($1,$2,$3,1,100000,now())',[id(),a,line]);
      await asUser(a,make);await denied(()=>asUser(a,make),'23505');
      await denied(()=>asUser(a,()=>q("UPDATE inventory_units SET ownership_status='SOLD' WHERE preorder_line_id=$1",[line])),'23514');
    });
    await t.test('attachment requires one private parent and allowed file type',async()=>{
      await denied(()=>asUser(a,()=>q("INSERT INTO attachments(id,user_id,storage_key,original_filename,mime_type,size_bytes) VALUES($1,$2,$3,'proof.pdf','application/pdf',100)",[id(),a,id()])),'23514');
      await denied(()=>asUser(a,()=>q("INSERT INTO attachments(id,user_id,storage_key,original_filename,mime_type,size_bytes,product_id) VALUES($1,$2,$3,'image.svg','image/svg+xml',100,$4)",[id(),a,id(),product])),'23514');
    });
    await t.test('migration replays on a clean second database',async()=>{
      const clean=new PGlite();try {for(const name of ['202609230001_initial','202609230002_guards'])await clean.exec(await fs.readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));assert.equal((await clean.query("SELECT count(*) FROM pg_tables WHERE schemaname='public'")).rows[0].count,19);}finally{await clean.close();}
    });
  } finally {await db.close();}
});

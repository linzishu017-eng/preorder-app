import { randomUUID } from 'node:crypto';
import { version } from './errors.mjs';
import { profile } from './auth.mjs';
import { update,audit } from './db.mjs';

const columns='id,email_normalized,display_name,default_currency,time_zone,date_format,version';
export async function editProfile(tx,user,id,body) {
  const row=await tx.one(`SELECT ${columns} FROM users WHERE id=$1 FOR UPDATE`,[user.id]);
  version(row,body.version);
  const map={displayName:'display_name',defaultCurrency:'default_currency',timeZone:'time_zone',dateFormat:'date_format'};
  const fields=Object.keys(body).filter(k=>k!=='version');
  const result=await tx.one(`UPDATE users SET ${fields.map((k,i)=>`${map[k]}=$${i+1}`).join(',')},updated_at=now(),version=version+1 WHERE id=$${fields.length+1} RETURNING ${columns}`,[...fields.map(k=>body[k]),user.id]);
  await audit(tx,user.id,'PROFILE_UPDATED');return profile(result);
}
const output=r=>({inAppReminders:r?.in_app_reminders??true,dueSoonDays:r?.due_soon_days??3,version:r?.version??1});
export async function preferences(tx,user) {return output(await tx.one('SELECT * FROM user_preferences WHERE user_id=$1',[user.id]));}
export async function editPreferences(tx,user,id,body) {
  await tx.query('INSERT INTO user_preferences(id,user_id,updated_at) VALUES($1,$2,now()) ON CONFLICT(user_id) DO NOTHING',[randomUUID(),user.id]);
  const row=await tx.one('SELECT * FROM user_preferences WHERE user_id=$1 FOR UPDATE',[user.id]);version(row,body.version);
  const data={};if(body.inAppReminders!==undefined)data.in_app_reminders=body.inAppReminders;if(body.dueSoonDays!==undefined)data.due_soon_days=body.dueSoonDays;
  const result=await update(tx,'user_preferences',row.id,user.id,data);await audit(tx,user.id,'PREFERENCES_UPDATED');return output(result);
}

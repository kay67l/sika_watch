// Notices when a phone stops reading MoMo texts. A quiet shop is not a broken phone, so the phone checks in by itself
import { invalid, iso, HOUR } from './util.js';
import { alertUser } from './alerts.js';

const problemOf = p => p.blocked_at ? { name: p.name, problem: 'permission', since: iso(p.blocked_at) }
  : Date.now() - p.seen_at > p.quiet_hours * HOUR ? { name: p.name, problem: 'silent', since: iso(p.seen_at) } : null;

async function tell(env, phone) {
  // Taken once, even if two checks run together
  if (!await env.DB.prepare('UPDATE phones SET told_at = ? WHERE session_id = ? AND told_at IS NULL RETURNING session_id').bind(Date.now(), phone.session_id).first()) return;
  await alertUser(env, phone.user_id, 'sms_stopped');
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin'").all();
  await Promise.all(results.map(u => alertUser(env, u.id, 'shop_sms_stopped')));
}
export const forget = (env, sessionId) => env.DB.prepare('DELETE FROM phones WHERE session_id = ?').bind(sessionId).run();

/** The phone's check-in, about every 15 minutes and at once when something changes. */
export async function checkIn(c, d, body) {
  if (typeof body.sms !== 'boolean' || typeof body.permission !== 'boolean') invalid('sms and permission must be true or false.');
  if (!d.sms || !body.sms) { await forget(c.env, d.session_id); return { ok: true }; }
  const now = Date.now(), blocked = body.permission ? null : now;
  // Android may delay an app that is not free of battery limits by a day
  const row = await c.env.DB.prepare(`INSERT INTO phones (session_id, user_id, shop_id, name, seen_at, quiet_hours, blocked_at) VALUES (?1,?2,?3,?4,?5,?6,?7)
    ON CONFLICT (session_id) DO UPDATE SET name = ?4, seen_at = ?5, quiet_hours = ?6, blocked_at = CASE WHEN ?7 IS NULL THEN NULL ELSE COALESCE(blocked_at, ?7) END, told_at = CASE WHEN ?7 IS NULL OR blocked_at IS NULL THEN NULL ELSE told_at END RETURNING *`)
    .bind(d.session_id, d.user_id, d.shop_id, d.name, now, body.exempt === true ? 3 : 26, blocked).first();
  // The same phone signed in again: its old session is no longer a problem
  await c.env.DB.prepare('DELETE FROM phones WHERE user_id = ? AND name = ? AND session_id <> ? AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.id = phones.session_id AND s.expires_at > ?)').bind(d.user_id, d.name, d.session_id, now).run();
  if (blocked && !row.told_at) c.later(tell(c.env, row));
  return { ok: true };
}
/** Runs every half hour. Nobody is woken at night, when many phones are switched off. */
export async function findSilent(env, now = new Date()) {
  await env.DB.prepare('DELETE FROM phones WHERE seen_at < ?').bind(Date.now() - 14 * 24 * HOUR).run();
  if (now.getUTCHours() < 9 || now.getUTCHours() >= 21) return;   // Ghana time is UTC
  const { results } = await env.DB.prepare('SELECT * FROM phones WHERE told_at IS NULL AND seen_at < ? - quiet_hours * ?').bind(Date.now(), HOUR).all();
  for (const p of results) await tell(env, p);
}
/** Only phones with a problem, by shop. */
export async function problems(env, shopId) {
  const { results } = await (shopId ? env.DB.prepare('SELECT * FROM phones WHERE shop_id = ?').bind(shopId) : env.DB.prepare('SELECT * FROM phones')).all();
  return results.map(p => ({ shop_id: p.shop_id, ...problemOf(p) })).filter(p => p.problem);
}

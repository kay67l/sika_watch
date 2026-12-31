import { b64u, sha, token } from './crypto.js';
import { ApiError, fail, invalid, audit, textOf, rate, iso, HOUR } from './util.js';
import { needPin } from './auth.js';

// What a lock screen may show: that something happened, never how much or who
const KINDS = {
  money_in: ['Money received', 'A new payment was recorded. Open Sika Watch to see it.'],
  money_out: ['Money went out', 'A payment left your wallet. Open Sika Watch to see it.'],
  payment_check: ['A customer says they paid', 'Open Sika Watch to confirm or reject it.'],
  cash_missing: ['Cash does not match', 'The cash counted is less than what was logged. Open Sika Watch.'],
  over_budget: ['You are over budget', "A category has passed its amount for today. Open Sika Watch to see which one."],
  sms_stopped: ['A phone stopped reading MoMo texts', 'New payments may be missing. Open Sika Watch on that phone to turn it back on.'],
  shop_sms_stopped: ["A shop's phone stopped reading MoMo texts", 'Open Sika Watch and look under Shops to see which one.'],
  report_ready: ["Today's report is ready", 'Open Sika Watch to read it.'],
  new_owner: ['Someone new can open your shop', 'A new owner account was set up for your shop. If you did not expect this, call AdwenWorks now.'],
  new_login: ['New sign-in to your account', 'If this was not you, open Security and sign out other devices now.']
};

export async function alertUser(env, userId, kind) {
  const [title, body] = KINDS[kind];
  await env.DB.prepare('INSERT INTO alerts (user_id, kind, title, body, at) VALUES (?,?,?,?,?)').bind(userId, kind, title, body, Date.now()).run();
  const { results } = await env.DB.prepare('SELECT id, endpoint FROM push_subs WHERE user_id = ?').bind(userId).all();
  await Promise.all(results.map(s => webPush(env, s).catch(e => console.error('push failed', e.message))));
}
/** Called by n8n when something happened in a shop. */
export async function shopEvent(c, body) {
  if (!KINDS[body.kind] || ['new_login', 'new_owner', 'sms_stopped', 'shop_sms_stopped'].includes(body.kind)) invalid('Unknown kind.');
  if (body.kind === 'payment_check') return { ok: true, owners: 0 };   // the apps have no screen for these any more
  const { results } = await c.env.DB.prepare("SELECT id FROM users WHERE shop_id = ? AND role = 'owner'").bind(String(body.shop_id ?? '')).all();
  c.later(Promise.all(results.map(u => alertUser(c.env, u.id, body.kind))));
  return { ok: true, owners: results.length };
}
export async function listAlerts(c, userId) {
  const after = Math.max(0, parseInt(c.url.searchParams.get('after') ?? '', 10) || 0);
  // The first call has no cursor: start from now instead of replaying old alerts on a new phone
  const q = c.url.searchParams.has('after')
    ? c.env.DB.prepare('SELECT id, kind, title, body, at FROM alerts WHERE user_id = ? AND id > ? ORDER BY id LIMIT 50').bind(userId, after)
    : c.env.DB.prepare('SELECT * FROM (SELECT id, kind, title, body, at FROM alerts WHERE user_id = ? ORDER BY id DESC LIMIT 20) ORDER BY id').bind(userId);
  const { results } = await q.all();
  return { alerts: results.map(a => ({ ...a, at: iso(a.at) })), cursor: results.at(-1)?.id ?? after };
}

// ---- Browser push. Sent without any content, so there is nothing for the push service to read; web/sw.js supplies the words.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*notify\.windows\.com)$/;
export async function subscribe(c, body) {
  let url; try { url = new URL(body.endpoint); } catch { invalid('Bad push address.'); }
  if (url.protocol !== 'https:' || url.port || !PUSH_HOSTS.test(url.hostname) || body.endpoint.length > 1000) invalid('Unknown push service.');
  await c.env.DB.prepare('INSERT INTO push_subs (id, user_id, session_id, kind, endpoint, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, session_id = excluded.session_id')
    .bind(token().slice(0, 16), c.session.user_id, c.session.id, 'web', url.href, Date.now()).run();
  return { ok: true };
}
export async function unsubscribe(c) {
  await c.env.DB.prepare('DELETE FROM push_subs WHERE user_id = ? AND endpoint = ?').bind(c.session.user_id, String(c.url.searchParams.get('endpoint'))).run();
  return { ok: true };
}
export function pushKey(c) {
  if (!c.env.VAPID_PRIVATE_JWK) return { key: null };
  const j = JSON.parse(c.env.VAPID_PRIVATE_JWK), un = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0));
  return { key: b64u(new Uint8Array([4, ...un(j.x), ...un(j.y)])) };
}
async function webPush(env, sub) {
  if (!env.VAPID_PRIVATE_JWK) return;
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK), enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const claims = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.PUSH_CONTACT });
  const jwt = claims + '.' + b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(claims)));
  const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'manual', headers: { TTL: '86400', Urgency: 'high', Authorization: `vapid t=${jwt}, k=${pushKey({ env }).key}` } });
  if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE id = ?').bind(sub.id).run();
}

// ---- The phone app's background token
export async function addDevice(c, body) {
  const s = c.session, name = textOf(body.name, 60, 'a device name'), sms = body.sms === true;
  if (s.client !== 'mobile') invalid('Only the phone app can do this.');
  if (sms) { if (s.user.role !== 'owner') fail(403, 'forbidden', 'Only the owner can turn on SMS reading.'); needPin(c); }
  const raw = token();
  await c.env.DB.prepare(`INSERT INTO devices (id, token_hash, session_id, user_id, shop_id, name, sms, created_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT (session_id) DO UPDATE SET token_hash = excluded.token_hash, name = excluded.name, sms = excluded.sms`)
    .bind(token().slice(0, 16), await sha(raw), s.id, s.user_id, s.user.shop_id, name, sms ? 1 : 0, Date.now()).run();
  if (sms) await audit(c, 'sms_reading_on', s.user, name);
  else await c.env.DB.prepare('DELETE FROM phones WHERE session_id = ?').bind(s.id).run();   // the owner turned it off, so silence is fine
  return { device_token: raw, sms };
}
export async function readDevice(c) {
  const raw = (c.req.headers.get('authorization') || '').match(/^Bearer ([\w-]{43})$/)?.[1];
  const d = raw && await c.env.DB.prepare('SELECT d.* FROM devices d JOIN sessions s ON s.id = d.session_id WHERE d.token_hash = ? AND s.expires_at > ?').bind(await sha(raw), Date.now()).first();
  if (!d) fail(401, 'unauthorized', 'This device is no longer signed in.');
  return d;
}
export async function receiveSms(c, d, body, callShop) {
  if (!d.sms) fail(403, 'forbidden', 'SMS reading is not turned on for this device.');
  await rate(c.env.DB, 'sms:' + d.id, 600, HOUR);
  const list = Array.isArray(body.messages) ? body.messages : [];
  if (!list.length || list.length > 20) invalid('Send 1 to 20 messages.');
  for (const m of list) if (!m || !/^[\w:.-]{1,100}$/.test(m.id ?? '') || typeof m.text !== 'string' || !m.text || m.text.length > 2000 || typeof m.from !== 'string' || m.from.length > 60) invalid('Bad message.');
  // The phone deletes a text once we say we have it, so that is only said after n8n saved it. While a text is on its way its time is
  // kept as a minus number: a second try at the same moment is told to wait, and one that got stuck is sent again after a minute
  const db = c.env.DB, now = Date.now(), fresh = [], accepted = [];
  for (const m of new Map(list.map(m => [m.id, m])).values()) {
    if (await db.prepare('INSERT INTO sms_seen (shop_id, id, at) VALUES (?1,?2,-?3) ON CONFLICT DO UPDATE SET at = -?3 WHERE at < 0 AND at > 60000 - ?3 RETURNING id').bind(d.shop_id, m.id, now).first()) fresh.push(m);
    else if ((await db.prepare('SELECT at FROM sms_seen WHERE shop_id = ? AND id = ?').bind(d.shop_id, m.id).first())?.at > 0) accepted.push(m.id);
  }
  const each = sql => db.batch(fresh.map(m => db.prepare(sql + ' WHERE shop_id = ? AND id = ?').bind(d.shop_id, m.id)));
  if (fresh.length) {
    const job = callShop(c, 'sms', { shop_id: d.shop_id, role: 'device', name: d.name },
      { messages: fresh.map(m => ({ from: m.from, text: m.text, received_at: Number(new Date(m.received_at)) || Date.now() })) })
      .then(() => each('UPDATE sms_seen SET at = -at'), async e => {
        await each('DELETE FROM sms_seen');
        // Never a 400: the phone would take it for a broken text and throw the payment away
        throw e instanceof ApiError && e.status >= 500 ? e : new ApiError(503, 'upstream', e.message);
      });
    c.later(job.catch(() => {}));   // carries on if the phone loses its connection
    await job;
  }
  accepted.push(...fresh.map(m => m.id));
  if (!accepted.length) fail(503, 'upstream', 'These are still being saved. Try again in a minute.');
  return { accepted };
}

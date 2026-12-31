import { hashPassword, hashPin, hashRecovery, humanCode, cleanCode, newTotpSecret, seal, unseal, sha, same, token, totpStep, totpUri } from './crypto.js';
import { fail, invalid, phoneOf, textOf, checkPassword, checkPin, rate, strike, clear, audit, iso, netOf, MIN, HOUR, DAY } from './util.js';
import { alertUser } from './alerts.js';

export const PIN_MS = 5 * MIN;
const LIMITS = { web: { idle: 10 * MIN, life: 12 * HOUR }, mobile: { idle: 15 * MIN, life: 30 * DAY } };
const COOKIE = '__Host-sika';
const wrongLogin = () => fail(401, 'invalid_login', 'The phone number or password is wrong.');
const cookie = (value, seconds) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;

// ---- Sessions
export async function readSession(c, allowIdle = false) {
  const bearer = (c.req.headers.get('authorization') || '').match(/^Bearer ([\w-]{43})$/)?.[1];
  const raw = bearer || (c.req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`))?.[1];
  if (!raw) fail(401, 'unauthorized', 'Sign in first.');
  const s = await c.env.DB.prepare(`SELECT s.id, s.client, s.device, s.last_seen, s.expires_at, s.pin_until, u.id AS user_id, u.phone, u.name, u.role, u.shop_id, u.shop_name
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).bind(await sha(raw)).first();
  const now = Date.now(), over = () => fail(401, 'session_expired', 'You were signed out. Sign in again.');
  // A web session only counts in the cookie and a phone session only in the header, so a stolen one can't be moved across
  if (!s || (s.client === 'web') === !!bearer) over();
  const idle = now - s.last_seen > LIMITS[s.client].idle;
  if (now > s.expires_at || (idle && s.client === 'web')) { await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(s.id).run(); over(); }
  if (idle && !allowIdle) fail(401, 'session_locked', 'Enter your PIN to continue.');
  if (!idle && now - s.last_seen > 20e3) await c.env.DB.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').bind(now, s.id).run();
  s.user = { id: s.user_id, phone: s.phone, name: s.name, role: s.role, shop_id: s.shop_id, shop_name: s.shop_name };
  return c.session = s;
}
const describe = (user, s) => ({
  expires_at: iso(s.expires_at), idle_seconds: LIMITS[s.client].idle / 1000, pin_until: s.pin_until > Date.now() ? iso(s.pin_until) : null,
  user: { name: user.name, role: user.role, phone: user.phone }, shop: user.shop_id ? { id: user.shop_id, name: user.shop_name } : null
});
async function openSession(c, user, client, device) {
  const raw = token(), now = Date.now(), s = { id: token().slice(0, 16), client, expires_at: now + LIMITS[client].life, pin_until: 0 };
  await c.env.DB.prepare('INSERT INTO sessions (id, token_hash, user_id, client, device, ip, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(s.id, await sha(raw), user.id, client, device, c.ip, now, now, s.expires_at).run();
  if (client === 'web') c.cookie = cookie(raw, LIMITS.web.life / 1000);
  return { ...(client === 'mobile' ? { token: raw } : {}), ...describe(user, s) };   // the web page never sees its token
}
export const me = async c => describe(c.session.user, c.session);
export async function logout(c, body) {
  // idle: the page signed itself out because nobody touched it. Its alerts carry on
  if (body.idle !== true) await c.env.DB.prepare('DELETE FROM push_subs WHERE session_id = ?').bind(c.session.id).run();
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM phones WHERE session_id = ?').bind(c.session.id), c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(c.session.id)]);
  c.cookie = cookie('', 0);
  return { ok: true };
}
export async function listSessions(c) {
  const { results } = await c.env.DB.prepare('SELECT id, client, device, created_at, last_seen FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen DESC').bind(c.session.user_id, Date.now()).all();
  // A web session that has been idle too long is already dead, it only has not been deleted yet
  return { sessions: results.filter(s => s.client !== 'web' || Date.now() - s.last_seen <= LIMITS.web.idle).map(s => ({ ...s, created_at: iso(s.created_at), last_seen: iso(s.last_seen), current: s.id === c.session.id })) };
}
export async function endSession(c, id) {
  const others = id === 'others', key = others ? c.session.id : id;
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND id ${others ? '<>' : '='} ?`).bind(c.session.user_id, key),
    c.env.DB.prepare(`DELETE FROM push_subs WHERE user_id = ? AND session_id ${others ? '<>' : '='} ?`).bind(c.session.user_id, key)
  ]);
  if (!others) await c.env.DB.prepare('DELETE FROM phones WHERE user_id = ? AND session_id = ?').bind(c.session.user_id, key).run();
  await audit(c, 'device_removed', c.session.user);
  return { ok: true };
}
export async function activity(c) {
  const { results } = await c.env.DB.prepare('SELECT at, event, detail, device FROM audit WHERE user_id = ? ORDER BY id DESC LIMIT 30').bind(c.session.user_id).all();
  return { events: results.map(e => ({ ...e, at: iso(e.at) })) };
}

// ---- PIN
export const needPin = c => { if (c.session.pin_until <= Date.now()) fail(403, 'pin_required', 'Enter your PIN to see this.'); };
export async function enterPin(c, body) {
  const s = c.session, key = 'pin:' + s.user_id;
  if (!/^\d{6}$/.test(body.pin ?? '')) invalid('The PIN is 6 digits.');
  const { left } = await strike(c.env.DB, key);
  const u = await c.env.DB.prepare('SELECT pin_hash FROM users WHERE id = ?').bind(s.user_id).first();
  if (!await same(u.pin_hash, await hashPin(c.env, s.phone, body.pin))) {
    if (left) fail(403, 'invalid_code', `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`, { tries_left: left });
    // Five wrong PINs: whoever holds this device has to pass the password and the second factor again
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(s.id).run();
    await audit(c, 'pin_locked', s.user);
    c.cookie = cookie('', 0);
    fail(401, 'session_expired', 'Too many wrong PINs. You were signed out.');
  }
  const until = Date.now() + PIN_MS;
  await clear(c.env.DB, key);
  // On the phone the PIN also renews the 30 days, so a phone in use (and its SMS reading) never drops out by itself
  const expires = s.client === 'mobile' ? Date.now() + LIMITS.mobile.life : s.expires_at;
  await c.env.DB.prepare('UPDATE sessions SET pin_until = ?, last_seen = ?, expires_at = ? WHERE id = ?').bind(until, Date.now(), expires, s.id).run();
  return { pin_until: iso(until) };
}

// ---- Password, then second factor
export async function login(c, body) {
  await rate(c.env.DB, 'login:' + netOf(c.ip), 30, 15 * MIN);
  const phone = phoneOf(body.phone);
  if (typeof body.password !== 'string' || !body.password || body.password.length > 200) wrongLogin();
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE phone = ?').bind(phone).first();
  // A place this person signed in from before has its own count, so a stranger typing wrong passwords elsewhere can't lock them out
  const known = await c.env.DB.prepare("SELECT 1 FROM audit WHERE user_id = ? AND ip = ? AND event IN ('signed_in', 'account_created', 'account_reset') AND at > ? LIMIT 1").bind(u?.id ?? '', c.ip, Date.now() - 90 * DAY).first();
  const key = 'pw:' + phone + (known ? '@' + netOf(c.ip) : '');
  await strike(c.env.DB, key);
  // An unknown number costs the same time and gets the same answers, so nobody can test who has an account
  const h = await hashPassword(c.env, body.password, u?.pw_salt ?? 'AAAAAAAAAAAAAAAAAAAAAA', u?.pw_iter);
  if (!u || !await same(h.hash, u.pw_hash)) { if (u) await audit(c, 'wrong_password', u); wrongLogin(); }
  await clear(c.env.DB, key);
  const challenge = token(), client = body.client === 'mobile' ? 'mobile' : 'web';
  const device = client === 'mobile' && body.device_name ? textOf(body.device_name, 60, 'a device name') : c.device;
  await c.env.DB.prepare('INSERT INTO challenges (token_hash, user_id, client, device, expires_at) VALUES (?,?,?,?,?)').bind(await sha(challenge), u.id, client, device, Date.now() + 5 * MIN).run();
  c.later(sweep(c.env.DB));
  return { challenge };
}
export async function secondFactor(c, body) {
  await rate(c.env.DB, 'login:' + netOf(c.ip), 30, 15 * MIN);
  const hash = await sha(String(body.challenge ?? ''));
  const ch = await c.env.DB.prepare('SELECT * FROM challenges WHERE token_hash = ? AND expires_at > ?').bind(hash, Date.now()).first();
  if (!ch) fail(401, 'session_expired', 'That took too long. Enter your password again.');
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(ch.user_id).first();
  if (!u) wrongLogin();
  const key = 'code:' + u.id, code = cleanCode(body.code);
  await strike(c.env.DB, key);
  let used = false;
  if (/^\d{6}$/.test(code)) {
    // totp_last only moves forward, so a code that was seen or phished can't be used a second time
    const step = await totpStep(await unseal(c.env, u.totp_enc), code);
    if (step) used = !!await c.env.DB.prepare('UPDATE users SET totp_last = ?1 WHERE id = ?2 AND totp_last < ?1 RETURNING id').bind(step, u.id).first();
  } else if (code.length === 12) {
    used = !!await c.env.DB.prepare('DELETE FROM recovery WHERE user_id = ? AND hash = ? RETURNING hash').bind(u.id, await hashRecovery(c.env, u.id, code)).first();
    if (used) await audit(c, 'recovery_code_used', u);
  }
  if (!used) { await audit(c, 'wrong_code', u); fail(401, 'invalid_code', 'That code is wrong or was already used. Wait for the next one.'); }
  // The challenge is spent here, once, even if two right answers arrive together
  if (!await c.env.DB.prepare('DELETE FROM challenges WHERE token_hash = ? RETURNING user_id').bind(hash).first()) fail(401, 'session_expired', 'Enter your password again.');
  await clear(c.env.DB, key);
  c.device = ch.device;
  await audit(c, 'signed_in', u);
  c.later(alertUser(c.env, u.id, 'new_login'));
  return { session: await openSession(c, u, ch.client, ch.device) };
}

// ---- Activation: a single-use code from Sika Watch (owners) or from the owner (staff). Also how a lost phone is reset.
export async function createCode(c, { phone, name, role, shop_id = null, shop_name = null }, by) {
  const had = await c.env.DB.prepare('SELECT role, shop_id FROM users WHERE phone = ?').bind(phone).first();
  if (had && (had.role !== role || had.shop_id !== shop_id)) fail(409, 'validation', 'That phone number already has another Sika Watch account.');
  const code = humanCode(12), expires_at = Date.now() + 3 * DAY;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM codes WHERE phone = ? AND role = ? AND shop_id IS ? AND used_at IS NULL').bind(phone, role, shop_id),
    c.env.DB.prepare('INSERT INTO codes (id, code_hash, phone, name, role, shop_id, shop_name, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(token().slice(0, 16), await sha(cleanCode(code)), phone, name, role, shop_id, shop_name, by, Date.now(), expires_at)
  ]);
  return { code, phone, name, role, expires_at: iso(expires_at), resets_existing: !!had };
}
/** The account this code resets, if there is one. A number that belongs to another shop or role is refused before the code is spent. */
async function noOther(db, code) {
  const had = await db.prepare('SELECT id, role, shop_id FROM users WHERE phone = ?').bind(code.phone).first();
  if (had && (had.role !== code.role || had.shop_id !== code.shop_id)) fail(409, 'validation', 'That phone number already has another Sika Watch account.');
  return had;
}
export async function firstAdmin(c, body) {
  await rate(c.env.DB, 'setup:' + netOf(c.ip), 10, HOUR);
  if (!c.env.SETUP_KEY || c.env.SETUP_KEY.length < 20 || !await same(c.env.SETUP_KEY, body.setup_key)) fail(403, 'forbidden', 'The setup key is wrong.');
  if (await c.env.DB.prepare("SELECT id FROM users WHERE role = 'admin'").first()) fail(403, 'forbidden', 'The admin account already exists.');
  return createCode(c, { phone: phoneOf(body.phone), name: textOf(body.name, 60, 'your name'), role: 'admin' }, 'setup');
}
export async function activate(c, body) {
  await rate(c.env.DB, 'activate:' + netOf(c.ip), 20, 15 * MIN);
  const phone = phoneOf(body.phone);
  checkPassword(body.password, phone); checkPin(body.pin, phone);
  const code = await c.env.DB.prepare('SELECT * FROM codes WHERE code_hash = ? AND phone = ? AND used_at IS NULL AND expires_at > ?').bind(await sha(cleanCode(body.code)), phone, Date.now()).first();
  if (!code) fail(403, 'invalid_code', 'That code does not work for this phone number. It may be used, too old, or replaced by a newer one. Use the newest code you were given.');
  await noOther(c.env.DB, code);
  const secret = newTotpSecret(), setup = token(), pw = await hashPassword(c.env, body.password);
  await c.env.DB.prepare('INSERT INTO setups (token_hash, code_id, pw_salt, pw_iter, pw_hash, pin_hash, totp_enc, expires_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(await sha(setup), code.id, pw.salt, pw.iter, pw.hash, await hashPin(c.env, phone, body.pin), await seal(c.env, secret), Date.now() + 20 * MIN).run();
  return { setup_token: setup, totp_uri: totpUri(secret, phone), totp_secret: secret };
}
export async function confirmActivation(c, body) {
  await rate(c.env.DB, 'activate:' + netOf(c.ip), 20, 15 * MIN);
  const hash = await sha(String(body.setup_token ?? '')), db = c.env.DB;
  const st = await db.prepare('SELECT * FROM setups WHERE token_hash = ? AND expires_at > ?').bind(hash, Date.now()).first();
  if (!st) fail(401, 'session_expired', 'That took too long. Start the activation again.');
  const step = await totpStep(await unseal(c.env, st.totp_enc), cleanCode(body.code));
  if (!step) fail(401, 'invalid_code', 'That code is wrong. Check that you scanned the newest QR code.');
  const now = await db.prepare('SELECT * FROM codes WHERE id = ?').bind(st.code_id).first();
  if (!now) fail(403, 'invalid_code', 'A newer setup code was made for you, so this one stopped working. Start again with the newest code.');
  const had = await noOther(db, now);
  const code = await db.prepare('UPDATE codes SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL AND expires_at > ?1 RETURNING *').bind(Date.now(), st.code_id).first();
  if (!code) fail(403, 'invalid_code', now.used_at ? 'That setup code was already used. If you did not use it, ask for a new one.' : 'That setup code is too old now. Ask for a new one.');
  const id = had?.id ?? token().slice(0, 16), recovery_codes = Array.from({ length: 8 }, () => humanCode(12));
  const hashes = await Promise.all(recovery_codes.map(r => hashRecovery(c.env, id, r)));
  await db.batch([
    db.prepare(`INSERT INTO users (id, phone, name, role, shop_id, shop_name, pw_salt, pw_iter, pw_hash, pin_hash, totp_enc, totp_last, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT (phone) DO UPDATE SET name = excluded.name, shop_name = excluded.shop_name, pw_salt = excluded.pw_salt, pw_iter = excluded.pw_iter, pw_hash = excluded.pw_hash,
      pin_hash = excluded.pin_hash, totp_enc = excluded.totp_enc, totp_last = excluded.totp_last`)
      .bind(id, code.phone, code.name, code.role, code.shop_id, code.shop_name, st.pw_salt, st.pw_iter, st.pw_hash, st.pin_hash, st.totp_enc, step, Date.now()),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),       // a reset throws out whoever was signed in
    db.prepare('DELETE FROM push_subs WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM challenges WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM recovery WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM setups WHERE code_id = ?').bind(code.id),
    db.prepare("DELETE FROM strikes WHERE key IN (?1,?2,?3,?4) OR key LIKE ?1 || '@%'").bind('pw:' + code.phone, 'code:' + id, 'pin:' + id, 'change:' + id),
    ...hashes.map(h => db.prepare('INSERT INTO recovery (user_id, hash) VALUES (?,?)').bind(id, h))
  ]);
  const user = { id, ...code, id: id };
  const client = body.client === 'mobile' ? 'mobile' : 'web';
  if (client === 'mobile' && body.device_name) c.device = textOf(body.device_name, 60, 'a device name');
  await audit(c, had ? 'account_reset' : 'account_created', user);
  if (!had && user.role === 'owner') {
    const { results } = await db.prepare("SELECT id FROM users WHERE shop_id = ? AND role = 'owner' AND id <> ?").bind(user.shop_id, id).all();
    c.later(Promise.all(results.map(o => alertUser(c.env, o.id, 'new_owner'))));
  }
  return { recovery_codes, session: await openSession(c, user, client, c.device), user };
}

/** Changes the password or the PIN. Needs the current password, even when the PIN was entered a moment ago. */
export async function changeSecrets(c, body) {
  const s = c.session, db = c.env.DB, key = 'change:' + s.user_id;
  if (body.new_password === undefined && body.new_pin === undefined) invalid('Nothing to change.');
  if (body.new_password !== undefined) checkPassword(body.new_password, s.phone);
  if (body.new_pin !== undefined) checkPin(body.new_pin, s.phone);
  if (typeof body.password !== 'string' || body.password.length > 200) invalid('Enter your current password.');
  await strike(db, key);
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(s.user_id).first();
  if (!await same((await hashPassword(c.env, body.password, u.pw_salt, u.pw_iter)).hash, u.pw_hash)) fail(403, 'invalid_login', 'The current password is wrong.');
  await clear(db, key);
  if (body.new_password !== undefined) { const p = await hashPassword(c.env, body.new_password); await db.prepare('UPDATE users SET pw_salt = ?, pw_iter = ?, pw_hash = ? WHERE id = ?').bind(p.salt, p.iter, p.hash, u.id).run(); }
  if (body.new_pin !== undefined) await db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').bind(await hashPin(c.env, s.phone, body.new_pin), u.id).run();
  await db.batch(['sessions WHERE user_id = ? AND id <> ?', 'push_subs WHERE user_id = ? AND session_id <> ?'].map(q => db.prepare('DELETE FROM ' + q).bind(u.id, s.id)));
  await audit(c, body.new_password !== undefined ? 'password_changed' : 'pin_changed', s.user);
  return { ok: true };
}

const sweep = db => {
  const now = Date.now();
  return db.batch([
    db.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(now), db.prepare('DELETE FROM setups WHERE expires_at < ?').bind(now),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now), db.prepare('DELETE FROM rate WHERE start < ?').bind(now - DAY),
    db.prepare('DELETE FROM strikes WHERE at < ?').bind(now - 7 * DAY), db.prepare('DELETE FROM audit WHERE at < ?').bind(now - 180 * DAY),
    db.prepare('DELETE FROM alerts WHERE at < ?').bind(now - 30 * DAY), db.prepare('DELETE FROM sms_seen WHERE abs(at) < ?').bind(now - 60 * DAY)
  ]);
};

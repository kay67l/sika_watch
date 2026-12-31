// Runs the API with a real D1 database (Wrangler's local one) against a pretend n8n and a pretend subscription service. No internet needed: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import worker from '../src/index.js';
import { findSilent } from '../src/phones.js';
import { totp } from '../src/crypto.js';
import { netOf } from '../src/util.js';

const dir = f => fileURLToPath(new URL(f, import.meta.url)), ORIGIN = 'https://app.test';
const calls = [], made = new Set(); let mf, db, env, n8n, down = false, refuse = null, slow = null, ipN = 1;
const SECRETS = { MASTER_KEY: 'm'.repeat(40), N8N_KEY: 'n8n-key-0123456789', HOOK_KEY: 'hook-key-0123456789-x', SETUP_KEY: 'setup-key-0123456789-x', PUSH_CONTACT: 'https://x.test', ALLOWED_ORIGINS: '' };

// The same answers as the live subscription service
const people = {}, tokens = {}; let subsDown = false;
async function subs(url, o) {
  const b = JSON.parse(o.body), name = url.split('/').pop(), say = (j, status = 200) => Response.json(j, { status });
  if (subsDown) throw new Error('unreachable');
  assert.equal(b.app, 'sika-watch'); assert.match(b.device, /^[0-9a-f]{16}$/);
  const answer = p => ({ price: 19759, currency: 'GHS', freeDays: p.freeDays ?? 0, start: p.start ?? '2026-01-01', howToPay: 'MoMo', whatsapp: '', online: false, name: p.name, phone: p.phone, until: p.blocked ? null : p.until, blocked: !!p.blocked });
  const open = p => { const t = crypto.randomUUID(); for (const k in tokens) if (tokens[k] === p) delete tokens[k]; tokens[t] = p; return say({ ...answer(p), token: t }); };
  if (name === 'join') { assert.match(b.phone, /^\d{9,15}$/); assert.match(b.key, /^[0-9a-f]{64}$/); return people[b.phone] ? say({ error: 'taken' }, 409) : open(people[b.phone] = { phone: b.phone, name: b.name, key: b.key, until: paidByDefault }); }
  if (name === 'login') return people[b.phone]?.key === b.key ? open(people[b.phone]) : say({ error: 'no_match' }, 401);
  const p = tokens[o.headers.authorization?.slice(7)]; if (!p) return say({ error: 'sign_in' }, 401);
  return name === 'check' ? say(answer(p)) : say({ error: 'no_online_payment' }, 400);
}
let legalText = readFileSync(dir('../../web/legal.json'), 'utf8');
let paidByDefault = '2099-01-01';

before(async () => {
  n8n = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d).on('end', () => {
    const a = JSON.parse(b); calls.push({ ...a, key: q.headers['x-sika-key'] }); r.setHeader('content-type', 'application/json');
    if (down) { r.statusCode = 500; return r.end('{"message":"secret inner error"}'); }
    if (refuse) return r.end(JSON.stringify({ ok: false, error: refuse }));
    if (slow) return slow.then(() => r.end('{"ok":true,"data":{}}'));
    if (a.action === 'new_shop') { const id = a.params.name.toLowerCase().replace(/ /g, '-'), existed = made.has(id); made.add(id); return r.end(JSON.stringify({ ok: true, data: { shop: { id, name: a.params.name }, existed } })); }
    if (a.action === 'month') return r.end(JSON.stringify({ ok: true, data: { month: a.params.month, not_spending: [], items: a.params.month === '2026-01' ? [] : [{ id: 'T1', date: '2026-12-01', time: '10:00', direction: 'in', kind: 'MoMo', amount: 50, fee: 0, party: '=1+1 (A) & B', reference: '', category: 'Sales' }] } }));
    r.end(JSON.stringify(a.action === 'shops' ? { ok: true, data: { shops: [{ id: 'ama', name: 'Ama Shop' }, { id: 'kofi', name: 'Kofi Shop' }] } } : { ok: true, data: { action: a.action, shop: a.shop_id } }));
  }); });
  await new Promise(ok => n8n.listen(0, '127.0.0.1', ok));
  mf = await getPlatformProxy({ configPath: dir('../wrangler.jsonc'), persist: false, envFiles: [] });
  db = mf.env.DB;
  env = { DB: db, ...SECRETS, N8N_URL: `http://127.0.0.1:${n8n.address().port}`, ASSETS: { fetch: async u => String(u).endsWith('/legal.json') ? new Response(legalText) : new Response('no', { status: 404 }) }, SUBS: { fetch: subs } };
  const sql = ['0001_init', '0002_phones', '0003_agreements'].map(f => readFileSync(dir(`../migrations/${f}.sql`), 'utf8')).join('\n').replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  await db.batch(sql.map(s => db.prepare(s)));
});
after(async () => { await mf.dispose(); n8n.close(); });

const waiting = [], send = (u, o) => worker.fetch(new Request(u, o), env, { waitUntil: p => waiting.push(p) });
async function api(method, path, { body, token, cookie, headers = {}, ip = '10.0.0.1' } = {}) {
  const r = await send(ORIGIN + '/api/v1' + path, { method, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    headers: { ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...(cookie ? { cookie } : {}), 'cf-connecting-ip': ip, ...headers } });
  const json = await r.json().catch(() => null);
  return { status: r.status, json, code: json?.error?.code, headers: r.headers, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const step = () => Math.floor(Date.now() / 30000), PIN = '492058', PW = 'mango river blue kite';
async function activate(code, phone, client = 'mobile') {
  const ip = `10.1.0.${ipN++}`, a = await api('POST', '/auth/activate', { body: { code, phone, password: PW, pin: PIN }, ip });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  const c = await api('POST', '/auth/activate/confirm', { body: { setup_token: a.json.setup_token, code: await totp(a.json.totp_secret, step()), client, device_name: client === 'mobile' ? 'Pixel' : undefined }, ip });
  assert.equal(c.status, 200, JSON.stringify(c.json));
  return { phone: c.json.session.user.phone, secret: a.json.totp_secret, token: c.json.session.token, cookie: c.cookie, recovery: c.json.recovery_codes, json: c.json };
}
const pin = (token, p = PIN) => api('POST', '/auth/pin', { token, body: { pin: p } });
async function signIn(u, { client = 'mobile', ip = `10.2.0.${ipN++}`, code } = {}) {
  const l = await api('POST', '/auth/login', { body: { phone: u.phone, password: PW, client, device_name: 'Phone 2' }, ip }); assert.equal(l.status, 200, JSON.stringify(l.json));
  await db.prepare('UPDATE users SET totp_last = 0 WHERE phone = ?').bind(u.phone).run();
  return api('POST', '/auth/2fa', { body: { challenge: l.json.challenge, code: code ?? await totp(u.secret, step()) }, ip });
}
const hook = send;
let admin, ama, kofi, esi;
const ownerCode = async (shop_id, phone, name) => (await api('POST', '/admin/codes', { token: admin.token, body: { shop_id, phone, name } })).json.code;

test('setup makes one admin only, and admins see no figures', async () => {
  assert.equal((await api('POST', '/setup', { body: { setup_key: 'wrong', phone: '0200000001', name: 'K' } })).status, 403);
  const s = await api('POST', '/setup', { body: { setup_key: SECRETS.SETUP_KEY, phone: '0200000001', name: 'K' } });
  admin = await activate(s.json.code, '+233200000001');
  assert.equal((await api('POST', '/setup', { body: { setup_key: SECRETS.SETUP_KEY, phone: '0200000002', name: 'Evil' } })).status, 403);
  for (const p of ['/summary', '/report', '/transactions', '/payment-checks']) assert.equal((await api('GET', p, { token: admin.token })).code, 'forbidden', p);
  assert.equal((await api('POST', '/admin/codes', { token: admin.token, body: { shop_id: 'ama', phone: '0241234567', name: 'Ama' } })).code, 'pin_required');
  await pin(admin.token);
});

test('activation: single use, tied to the phone number, strong secrets, Telegram switched off', async () => {
  const code = await ownerCode('ama', '024 123 4567', 'Ama'), good = { code, phone: '0241234567', password: PW, pin: PIN }, ip = '10.3.0.1';
  const bad = async o => (await api('POST', '/auth/activate', { body: { ...good, ...o }, ip })).code;
  assert.equal(await bad({ phone: '0249999999' }), 'invalid_code');
  for (const o of [{ password: 'short' }, { password: '1234567890123' }, { password: 'password123' }, { password: 'my 241234567 no' }, { pin: '123456' }, { pin: '111111' }, { pin: '12345' }, { pin: '234567' }]) assert.equal(await bad(o), 'validation', JSON.stringify(o));
  ama = await activate(code.toLowerCase(), '0241234567');
  assert.equal(ama.recovery.length, 8);
  assert.ok(calls.some(x => x.action === 'app_only' && x.shop_id === 'ama' && x.params.on === true));
  assert.equal(await bad({}), 'invalid_code', 'used code');
  kofi = await activate(await ownerCode('kofi', '0551234567', 'Kofi'), '0551234567');
});

test('the shop always comes from the session', async () => {
  const r = await api('GET', '/summary?shop_id=kofi', { token: ama.token, headers: { 'x-shop-id': 'kofi' } });
  assert.equal(r.json.shop, 'ama'); assert.equal(calls.at(-1).key, SECRETS.N8N_KEY);
  assert.equal((await api('POST', '/cash', { token: ama.token, body: { type: 'sale', item: 'x', amount: 5, shop_id: 'kofi', role: 'owner' } })).json.shop, 'ama');
  assert.equal(calls.at(-1).shop_id, 'ama'); assert.equal(calls.at(-1).params.shop_id, undefined);
});

test('sensitive requests need the PIN, and the PIN runs out', async () => {
  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const list = [['GET', '/report'], ['GET', '/summary?day=' + yest], ['GET', '/transactions?day=' + yest], ['GET', '/cash?day=' + yest], ['POST', '/ask', { text: 'sales?' }], ['POST', '/payment-checks/C1/confirm'], ['POST', '/staff', { name: 'A', phone: '0209999999' }], ['DELETE', '/auth/sessions/others'], ['POST', '/devices', { name: 'x', sms: true }]];
  for (const [m, p, body] of list) assert.equal((await api(m, p, { token: ama.token, body })).code, 'pin_required', m + p);
  assert.equal((await api('GET', '/summary', { token: ama.token })).status, 200, 'today is open');
  await pin(ama.token);
  for (const [m, p] of list.slice(0, 4)) assert.equal((await api(m, p, { token: ama.token })).status, 200, p);
  await db.prepare('UPDATE sessions SET pin_until = ? WHERE pin_until > 0').bind(Date.now() - 1).run();
  assert.equal((await api('GET', '/report', { token: ama.token })).code, 'pin_required');
});

test('wrong PINs: 5 at once still count as 5, then the session is gone and the PIN is locked', async () => {
  const s = (await signIn(ama)).json.session.token;
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => pin(s, '90317' + (i % 10))));
  assert.ok(rs.filter(r => r.code === 'invalid_code').length <= 4, 'at most 4 real guesses plus the one that locks');
  assert.equal((await api('GET', '/me', { token: s })).status, 401);
  assert.equal((await pin(ama.token)).code, 'locked', 'locked on every device, even with the right PIN');
  await db.prepare("DELETE FROM strikes WHERE key LIKE 'pin:%'").run();
  assert.equal((await pin(ama.token)).status, 200);
});

test('login: both factors, no hints about who has an account, lockout, no code replay', async () => {
  const l = (phone, password, ip) => api('POST', '/auth/login', { body: { phone, password }, ip });
  const a = await l('0551234567', 'nope nope nope', '10.4.0.1'), b = await l('0207777777', 'nope nope nope', '10.4.0.1');
  assert.deepEqual([a.status, a.json], [b.status, b.json]);
  for (let i = 0; i < 4; i++) { await l('0551234567', 'x' + i, '10.4.1.' + i); await l('0207777777', 'x' + i, '10.4.1.' + i); }
  assert.equal((await l('0551234567', PW, '10.4.2.1')).code, 'locked'); assert.equal((await l('0207777777', PW, '10.4.2.1')).code, 'locked');
  await db.prepare('DELETE FROM strikes').run();
  // the same authenticator code works once
  const c1 = (await l('0551234567', PW, '10.4.3.1')).json.challenge, c2 = (await l('0551234567', PW, '10.4.3.1')).json.challenge;
  await db.prepare('UPDATE users SET totp_last = 0 WHERE phone = ?').bind('+233551234567').run();
  const code = await totp(kofi.secret, step()), two = c => api('POST', '/auth/2fa', { body: { challenge: c, code }, ip: '10.4.3.1' });
  const both = await Promise.all([two(c1), two(c2)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 401]);
  assert.equal((await two('made-up')).status, 401);
  // guessing codes locks, and starting again with the password does not reset the count
  for (let i = 0; i < 5; i++) { const c = (await l('0551234567', PW, '10.4.4.' + i)).json.challenge; await api('POST', '/auth/2fa', { body: { challenge: c, code: '00000' + i }, ip: '10.4.4.' + i }); }
  assert.equal((await signIn(kofi)).code, 'locked');
  await db.prepare('DELETE FROM strikes').run();
  assert.equal((await signIn(kofi, { code: kofi.recovery[0] })).status, 200); assert.equal((await signIn(kofi, { code: kofi.recovery[0] })).code, 'invalid_code', 'a recovery code works once');
  assert.equal((await signIn(ama, { code: kofi.recovery[1] })).code, 'invalid_code', "someone else's recovery code");
  await db.prepare('DELETE FROM strikes').run();
});

test('one address can only try so often', async () => {
  let last; for (let i = 0; i < 31; i++) last = await api('POST', '/auth/login', { body: { phone: '02' + String(10000000 + i), password: 'x' }, ip: '10.9.9.9' });
  assert.equal(last.code, 'rate_limited');
});

test('web sessions: strict cookie, no token in the page, idle and life limits, not usable as a phone token', async () => {
  const r = await signIn(ama, { client: 'web' }), set = r.headers.get('set-cookie');
  assert.match(set, /^__Host-sika=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict/); assert.equal(r.json.session.token, undefined);
  const cookie = r.cookie;
  assert.equal((await api('GET', '/me', { cookie })).status, 200);
  assert.equal((await api('GET', '/me', { token: cookie.split('=')[1] })).status, 401);
  assert.equal((await api('GET', '/me', { cookie: '__Host-sika=' + ama.token })).status, 401);
  assert.equal((await api('POST', '/cash', { cookie, body: { type: 'sale', item: 'x', amount: 1 }, headers: { origin: 'https://evil.test' } })).status, 403, 'other sites are refused');
  assert.equal((await api('POST', '/cash', { cookie, headers: { 'content-type': 'text/plain' } })).status, 400, 'form posts are refused');
  await db.prepare("UPDATE sessions SET last_seen = ? WHERE client = 'web'").bind(Date.now() - 10 * 60e3 - 1).run();
  assert.equal((await api('GET', '/me', { cookie })).code, 'session_expired');
  assert.equal((await api('POST', '/auth/unlock', { cookie, body: { pin: PIN } })).status, 401, 'a web session does not come back with a PIN');
  const again = (await signIn(ama, { client: 'web' })).cookie;
  await db.prepare("UPDATE sessions SET expires_at = ? WHERE client = 'web'").bind(Date.now() - 1).run();
  assert.equal((await api('GET', '/me', { cookie: again })).code, 'session_expired');
});

test('phone sessions lock when idle and open with the PIN', async () => {
  const s = (await signIn(kofi)).json.session.token;
  await db.prepare('UPDATE sessions SET last_seen = ? ').bind(Date.now() - 15 * 60e3 - 1).run();
  assert.equal((await api('GET', '/summary', { token: s })).code, 'session_locked');
  assert.equal((await pin(s)).code, 'session_locked');
  assert.equal((await api('POST', '/auth/unlock', { token: s, body: { pin: '802461' } })).code, 'invalid_code');
  assert.equal((await api('GET', '/summary', { token: s })).code, 'session_locked');
  assert.equal((await api('POST', '/auth/unlock', { token: s, body: { pin: PIN } })).status, 200);
  assert.equal((await api('GET', '/summary', { token: s })).status, 200);
  assert.equal((await api('POST', '/auth/logout', { token: s })).status, 200); assert.equal((await api('GET', '/me', { token: s })).status, 401);
  await db.prepare('UPDATE sessions SET last_seen = ?').bind(Date.now()).run();
});

test('staff can only log cash, and only in their own shop', async () => {
  await pin(ama.token);
  const add = await api('POST', '/staff', { token: ama.token, body: { name: 'Esi', phone: '0261112222' } }); assert.equal(add.status, 200);
  assert.equal((await api('POST', '/staff', { token: ama.token, body: { name: 'Kofi', phone: '0551234567' } })).status, 409, "can't take over another shop's owner");
  assert.equal((await api('POST', '/staff', { token: ama.token, body: { name: 'Me', phone: '0241234567' } })).status, 409, "can't turn an owner into staff");
  esi = await activate(add.json.code, '0261112222'); await pin(esi.token);
  for (const [m, p, body] of [['GET', '/summary'], ['GET', '/transactions'], ['GET', '/report'], ['GET', '/payment-checks'], ['POST', '/payment-checks/C1/confirm'], ['POST', '/ask', { text: 'x' }], ['GET', '/staff'], ['POST', '/staff', { name: 'x', phone: '0200000009' }], ['POST', '/cash', { type: 'count', amount: 5 }], ['POST', '/devices', { name: 'x', sms: true }], ['GET', '/admin/shops'], ['POST', '/admin/codes', {}]])
    assert.equal((await api(m, p, { token: esi.token, body })).code, 'forbidden', m + p);
  assert.equal((await api('POST', '/cash', { token: esi.token, body: { type: 'sale', item: 'shirt', amount: 100 } })).status, 200);
  assert.deepEqual([calls.at(-1).role, calls.at(-1).actor], ['staff', 'Esi']);
  for (const amount of ['100', -5, 0, 1e9, 1.234, null]) assert.equal((await api('POST', '/cash', { token: esi.token, body: { type: 'sale', item: 'a', amount } })).code, 'validation', String(amount));
  await pin(kofi.token);
  const id = (await api('GET', '/staff', { token: ama.token })).json.staff[0].id;
  assert.equal((await api('DELETE', '/staff/' + id, { token: kofi.token })).status, 404, "another shop's staff");
  assert.equal((await api('DELETE', '/staff/' + id, { token: ama.token })).status, 200);
  assert.equal((await api('GET', '/me', { token: esi.token })).status, 401, 'removed staff are out at once');
});

test('budget: owner only, PIN to change it, clean names and amounts', async () => {
  const fresh = (await signIn(ama)).json.session.token, post = (body, token = ama.token) => api('POST', '/budget', { token, body });
  assert.equal((await api('GET', '/budget', { token: fresh })).json.action, 'budget');
  assert.equal((await post({ action: 'save', category: 'Rent', planned: 5 }, fresh)).code, 'pin_required');
  assert.equal((await api('POST', '/transactions/category', { token: fresh, body: { id: '1', category: 'Rent' } })).code, 'pin_required');
  await pin(ama.token);
  for (const b of [{ action: 'x', category: 'Rent' }, { action: 'save', category: '', planned: 1 }, { action: 'save', category: 'x'.repeat(41), planned: 1 }, { action: 'save', category: 'Rent', planned: -1 }, { action: 'save', category: 'Rent', planned: '5' }, { action: 'save', category: 'Rent' }, { action: 'save', category: 'Rent', planned: 1, type: 'x' }]) assert.equal((await post(b)).code, 'validation', JSON.stringify(b));
  assert.equal((await post({ action: 'save', category: ' Stock & supplies ', type: 'expense', planned: 12.5, shop_id: 'kofi' })).status, 200);
  assert.deepEqual([calls.at(-1).shop_id, calls.at(-1).action, calls.at(-1).params], ['ama', 'budget_save', { category: 'Stock & supplies', type: 'expense', planned: 12.5 }]);
  await post({ action: 'delete', category: 'Rent' }); assert.deepEqual([calls.at(-1).action, calls.at(-1).params], ['budget_delete', { category: 'Rent' }]);
  assert.equal((await api('POST', '/transactions/category', { token: ama.token, body: { id: '' , category: 'Rent' } })).code, 'validation');
  await api('POST', '/transactions/category', { token: ama.token, body: { id: 'APP 1/2', category: 'Rent' } }); assert.deepEqual([calls.at(-1).action, calls.at(-1).params], ['tx_category', { id: 'APP 1/2', category: 'Rent' }]);
  assert.equal((await api('POST', '/hooks/event', { body: { shop_id: 'ama', kind: 'payment_check' }, headers: { 'x-sika-hook': SECRETS.HOOK_KEY } })).json.owners, 0);
});

test('devices: a background token reads alerts and sends SMS, nothing else', async () => {
  await pin(kofi.token);
  const d = (await api('POST', '/devices', { token: kofi.token, body: { name: 'Shop phone', sms: true } })).json.device_token;
  for (const p of ['/me', '/summary', '/transactions']) assert.equal((await api('GET', p, { token: d })).status, 401, p);
  assert.equal((await api('GET', '/alerts', { token: kofi.token })).status, 401);
  const send = m => api('POST', '/sms', { token: d, body: { messages: m } }), m = { id: 'sms-1', from: 'MobileMoney', text: 'Payment received', received_at: '2026-12-30T10:00:00Z' };
  const n = calls.length; down = true; assert.equal((await send([m])).code, 'upstream'); down = false;
  assert.deepEqual((await send([m])).json.accepted, ['sms-1'], 'a failed one can be sent again');
  await send([m]); assert.equal(calls.length, n + 2, 'a repeat is not passed on'); assert.equal(calls.at(-1).shop_id, 'kofi');
  await hook(ORIGIN + '/api/v1/hooks/event', { method: 'POST', headers: { 'content-type': 'application/json', 'x-sika-hook': SECRETS.HOOK_KEY }, body: '{"shop_id":"kofi","kind":"money_in"}' });
  await new Promise(r => setTimeout(r, 100));
  const al = (await api('GET', '/alerts?after=0', { token: d })).json; assert.equal(al.alerts.at(-1).kind, 'money_in'); assert.ok(!/\d/.test(al.alerts.at(-1).body)); assert.ok(al.alerts.some(a => a.kind === 'new_login'));
  assert.equal((await api('POST', '/hooks/event', { body: { shop_id: 'kofi', kind: 'money_in' }, headers: { 'x-sika-hook': 'guess' } })).status, 401);
  await api('POST', '/auth/logout', { token: kofi.token }); assert.equal((await api('GET', '/alerts', { token: d })).status, 401, 'dies with its session');
});

test('cash fixes and records: the owner only, with the PIN', async () => {
  const fresh = (await signIn(ama)).json.session.token, cash = (body, token = ama.token) => api('POST', '/cash', { token, body }), file = (q, token = ama.token) => send(ORIGIN + '/api/v1/records?' + q, { headers: { authorization: 'Bearer ' + token } });
  const fix = { type: 'fix', request_id: 'fix-12345', id: 'APP-1', day: '2026-12-30', item: 'shirt', amount: 80 };
  assert.equal((await cash(fix, fresh)).code, 'pin_required');
  await pin(ama.token); assert.equal((await cash(fix)).status, 200); assert.deepEqual([calls.at(-1).action, calls.at(-1).params], ['cash_fix', { id: 'APP-1', day: '2026-12-30', item: 'shirt', amount: 80 }]);
  for (const b of [{ amount: 0 }, { amount: -1 }, { id: '' }, { item: ' ' }, { day: '30/12' }]) assert.equal((await cash({ ...fix, ...b })).code, 'validation', JSON.stringify(b));
  await cash({ type: 'remove', request_id: 'fix-12346', id: 'APP-1', day: '2026-12-30' }); assert.deepEqual([calls.at(-1).action, calls.at(-1).params], ['cash_remove', { id: 'APP-1', day: '2026-12-30' }]);
  const code = async r => (await r.json()).error.code; assert.equal(await code(await file('month=2026-12&format=pdf', fresh)), 'pin_required');
  for (const q of ['month=2026-13&format=pdf', 'month=2026-12&format=doc', 'format=pdf', 'month=2099-01&format=pdf']) assert.equal(await code(await file(q)), 'validation', q);
  assert.equal(await code(await file('month=2026-01&format=pdf')), 'not_found');
  for (const [f, type, head] of [['pdf', 'application/pdf', '%PDF-1.4'], ['xlsx', 'spreadsheetml', 'PK\x03\x04']]) {
    const r = await file('month=2026-12&format=' + f); assert.equal(r.status, 200); assert.ok(r.headers.get('content-type').includes(type)); assert.ok(r.headers.get('content-disposition').includes(`filename="sika-watch-ama-shop-2026-12.${f}"`)); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.ok(Buffer.from(await r.arrayBuffer()).toString('latin1').startsWith(head));
  }
  const ev = (await db.prepare('SELECT event FROM audit').all()).results.map(e => e.event); for (const e of ['sale_corrected', 'sale_removed', 'records_downloaded', 'payment_moved']) assert.ok(ev.includes(e), e);
});

test('a phone that stops reading texts is reported once, a quiet or signed-out one never', async () => {
  const u = (await signIn(ama)).json.session.token; await pin(u); await pin(ama.token);
  const d = (await api('POST', '/devices', { token: u, body: { name: 'Till phone', sms: true } })).json.device_token, say = b => api('POST', '/devices/status', { token: d, body: { sms: true, permission: true, exempt: true, waiting: 0, version_code: 5, ...b } });
  const told = async kind => { await Promise.all(waiting); return (await db.prepare('SELECT COUNT(*) AS n FROM alerts WHERE kind = ?').bind(kind).first()).n; }, shown = async () => (await api('GET', '/summary', { token: ama.token })).json.phones.map(p => p.problem);
  const noon = new Date('2026-12-31T12:00:00Z'), ago = h => db.prepare('UPDATE phones SET seen_at = ?').bind(Date.now() - h * 36e5).run();
  assert.equal((await api('POST', '/devices/status', { token: u, body: {} })).status, 401); assert.equal((await say({ permission: 'yes' })).code, 'validation');
  assert.deepEqual((await say()).json, { ok: true }); assert.deepEqual(await shown(), []); assert.equal(await told('sms_stopped'), 0);
  await say({ permission: false }); await say({ permission: false }); assert.equal(await told('sms_stopped'), 1); assert.equal(await told('shop_sms_stopped'), 1); assert.deepEqual(await shown(), ['permission']);
  await pin(admin.token); assert.equal((await api('GET', '/admin/shops', { token: admin.token })).json.shops.find(s => s.id === 'ama').phones[0].name, 'Till phone');
  await say(); assert.deepEqual(await shown(), []); await ago(2); await findSilent(env, noon); assert.equal(await told('sms_stopped'), 1);
  await ago(4); await findSilent(env, new Date('2026-12-31T23:00:00Z')); assert.equal(await told('sms_stopped'), 1, 'not at night');
  await findSilent(env, noon); await findSilent(env, noon); assert.equal(await told('sms_stopped'), 2); assert.deepEqual(await shown(), ['silent']);
  await say({ exempt: false }); await ago(20); await findSilent(env, noon); assert.equal(await told('sms_stopped'), 2, 'Android may delay it for a day'); await ago(27); await findSilent(env, noon); assert.equal(await told('sms_stopped'), 3);
  await say(); await api('POST', '/auth/logout', { token: u }); await ago(50); await findSilent(env, noon); assert.equal(await told('sms_stopped'), 3, 'signed out on purpose');
  assert.equal((await api('POST', '/hooks/event', { body: { shop_id: 'ama', kind: 'sms_stopped' }, headers: { 'x-sika-hook': SECRETS.HOOK_KEY } })).code, 'validation');
});

test('push only goes to real push services', async () => {
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.test/x', 'https://fcm.googleapis.com.evil.test/x', 'https://127.0.0.1/', 'nope']) assert.equal((await api('POST', '/push/subscribe', { token: ama.token, body: { endpoint } })).code, 'validation', endpoint);
  assert.equal((await api('POST', '/push/subscribe', { token: ama.token, body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' } })).status, 200);
});

test('browser alerts outlive an idle sign-out, not a real one', async () => {
  const left = async () => (await db.prepare("SELECT COUNT(*) AS n FROM push_subs WHERE endpoint LIKE '%/idle'").first()).n;
  for (const [idle, n] of [[true, 1], [false, 0]]) {
    const { token } = (await signIn(ama)).json.session;
    await api('POST', '/push/subscribe', { token, body: { endpoint: 'https://fcm.googleapis.com/fcm/send/idle' } });
    await api('POST', '/auth/logout', { token, body: { idle } }); assert.equal(await left(), n);
  }
});

test('changing the password needs the old one and signs the others out', async () => {
  const other = (await signIn(ama)).json.session.token;
  assert.equal((await api('POST', '/auth/change', { token: ama.token, body: { password: 'wrong', new_pin: '730184' } })).code, 'invalid_login');
  assert.equal((await api('POST', '/auth/change', { token: ama.token, body: { password: PW, new_pin: '730184' } })).status, 200);
  assert.equal((await api('GET', '/me', { token: other })).status, 401); assert.equal((await pin(ama.token, '730184')).status, 200);
});

test('a reset code replaces everything and throws out whoever was signed in', async () => {
  await pin(admin.token);
  const u = await activate(await ownerCode('ama', '0241234567', 'Ama'), '0241234567');
  assert.equal((await api('GET', '/me', { token: ama.token })).status, 401); assert.equal((await api('GET', '/me', { token: u.token })).status, 200);
  assert.equal((await signIn(u, { code: ama.recovery[2] })).code, 'invalid_code', 'old recovery codes are dead');
  ama = u;
});

test('subscription: shops appear in the manager, unpaid closes the figures, a fault never locks out a paid shop', async () => {
  assert.ok(people['233241234567'].name === 'Ama Shop (Ama)' && people['233551234567']);
  assert.equal(Object.keys(people).length, 2, 'staff and admins are not customers');
  await pin(ama.token);
  const p = people['233241234567'], get = path => api('GET', path, { token: ama.token }), fresh = () => get('/subscription?refresh=1'), day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  p.until = day(0); assert.equal((await fresh()).json.active, true, 'the last day counts'); assert.equal((await fresh()).json.price, 197.59);
  p.until = day(-1); assert.equal((await fresh()).json.active, false);
  for (const x of ['/summary', '/report', '/transactions', '/cash', '/payment-checks']) assert.equal((await get(x)).code, 'subscription_required', x);
  assert.equal((await get('/me')).status, 200, 'can still sign in and pay'); assert.equal((await api('POST', '/subscription/pay', { token: ama.token, body: { months: 1 } })).code, 'validation');
  p.until = null; assert.equal((await fresh()).json.active, false, 'no free days');
  p.until = day(30); await db.prepare('UPDATE subs SET asked = asked - 21000').run(); assert.equal((await get('/summary')).status, 200, 'opens soon after payment');
  p.blocked = true; assert.equal((await fresh()).json.active, false); p.blocked = false; await fresh();
  subsDown = true; await db.prepare('UPDATE subs SET asked = 0').run(); assert.equal((await get('/summary')).status, 200); subsDown = false;
  for (const k in tokens) delete tokens[k]; assert.equal((await fresh()).json.active, true, 'signs in again by itself');
  p.key = 'someone else'; for (const k in tokens) delete tokens[k]; assert.equal((await fresh()).json.active, false, 'an account made outside does not give free use');
  delete people['233241234567']; paidByDefault = null; assert.equal((await fresh()).json.active, false); people['233241234567'].until = '2099-01-01'; await fresh();
});

test('7 free days: open without paying, says so, closes afterwards, opens again when paid', async () => {
  await pin(ama.token);
  const p = people['233241234567'], was = { ...p }, day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), get = async x => (await api('GET', x, { token: ama.token })), sub = async () => (await get('/subscription?refresh=1')).json;
  Object.assign(p, { freeDays: 7, start: day(0), until: null });   // a shop that joined today and never paid
  let s = await sub(); assert.deepEqual([s.active, s.free, s.until], [true, true, day(7)]); assert.equal((await get('/summary')).status, 200);
  p.start = day(-7); s = await sub(); assert.deepEqual([s.active, s.free], [true, true], 'the 7th day after joining is the last one');
  p.start = day(-8); s = await sub(); assert.deepEqual([s.active, s.free], [false, true]);
  const shut = await get('/summary'); assert.equal(shut.code, 'subscription_required'); assert.match(shut.json.error.message, /free days have ended/);
  assert.equal((await get('/me')).status, 200); assert.equal((await get('/budget')).code, 'subscription_required');
  p.until = day(30); s = await sub(); assert.deepEqual([s.active, s.free, s.until], [true, false, day(30)]); assert.equal((await get('/summary')).status, 200);
  Object.assign(p, was, { freeDays: 0, start: undefined }); await sub();
});

test('the admin adds a shop, and pressing again never opens it to someone else', async () => {
  const add = (body, token = admin.token) => api('POST', '/admin/shops', { token, body: { name: 'Efua Fabrics', owner_name: 'Efua', phone: '0277000001', ...body } }), n = () => calls.filter(x => x.action === 'new_shop').length;
  const locked = (await signIn({ ...admin, phone: '+233200000001' })).json.session.token; assert.equal((await add({}, locked)).code, 'pin_required');
  await pin(admin.token); await pin(ama.token);
  assert.equal((await add({}, ama.token)).code, 'forbidden');
  for (const b of [{ name: ' ' }, { owner_name: '' }, { phone: '12' }]) assert.equal((await add(b)).code, 'validation');
  assert.equal((await add({ phone: '0241234567' })).status, 409, 'a number that is taken is refused before anything is made'); assert.equal(n(), 0);
  const a = await add({}); assert.equal(a.status, 200, JSON.stringify(a.json)); assert.equal(a.json.existed, false); assert.ok(a.json.code); assert.equal(a.json.sms_token, undefined);
  const p = calls.at(-1); assert.equal(p.role, 'admin'); assert.match(p.params.sms_token, /^[A-Za-z0-9]{28,32}$/); assert.match(p.params.join_code, /^[A-Z0-9]{12}$/);
  const again = await add({}); assert.equal(again.json.existed, true); assert.notEqual(again.json.code, a.json.code);
  assert.equal((await add({ phone: '0277000002' })).status, 409, 'the code went to someone else');
  const efua = await activate(again.json.code, '0277000001'); assert.equal(efua.json.session.shop.id, 'efua-fabrics');
  assert.equal((await add({ phone: '0277000003' })).status, 409, 'it has an owner');
  down = true; const d = await add({ name: 'Yaw Phones', phone: '0277000004' }); down = false; assert.equal(d.code, 'upstream'); assert.match(d.json.error.message, /not be added twice/);
});

test('a payment text is never lost: every refusal is one the phone tries again', async () => {
  await pin(ama.token);
  const d = (await api('POST', '/devices', { token: ama.token, body: { name: 'Till', sms: true } })).json.device_token;
  const send = (...ids) => api('POST', '/sms', { token: d, body: { messages: ids.map(id => ({ id, from: 'MobileMoney', text: 'Payment received', received_at: '2026-12-30T10:00:00Z' })) } });
  // The phone app throws a text away after a 400, so n8n's own refusals must not come through as one
  for (const code of ['paused', 'not_ready', 'validation', 'not_found']) { refuse = { code, message: 'No.' }; assert.equal((await send('keep-1')).status, 503, code); }
  refuse = null; assert.deepEqual((await send('keep-1')).json.accepted, ['keep-1']);
  // A second try while the first is still being saved must not hear "we have it"
  let go; slow = new Promise(ok => { go = ok; }); const n = calls.length, first = send('keep-2');
  while (calls.length === n) await new Promise(r => setTimeout(r, 5));
  assert.equal((await send('keep-2')).status, 503); assert.deepEqual((await send('keep-1', 'keep-2')).json.accepted, ['keep-1'], 'only what is saved'); go();
  assert.deepEqual((await first).json.accepted, ['keep-2']); slow = null;
  assert.deepEqual((await send('keep-2')).json.accepted, ['keep-2']); assert.equal(calls.length, n + 1);
  // One that got stuck half way is sent again
  await db.prepare('INSERT INTO sms_seen (shop_id, id, at) VALUES (?,?,?)').bind('ama', 'keep-3', -(Date.now() - 61e3)).run();
  assert.deepEqual((await send('keep-3', 'keep-3')).json.accepted, ['keep-3']); assert.equal(calls.length, n + 2); assert.equal(calls.at(-1).params.messages.length, 1);
});

test('setup codes: clear words when one was replaced, and one shop never cancels another shop\'s code', async () => {
  await pin(admin.token); await pin(ama.token);
  const phone = '0277000010', ip = '10.5.0.1', start = code => api('POST', '/auth/activate', { body: { code, phone, password: PW, pin: PIN }, ip });
  const finish = async a => api('POST', '/auth/activate/confirm', { body: { setup_token: a.json.setup_token, code: await totp(a.json.totp_secret, step()), client: 'mobile' }, ip });
  const one = await ownerCode('ama', phone, 'Abena'), a = await start(one), two = await ownerCode('ama', phone, 'Abena');
  const old = await finish(a); assert.equal(old.code, 'invalid_code'); assert.match(old.json.error.message, /newer setup code/);
  assert.match((await start(one)).json.error.message, /newest code/);
  // Another shop's owner adds the same number as staff: the first code still works, and theirs is refused before it is used up
  await pin(kofi.token = (await signIn(kofi)).json.session.token);
  const staff = (await api('POST', '/staff', { token: kofi.token, body: { name: 'Abena', phone } })).json.code, b = await start(staff);
  const done = await finish(await start(two)); assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal((await finish(b)).status, 409); assert.equal((await start(staff)).status, 409);
  assert.ok((await db.prepare('SELECT code_hash FROM codes WHERE role = ? AND phone = ? AND used_at IS NULL').bind('staff', '+233277000010').first()));
  // The owner who was already there is told, and a removed person can't come back with a code they still had
  await Promise.all(waiting); assert.ok(await db.prepare("SELECT 1 FROM alerts a JOIN users u ON u.id = a.user_id WHERE a.kind = 'new_owner' AND u.phone = '+233241234567'").first());
  const three = await ownerCode('ama', phone, 'Abena'), id = (await db.prepare("SELECT id FROM users WHERE phone = '+233277000010'").first()).id;
  assert.equal((await api('DELETE', '/admin/users/' + id, { token: admin.token })).status, 200); assert.equal((await start(three)).code, 'invalid_code');
});

test('a stranger typing wrong passwords does not lock the owner out of the place they always use', async () => {
  const l = (password, ip) => api('POST', '/auth/login', { body: { phone: kofi.phone, password }, ip }), home = '10.6.0.1';
  assert.equal((await signIn(kofi, { ip: home })).status, 200);
  for (let i = 0; i < 5; i++) await l('wrong' + i, '10.6.1.' + i);
  assert.equal((await l(PW, '10.6.2.1')).code, 'locked'); assert.equal((await l(PW, home)).status, 200);
  for (let i = 0; i < 5; i++) await l('wrong' + i, home); assert.equal((await l(PW, home)).code, 'locked', 'and still only five tries there');
  await db.prepare('DELETE FROM strikes').run();
  assert.deepEqual(['1.2.3.4', '2001:db8:0:1:aaaa:bbbb:cccc:dddd', '2001:DB8::1:0:0:0:9', '::1'].map(netOf), ['1.2.3.4', '2001:db8:0:1::', '2001:db8:0:1::', '0:0:0:0::']);
});

test('one account cannot use up everyone\'s n8n runs', async () => {
  const id = (await db.prepare('SELECT id FROM users WHERE phone = ?').bind('+233241234567').first()).id;
  await db.prepare('INSERT INTO rate (key, start, n) VALUES (?1, ?2, 600) ON CONFLICT (key) DO UPDATE SET n = 600, start = ?2').bind('n8n:' + id, Date.now()).run();
  const n = calls.length; assert.equal((await api('GET', '/summary', { token: ama.token })).code, 'rate_limited'); assert.equal(calls.length, n);
  await db.prepare("DELETE FROM rate WHERE key LIKE 'n8n:%'").run();
});

test('the agreement: owners only, one record for each version, kept after the account is gone', async () => {
  await pin(admin.token); const c = await api('POST', '/admin/codes', { token: admin.token, body: { shop_id: 'kofi', phone: '0249990001', name: 'Yaa' } }); assert.equal(c.status, 200, JSON.stringify(c.json));
  const o = await activate(c.json.code, '0249990001'), me = async t => (await api('GET', '/me', { token: t })).json.agreement;
  const words = (await api('GET', '/legal')).json; assert.ok(words.privacy.sections.length && words.agreement.sections.length);
  assert.deepEqual(await me(o.token), { needed: true, version: words.version, agreed_at: null });
  const say = (body, token = o.token) => api('POST', '/agreement', { token, body });
  assert.equal((await say({ version: words.version })).status, 400); assert.equal((await say({ version: words.version, agreed: 'yes' })).status, 400);
  assert.equal((await say({ version: 'old', agreed: true })).status, 409); assert.equal((await say({ version: words.version, agreed: true }, 'nobody')).status, 401);
  assert.equal((await me(o.token)).needed, true);
  const both = await Promise.all([1, 2].map(() => say({ version: words.version, agreed: true }))); assert.deepEqual(both.map(r => r.status), [200, 200]);
  assert.equal((await me(o.token)).needed, false);
  const rows = async () => (await db.prepare("SELECT * FROM agreements WHERE phone = '+233249990001' ORDER BY id").all()).results, [row, more] = await rows();
  assert.equal(more, undefined); assert.equal(row.name, 'Yaa'); assert.equal(row.phone, '+233249990001'); assert.equal(row.version, words.version); assert.ok(Math.abs(Date.now() - row.at) < 60000 && row.text_hash && row.ip && row.device);
  // New wording under a new version asks again, and the first record stays
  const was = legalText; legalText = JSON.stringify({ ...words, version: 'next' });
  try { assert.equal((await me(o.token)).needed, true); assert.equal((await say({ version: 'next', agreed: true })).status, 200); } finally { legalText = was; }
  assert.equal((await me(admin.token)).needed, false); assert.equal((await say({ version: words.version, agreed: true }, admin.token)).status, 403);
  await db.prepare("DELETE FROM users WHERE phone = '+233249990001'").run(); assert.equal((await rows()).length, 2);
});

test('nothing readable in the database, and no inner errors in answers', async () => {
  const dump = JSON.stringify(await Promise.all(['users', 'sessions', 'recovery', 'codes', 'devices', 'setups', 'challenges'].map(async t => (await db.prepare('SELECT * FROM ' + t).all()).results)));
  for (const s of [PW, PIN, ama.secret, ama.token, ...ama.recovery]) assert.ok(!dump.includes(s) && !dump.includes(s.replace(/-/g, '')), 'found a secret in the database');
  down = true; const r = await api('GET', '/summary', { token: ama.token }); down = false;
  assert.equal(r.status, 502); assert.ok(!JSON.stringify(r.json).includes('inner')); assert.equal(r.headers.get('cache-control'), 'no-store');
  for (const p of ['/nope', '/auth/sessions/a%2f..', '/admin/users/x/y']) assert.equal((await api('GET', p)).status, 404);
  assert.equal((await api('GET', '/app/version')).json.version_code, 0);
});

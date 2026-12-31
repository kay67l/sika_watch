// Sika Watch API: accounts, sessions and the door to each shop's records in n8n. The routes are described in API.md.
import { ApiError, fail, invalid, audit } from './util.js';
import { same } from './crypto.js';
import * as A from './auth.js';
import * as S from './shop.js';
import * as P from './alerts.js';
import * as D from './phones.js';
import * as B from './subscription.js';
import * as L from './legal.js';

// [method, path, who, handler]. who: open = nobody signed in, user = signed in, idle = signed in but may be locked,
// paid = signed in and the shop's subscription is running
const ROUTES = [
  ['POST', '/setup', 'open', A.firstAdmin],
  ['POST', '/auth/activate', 'open', A.activate],
  ['POST', '/auth/activate/confirm', 'open', async (c, b) => {
    const { user, ...out } = await A.confirmActivation(c, b);
    // From the moment an owner has the app, Telegram stops showing that shop's figures
    if (user.role === 'owner') { await B.follow(c.env, user); c.later(B.subscription(c.env, user.shop_id, true)); }
    if (user.role === 'owner') await S.callShop(c, 'app_only', user, { on: true }).catch(() => audit(c, 'telegram_still_on', user));
    return out;
  }],
  ['POST', '/auth/login', 'open', A.login],
  ['POST', '/auth/2fa', 'open', A.secondFactor],
  ['POST', '/auth/logout', 'idle', A.logout],
  ['POST', '/auth/unlock', 'idle', A.enterPin],
  ['POST', '/auth/pin', 'user', A.enterPin],
  ['POST', '/auth/change', 'user', A.changeSecrets],
  ['GET', '/auth/sessions', 'user', A.listSessions],
  ['DELETE', '/auth/sessions/:id', 'user', (c, b, id) => { A.needPin(c); return A.endSession(c, id); }],
  ['GET', '/activity', 'user', A.activity],
  ['GET', '/me', 'user', async c => ({ ...await A.me(c), agents: await S.agents(c), agreement: await L.agreement(c) })],
  ['GET', '/legal', 'open', L.legal],
  ['POST', '/agreement', 'user', L.agree],
  ['GET', '/summary', 'paid', S.summary],
  ['GET', '/transactions', 'paid', S.transactions],
  ['POST', '/transactions/category', 'paid', S.moveTransaction],
  ['GET', '/budget', 'paid', S.budget],
  ['POST', '/budget', 'paid', S.changeBudget],
  ['GET', '/report', 'paid', S.report],
  ['GET', '/records', 'paid', S.records],
  ['GET', '/cash', 'paid', S.cash],
  ['POST', '/cash', 'paid', S.addCash],
  // Only for phone apps 1.2 and older: newer apps have no payment checks
  ['GET', '/payment-checks', 'paid', S.checks],
  ['POST', '/payment-checks/:id/confirm', 'paid', (c, b, id) => S.decideCheck(c, id, 'confirm')],
  ['POST', '/payment-checks/:id/reject', 'paid', (c, b, id) => S.decideCheck(c, id, 'reject')],
  ['POST', '/ask', 'paid', S.question],
  ['GET', '/staff', 'user', S.staff],
  ['POST', '/staff', 'user', S.addStaff],
  ['DELETE', '/staff/:id', 'user', (c, b, id) => S.removeStaff(c, id)],
  ['GET', '/subscription', 'user', B.mySubscription],
  ['POST', '/subscription/pay', 'user', B.pay],
  ['GET', '/push/key', 'user', P.pushKey],
  ['POST', '/push/subscribe', 'user', P.subscribe],
  ['DELETE', '/push/subscribe', 'user', P.unsubscribe],
  ['POST', '/devices', 'user', P.addDevice],
  ['GET', '/alerts', 'device', (c, b, id, d) => P.listAlerts(c, d.user_id)],
  ['POST', '/devices/status', 'device', (c, b, id, d) => D.checkIn(c, d, b)],
  ['POST', '/sms', 'device', (c, b, id, d) => P.receiveSms(c, d, b, S.callShop)],
  ['GET', '/app/version', 'open', async c => {
    const r = await c.env.ASSETS.fetch(new URL('/app/version.json', c.url));
    return r.ok ? r.json() : { version_code: 0, version_name: '', apk_url: null, sha256: null, notes: '', min_version_code: 0, whats_new: [] };
  }],
  ['POST', '/hooks/event', 'n8n', P.shopEvent],
  ['GET', '/admin/shops', 'user', S.adminShops],
  ['POST', '/admin/shops', 'user', S.addShop],
  ['POST', '/admin/codes', 'user', S.adminCode],
  ['POST', '/admin/shops/:id/app-only', 'user', (c, b, id) => S.adminAppOnly(c, id, b)],
  ['DELETE', '/admin/users/:id', 'user', (c, b, id) => S.adminRemove(c, id)]
].map(([method, path, who, run]) => ({ method, who, run, re: new RegExp('^/api/v1' + path.replace(':id', '([\\w-]{1,64})') + '$') }));

const browser = ua => {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung browser' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
};

async function handle(c) {
  const hit = ROUTES.filter(r => r.re.test(c.url.pathname)), route = hit.find(r => r.method === c.req.method);
  if (!route) fail(hit.length ? 405 : 404, 'not_found', 'No such address.');
  // A page on another site can't act for a signed-in person: the cookie is SameSite=Strict, and a browser's Origin must be ours
  const origin = c.req.headers.get('origin');
  if (origin && origin !== c.url.origin && !c.allowed) fail(403, 'forbidden', 'Not allowed from this site.');
  let body = {};
  if (c.req.method === 'POST') {
    if (!/^application\/json\b/i.test(c.req.headers.get('content-type') || '')) invalid('Send JSON.');
    const text = await c.req.text();
    if (text.length > 64e3) fail(413, 'validation', 'That is too large.');
    try { body = JSON.parse(text || '{}'); } catch { invalid('That is not valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Send a JSON object.');
  }
  let device;
  if (['user', 'idle', 'paid'].includes(route.who)) await A.readSession(c, route.who === 'idle');
  if (route.who === 'paid') await B.needPaid(c);
  if (route.who === 'device') device = await P.readDevice(c);
  if (route.who === 'n8n' && !(c.env.HOOK_KEY?.length >= 20 && await same(c.env.HOOK_KEY, c.req.headers.get('x-sika-hook')))) fail(401, 'unauthorized', 'Wrong key.');
  const out = await route.run(c, body, c.url.pathname.match(route.re)[1], device);
  return out instanceof Response ? out : Response.json(out);
}

export default {
  scheduled: (event, env, ctx) => ctx.waitUntil(D.findSilent(env)),
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const c = { req, env, url, ip: req.headers.get('cf-connecting-ip') || 'local', device: browser(req.headers.get('user-agent') || ''), later: p => ctx.waitUntil(p.catch(e => console.error(e))) };
    const origin = req.headers.get('origin');
    c.allowed = !!origin && (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean).includes(origin);
    let res;
    if (req.method === 'OPTIONS') res = new Response(null, { status: 204 });
    else try { res = await handle(c); } catch (e) {
      if (!(e instanceof ApiError)) console.error(e.stack || e);
      res = e instanceof ApiError ? Response.json({ error: { code: e.code, message: e.message, ...e.extra } }, { status: e.status })
        : Response.json({ error: { code: 'server', message: 'Something went wrong. Try again.' } }, { status: 500 });
    }
    res = new Response(res.body, res);
    res.headers.set('cache-control', 'no-store');
    res.headers.set('x-content-type-options', 'nosniff');
    res.headers.set('strict-transport-security', 'max-age=31536000');
    if (c.cookie) res.headers.append('set-cookie', c.cookie);
    if (c.allowed) {   // Bearer tokens only: the login cookie is never accepted from another origin
      res.headers.set('access-control-allow-origin', origin); res.headers.set('vary', 'Origin');
      res.headers.set('access-control-allow-headers', 'authorization, content-type'); res.headers.set('access-control-allow-methods', 'GET, POST, DELETE');
    }
    return res;
  }
};

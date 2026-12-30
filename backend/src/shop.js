import { fail, invalid, today, phoneOf, textOf, rate, audit, HOUR } from './util.js';
import { needPin, createCode } from './auth.js';

/** One call to the "App request" webhook in n8n. The shop and the role always come from the session, never from the request. */
export async function callShop(c, action, who, params = {}, timeout = 25e3) {
  let r, out;
  try {
    r = await fetch(c.env.N8N_URL.replace(/\/$/, '') + '/webhook/sika-app', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeout),
      headers: { 'content-type': 'application/json', 'x-sika-key': c.env.N8N_KEY },
      body: JSON.stringify({ action, shop_id: who.shop_id ?? '', role: who.role, actor: who.name ?? '', params })
    });
    out = await r.json();
  } catch (e) { console.error('n8n', action, r?.status, e.message); }
  if (r?.ok && out?.ok) return out.data;
  if (r?.ok && out?.error) fail(out.error.code === 'not_found' ? 404 : 400, out.error.code || 'validation', out.error.message);
  console.error('n8n refused', action, r?.status);
  fail(502, 'upstream', "Your shop's records can't be reached right now. Try again in a minute.");
}
const ask = (c, action, params, timeout) => callShop(c, action, c.session.user, params, timeout);

function dayOf(v) {
  const d = v ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d) invalid('Use a date like 2026-12-30.');
  if (d > today()) invalid('That day has not come yet.');
  return d;
}
/** Today is open after signing in. Any other day needs the PIN. */
function openDay(c, v) { const d = dayOf(v); if (d !== today()) needPin(c); return d; }
const owner = c => { if (c.session.user.role !== 'owner') fail(403, 'forbidden', 'Only the owner can see this.'); };
const amountOf = v => { const n = typeof v === 'number' ? v : NaN; if (!(n >= 0) || n > 100000 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) invalid('Enter an amount in GHS, up to 100,000.'); return n; };
// The app sends the same request_id again when it retries, so nothing is logged twice
const requestId = v => { if (v === undefined) return crypto.randomUUID(); if (!/^[\w-]{8,64}$/.test(v ?? '')) invalid('request_id is not valid.'); return v; };

export const summary = c => { owner(c); return ask(c, 'summary', { day: openDay(c, c.url.searchParams.get('day')) }); };
export const transactions = c => {
  owner(c);
  return ask(c, 'transactions', { day: openDay(c, c.url.searchParams.get('day')), cursor: Math.max(0, parseInt(c.url.searchParams.get('cursor') ?? '', 10) || 0) });
};
export const report = c => { owner(c); needPin(c); return ask(c, 'report', { day: dayOf(c.url.searchParams.get('day')) }); };
export const cash = c => ask(c, 'cash', { day: c.session.user.role === 'owner' ? openDay(c, c.url.searchParams.get('day')) : today() });
export async function addCash(c, body) {
  const request_id = requestId(body.request_id);
  if (body.type === 'sale') {
    const items = Array.isArray(body.items) ? body.items : [body];
    if (!items.length || items.length > 20) invalid('Add 1 to 20 items.');
    return ask(c, 'cash_sale', { request_id, items: items.map(i => { const amount = amountOf(i?.amount); if (!amount) invalid('The amount must be more than 0.'); return { item: textOf(i?.item, 200, 'what was sold'), amount }; }) });
  }
  if (body.type !== 'count') invalid('type must be sale or count.');
  owner(c);
  return ask(c, 'cash_count', { request_id, amount: amountOf(body.amount), person: body.person ? textOf(body.person, 40, 'a name') : '', day: openDay(c, body.day ?? undefined) });
}
export const checks = c => { owner(c); return ask(c, 'checks'); };
export async function decideCheck(c, id, verb) {
  owner(c); needPin(c);
  const out = await ask(c, 'check_decide', { id, verb });
  await audit(c, 'payment_' + verb, c.session.user, id);
  return out;
}
export async function question(c, body) {
  owner(c); needPin(c);
  await rate(c.env.DB, 'ask:' + c.session.user.shop_id, 60, HOUR);   // each question can cost Claude credits
  return ask(c, 'ask', { text: textOf(body.text, 500, 'a question') }, 90e3);
}

// ---- Staff: the owner adds and removes them. They sign in the same way but can only log cash sales.
export async function staff(c) {
  owner(c);
  const { results } = await c.env.DB.prepare("SELECT id, name, phone, created_at FROM users WHERE shop_id = ? AND role = 'staff' ORDER BY name").bind(c.session.user.shop_id).all();
  return { staff: results };
}
export async function addStaff(c, body) {
  owner(c); needPin(c);
  const name = textOf(body.name, 40, "the person's name"), u = c.session.user;
  if (/^(owner|all|all staff|everyone|everybody|staff)$/i.test(name) || /[()]/.test(name)) invalid("Use the person's own name.");
  if (await c.env.DB.prepare("SELECT id FROM users WHERE shop_id = ? AND role = 'staff' AND lower(name) = lower(?) AND phone <> ?").bind(u.shop_id, name, phoneOf(body.phone)).first()) invalid('Someone on your staff already has that name. Add a second name.');
  const out = await createCode(c, { phone: phoneOf(body.phone), name, role: 'staff', shop_id: u.shop_id, shop_name: u.shop_name }, u.id);
  await audit(c, 'staff_added', u, name);
  return out;
}
export async function removeStaff(c, id) {
  owner(c); needPin(c);
  const gone = await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND shop_id = ? AND role = 'staff' RETURNING name").bind(id, c.session.user.shop_id).first();
  if (!gone) fail(404, 'not_found', 'No staff member with that ID.');
  await audit(c, 'staff_removed', c.session.user, gone.name);
  return { ok: true };
}

const AGENTS = [{ id: 'momo', name: 'MoMo & cash', status: 'on' }, { id: 'stock', name: 'Stock', status: 'soon' }];
export async function agents(c) {
  const { results } = await c.env.DB.prepare('SELECT agent_id, status FROM shop_agents WHERE shop_id = ?').bind(c.session.user.shop_id ?? '').all();
  return AGENTS.map(a => ({ ...a, status: results.find(r => r.agent_id === a.id)?.status ?? a.status }));
}

// ---- Sika Watch admin: sets shops up. This role can't open any shop's figures.
const admin = c => { if (c.session.user.role !== 'admin') fail(403, 'forbidden', 'Not allowed.'); };
export async function adminShops(c) {
  admin(c);
  const { shops } = await ask(c, 'shops');
  const { results } = await c.env.DB.prepare("SELECT id, name, phone, shop_id FROM users WHERE role = 'owner'").all();
  return { shops: shops.map(s => ({ ...s, owners: results.filter(u => u.shop_id === s.id).map(({ shop_id, ...u }) => u) })) };
}
export async function adminCode(c, body) {
  admin(c); needPin(c);
  const { shops } = await ask(c, 'shops'), shop = shops.find(s => s.id === body.shop_id);
  if (!shop) fail(404, 'not_found', 'No shop with that ID.');
  const out = await createCode(c, { phone: phoneOf(body.phone), name: textOf(body.name, 60, "the owner's name"), role: 'owner', shop_id: shop.id, shop_name: shop.name }, c.session.user.id);
  await audit(c, 'code_created', c.session.user, shop.id);
  return out;
}
export async function adminAppOnly(c, id, body) {
  admin(c); needPin(c);
  await callShop(c, 'app_only', { shop_id: id, role: 'admin', name: c.session.user.name }, { on: body.on === true });
  await audit(c, body.on === true ? 'telegram_off' : 'telegram_on', c.session.user, id);
  return { ok: true };
}
export async function adminRemove(c, id) {
  admin(c); needPin(c);
  const gone = await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND role = 'owner' RETURNING shop_id").bind(id).first();
  if (!gone) fail(404, 'not_found', 'No owner with that ID.');
  await audit(c, 'owner_removed', c.session.user, gone.shop_id);
  return { ok: true };
}

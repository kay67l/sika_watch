import { fail, invalid, today, phoneOf, textOf, rate, audit, HOUR } from './util.js';
import { needPin, createCode } from './auth.js';
import { token } from './crypto.js';
import { problems } from './phones.js';
import { recordsFile } from './records.js';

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
const ask = async (c, action, params, timeout) => {
  await rate(c.env.DB, 'n8n:' + c.session.user_id, 600, HOUR);   // far above real use; stops one account from using up every shop's n8n runs
  return callShop(c, action, c.session.user, params, timeout);
};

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

export async function summary(c) {
  owner(c);
  const [out, phones] = await Promise.all([ask(c, 'summary', { day: openDay(c, c.url.searchParams.get('day')) }), problems(c.env, c.session.user.shop_id)]);
  return { ...out, phones: phones.map(({ shop_id, ...p }) => p) };
}
export const transactions = c => {
  owner(c);
  return ask(c, 'transactions', { day: openDay(c, c.url.searchParams.get('day')), cursor: Math.max(0, parseInt(c.url.searchParams.get('cursor') ?? '', 10) || 0) });
};
export const budget = c => { owner(c); return ask(c, 'budget'); };
/** Saved in the shop's own Google Sheet (Budget tab), one row at a time. */
export async function changeBudget(c, body) {
  owner(c); needPin(c);
  const category = textOf(body.category, 40, 'a category name');
  if (body.action === 'delete') { const out = await ask(c, 'budget_delete', { category }); await audit(c, 'budget_deleted', c.session.user, category); return out; }
  if (body.action !== 'save') invalid('action must be save or delete.');
  if (!['income', 'expense', 'transfer', undefined].includes(body.type)) invalid('type must be income or expense.');
  const out = await ask(c, 'budget_save', { category, type: body.type ?? 'expense', planned: amountOf(body.planned) });
  await audit(c, 'budget_saved', c.session.user, category);
  return out;
}
/** Moves one payment to another budget category. */
export async function moveTransaction(c, body) {
  owner(c); needPin(c);
  if (typeof body.id !== 'string' || !body.id || body.id.length > 100) invalid('Which payment?');
  const category = textOf(body.category, 40, 'a category'), out = await ask(c, 'tx_category', { id: body.id, category });
  await audit(c, 'payment_moved', c.session.user, category);
  return out;
}
export const report = c => { owner(c); needPin(c); return ask(c, 'report', { day: dayOf(c.url.searchParams.get('day')) }); };
export const cash = c => ask(c, 'cash', { day: c.session.user.role === 'owner' ? openDay(c, c.url.searchParams.get('day')) : today() });
export async function addCash(c, body) {
  const request_id = requestId(body.request_id);
  if (body.type === 'sale') {
    const items = Array.isArray(body.items) ? body.items : [body];
    if (!items.length || items.length > 20) invalid('Add 1 to 20 items.');
    return ask(c, 'cash_sale', { request_id, items: items.map(i => { const amount = amountOf(i?.amount); if (!amount) invalid('The amount must be more than 0.'); return { item: textOf(i?.item, 200, 'what was sold'), amount }; }) });
  }
  if (!['count', 'fix', 'remove'].includes(body.type)) invalid('type must be sale, count, fix or remove.');
  owner(c);
  if (body.type !== 'count') {   // only the owner: staff could hide missing cash with it
    needPin(c);
    if (typeof body.id !== 'string' || !body.id || body.id.length > 100) invalid('Which sale?');
    const fix = body.type === 'fix', amount = fix && amountOf(body.amount); if (fix && !amount) invalid('The amount must be more than 0.');
    const out = await ask(c, fix ? 'cash_fix' : 'cash_remove', { id: body.id, day: dayOf(body.day ?? undefined), ...(fix ? { item: textOf(body.item, 200, 'what was sold'), amount } : {}) });
    await audit(c, fix ? 'sale_corrected' : 'sale_removed', c.session.user);
    return out;
  }
  return ask(c, 'cash_count', { request_id, amount: amountOf(body.amount), person: body.person ? textOf(body.person, 40, 'a name') : '', day: openDay(c, body.day ?? undefined) });
}
/** A month as a file to keep or print. */
export async function records(c) {
  owner(c); needPin(c);
  const month = c.url.searchParams.get('month') ?? '', format = c.url.searchParams.get('format') ?? '';
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || month > today().slice(0, 7)) invalid('Use a month like 2026-12.');
  if (!['pdf', 'xlsx'].includes(format)) invalid('format must be pdf or xlsx.');
  const data = await ask(c, 'month', { month }, 60e3);
  if (!data.items.length) fail(404, 'not_found', 'Nothing was logged in that month.');
  await audit(c, 'records_downloaded', c.session.user, month);
  return recordsFile(format, c.session.user.shop_name, month, data);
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
// Someone who was removed must not come back with a setup code they still had
const noCodes = (c, phone, role, shop) => c.env.DB.prepare('DELETE FROM codes WHERE phone = ? AND role = ? AND shop_id = ? AND used_at IS NULL').bind(phone, role, shop).run();
export async function removeStaff(c, id) {
  owner(c); needPin(c);
  const gone = await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND shop_id = ? AND role = 'staff' RETURNING name, phone").bind(id, c.session.user.shop_id).first();
  if (!gone) fail(404, 'not_found', 'No staff member with that ID.');
  await noCodes(c, gone.phone, 'staff', c.session.user.shop_id);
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
  const phones = await problems(c.env);
  return { shops: shops.map(s => ({ ...s, phones: phones.filter(p => p.shop_id === s.id).map(({ shop_id, ...p }) => p), owners: results.filter(u => u.shop_id === s.id).map(({ shop_id, ...u }) => u) })) };
}
export async function adminCode(c, body) {
  admin(c); needPin(c);
  const { shops } = await ask(c, 'shops'), shop = shops.find(s => s.id === body.shop_id);
  if (!shop) fail(404, 'not_found', 'No shop with that ID.');
  const out = await createCode(c, { phone: phoneOf(body.phone), name: textOf(body.name, 60, "the owner's name"), role: 'owner', shop_id: shop.id, shop_name: shop.name }, c.session.user.id);
  await audit(c, 'code_created', c.session.user, shop.id);
  return out;
}
/** Makes the shop's Google Sheet, adds it to the Shops sheet and makes the owner's setup code. Safe to press again: n8n knows a shop by its name. */
export async function addShop(c, body) {
  admin(c); needPin(c);
  const name = textOf(body.name, 60, "the shop's name"), owner_name = textOf(body.owner_name, 60, "the owner's name"), phone = phoneOf(body.phone);
  if (await c.env.DB.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first()) fail(409, 'validation', 'That phone number already has a Sika Watch account. Use another number for this owner.');
  const out = await callShop(c, 'new_shop', { role: 'admin', name: c.session.user.name }, { name, sms_token: token().replace(/[-_]/g, '').slice(0, 32), join_code: token().replace(/[-_]/g, '').slice(0, 12).toUpperCase() }, 60e3)
    .catch(e => { if (e.code === 'upstream') fail(502, 'upstream', 'The shop could not be added. Press the button again: it will not be added twice.'); throw e; });
  const { shop } = out;
  // A shop that was already on the list is only carried on with if nobody else was let into it
  if (out.existed && await c.env.DB.prepare("SELECT 1 FROM users WHERE shop_id = ?1 AND role = 'owner' UNION SELECT 1 FROM codes WHERE shop_id = ?1 AND role = 'owner' AND phone <> ?2").bind(shop.id, phone).first())
    fail(409, 'validation', `You already have a shop called ${shop.name}. Give this one another name, or press Make a setup code on that shop.`);
  const code = await createCode(c, { phone, name: owner_name, role: 'owner', shop_id: shop.id, shop_name: shop.name }, c.session.user.id);
  await audit(c, 'shop_added', c.session.user, shop.id);
  return { shop, existed: out.existed === true, ...code };
}
export async function adminAppOnly(c, id, body) {
  admin(c); needPin(c);
  await callShop(c, 'app_only', { shop_id: id, role: 'admin', name: c.session.user.name }, { on: body.on === true });
  await audit(c, body.on === true ? 'telegram_off' : 'telegram_on', c.session.user, id);
  return { ok: true };
}
export async function adminRemove(c, id) {
  admin(c); needPin(c);
  const gone = await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND role = 'owner' RETURNING shop_id, phone").bind(id).first();
  if (!gone) fail(404, 'not_found', 'No owner with that ID.');
  await noCodes(c, gone.phone, 'owner', gone.shop_id);
  await audit(c, 'owner_removed', c.session.user, gone.shop_id);
  return { ok: true };
}

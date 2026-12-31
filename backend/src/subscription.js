// Whether a shop has paid. The answer comes from the subscription service that also runs Susudua (app id "sika-watch"),
// so every shop shows up in the Subscriptions manager app and is paid, stopped and extended there.
// The service treats this backend as the shop's one "phone": customers never see a second login.
import { hmac, random, seal, unseal } from './crypto.js';
import { ApiError, fail, invalid, today, DAY, MIN } from './util.js';

const APP = 'sika-watch', hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
class Refused extends Error { constructor(code, status) { super(code); this.status = status; } }

async function service(env, name, body, token) {
  // A service binding: Workers on one account can't reach each other through their workers.dev addresses
  const r = await env.SUBS.fetch('https://subscriptions/v1/' + name, { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ app: APP, version: 'server', ...body }) });
  const j = await r.json();
  if (!r.ok) throw new Refused(j.error || 'broken', r.status);
  return j;
}

/** Remembers which owner pays for the shop: the first one. Called when an owner's account is made. */
export const follow = (env, user) => env.DB.prepare('INSERT INTO subs (shop_id, phone, name, device) VALUES (?,?,?,?) ON CONFLICT (shop_id) DO NOTHING')
  .bind(user.shop_id, user.phone.replace(/\D/g, ''), `${user.shop_name} (${user.name})`.slice(0, 80), hex(random(8))).run();

async function signIn(env, sub) {
  // The service wants a password key. This one is worked out from MASTER_KEY, so there is nothing more to store
  const key = hex(await hmac(env.MASTER_KEY, 'sika-watch:subscription:' + sub.phone)), who = { phone: sub.phone, key, device: sub.device };
  try { return await service(env, 'join', { ...who, name: sub.name }); }
  catch (e) { if (e.message !== 'taken') throw e; return service(env, 'login', who); }
}
async function ask(env, sub, name, body = {}) {
  let token = sub.token_enc && await unseal(env, sub.token_enc), fresh = null;
  const enter = async () => { fresh = await signIn(env, sub); token = fresh.token; await env.DB.prepare('UPDATE subs SET token_enc = ? WHERE shop_id = ?').bind(await seal(env, token), sub.shop_id).run(); };
  if (!token) await enter();
  try { return await service(env, name, { device: sub.device, ...body }, token); }
  catch (e) { if (e.message !== 'sign_in' || fresh) throw e; await enter(); return service(env, name, { device: sub.device, ...body }, token); }
}

function read(answer) {
  const free = answer.freeDays > 0 && answer.start ? new Date(Date.parse(answer.start) + answer.freeDays * DAY).toISOString().slice(0, 10) : null;
  const until = answer.blocked ? null : [answer.until, free].filter(Boolean).sort().at(-1) ?? null;
  // free: these are the free days, nothing was paid yet
  return { active: !answer.blocked && !!until && until >= today(), until, free: !!until && until === free && answer.until !== free, blocked: !!answer.blocked, price: answer.price / 100, currency: answer.currency,
    how_to_pay: answer.howToPay || '', whatsapp: answer.whatsapp || '', online: !!answer.online };
}

/**
 * The shop's subscription. Kept for 10 minutes, or 20 seconds while unpaid so that a payment opens the app quickly.
 * If the service can't be reached, a shop that was paid stays open: a fault on our side must never lock out someone who paid.
 */
export async function subscription(env, shopId, now = false) {
  const sub = shopId && await env.DB.prepare('SELECT * FROM subs WHERE shop_id = ?').bind(shopId).first();
  if (!sub || !env.SUBS) return { active: true, connected: false };
  const known = sub.answer ? read(JSON.parse(sub.answer)) : null, age = Date.now() - sub.asked;
  if (!now && age < (known && !known.active ? 20e3 : 10 * MIN) && (known || age < MIN)) return known ? { ...known, connected: true } : { active: true, connected: false };
  await env.DB.prepare('UPDATE subs SET asked = ? WHERE shop_id = ?').bind(Date.now(), shopId).run();
  try {
    const answer = await ask(env, sub, 'check');
    await env.DB.prepare('UPDATE subs SET answer = ?, checked = ? WHERE shop_id = ?').bind(JSON.stringify(answer), Date.now(), shopId).run();
    return { ...read(answer), connected: true };
  } catch (e) {
    console.error('subscription', shopId, e.message);
    // Someone else made a subscription account with this number: a person has to look at it. Remove it in the manager app to fix it
    if (e.message === 'no_match') return { active: false, until: null, blocked: true, price: 0, currency: 'GHS', how_to_pay: '', whatsapp: '', online: false, connected: true };
    return known ? { ...known, connected: true } : { active: true, connected: false };
  }
}
/** Closes a shop's figures while it isn't paid. The SMS keep coming in, so the records have no gap when it is paid again. */
export async function needPaid(c) {
  if (c.session.user.role === 'admin') return;
  const s = await subscription(c.env, c.session.user.shop_id);
  if (!s.active) fail(402, 'subscription_required', c.session.user.role === 'staff' ? 'Sika Watch is not paid for. Please tell the owner.' : s.blocked ? 'This account has been stopped. Please contact Sika Watch.' : s.free ? 'Your free days have ended. Pay to open your figures.' : s.until ? 'Your subscription has ended. Pay to open your figures again.' : 'Pay for the first month to open Sika Watch.');
}
export async function mySubscription(c) {
  if (c.session.user.role !== 'owner') fail(403, 'forbidden', 'Only the owner can see this.');
  return subscription(c.env, c.session.user.shop_id, c.url.searchParams.has('refresh'));
}
export async function pay(c, body) {
  if (c.session.user.role !== 'owner') fail(403, 'forbidden', 'Only the owner can pay.');
  if (!Number.isInteger(body.months) || body.months < 1 || body.months > 12) invalid('Choose 1 to 12 months.');
  const sub = await c.env.DB.prepare('SELECT * FROM subs WHERE shop_id = ?').bind(c.session.user.shop_id).first();
  try {
    if (!sub || !c.env.SUBS) throw new Refused('no_online_payment');
    const r = await ask(c.env, sub, 'pay', { months: body.months });
    if (!String(r.url).startsWith('https://checkout.paystack.com/')) throw new Refused('payment_failed');
    return { url: r.url, amount: r.amount / 100, currency: r.currency };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e.message === 'no_online_payment') fail(400, 'validation', 'Paying online is not available yet. Pay by MoMo as shown.');
    if (e.message === 'wait') fail(429, 'rate_limited', 'Too many tries. Wait a little and try again.');
    fail(502, 'upstream', 'The payment page could not be opened. Try again in a minute.');
  }
}

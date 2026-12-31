'use strict';
/* Sika Watch in the browser. The sign-in lives in a cookie this page can't read, and nothing about a shop is ever stored on the device. */
const CFG = window.SIKA, $ = s => document.querySelector(s), DESK = matchMedia('(min-width:900px)');
const IDLE_MS = 9.5 * 60e3;   // the server ends an untouched session after 10 minutes; leave just before, so the figures are off the screen

/* ---------- drawing: h`` escapes everything that is put in, unless it is already h`` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join('') : v === false || v == null ? '' : esc(v);
const h = (t, ...v) => new Safe(t.reduce((a, s, i) => a + val(v[i - 1]) + s));
const raw = s => new Safe(s), off = on => on ? raw('disabled') : '';
const put = (el, x) => { el.innerHTML = val(x); el.querySelectorAll('[data-w]').forEach(e => { e.style.width = Math.min(100, e.dataset.w) + '%'; }); el.querySelectorAll('[data-ht]').forEach(e => { e.style.height = e.dataset.ht + '%'; }); };
const P = {
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', pay: '<path d="M7 4v15M7 19l-3-3M7 19l3-3M17 20V5M17 5l-3 3M17 5l3 3"/>',
  cash: '<rect x="3" y="6.500" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6.500 12h.01M17.500 12h.01"/>', ask: '<path d="M4 5.500h16v11h-9l-4.500 3.500v-3.500H4z"/>',
  budget: '<path d="M12 3.500a8.500 8.500 0 1 0 8.500 8.500H12z"/><path d="M15.500 3.800a8.500 8.500 0 0 1 4.700 4.700h-4.700z"/>',
  check: '<path d="M12 3l7.500 2.500V12c0 4.500-3 7.500-7.500 9-4.500-1.500-7.500-4.500-7.500-9V5.500z"/><path d="M8.800 12l2.300 2.300 4.200-4.600"/>', gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  left: '<path d="M14.500 5.500L8 12l6.500 6.500"/>', right: '<path d="M9.500 5.500L16 12l-6.500 6.500"/>', down: '<path d="M6 9.500l6 6 6-6"/>', send: '<path d="M4 12l16-8-6 16-3-7z"/>', del: '<path d="M9 6h11v12H9l-6-6zM12 10l4 4M16 10l-4 4"/>',
  warn: '<path d="M12 4l9 16H3zM12 10v4.500M12 17.300v.01"/>', ok: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', stock: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20.500h4"/>',
  out: '<path d="M14 4H5v16h9M10 12h11M17.500 8.500L21 12l-3.500 3.500"/>', get: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/>', shop: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5"/>'
};
const ic = n => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.check}</svg>`);
const tpl = (id, cls) => raw($('#' + id).innerHTML.replace('<svg', `<svg class="${cls}" aria-hidden="true"`));
const money = (n, sign) => (sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '') + Math.abs(Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const ghs = n => 'GHS ' + money(n);
const ymd = d => d.toISOString().slice(0, 10), today = () => ymd(new Date());   // Ghana is UTC+0
const shift = (day, n) => ymd(new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5));
const dateText = (d, o) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC', ...o });
const dayName = d => d === today() ? 'Today' : d === shift(today(), -1) ? 'Yesterday' : dateText(d + 'T12:00:00Z', { weekday: 'short' });
const when = iso => { const d = new Date(iso); return dayName(ymd(d)) + ', ' + d.toISOString().slice(11, 16); };
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/* ---------- state ---------- */
const S = { in: false, me: null, agent: 'momo', tab: '', day: today(), data: {}, chat: [], door: 'boot', f: {}, err: '', busy: false, sheet: null, sub: null, unpaid: '', update: false };
const role = () => S.me?.user.role, staff = () => role() === 'staff', owner = () => role() === 'owner', admin = () => role() === 'admin';

/* ---------- talking to the backend ---------- */
class ApiError extends Error { constructor(code, message) { super(message); this.code = code; } }
const handled = () => new ApiError('handled', '');
let lastCall = Date.now();
async function api(method, path, body) {
  let r, j = null;
  try { r = await fetch('/api/v1' + path, { method, credentials: 'same-origin', cache: 'no-store', ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) } : {}) }); }
  catch { throw new ApiError('offline', 'You are offline. Turn on data or Wi-Fi and try again.'); }
  const file = r.ok && /filename="([\w.-]+)"/.exec(r.headers.get('content-disposition') || '');
  if (file) { lastCall = Date.now(); try { return { file: await r.blob(), name: file[1] }; } catch { throw new ApiError('offline', 'The download stopped. Try again.'); } }
  try { j = await r.json(); } catch { /* not our answer */ }
  lastCall = Date.now();
  if (r.ok && j) return j;
  const e = j?.error || {}, code = e.code || 'upstream';
  if (S.in && (code === 'unauthorized' || code === 'session_expired')) { signedOut(e.message); throw handled(); }
  if (S.in && code === 'pin_required') { if (await askPin()) return api(method, path, body); throw handled(); }
  if (S.in && code === 'subscription_required') { S.unpaid = e.message; S.data = {}; closeSheet(false); draw(); loadSub(); throw handled(); }
  throw new ApiError(code, e.message || 'Sika Watch did not answer. Try again in a minute.');
}

/* ---------- the agents this version knows. A new agent = a new entry here ---------- */
const AGENTS = { momo: { icon: 'pay', about: 'MoMo payments, cash sales and your daily budget', tabs: [
  { id: 'home', label: 'Today', icon: 'home', view: d => viewHome(d), load: day => api('GET', '/summary?day=' + day) },
  { id: 'pay', label: 'Payments', icon: 'pay', view: d => viewPay(d), load: day => api('GET', '/transactions?day=' + day) },
  { id: 'cash', label: 'Cash', icon: 'cash', staff: true, view: d => viewCash(d), load: day => api('GET', '/cash?day=' + day) },
  { id: 'budget', label: 'Budget', icon: 'budget', view: d => viewBudget(d), load: () => api('GET', '/budget') },
  { id: 'ask', label: 'Ask', icon: 'ask', view: d => viewAsk(d) }] } };
const ADMIN = [{ id: 'shops', label: 'Shops', icon: 'shop', view: d => viewShops(d), load: () => api('GET', '/admin/shops') }];
const SETTINGS = { id: 'settings', label: 'Settings', icon: 'gear', view: d => viewSettings(d), load: () => loadSettings() };
const tabs = () => admin() ? ADMIN : (AGENTS[S.agent] || AGENTS.momo).tabs.filter(t => !staff() || t.staff);
const tab = () => S.tab === 'settings' ? SETTINGS : tabs().find(t => t.id === S.tab) || tabs()[0];

/* ---------- the privacy notice and the client agreement. The words come from the backend, the owner agrees once for each version ---------- */
const legalLinks = h`<p class="small soft legal">How we use your details: <button type="button" class="link" data-legal="privacy">Privacy notice</button></p>`;
async function readLegal(k) {
  S.legal = S.legal || await api('GET', '/legal'); const d = S.legal[k];
  sheet(() => h`<h2>${d.title}</h2>${S.legal.draft && h`<p class="note warn"><b>DRAFT. This is example wording, not the final text.</b></p>`}<div class="terms">${d.sections.map(x => h`<h3>${x.title}</h3><p>${x.text}</p>`)}</div><button class="btn go" data-act="close">Close</button>`);
}
const viewAgree = () => h`<div class="door"><h1>Before you start</h1><p class="soft">Please read these. They say what Sika Watch keeps about you and your shop, and what we agree with each other.</p>${S.legal && S.legal.draft && h`<p class="note warn"><b>DRAFT wording, for testing only.</b></p>`}<div class="rows">${['privacy', 'agreement'].map(k => h`<button class="row" data-legal="${k}"><div class="m"><b>${k === 'privacy' ? 'Privacy notice' : 'Client agreement'}</b><p>${k === 'privacy' ? 'What we keep and why' : 'What you get, pay and do'}</p></div>${ic('right')}</button>`)}</div><label class="agreebox"><input type="checkbox" id="agree" ${S.ticked && h`checked`}><span>I have read the client agreement, and <b>I agree</b> to it for my shop.</span></label><p class="err" role="alert">${S.err}</p><div class="push"></div><button class="btn go" data-act="agree">Continue</button><button class="btn txt" data-act="signOut">Sign out</button></div>`;

/* ---------- signed-out screens ---------- */
const credit = () => h`<p class="credit">${CFG.creditText} <b>${CFG.builtBy}</b></p>`;
const field = (id, label, attrs, hint, cls = '') => h`<div class="field ${cls}"><label for="${id}">${label}</label><input id="${id}" name="${id}" value="${S.f[id] || ''}" ${raw(attrs)} ${hint ? raw(`aria-describedby="${id}-h"`) : ''}>${hint && h`<span class="hint" id="${id}-h">${hint}</span>`}</div>`;
const PINBOX = 'type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required';
const errBox = () => h`<p class="err" role="alert">${S.err}</p>`;
const steps = n => h`<div class="steps" role="img" aria-label="Step ${n} of 5">${[1, 2, 3, 4, 5].map(i => h`<i class="${i <= n ? 'on' : ''}"></i>`)}</div>`;
const page = x => h`<div class="outside"><div class="brand">${tpl('t-icon-dark', 'mark')}${tpl('t-word', 'word')}<p>Know where every cedi goes</p>${credit()}</div>${x}</div>`;
const door = (title, text, body, button, step) => page(h`<div class="door"><button class="back" data-act="back" aria-label="Back">${ic('left')}</button>${step && steps(step)}<h1>${title}</h1>${text && h`<p class="soft">${text}</p>`}<form data-form="${S.door}">${body}${errBox()}<div class="push"></div><button class="btn go" ${off(S.busy)}>${S.busy ? 'One moment…' : button}</button></form></div>`);
const DOORS = {
  boot: () => h`<div class="boot"></div>`,
  welcome: () => page(h`<div class="door welcome">${tpl('t-icon-dark', 'mark')}${tpl('t-word', 'word')}<p class="tag">Know where every cedi goes</p><h1>Welcome</h1><p class="soft lead">Your shop’s money, on a page only you can open.</p>${errBox()}<div class="stack"><button class="btn go" data-go="login">Sign in</button><button class="btn ton" data-go="code">Set up with my code</button></div>${credit()}</div>`),
  login: () => door('Sign in', '', h`${field('phone', 'Phone number', 'type="tel" autocomplete="username" required')}${field('password', 'Password', 'type="password" autocomplete="current-password" required')}<p class="soft small">Forgot it, or lost your phone? Ask the person who set you up for a new setup code.</p>`, 'Next'),
  twofa: () => door('Enter your code', 'Open your authenticator app and type the 6 numbers for Sika Watch. A recovery code works too.', field('totp', 'Code', 'autocapitalize="characters" autocomplete="one-time-code" maxlength="16" required', '', 'code'), 'Sign in'),
  code: () => door('Set up your account', 'Type the setup code Sika Watch gave you. It works once.', h`${field('code', 'Setup code', 'autocapitalize="characters" autocomplete="off" required')}${field('phone', 'Your phone number', 'type="tel" autocomplete="username" placeholder="024 123 4567" required', 'You will sign in with this number.')}${legalLinks}`, 'Next', 1),
  password: () => door('Choose a password', 'Use at least 10 characters. Three or four ordinary words together work well.', field('password', 'Password', 'type="password" autocomplete="new-password" minlength="10" maxlength="200" required'), 'Next', 2),
  pin: () => door('Choose a 6-digit PIN', 'The PIN protects past days, reports and confirmations. Don’t use your MoMo PIN.', h`${field('pin', 'PIN', PINBOX, '', 'code')}${field('pin2', 'Same PIN again', PINBOX, '', 'code')}`, 'Next', 3),
  totp: () => door('Add a second lock', 'An authenticator app, such as Google Authenticator, makes a new code every 30 seconds. Nobody can sign in without it, even with your password.', h`<ol class="how"><li>Scan this with the authenticator app, or <a href="${S.f.uri}">open it on this phone</a>.</li></ol><div class="qr">${qr(S.f.uri)}</div><details><summary>Type a key by hand instead</summary><div class="key">${(S.f.secret || '').replace(/(.{4})/g, '$1 ')}</div><button type="button" class="btn txt" data-act="copyKey">Copy the key</button></details>${field('totp', 'Then type the 6 numbers it shows', 'inputmode="numeric" autocomplete="one-time-code" maxlength="8" required', '', 'code')}`, 'Finish', 4),
  recovery: () => page(h`<div class="door">${steps(5)}<h1>Write these codes down</h1><p class="soft">If you lose your phone, one of these gets you in instead of the authenticator code. Each works once. Keep them on paper, away from the phone.</p><div class="key codes">${(S.f.codes || []).map(c => h`<span>${c}</span>`)}</div><button class="btn txt" data-act="copyCodes">Copy the codes</button><div class="push"></div><button class="btn go" data-act="enter">I have written them down</button></div>`),
  setup: () => door('First administrator', 'This works once, with the setup key kept with the server’s secrets.', h`${field('setup_key', 'Setup key', 'type="password" autocomplete="off" required')}${field('name', 'Your name', 'autocomplete="name" maxlength="60" required')}${field('phone', 'Your phone number', 'type="tel" autocomplete="username" required')}`, 'Next')
};
const BACK = { login: 'welcome', code: 'welcome', setup: 'welcome', password: 'code', pin: 'password', totp: 'pin', twofa: 'login' };
let qrReady = null;
const loadQr = () => qrReady ||= new Promise((yes, no) => { const s = document.createElement('script'); s.src = 'vendor/qrcode.js'; s.onload = yes; s.onerror = () => { qrReady = null; no(new ApiError('offline', 'You are offline. Turn on data or Wi-Fi and try again.')); }; document.head.append(s); });
function qr(text) { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`; return raw(`<svg viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="QR code for your authenticator app" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="#0b1d3a" d="${d}"/></svg>`); }
const SUBMIT = {
  async login() { const r = await api('POST', '/auth/login', { phone: S.f.phone, password: S.f.password }); S.f.challenge = r.challenge; delete S.f.password; go('twofa'); },
  async twofa() { try { await api('POST', '/auth/2fa', { challenge: S.f.challenge, code: S.f.totp }); } catch (e) { delete S.f.totp; if (e.code === 'session_expired') { go('login'); } throw e; } await enter(); },
  code: () => go('password'), password: () => { if (S.f.password.length < 10) throw new ApiError('validation', 'Use at least 10 characters.'); go('pin'); },
  async pin() {
    if (S.f.pin !== S.f.pin2) { delete S.f.pin2; throw new ApiError('validation', 'The two PINs are not the same.'); }
    try { const [r] = await Promise.all([api('POST', '/auth/activate', { code: S.f.code, phone: S.f.phone, password: S.f.password, pin: S.f.pin }), loadQr()]); Object.assign(S.f, { setup: r.setup_token, uri: r.totp_uri, secret: r.totp_secret }); go('totp'); }
    catch (e) { if (/setup code|phone/i.test(e.message)) go('code'); else if (/password/i.test(e.message)) go('password'); throw e; }
  },
  async totp() { let r; try { r = await api('POST', '/auth/activate/confirm', { setup_token: S.f.setup, code: S.f.totp }); } catch (e) { delete S.f.totp; if (/setup code/i.test(e.message)) { delete S.f.code; go('code'); } throw e; } S.f = { codes: r.recovery_codes }; go('recovery'); },
  async setup() { const r = await api('POST', '/setup', { setup_key: S.f.setup_key, name: S.f.name, phone: S.f.phone }); S.f = { code: r.code, phone: r.phone }; history.replaceState(null, '', '/'); go('password'); }
};
function go(d) { S.door = d; S.err = ''; draw(); window.scrollTo(0, 0); const i = $('.door input'); if (i && d !== 'totp') i.focus({ preventScroll: true }); }
async function enter() { store.set('known', '1'); Object.assign(S, { f: {}, ticked: false, in: true, tab: '', data: {}, day: today(), me: null, chat: [], sub: null, unpaid: '', err: '', busy: false }); touched = Date.now(); draw(); await loadMe(); }
async function loadMe(first) {
  try { S.me = await api('GET', '/me'); }
  catch (e) { if (first && (e.code === 'unauthorized' || e.code === 'session_expired')) return go(location.hash === '#setup' ? 'setup' : store.get('known') ? 'login' : 'welcome'); if (e.code !== 'handled') { S.in = true; S.meErr = e.message; draw(); } return; }
  S.in = true; S.meErr = ''; if (S.me.agreement?.needed) { S.legal = S.legal || await api('GET', '/legal').catch(() => null); return draw(); } const want = location.hash.slice(1); S.tab = want === 'settings' || tabs().some(t => t.id === want) ? want : tabs()[0].id; history.replaceState({ tab: S.tab }, '', '#' + S.tab); draw(); load();
  if (owner()) loadSub(); renewPush(); setTimeout(news, $('#splash') ? 5000 : 800);
}
function signedOut(msg) { closeSheet(false); Object.assign(S, { in: false, me: null, meErr: '', data: {}, chat: [], f: {}, busy: false, sub: null, unpaid: '' }); history.replaceState(null, '', '/'); $('#toast').classList.remove('on'); go(store.get('known') ? 'login' : 'welcome'); S.err = msg || ''; draw(); if (S.update) applyUpdate(); }

/* ---------- PIN: before anything sensitive ---------- */
let pin = '', pinDone = null, pinBusy = false;
const pad = () => h`<div class="dots" role="img" aria-label="${pin.length} of 6 numbers typed">${[0, 1, 2, 3, 4, 5].map(i => h`<i class="${i < pin.length ? 'on' : ''}"></i>`)}</div><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => h`<button data-pin="${n}">${n}</button>`)}<span></span><button data-pin="0">0</button><button class="ghost" data-pin="x" aria-label="Delete">${ic('del')}</button></div>`;
const pinSheet = () => h`<div class="pinbox"><h2>Enter your PIN</h2><p class="soft">This part is protected.</p>${errBox()}${pad()}<button class="btn txt" data-act="close">Not now</button></div>`;
let under = null;   // the sheet the PIN pad covers, put back afterwards
function askPin() { if (pinDone) return Promise.resolve(false); return new Promise(done => { under = S.sheet; pin = ''; S.err = ''; if (under) saveInputs(); pinDone = ok => { const u = under; under = null; if (u && S.in) { S.sheet = u; drawSheet(); } done(ok); }; S.sheet = pinSheet; drawSheet(); }); }
async function pinKey(k) {
  if (pinBusy) return; S.err = ''; if (k === 'x') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k; drawSheet();
  if (pin.length < 6) return;
  pinBusy = true; const p = pin; pin = '';
  try { await api('POST', '/auth/pin', { pin: p }); pinBusy = false; const d = pinDone; pinDone = null; closeSheet(false); d?.(true); }
  catch (e) { pinBusy = false; if (e.code === 'handled') return; S.err = e.message; if (S.sheet === pinSheet) { drawSheet(); $('.dots')?.classList.add('no'); } }
}

/* ---------- the shop screens ---------- */
const dayBar = () => h`<div class="day"><button class="ib" data-day="-1" aria-label="Day before">${ic('left')}</button><b>${dayName(S.day)}</b><button class="ib" data-day="1" aria-label="Day after" ${off(S.day >= today())}>${ic('right')}</button></div>`;
const txRow = t => { const body = h`<div class="m"><b>${t.party || 'Unknown'}</b><p>${t.time} · ${t.category || t.kind}${t.fee ? h` · fee ${money(t.fee)}` : ''}</p></div><span class="num ${t.direction === 'in' ? 'in' : ''}">${money(t.direction === 'in' ? t.amount : -t.amount, true)}</span>`; return canMove(t) ? h`<li><button class="row" data-pay="${t.id}">${body}${ic('right')}</button></li>` : h`<li class="row">${body}</li>`; };
const note = (kind, icon, title, text, act) => act ? h`<button class="note ${kind}" ${raw(act)}>${ic(icon)}<div><b>${title}</b>${text}</div></button>` : h`<div class="note ${kind}">${ic(icon)}<div><b>${title}</b>${text}</div></div>`;
const cashNote = c => !c ? '' : c.missing > 0 ? note('bad', 'warn', `${ghs(c.missing)} of cash is missing`, `It should have been ${ghs(c.counted + c.missing)}. You counted ${ghs(c.counted)}.`, 'data-tab="cash"') : c.logged > 0 && c.counted == null ? note('warn', 'cash', S.day === today() ? 'Count today’s cash' : 'Cash was not counted', `Staff logged ${ghs(c.logged)} in cash sales.`, 'data-tab="cash"') : c.counted != null && c.logged > 0 ? note('ok', 'ok', 'Cash is complete', `${ghs(c.counted)} counted.`) : '';
function subNote() {
  const s = S.sub; if (!s?.connected || !s.until || !s.active) return ''; const left = Math.round((Date.parse(s.until) - Date.parse(today())) / 864e5);
  if (s.free) return note(left <= 2 ? 'warn' : 'info', 'ok', `Free until ${dateText(s.until)}`, left === 0 ? 'Today is the last free day. Pay to keep your figures open.' : `${left} ${left === 1 ? 'day' : 'days'} left. You pay nothing until then.`, 'data-act="paySheet"');
  return left <= 5 ? note('warn', 'warn', left === 0 ? 'Your subscription ends today' : `Your subscription ends in ${left} ${left === 1 ? 'day' : 'days'}`, 'Pay now so that nothing stops.', 'data-act="paySheet"') : '';
}
function chart(hours) {
  const used = hours.map((x, i) => x.in ? i : -1).filter(i => i >= 0); if (!used.length) return '';
  const from = Math.min(6, ...used), to = Math.max(20, ...used), max = Math.max(...hours.map(x => x.in)), top = hours.findIndex(x => x.in === max), hh = n => String(n).padStart(2, '0') + ':00', list = hours.slice(from, to + 1);
  return h`<section class="sec"><header><h2>Money in by hour</h2><span class="soft small" id="read">Busiest ${hh(top)}, ${ghs(max)}</span></header><div class="card"><div class="bars" role="img" aria-label="Money in for each hour. Busiest at ${hh(top)} with ${ghs(max)}.">${list.map((x, i) => h`<div class="col" data-read="${hh(from + i)}: ${x.in ? ghs(x.in) : 'nothing'}"><i data-ht="${x.in ? Math.max(2, 100 * x.in / max) : 0}"></i></div>`)}</div><div class="axis" aria-hidden="true">${list.map((x, i) => h`<span>${(from + i) % 3 === 0 ? hh(from + i) : ''}</span>`)}</div></div></section>`;
}
function viewHome(d) {
  const recent = d.recent || [];
  return columns(h`<section class="hero"><div>${dayBar()}<p class="lab">Money in</p><p class="big"><small>GHS</small>${money(d.money_in)}</p><p class="lab">MoMo ${money(d.momo_in)} and cash ${money(d.cash_in)}</p>
    <div class="ledger"><div><span>Money out</span><span class="num">${money(d.money_out)}</span></div><div><span>Fees and tax</span><span class="num">${money(d.fees)}</span></div><div class="net"><span>Left after costs</span><span class="num">${money(d.net)}</span></div></div></div></section>`,
  h`<div class="wrap">${subNote()}${S.day === today() && phoneNotes(d.phones)}${cashNote(d.cash)}${chart(d.hours || [])}</div>`,
  h`<div class="wrap"><section class="sec"><header><h2>Against your budget</h2><button class="link" data-act="report">Full report</button></header>${d.lines.length ? h`<div class="rows">${d.lines.map(budRow)}</div>` : h`<p class="empty">No budget set yet.</p>`}</section>${d.balance != null && h`<p class="soft">Last MoMo balance seen: <b class="num">${ghs(d.balance)}</b></p>`}</div>`,
  h`<div class="wrap"><section class="sec"><header><h2>Latest payments</h2><button class="link" data-tab="pay">See all</button></header>${recent.length ? h`<ul class="rows">${recent.map(txRow)}</ul>` : h`<p class="empty">No payments ${S.day === today() ? 'yet today' : 'on this day'}.</p>`}</section></div>`);
}
// Phone: one column in reading order. Computer: figures and budget on the left, what needs doing on the right
const columns = (hero, a, b, c = '') => DESK.matches ? h`<div class="cols"><div>${hero}${b}</div><div>${a}${c}</div></div>` : h`<div class="cols">${hero}${a}${b}${c}</div>`;
DESK.addEventListener('change', () => draw());
const budRow = l => { const over = l.type === 'expense' && l.variance < 0; return h`<div class="bud"><div><b>${l.category}</b><span class="num ${over ? 'badt' : ''}">${money(l.actual)} <span class="soft">of ${money(l.planned)}</span></span></div><span class="tr"><i class="${over ? 'over' : l.type === 'income' && l.variance >= 0 ? 'good' : ''}" data-w="${Math.round(100 * l.actual / Math.max(l.planned, l.actual, 1))}"></i></span>${over ? h`<p class="small badt">${ghs(-l.variance)} over budget</p>` : ''}</div>`; };
const viewPay = d => h`<section class="hero slim"><div>${dayBar()}</div></section><div class="wrap">${d.items.length ? h`<ul class="rows">${d.items.map(txRow)}</ul>` : h`<p class="empty">No payments ${S.day === today() ? 'yet today' : 'on this day'}.</p>`}${d.cursor && h`<button class="btn ton" data-act="more">Show earlier payments</button>`}${owner() && h`<button class="btn txt" data-act="records">Download a month as PDF or Excel</button>`}</div>`;
function viewCash(d) {
  const own = !staff(), t = S.day === today();
  return columns(h`<section class="hero"><div>${own && dayBar()}<p class="lab">${own ? 'Cash logged by staff' : 'Cash you logged today'}</p><p class="big"><small>GHS</small>${money(d.logged)}</p></div></section>`,
    h`<div class="wrap">${own && d.counted != null ? (d.missing > 0 ? note('bad', 'warn', `${ghs(d.missing)} is missing`, `It should have been ${ghs(d.counted + d.missing)}. You counted ${ghs(d.counted)}.`) : d.extra > 0 ? note('warn', 'warn', `${ghs(d.extra)} more than logged`, 'A sale may not have been logged.') : note('ok', 'ok', 'Cash is complete', `You counted ${ghs(d.counted)}.`)) : ''}
    ${own && (d.notes || []).filter(n => /after the count/i.test(n)).map(n => note('info', 'cash', 'More sales since the count', n.replace(/^[^\w]+/, '')))}
    ${t && h`<form class="sec" data-form="sale"><h2>Log a cash sale</h2><div class="two">${field('item', 'What was sold', 'autocomplete="off" maxlength="100" required')}${field('amount', 'GHS', 'inputmode="decimal" autocomplete="off" required')}</div>${errBox()}<button class="btn go" ${off(S.busy)}>Save sale</button></form>`}
    ${own && h`<button class="btn ton" data-act="count">${d.counted == null ? 'Count the cash' : 'Count again'}</button>`}
    ${own && d.people?.length > 0 && h`<section class="sec"><h2>By person</h2><ul class="rows">${d.people.map(p => { const c = (d.checks || []).findLast(x => x.who === p.name); return h`<li class="row"><div class="m"><b>${p.name}</b>${c && h`<p class="${c.diff < 0 ? 'badt' : ''}">${c.diff < 0 ? `${ghs(-c.diff)} missing` : c.diff > 0 ? `${ghs(c.diff)} extra` : 'Complete'}</p>`}</div><span class="num">${money(p.logged)}</span></li>`; })}</ul></section>`}</div>`,
    h`<div class="wrap"><section class="sec"><h2>Cash sales</h2>${d.sales.length ? h`<ul class="rows">${d.sales.map(s => { const x = h`<div class="m"><b>${s.item}</b><p>${s.time}${own && h` · ${s.person}`}</p></div><span class="num">${money(s.amount)}</span>`; return own && s.id ? h`<li><button class="row" data-sale="${s.id}">${x}${ic('right')}</button></li>` : h`<li class="row">${x}</li>`; })}</ul>${own && h`<p class="small soft">Tap a sale to correct it.</p>`}` : h`<p class="empty">No cash sales logged${t ? ' yet' : ''}.</p>`}</section></div>`);
}
function editSale(x) {
  S.fix = x;
  sheet(() => h`<h2>Correct a cash sale</h2><p class="soft">Logged by ${x.person} at ${x.time}. Your Google Sheet keeps a note of what it was before.</p><form class="sec" data-form="saleFix">${field('fixItem', 'What was sold', 'autocomplete="off" maxlength="200" required')}${field('fixAmount', 'GHS', 'inputmode="decimal" autocomplete="off" required')}${errBox()}<button class="btn go" ${off(S.busy)}>${S.busy ? 'One moment…' : 'Save'}</button></form><button class="btn ton dan" data-act="cutSale">Remove this sale</button><button class="btn txt" data-act="close">Not now</button>`);
  $('#fixItem').value = x.item; $('#fixAmount').value = x.amount.toFixed(2);
}
const newCash = d => { S.data.cash = d; delete S.data.home; closeSheet(); draw(); };
/* A month's records as a file */
function recordsSheet() {
  const list = [], d = new Date(S.day.slice(0, 7) + '-15T12:00:00Z'), now = new Date(today().slice(0, 7) + '-15T12:00:00Z'); for (let i = 0; i < 12; i++) { list.push(now.toISOString().slice(0, 7)); now.setUTCMonth(now.getUTCMonth() - 1); }
  const pick = d.toISOString().slice(0, 7), name = m => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  sheet(() => h`<h2>Download your records</h2><p class="soft">Every payment and cash sale of one month, with the totals. This is not a bank statement.</p><div class="field"><label for="month">Month</label><select id="month">${list.map(m => h`<option value="${m}" ${m === pick ? raw('selected') : ''}>${name(m)}</option>`)}</select></div><button class="btn go" data-file="pdf">Download as PDF</button><button class="btn ton" data-file="xlsx">Download for Excel</button><button class="btn txt" data-act="close">Not now</button>`);
}
async function download(format) {
  const month = $('#month').value, out = await api('GET', `/records?month=${month}&format=${format}`), a = document.createElement('a');
  a.href = URL.createObjectURL(out.file); a.download = out.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); closeSheet(); toast('Your file is downloading');
}
/* A phone that stopped reading MoMo texts */
const phoneSays = p => p.problem === 'permission' ? `“${p.name}” may no longer read MoMo texts` : `“${p.name}” has been silent since ${when(p.since)}`;
const phoneNotes = l => (l || []).map(p => note('bad', 'warn', phoneSays(p), p.problem === 'permission' ? 'New payments are missing here. Open Sika Watch on that phone and allow SMS again.' : 'New payments may be missing here. Check that the phone is on and online, then open Sika Watch on it.'));
const budgetRow = l => h`<button class="row" data-budget="${l.category}"><div class="m"><b>${l.category}</b>${l.type === 'transfer' && h`<p>Your own cash, not counted as spending</p>`}</div><span class="num">${money(l.planned)}</span>${ic('right')}</button>`;
function viewBudget(d) {
  const part = (title, list, act) => h`<section class="sec"><header><h2>${title}</h2><button class="link" data-act="${act}">Add</button></header>${list.length ? h`<div class="rows">${list.map(budgetRow)}</div>` : h`<p class="empty">Nothing here yet.</p>`}</section>`;
  const ins = d.lines.filter(l => l.type === 'income'), outs = d.lines.filter(l => l.type !== 'income'), sum = l => l.reduce((a, x) => a + (x.type === 'transfer' ? 0 : x.planned), 0);
  return h`<section class="hero plan"><div><p class="lab">Your plan for one day, in GHS</p><div class="ledger"><div><span>Money in</span><span class="num">${money(sum(ins))}</span></div><div><span>Money out</span><span class="num">${money(sum(outs))}</span></div><div class="net"><span>Left after costs</span><span class="num">${money(sum(ins) - sum(outs))}</span></div></div></div></section>
  <div class="wrap two-col">${part('Money out', outs, 'addOut')}${part('Money in', ins, 'addIn')}<p class="small soft wide">Tap a category to change it. Every change is saved in the Budget tab of your Google Sheet.</p></div>`;
}
const plannedField = v => h`<div class="field"><label for="planned">GHS a day</label><input id="planned" name="planned" value="${v}" inputmode="decimal" autocomplete="off" required></div>`;
const addBudget = type => { S.line = { type }; formSheet('budgetAdd', type === 'income' ? 'Add money in' : 'Add money out', 'A payment goes here by itself when the name or reference on it contains this word, like “rent”. You can move other payments here from Payments.', () => h`${field('category', 'Name', 'autocomplete="off" maxlength="40" required')}${plannedField('')}`, 'Add it'); };
function editBudget(l) {
  S.line = l;
  sheet(() => h`<h2>${l.category}</h2><form class="sec" data-form="budgetEdit">${plannedField(l.planned)}${errBox()}<button class="btn go" ${off(S.busy)}>${S.busy ? 'One moment…' : 'Save'}</button></form>${l.fixed ? h`<p class="small soft">Sika Watch puts payments here by itself, so this one can’t be deleted. You can set it to 0.</p>` : h`<button class="btn ton dan" data-act="cutBudget">Delete this category</button>`}<button class="btn txt" data-act="close">Not now</button>`);
}
/* A payment, and the category it counts under */
const canMove = t => owner() && t.id && t.kind !== 'Cash';
async function paymentSheet(t) {
  S.pay = t; if (!S.data.budget) S.data.budget = await api('GET', '/budget');
  const list = S.data.budget.lines.filter(l => (l.type === 'income') === (t.direction === 'in')); if (!list.some(l => l.category === t.category)) list.unshift({ category: t.category });
  sheet(() => h`<h2>${t.party || 'Unknown'}</h2><p class="soft">${money(t.direction === 'in' ? t.amount : -t.amount, true)} GHS, ${dayName(t.date)} at ${t.time}${t.reference && `. Reference: ${t.reference}`}</p><form class="sec" data-form="move"><div class="field"><label for="category">Counts under</label><select id="category">${list.map(l => h`<option ${l.category === t.category ? raw('selected') : ''}>${l.category}</option>`)}</select></div>${errBox()}<button class="btn go" ${off(S.busy)}>${S.busy ? 'One moment…' : 'Save'}</button></form><button class="btn txt" data-act="close">Not now</button>`);
}
const SUG = ['How much did I sell today?', 'What did I spend this week?', 'Who is my best customer?'];
const viewAsk = () => h`<div class="chat" aria-live="polite">${S.chat.length ? S.chat.map(m => h`<p class="${m.me ? 'me' : 'bot'}">${m.t}</p>`) : h`<h2>Ask about your money</h2><div class="sug">${SUG.map(q => h`<button data-ask="${q}">${q}</button>`)}</div>`}${S.busy && h`<p class="bot">Checking…</p>`}</div>`;

/* ---------- settings ---------- */
async function loadSettings() {
  const [s, a, st] = await Promise.all([api('GET', '/auth/sessions'), api('GET', '/activity'), owner() ? api('GET', '/staff') : null]);
  return { sessions: s.sessions, events: a.events, staff: st?.staff || null, push: await pushState() };
}
const sw = (act, on, title, text) => h`<button class="row" role="switch" aria-checked="${on ? 'true' : 'false'}" data-act="${act}"><div class="m"><b>${title}</b><p>${text}</p></div><i class="sw"></i></button>`;
const line = (act, title, text, cls = '') => h`<button class="row" data-act="${act}"><div class="m"><b class="${cls}">${title}</b>${text && h`<p>${text}</p>`}</div>${ic('right')}</button>`;
const EVENTS = { signed_in: 'Signed in', wrong_password: 'Wrong password', wrong_code: 'Wrong sign-in code', recovery_code_used: 'Recovery code used', pin_locked: 'Signed out after 5 wrong PINs', device_removed: 'Signed out another device', password_changed: 'Password changed', pin_changed: 'PIN changed', account_created: 'Account made', account_reset: 'Account reset with a new code', staff_added: 'Added staff', staff_removed: 'Removed staff', sms_reading_on: 'MoMo SMS reading turned on', budget_saved: 'Budget changed', budget_deleted: 'Budget category deleted', payment_moved: 'Payment moved to', sale_corrected: 'Cash sale corrected', sale_removed: 'Cash sale removed', records_downloaded: 'Records downloaded', payment_confirm: 'Payment confirmed', payment_reject: 'Payment rejected', telegram_still_on: 'Telegram could not be closed', telegram_off: 'Telegram figures turned off', telegram_on: 'Telegram figures turned on', agreed: 'Agreed to the client agreement', shop_added: 'Added a shop', code_created: 'Made a setup code', owner_removed: 'Removed an owner' };
const PUSH = { on: 'On for this browser. No amounts are shown.', off: 'Tells you when something needs you. No amounts are shown.', blocked: 'Blocked. Allow notifications for this site in your browser’s settings.', none: 'This browser can’t show alerts.', ios: 'On iPhone, first add Sika Watch to your home screen: tap Share, then Add to Home Screen.' };
function viewSettings(d) {
  const s = S.sub, others = d.sessions.some(x => !x.current);
  return h`<div class="wrap two-col">
  ${owner() && h`<section class="sec"><h2>Subscription</h2><div class="rows">${s?.connected ? line('paySheet', s.active ? `${s.free ? 'Free' : 'Paid'} until ${dateText(s.until, { year: 'numeric' })}` : 'Not paid', s.price ? `${ghs(s.price)} a month` : '') : h`<div class="row soft">${s ? 'Your account is open.' : 'Loading…'}</div>`}</div></section>`}
  ${owner() && h`<section class="sec"><header><h2>Staff</h2><button class="link" data-act="addStaff">Add staff</button></header><div class="rows">${d.staff.length ? d.staff.map(x => h`<div class="row"><div class="m"><b>${x.name}</b><p>${x.phone}</p></div><button class="link dan" data-fire="${x.id}" data-name="${x.name}">Remove</button></div>`) : h`<div class="row soft">Staff can log cash sales. They never see your figures.</div>`}</div></section>`}
  <section class="sec"><h2>This device</h2><div class="rows">${!staff() && (d.push === 'on' || d.push === 'off' ? sw('push', d.push === 'on', 'Alerts', PUSH[d.push]) : h`<div class="row"><div class="m"><b>Alerts</b><p>${PUSH[d.push]}</p></div></div>`)}${installEvent && line('install', 'Install Sika Watch', 'Opens like an app, from your home screen or desktop.')}${line('checkUpdate', 'Check for updates', `You have version ${CFG.version}. New versions arrive by themselves.`)}${line('newsAgain', 'What’s new', '')}</div></section>
  ${!admin() && h`<section class="sec"><h2>Privacy and agreement</h2><div class="rows"><button class="row" data-legal="privacy"><div class="m"><b>Privacy notice</b></div>${ic('right')}</button>${owner() && h`<button class="row" data-legal="agreement"><div class="m"><b>Client agreement</b>${S.me.agreement?.agreed_at && h`<p>You agreed on ${when(S.me.agreement.agreed_at)}</p>`}</div>${ic('right')}</button>`}</div></section>`}
  <section class="sec"><h2>Security</h2><div class="rows">${line('newPassword', 'Change password', '')}${line('newPin', 'Change PIN', '')}</div></section>
  <section class="sec"><header><h2>Where you are signed in</h2>${others && h`<button class="link dan" data-kick="others">Sign out others</button>`}</header><div class="rows">${d.sessions.map(x => h`<div class="row"><div class="m"><b>${x.device}</b><p>${x.current ? 'Using it now' : when(x.last_seen)}</p></div>${!x.current && h`<button class="link dan" data-kick="${x.id}">Sign out</button>`}</div>`)}</div></section>
  <section class="sec"><h2>Recent activity</h2><div class="rows">${d.events.slice(0, 8).map(e => h`<div class="row"><div class="m"><b>${EVENTS[e.event] || e.event}${e.detail && `: ${e.detail}`}</b><p>${when(e.at)} · ${e.device}</p></div></div>`)}</div></section>
  <div class="stack wide"><button class="btn ton dan" data-act="signOut">Sign out</button>${credit()}</div></div>`;
}

/* ---------- unpaid, and paying ---------- */
async function loadSub(now) { if (!owner()) return; try { S.sub = await api('GET', '/subscription' + (now ? '?refresh=1' : '')); if (S.unpaid && S.sub.active) { S.unpaid = ''; draw(); load(true); } else if (S.unpaid || tab().id === 'home' || tab().id === 'settings') draw(); if (S.sheet === payBody) drawSheet(); } catch (e) { if (S.unpaid && e.code !== 'handled') toast(e.message); } }
const payWays = s => h`${s.price > 0 && h`<p class="price"><span class="num">${ghs(s.price)}</span> a month</p>`}${s.how_to_pay && h`<div class="card pre">${s.how_to_pay}</div>`}
  ${s.online && h`<div class="field"><label for="months">How many months?</label><select id="months">${[1, 2, 3, 6, 12].map(n => h`<option value="${n}">${n} ${n === 1 ? 'month' : 'months'}, ${ghs(n * s.price)}</option>`)}</select></div><button class="btn go" data-act="payOnline">Pay online</button>`}
  ${s.whatsapp && h`<a class="btn ton" target="_blank" rel="noopener noreferrer" href="https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}">Message us on WhatsApp</a>`}${!s.online && !s.how_to_pay && !s.whatsapp && h`<p class="soft">Please contact Sika Watch to pay.</p>`}
  <button class="btn txt" data-act="subAgain">I have paid, check again</button>`;
const payBody = () => h`<h2>Your subscription</h2><p class="soft">${S.sub.until ? `${S.sub.free ? 'Free' : 'Paid'} until ${dateText(S.sub.until, { year: 'numeric' })}.${S.sub.free ? ' If you pay earlier, the paid month starts after the free days.' : ''}` : ''}</p>${payWays(S.sub)}<button class="btn txt" data-act="close">Close</button>`;
const viewUnpaid = () => h`<div class="wrap narrow"><div class="paybox">${tpl('t-icon', 'mark')}<h1>${staff() ? 'Not open right now' : 'Open your figures'}</h1><p class="soft">${S.unpaid}</p>${owner() ? (S.sub ? (S.sub.blocked ? '' : payWays(S.sub)) : h`<div class="sk"></div>`) : ''}${owner() && h`<p class="small soft">Your payments are still being recorded, so nothing is lost.</p>`}<button class="btn txt dan" data-act="signOut">Sign out</button></div></div>`;

/* ---------- Sika Watch's own admin: sets shops up, never sees figures ---------- */
const viewShops = d => h`<div class="wrap"><section class="sec"><header><h2>Shops</h2><button class="link" data-act="addShop">Add shop</button></header>${d.shops.length ? h`<div class="grid">${d.shops.map(s => h`<div class="card shop"><header><div class="m"><b>${s.name}</b><p class="soft small">${s.id}${!s.has_sheet && ' · no sheet yet'}${s.active === false && ' · off'}</p></div></header>
  ${s.owners.map(o => h`<div class="own"><div class="m"><b>${o.name}</b><p class="soft small">${o.phone}</p></div><button class="link dan" data-drop="${o.id}" data-name="${o.name}">Remove</button></div>`)}${!s.owners.length && h`<p class="soft small">Nobody has set up the app for this shop yet.</p>`}${(s.phones || []).map(p => h`<p class="small badt">${phoneSays(p)}</p>`)}
  <button class="btn ton" data-code="${s.id}">Make a setup code</button><button class="row flat" role="switch" aria-checked="${s.app_only ? 'true' : 'false'}" data-tg="${s.id}"><div class="m"><b>App only</b><p>Telegram shows no figures for this shop.</p></div><i class="sw"></i></button></div>`)}</div>` : h`<p class="empty">No shops yet. Press Add shop to make the first one.</p>`}</section></div>`;

/* ---------- the frame: a sidebar on a computer, a bottom bar on a phone ---------- */
const navButtons = () => tabs().map(x => h`<button data-tab="${x.id}" ${x.id === tab().id ? raw('aria-current="page"') : ''}>${ic(x.icon)}<span>${x.label}</span></button>`);
function drawApp() {
  const t = tab(), d = S.data[t.id], a = (S.me.agents || []).find(x => x.id === S.agent) || { name: 'MoMo & cash' }, name = admin() ? 'Sika Watch admin' : S.me.shop.name, sub = admin() ? S.me.user.name : staff() ? S.me.user.name : a.name, on = S.tab === 'settings' ? raw('aria-current="page"') : '';
  const who = admin() || staff() ? h`<div class="who"><b>${name}</b><span>${sub}</span></div>` : h`<button class="who" data-act="agents" aria-label="${name}, ${a.name}. Switch agent"><b>${name}</b><span>${sub}${ic('down')}</span></button>`;
  return h`<div class="shell"><aside><div class="logo">${tpl('t-icon-dark', 'mark')}${tpl('t-word', 'word')}</div>${who}${!S.unpaid && h`<div class="menu" role="navigation" aria-label="Main">${navButtons()}<button data-tab="settings" ${on}>${ic('gear')}<span>Settings</span></button></div>`}<div class="push"></div><div class="menu"><button data-act="signOut">${ic('out')}<span>Sign out</span></button></div>${credit()}</aside>
  <div class="stage"><header id="bar">${S.tab === 'settings' ? h`<button class="ib" data-act="home" aria-label="Back">${ic('left')}</button><div class="who"><b>Settings</b></div>` : h`${who}${!S.unpaid && h`<button class="ib" data-tab="settings" aria-label="Settings">${ic('gear')}</button>`}`}</header>
  ${S.update && h`<div class="upd" role="status"><span>A new version is ready.</span><button data-act="update">Update now</button></div>`}
  <main tabindex="-1">${S.unpaid ? viewUnpaid() : t.load && !d ? (S.err ? h`<div class="wrap">${note('bad', 'warn', 'Could not load this', S.err)}<button class="btn ton" data-act="retry">Try again</button></div>` : h`<div class="wrap" role="status" aria-label="Loading"><div class="sk tall"></div><div class="sk"></div><div class="sk"></div></div>`) : t.view(d)}</main>
  ${!S.unpaid && t.id === 'ask' && h`<form class="ask" data-form="ask"><div><input id="q" name="q" aria-label="Your question" placeholder="Type a question" autocomplete="off" maxlength="500" required><button aria-label="Send">${ic('send')}</button></div></form>`}
  ${!S.unpaid && tabs().length > 1 && h`<nav aria-label="Main">${navButtons()}</nav>`}</div></div>`;
}
const saveInputs = () => { const k = {}; document.querySelectorAll('#view input,#sheet input,#sheet select').forEach(i => { k[i.id] = i.value; }); return saveInputs.kept = k; };
function draw() {
  const v = $('#view'), m = $('main'), top = m?.scrollTop, key = S.tab + S.day, foc = document.activeElement?.id, keep = S.in ? saveInputs() : {};
  put(v, !S.in ? DOORS[S.door]() : S.me ? (S.me.agreement?.needed ? page(viewAgree()) : drawApp()) : S.meErr ? page(h`<div class="door"><h1>Could not open your shop</h1><p class="soft">${S.meErr}</p><div class="push"></div><button class="btn go" data-act="reload">Try again</button></div>`) : h`<div class="boot"></div>`);
  document.title = S.in && S.me && !S.unpaid ? `${tab().label} · Sika Watch` : 'Sika Watch';
  const n = $('main'); if (n) n.scrollTop = tab().id === 'ask' ? 1e6 : draw.key === key && top || 0; draw.key = key;
  if (S.in && draw.keep !== false) for (const k in keep) { const i = v.querySelector('#' + CSS.escape(k || 'none')); if (i) i.value = keep[k]; } draw.keep = true;
  if (foc && S.in && !S.sheet) { const f = document.getElementById(foc); if (f?.tagName === 'INPUT') f.focus(); }
}
async function load(force) {
  const t = tab(), day = S.day; if (!t.load || S.unpaid) return; if (force) delete S.data[t.id]; S.err = ''; if (force) draw();
  try { const d = await t.load(day); if (day !== S.day || !S.in) return; S.data[t.id] = d; if (tab() === t) draw(); }
  catch (e) { if (e.code === 'handled') { if (S.in && !S.unpaid && S.day !== today()) { S.day = today(); S.data = {}; draw(); load(); } return; } if (S.data[t.id]) return toast(e.message); S.err = e.message; if (tab() === t) draw(); }
}
function open(id, push = true) { S.tab = id; S.err = ''; if (push) history.pushState({ tab: id }, '', '#' + id); draw(); $('main')?.focus({ preventScroll: true }); load(); }
const setDay = d => { S.day = d > today() ? today() : d; const c = S.data.budget; S.data = c ? { budget: c } : {}; draw(); load(); };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3600); };
const amount = v => { const s = String(v).replace(/,/g, '').trim(); return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };

/* ---------- sheets ---------- */
let opener = null;
function sheet(f) { S.sheet = f; S.err = ''; drawSheet(); }
function drawSheet() {
  const e = $('#sheet'), keep = saveInputs.kept || {}, fresh = e.hidden, foc = document.activeElement?.id;
  if (fresh) { opener = document.activeElement; e.hidden = false; put(e, h`<div class="panel" role="dialog" aria-modal="true" tabindex="-1"></div>`); $('#view').inert = true; } else saveInputs();
  const p = $('.panel'); if (!fresh) Object.assign(keep, saveInputs.kept); put(p, S.sheet()); p.querySelectorAll('input,select').forEach(i => { if (keep[i.id]) i.value = keep[i.id]; }); const t = p.querySelector('h2'); if (t) { t.id = 'sheet-title'; p.setAttribute('aria-labelledby', 'sheet-title'); }
  const f = foc && p.querySelector('#' + CSS.escape(foc)); (f || (fresh && p.querySelector('input')) || p).focus({ preventScroll: true });
}
function closeSheet(tell = true) {
  if (!S.sheet) return; const d = pinDone; pinDone = null; S.sheet = null; saveInputs.kept = {}; $('#sheet').hidden = true; $('#sheet').textContent = ''; $('#view').inert = false; if (tell) S.err = ''; if (opener?.isConnected) opener.focus({ preventScroll: true });
  if (d) d(false);
}
const formSheet = (kind, title, text, body, button) => sheet(() => h`<h2>${title}</h2>${text && h`<p class="soft">${text}</p>`}<form class="sec" data-form="${kind}">${body()}${errBox()}<button class="btn go" ${off(S.busy)}>${S.busy ? 'One moment…' : button}</button></form><button class="btn txt" data-act="close">Not now</button>`);
const agentsSheet = () => sheet(() => h`<h2>Your agents</h2><div class="rows">${(S.me.agents || []).map(a => { const known = AGENTS[a.id], on = a.status === 'on', inner = h`${ic(known ? known.icon : a.id === 'stock' ? 'stock' : 'check')}<div class="m"><b>${a.name}</b><p>${!on ? 'Coming soon' : known ? known.about : 'Update Sika Watch to use this agent'}</p></div>`; return on && known ? h`<button class="row" data-agent="${a.id}">${inner}${a.id === S.agent && h`<span class="in" aria-label="Open now">${ic('ok')}</span>`}</button>` : h`<div class="row soft">${inner}</div>`; })}</div><button class="btn txt" data-act="close">Close</button>`);
function codeSheet(r, whose, more) { S.code = r; sheet(() => h`<h2>Setup code for ${r.name}</h2><p class="soft">Give it to ${whose}. It works once, with ${r.phone}, until ${when(r.expires_at)}.${r.resets_existing ? ' Using it replaces the password, PIN and authenticator they have now.' : ''}</p><div class="key">${r.code}</div><button class="btn go" data-act="copyCode">Copy the code and the address</button><p class="small soft">It won’t be shown again.</p>${more && h`<p class="small soft">${more} Mark the shop as paid in your Subscriptions app when the owner has paid.</p>`}<button class="btn txt" data-act="close">Done</button>`); }
const confirmSheet = (title, text, button, run) => { S.yes = run; sheet(() => h`<h2>${title}</h2><p class="soft">${text}</p>${errBox()}<button class="btn bad" data-act="yes">${button}</button><button class="btn txt" data-act="close">Cancel</button>`); };
async function news(again) {
  if (!S.in || S.sheet) return; let list = [];
  try { list = (await api('GET', '/app/version')).whats_new || []; } catch { if (again) toast('Could not look. Try again.'); return; }
  const all = [...list, ...CFG.whatsNew].filter(n => n?.title), top = Math.max(0, ...all.map(n => n.version_code || 0)), seen = store.get('news');
  store.set('news', String(top)); if (again !== true && seen === null) return;   // someone new hasn't missed anything
  const show = again === true ? all : all.filter(n => (n.version_code || 0) > Number(seen)); if (S.sheet) return; if (!show.length) { if (again === true) toast('Nothing new yet.'); return; }
  sheet(() => h`${tpl('t-icon', 'mark')}<h2>What’s new</h2><ul class="news">${show.map(n => h`<li><b>${n.title}</b><span>${n.body}</span></li>`)}</ul><button class="btn go" data-act="close">Got it</button>`);
}

/* ---------- installing, updating and alerts ---------- */
let reg = null, installEvent = null, hadWorker = !!navigator.serviceWorker?.controller;
const applyUpdate = () => reg?.waiting?.postMessage('update');
function updateReady() { S.update = true; if (!S.in || document.hidden) return applyUpdate(); draw(); }   // never reload under someone who is typing
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(r => {
    reg = r; if (r.waiting && hadWorker) updateReady();
    r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) updateReady(); }); });
    setInterval(() => r.update().catch(() => {}), 30 * 60e3);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadWorker) location.reload(); hadWorker = true; });
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (S.tab === 'settings') draw(); });
addEventListener('appinstalled', () => { installEvent = null; });
const canPush = () => 'PushManager' in window && 'Notification' in window && !!reg;
async function pushState() {
  if (!canPush()) return /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone ? 'ios' : 'none';
  if (Notification.permission === 'denied') return 'blocked'; return Notification.permission === 'granted' && await reg.pushManager.getSubscription() && store.get('push') === '1' ? 'on' : 'off';
}
async function pushOn() {
  const { key } = await api('GET', '/push/key'); if (!key) throw new ApiError('validation', 'Alerts are not set up on the server yet.');
  if (await Notification.requestPermission() !== 'granted') throw new ApiError('validation', PUSH.blocked);
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let sub; try { sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }); } catch { throw new ApiError('validation', 'This browser could not turn alerts on.'); }
  await api('POST', '/push/subscribe', { endpoint: sub.endpoint }); store.set('push', '1');
}
async function pushOff() { const sub = await reg.pushManager.getSubscription(); store.set('push', '0'); if (sub) { await api('DELETE', '/push/subscribe?endpoint=' + encodeURIComponent(sub.endpoint)); await sub.unsubscribe(); } }
// Alerts belong to whoever signed in last on this browser
async function renewPush() { try { if (!staff() && reg && await pushState() === 'on') await api('POST', '/push/subscribe', { endpoint: (await reg.pushManager.getSubscription()).endpoint }); } catch { /* the next sign-in tries again */ } }

/* ---------- taps ---------- */
const copy = async (t, said) => { try { await navigator.clipboard.writeText(t); toast(said); } catch { toast('Could not copy. Select it and copy by hand.'); } };
const ACT = {
  agree: async () => { if (!S.ticked) { S.err = 'Tick the box to agree, then press Continue.'; return draw(); } S.err = ''; try { S.me.agreement = await api('POST', '/agreement', { version: S.me.agreement.version, agreed: true }); S.ticked = false; } catch (e) { if (e.code !== 'handled') { S.legal = null; await loadMe(); S.err = e.message; draw(); } return; } await loadMe(); },
  back: () => go(BACK[S.door] || 'welcome'), copyKey: () => copy(S.f.secret, 'Key copied'), copyCodes: () => copy(S.f.codes.join('\n'), 'Codes copied. Keep them somewhere safe.'), enter, reload: () => loadMe(), retry: () => load(true), close: () => closeSheet(), agents: agentsSheet, home: () => open(tabs()[0].id),
  copyCode: () => copy(`Sika Watch setup code: ${S.code.code}\nOpen ${location.origin} and tap "Set up with my code".`, 'Copied'), update: applyUpdate,
  signOut: async () => { closeSheet(false); try { await api('POST', '/auth/logout'); } catch (e) { if (e.code !== 'handled') return toast('You are not signed out yet. ' + e.message); return; } signedOut(''); },
  async report() { const d = await api('GET', '/report?day=' + S.day); sheet(() => h`<h2>Report: ${dayName(d.day)}</h2><p class="pre">${d.summary}</p><div class="rows">${[['Money in', d.money_in], ['Money out', -d.money_out], ['Fees and tax', -d.fees], ['Left after costs', d.net], ['Your plan was', d.plan_net]].map(([a, b]) => h`<div class="row"><div class="m">${a}</div><span class="num">${money(b)}</span></div>`)}</div>${d.lines.length > 0 && h`<div class="rows">${d.lines.map(l => h`<div class="row"><div class="m"><b>${l.category}</b><p>${money(l.actual)} of ${money(l.planned)}</p></div><span class="num ${l.variance > 0 ? 'in' : l.variance < 0 ? 'badt' : ''}">${money(l.variance, true)}</span></div>`)}</div>`}<button class="btn txt" data-act="close">Close</button>`); },
  count() { S.countId = rid(); const people = S.data.cash.people || []; formSheet('count', 'Count the cash', 'Count the notes and coins your staff handed over, then type the total. Don’t include your own cash sales.', () => h`${people.length > 1 && h`<div class="field"><label for="person">Whose cash?</label><select id="person"><option value="">Everyone together</option>${people.map(p => h`<option>${p.name}</option>`)}</select></div>`}${field('counted', 'Total counted, GHS', 'inputmode="decimal" autocomplete="off" required')}`, 'Check it'); },
  async more() { const d = S.data.pay, r = await api('GET', `/transactions?day=${S.day}&cursor=${encodeURIComponent(d.cursor)}`); d.items.push(...r.items); d.cursor = r.cursor; draw(); },
  addOut: () => addBudget('expense'), addIn: () => addBudget('income'),
  cutBudget() { const l = S.line; confirmSheet(`Delete ${l.category}?`, `Its payments will count under ${l.type === 'income' ? 'Other income' : 'Other'}. No payment is deleted, and adding ${l.category} again brings them back.`, 'Delete', async () => { newBudget(await api('POST', '/budget', { action: 'delete', category: l.category })); toast(`${l.category} was deleted`); }); },
  records: recordsSheet, cutSale() { const x = S.fix, day = S.day, request_id = rid(); confirmSheet(`Remove ${x.item}, ${ghs(x.amount)}?`, 'It stops counting in your sales and in the cash check. Your Google Sheet keeps a note that you removed it.', 'Remove', async () => { newCash(await api('POST', '/cash', { type: 'remove', request_id, id: x.id, day })); toast('The sale was removed'); }); },
  addShop: () => formSheet('shop', 'Add a shop', 'This makes the shop’s Google Sheet, adds it to your Shops sheet and gives you a setup code for the owner. It can take half a minute.', () => h`${field('name', 'Shop’s name', 'autocomplete="off" maxlength="60" required')}${field('owner_name', 'Owner’s name', 'autocomplete="off" maxlength="60" required')}${field('phone', 'Owner’s phone number', 'type="tel" autocomplete="off" required')}`, 'Add the shop'),
  addStaff: () => formSheet('staff', 'Add staff', 'They can log cash sales and see only their own sales of today.', () => h`${field('name', 'Name', 'autocomplete="off" maxlength="40" required')}${field('phone', 'Phone number', 'type="tel" autocomplete="off" required')}`, 'Make their setup code'),
  newPassword: () => formSheet('newPassword', 'Change password', 'Your other devices will be signed out.', () => h`${field('password', 'Password now', 'type="password" autocomplete="current-password" required')}${field('new_password', 'New password', 'type="password" autocomplete="new-password" minlength="10" maxlength="200" required', 'At least 10 characters.')}`, 'Change it'),
  newPin: () => formSheet('newPin', 'Change PIN', 'Your other devices will be signed out.', () => h`${field('password', 'Your password', 'type="password" autocomplete="current-password" required')}${field('new_pin', 'New 6-digit PIN', PINBOX, '', 'code')}`, 'Change it'),
  async push() { if (S.data.settings.push === 'on') await pushOff(); else await pushOn(); S.data.settings.push = await pushState(); draw(); },
  async install() { const e = installEvent; installEvent = null; if (e) { e.prompt(); await e.userChoice; draw(); } }, newsAgain: () => news(true),
  async checkUpdate() { if (!reg) return toast('This browser always opens the newest version.'); try { await reg.update(); } catch { return toast('You are offline. Try again later.'); } if (!reg.installing && !reg.waiting) toast('You have the newest version.'); },
  paySheet: () => { if (S.sub?.connected) sheet(payBody); }, async subAgain() { await loadSub(true); if (S.sub && !S.unpaid) toast(S.sub.until ? `${S.sub.free ? 'Free' : 'Paid'} until ${dateText(S.sub.until)}` : 'Your account is open.'); else if (S.unpaid) toast('No payment seen yet. It can take a few minutes.'); },
  async payOnline() { const r = await api('POST', '/subscription/pay', { months: Number($('#months').value) }); location.href = r.url; },
  async yes() { const run = S.yes; await run(); }
};
const guard = async (f, b) => { if (b) b.disabled = true; try { await f(); } catch (e) { if (e.code !== 'handled') { if (!e.code) console.error(e); toast(e.code ? e.message : 'Something went wrong. Try again.'); } } finally { if (b) b.disabled = false; } };
document.addEventListener('change', e => { if (e.target.id === 'agree') S.ticked = e.target.checked; });
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') return closeSheet(); const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.pin) return pinKey(d.pin); if (d.go) return go(d.go); if (d.act) return guard(async () => ACT[d.act](), b);
  if (d.day) return setDay(shift(S.day, Number(d.day))); if (d.tab) return open(d.tab); if (d.ask) return ask(d.ask);
  if (d.agent) { S.agent = d.agent; closeSheet(); return open(tabs()[0].id); }
  if (d.sale) return editSale(S.data.cash.sales.find(x => x.id === d.sale)); if (d.file) return guard(() => download(d.file), b);
  if (d.legal) return guard(() => readLegal(d.legal), b);
  if (d.budget) return editBudget(S.data.budget.lines.find(l => l.category === d.budget));
  if (d.pay) return guard(() => paymentSheet([...(S.data[tab().id].items || S.data[tab().id].recent)].find(t => t.id === d.pay)), b);
  if (d.kick) return guard(async () => { await api('DELETE', '/auth/sessions/' + d.kick); toast(d.kick === 'others' ? 'Signed out everywhere else' : 'Signed out of that device'); await load(); }, b);
  if (d.fire) return confirmSheet(`Remove ${d.name}?`, 'They are signed out at once and can’t log sales any more. Sales already logged stay.', 'Remove', async () => { await api('DELETE', '/staff/' + d.fire); closeSheet(); toast(`${d.name} was removed`); await load(); });
  if (d.drop) return confirmSheet(`Remove ${d.name}?`, 'They are signed out at once and need a new setup code to come back.', 'Remove', async () => { await api('DELETE', '/admin/users/' + d.drop); closeSheet(); toast(`${d.name} was removed`); await load(); });
  if (d.tg) return guard(async () => { await api('POST', `/admin/shops/${encodeURIComponent(d.tg)}/app-only`, { on: b.getAttribute('aria-checked') !== 'true' }); await load(); }, b);
  if (d.code) { S.shopId = d.code; const s = S.data.shops.shops.find(x => x.id === d.code); return formSheet('ownerCode', `Setup code for ${s.name}`, 'For the shop’s owner. A code for a number that is already set up resets that account, so check who is asking.', () => h`${field('name', 'Owner’s name', 'autocomplete="off" maxlength="60" required')}${field('phone', 'Phone number', 'type="tel" autocomplete="off" required')}`, 'Make the code'); }
});
document.addEventListener('input', e => { if (e.target.id && !S.in) S.f[e.target.id] = e.target.value; });
['pointerover', 'pointerdown'].forEach(t => document.addEventListener(t, e => { const c = e.target.closest?.('[data-read]'); if (c) $('#read').textContent = c.dataset.read; }));
document.addEventListener('keydown', e => {
  if (!S.sheet) return; if (e.key === 'Escape') return closeSheet();
  if (S.sheet === pinSheet && !e.ctrlKey && !e.metaKey) { if (/^\d$/.test(e.key)) pinKey(e.key); else if (e.key === 'Backspace') pinKey('x'); }
});
// The figures were worked out with the old budget, so they are loaded again when they are next opened
const newBudget = d => { S.data = { budget: d }; closeSheet(); draw(); };
const planned = v => { const n = amount(v.planned); if (!(n >= 0)) throw new ApiError('validation', 'Type the amount in numbers, like 50 or 0.'); return n; };
// Forms inside a sheet, and the sale form. Each returns when saved
const SAVE = {
  async sale(v) {
    const n = amount(v.amount), item = v.item.trim(); if (!(n > 0)) throw new ApiError('validation', 'Type the amount in numbers, like 100 or 12.50.');
    const same = JSON.stringify([item, n]); if (S.sale !== same) { S.sale = same; S.saleId = rid(); }   // the same sale sent twice after a lost connection is logged once
    S.data.cash = await api('POST', '/cash', { type: 'sale', request_id: S.saleId, item, amount: n }); S.sale = null; delete S.data.home; draw.keep = false; toast(`${item}, ${ghs(n)} saved`);
  },
  async saleFix(v) {
    const n = amount(v.fixAmount), item = v.fixItem.trim(); if (!(n > 0)) throw new ApiError('validation', 'Type the amount in numbers, like 100 or 12.50.');
    newCash(await api('POST', '/cash', { type: 'fix', request_id: rid(), id: S.fix.id, day: S.day, item, amount: n })); toast('The sale was corrected');
  },
  async count(v) { const n = amount(v.counted); if (!(n >= 0)) throw new ApiError('validation', 'Type the amount in numbers, like 480.'); S.data.cash = await api('POST', '/cash', { type: 'count', request_id: S.countId, amount: n, day: S.day, ...(v.person ? { person: v.person } : {}) }); delete S.data.home; closeSheet(); },
  async budgetAdd(v) {
    const category = v.category.trim(); if (S.data.budget.lines.some(l => l.category.toLowerCase() === category.toLowerCase())) throw new ApiError('validation', 'You already have that category.');
    newBudget(await api('POST', '/budget', { action: 'save', category, type: S.line.type, planned: planned(v) })); toast(`${category} was added`);
  },
  async budgetEdit(v) { newBudget(await api('POST', '/budget', { action: 'save', category: S.line.category, type: S.line.type, planned: planned(v) })); toast('Saved'); },
  async move(v) {
    if (v.category === S.pay.category) return closeSheet();
    const { item } = await api('POST', '/transactions/category', { id: S.pay.id, category: v.category }), at = tab().id;
    for (const l of [S.data.pay?.items, S.data.home?.recent]) { const i = l ? l.findIndex(t => t.id === item.id) : -1; if (i >= 0) l[i] = item; }
    closeSheet(); toast(`Now counts under ${item.category}`); if (at === 'home') load(); else delete S.data.home;
  },
  async staff(v) { const r = await api('POST', '/staff', { name: v.name, phone: v.phone }); closeSheet(); codeSheet(r, r.name); load(); },
  async shop(v) { const r = await api('POST', '/admin/shops', { name: v.name, owner_name: v.owner_name, phone: v.phone }); closeSheet(); codeSheet(r, 'the owner', r.existed ? `${r.shop.name} was already on your list, so nothing was added twice.` : `${r.shop.name} was added. Its budget starts with example amounts, which the owner can change in the app.`); load(); },
  async ownerCode(v) { const r = await api('POST', '/admin/codes', { shop_id: S.shopId, name: v.name, phone: v.phone }); closeSheet(); codeSheet(r, 'the owner'); },
  async newPassword(v) { await api('POST', '/auth/change', { password: v.password, new_password: v.new_password }); closeSheet(); toast('Password changed'); load(); },
  async newPin(v) { await api('POST', '/auth/change', { password: v.password, new_pin: v.new_pin }); closeSheet(); toast('PIN changed'); load(); }
};
document.addEventListener('submit', async e => {
  e.preventDefault(); const k = e.target.dataset.form, v = {}; e.target.querySelectorAll('input,select').forEach(i => { v[i.id] = i.value; });
  if (k === 'ask') { draw.keep = false; return ask(v.q); } if (S.busy) return;
  const inApp = !!SAVE[k], paint = () => { if (inApp && S.sheet && S.sheet !== pinSheet) drawSheet(); else draw(); }; if (!inApp) Object.assign(S.f, v);
  S.busy = true; S.err = ''; paint(); let bad = '';
  try { await (inApp ? SAVE[k](v) : SUBMIT[k]()); } catch (x) { if (x.code !== 'handled') { if (!x.code) console.error(x); bad = x.code ? x.message : 'Something went wrong. Try again.'; } }
  S.busy = false; if (S.in && !inApp) return; S.err = bad; if (inApp && !S.in) return; paint(); if (inApp && k === 'count' && !S.sheet) draw(); if (k === 'sale' && !bad) { S.err = ''; }
});
async function ask(q) { if (S.busy) return; S.chat.push({ me: 1, t: q }); S.busy = true; draw(); let t; try { t = (await api('POST', '/ask', { text: q })).text; } catch (e) { t = e.code === 'handled' ? 'Enter your PIN to get an answer.' : e.message; } S.busy = false; if (S.in) { S.chat.push({ t }); draw(); } }
addEventListener('popstate', e => { if (!S.in || !S.me) return; closeSheet(); open(e.state?.tab || tabs()[0].id, false); });
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });   // the Back button must not bring figures back after signing out

/* ---------- an untouched screen signs itself out ---------- */
let touched = Date.now();
['pointerdown', 'keydown', 'wheel'].forEach(t => document.addEventListener(t, () => { touched = Date.now(); }, { capture: true, passive: true }));
const watch = () => {
  if (!S.in || S.busy) return; const now = Date.now();
  if (now - touched > IDLE_MS) { api('POST', '/auth/logout', { idle: true }).catch(() => {}); return signedOut('You were signed out because the screen was not touched for 10 minutes.'); }
  if (now - lastCall > 3 * 60e3 && touched > lastCall) api('GET', '/me').catch(() => {});   // reading and scrolling count as using it
};
setInterval(watch, 10e3);
let left = today();
document.addEventListener('visibilitychange', () => { if (document.hidden) { left = today(); if (S.update && !S.sheet && !S.busy) applyUpdate(); return; } watch(); if (S.in && S.me && !S.sheet && !S.busy && S.tab !== 'settings') { if (S.day === left) S.day = today(); load(); } });

/* ---------- opening ---------- */
function endSplash() { $('#splash')?.remove(); try { sessionStorage.setItem('opened', '1'); } catch { /* private mode */ } }
{ const by = $('.by'), b = document.createElement('b'); by.textContent = CFG.creditText + ' '; b.textContent = CFG.builtBy; by.append(b);
  let again = false; try { again = !!sessionStorage.getItem('opened'); } catch { /* private mode */ }
  const s = $('#splash'); s.addEventListener('click', endSplash); s.addEventListener('animationend', e => { if (e.animationName === 'bye') endSplash(); });
  if (again) endSplash(); else if (matchMedia('(prefers-reduced-motion:reduce)').matches) { s.classList.add('still'); setTimeout(endSplash, 1200); } else { s.classList.add('play'); setTimeout(endSplash, 6000); } }
draw(); loadMe(true);

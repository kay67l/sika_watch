'use strict';
/* Sika Watch, the phone app's screens. The Android shell (window.Native) keeps the sign-in token and makes every
   network call, so this page never sees the token. In a normal browser the page only runs the sample shop. */
const CFG = window.SIKA, N = window.Native || null, $ = s => document.querySelector(s);

/* ---------- drawing: h`` escapes everything that is put in, unless it is already h`` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join('') : v === false || v == null ? '' : esc(v);
const h = (t, ...v) => new Safe(t.reduce((a, s, i) => a + val(v[i - 1]) + s));
const put = (el, x) => { el.innerHTML = val(x); el.querySelectorAll('[data-w]').forEach(e => { e.style.width = e.dataset.w + '%'; }); };
const P = {
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', pay: '<path d="M7 4v15M7 19l-3-3M7 19l3-3M17 20V5M17 5l-3 3M17 5l3 3"/>', cash: '<rect x="3" y="6.500" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6.500 12h.01M17.500 12h.01"/>', ask: '<path d="M4 5.500h16v11h-9l-4.500 3.500v-3.500H4z"/>', check: '<path d="M12 3l7.500 2.500V12c0 4.500-3 7.500-7.500 9-4.500-1.500-7.500-4.500-7.500-9V5.500z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', left: '<path d="M14.500 5.500L8 12l6.500 6.500"/>', right: '<path d="M9.500 5.500L16 12l-6.500 6.500"/>', down: '<path d="M6 9.500l6 6 6-6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', send: '<path d="M4 12l16-8-6 16-3-7z"/>', del: '<path d="M9 6h11v12H9l-6-6zM12 10l4 4M16 10l-4 4"/>', warn: '<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>', ok: '<path d="M4.500 12.500l5 5 10-11"/>', stock: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>', out: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>' };
const ic = n => new Safe(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.check}</svg>`);
const tpl = (id, cls) => new Safe($('#' + id).innerHTML.replace('<svg', `<svg class="${cls}" aria-hidden="true"`));
const money = (n, sign) => (sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '') + Math.abs(Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const ghs = n => 'GHS ' + money(n);
const ymd = d => d.toISOString().slice(0, 10), today = () => ymd(new Date());   // Ghana is UTC+0
const shift = (day, n) => ymd(new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5));
const dayName = d => d === today() ? 'Today' : d === shift(today(), -1) ? 'Yesterday' : new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');

/* ---------- talking to the backend ---------- */
let demo = null; const waiting = new Map(); let callId = 0;
window.__done = (id, status, json) => { const f = waiting.get(id); if (f) { waiting.delete(id); f(status, json); } };
const raw = (method, path, body) => new Promise(done => {
  if (demo) return setTimeout(() => { const r = demo.handle(method, path, body || {}); done([r.status, JSON.parse(JSON.stringify(r.json))]); }, window.SIKA_FAST ? 0 : 180);
  if (!N) return done([0, null]);
  const id = String(++callId); waiting.set(id, (s, j) => done([s, j])); if (method === 'FILE') return N.download(id, path, body.name); N.call(id, method, path, body ? JSON.stringify(body) : '');
});
class ApiError extends Error { constructor(code, message) { super(message); this.code = code; } }
const PLAIN = { offline: 'You are offline. Turn on data or Wi-Fi and try again.', upstream: 'Sika Watch could not reach your shop records. Try again in a minute.', rate_limited: 'Too many tries. Wait a minute, then try again.' };
async function api(method, path, body) {
  const [status, json] = await raw(method, path, body);
  if (status >= 200 && status < 300) return json || {};
  const e = (json && json.error) || {}, code = e.code || (status ? 'upstream' : 'offline');
  if (S.in && code === 'session_locked') { lock(); throw new ApiError('handled', ''); }
  if (S.in && (code === 'unauthorized' || code === 'session_expired')) { signedOut(/^\/auth\/(pin|unlock)$/.test(path) && e.message || 'You have been signed out. Sign in again to carry on.', true); throw new ApiError('handled', ''); }
  if (code === 'subscription_required') { unpaid(e.message); throw new ApiError('handled', ''); }
  if (code === 'pin_required') { if (await askPin(e.message)) return api(method, path, body); throw new ApiError('handled', ''); }
  throw new ApiError(code, PLAIN[code] || e.message || 'Something went wrong. Try again.');
}

/* ---------- state ---------- */
const S = { in: false, locked: false, me: null, agent: 'momo', tab: 'home', day: today(), data: {}, chat: [], door: 'welcome', f: {}, err: '', busy: false, away: 0, sheet: null };
const info = () => { try { return N ? JSON.parse(N.info()) : {}; } catch (e) { return {}; } };
const seen = { get: () => Number(N ? N.get('news') : 0) || 0, set: v => N && N.set('news', String(v)) };

/* ---------- the agents this version of the app knows. A new agent = a new entry here ---------- */
const AGENTS = {
  momo: { icon: 'pay', about: 'MoMo payments, cash sales and your daily budget', tabs: [
    { id: 'home', label: 'Today', icon: 'home', view: viewHome, load: day => api('GET', '/summary?day=' + day) },
    { id: 'pay', label: 'Payments', icon: 'pay', view: viewPay, load: day => api('GET', '/transactions?day=' + day) },
    { id: 'cash', label: 'Cash', icon: 'cash', staff: true, view: viewCash, load: day => api('GET', '/cash?day=' + day) },
    { id: 'ask', label: 'Ask', icon: 'ask', view: viewAsk }] }
};
const staff = () => S.me && S.me.user.role === 'staff';
const when = iso => { const t = new Date(iso); return isNaN(t) ? '' : `${dayName(ymd(t))}, ${t.toISOString().slice(11, 16)}`; };   // the backend's times are ISO, and Ghana is UTC+0
const longDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const tabs = () => (AGENTS[S.agent] || AGENTS.momo).tabs.filter(t => !staff() || t.staff);
const tab = () => tabs().find(t => t.id === S.tab) || tabs()[0];

/* ---------- the privacy notice and the client agreement. The words come from the backend, the owner agrees once for each version ---------- */
const legalLinks = h`<p class="small soft legal">How we use your details: <button type="button" class="link" data-legal="privacy">Privacy notice</button></p>`;
async function readLegal(k) {
  S.legal = S.legal || await api('GET', '/legal'); const d = S.legal[k];
  sheet(() => h`<h2>${d.title}</h2>${S.legal.draft && h`<p class="note warn"><b>DRAFT. This is example wording, not the final text.</b></p>`}<div class="terms">${d.sections.map(x => h`<h3>${x.title}</h3><p>${x.text}</p>`)}</div><button class="btn go" data-act="close">Close</button>`);
}
const viewAgree = () => h`<div class="door"><h1>Before you start</h1><p class="soft">Please read these. They say what Sika Watch keeps about you and your shop, and what we agree with each other.</p>${S.legal && S.legal.draft && h`<p class="note warn"><b>DRAFT wording, for testing only.</b></p>`}<div class="rows">${['privacy', 'agreement'].map(k => h`<button class="row" data-legal="${k}"><div class="m"><b>${k === 'privacy' ? 'Privacy notice' : 'Client agreement'}</b><p>${k === 'privacy' ? 'What we keep and why' : 'What you get, pay and do'}</p></div>${ic('right')}</button>`)}</div><label class="agreebox"><input type="checkbox" id="agree" ${S.ticked && h`checked`}><span>I have read the client agreement, and <b>I agree</b> to it for my shop.</span></label><p class="err" role="alert">${S.err}</p><div class="push"></div><button class="btn go" data-act="agree">Continue</button><button class="btn txt" data-act="signOut">Sign out</button></div>`;

/* ---------- signed-out screens ---------- */
const field = (id, label, attrs, hint, cls = '') => h`<div class="field ${cls}"><label for="${id}">${label}</label><input id="${id}" name="${id}" value="${S.f[id] || ''}" ${new Safe(attrs)}>${hint && h`<span class="hint">${hint}</span>`}</div>`;
const CODE = 'inputmode="numeric" autocomplete="one-time-code" maxlength="12" required';
const door = (title, text, body, button, step) => h`<div class="door"><button class="back" data-act="back" aria-label="Back">${ic('left')}</button>${step && h`<div class="steps" role="img" aria-label="Step ${step} of 5">${[1, 2, 3, 4, 5].map(i => h`<i class="${i <= step ? 'on' : ''}"></i>`)}</div>`}
  <h1>${title}</h1>${text && h`<p class="soft">${text}</p>`}<form data-form="${S.door}">${body}<p class="err" role="alert">${S.err}</p><div class="push"></div><button class="btn go" ${S.busy ? new Safe('disabled') : ''}>${S.busy ? 'One moment…' : button}</button></form></div>`;
const DOORS = {
  welcome: () => h`<div class="door welcome">${tpl('t-icon-dark', 'mark')}${tpl('t-word', 'word')}<p>Know where every cedi goes</p>${S.err && h`<div class="err" role="alert">${S.err}</div>`}<div class="stack"><button class="btn go" data-go="code">Set up with my code</button><button class="btn ton" data-go="login">Sign in</button><button class="btn txt" data-act="demo">Look around a sample shop</button></div></div>`,
  code: () => door('Set up your shop', 'Type the setup code Sika Watch gave you. It works once.', h`${field('code', 'Setup code', 'autocapitalize="characters" autocomplete="off" required')}${field('phone', 'Your phone number', 'type="tel" autocomplete="tel" placeholder="024 123 4567" required', 'You will sign in with this number.')}${legalLinks}`, 'Next', 1),
  password: () => door('Choose a password', 'Use at least 10 characters. Three or four ordinary words together work well.', field('password', 'Password', 'type="password" autocomplete="new-password" minlength="10" required'), 'Next', 2),
  pin: () => door('Choose a 6-digit PIN', 'The PIN opens the app and protects past days, reports and confirmations. Don’t use your MoMo PIN.', h`${field('pin', 'PIN', 'type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required', '', 'code')}${field('pin2', 'Same PIN again', 'type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required', '', 'code')}`, 'Next', 3),
  totp: () => door('Add a second lock', 'An authenticator app, such as Google Authenticator, makes a new code every 30 seconds. Nobody can sign in without it, even with your password.', h`<button type="button" class="btn ton" data-act="openAuth">Open my authenticator app</button><div class="field"><b>Or add this key by hand</b><div class="key">${(S.f.secret || '').replace(/(.{4})/g, '$1 ')}</div><button type="button" class="link" data-act="copyKey">Copy the key</button></div>${field('totp', 'Code from the app', CODE, '', 'code')}`, 'Turn it on', 4),
  recovery: () => h`<div class="door"><div class="steps" role="img" aria-label="Step 5 of 5">${[1, 2, 3, 4, 5].map(() => h`<i class="on"></i>`)}</div><h1>Write these codes down</h1><p class="soft">If you lose your phone, one of these gets you in instead of the authenticator code. Each works once. Keep them on paper, away from the phone.</p><div class="key codes">${(S.f.codes || []).map(c => h`<span>${c}</span>`)}</div><div class="push"></div><button class="btn go" data-act="enter">I have written them down</button></div>`,
  login: () => door('Sign in', '', h`${field('phone', 'Phone number', 'type="tel" autocomplete="tel" required')}${field('password', 'Password', 'type="password" autocomplete="current-password" required')}`, 'Next'),
  twofa: () => door('Enter your code', 'Open your authenticator app and type the 6 numbers for Sika Watch. A recovery code works too.', field('totp', 'Code', 'autocapitalize="characters" autocomplete="one-time-code" maxlength="12" required', '', 'code'), 'Sign in')
};
const BACK = { code: 'welcome', login: 'welcome', password: 'code', pin: 'password', totp: 'pin', twofa: 'login' };
const DEVICE = { client: 'mobile', device_name: info().device || 'Phone' };
const SUBMIT = {
  code: () => go('password'), password: () => go('pin'),
  async pin() { if (!/^\d{6}$/.test(S.f.pin)) throw new ApiError('', 'The PIN must be 6 numbers.'); if (S.f.pin !== S.f.pin2) throw new ApiError('', 'The two PINs are not the same.'); if (/^(\d)\1+$/.test(S.f.pin) || '01234567890 09876543210'.includes(S.f.pin)) throw new ApiError('', 'That PIN is too easy to guess. Choose another.');
    let r; try { r = await api('POST', '/auth/activate', { code: S.f.code.trim(), phone: S.f.phone, password: S.f.password, pin: S.f.pin }); } catch (e) { if (/phone number|setup code/i.test(e.message)) go('code'); else if (/password/i.test(e.message)) go('password'); throw e; } S.f.token = r.setup_token; S.f.uri = r.totp_uri; S.f.secret = r.totp_secret || (r.totp_uri.match(/secret=([A-Z2-7]+)/i) || [])[1]; go('totp'); },
  async totp() { let r; try { r = await api('POST', '/auth/activate/confirm', { setup_token: S.f.token, code: S.f.totp.trim(), ...DEVICE }); } catch (e) { if (/setup code/i.test(e.message)) { delete S.f.code; go('code'); } throw e; } S.f = { codes: r.recovery_codes }; go('recovery'); },
  async login() { const r = await api('POST', '/auth/login', { phone: S.f.phone, password: S.f.password, ...DEVICE }); S.f = { phone: S.f.phone, challenge: r.challenge }; go('twofa'); },
  async twofa() { await api('POST', '/auth/2fa', { challenge: S.f.challenge, code: S.f.totp.trim(), ...DEVICE }); await enter(); }
};
function go(d) { S.door = d; S.err = ''; draw(); const i = $('#view input'); if (i && d !== 'totp') i.focus(); }
async function enter() { S.f = {}; S.ticked = false; S.in = true; S.locked = false; S.tab = ''; S.data = {}; S.day = today(); S.me = null; draw(); await loadMe(); }
async function loadMe() { try { const me = await api('GET', '/me'); if (me.user.role === 'admin') return signedOut('This is an admin account. Please use the web app for it.'); S.me = me; S.tab = tab().id; S.meErr = ''; if (me.agreement && me.agreement.needed) { S.legal = S.legal || await api('GET', '/legal').catch(() => null); return draw(); } draw(); load(); if (!staff()) getSub(); linkPhone(); setTimeout(news, 600); } catch (e) { if (e.code !== 'handled') { S.meErr = e.message; draw(); } } }
// A separate, weaker key for work in the background: it can send MoMo SMS and read alerts, nothing else
const linkPhone = () => { if (!N || demo || staff()) return; const i = info(); if (!i.linked) raw('POST', '/devices', { name: DEVICE.device_name }).then(() => { if (S.in && !S.locked) draw(); }); };
const linkSms = async () => { await api('POST', '/devices', { name: DEVICE.device_name, sms: true }); N.sendNow(); draw(); };
function signedOut(msg, keep = false) { closeSheet(false); if (N && !demo) N.signedOut(keep); demo = null; Object.assign(S, { unpaid: '', sub: null, in: false, locked: false, me: null, data: {}, chat: [], f: {}, busy: false }); S.door = 'welcome'; S.err = msg || ''; draw(); }

/* ---------- PIN: opening the app, and before anything sensitive ---------- */
let pin = '', pinDone = null, pinBusy = false;
const pad = () => h`${demo && h`<p class="small soft">The sample shop’s PIN is 246810</p>`}<div class="dots" aria-label="${pin.length} of 6 numbers typed">${[0, 1, 2, 3, 4, 5].map(i => h`<i class="${i < pin.length ? 'on' : ''}"></i>`)}</div><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => h`<button data-pin="${n}">${n}</button>`)}<span></span><button data-pin="0">0</button><button class="ghost" data-pin="x" aria-label="Delete">${ic('del')}</button></div>`;
const viewLock = () => h`<div class="door"><div class="push"></div><div class="pinbox">${tpl('t-icon', 'mark')}<h1>Enter your PIN</h1><p class="err" role="alert">${S.err}</p>${pad()}</div><div class="push"></div><button class="btn txt" data-act="signOut">Sign out</button></div>`;
function lock() { if (!S.in || S.locked) return; closeSheet(false); S.locked = true; S.data = {}; S.chat = []; pin = ''; S.err = ''; draw(); }
function askPin(msg) { return new Promise(done => { pin = ''; pinDone = done; S.err = ''; sheet(() => h`<div class="pinbox"><h2>Enter your PIN</h2><p class="soft">${msg || 'This part is protected.'}</p><p class="err" role="alert">${S.err}</p>${pad()}<button class="btn txt" data-act="close">Not now</button></div>`); }); }
async function pinKey(k) {
  if (pinBusy) return; S.err = ''; if (k === 'x') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
  const redraw = () => S.sheet ? drawSheet() : draw(); redraw();
  if (pin.length < 6) return;
  pinBusy = true; const p = pin; pin = '';
  try {
    if (S.locked) { await api('POST', '/auth/unlock', { pin: p }); pinBusy = false; S.locked = false; draw(); if (S.me && S.unpaid && !staff()) { S.paying = false; getSub(true); } else if (S.me && !(S.me.agreement && S.me.agreement.needed)) load(); else await loadMe(); }
    else { await api('POST', '/auth/pin', { pin: p }); pinBusy = false; const d = pinDone; pinDone = null; closeSheet(false); if (d) d(true); }
  } catch (e) { pinBusy = false; if (e.code === 'handled') return; S.err = e.message; redraw(); const d = $('.dots'); if (d) d.classList.add('no'); }
}

/* ---------- paying for Sika Watch. The backend decides who has paid; this only shows it ---------- */
function unpaid(msg) { if (!S.in || S.locked) return; closeSheet(false); S.data = {}; S.chat = []; S.unpaid = msg; draw(); if (!staff()) getSub(); }
async function getSub(now) {
  try { S.sub = await api('GET', '/subscription' + (now ? '?refresh=1' : '')); S.subErr = ''; } catch (e) { if (e.code === 'handled') return; S.subErr = e.message; }
  if (S.unpaid && S.sub && S.sub.active) { S.unpaid = ''; toast('Thank you. Your shop is open.'); draw(); return load(); }
  if (S.sheet === subPaint) drawSheet(); else if (!S.locked && !S.sheet && (S.unpaid || tab().id === 'home' && subNote())) draw();
}
function subNote() {
  const s = S.sub; if (!s || !s.active || !s.until) return ''; const left = Math.round((Date.parse(s.until) - Date.parse(today())) / 864e5), days = `${left} ${left === 1 ? 'day' : 'days'}`;
  if (s.free) return note(left <= 2 ? 'warn' : 'info', 'ok', `Free until ${longDay(s.until)}`, left === 0 ? 'Today is the last free day. Pay to keep your figures open.' : `${days} left. You pay nothing until then.`, 'data-act="sub"');
  return left <= 5 ? note('warn', 'warn', left === 0 ? 'Your subscription ends today' : `Your subscription ends in ${days}`, 'Pay now so that nothing stops.', 'data-act="sub"') : '';
}
const payBox = () => { const u = S.sub; if (!u) return S.subErr ? h`<p class="err" role="alert">${S.subErr}</p>` : h`<div class="sk"></div>`; const n = S.months || 1;
  return h`${!u.blocked && u.price > 0 && h`<p class="big"><small>${u.currency}</small>${money(u.price * n)}</p>${u.online ? h`<div class="months" role="group" aria-label="How many months">${[1, 3, 6, 12].map(m => h`<button data-months="${m}" aria-pressed="${m === n ? 'true' : 'false'}">${m} ${m === 1 ? 'month' : 'months'}</button>`)}</div><button class="btn go" data-act="pay">Pay now</button>` : h`<p class="soft">for one month</p>`}`}${!u.blocked && u.how_to_pay && h`<div class="note info">${ic('cash')}<div><b>How to pay</b><span class="lines">${u.how_to_pay}</span></div></div>`}${u.whatsapp && h`<button class="btn ton" data-act="whatsapp">Message Sika Watch on WhatsApp</button>`}`; };
const viewUnpaid = () => h`<div class="wrap pay"><h1>${staff() ? 'Closed for now' : S.sub && S.sub.blocked ? 'Account stopped' : 'Open your shop'}</h1><p>${S.unpaid}</p>${!staff() && h`${payBox()}${info().sms && h`<p class="soft small">MoMo messages from this phone are still being saved, so your records will have no gap.</p>`}`}<button class="btn ${staff() ? 'ton' : 'txt'}" data-act="paid">${staff() ? 'Try again' : 'I have paid'}</button></div>`;
const subPaint = () => h`<h2>Your subscription</h2>${S.sub && S.sub.until && h`<p class="soft">${S.sub.free ? 'Free' : 'Paid'} until ${longDay(S.sub.until)}.${S.sub.free ? ' If you pay earlier, the paid month starts after the free days.' : ''}</p>`}${payBox()}<button class="btn txt" data-act="close">Close</button>`;

/* ---------- staff: the owner makes a code, the staff member sets up their own phone with it ---------- */
let team = null, newCode = null;
const staffPaint = () => h`<h2>Staff</h2>${newCode ? h`<p>Give this code to ${newCode.name}. They type it under “Set up with my code”, with their own phone number.</p><div class="key">${newCode.code}</div><p class="soft small">It works once, until ${when(newCode.expires_at)}.</p>` : h`<p class="soft">Staff can only log cash sales and see their own sales of the day.</p>`}
  <div class="rows">${!team ? h`<div class="row soft">Loading…</div>` : team.length ? team.map(p => h`<div class="row"><div class="m"><b>${p.name}</b><p>${p.phone}</p></div><button class="link dan" data-unstaff="${p.id}">Remove</button></div>`) : h`<div class="row soft">Nobody has set up a staff phone yet.</div>`}</div>
  ${newCode ? h`<button class="btn ton" data-act="staff">Add another person</button>` : h`<form class="sec" data-form="staff">${field('sname', 'Name', 'autocomplete="off" maxlength="40" required')}${field('sphone', 'Phone number', 'type="tel" autocomplete="off" required')}<p class="err" role="alert">${S.err}</p><button class="btn go">Make a code</button></form>`}<button class="btn txt" data-act="close">Close</button>`;
async function staffSheet() { sheet(staffPaint); const r = await api('GET', '/staff'); team = r.staff; if (S.sheet === staffPaint) { const v = ['sname', 'sphone'].map(i => $('#' + i) && $('#' + i).value); drawSheet(); if (!newCode) { $('#sname').value = v[0] || ''; $('#sphone').value = v[1] || ''; } } }

/* ---------- the budget: one row of the shop's Google Sheet is changed at a time ---------- */
const B = { lines: null, edit: null, sure: false };   // edit: the row being changed; {} is a new one
const KIND = { income: 'Money in', expense: 'Money out', transfer: 'Not counted as spending' };
const budgetPaint = () => { const e = B.edit, isNew = e && !e.category;
  if (!e) return h`<h2>Your budget</h2><p class="soft">Amounts are for one day. Changes are saved to your Google Sheet too.</p>${B.lines ? h`<div class="rows">${B.lines.map(l => h`<button class="row" data-budget="${l.category}"><div class="m"><b>${l.category}</b><p>${KIND[l.type] || ''}</p></div><span class="num">${money(l.planned)}</span>${ic('right')}</button>`)}</div><button class="btn ton" data-act="budgetNew">Add a category</button>` : h`<div class="sk"></div>`}<button class="btn txt" data-act="close">Close</button>`;
  if (B.sure) return h`<h2>Delete ${e.category}?</h2><p>It is removed from your budget and your Google Sheet. Its payments are kept, and are counted under ${e.type === 'income' ? 'Other income' : 'Other'}.</p><button class="btn ton dan" data-act="budgetDelete">Delete ${e.category}</button><button class="btn txt" data-act="budgetKeep">Keep it</button>`;
  return h`<h2>${isNew ? 'Add a category' : e.category}</h2><form class="sec" data-form="budget">${isNew && h`${field('bname', 'Name', 'autocomplete="off" maxlength="40" required')}<div class="months" role="group" aria-label="What is it for">${['expense', 'income'].map(k => h`<button type="button" data-kind="${k}" aria-pressed="${k === B.kind ? 'true' : 'false'}">${KIND[k]}</button>`)}</div>`}${field('bamount', 'Amount a day, GHS', 'inputmode="decimal" autocomplete="off" required')}<p class="err" role="alert">${S.err}</p><button class="btn go">Save</button></form>${!isNew && !e.fixed && h`<button class="btn txt dan" data-act="budgetSure">Delete this category</button>`}<button class="btn txt" data-act="budgetList">Back</button>`; };
const typed = () => ({ n: $('#bname') ? $('#bname').value : '', a: $('#bamount') ? $('#bamount').value : '' });
const retype = v => { if ($('#bname')) $('#bname').value = v.n; if ($('#bamount')) $('#bamount').value = v.a; };
function budgetList() { Object.assign(B, { edit: null, sure: false }); S.err = ''; sheet(budgetPaint); }
function budgetEdit(l) { Object.assign(B, { edit: l, sure: false, kind: 'expense', id: rid() }); S.err = ''; sheet(budgetPaint); if (l.category) $('#bamount').value = l.planned; $(l.category ? '#bamount' : '#bname').focus(); }
async function budgetSend(body, said) {   // the PIN sheet may take this one's place, so what was typed is put back
  const v = typed(); if (S.busy) return; S.busy = true;
  try { B.lines = (await api('POST', '/budget', { request_id: B.id, ...body })).lines; S.busy = false; toast(said); delete S.data.home; budgetList(); draw(); load(); }
  catch (x) { S.busy = false; if (!S.in || S.locked || S.unpaid) return; S.err = x.code === 'handled' ? '' : x.message; B.sure = false; sheet(budgetPaint); retype(v.a || v.n ? v : { n: '', a: B.edit.planned ?? '' }); }
}

/* ---------- the shop screens ---------- */
const dayBar = () => h`<div class="day"><button class="ib" data-day="-1" aria-label="Day before">${ic('left')}</button><b>${dayName(S.day)}</b><button class="ib" data-day="1" aria-label="Day after" ${S.day >= today() ? new Safe('disabled') : ''}>${ic('right')}</button></div>`;
const txIn = t => h`<div class="m"><b>${t.party || 'Unknown'}</b><p>${t.time} · ${t.category}${t.fee ? h` · fee ${money(t.fee)}` : ''}</p></div><span class="num ${t.direction === 'in' ? 'in' : ''}">${money(t.direction === 'in' ? t.amount : -t.amount, true)}</span>`;
const movable = t => t.id && !/^cash( sale)?$/i.test(t.kind || '');   // cash sales are always sales
const txRow = t => movable(t) ? h`<li><button class="row" data-tx="${t.id}" aria-label="${t.party || 'Unknown'}, ${money(t.amount)}, ${t.category}. Change category">${txIn(t)}</button></li>` : h`<li class="row">${txIn(t)}</li>`;
let moving = null;
const movePaint = () => { const t = moving, ok = B.lines && B.lines.filter(l => (l.type === 'income') === (t.direction === 'in')); return h`<h2>${t.party || 'Unknown'}</h2><p class="soft">${ghs(t.amount)} ${t.direction === 'in' ? 'received' : 'paid'} at ${t.time}${t.reference ? h`. Reference: ${t.reference}` : ''}</p><p>Which category does it belong to?</p>${ok ? h`<div class="rows">${ok.map(l => h`<button class="row" data-move="${l.category}"><div class="m"><b>${l.category}</b></div>${l.category === t.category && h`<span class="in" aria-label="Now">${ic('ok')}</span>`}</button>`)}</div>` : h`<div class="sk"></div>`}<button class="btn txt" data-act="close">Close</button>`; };
async function moveOpen(t) { moving = t; B.lines = null; sheet(movePaint); try { B.lines = (await api('GET', '/budget')).lines; if (S.sheet === movePaint) drawSheet(); } catch (e) { closeSheet(); throw e; } }
async function moveTo(category) { const t = moving; if (category === t.category) return closeSheet(); const { item } = await api('POST', '/transactions/category', { id: t.id, category }); const l = S.data.pay && S.data.pay.items, i = l ? l.findIndex(x => x.id === t.id) : -1; if (i >= 0) l[i] = item; delete S.data.home; closeSheet(); draw(); toast(`Moved to ${category}`); }
const note = (kind, icon, title, text, act) => act ? h`<button class="note ${kind}" ${new Safe(act)}>${ic(icon)}<div><b>${title}</b>${text}</div></button>` : h`<div class="note ${kind}">${ic(icon)}<div><b>${title}</b>${text}</div></div>`;
function viewHome(d) {
  const c = d.cash || {}, max = l => Math.max(l.planned, l.actual, 1);
  return h`<section class="hero"><div>${dayBar()}<p class="lab">Money in</p><p class="big"><small>GHS</small>${money(d.money_in)}</p><p class="lab">MoMo ${money(d.momo_in)} and cash ${money(d.cash_in)}</p>
    <div class="ledger"><div><span>Money out</span><span class="num">${money(d.money_out)}</span></div><div><span>Fees and tax</span><span class="num">${money(d.fees)}</span></div><div class="net"><span>Left after costs</span><span class="num">${money(d.net)}</span></div></div></div></section>
  <div class="wrap">${updateNote()}${subNote()}${waitNote()}${phonesNote(d.phones)}${oddNote()}${smsNote()}
    ${c.missing > 0 ? note('bad', 'warn', `${ghs(c.missing)} of cash is missing`, `Staff logged ${ghs(c.logged)}. You counted ${ghs(c.counted)}.`, 'data-tab="cash"') : c.logged > 0 && c.counted === null ? note('warn', 'cash', 'Count today’s cash', `Staff have logged ${ghs(c.logged)} in cash sales.`, 'data-tab="cash"') : c.counted !== null && c.extra > 0 ? note('warn', 'warn', `${ghs(c.extra)} more cash than logged`, 'A sale may not have been logged.', 'data-tab="cash"') : c.counted !== null && c.logged > 0 ? note('ok', 'ok', 'Cash is complete', `${ghs(c.counted)} counted.`) : ''}
    <section class="sec"><header><h2>Against your budget</h2><button class="link" data-act="report">Full report</button></header>${d.lines.length ? h`<div class="rows">${d.lines.map(l => h`<div class="bud"><div><b>${l.category}</b><span class="num ${l.type === 'expense' && l.variance < 0 ? 'badt' : ''}">${money(l.actual)} <span class="soft">of ${money(l.planned)}</span></span></div><span class="tr"><i class="${l.type === 'income' ? (l.variance >= 0 ? 'good' : '') : l.variance < 0 ? 'over' : ''}" data-w="${Math.round(100 * l.actual / max(l))}"></i></span>${l.type === 'expense' && l.variance < 0 ? h`<p class="small badt">${ghs(-l.variance)} over budget</p>` : ''}</div>`)}</div>` : h`<p class="empty">No budget set yet.</p>`}<button class="btn ton" data-act="budget">Change the budget</button></section>
    ${d.balance != null ? h`<p class="soft">Last MoMo balance seen: <b class="num">${ghs(d.balance)}</b></p>` : ''}</div>`;
}
function viewPay(d) { return h`<section class="hero"><div>${dayBar()}</div></section><div class="wrap">${d.items.length ? h`<ul class="rows">${d.items.map(txRow)}</ul>` : h`<p class="empty">No payments ${S.day === today() ? 'yet today' : 'on this day'}.</p>`}${d.cursor && h`<button class="btn ton" data-act="more">Show earlier payments</button>`}</div>`; }
function viewCash(d) {
  const own = !staff(), t = S.day === today();
  return h`<section class="hero"><div>${own && dayBar()}<p class="lab">${own ? 'Cash logged by staff' : 'Cash you logged today'}</p><p class="big"><small>GHS</small>${money(own ? d.logged : d.sales.reduce((a, s) => a + s.amount, 0))}</p></div></section><div class="wrap">
    ${own && d.counted !== null ? (d.missing > 0 ? note('bad', 'warn', `${ghs(d.missing)} is missing`, `You counted ${ghs(d.counted)}.`) : d.extra > 0 ? note('warn', 'warn', `${ghs(d.extra)} more than logged`, 'A sale may not have been logged.') : note('ok', 'ok', 'Cash is complete', `You counted ${ghs(d.counted)}.`)) : ''}
    ${t && h`<form class="sec" data-form="sale"><h2>Log a cash sale</h2><div class="two">${field('item', 'What was sold', 'autocomplete="off" maxlength="100" required')}${field('amount', 'GHS', 'inputmode="decimal" autocomplete="off" required')}</div><p class="err" role="alert">${S.err}</p><button class="btn go" ${S.busy ? new Safe('disabled') : ''}>Save sale</button></form>`}
    ${own && h`<section class="sec"><button class="btn ton" data-act="count">${d.counted === null ? 'Count the cash' : 'Count again'}</button></section>`}
    <section class="sec"><h2>Cash sales</h2>${d.sales.length ? h`<ul class="rows">${d.sales.slice().reverse().map(s => { const inner = h`<div class="m"><b>${s.item}</b><p>${s.time}${own && h` · ${s.person}`}</p></div><span class="num">${money(s.amount)}</span>`; return own && s.id ? h`<li><button class="row" data-sale="${s.id}" aria-label="${s.item}, ${money(s.amount)}. Correct this sale">${inner}</button></li>` : h`<li class="row">${inner}</li>`; })}</ul>` : h`<p class="empty">No cash sales logged${t ? ' yet' : ''}.</p>`}</section></div>`;
}
// Only the owner corrects a sale: staff who could would be able to hide missing cash
let fixing = null;
const fixPaint = () => { const f = fixing; return f.sure ? h`<h2>Remove this sale?</h2><p>${f.sale.item}, ${ghs(f.sale.amount)}, logged by ${f.sale.person} at ${f.sale.time}. The cash count is worked out again without it.</p><button class="btn ton dan" data-act="saleRemove">Remove it</button><button class="btn txt" data-act="saleKeep">Keep it</button>`
  : h`<h2>Correct this sale</h2><p class="soft">Logged by ${f.sale.person} at ${f.sale.time}</p><form class="sec" data-form="fix">${field('fitem', 'What was sold', 'autocomplete="off" maxlength="100" required')}${field('famount', 'GHS', 'inputmode="decimal" autocomplete="off" required')}<p class="err" role="alert">${S.err}</p><button class="btn go">Save</button></form><button class="btn txt dan" data-act="saleSure">Remove this sale</button><button class="btn txt" data-act="close">Close</button>`; };
function fixOpen(sale, v) { fixing = { sale, id: v ? fixing.id : rid(), sure: false }; if (!v) S.err = ''; sheet(fixPaint); $('#fitem').value = v ? v.item : sale.item; $('#famount').value = v ? v.amount : sale.amount; }
async function fixSend(body, said) {
  if (S.busy) return; S.busy = true; const v = $('#fitem') ? { item: $('#fitem').value, amount: $('#famount').value } : { item: fixing.sale.item, amount: fixing.sale.amount }, day = S.day;
  try { const d = await api('POST', '/cash', { request_id: fixing.id, id: fixing.sale.id, day, ...body }); S.busy = false; if (S.day === day) S.data.cash = d; delete S.data.home; closeSheet(); draw(); toast(said); }
  catch (x) { S.busy = false; if (!S.in || S.locked || S.unpaid) return; S.err = x.code === 'handled' ? '' : x.message; fixOpen(fixing.sale, v); }
}
/* ---------- a month's records as a file ---------- */
const R = { month: '', busy: false };
const months = () => { const [y, m] = today().split('-').map(Number); return [...Array(12)].map((_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7)); };
const monthName = m => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const recordsPaint = () => h`<h2>Download records</h2><p class="soft">Every payment and cash sale of one month, with the totals. Keep the file safe: anyone who has it can read it.</p><div class="field"><label for="month">Month</label><select id="month">${months().map(m => h`<option value="${m}" ${m === R.month ? new Safe('selected') : ''}>${monthName(m)}</option>`)}</select></div><p class="err" role="alert">${S.err}</p>${R.busy ? h`<p class="soft">Making your file…</p>` : h`<div class="two"><button class="btn ton" data-file="xlsx">Excel</button><button class="btn go" data-file="pdf">PDF</button></div>`}<button class="btn txt" data-act="close">Close</button>`;
async function recordsGet(format) {
  if (R.busy) return; R.month = $('#month').value; if (!N || demo) return toast('In the real app the file is saved to your phone here.'); R.busy = true; S.err = ''; drawSheet(); let said = '';
  try { const r = await api('FILE', `/records?month=${R.month}&format=${format}`, { name: `sika-watch-${R.month}.${format}` }); if (r.saved) said = 'Saved to your phone'; else if (r.failed) S.err = 'The file could not be saved. Try another folder.'; }
  catch (x) { S.err = x.code === 'handled' ? '' : x.message; }
  R.busy = false; if (!S.in || S.locked || S.unpaid) return; if (said) { closeSheet(); toast(said); } else { const e = S.err; sheet(recordsPaint); S.err = e; drawSheet(); }
}
const SUG = ['How much did I sell today?', 'What did I spend this week?', 'Who is my best customer?'];
function viewAsk() { return h`<div class="chat">${S.chat.length ? S.chat.map(m => h`<p class="${m.me ? 'me' : 'bot'}">${m.t}</p>`) : h`<h2>Ask about your money</h2><div class="sug">${SUG.map(q => h`<button data-ask="${q}">${q}</button>`)}</div>`}${S.busy && h`<p class="bot">Checking…</p>`}</div>`; }
const updateNote = () => { const u = demo ? null : info().update; if (!u) return ''; if (u.state === 'ready') return h`<div class="note info">${ic('phone')}<div><b>Version ${u.name} is ready</b>${u.notes}<button class="btn go" data-act="install">Restart to update</button></div></div>`; return ''; };
// Texts from the MoMo wallet whose wording this version doesn't know. They stay on the phone until the owner decides
const odd = () => { try { return N && !demo && !staff() ? JSON.parse(N.odd()) : []; } catch (e) { return []; } };
const oddNote = () => { const n = odd().length; return n ? note('warn', 'warn', n === 1 ? 'A MoMo text needs a look' : `${n} MoMo texts need a look`, 'Their wording is new to Sika Watch. Tap to say if they are payments.', 'data-act="odd"') : ''; };
const oddPaint = () => { const l = odd(); return h`<h2>Is this a payment?</h2><p class="soft">The networks change their wording now and then. Nothing here has left your phone.</p>${l.length ? l.map(m => h`<div class="rows"><div class="check"><p class="small soft">${m.from} · ${when(m.received_at)}</p><p class="lines">${m.text}</p><div class="two"><button class="btn ton" data-odd="no" data-id="${m.id}">Not a payment</button><button class="btn go" data-odd="yes" data-id="${m.id}">Send it in</button></div></div></div>`) : h`<p class="empty">Nothing left to look at.</p>`}<button class="btn txt" data-act="close">Close</button>`; };
// Payments saved on the phone that Sika Watch does not have yet
const pays = n => n === 1 ? '1 payment' : `${n} payments`;
const waitText = i => !i.waiting ? '' : !i.online || i.sendStatus === 0 ? `${pays(i.waiting)} waiting for internet` : `${pays(i.waiting)} waiting to be sent`;
// Another of the owner's phones that has stopped reading texts. This phone's own problem is told by waitNote
const phonesNote = l => (l || []).filter(x => !(N && x.name === info().device)).map(x => note('bad', 'warn', `${x.name} has stopped reading MoMo texts`, x.problem === 'permission' ? 'Android has taken the permission away. Open Sika Watch on that phone to give it back.' : `Last heard from ${when(x.since)}. Check that it is on, has internet and is signed in.`));
const waitNote = () => { const i = info(); if (!N || demo || staff()) return '';
  if (i.smsLost) return note('bad', 'warn', 'Sika Watch can’t read MoMo texts', 'Android has taken the permission away, so payments are not being logged. Tap to give it back.', 'data-act="fixSms"');
  if (i.sms && i.linked && i.smsLinked === false) return note('bad', 'warn', 'MoMo texts are not being sent', `${i.waiting ? pays(i.waiting) + ' saved on this phone. ' : ''}Tap and enter your PIN to turn sending back on.`, 'data-act="linkSms"');
  return i.waiting ? note('warn', 'phone', waitText(i), 'Saved safely on this phone. They go by themselves, even if you close the app or restart the phone. Tap to try now.', 'data-act="sendNow"') : ''; };
const smsNote = () => { const i = info(); return N && !demo && !staff() && !i.sms && N.get('smsAsked') !== '1' ? note('info', 'phone', 'Is the shop’s MoMo SIM in this phone?', 'Turn on MoMo SMS reading so payments log themselves.', 'data-act="settings"') : ''; };

function drawApp() {
  const t = tab(), d = S.data[t.id], a = (S.me.agents || []).find(x => x.id === S.agent) || { name: 'MoMo' };
  return h`${demo && h`<div class="demo"><span>Sample shop. Nothing here is real.</span><button data-act="endDemo">Leave</button></div>`}<header id="bar"><button class="who" data-act="agents" aria-label="${S.me.shop.name}, ${a.name}. Switch agent"><b>${S.me.shop.name}</b><span>${a.name}${ic('down')}</span></button><button class="ib" data-act="settings" aria-label="Settings">${ic('gear')}</button></header>
  <main>${S.unpaid ? viewUnpaid() : t.load && !d ? (S.err ? h`<div class="wrap">${note('bad', 'warn', 'Could not load this', S.err)}<button class="btn ton" data-act="retry">Try again</button></div>` : h`<div class="wrap" aria-label="Loading"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>`) : t.view(d)}</main>
  ${!S.unpaid && t.id === 'ask' && h`<form class="ask" data-form="ask"><input id="q" name="q" aria-label="Your question" placeholder="Type a question" autocomplete="off" maxlength="300" required><button aria-label="Send">${ic('send')}</button></form>`}
  ${!S.unpaid && tabs().length > 1 && h`<nav>${tabs().map(x => h`<button data-tab="${x.id}" ${x.id === t.id ? new Safe('aria-current="page"') : ''}>${ic(x.icon)}${x.label}</button>`)}</nav>`}`;
}
function draw() {
  if (N) N.bars(!S.in ? S.door !== 'welcome' : S.locked || !S.me);
  const m = $('main'), top = m && m.scrollTop, key = S.tab + S.day, v = $('#view');
  const keep = {}; if (S.in && !S.locked) v.querySelectorAll('input').forEach(i => { keep[i.id] = i.value; }); const foc = document.activeElement && document.activeElement.id;
  put(v, !S.in ? DOORS[S.door]() : S.locked ? viewLock() : S.me ? (S.me.agreement && S.me.agreement.needed ? viewAgree() : drawApp()) : S.meErr ? h`<div class="door"><h1>Could not open your shop</h1><p class="soft">${S.meErr}</p><div class="push"></div><button class="btn go" data-act="reload">Try again</button><button class="btn txt" data-act="signOut">Sign out</button></div>` : h`<div class="wrap"><div class="sk"></div><div class="sk"></div></div>`);
  const n = $('main'); if (n) n.scrollTop = tab().id === 'ask' ? 1e6 : draw.key === key && top || 0; draw.key = key;
  if (S.in) for (const k in keep) { const i = document.getElementById(k); if (i && draw.keep !== false) i.value = keep[k]; } draw.keep = true;
  if (foc && S.in && !S.locked) { const f = document.getElementById(foc); if (f && f.tagName === 'INPUT') f.focus(); }
}
async function load(force) {
  const t = tab(), day = S.day; if (S.unpaid || !t.load) return; if (force) delete S.data[t.id]; S.err = ''; if (force) draw();
  try { const d = await t.load(day); if (day !== S.day || S.locked || !S.in) return; S.data[t.id] = d; if (tab() === t) draw(); }
  catch (e) { if (e.code === 'handled') { if (S.in && !S.locked && !S.unpaid && S.day !== today()) { S.day = today(); S.data = {}; draw(); load(); } return; } S.err = e.message; if (tab() === t) draw(); }
}
const setDay = d => { S.day = d > today() ? today() : d; S.data = {}; draw(); load(); };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3200); };
const amount = v => { const s = String(v).replace(/,/g, '').trim(); return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };

/* ---------- sheets ---------- */
function sheet(f) { S.sheet = f; drawSheet(); }
function drawSheet() { const e = $('#sheet'); if (e.hidden) { e.hidden = false; put(e, h`<div class="panel" role="dialog" aria-modal="true">${S.sheet()}</div>`); } else put($('.panel'), S.sheet()); $('#view').inert = true; }
function closeSheet(tell = true) { if (!S.sheet) return; S.sheet = null; $('#sheet').hidden = true; $('#sheet').textContent = ''; $('#view').inert = false; const d = pinDone; pinDone = null; if (d) d(false); if (tell) S.err = ''; }
function agentsSheet() { const list = S.me.agents || []; sheet(() => h`<h2>Your agents</h2><div class="rows">${list.map(a => { const known = AGENTS[a.id], on = a.status === 'on', text = !on ? 'Coming soon' : known ? known.about : 'Update the app to use this agent'; const inner = h`${ic(known ? known.icon : a.id === 'stock' ? 'stock' : 'check')}<div class="m"><b>${a.name}</b><p>${text}</p></div>`; return on && known ? h`<button class="row" data-agent="${a.id}">${inner}${a.id === S.agent && h`<span class="in" aria-label="Open now">${ic('ok')}</span>`}</button>` : h`<div class="row soft">${inner}</div>`; })}</div><button class="btn txt" data-act="close">Close</button>`); }
function news(force) {
  if (S.sheet || S.locked || !S.in) return; const i = info(), map = new Map(); [...(i.news || []), ...CFG.whatsNew].forEach(n => map.set(n.version_code + n.title, n));
  const last = seen.get(), all = [...map.values()].filter(n => n.version_code <= CFG.versionCode && (force || n.version_code > last)); if (!all.length || demo) return;
  seen.set(CFG.versionCode); sheet(() => h`${tpl('t-icon', 'mark')}<h2>What’s new</h2><ul class="news">${all.map(n => h`<li><b>${n.title}</b><span>${n.body}</span></li>`)}</ul><button class="btn go" data-act="close">Got it</button>`);
}
const sw = (act, on, title, text) => h`<button class="row" role="switch" aria-checked="${on ? 'true' : 'false'}" data-act="${act}"><div class="m"><b>${title}</b><p>${text}</p></div><i class="sw"></i></button>`;
const UPD = { checking: 'Looking for a new version…', getting: 'Downloading the new version…', ready: 'A new version is ready.', installing: 'Updating. The app will close, then you can open it again.', newest: 'You have the newest version.', offline: 'You are offline. Turn on data or Wi-Fi and try again.', failed: 'The update did not work. Your records are fine. Try again later.' };
function settings() { S.sessions = null; const paint = () => { const i = info(), u = i.update || {}; return h`<h2>Settings</h2>
  ${N && !demo ? h`<div class="rows">${!staff() && sw('sms', i.sms, 'Read MoMo SMS on this phone', 'Only messages from MTN MoMo, Telecel Cash and AT Money about a payment. Every other text is ignored and never leaves the phone.')}${!staff() && i.sms && h`<div class="row"><div class="m"><b>${waitText(i) || 'Every payment has been sent'}</b><p>${i.waiting ? 'Saved on this phone. Sent by itself.' : i.sentAt ? `Last one sent ${when(i.sentAt)}` : 'New payments show here if they have to wait.'}</p></div></div>`}${!staff() && i.sms && i.exempt === false && h`<button class="row" data-act="stayAwake"><div class="m"><b>Keep Sika Watch awake</b><p>Android may put the app to sleep and send payments late. Tap, then choose Allow.</p></div>${ic('right')}</button>`}${!staff() && sw('notif', i.notif, 'Phone notifications', 'Tells you when something happens in your shop. No amounts are shown.')}${sw('auto', i.auto, 'Update by itself', UPD[u.state] || 'New versions download and install when you are online.')}${u.state === 'ready' ? h`<button class="row" data-act="install"><div class="m"><b>Restart to update</b><p>Version ${u.name}</p></div></button>` : h`<button class="row" data-act="checkUpd"><div class="m"><b>Check for updates</b><p>You have version ${CFG.version}</p></div></button>`}</div>` : ''}
  ${!staff() && h`<div class="rows"><button class="row" data-act="staff"><div class="m"><b>Staff</b><p>Add or remove people who log cash sales</p></div>${ic('right')}</button><button class="row" data-act="records"><div class="m"><b>Download records</b><p>One month as a PDF or Excel file</p></div>${ic('right')}</button><button class="row" data-act="sub"><div class="m"><b>Subscription</b><p>See what is paid, or pay for more months</p></div>${ic('right')}</button></div>`}
  ${!staff() && h`<section class="sec"><h2>Where you are signed in</h2><div class="rows">${S.sessions ? S.sessions.map(x => h`<div class="row"><div class="m"><b>${x.device}</b><p>${x.current ? 'Using it now' : when(x.last_seen)}</p></div>${!x.current && h`<button class="link dan" data-kick="${x.id}">Sign out</button>`}</div>`) : h`<div class="row soft">Loading…</div>`}</div></section>`}
  <div class="rows"><button class="row" data-legal="privacy"><div class="m"><b>Privacy notice</b><p>What we keep and why</p></div>${ic('right')}</button>${!staff() && h`<button class="row" data-legal="agreement"><div class="m"><b>Client agreement</b><p>${S.me.agreement && S.me.agreement.agreed_at ? `You agreed on ${when(S.me.agreement.agreed_at)}` : 'What you get, pay and do'}</p></div>${ic('right')}</button>`}</div>
  <div class="stack"><button class="btn ton" data-act="lockNow">Lock now</button><button class="btn txt dan" data-act="signOut">Sign out</button></div><p class="soft small empty">Sika Watch ${CFG.version}. ${CFG.creditText} ${CFG.builtBy}</p>`; };
  sheet(paint); if (!staff()) api('GET', '/auth/sessions').then(r => { S.sessions = r.sessions; if (S.sheet === paint) drawSheet(); }, () => {}); settings.paint = paint; }
const reopen = () => { if (S.in && !S.locked) settings(); };

/* ---------- taps ---------- */
const ACT = {
  agree: async () => { if (!S.ticked) { S.err = 'Tick the box to agree, then press Continue.'; return draw(); } S.err = ''; try { S.me.agreement = await api('POST', '/agreement', { version: S.me.agreement.version, agreed: true }); S.ticked = false; } catch (e) { if (e.code !== 'handled') { S.legal = null; await loadMe(); S.err = e.message; draw(); } return; } await loadMe(); },
  back: () => go(BACK[S.door] || 'welcome'), demo: async () => { demo = makeDemo(); demo.handle('POST', '/auth/login', { password: 'market-day-2026' }); demo.handle('POST', '/auth/2fa', { challenge: 'c1', code: '123456' }); await enter(); }, endDemo: () => signedOut(''),
  openAuth: () => { if (!N || !N.openAuth(S.f.uri)) toast('No authenticator app found. Install Google Authenticator, then come back.'); }, copyKey: () => { if (N) N.copy(S.f.secret); toast('Key copied'); }, enter, reload: loadMe, retry: () => load(true), close: () => closeSheet(), agents: agentsSheet, settings,
  lockNow: lock, signOut: () => { const n = N && !demo && !staff() ? info().waiting : 0; if (!n) return ACT.reallyOut();
    sheet(() => h`<h2>${pays(n)} not sent yet</h2><p>If you sign out now, ${n === 1 ? 'it is' : 'they are'} deleted from Sika Watch on this phone and will be missing from your records.</p><button class="btn go" data-act="close">Stay signed in</button><button class="btn txt dan" data-act="reallyOut">Sign out anyway</button>`); },
  reallyOut: async () => { closeSheet(false); try { await raw('POST', '/auth/logout'); } catch (e) {} signedOut(''); },
  async report() { const d = await api('GET', '/report?day=' + S.day); sheet(() => h`<h2>Report: ${dayName(d.day)}</h2><p>${d.summary}</p><div class="rows">${[['Money in', d.money_in], ['Money out', -d.money_out], ['Fees and tax', -d.fees], ['Left after costs', d.net], ['Your plan was', d.plan_net]].map(([a, b]) => h`<div class="row"><div class="m">${a}</div><span class="num">${money(b)}</span></div>`)}</div><div class="rows">${d.lines.map(l => h`<div class="row"><div class="m"><b>${l.category}</b><p>${money(l.actual)} of ${money(l.planned)}</p></div><span class="num ${l.variance > 0 ? 'in' : l.variance < 0 ? 'badt' : ''}">${money(l.variance, true)}</span></div>`)}</div><button class="btn txt" data-act="close">Close</button>`); },
  count() { const d = S.data.cash, id = rid(); S.err = ''; S.countId = id; sheet(() => h`<h2>Count the cash</h2><p class="soft">Count the notes and coins your staff handed over, then type the total. Don’t include your own cash sales.</p><form class="sec" data-form="count">${field('counted', 'Total counted, GHS', 'inputmode="decimal" autocomplete="off" required')}<p class="err" role="alert">${S.err}</p><button class="btn go">Check it</button></form><button class="btn txt" data-act="close">Not now</button>`); $('#counted').focus(); },
  async more() { const d = S.data.pay, r = await api('GET', `/transactions?day=${S.day}&cursor=${encodeURIComponent(d.cursor)}`); d.items.push(...r.items); d.cursor = r.cursor; draw(); },
  async sms() { const on = !info().sms; N.set('smsAsked', '1'); if (on) { const r = await api('POST', '/devices', { name: DEVICE.device_name, sms: true }); if (r) N.setSms(true); } else N.setSms(false); reopen(); },
  staff: () => { newCode = null; S.err = ''; return staffSheet(); }, budget: async () => { B.lines = null; budgetList(); try { B.lines = (await api('GET', '/budget')).lines; if (S.sheet === budgetPaint) drawSheet(); } catch (e) { closeSheet(); throw e; } },
  budgetNew: () => budgetEdit({}), budgetList, budgetSure: () => { B.sure = true; drawSheet(); }, budgetKeep: () => budgetEdit(B.edit), budgetDelete: () => budgetSend({ action: 'delete', category: B.edit.category }, `${B.edit.category} deleted`),
  records: () => { S.err = ''; R.month = today().slice(0, 7); sheet(recordsPaint); }, stayAwake: () => N.stayAwake(), fixSms: () => N.setSms(true),
  saleSure: () => { fixing.sure = true; drawSheet(); }, saleKeep: () => fixOpen(fixing.sale), saleRemove: () => fixSend({ type: 'remove' }, 'Sale removed'),
  odd: () => sheet(oddPaint), linkSms, sendNow: () => { N.sendNow(); toast(info().online ? 'Trying now' : 'No internet yet. They will go once you are online.'); }, sub: () => { S.sub = null; S.subErr = ''; sheet(subPaint); return getSub(); },
  async pay() { const r = await api('POST', '/subscription/pay', { months: S.months || 1 }); if (demo) return toast('In the real app the payment page opens here.'); if (N && N.openLink(r.url)) S.paying = true; else toast('The payment page could not be opened. Try again.'); },
  whatsapp: () => { if (!N || demo || !N.openLink('https://wa.me/' + S.sub.whatsapp.replace(/\D/g, ''))) toast('WhatsApp could not be opened.'); },
  async paid() { if (staff()) { S.unpaid = ''; draw(); return load(true); } await getSub(true); if (S.unpaid) toast(S.subErr || 'No payment seen yet. It can take a minute.'); },
  notif: () => { N.setNotif(!info().notif); setTimeout(reopen, 50); }, auto: () => { N.setAuto(!info().auto); drawSheet(); }, checkUpd: () => { N.checkUpdate(); drawSheet(); }, install: () => N.install()
};
const guard = async f => { try { await f(); } catch (e) { if (e.code !== 'handled') { if (S.in) toast(e.message); else throw e; } } };
document.addEventListener('change', e => { if (e.target.id === 'agree') S.ticked = e.target.checked; });
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') return closeSheet(); const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.pin) return pinKey(d.pin); if (d.go) return go(d.go); if (d.act) return guard(async () => ACT[d.act]());
  if (d.day) return setDay(shift(S.day, Number(d.day)));
  if (d.tab) { S.tab = d.tab; S.err = ''; draw(); return load(); }
  if (d.agent) { S.agent = d.agent; S.tab = tabs()[0].id; closeSheet(); draw(); return load(); }
  if (d.ask) return ask(d.ask);
  if (d.odd) { N.decide(d.id, d.odd === 'yes'); toast(d.odd === 'yes' ? 'Sent to your records' : 'Removed'); if (odd().length) drawSheet(); else closeSheet(); return draw(); }
  if (d.legal) return guard(() => readLegal(d.legal));
  if (d.budget) return budgetEdit(B.lines.find(l => l.category === d.budget));
  if (d.sale) return fixOpen(S.data.cash.sales.find(x => x.id === d.sale));
  if (d.file) return recordsGet(d.file);
  if (d.tx) return guard(() => moveOpen(S.data.pay.items.find(t => t.id === d.tx)));
  if (d.move) return guard(() => moveTo(d.move));
  if (d.kind) { const v = typed(); B.kind = d.kind; drawSheet(); return retype(v); }
  if (d.months) { S.months = Number(d.months); return S.sheet ? drawSheet() : draw(); }
  if (d.unstaff) return guard(async () => { await api('DELETE', '/staff/' + d.unstaff); toast('Removed. Their phone is signed out.'); newCode = null; await staffSheet(); });
  if (d.kick) return guard(async () => { await api('DELETE', '/auth/sessions/' + d.kick); toast('Signed out of that device'); reopen(); });
});
document.addEventListener('input', e => { if (e.target.id && !S.in) S.f[e.target.id] = e.target.value; });
document.addEventListener('submit', async e => {
  e.preventDefault(); const k = e.target.dataset.form, v = id => document.getElementById(id).value;
  if (k === 'ask') { const q = v('q'); draw.keep = false; return ask(q); }
  if (S.busy) return;
  if (k === 'sale') { const n = amount(v('amount')), item = v('item').trim(); if (!(n > 0)) { S.err = 'Type the amount in numbers, like 100 or 12.50.'; return draw(); }
    const body = JSON.stringify([item, n]); if (S.sale !== body) { S.sale = body; S.saleId = rid(); }   // the same sale sent twice after a lost connection is logged once
    S.busy = true; S.err = ''; draw(); try { S.data.cash = await api('POST', '/cash', { type: 'sale', request_id: S.saleId, items: [{ item, amount: n }] }); S.sale = null; delete S.data.home; draw.keep = false; toast(`${item}, ${ghs(n)} saved`); } catch (x) { if (x.code !== 'handled') S.err = x.message; } S.busy = false; return draw(); }
  if (k === 'fix') { const v2 = { item: v('fitem').trim(), amount: v('famount') }, n = amount(v2.amount); if (!(n > 0)) { S.err = 'Type the amount in numbers, like 100 or 12.50.'; return fixOpen(fixing.sale, v2); } return fixSend({ type: 'fix', item: v2.item, amount: n }, 'Sale corrected'); }
  if (k === 'budget') { const t = typed(), n = amount(t.a), name = B.edit.category || t.n.trim().replace(/\s+/g, ' '), bad = m => { S.err = m; drawSheet(); retype(t); };
    if (!(n >= 0)) return bad('Type the amount in numbers, like 50.'); if (!B.edit.category && B.lines.some(l => l.category.toLowerCase() === name.toLowerCase())) return bad('You already have a category with that name.');
    return budgetSend({ action: 'save', category: name, type: B.edit.type || B.kind, planned: n }, `${name} saved`); }
  if (k === 'staff') { const who = { name: v('sname').trim(), phone: v('sphone') }; S.busy = true; try { newCode = { name: who.name, ...await api('POST', '/staff', who) }; S.err = ''; } catch (x) { if (!S.in || S.locked) { S.busy = false; return; } S.err = x.code === 'handled' ? '' : x.message; } S.busy = false; const er = S.err; guard(staffSheet); S.err = er; drawSheet(); if (!newCode) { $('#sname').value = who.name; $('#sphone').value = who.phone; } return; }
  if (k === 'count') { const n = amount(v('counted')); const typed = v('counted'); if (!(n >= 0)) { S.err = 'Type the amount in numbers, like 480.'; drawSheet(); $('#counted').value = typed; return; } S.busy = true; try { const r = await api('POST', '/cash', { type: 'count', request_id: S.countId, amount: n, day: S.day }); S.data.cash = r; delete S.data.home; S.busy = false; closeSheet(); draw(); } catch (x) { if (x.code !== 'handled') { S.err = x.message; drawSheet(); $('#counted').value = typed; } } S.busy = false; return; }
  e.target.querySelectorAll('input').forEach(i => { S.f[i.id] = i.value; }); const at = S.door; S.busy = true; S.err = ''; draw();
  try { await SUBMIT[k](); S.busy = false; if (!S.in) draw(); } catch (x) { S.busy = false; if (x.code !== 'handled') { S.err = x.message; if (S.door === at) draw(); } }
});
async function ask(q) { if (S.busy) return; S.chat.push({ me: 1, t: q }); S.busy = true; draw(); let t; try { t = (await api('POST', '/ask', { text: q })).text; } catch (e) { t = e.code === 'handled' ? (S.locked ? null : 'Enter your PIN to get an answer.') : e.message; } S.busy = false; if (t && S.in && !S.locked) S.chat.push({ t }); draw(); }

/* ---------- called by the Android shell ---------- */
window.__back = () => { if ($('#splash')) return endSplash(), true; if (S.sheet) return closeSheet(), true; if (!S.in && S.door !== 'welcome' && S.door !== 'recovery') return go(BACK[S.door]), true; if (S.in && !S.locked && S.me && S.tab !== tabs()[0].id) { S.tab = tabs()[0].id; draw(); load(); return true; } return false; };
window.__event = () => { if (S.sheet && S.sheet === settings.paint) drawSheet(); else if (S.in && !S.locked && S.me && !S.sheet && tab().id === 'home') draw(); };
window.__insets = (t, b) => { const r = document.documentElement.style; r.setProperty('--top', t + 'px'); r.setProperty('--bottom', b + 'px'); };
window.__pause = () => { S.away = Date.now(); };
window.__resume = () => { if (S.away && Date.now() - S.away > CFG.lockAfterSeconds * 1000) lock(); else if (S.in && !S.locked && (S.paying || S.unpaid) && !staff()) { S.paying = false; getSub(true); } else if (S.in && !S.locked && S.me && !S.sheet && !S.busy) { if (S.day !== today() && S.wasToday) S.day = today(); load(); } S.away = 0; };
document.addEventListener('visibilitychange', () => { S.wasToday = S.day === today(); if (N) return; document.hidden ? window.__pause() : window.__resume(); });
let idle = Date.now(); ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => { idle = Date.now(); }, true)); setInterval(() => { if (S.in && !S.locked && Date.now() - idle > 10 * 60e3) lock(); }, 15e3);

/* ---------- opening ---------- */
function endSplash() { const s = $('#splash'); if (s) s.remove(); }
{ const by = $('.by'), b = document.createElement('b'); by.textContent = CFG.creditText + ' '; b.textContent = CFG.builtBy; by.append(b);
  const s = $('#splash'), calm = matchMedia('(prefers-reduced-motion:reduce)').matches; s.addEventListener('click', endSplash); s.addEventListener('animationend', e => { if (e.animationName === 'bye') endSplash(); });
  if (/nosplash/.test(location.hash)) endSplash(); else if (calm) { s.classList.add('still'); setTimeout(endSplash, 1200); } else { s.classList.add('play'); setTimeout(endSplash, 6000); } }
if (info().signedIn) { S.in = true; S.locked = true; }   // opening the app always asks for the PIN
draw();

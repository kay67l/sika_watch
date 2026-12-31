'use strict';
/* A pretend shop that answers the same API as the real backend.
   Used by "Look around a sample shop" in the app and by the tests. Nothing here is real or saved. */
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const r2 = n => Math.round(n * 100) / 100;

  const m2 = n => n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  function makeDemo(opt = {}) {
    const PIN = opt.pin || '246810', CODE = opt.code || '123456', PASSWORD = opt.password || 'market-day-2026';
    const PIN_MS = opt.pinMs || 5 * 60e3, IDLE_MS = opt.idleMs || 15 * 60e3;
    const now = () => Date.now() + (S.skew || 0);
    const today = () => ymd(new Date(now()));
    const S = { skew: 0, session: null, locked: false, pinUntil: 0, last: 0, tries: 0, role: opt.role || 'owner', setup: null, challenge: null, seq: 0, sessions: [], done: new Set() };
    const tx = (time, direction, amount, party, category, kind = 'MoMo', fee = 0) => ({ id: 't' + (++S.seq), time, direction, amount, fee, party, category, kind });
    const days = {};
    days[today()] = [
      tx('08:12', 'in', 85, 'Akosua Boateng', 'Sales'), tx('08:47', 'in', 240, 'Yaw Mensah', 'Sales'),
      tx('09:30', 'out', 320, 'Makola Wholesale', 'Stock', 'MoMo', 3.2), tx('10:05', 'in', 60, 'Kojo Asante', 'Sales'),
      tx('10:41', 'in', 415.5, 'Abena Owusu', 'Sales'), tx('11:16', 'out', 45, 'Delivery rider', 'Transport', 'MoMo', 0.45),
      tx('12:02', 'in', 130, 'Kwabena Darko', 'Sales'), tx('12:38', 'out', 20, 'MTN data bundle', 'Airtime'),
      tx('13:20', 'in', 310, 'Efua Sarpong', 'Sales')];
    days[ymd(new Date(now() - 864e5))] = [
      tx('08:30', 'in', 190, 'Yaw Mensah', 'Sales'), tx('10:10', 'out', 210, 'Makola Wholesale', 'Stock', 'MoMo', 2.1),
      tx('12:45', 'in', 365, 'Adjoa Frimpong', 'Sales'), tx('15:20', 'out', 60, 'ECG prepaid', 'Bills')];
    const cash = {};
    cash[today()] = { sales: [{ id: 's1', time: '09:14', person: 'Esi', item: 'Shirt', amount: 100 }, { id: 's2', time: '11:02', person: 'Esi', item: 'Shoes', amount: 200 }, { id: 's3', time: '12:50', person: 'Kofi', item: 'Belt', amount: 45 }], count: null };
    const budget = [['Sales', 'income', 1500], ['Other income', 'income', 0], ['Stock', 'expense', 300], ['Transport', 'expense', 60], ['Airtime', 'expense', 15], ['Bills', 'expense', 40], ['Other', 'expense', 20]];
    const budgetView = () => ({ lines: budget.map(([category, type, planned]) => ({ category, type, planned, fixed: /^(Sales|Other|Other income)$/.test(category) })) });

    const err = (status, code, message) => ({ status, json: { error: { code, message } } });
    const ok = (json, status = 200) => ({ status, json });
    const session = () => { S.session = { id: 'here' }; S.locked = false; S.last = now(); S.pinUntil = 0; S.sessions = [{ id: 'here', device: 'This phone', last_seen: new Date(now()).toISOString(), current: true }, { id: 'web1', device: 'Chrome on Windows', last_seen: ymd(new Date(now() - 864e5)) + 'T18:40:00.000Z', current: false }]; return { token: 'demo-token', expires_at: new Date(now() + 30 * 864e5).toISOString(), idle_seconds: IDLE_MS / 1000, user: user(), shop }; };
    const shop = { id: 'sample', name: "Auntie Ama's Provisions" };
    const user = () => S.role === 'staff' ? { name: 'Esi', role: 'staff' } : { name: 'Ama', role: 'owner' };
    const list = day => (days[day] || []).slice();
    const staffView = c => S.role === 'staff' ? { day: c.day, logged: c.sales.reduce((a, x) => r2(a + x.amount), 0), sales: c.sales } : c;
    const cashView = day => staffView(cashAll(day));
    const cashAll = day => {
      const c = cash[day] || { sales: [], count: null }, sum = a => r2(a.reduce((x, s) => x + s.amount, 0)), logged = sum(c.sales);
      const people = [...new Set(c.sales.map(s => s.person))].map(name => ({ name, logged: sum(c.sales.filter(s => s.person === name)) }));
      const diff = c.count === null ? 0 : r2(c.count - logged);
      return { day, logged, counted: c.count, missing: Math.max(0, -diff), extra: Math.max(0, diff), people, sales: S.role === 'staff' ? c.sales.filter(s => s.person === 'Esi') : c.sales };
    };
    const summary = day => {
      const t = list(day), c = cashView(day), sum = (d, k) => r2(t.filter(x => x.direction === d).reduce((a, x) => a + x[k], 0));
      const momo = sum('in', 'amount'), out = sum('out', 'amount'), fees = r2(sum('in', 'fee') + sum('out', 'fee')), money_in = r2(momo + c.logged);
      const lines = budget.map(([category, type, planned]) => { const actual = category === 'Sales' ? money_in : r2(t.filter(x => x.category === category).reduce((a, x) => a + x.amount, 0)); return { category, type, planned, actual, variance: r2(type === 'income' ? actual - planned : planned - actual) }; });
      const net = r2(money_in - out - fees), plan_net = lines.reduce((a, l) => a + (l.type === 'income' ? l.planned : -l.planned), 0);
      return { day, money_in, momo_in: momo, cash_in: c.logged, money_out: out, fees, net, plan_net, balance: 2184.35, count: t.length + c.sales.length, lines, cash: { logged: c.logged, counted: c.counted, missing: c.missing, extra: c.extra }, checks_waiting: 0 };
    };
    const more = (r, x) => { Object.assign(r.json.error, x); return r; };
    const fail = (code, message) => ++S.tries >= 5 ? (S.tries = 0, more(err(423, 'locked', 'Too many wrong tries. Try again in 15 minutes.'), { retry_minutes: 15 })) : err(401, code, message);
    const wrongPin = () => { const left = 5 - ++S.tries; if (left > 0) return more(err(403, 'invalid_code', `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`), { tries_left: left }); S.tries = 0; S.session = null; S.locked = false; return err(401, 'session_expired', 'Too many wrong PINs. Sign in again.'); };
    const sub = opt.sub || { active: true, connected: true, until: ymd(new Date(now() + 21 * 864e5)), blocked: false, price: 197.59, currency: 'GHS', how_to_pay: '', whatsapp: '', online: true };
    const staffList = [{ id: 'u1', name: 'Esi', phone: '+233241112222' }, { id: 'u2', name: 'Kofi', phone: '+233551112222' }];
    S.sub = sub;
    const words = title => ({ title, sections: [{ title: 'Sample', text: 'This is the sample shop. The real words show when you set up your own shop.' }] });
    const legal = { version: 'sample', draft: true, privacy: words('Privacy notice'), agreement: words('Client agreement') };
    S.agreement = opt.agreement || { needed: false, version: 'sample', agreed_at: null };
    const needPin = () => S.pinUntil > now() ? null : err(403, 'pin_required', 'Enter your PIN to see this.');

    function handle(method, url, body = {}) {
      const u = new URL(url, 'http://x'), p = u.pathname, q = u.searchParams, day = q.get('day') || today(), k = method + ' ' + p;
      if (k === 'GET /app/version') return ok(opt.version || { version_code: 1, version_name: '1.0', apk_url: '', sha256: '', notes: '', min_version_code: 1, whats_new: [] });
      if (k === 'POST /auth/activate') { if (body.code !== 'SIKA-DEMO') return fail('invalid_code', 'That setup code is not right, or it has been used.'); if (!/^\d{6}$/.test(body.pin)) return err(400, 'validation', 'The PIN must be 6 numbers.'); S.setup = body; return ok({ setup_token: 'st1', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', totp_uri: 'otpauth://totp/Sika%20Watch:0241234567?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Sika%20Watch' }); }
      if (k === 'POST /auth/activate/confirm') { if (body.code !== CODE) return fail('invalid_code', 'That code is not right. Wait for the next one and try again.'); S.tries = 0; return ok({ recovery_codes: ['7KQM-2XDP', 'R4TN-9WHC', 'P8VJ-3LFA', 'D6YB-5GSE', 'M2CX-8NRK', 'H9ZT-4QWU', 'F3LA-7PDV', 'X5GE-6BJM'], session: session() }); }
      if (k === 'POST /auth/login') { if (body.password !== PASSWORD) return fail('invalid_login', 'That phone number or password is not right.'); S.challenge = 'c1'; return ok({ challenge: 'c1' }); }
      if (k === 'POST /auth/2fa') { if (body.challenge !== S.challenge || !(body.code === CODE || body.code === '7KQM-2XDP')) return fail('invalid_code', 'That code is not right. Wait for the next one and try again.'); S.tries = 0; S.challenge = null; return ok({ session: session() }); }
      if (!S.session) return err(401, 'unauthorized', 'Please sign in.');
      if (now() - S.last > IDLE_MS) S.locked = true;
      if (k === 'POST /auth/unlock') { if (body.pin !== PIN) return wrongPin(); S.tries = 0; S.locked = false; S.last = now(); S.pinUntil = now() + PIN_MS; return ok({ pin_until: new Date(S.pinUntil).toISOString() }); }
      if (k === 'POST /auth/logout') { S.session = null; return ok({ ok: true }); }
      if (S.locked) return err(401, 'session_locked', 'Enter your PIN to carry on.');
      S.last = now();
      if (k === 'POST /auth/pin') { if (body.pin !== PIN) return wrongPin(); S.tries = 0; S.pinUntil = now() + PIN_MS; return ok({ pin_until: new Date(S.pinUntil).toISOString() }); }
      if (k === 'GET /legal') return ok(legal);
      if (k === 'POST /agreement') { S.agreement = { needed: false, version: legal.version, agreed_at: new Date(now()).toISOString() }; return ok(S.agreement); }
      if (k === 'GET /me') return ok({ agreement: S.role === 'staff' ? { needed: false } : S.agreement, user: user(), shop, pin_until: S.pinUntil ? new Date(S.pinUntil).toISOString() : null, agents: opt.agents || [{ id: 'momo', name: 'MoMo and cash', status: 'on' }, { id: 'stock', name: 'Stock', status: 'soon' }] });
      if (!sub.active && /^\/(summary|transactions|report|cash|budget|ask)/.test(p)) return err(402, 'subscription_required', S.role === 'staff' ? 'Sika Watch is not paid for. Please tell the owner.' : sub.blocked ? 'This account has been stopped. Please contact Sika Watch.' : 'Pay for the first month to open Sika Watch.');
      if (k === 'GET /cash' && S.role === 'staff') return ok(cashView(today()));
      if (k === 'POST /cash') {
        const c = cash[body.day || today()] = cash[body.day || today()] || { sales: [], count: null };
        if (!/^[\w-]{8,64}$/.test(body.request_id || '')) return err(400, 'validation', 'Missing request id.');
        if (S.done.has(body.request_id)) return ok(cashView(body.day || today()));
        if (body.type === 'fix' || body.type === 'remove') { if (S.role !== 'owner') return err(403, 'forbidden', 'Only the owner can correct a sale.'); const e = needPin(); if (e) return e; const at = c.sales.findIndex(x => x.id === body.id); if (at < 0) return err(404, 'not_found', 'That sale is gone.'); if (body.type === 'remove') c.sales.splice(at, 1); else Object.assign(c.sales[at], { item: body.item, amount: r2(body.amount) }); S.done.add(body.request_id); return ok(cashView(body.day || today())); }
        const bad = a => !(a > 0) || a > 100000;
        if (body.type === 'count') { if (S.role !== 'owner') return err(403, 'forbidden', 'Only the owner can enter the count.'); if (body.amount !== 0 && bad(body.amount)) return err(400, 'validation', 'That amount does not look right.'); c.count = r2(body.amount); }
        else { if (!(body.items || []).length || body.items.some(i => !i.item || bad(i.amount))) return err(400, 'validation', 'That amount does not look right.'); const d = new Date(now()); body.items.forEach(i => c.sales.push({ id: 's' + (++S.seq), time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, person: S.role === 'staff' ? 'Esi' : 'Ama', item: i.item, amount: r2(i.amount) })); }
        S.done.add(body.request_id);
        return ok(cashView(body.day || today()));
      }
      if (S.role !== 'owner') return err(403, 'forbidden', 'Only the shop owner can see this.');
      if (k === 'GET /auth/sessions') return ok({ sessions: S.sessions });
      let m;
      if (k === 'GET /subscription') return ok(sub);
      if (k === 'POST /subscription/pay') return ok({ url: 'https://checkout.paystack.com/sample', amount: r2(sub.price * body.months), currency: 'GHS' });
      if (k === 'GET /staff') return ok({ staff: staffList });
      if (k === 'POST /staff') { const e = needPin(); if (e) return e; if (staffList.some(x => x.name.toLowerCase() === String(body.name).toLowerCase())) return err(400, 'validation', 'Someone on your staff already has that name. Add a second name.'); return ok({ code: 'ESIK-7Q2M', expires_at: new Date(now() + 72 * 36e5).toISOString() }); }
      if ((m = k.match(/^DELETE \/staff\/(\w+)$/))) { const e = needPin(); if (e) return e; staffList.splice(staffList.findIndex(x => x.id === m[1]), 1); return ok({ ok: true }); }
      if (k === 'DELETE /auth/sessions/others') { const e = needPin(); if (e) return e; S.sessions = S.sessions.filter(s => s.current); return ok({ ok: true }); }
      if ((m = k.match(/^DELETE \/auth\/sessions\/(\w+)$/))) { const e = needPin(); if (e) return e; S.sessions = S.sessions.filter(s => s.id !== m[1]); return ok({ ok: true }); }
      if (k === 'POST /devices') { if (body.sms) { const e = needPin(); if (e) return e; } return ok({ device_token: 'demo-device', sms: !!body.sms }); }
      if (/^\/(summary|transactions|cash)$/.test(p) && day !== today()) { const e = needPin(); if (e) return e; }
      if (k === 'GET /summary') return ok(summary(day));
      if (k === 'GET /transactions') return ok({ day, items: list(day).reverse(), cursor: null });
      if (k === 'GET /cash') return ok(cashView(day));
      if (k === 'POST /transactions/category') { const e = needPin(); if (e) return e; const item = Object.values(days).flat().find(x => x.id === body.id), to = budget.find(b => b[0] === body.category); if (!item) return err(404, 'not_found', 'That payment is gone.'); if (!to || (to[1] === 'income') !== (item.direction === 'in')) return err(400, 'validation', 'That category does not fit this payment.'); item.category = to[0]; return ok({ item }); }
      if (method === 'FILE') { const e = needPin(); return e || ok({ saved: true }); }
      if (k === 'GET /budget') return ok(budgetView());
      if (k === 'POST /budget') { const e = needPin(); if (e) return e; const name = String(body.category || '').trim(), at = budget.findIndex(b => b[0].toLowerCase() === name.toLowerCase());
        if (body.action === 'delete') { if (at < 0) return err(404, 'not_found', 'That category is gone.'); if (budgetView().lines[at].fixed) return err(400, 'validation', 'This category has to stay.'); budget.splice(at, 1); return ok(budgetView()); }
        if (!name || name.length > 40 || !(body.planned >= 0) || body.planned > 100000) return err(400, 'validation', 'That amount does not look right.');
        if (at < 0) budget.push([name, body.type, r2(body.planned)]); else budget[at][2] = r2(body.planned); return ok(budgetView()); }
      if (k === 'GET /report') { const e = needPin(); if (e) return e; const s = summary(day); return ok(Object.assign(s, { summary: `Money in was GHS ${m2(s.money_in)} against a target of GHS 1,500.00. You ended the day at GHS ${m2(s.net)} after costs and fees.` })); }
      if (k === 'POST /ask') { const e = needPin(); if (e) return e; const s = summary(today()), t = String(body.text).toLowerCase();
        if (/fee|charge/.test(t)) return ok({ text: `MoMo fees today: GHS ${m2(s.fees)}.` });
        if (/best|top|most/.test(t)) return ok({ text: 'Your top payer today is Abena Owusu with GHS 415.50, then Efua Sarpong with GHS 310.00.' });
        if (/spen|cost|out/.test(t)) return ok({ text: `You have spent GHS ${m2(s.money_out)} today. Stock is the biggest part, at GHS 320.00.` });
        return ok({ text: `Money in today is GHS ${m2(s.money_in)}: GHS ${m2(s.momo_in)} by MoMo and GHS ${m2(s.cash_in)} in cash.` }); }
      return err(404, 'not_found', 'That is not available yet.');
    }
    return { handle, state: S };
  }
  root.makeDemo = makeDemo;
  if (typeof module !== 'undefined') module.exports = { makeDemo };
})(typeof window === 'undefined' ? globalThis : window);

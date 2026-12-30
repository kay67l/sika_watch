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
    const checks = [
      { id: 'C1', customer: 'Ama Serwaa', amount: 150, sender: 'Ama Serwaa', txn_id: '', status: 'waiting', time: '12:21', note: 'No matching payment has arrived yet.' },
      { id: 'C2', customer: 'Kwabena Darko', amount: 130, sender: 'Kwabena Darko', txn_id: '40718264513', status: 'owner_check', time: '12:04', note: 'A payment of this amount came in at 12:02.' }];
    const budget = [['Sales', 'income', 1500], ['Stock', 'expense', 300], ['Transport', 'expense', 60], ['Airtime', 'expense', 15], ['Bills', 'expense', 40]];

    const err = (status, code, message) => ({ status, json: { error: { code, message } } });
    const ok = (json, status = 200) => ({ status, json });
    const session = () => { S.session = { id: 'here' }; S.locked = false; S.last = now(); S.pinUntil = 0; S.sessions = [{ id: 'here', device: 'This phone', last_seen: 'Now', current: true }, { id: 'web1', device: 'Chrome on Windows', last_seen: 'Yesterday, 18:40', current: false }]; return { token: 'demo-token', expires_at: new Date(now() + 30 * 864e5).toISOString(), idle_seconds: IDLE_MS / 1000, user: user(), shop }; };
    const shop = { id: 'sample', name: "Auntie Ama's Provisions" };
    const user = () => S.role === 'staff' ? { name: 'Esi', role: 'staff' } : { name: 'Ama', role: 'owner' };
    const list = day => (days[day] || []).slice();
    const cashView = day => {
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
      return { day, money_in, momo_in: momo, cash_in: c.logged, money_out: out, fees, net, plan_net, balance: 2184.35, count: t.length + c.sales.length, lines, cash: { logged: c.logged, counted: c.counted, missing: c.missing }, checks_waiting: checks.filter(x => /waiting|owner_check/.test(x.status)).length };
    };
    const fail = (code, message) => { S.tries++; if (S.tries >= 5) { S.tries = 0; S.session = null; S.locked = false; return err(423, 'locked', 'Too many wrong tries. Wait 15 minutes, then sign in again.'); } return err(400, code, message); };
    const needPin = () => S.pinUntil > now() ? null : err(403, 'pin_required', 'Enter your PIN to see this.');

    function handle(method, url, body = {}) {
      const u = new URL(url, 'http://x'), p = u.pathname, q = u.searchParams, day = q.get('day') || today(), k = method + ' ' + p;
      if (k === 'GET /app/version') return ok(opt.version || { version_code: 1, version_name: '1.0', apk_url: '', sha256: '', notes: '', min_version_code: 1, whats_new: [] });
      if (k === 'POST /auth/activate') { if (body.code !== 'SIKA-DEMO') return fail('invalid_code', 'That setup code is not right, or it has been used.'); if (!/^\d{6}$/.test(body.pin)) return err(400, 'validation', 'The PIN must be 6 numbers.'); S.setup = body; return ok({ setup_token: 'st1', totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', totp_uri: 'otpauth://totp/Sika%20Watch:0241234567?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Sika%20Watch' }); }
      if (k === 'POST /auth/activate/confirm') { if (body.code !== CODE) return fail('invalid_code', 'That code is not right. Wait for the next one and try again.'); S.tries = 0; return ok({ recovery_codes: ['7KQM-2XDP', 'R4TN-9WHC', 'P8VJ-3LFA', 'D6YB-5GSE', 'M2CX-8NRK', 'H9ZT-4QWU', 'F3LA-7PDV', 'X5GE-6BJM'], session: session() }); }
      if (k === 'POST /auth/login') { if (body.password !== PASSWORD) return fail('invalid_code', 'That phone number or password is not right.'); S.challenge = 'c1'; return ok({ challenge: 'c1' }); }
      if (k === 'POST /auth/2fa') { if (body.challenge !== S.challenge || !(body.code === CODE || body.code === '7KQM-2XDP')) return fail('invalid_code', 'That code is not right. Wait for the next one and try again.'); S.tries = 0; S.challenge = null; return ok({ session: session() }); }
      if (!S.session) return err(401, 'unauthorized', 'Please sign in.');
      if (now() - S.last > IDLE_MS) S.locked = true;
      if (k === 'POST /auth/unlock') { if (body.pin !== PIN) return fail('invalid_code', 'Wrong PIN.'); S.tries = 0; S.locked = false; S.last = now(); return ok({ ok: true }); }
      if (k === 'POST /auth/logout') { S.session = null; return ok({ ok: true }); }
      if (S.locked) return err(401, 'session_locked', 'Enter your PIN to carry on.');
      S.last = now();
      if (k === 'POST /auth/pin') { if (body.pin !== PIN) return fail('invalid_code', 'Wrong PIN.'); S.tries = 0; S.pinUntil = now() + PIN_MS; return ok({ pin_until: new Date(S.pinUntil).toISOString() }); }
      if (k === 'GET /me') return ok({ user: user(), shop, pin_until: S.pinUntil ? new Date(S.pinUntil).toISOString() : null, agents: opt.agents || [{ id: 'momo', name: 'MoMo and cash', status: 'on' }, { id: 'stock', name: 'Stock', status: 'soon' }] });
      if (k === 'GET /cash' && S.role === 'staff') return ok(cashView(today()));
      if (k === 'POST /cash') {
        const c = cash[body.day || today()] = cash[body.day || today()] || { sales: [], count: null };
        if (!/^[\w-]{8,64}$/.test(body.request_id || '')) return err(400, 'validation', 'Missing request id.');
        if (S.done.has(body.request_id)) return ok(cashView(body.day || today()));
        const bad = a => !(a > 0) || a > 100000;
        if (body.type === 'count') { if (S.role !== 'owner') return err(403, 'forbidden', 'Only the owner can enter the count.'); if (body.amount !== 0 && bad(body.amount)) return err(400, 'validation', 'That amount does not look right.'); c.count = r2(body.amount); }
        else { if (!(body.items || []).length || body.items.some(i => !i.item || bad(i.amount))) return err(400, 'validation', 'That amount does not look right.'); const d = new Date(now()); body.items.forEach(i => c.sales.push({ id: 's' + (++S.seq), time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, person: S.role === 'staff' ? 'Esi' : 'Ama', item: i.item, amount: r2(i.amount) })); }
        S.done.add(body.request_id);
        return ok(cashView(body.day || today()));
      }
      if (S.role !== 'owner') return err(403, 'forbidden', 'Only the shop owner can see this.');
      if (k === 'GET /auth/sessions') return ok({ sessions: S.sessions });
      let m;
      if (k === 'DELETE /auth/sessions/others') { const e = needPin(); if (e) return e; S.sessions = S.sessions.filter(s => s.current); return ok({ ok: true }); }
      if ((m = k.match(/^DELETE \/auth\/sessions\/(\w+)$/))) { const e = needPin(); if (e) return e; S.sessions = S.sessions.filter(s => s.id !== m[1]); return ok({ ok: true }); }
      if (k === 'POST /devices') { if (body.sms) { const e = needPin(); if (e) return e; } return ok({ device_token: 'demo-device' }); }
      if (/^\/(summary|transactions|cash)$/.test(p) && day !== today()) { const e = needPin(); if (e) return e; }
      if (k === 'GET /summary') return ok(summary(day));
      if (k === 'GET /transactions') return ok({ day, items: list(day).reverse(), cursor: null });
      if (k === 'GET /cash') return ok(cashView(day));
      if (k === 'GET /payment-checks') return ok({ items: checks });
      if ((m = k.match(/^POST \/payment-checks\/(\w+)\/(confirm|reject)$/))) { const e = needPin(); if (e) return e; const c = checks.find(x => x.id === m[1]); if (!c) return err(404, 'not_found', 'That check is gone.'); c.status = m[2] === 'confirm' ? 'confirmed' : 'rejected'; return ok({ item: c }); }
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

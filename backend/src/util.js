export class ApiError extends Error {
  constructor(status, code, message, extra) { super(message); Object.assign(this, { status, code, extra }); }
}
export const fail = (status, code, message, extra) => { throw new ApiError(status, code, message, extra); };
export const invalid = message => fail(400, 'validation', message);

export const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const iso = t => new Date(t).toISOString();
export const today = () => new Date().toISOString().slice(0, 10);   // Ghana is UTC+0 all year

/** 024 123 4567, +233 24 123 4567 and 233241234567 are the same person: +233241234567 */
export function phoneOf(v) {
  let p = String(v ?? '').replace(/[\s().-]/g, '');
  if (/^0\d{9}$/.test(p)) p = '+233' + p.slice(1); else if (/^233\d{9}$/.test(p)) p = '+' + p;
  if (!/^\+[1-9]\d{8,14}$/.test(p)) invalid('Enter a valid phone number, for example 024 123 4567.');
  return p;
}
export const textOf = (v, max, what) => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
  if (!s) invalid(`Enter ${what}.`);
  if (s.length > max) invalid(`That is too long: ${what} can have up to ${max} characters.`);
  return s;
};

const COMMON = /^(?:password|passw0rd|qwerty|letmein|welcome|iloveyou|sikawatch|sika ?watch|ghana|momo|mobilemoney)[\d!@#.]*$/i;
export function checkPassword(pw, phone) {
  if (typeof pw !== 'string' || pw.length < 10) invalid('Use a password of at least 10 characters. A short sentence works well.');
  if (pw.length > 200) invalid('That password is too long.');
  if (/^\d+$/.test(pw) || new Set(pw).size < 5 || COMMON.test(pw) || pw.includes(phone.slice(-9))) invalid('That password is easy to guess. Try three or four words together.');
}
export function checkPin(pin, phone) {
  if (!/^\d{6}$/.test(pin ?? '')) invalid('The PIN must be 6 digits.');
  const d = [...pin].map(Number), step = d[1] - d[0];
  if (d.every((x, i) => !i || x - d[i - 1] === step) || new Set(pin).size < 3 || phone.includes(pin)) invalid('That PIN is easy to guess. Choose another one.');
}

/** What a network counts as in the limits below. One home or phone gets a whole /64 of IPv6 addresses, so those count as one. */
export function netOf(ip) {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.toLowerCase().split('::'), left = a ? a.split(':') : [], right = b ? b.split(':') : [];
  const all = b === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::';
}
/** Counts a request. Throws once there are more than `max` in the window. One statement, so parallel requests can't slip past. */
export async function rate(db, key, max, windowMs) {
  const now = Date.now();
  const r = await db.prepare(`INSERT INTO rate (key, start, n) VALUES (?1, ?2, 1) ON CONFLICT (key) DO UPDATE SET
    n = CASE WHEN start <= ?2 - ?3 THEN 1 ELSE n + 1 END, start = CASE WHEN start <= ?2 - ?3 THEN ?2 ELSE start END RETURNING n`).bind(key, now, windowMs).first();
  if (r.n > max) fail(429, 'rate_limited', 'Too many requests. Wait a few minutes and try again.');
}

/**
 * Takes one guess at a password, code or PIN. Call it BEFORE checking the guess and clear() after a right one.
 * Every 5th wrong guess in a row locks the key: 15 minutes, then 30, 60... up to a day. The lock is set in the same
 * statement that counts, so sending many guesses at once gains nothing.
 */
export async function strike(db, key) {
  const now = Date.now();
  const r = await db.prepare(`INSERT INTO strikes (key, bad, lock, at) VALUES (?1, 1, 0, ?2) ON CONFLICT (key) DO UPDATE SET bad = bad + 1, at = ?2,
    lock = CASE WHEN (bad + 1) % 5 = 0 THEN ?2 + 60000 * min(1440, 15 * (1 << min((bad + 1) / 5 - 1, 7))) ELSE lock END
    WHERE lock <= ?2 RETURNING bad`).bind(key, now).first();
  if (!r) await locked(db, key);
  return { left: (5 - r.bad % 5) % 5 };
}
export async function locked(db, key) {
  const r = await db.prepare('SELECT lock FROM strikes WHERE key = ?').bind(key).first();
  const minutes = Math.max(1, Math.ceil(((r?.lock ?? 0) - Date.now()) / MIN));
  fail(423, 'locked', `Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, { retry_minutes: minutes });
}
export const clear = (db, key) => db.prepare('DELETE FROM strikes WHERE key = ?').bind(key).run();

export const audit = (c, event, user, detail = '') => c.env.DB.prepare('INSERT INTO audit (at, user_id, shop_id, event, detail, ip, device) VALUES (?,?,?,?,?,?,?)')
  .bind(Date.now(), user?.id ?? null, user?.shop_id ?? null, event, detail, c.ip, c.device).run();

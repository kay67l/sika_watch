const te = new TextEncoder(), td = new TextDecoder();
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const random = n => crypto.getRandomValues(new Uint8Array(n));
export const token = () => b64u(random(32));
export const sha = async s => b64u(await crypto.subtle.digest('SHA-256', te.encode(s)));

// 32 letters and digits that are hard to mix up: 5 bits each, no bias
export const humanCode = n => [...random(n)].map(b => CODE[b & 31]).join('').replace(/(.{4})(?=.)/g, '$1-');
export const cleanCode = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Comparing hashes of both sides hides how much of the value matched
export async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(async v => new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(String(v ?? ''))))));
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

const hmacKey = (raw, hash, use = ['sign']) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash }, false, use);
export async function hmac(raw, msg, hash = 'SHA-256') {
  return crypto.subtle.sign('HMAC', await hmacKey(typeof raw === 'string' ? te.encode(raw) : raw, hash), typeof msg === 'string' ? te.encode(msg) : msg);
}

// Every secret value is keyed with MASTER_KEY, which is not in the database. A stolen copy of the database
// alone can't be used to guess passwords or PINs, or to make authenticator codes.
const purpose = (env, name) => {
  if (!env.MASTER_KEY || env.MASTER_KEY.length < 32) throw new Error('MASTER_KEY is missing or too short');
  return hmac(env.MASTER_KEY, 'sika-watch:' + name);
};
export const PW_ITER = 100000;   // the most that Workers allow for PBKDF2
export async function hashPassword(env, password, salt = b64u(random(16)), iter = PW_ITER) {
  const key = await crypto.subtle.importKey('raw', te.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const slow = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(salt), iterations: iter }, key, 256);
  return { salt, iter, hash: b64u(await hmac(await purpose(env, 'password'), slow)) };
}
export const hashPin = async (env, userKey, pin) => b64u(await hmac(await purpose(env, 'pin'), userKey + ':' + pin));
export const hashRecovery = async (env, userId, code) => b64u(await hmac(await purpose(env, 'recovery'), userId + ':' + cleanCode(code)));

const aes = async env => crypto.subtle.importKey('raw', await purpose(env, 'totp'), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(env, text) {
  const iv = random(12);
  return b64u(iv) + '.' + b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), te.encode(text)));
}
export async function unseal(env, sealed) {
  const [iv, data] = sealed.split('.').map(unb64u);
  return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aes(env), data));
}

// ---- Authenticator app codes (TOTP, RFC 6238: SHA-1, 6 digits, 30 seconds)
export function newTotpSecret() { return [...random(32)].map(b => B32[b & 31]).join(''); }
function unb32(s) {
  const out = []; let bits = 0, v = 0;
  for (const c of s) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; out.push((v >> bits) & 255); } }
  return new Uint8Array(out);
}
export async function totp(secret, step) {
  const msg = new DataView(new ArrayBuffer(8)); msg.setUint32(4, step);
  const h = new DataView(await hmac(unb32(secret), msg.buffer, 'SHA-1')), o = h.getUint8(19) & 15;
  return String((h.getUint32(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
/** The time step the code belongs to, or 0. One step either side allows for a phone clock that is a little off. */
export async function totpStep(secret, code, now = Date.now()) {
  const at = Math.floor(now / 30000); let hit = 0;
  for (const s of [at - 1, at, at + 1]) if (await same(await totp(secret, s), code)) hit = s;
  return hit;
}
export const totpUri = (secret, phone) => `otpauth://totp/${encodeURIComponent('Sika Watch:' + phone)}?secret=${secret}&issuer=Sika%20Watch&algorithm=SHA1&digits=6&period=30`;

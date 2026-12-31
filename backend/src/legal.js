// The privacy notice and the client agreement. The words are in web/legal.json, for the web and the phone app alike.
// Give that file a new "version" whenever the agreement changes: every owner is then asked to agree again.
import { fail, invalid, audit, iso } from './util.js';
import { sha } from './crypto.js';

// A test version can keep its agreements in a database of its own, so trying it out leaves no record in the real one
const records = c => c.env.TEST_AGREEMENTS ?? c.env.DB;
async function read(c) {
  const r = await c.env.ASSETS.fetch(new URL('/legal.json', c.url));
  return r.ok ? r.json() : null;
}
export const legal = async c => await read(c) ?? fail(404, 'not_found', 'The privacy notice can’t be shown right now. Try again later.');

/** Only shop owners agree: staff work for them, and the admin is us. */
export async function agreement(c) {
  const u = c.session.user, l = u.role === 'owner' && await read(c); if (!l) return { needed: false };
  const row = await records(c).prepare('SELECT at FROM agreements WHERE user_id = ? AND version = ?').bind(u.id, l.version).first();
  return { needed: !row, version: l.version, agreed_at: row ? iso(row.at) : null };
}
export async function agree(c, body) {
  const u = c.session.user, l = await read(c);
  if (u.role !== 'owner') fail(403, 'forbidden', 'Only the owner agrees for the shop.');
  if (!l) fail(502, 'upstream', 'The agreement can’t be saved right now. Try again in a minute.');
  if (body.agreed !== true) invalid('Tick the box to agree.');
  if (body.version !== l.version) fail(409, 'validation', 'The agreement has just changed. Read it again, then agree.');
  // The fingerprint proves which words were shown, even if someone edits the file without a new version
  const made = await records(c).prepare('INSERT INTO agreements (user_id, phone, name, shop_id, shop_name, version, text_hash, at, ip, device) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (user_id, version) DO NOTHING RETURNING id')
    .bind(u.id, u.phone, u.name, u.shop_id, u.shop_name, l.version, await sha(JSON.stringify(l.agreement)), Date.now(), c.ip, c.session.device).first();
  if (made) await audit(c, 'agreed', u, l.version);
  return agreement(c);
}

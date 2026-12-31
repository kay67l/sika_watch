// Prints new secrets for a first setup. Paste each into "npx wrangler secret put NAME". Never save them in the repository.
import { randomBytes, generateKeyPairSync } from 'node:crypto';
for (const n of ['MASTER_KEY', 'N8N_KEY', 'HOOK_KEY', 'SETUP_KEY']) console.log(n + '\n  ' + randomBytes(32).toString('base64url'));
const { kty, crv, x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
console.log('VAPID_PRIVATE_JWK\n  ' + JSON.stringify({ kty, crv, x, y, d }));

// Writes a fingerprint of the web app's files into web/sw.js, so every browser notices a new version by itself.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const web = new URL('../../web/', import.meta.url), sw = readFileSync(new URL('sw.js', web), 'utf8');
const files = sw.match(/const SHELL = \[(.*?)\]/s)[1].match(/'[^']+'/g).map(s => s.slice(2, -1) || 'index.html');
const hash = createHash('sha256').update(sw.replace(/const BUILD = '.*?'/, ''));
for (const f of files) hash.update(f).update(readFileSync(new URL(f, web)));
const build = hash.digest('hex').slice(0, 12);
writeFileSync(new URL('sw.js', web), sw.replace(/const BUILD = '.*?'/, `const BUILD = '${build}'`));
console.log('web app build', build);

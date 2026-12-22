// Gegenprobe: Node prüft die Signatur und liest den öffentlichen Schlüssel, die der Sammler selbst gerechnet hat.
import { readFileSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';
const { jwt, key } = JSON.parse(readFileSync(process.argv[2]));
const raw = Buffer.from(key, 'base64url');
const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
const [kopf, inhalt, sig] = jwt.split('.');
const ok = verify('sha256', Buffer.from(`${kopf}.${inhalt}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
if (!ok) { console.error('Signatur ungültig'); process.exit(1); }
const falsch = verify('sha256', Buffer.from(`${kopf}.${inhalt}x`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
if (falsch) { console.error('veränderter Inhalt wurde akzeptiert'); process.exit(1); }
console.log('Node bestätigt die ES256-Signatur.');

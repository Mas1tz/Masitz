// Login, koder og spærring mod gæt
import { scrypt, randomBytes, timingSafeEqual, createHmac, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { hent, ret } from './lager.mjs';
const sc = promisify(scrypt);
export const ens = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
export async function krypter(kode) { const s = randomBytes(16); return `${s.toString('hex')}:${(await sc(kode, s, 64)).toString('hex')}`; }
const FALSK = await krypter('x');
export async function passer(kode, gemt) { const [s, h] = String(gemt || FALSK).split(':'), r = await sc(String(kode), Buffer.from(s, 'hex'), 64); return timingSafeEqual(r, Buffer.from(h, 'hex')) && !!gemt; }
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const tegn = (n) => Array.from(randomBytes(n), (b) => ABC[b % ABC.length]).join('');
export const nyId = (p) => `${p}${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
let hem; export async function hemmelig() { if (!hem) hem = (await ret('hemmelig', { k: '' }, (d) => { if (d.k) return false; d.k = randomBytes(32).toString('hex'); })).k; return hem; }
const sign = (t, h) => createHmac('sha256', h).update(t).digest('base64url'), DAGE = 90;
export async function cookie(g, u, sikker) { const t = Buffer.from(JSON.stringify({ g, u: u.id, v: u.v, t: Date.now() + DAGE * 864e5 })).toString('base64url'); return `ml=${t}.${sign(t, await hemmelig())}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAGE * 86400}${sikker ? '; Secure' : ''}`; }
export const glem = 'ml=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
export async function hvem(req) {   // tjekkes mod listen hver gang, så en lukket adgang virker med det samme
  const m = /(?:^|;\s*)ml=([\w-]+)\.([\w-]+)/.exec(req.headers.get('cookie') || ''); if (!m || !ens(sign(m[1], await hemmelig()), m[2])) return null;
  const c = JSON.parse(Buffer.from(m[1], 'base64url')); if (c.t < Date.now()) return null; const folk = await hent(`g/${c.g}/folk`), u = folk && folk.find((x) => x.id === c.u);
  return u && u.v === c.v && u.status !== 'lukket' ? { g: c.g, u, folk } : null;
}
export async function spaer(slags, noegle, maks, vindue) {
  const k = `${slags}:${createHash('sha256').update(String(noegle)).digest('hex').slice(0, 16)}`; let vent = 0;
  await ret('spaer', {}, (d) => { const nu = Math.floor(Date.now() / 1000); for (const x in d) if (d[x].t < nu) delete d[x]; const e = d[k] || (d[k] = { n: 0, t: nu + vindue }); if (e.n >= maks) { vent = e.t - nu; return false; } e.n++; }); return vent;
}

// Gemmer alt i Upstash Redis på Vercel. På din egen computer (npm start) gemmes det i mappen .lager
import { createHash, randomBytes } from 'node:crypto';

let fil;
if (process.env.LANDBRUG_LAGER) {
  const fs = await import('node:fs/promises'), path = await import('node:path');
  const rod = process.env.LANDBRUG_LAGER, sti = (k) => path.join(rod, encodeURIComponent(k)), tag = (b) => createHash('sha1').update(b).digest('hex');
  await fs.mkdir(rod, { recursive: true });
  const laes = async (k) => { try { return await fs.readFile(sti(k)); } catch { return null; } };
  fil = {
    async getWithMetadata(k, { type } = {}) { const b = await laes(k); return b && { data: type === 'json' ? JSON.parse(b) : type === 'arrayBuffer' ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b.toString(), etag: tag(b), metadata: {} }; },
    async get(k, o) { const r = await this.getWithMetadata(k, o); return r && r.data; },
    async set(k, v, { onlyIfMatch, onlyIfNew } = {}) {
      const b = Buffer.from(typeof v === 'string' ? v : new Uint8Array(v)), nu = await laes(k);
      if ((onlyIfNew && nu) || (onlyIfMatch && (!nu || tag(nu) !== onlyIfMatch))) return { modified: false };
      await fs.writeFile(sti(k), b); return { modified: true, etag: tag(b) };
    },
    setJSON(k, v, o) { return this.set(k, JSON.stringify(v), o); },
    async delete(k) { await fs.rm(sti(k), { force: true }); },
    async list({ prefix = '' } = {}) { return { blobs: (await fs.readdir(rod)).map(decodeURIComponent).filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}

// Databasen. Vercel sætter selv adressen og nøglen, når den er forbundet med projektet
const E = process.env, find = (e) => E[`KV_REST_API_${e}`] || E[`UPSTASH_REDIS_REST_${e}`] || E[Object.keys(E).find((k) => k.endsWith(`_REST_API_${e}`) || k.endsWith(`_REDIS_REST_${e}`))];
const URLEN = find('URL'), NOEGLE = find('TOKEN'), PRE = 'landbrug:';
async function red(...c) {
  const r = await fetch(URLEN, { method: 'POST', headers: { authorization: `Bearer ${NOEGLE}`, 'content-type': 'application/json' }, body: JSON.stringify(c), signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(`Databasen: ${j.error || r.status}`); return j.result;
}
// Hver værdi starter med et mærke på 12 tegn. Er mærket skiftet, har en anden rettet imens
const GEM = `local n = redis.call('GET', KEYS[1])
if ARGV[1] == 'ny' then if n then return 0 end
elseif ARGV[1] ~= '' then if (not n) or string.sub(n, 1, 12) ~= ARGV[1] then return 0 end end
redis.call('SET', KEYS[1], ARGV[2])
return 1`;
const db = {
  async getWithMetadata(k, { type } = {}) { const v = await red('GET', PRE + k); if (v === null || v === undefined) return null; const d = v.slice(12), b = type === 'arrayBuffer' ? Buffer.from(d, 'base64') : null; return { etag: v.slice(0, 12), data: b ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : JSON.parse(d) }; },
  async get(k, o) { const r = await this.getWithMetadata(k, o); return r && r.data; },
  async set(k, v, { onlyIfMatch, onlyIfNew } = {}) { const d = typeof v === 'string' ? v : Buffer.from(v).toString('base64'); return { modified: (await red('EVAL', GEM, '1', PRE + k, onlyIfNew ? 'ny' : onlyIfMatch || '', randomBytes(6).toString('hex') + d)) === 1 }; },
  setJSON(k, v, o) { return this.set(k, JSON.stringify(v), o); },
  delete(k) { return red('DEL', PRE + k); },
  async list({ prefix = '' } = {}) { const ud = new Set(); let c = '0'; do { const [n, l] = await red('SCAN', c, 'MATCH', `${(PRE + prefix).replace(/[*?[\]\\]/g, '\\$&')}*`, 'COUNT', '1000'); c = String(n); l.forEach((k) => ud.add(k.slice(PRE.length))); } while (c !== '0'); return { blobs: [...ud].sort().map((key) => ({ key })) }; },
};
export const klar = () => !!(fil || (URLEN && NOEGLE));
const lager = () => fil || db;

export const hent = (k) => lager().get(k, { type: 'json' });
export const hentBytes = (k) => lager().get(k, { type: 'arrayBuffer' });
export const gemBytes = (k, v) => { const b = Buffer.from(v); return lager().set(k, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
export const slet = (k) => lager().delete(k);
export const nogler = async (prefix) => (await lager().list({ prefix })).blobs.map((b) => b.key);

// Læs, ret og gem. Retter to på samme tid, prøves der igen, så ingen overskriver den anden
const koe = new Map();
export function ret(k, start, fn) {   // én ad gangen her, og etag'en passer på, hvis flere servere kører samtidig
  const p = (koe.get(k) || Promise.resolve()).catch(() => {}).then(() => retNu(k, start, fn));
  koe.set(k, p); p.catch(() => {}).finally(() => { if (koe.get(k) === p) koe.delete(k); });
  return p;
}
async function retNu(k, start, fn) {
  for (let i = 0; i < 8; i++) {
    const r = await lager().getWithMetadata(k, { type: 'json' });
    const d = r ? r.data : structuredClone(start);
    const svar = await fn(d);
    if (svar === false) return d;
    const { modified } = await lager().setJSON(k, d, r ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
    if (modified !== false) return d;
    await new Promise((f) => setTimeout(f, 40 + Math.random() * 120));
  }
  throw new Error('Kunne ikke gemme. Prøv igen.');
}

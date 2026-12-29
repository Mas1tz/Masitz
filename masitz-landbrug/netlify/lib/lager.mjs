// Gemmer alt i Netlify Blobs. På din egen computer (npm start) gemmes det i mappen .lager
import { getStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';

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
const lager = () => fil || getStore({ name: "landbrug", consistency: 'strong' });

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

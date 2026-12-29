// Datoer og den automatiske ugeplan. Bruges af både serveren og siden
export const pl = (n) => String(n).padStart(2, '0');
const D = (d) => new Date(`${d}T12:00:00Z`), S = (x) => x.toISOString().slice(0, 10);
export const idag = (t = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen' }).format(t);
export const plus = (d, n) => { const x = D(d); x.setUTCDate(x.getUTCDate() + n); return S(x); };
export const dage = (a, b) => Math.round((D(b) - D(a)) / 864e5);          // hele dage fra a til b
export const ugedag = (d) => (D(d).getUTCDay() + 6) % 7;                   // 0 = mandag
export const mandag = (d) => plus(d, -ugedag(d));
export function ugenr(d) { const t = plus(mandag(d), 3), y = t.slice(0, 4), f = mandag(`${y}-01-04`); return { aar: +y, nr: dage(f, mandag(d)) / 7 + 1 }; }
export const ugeid = (d) => { const u = ugenr(d); return `${u.aar}-${pl(u.nr)}`; };
export const ugestart = (id) => { const [a, n] = id.split('-').map(Number); return plus(mandag(`${a}-01-04`), (n - 1) * 7); };
export const gyldigDato = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '') && !Number.isNaN(+D(d)) && S(D(d)) === d;
export const min = (k) => { const [h, m] = k.split(':').map(Number); return h * 60 + m; }, kl = (m) => `${pl(Math.floor(m / 60) % 24)}:${pl(m % 60)}`;
export const slut = (v) => min(v.s) + Math.round(v.t * 60);
export const FREM = 4;   // så mange uger frem man kan se

const HVILE = 660, KORT = 480;   // 11 timer. I landbruget må der være 8 timer i op til 30 dage om året
export const passer = (f, v) => !v.tag || f.tags.includes(v.tag);
export const harFri = (fri, u, d) => fri.some((x) => x.u === u && x.status === 'ja' && x.fra <= d && x.til >= d);

// Må personen tage vagten? Giver { nej: grund } eller { ok, kort } hvor kort = under 11 timers hvile
export function maa(f, v, ctx) {
  const { vagter, fri, maa8, brugt = {} } = ctx, mine = vagter.filter((x) => x !== v && x.id !== v.id && x.p.includes(f.id)), a = min(v.s), b = slut(v);
  if (!passer(f, v)) return { nej: `mangler tagget ${v.tag}` }; if (harFri(fri, f.id, v.d)) return { nej: 'har fri' };
  const dag = mine.filter((x) => x.d === v.d); if (dag.some((x) => min(x.s) < b && slut(x) > a)) return { nej: 'har en anden vagt' };
  const t = dag.reduce((n, x) => n + x.t, 0) + v.t; if (f.ung && (a < 360 || b > 1200)) return { nej: 'er under 18 og må ikke planlægges før 6 eller efter 20' }; if (t > (f.ung ? 8 : 13)) return { nej: 'får for mange timer på en dag' };
  const u = mandag(v.d), uge = mine.filter((x) => mandag(x.d) === u).reduce((n, x) => n + x.t, 0) + v.t; if (uge > (f.ung ? 40 : 48)) return { nej: `kommer over ${f.ung ? 40 : 48} timer` };
  const krav = f.ung ? 720 : maa8 && (brugt[f.id] || 0) < 30 ? KORT : HVILE; let mindst = 1e9;
  for (const s of [-1, 1]) { const nabo = mine.filter((x) => x.d === plus(v.d, s)); if (!nabo.length) continue; const her = [...dag, v]; mindst = Math.min(mindst, s < 0 ? 1440 + Math.min(...her.map((x) => min(x.s))) - Math.max(...nabo.map(slut)) : 1440 + Math.min(...nabo.map((x) => min(x.s))) - Math.max(...her.map(slut))); }
  if (mindst < krav) return { nej: `får kun ${Math.floor(Math.max(0, mindst) / 60)} timers hvile` };
  const har = new Set(mine.map((x) => x.d)); let r = 1; for (let i = 1; har.has(plus(v.d, -i)); i++) r++; for (let i = 1; har.has(plus(v.d, i)); i++) r++; if (r > (f.ung ? 5 : 6)) return { nej: 'mangler en ugentlig fridag' };
  return { ok: true, kort: mindst < HVILE, uge };
}
const kanTage = (folk) => folk.filter((f) => f.plan !== false && f.status === 'aktiv');
// Fylder ledige pladser. Den sværeste vagt først, og den med færrest timer får den
export function fyld(vagter, ctx, kun = () => true) {
  const folk = kanTage(ctx.folk); ctx.vagter = [...(ctx.foer || []), ...vagter]; ctx.brugt = { ...(ctx.brugt || {}) };
  const raekke = vagter.filter(kun).map((v) => ({ v, n: folk.filter((f) => passer(f, v) && !harFri(ctx.fri, f.id, v.d)).length - v.antal })).sort((a, b) => a.v.d.localeCompare(b.v.d) || a.n - b.n || a.v.s.localeCompare(b.v.s));
  for (const { v } of raekke) while (v.p.length < v.antal) {
    let bedst = null; for (const f of folk) {
      if (v.p.includes(f.id) || (v.syg || []).includes(f.id)) continue; const m = maa(f, v, ctx); if (!m.ok) continue;
      const maal = f.timer || 37, dag = ctx.vagter.filter((x) => x.d === v.d && x.p.includes(f.id)), igaar = ctx.vagter.some((x) => x.d === plus(v.d, -1) && x.sk && x.sk === v.sk && x.p.includes(f.id)), we = ugedag(v.d) > 4 ? (ctx.foer || []).filter((x) => ugedag(x.d) > 4 && x.p.includes(f.id)).length : 0;
      const p = (m.uge / maal) * 10 + (m.uge > maal ? 9 : 0) + (m.kort ? 5 : 0) + (f.tags.length - 1) * .5 + (f.rolle === 'admin' ? 1.5 : 0) + (dag.some((x) => x.sk && x.n === v.n && x.g === v.g) ? -3 : dag.length ? .8 : 0) + (igaar ? -1 : 0) + we * .7;
      if (!bedst || p < bedst.p - 1e-9 || (Math.abs(p - bedst.p) < 1e-9 && f.id < bedst.f.id)) bedst = { f, p, kort: m.kort };
    }
    if (!bedst) break; v.p.push(bedst.f.id); if (bedst.kort) ctx.brugt[bedst.f.id] = (ctx.brugt[bedst.f.id] || 0) + 1;
  }
  return vagter;
}
export const fraSkabelon = (k, d) => ({ id: `${d}-${k.id}`, d, s: k.s, t: k.t, senest: k.senest || '', n: k.n, g: k.g, tag: k.tag || '', antal: k.antal, sk: k.id, p: [] });
export function planUge(uge, ctx, { gem = [], laas = () => false } = {}) {
  const m = ugestart(uge), ud = [...gem], har = new Set(gem.map((v) => v.id));
  for (let i = 0; i < 7; i++) { const d = plus(m, i); if (laas(d)) continue; for (const k of ctx.skabeloner) if (k.dage.includes(i) && !har.has(`${d}-${k.id}`)) ud.push(fraSkabelon(k, d)); }
  fyld(ud, ctx, (v) => !laas(v.d) && !v.fast); return sorter(ud);
}
export const sorter = (l) => l.sort((a, b) => a.d.localeCompare(b.d) || a.s.localeCompare(b.s) || a.n.localeCompare(b.n));
export const mangler = (v) => Math.max(0, v.antal - v.p.length);
// Kan dagen hænge sammen uden personen? Bruges, når nogen søger fri
export function tjekFri(d, u, { folk, skabeloner, fri }) {
  const dag = (uden) => { const v = skabeloner.filter((k) => k.dage.includes(ugedag(d))).map((k) => fraSkabelon(k, d)); fyld(v, { folk: folk.filter((f) => !uden.includes(f.id)), fri, skabeloner, maa8: true }); return v; }, tael = (v) => v.reduce((n, x) => n + mangler(x), 0);
  const med = dag([]), ud = dag([u]); if (tael(ud) <= tael(med)) return { ok: true };
  return { ok: false, vagter: [...new Set(ud.filter((v) => mangler(v) > mangler(med.find((x) => x.id === v.id))).map((v) => v.n))], andre: fri.filter((x) => x.u !== u && x.status === 'ja' && x.type !== 'syg' && x.fra <= d && x.til >= d).map((x) => x.id) };
}

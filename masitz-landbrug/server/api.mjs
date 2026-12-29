// Alt under /api/. Hver gård har sine egne data under g/<id>/, og ingen kan se en andens
import { klar, hent, hentBytes, gemBytes, slet, ret, nogler } from './lager.mjs';
import * as A from './adgang.mjs';
import * as P from '../public/js/plan.js';

const json = (d, status = 200, h = {}) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
class Nej extends Error { constructor(m, s = 400) { super(m); this.s = s; } } const nej = (m, s) => { throw new Nej(m, s); };
const nu = () => Math.floor(Date.now() / 1000), str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n), tal = (v, a, b, st = a) => { const n = Number(String(v ?? '').replace(',', '.')); return v !== '' && v !== null && Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : st; };
const klok = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : ''), farve = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#3f9ef8'), g = (gid, k) => `g/${gid}/${k}`;
const OPGAVER = ['Malkning', 'Kalve', 'Foderblanding', 'Mark', 'Halm', 'Reparation', 'Rengøring', 'Andet'], BEHOV = ['Diesel', 'Halm ind', 'Foder', 'Strøelse', 'Reparation', 'Dyrlæge', 'Andet'];

const nyStam = (navn, b) => {
  const f = 'f1', k = (id, n, s, t, tag, farve, x = {}) => ({ id, n, s, t, senest: '', g: f, tag, antal: 1, dage: [0, 1, 2, 3, 4, 5, 6], farve, ...x });
  return { navn, cvr: str(b.cvr, 12), adresse: str(b.adresse, 160), mail: str(b.mail, 120), tlf: str(b.tlf, 30), logo: 0, kode: A.tegn(6), oprettet: nu(), steder: [{ id: f, navn }], tags: ['Malker', 'Kalve', 'Foderblander', 'Mark og maskiner', 'Hjælper'], opgaver: OPGAVER, behov: BEHOV,
    skabeloner: [k('s1', 'Malker', '04:00', 4, 'Malker', '#3f9ef8'), k('s2', 'Malker', '15:00', 4, 'Malker', '#3f9ef8'), k('s3', 'Kalve', '05:00', 5, 'Kalve', '#ffc400', { senest: '10:00' }), k('s4', 'Kalve', '15:00', 2, 'Kalve', '#ffc400', { senest: '18:00' }), k('s5', 'Foderblander', '06:00', 4, 'Foderblander', '#ff8a2b'), k('s6', 'Hjælper', '08:00', 5, '', '#a9bdd3', { dage: [0, 1, 2, 3, 4] })],
    halm: [{ id: 'big', navn: 'Bigballe', antal: [12, 24], pris: 0 }, { id: 'mini', navn: 'Minibig', antal: [18, 36], pris: 0 }], kunder: [], valg: { autostop: 12, auto: true, maa8: false, vigtigst: 'admin', frist: 2 } };
};
const stam = async (gid) => (await hent(g(gid, 'stam'))) || nej('Gården findes ikke', 404), friL = async (gid) => (await hent(g(gid, 'fri'))) || [], ugeH = (gid, u) => hent(g(gid, `uge/${u}`));
const log = (s, t) => ret(g(s.g, 'log'), [], (l) => { l.unshift({ t: nu(), hvem: s.u.navn, hvad: str(t, 200) }); l.length = Math.min(l.length, 600); });
const sig = (gid, til, tekst) => (til.length ? ret(g(gid, 'nyt'), [], (l) => { til.forEach((u) => l.unshift({ id: A.nyId('n'), u, t: nu(), tekst: str(tekst, 240) })); l.length = Math.min(l.length, 500); }) : null);
const admins = (folk, uden) => folk.filter((f) => f.rolle === 'admin' && f.status === 'aktiv' && f.id !== uden).map((f) => f.id);
const laas = (st) => (d) => P.dage(P.idag(), d) < st.valg.frist;
const kunAdmin = (s) => { if (s.u.rolle !== 'admin') nej('Kun for administratorer', 403); };
const fuld = (f) => ({ id: f.id, navn: f.navn, bruger: f.bruger, rolle: f.rolle, status: f.status, tags: f.tags, billede: f.billede || 0, tlf: f.tlf || '', mail: f.mail || '', timer: f.timer, ung: !!f.ung, plan: f.plan !== false, oprettet: f.oprettet, sidst: f.sidst || 0, skift: !!f.skift }), lille = (f) => ({ id: f.id, navn: f.navn, rolle: f.rolle, status: f.status, tags: f.tags, billede: f.billede || 0, plan: f.plan !== false });

// ─── TIMER ───
// Uret er kun et starttidspunkt på serveren. Derfor kører det, uanset hvad der sker med telefonen
const maaned = (t) => P.idag(t * 1000).slice(0, 7), pauser = (a, til) => a.pauser.reduce((n, p) => n + Math.max(0, (p[1] || til) - p[0]), 0);
async function gemTid(gid, a, slut, x = {}) { const p = a.pauser.map((q) => [q[0], Math.min(q[1] || slut, slut)]).filter((q) => q[1] > q[0]), e = { id: a.id, u: a.u, start: a.start, slut, pause: pauser({ pauser: p }, slut), g: a.g, op: a.op, note: a.note || '', ...x }; await ret(g(gid, `tid/${maaned(a.start)}`), [], (l) => { if (l.some((y) => y.id === e.id)) return false; l.push(e); }); return e; }
async function aktive(gid, st, folk) {   // lukker ure, der har kørt for længe, eller hvis personen har mistet sin adgang
  const max = st.valg.autostop * 3600, faerdig = (a) => nu() >= a.start + max, l = (await hent(g(gid, 'ur'))) || []; if (!l.some(faerdig)) return l; const ud = [];
  const ny = await ret(g(gid, 'ur'), [], (x) => { ud.length = 0; for (let i = x.length - 1; i >= 0; i--) if (faerdig(x[i])) ud.push(...x.splice(i, 1)); return ud.length ? undefined : false; });
  for (const a of ud) { await gemTid(gid, a, a.start + max, { auto: true }); const n = (folk.find((f) => f.id === a.u) || {}).navn; await sig(gid, [a.u], `Uret stoppede selv efter ${st.valg.autostop} timer. Ret tiden, hvis den ikke passer.`); await sig(gid, admins(folk, a.u), `Uret for ${n} stoppede selv efter ${st.valg.autostop} timer.`); } return ny;
}
const tidligere = (b) => { const t = Math.floor(Number(b.kl) || 0), n = nu(); return t && t < n && n - t < 12 * 3600 ? t : n; };   // trykket uden dækning, sendt senere

// ─── UGEPLAN ───
const uger = () => { const m = P.mandag(P.idag()); return Array.from({ length: P.FREM + 1 }, (_, i) => P.ugeid(P.plus(m, i * 7))); };
async function kontekst(gid, st, folk, uge) {
  const m = P.ugestart(uge), [f, n] = [await ugeH(gid, P.ugeid(P.plus(m, -7))), await ugeH(gid, P.ugeid(P.plus(m, 7)))], brugt = {}, fri = await friL(gid), foer = [...((f && f.vagter) || []), ...((n && n.vagter) || [])];
  if (st.valg.maa8) { const aar = uge.slice(0, 4), alle = (await Promise.all((await nogler(g(gid, `uge/${aar}-`))).filter((k) => !k.endsWith(uge)).map((k) => hent(k)))).flatMap((x) => (x ? x.vagter : [])); for (const p of folk) { const d = {}; alle.filter((v) => v.p.includes(p.id)).forEach((v) => { const e = d[v.d] || (d[v.d] = [1e9, 0]); e[0] = Math.min(e[0], P.min(v.s)); e[1] = Math.max(e[1], P.slut(v)); }); brugt[p.id] = Object.keys(d).filter((x) => { const i = d[P.plus(x, 1)]; return i && 1440 + i[0] - d[x][1] < 660; }).length; } }
  return { folk, skabeloner: st.skabeloner, fri, foer, maa8: st.valg.maa8, brugt };
}
async function planlaeg(gid, st, folk, uge, helt) {
  const c = await kontekst(gid, st, folk, uge), l0 = laas(st);
  return ret(g(gid, `uge/${uge}`), { vagter: [] }, (d) => { const l = (x) => x < P.idag() || (l0(x) && d.vagter.some((v) => v.d === x)); const gem = d.vagter.filter((v) => l(v.d) || (!helt && v.fast)); const foer = new Set(d.vagter.filter((v) => l(v.d)).map((v) => v.id)); d.vagter = P.planUge(uge, c, { gem, laas: (x) => l(x) }).filter((v) => !l(v.d) || foer.has(v.id)); d.t = nu(); d.auto = true; });
}
async function hentUge(gid, st, folk, uge) { let d = await ugeH(gid, uge); if (!d && st.valg.auto && uger().includes(uge) && folk.some((f) => f.status === 'aktiv' && f.tags.length)) d = await planlaeg(gid, st, folk, uge); return d || { vagter: [], t: 0 }; }
async function tagFri(gid, st, folk, x) {   // personen tages af vagterne, og en anden sættes på, hvis dagen ikke er låst
  const l = laas(st), aendret = new Set();
  for (const uge of new Set(Array.from({ length: P.dage(x.fra, x.til) + 1 }, (_, i) => P.ugeid(P.plus(x.fra, i))))) {
    if (!(await ugeH(gid, uge))) continue; const c = await kontekst(gid, st, folk, uge);
    await ret(g(gid, `uge/${uge}`), { vagter: [] }, (d) => { aendret.clear(); const ram = d.vagter.filter((v) => v.d >= x.fra && v.d <= x.til && v.d >= P.idag() && v.p.includes(x.u) && (x.type === 'syg' || !l(v.d))); if (!ram.length) return false; for (const v of ram) { v.p = v.p.filter((p) => p !== x.u); if (x.type === 'syg') v.syg = [...(v.syg || []), x.u]; } const foer = new Map(ram.map((v) => [v.id, [...v.p]])); P.fyld(d.vagter, c, (v) => foer.has(v.id) && !l(v.d)); ram.forEach((v) => v.p.filter((p) => !foer.get(v.id).includes(p)).forEach((p) => aendret.add(`${p}|${v.n} ${v.d.slice(8)}-${v.d.slice(5, 7)} kl. ${v.s}`))); });
    for (const a of aendret) { const [u, t] = a.split('|'); await sig(gid, [u], `Du har fået en ny vagt: ${t}`); }
  }
}
const dk = (d) => `${+d.slice(8)}/${+d.slice(5, 7)}`, span = (x) => (x.fra === x.til ? dk(x.fra) : `${dk(x.fra)} til ${dk(x.til)}`);

// ─── OPRETTELSE ───
async function tagNavn(bruger, gid, uid) { let ok = false; await ret(`navn/${bruger}`, {}, (d) => { if (d.g) { ok = false; return false; } ok = true; d.g = gid; d.u = uid; }); return ok; }
const brugernavn = (v) => { const b = str(v, 40).toLowerCase(); if (!/^[a-z0-9æøå._@-]{3,40}$/.test(b)) nej('Brugernavnet skal være mindst 3 tegn uden mellemrum.'); return b; }, kodeOk = (v) => { const k = String(v || ''); if (k.length < 6 || k.length > 100) nej('Koden skal være mindst 6 tegn.'); return k; }, navnOk = (v) => { const n = str(v, 80); if (n.length < 2) nej('Skriv det fulde navn.'); return n; };
const person = (b, x) => ({ id: A.nyId('u'), v: 1, navn: navnOk(b.navn), tlf: str(b.tlf, 30), mail: str(b.mail, 120), tags: [], timer: 37, ung: false, plan: true, rolle: 'bruger', status: 'aktiv', oprettet: nu(), ...x });
async function ledigt(navn) { const b = navn.toLowerCase().normalize('NFC').replace(/[^a-zæøå ]/g, '').trim().split(/\s+/), r = `${b[0] || 'bruger'}${b.length > 1 ? `.${b.at(-1)[0]}` : ''}`; for (let i = 0; i < 60; i++) { const n = i ? `${r}${i + 1}` : r; if (n.length >= 3 && !(await hent(`navn/${n}`))) return n; } return `bruger${Date.now().toString(36)}`; }

const R = {
  'GET start': async ({ s }) => {
    if (!s) return json({ mig: null }); if (s.u.status === 'afventer') { const st = await stam(s.g); return json({ mig: { id: s.u.id, navn: s.u.navn, status: 'afventer' }, gaard: { navn: st.navn, logo: st.logo } }); }
    const st = await stam(s.g), ad = s.u.rolle === 'admin', [ur, nyt, fri, uge, behov, oensk] = [await aktive(s.g, st, s.folk), (await hent(g(s.g, 'nyt'))) || [], await friL(s.g), await hentUge(s.g, st, s.folk, P.ugeid(P.idag())), ad ? (await hent(g(s.g, 'behov'))) || [] : [], ad ? (await hent(g(s.g, 'oensk'))) || [] : []];
    const { kode, ...aaben } = st; if (!ad) { aaben.halm = st.halm.map(({ pris, ...h }) => h); }
    return json({ mig: { ...fuld(s.u), g: s.g }, gaard: ad ? st : aaben, folk: s.folk.filter((f) => ad || f.status === 'aktiv').map(ad ? fuld : lille), ur: ad ? ur : ur.filter((x) => x.u === s.u.id), nyt: nyt.filter((x) => x.u === s.u.id).slice(0, 40), laest: s.u.laest || 0, idag: P.idag(), nu: nu(), dag: uge.vagter.filter((v) => v.d === P.idag()).map((v) => vagtUd(v, ad)), fremme: (await naeste(s, st)), venter: ad ? { fri: fri.filter((x) => x.status === 'venter').length, folk: s.folk.filter((f) => f.status === 'afventer').length, behov: behov.filter((x) => x.status === 'ny').length, tid: oensk.length } : null });
  },
  'POST opret-admin': async ({ b, ip, sik }) => {
    if (await A.spaer('opret', ip, 6, 3600)) nej('For mange forsøg. Vent lidt.', 429); const navn = str(b.landbrug, 80); if (navn.length < 2) nej('Skriv navnet på dit landbrug.'); const bn = brugernavn(b.bruger), k = kodeOk(b.kode), gen = `${A.tegn(4)}-${A.tegn(4)}-${A.tegn(4)}`, gid = A.nyId('g');
    const u = person(b, { bruger: bn, rolle: 'admin', kode: await A.krypter(k), gendan: await A.krypter(gen) }); if (!(await tagNavn(bn, gid, u.id))) nej('Brugernavnet er taget. Prøv et andet.', 409);
    const st = nyStam(navn, b); await ret(g(gid, 'stam'), st, () => {}); await ret(g(gid, 'folk'), [u], () => {}); await ret(`kode/${st.kode}`, {}, (d) => { d.g = gid; }); await log({ g: gid, u }, 'Oprettede landbruget');
    return json({ ok: true, gendan: gen }, 200, { 'set-cookie': await A.cookie(gid, u, sik) });
  },
  'POST opret-bruger': async ({ b, ip, sik }) => {
    if (await A.spaer('opret', ip, 6, 3600)) nej('For mange forsøg. Vent lidt.', 429); const kd = str(b.gaardkode, 10).toUpperCase(), h = /^[A-Z0-9]{6}$/.test(kd) && (await hent(`kode/${kd}`)); if (!h) nej('Gårdkoden passer ikke. Spørg din chef om den.', 404);
    const u = person(b, { bruger: brugernavn(b.bruger), kode: await A.krypter(kodeOk(b.kode)), status: 'afventer' }); if (!(await tagNavn(u.bruger, h.g, u.id))) nej('Brugernavnet er taget. Prøv et andet.', 409);
    const folk = await ret(g(h.g, 'folk'), [], (l) => { l.push(u); }); await sig(h.g, admins(folk), `${u.navn} vil gerne være med på gården. Godkend under Medarbejdere.`); return json({ ok: true }, 200, { 'set-cookie': await A.cookie(h.g, u, sik) });
  },
  'POST login': async ({ b, ip, sik }) => {
    const bn = str(b.bruger, 40).toLowerCase(), v = (await A.spaer('login', `${ip}|${bn}`, 8, 600)) || (await A.spaer('loginip', ip, 60, 600)); if (v) nej(`For mange forsøg. Vent ${Math.ceil(v / 60)} min.`, 429);
    const n = /^[a-z0-9æøå._@-]{3,40}$/.test(bn) ? await hent(`navn/${bn}`) : null, u = n && ((await hent(g(n.g, 'folk'))) || []).find((x) => x.id === n.u); if (!(await A.passer(b.kode, u && u.kode))) nej('Brugernavn eller kode er forkert.', 401); if (u.status === 'lukket') nej('Din adgang er lukket. Tal med din chef.', 403);
    await ret(g(n.g, 'folk'), [], (l) => { const x = l.find((y) => y.id === u.id); if (!x) return false; x.sidst = nu(); }); return json({ ok: true }, 200, { 'set-cookie': await A.cookie(n.g, u, sik) });
  },
  'POST glemt': async ({ b, ip }) => {
    const bn = str(b.bruger, 40).toLowerCase(); if (await A.spaer('glemt', ip, 6, 3600)) nej('For mange forsøg. Vent en time.', 429); const n = /^[a-z0-9æøå._@-]{3,40}$/.test(bn) ? await hent(`navn/${bn}`) : null, u = n && ((await hent(g(n.g, 'folk'))) || []).find((x) => x.id === n.u);
    if (!(await A.passer(str(b.gendan, 20).toUpperCase(), u && u.gendan))) nej('Brugernavn eller gendannelseskode er forkert.', 401); const k = await A.krypter(kodeOk(b.kode)), gen = `${A.tegn(4)}-${A.tegn(4)}-${A.tegn(4)}`, gh = await A.krypter(gen);
    await ret(g(n.g, 'folk'), [], (l) => { const x = l.find((y) => y.id === u.id); x.kode = k; x.gendan = gh; x.v++; }); return json({ ok: true, gendan: gen });
  },
  'POST logud': async () => json({ ok: true }, 200, { 'set-cookie': A.glem }),
};
const vagtUd = (v, ad) => (ad ? v : { ...v, syg: undefined }), iUge = (v) => P.ugeid(v.d);
async function naeste(s, st) { const i = P.idag(), l = []; for (const u of [P.ugeid(i), P.ugeid(P.plus(i, 7))]) { const d = u === P.ugeid(i) || (await ugeH(s.g, u)) ? await hentUge(s.g, st, s.folk, u) : { vagter: [] }; l.push(...d.vagter.filter((v) => v.d >= i && v.p.includes(s.u.id))); } return l.slice(0, 8); }

// ─── ALT HERUNDER KRÆVER LOGIN ───
const L = {
  'POST mig': async ({ s, b }) => {
    if (b.kode !== undefined) { if (!s.u.skift && !(await A.passer(b.gammel, s.u.kode))) nej('Den gamle kode er forkert.', 401); const k = await A.krypter(kodeOk(b.kode)); let u; await ret(g(s.g, 'folk'), [], (l) => { u = l.find((x) => x.id === s.u.id); u.kode = k; u.v++; delete u.skift; }); return json({ ok: true }, 200, { 'set-cookie': await A.cookie(s.g, u, s.sik) }); }
    await ret(g(s.g, 'folk'), [], (l) => { const u = l.find((x) => x.id === s.u.id); if (b.laest) u.laest = nu(); else { u.tlf = str(b.tlf, 30); u.mail = str(b.mail, 120); } }); return json({ ok: true });
  },
  'POST billede': async ({ s, url, raa }) => {   // ?til=mig | logo | <medarbejder>
    const til = url.searchParams.get('til') || 'mig', logo = til === 'logo', uid = til === 'mig' ? s.u.id : til; if (logo || uid !== s.u.id) kunAdmin(s); if (!logo && !s.folk.some((f) => f.id === uid)) nej('Findes ikke', 404); const b = raa.length > 0;
    if (b && (raa.length > 9e5 || !((raa.subarray(0, 4).toString('latin1') === 'RIFF' && raa.subarray(8, 12).toString('latin1') === 'WEBP') || raa.subarray(1, 4).toString('latin1') === 'PNG' || raa.subarray(0, 2).toString('hex') === 'ffd8'))) nej('Billedet kan ikke bruges. Prøv et andet.');
    const k = g(s.g, `img/${logo ? 'logo' : uid}`); if (b) await gemBytes(k, raa); else await slet(k); const v = b ? nu() : 0; if (logo) await ret(g(s.g, 'stam'), {}, (d) => { d.logo = v; }); else await ret(g(s.g, 'folk'), [], (l) => { l.find((x) => x.id === uid).billede = v; }); return json({ ok: true });
  },
  'GET img': async ({ s, p }) => { const id = p[1] || ''; if (id !== 'logo' && !s.folk.some((f) => f.id === id)) nej('Findes ikke', 404); const b = await hentBytes(g(s.g, `img/${id}`)); if (!b) nej('Findes ikke', 404); const x = Buffer.from(b); return new Response(new Uint8Array(x), { headers: { 'content-type': x[0] === 0xff ? 'image/jpeg' : x[0] === 0x89 ? 'image/png' : 'image/webp', 'cache-control': 'private, max-age=31536000, immutable' } }); },

  // ─── UR ───
  'POST ur': async ({ s, p, b }) => {
    const st = await stam(s.g), hvad = p[1], sted = st.steder.some((x) => x.id === b.g) ? b.g : st.steder[0].id, op = str(b.op, 60) || 'Andet', t = tidligere(b); await aktive(s.g, st, s.folk); const mit = (l) => l.find((x) => x.u === s.u.id); let ud = null, fejl = '';
    if (hvad === 'start') await ret(g(s.g, 'ur'), [], (l) => { if (mit(l)) { fejl = 'Uret kører allerede.'; return false; } fejl = ''; l.push({ id: A.nyId('t'), u: s.u.id, start: t, g: sted, op, pauser: [], note: '', ...(nu() - t > 90 ? { sen: true } : {}) }); });
    else if (hvad === 'pause') await ret(g(s.g, 'ur'), [], (l) => { const a = mit(l); if (!a) { fejl = 'Uret kører ikke.'; return false; } const q = a.pauser.at(-1); if (q && !q[1]) q[1] = Math.max(t, q[0]); else a.pauser.push([Math.max(t, a.start), 0]); });
    else if (hvad === 'stop' || hvad === 'skift') { await ret(g(s.g, 'ur'), [], (l) => { const i = l.findIndex((x) => x.u === s.u.id); if (i < 0) { fejl = 'Uret kører ikke. Det kan være stoppet af sig selv.'; return false; } ud = l.splice(i, 1)[0]; if (hvad === 'skift') l.push({ id: A.nyId('t'), u: s.u.id, start: Math.max(t, ud.start), g: sted, op, pauser: [], note: '' }); }); if (ud && !fejl) { ud.note = str(b.note, 300); await gemTid(s.g, ud, Math.max(t, ud.start)); } }
    else nej('Findes ikke', 404); if (fejl) nej(fejl, 409); return json({ ok: true });
  },
  'POST urstop': async ({ s, b }) => { kunAdmin(s); let a; await ret(g(s.g, 'ur'), [], (l) => { const i = l.findIndex((x) => x.u === b.u); if (i < 0) return false; a = l.splice(i, 1)[0]; }); if (a) { await gemTid(s.g, a, nu(), { af: s.u.navn }); await sig(s.g, [a.u], `${s.u.navn} stoppede dit ur.`); await log(s, `Stoppede uret for ${(s.folk.find((f) => f.id === a.u) || {}).navn}`); } return json({ ok: true }); },
  'GET tid': async ({ s, p, url }) => { const m = p[1] || ''; if (!/^\d{4}-\d\d$/.test(m)) nej('Forkert måned'); const alle = s.u.rolle === 'admin' && url.searchParams.get('u') !== 'mig', l = ((await hent(g(s.g, `tid/${m}`))) || []).filter((x) => alle || x.u === s.u.id), o = ((await hent(g(s.g, 'oensk'))) || []).filter((x) => alle || x.u === s.u.id); return json({ l, oensk: o }); },
  'POST tid': async ({ s, b }) => {   // admin retter direkte. Andre sender et ønske, som admin siger ja eller nej til
    const start = tal(b.start, 1.6e9, 4e9, 0), sl = tal(b.slut, 1.6e9, 4e9, 0), pause = Math.round(tal(b.pause, 0, 600, 0) * 60), ad = s.u.rolle === 'admin', u = ad && s.folk.some((f) => f.id === b.u) ? b.u : s.u.id; if (!start || sl <= start || sl - start > 86400) nej('Tjek start og slut. Slut skal ligge efter start.'); if (sl > nu() + 300) nej('Tiden kan ikke ligge ude i fremtiden.'); if (pause >= sl - start) nej('Pausen er længere end arbejdet.');
    const st = await stam(s.g), ny = { start, slut: sl, pause, g: st.steder.some((x) => x.id === b.g) ? b.g : st.steder[0].id, op: str(b.op, 60) || 'Andet', note: str(b.note, 300) }, gl = str(b.id, 40), gm = /^\d{4}-\d\d$/.test(b.m || '') ? b.m : '';
    if (!ad) { await ret(g(s.g, 'oensk'), [], (l) => { const i = l.findIndex((x) => x.u === u && gl && x.gl === gl); if (i >= 0) l.splice(i, 1); if (l.filter((x) => x.u === u).length > 40) nej('Du har mange rettelser, der venter.'); l.push({ id: A.nyId('o'), u, gl, gm, t: nu(), ...ny }); }); await sig(s.g, admins(s.folk), `${s.u.navn} vil gerne have rettet en tid.`); return json({ ok: true, venter: true }); }
    await retTid(s, u, gl, gm, ny); if (u !== s.u.id) await sig(s.g, [u], `${s.u.navn} rettede en tid for dig den ${dk(P.idag(start * 1000))}.`); return json({ ok: true });
  },
  'POST oensk': async ({ s, b }) => { kunAdmin(s); let o; await ret(g(s.g, 'oensk'), [], (l) => { const i = l.findIndex((x) => x.id === b.id); if (i < 0) return false; o = l.splice(i, 1)[0]; }); if (!o) nej('Den er allerede besvaret.', 409); if (b.ja) await retTid(s, o.u, o.gl, o.gm, { start: o.start, slut: o.slut, pause: o.pause, g: o.g, op: o.op, note: o.note }); await sig(s.g, [o.u], `Din rettelse den ${dk(P.idag(o.start * 1000))} er ${b.ja ? 'godkendt' : 'afvist'}.`); return json({ ok: true }); },
  'POST tidslet': async ({ s, b }) => { kunAdmin(s); if (!/^\d{4}-\d\d$/.test(b.m || '')) nej('Forkert måned'); let e; await ret(g(s.g, `tid/${b.m}`), [], (l) => { const i = l.findIndex((x) => x.id === b.id); if (i < 0) return false; e = l.splice(i, 1)[0]; }); if (e) { await log(s, `Slettede tid for ${(s.folk.find((f) => f.id === e.u) || {}).navn}: ${new Date(e.start * 1000).toLocaleString('da-DK', { timeZone: 'Europe/Copenhagen' })}, ${((e.slut - e.start - e.pause) / 3600).toFixed(2)} t`); await sig(s.g, [e.u], `${s.u.navn} slettede en tid for dig den ${dk(P.idag(e.start * 1000))}.`); } return json({ ok: true }); },

  // ─── UGEPLAN ───
  'GET uge': async ({ s, p }) => { const u = p[1] || ''; if (!/^\d{4}-\d\d$/.test(u) || P.ugeid(P.ugestart(u)) !== u) nej('Forkert uge'); const st = await stam(s.g), ad = s.u.rolle === 'admin'; if (P.ugestart(u) > P.ugestart(uger().at(-1))) nej('Man kan se højst en måned frem.'); const d = await hentUge(s.g, st, s.folk, u), a = P.ugestart(u), z = P.plus(a, 6); return json({ uge: u, t: d.t, vagter: d.vagter.map((v) => vagtUd(v, ad)), fri: (await friL(s.g)).filter((x) => x.status === 'ja' && x.fra <= z && x.til >= a).map((x) => ({ u: x.u, fra: x.fra, til: x.til, type: ad || x.u === s.u.id ? x.type : 'fri' })) }); },
  'POST planlaeg': async ({ s, b }) => { kunAdmin(s); const st = await stam(s.g), l = b.alle ? uger() : [String(b.uge)]; if (!l.every((u) => uger().includes(u))) nej('Ugen kan ikke planlægges.'); let m = 0; for (const u of l) m += (await planlaeg(s.g, st, s.folk, u, b.helt === true)).vagter.reduce((n, v) => n + P.mangler(v), 0); await log(s, `Lavede ugeplan for uge ${l.map((u) => +u.slice(5)).join(', ')}`); return json({ ok: true, mangler: m }); },
  'POST vagt': async ({ s, b }) => {
    kunAdmin(s); const st = await stam(s.g), v = b.vagt || {}, l = laas(st); if (!P.gyldigDato(v.d)) nej('Vælg en dato'); const uge = P.ugeid(v.d); if (!uger().includes(uge)) nej('Datoen ligger for langt væk.'); let foer = null, efter = null, advar = []; const c = await kontekst(s.g, st, s.folk, uge);
    await ret(g(s.g, `uge/${uge}`), { vagter: [] }, (d) => {
      advar = []; const i = d.vagter.findIndex((x) => x.id === v.id), gl = i >= 0 ? d.vagter[i] : null; foer = gl && structuredClone(gl); const p = (Array.isArray(v.p) ? v.p : []).filter((x, j, a) => a.indexOf(x) === j && s.folk.some((f) => f.id === x && f.status === 'aktiv')).slice(0, 12);
      if (l(v.d) && (v.d < P.idag() || d.vagter.some((x) => x.d === v.d))) { if (!gl || !(gl.syg || []).length || P.dage(P.idag(), v.d) < 0 || b.slet) nej(`Planen er låst. Den ${dk(v.d)} kunne senest rettes den ${dk(P.plus(v.d, -st.valg.frist))}.`, 409); const nye = p.filter((x) => !gl.p.includes(x)); if (gl.p.some((x) => !p.includes(x)) || nye.length > gl.syg.length) nej('Dagen er låst. Du kan kun sætte en afløser på for den, der er syg.', 409); gl.p = p; efter = gl; }
      else if (b.slet) { if (gl) d.vagter.splice(i, 1); return undefined; }
      else { const n = { id: gl ? gl.id : A.nyId('v'), d: v.d, s: klok(v.s) || nej('Skriv et starttidspunkt'), t: Math.round(tal(v.t, .25, 13, 4) * 4) / 4, senest: klok(v.senest), n: str(v.n, 60) || 'Vagt', g: st.steder.some((x) => x.id === v.g) ? v.g : st.steder[0].id, tag: st.tags.includes(v.tag) ? v.tag : '', antal: Math.round(tal(v.antal, 1, 12, 1)), sk: gl ? gl.sk : '', p, note: str(v.note, 200), fast: true, ...(gl && gl.syg ? { syg: gl.syg } : {}) }; if (gl) d.vagter[i] = n; else d.vagter.push(n); efter = n; P.sorter(d.vagter); }
      const alle = [...c.foer, ...d.vagter]; for (const x of efter.p) { const f = s.folk.find((y) => y.id === x), m = P.maa(f, efter, { ...c, vagter: alle }); if (m.nej) advar.push(`${f.navn} ${m.nej}`); } d.t = nu(); });
    const a = new Set((foer && foer.p) || []), z = new Set((efter && efter.p) || []), o = efter || foer; if (o) { const t = `${o.n} ${dk(o.d)} kl. ${o.s}`; await sig(s.g, [...z].filter((x) => !a.has(x) && x !== s.u.id), `Du har fået en vagt: ${t}`); await sig(s.g, [...a].filter((x) => !z.has(x) && x !== s.u.id), `Du er taget af vagten: ${t}`); if (foer && efter && (foer.s !== efter.s || foer.t !== efter.t)) await sig(s.g, [...z].filter((x) => a.has(x) && x !== s.u.id), `Din vagt er ændret: ${t}`); await log(s, `${b.slet ? 'Slettede' : foer ? 'Rettede' : 'Oprettede'} vagt: ${t}`); } return json({ ok: true, advar });
  },

  // ─── FRI ───
  'GET fri': async ({ s }) => { const l = await friL(s.g), ad = s.u.rolle === 'admin'; return json(l.filter((x) => ad || x.u === s.u.id).slice(-400)); },
  'POST fri': async ({ s, b }) => {
    const st = await stam(s.g), type = ['fri', 'ferie', 'syg'].includes(b.type) ? b.type : 'fri', fra = b.fra, til = b.til || b.fra, u = s.u.rolle === 'admin' && s.folk.some((f) => f.id === b.u) ? b.u : s.u.id, i = P.idag(); if (!P.gyldigDato(fra) || !P.gyldigDato(til) || til < fra) nej('Tjek datoerne.'); if (P.dage(fra, til) > 45) nej('Vælg højst 45 dage ad gangen.'); if (fra < i || P.dage(i, fra) > 400) nej('Datoen skal ligge fra i dag og højst et år frem.');
    if (type !== 'syg' && laas(st)(fra)) nej(`Ugeplanen er låst for den ${dk(fra)}. Tidligst mulige dag er ${dk(P.plus(i, st.valg.frist))}. Er du syg, så vælg Syg.`, 409); const fri = await friL(s.g); if (fri.some((x) => x.u === u && ['ja', 'venter'].includes(x.status) && x.fra <= til && x.til >= fra)) nej('Der er allerede søgt om en af de dage.', 409);
    const x = { id: A.nyId('f'), u, fra, til, type, vigtig: Math.round(tal(b.vigtig, 1, 3, 1)), grund: type === 'syg' ? '' : str(b.grund, 200), t: nu(), status: 'ja', svar: '' }, konflikt = [];
    if (type !== 'syg') for (let d = fra; d <= til; d = P.plus(d, 1)) { const r = P.tjekFri(d, u, { folk: s.folk, skabeloner: st.skabeloner, fri }); if (!r.ok) konflikt.push({ d, vagter: r.vagter, andre: r.andre }); }
    let byt = []; if (konflikt.length) { x.konflikt = konflikt; const andre = [...new Set(konflikt.flatMap((k) => k.andre))].map((id) => fri.find((y) => y.id === id)); byt = andre.filter((y) => y.vigtig < x.vigtig && !laas(st)(y.fra)); const uden = fri.filter((y) => !byt.includes(y)); const nok = byt.length && konflikt.every((k) => P.tjekFri(k.d, u, { folk: s.folk, skabeloner: st.skabeloner, fri: uden }).ok); if (!nok) byt = []; x.byt = byt.map((y) => y.id); x.status = nok && st.valg.vigtigst === 'auto' ? 'ja' : 'venter'; if (x.status === 'ja') x.svar = 'Givet, fordi den var vigtigst'; }
    await ret(g(s.g, 'fri'), [], (l) => { l.push(x); if (x.status === 'ja') for (const y of l) if ((x.byt || []).includes(y.id)) { y.status = 'taget'; y.svar = 'En anden havde vigtigere brug for dagen'; } }); const navn = s.folk.find((f) => f.id === u).navn, t = `${{ fri: 'fri', ferie: 'ferie', syg: 'syg' }[type]} ${span(x)}`;
    if (x.status === 'ja') { await tagFri(s.g, st, s.folk, x); if (byt.length) await sig(s.g, byt.map((y) => y.u), `Din fridag ${dk(byt[0].fra)} er desværre taget tilbage, fordi en anden havde vigtigere brug for den.`); await sig(s.g, admins(s.folk, s.u.id), type === 'syg' ? `${navn} er syg ${span(x)}. Tjek, om der mangler en afløser.` : `${navn} har fået ${t}.`); } else await sig(s.g, admins(s.folk, s.u.id), `${navn} søger ${t}, men dagen kan ikke hænge sammen. Du skal vælge.`);
    return json({ ok: true, status: x.status, konflikt });
  },
  'POST frisvar': async ({ s, b }) => {
    kunAdmin(s); const st = await stam(s.g); let x, y = []; await ret(g(s.g, 'fri'), [], (l) => { x = l.find((z) => z.id === b.id); if (!x || x.status !== 'venter') nej('Den er allerede besvaret.', 409); y = []; if (b.svar === 'nej') x.status = 'nej'; else { x.status = 'ja'; if (b.svar === 'byt') { y = l.filter((z) => (x.byt || []).includes(z.id) && z.status === 'ja'); y.forEach((z) => { z.status = 'taget'; z.svar = 'En anden havde vigtigere brug for dagen'; }); } } x.svar = str(b.tekst, 200); x.af = s.u.navn; });
    if (x.status === 'ja') await tagFri(s.g, st, s.folk, x); if (y.length) await sig(s.g, y.map((z) => z.u), `Din fridag ${dk(y[0].fra)} er desværre taget tilbage. ${x.svar}`); await sig(s.g, [x.u], `${x.type === 'ferie' ? 'Ferie' : 'Fri'} ${span(x)} er ${x.status === 'ja' ? 'godkendt' : 'afvist'}.${x.svar ? ` ${x.svar}` : ''}`); await log(s, `${x.status === 'ja' ? 'Godkendte' : 'Afviste'} fri ${span(x)} for ${(s.folk.find((f) => f.id === x.u) || {}).navn}`); return json({ ok: true });
  },
  'POST frifortryd': async ({ s, b }) => { const ad = s.u.rolle === 'admin'; await ret(g(s.g, 'fri'), [], (l) => { const x = l.find((z) => z.id === b.id && (ad || z.u === s.u.id)); if (!x || !['ja', 'venter'].includes(x.status)) nej('Den kan ikke fortrydes.', 409); if (x.til < P.idag()) nej('Dagen er gået.', 409); x.status = 'fortrudt'; }); return json({ ok: true }); },

  // ─── HALM ───
  'GET halm': async ({ s, p }) => { const a = p[1] || P.idag().slice(0, 4); if (!/^\d{4}$/.test(a)) nej('Forkert år'); const l = (await hent(g(s.g, `halm/${a}`))) || []; return json(s.u.rolle === 'admin' ? l : l.filter((x) => x.u === s.u.id).slice(-60)); },
  'POST halm': async ({ s, b }) => {
    const st = await stam(s.g), h = st.halm.find((x) => x.id === b.type) || nej('Vælg en type'), antal = Math.round(tal(b.antal, 0, 500, 0)), kunde = str(b.kunde, 80); if (antal < 1) nej('Vælg, hvor mange baller der var på læsset.'); if (!kunde) nej('Skriv, hvem halmen er hentet hos.'); const t = tidligere(b), x = { id: A.nyId('h'), u: s.u.id, t, type: h.id, antal, kunde, til: st.steder.some((y) => y.id === b.til) ? b.til : st.steder[0].id, note: str(b.note, 200) };
    await ret(g(s.g, `halm/${P.idag(t * 1000).slice(0, 4)}`), [], (l) => { l.push(x); }); if (!st.kunder.some((k) => k.navn.toLowerCase() === kunde.toLowerCase()) && st.kunder.length < 300) await ret(g(s.g, 'stam'), {}, (d) => { if (!d.kunder.some((k) => k.navn.toLowerCase() === kunde.toLowerCase())) d.kunder.push({ navn: kunde }); }); return json({ ok: true, id: x.id });
  },
  'POST halmslet': async ({ s, b }) => { const a = String(b.aar); if (!/^\d{4}$/.test(a)) nej('Forkert år'); await ret(g(s.g, `halm/${a}`), [], (l) => { const i = l.findIndex((x) => x.id === b.id); if (i < 0) nej('Findes ikke', 404); if (s.u.rolle !== 'admin' && (l[i].u !== s.u.id || nu() - l[i].t > 1800)) nej('Du kan kun fortryde et læs i en halv time. Spørg en administrator.', 403); l.splice(i, 1); }); return json({ ok: true }); },
  'POST halmret': async ({ s, b }) => { kunAdmin(s); const st = await stam(s.g); await ret(g(s.g, `halm/${/^\d{4}$/.test(b.aar) ? b.aar : nej('Forkert år')}`), [], (l) => { const x = l.find((y) => y.id === b.id) || nej('Findes ikke', 404); x.antal = Math.round(tal(b.antal, 1, 500, x.antal)); x.kunde = str(b.kunde, 80) || x.kunde; if (st.halm.some((h) => h.id === b.type)) x.type = b.type; x.rettet = s.u.navn; }); return json({ ok: true }); },

  // ─── BESTIL ───
  'POST behov': async ({ s, b }) => { const st = await stam(s.g), hv = st.behov.includes(b.hvad) ? b.hvad : 'Andet', sted = st.steder.find((x) => x.id === b.g) || st.steder[0], x = { id: A.nyId('b'), u: s.u.id, t: nu(), hvad: hv, g: sted.id, tekst: str(b.tekst, 300), haster: b.haster === true, status: 'ny' }; if (hv === 'Andet' && !x.tekst) nej('Skriv, hvad der mangler.'); await ret(g(s.g, 'behov'), [], (l) => { l.push(x); if (l.length > 1500) l.splice(0, l.length - 1500); }); await sig(s.g, admins(s.folk, s.u.id), `${x.haster ? 'HASTER: ' : ''}${sted.navn} mangler ${hv.toLowerCase()}${x.tekst ? `: ${x.tekst}` : ''}`); return json({ ok: true }); },
  'GET behov': async ({ s }) => { kunAdmin(s); return json(((await hent(g(s.g, 'behov'))) || []).slice(-300).reverse()); },
  'POST behovstatus': async ({ s, b }) => { kunAdmin(s); if (!['ny', 'bestilt', 'klaret'].includes(b.status)) nej('Ukendt status'); let x; await ret(g(s.g, 'behov'), [], (l) => { x = l.find((y) => y.id === b.id) || nej('Findes ikke', 404); x.status = b.status; x.af = s.u.navn; x.ta = nu(); }); if (x.u !== s.u.id && b.status !== 'ny') await sig(s.g, [x.u], `${x.hvad}: ${b.status === 'bestilt' ? 'er bestilt' : 'er klaret'}.`); return json({ ok: true }); },

  // ─── MEDARBEJDERE ───
  'POST folk': async ({ s, p, b }) => {
    kunAdmin(s); const st = await stam(s.g), tags = (Array.isArray(b.tags) ? b.tags : []).filter((t) => st.tags.includes(t)), felt = () => ({ navn: navnOk(b.navn), tlf: str(b.tlf, 30), mail: str(b.mail, 120), tags, timer: tal(b.timer, 0, 60, 37), ung: b.ung === true, plan: b.plan !== false, rolle: b.rolle === 'admin' ? 'admin' : 'bruger' });
    if (p[1] === 'ny') { if (s.folk.length > 200) nej('Der er for mange medarbejdere.'); const kode = A.tegn(8), u = person(b, { ...felt(), kode: await A.krypter(kode), skift: true }); u.bruger = b.bruger ? brugernavn(b.bruger) : await ledigt(u.navn); if (!(await tagNavn(u.bruger, s.g, u.id))) nej('Brugernavnet er taget. Prøv et andet.', 409); await ret(g(s.g, 'folk'), [], (l) => { l.push(u); }); await log(s, `Oprettede medarbejder: ${u.navn}`); return json({ ok: true, id: u.id, bruger: u.bruger, kode }); }
    const f = s.folk.find((x) => x.id === b.id) || nej('Findes ikke', 404), sidste = () => { if (f.rolle === 'admin' && admins(s.folk).length < 2) nej('Der skal være mindst én administrator.'); };
    if (p[1] === 'kode') { const kode = A.tegn(8), k = await A.krypter(kode); await ret(g(s.g, 'folk'), [], (l) => { const x = l.find((y) => y.id === f.id); x.kode = k; x.skift = true; x.v++; }); await log(s, `Lavede ny kode til ${f.navn}`); return json({ ok: true, bruger: f.bruger, kode }); }
    if (p[1] === 'status') {   // luk adgang: logges ud alle steder, og uret stopper med det samme
      const til = b.status === 'aktiv' ? 'aktiv' : 'lukket'; if (til === 'lukket') { sidste(); if (f.id === s.u.id) nej('Du kan ikke lukke din egen adgang.'); }
      await ret(g(s.g, 'folk'), [], (l) => { const x = l.find((y) => y.id === f.id); if (til === 'aktiv' && x.status === 'afventer') x.tags = tags.length ? tags : x.tags; x.status = til; if (til === 'lukket') x.v++; });
      if (til === 'lukket') { let a; await ret(g(s.g, 'ur'), [], (l) => { const i = l.findIndex((x) => x.u === f.id); if (i < 0) return false; a = l.splice(i, 1)[0]; }); if (a) await gemTid(s.g, a, nu(), { auto: true, af: s.u.navn }); await tagFri(s.g, st, s.folk.map((x) => (x.id === f.id ? { ...x, status: 'lukket' } : x)), { u: f.id, fra: P.plus(P.idag(), st.valg.frist), til: P.plus(P.idag(), 40), type: 'fri' }); } else await sig(s.g, [f.id], `Velkommen til ${st.navn}.`); await log(s, `${til === 'aktiv' ? 'Åbnede' : 'Lukkede'} adgangen for ${f.navn}`); return json({ ok: true });
    }
    if (p[1] === 'slet') { if (f.status === 'aktiv') nej('Luk adgangen først.'); const n = nu() - 5 * 366 * 86400, brugt = (await nogler(g(s.g, 'tid/'))).length; let har = false; if (brugt) for (const k of await nogler(g(s.g, 'tid/'))) if (((await hent(k)) || []).some((x) => x.u === f.id && x.start > n)) { har = true; break; } await ret(g(s.g, 'folk'), [], (l) => { const i = l.findIndex((x) => x.id === f.id); if (har) Object.assign(l[i], { tlf: '', mail: '', billede: 0, tags: [], kode: '', gendan: '', status: 'lukket', skjult: true, v: l[i].v + 1 }); else l.splice(i, 1); }); await slet(`navn/${f.bruger}`); await slet(g(s.g, `img/${f.id}`)); await log(s, `Slettede medarbejder: ${f.navn}`); return json({ ok: true, har }); }
    if (p[1] === 'ret') { const n = felt(); if (n.rolle !== 'admin' && f.rolle === 'admin') sidste(); await ret(g(s.g, 'folk'), [], (l) => { Object.assign(l.find((y) => y.id === f.id), n); }); await log(s, `Rettede medarbejder: ${n.navn}`); return json({ ok: true }); } return nej('Findes ikke', 404);
  },

  // ─── INDSTILLINGER ───
  'POST stam': async ({ s, b }) => {
    kunAdmin(s); const ren = (l, n, m = 40) => [...new Set((Array.isArray(l) ? l : []).map((x) => str(x, m)).filter(Boolean))].slice(0, n); let fejl = '';
    await ret(g(s.g, 'stam'), {}, (d) => {
      if (b.navn !== undefined) Object.assign(d, { navn: str(b.navn, 80) || d.navn, cvr: str(b.cvr, 12), adresse: str(b.adresse, 160), mail: str(b.mail, 120), tlf: str(b.tlf, 30) });
      if (b.valg) d.valg = { autostop: tal(b.valg.autostop, 1, 24, 12), auto: b.valg.auto === true, maa8: b.valg.maa8 === true, vigtigst: b.valg.vigtigst === 'auto' ? 'auto' : 'admin', frist: Math.round(tal(b.valg.frist, 1, 7, 2)) };
      if (b.steder) { const l = b.steder.map((x) => ({ id: d.steder.some((y) => y.id === x.id) ? x.id : A.nyId('s'), navn: str(x.navn, 60) })).filter((x) => x.navn).slice(0, 40); if (!l.length) nej('Der skal være mindst én gård.'); d.steder = l; const f = new Set(l.map((x) => x.id)); d.skabeloner.forEach((k) => { if (!f.has(k.g)) k.g = l[0].id; }); }
      if (b.tags) d.tags = ren(b.tags, 30); if (b.opgaver) d.opgaver = ren(b.opgaver, 30).length ? ren(b.opgaver, 30) : d.opgaver; if (b.behov) d.behov = [...ren(b.behov, 30).filter((x) => x !== 'Andet'), 'Andet']; if (b.kunder) d.kunder = ren(b.kunder, 300, 80).map((navn) => ({ navn }));
      if (b.halm) d.halm = b.halm.slice(0, 10).map((h) => ({ id: d.halm.some((y) => y.id === h.id) ? h.id : A.nyId('h'), navn: str(h.navn, 40), antal: (Array.isArray(h.antal) ? h.antal : []).map((x) => Math.round(tal(x, 0, 500, 0))).filter(Boolean).slice(0, 6), pris: tal(h.pris, 0, 100000, 0) })).filter((h) => h.navn);
      if (b.skabeloner) d.skabeloner = b.skabeloner.slice(0, 80).map((k) => ({ id: d.skabeloner.some((y) => y.id === k.id) ? k.id : A.nyId('k'), n: str(k.n, 60) || 'Vagt', s: klok(k.s) || '06:00', t: Math.round(tal(k.t, .25, 13, 4) * 4) / 4, senest: klok(k.senest), g: d.steder.some((x) => x.id === k.g) ? k.g : d.steder[0].id, tag: d.tags.includes(k.tag) ? k.tag : '', antal: Math.round(tal(k.antal, 1, 12, 1)), dage: [...new Set((Array.isArray(k.dage) ? k.dage : []).map(Number).filter((x) => x >= 0 && x <= 6))].sort(), farve: farve(k.farve) }));
      const sent = d.skabeloner.find((k) => k.senest && P.slut(k) > P.min(k.senest)); if (sent) nej(`${sent.n} kl. ${sent.s} slutter ${P.kl(P.slut(sent))}, men må senest gå til ${sent.senest}.`);
    }); if (b.tags) { const st = await stam(s.g); await ret(g(s.g, 'folk'), [], (l) => { l.forEach((f) => { f.tags = f.tags.filter((t) => st.tags.includes(t)); }); }); } await log(s, 'Rettede indstillinger'); return json({ ok: true });
  },
  'POST nykode': async ({ s }) => { kunAdmin(s); const st = await stam(s.g), k = A.tegn(6); await ret(`kode/${k}`, {}, (d) => { d.g = s.g; }); await ret(g(s.g, 'stam'), {}, (d) => { d.kode = k; }); await slet(`kode/${st.kode}`); return json({ kode: k }); },
  'GET log': async ({ s }) => { kunAdmin(s); return json(((await hent(g(s.g, 'log'))) || []).slice(0, 200)); },
  'GET minedata': async ({ s }) => { const ud = { person: fuld(s.u), tider: [], fri: (await friL(s.g)).filter((x) => x.u === s.u.id), halm: [], vagter: [] }; for (const k of await nogler(g(s.g, 'tid/'))) ud.tider.push(...((await hent(k)) || []).filter((x) => x.u === s.u.id)); for (const k of await nogler(g(s.g, 'halm/'))) ud.halm.push(...((await hent(k)) || []).filter((x) => x.u === s.u.id)); for (const k of await nogler(g(s.g, 'uge/'))) ud.vagter.push(...(((await hent(k)) || {}).vagter || []).filter((v) => v.p.includes(s.u.id)).map(({ p, syg, ...v }) => v)); return json(ud, 200, { 'content-disposition': 'attachment; filename="mine-data.json"' }); },
  'GET kopi': async ({ s }) => { kunAdmin(s); const ud = {}; for (const k of await nogler(g(s.g, ''))) if (!k.includes('/img/')) { const d = await hent(k); ud[k.slice(g(s.g, '').length)] = k.endsWith('/folk') ? d.map(({ kode, gendan, ...f }) => f) : d; } return json(ud, 200, { 'content-disposition': `attachment; filename="landbrug-kopi-${P.idag()}.json"` }); },
};
async function retTid(s, u, id, m, ny) {   // gammel værdi gemmes i historikken, så man altid kan se, hvad der blev rettet
  let gl = null; if (id && m) await ret(g(s.g, `tid/${m}`), [], (l) => { const i = l.findIndex((x) => x.id === id && x.u === u); if (i < 0) return false; gl = l.splice(i, 1)[0]; }); if (id && !gl) nej('Tiden findes ikke mere.', 404);
  const e = { id: gl ? gl.id : A.nyId('t'), u, ...ny, rettet: s.u.navn, hist: [...((gl && gl.hist) || []), ...(gl ? [{ start: gl.start, slut: gl.slut, pause: gl.pause, t: nu(), af: s.u.navn }] : [])].slice(-10) }; await ret(g(s.g, `tid/${maaned(ny.start)}`), [], (l) => { l.push(e); }); await log(s, `${gl ? 'Rettede' : 'Tilføjede'} tid for ${(s.folk.find((f) => f.id === u) || {}).navn}`);
}

export default async (req, ctx = {}) => {
  const url = new URL(ctx.url || req.url), p = url.pathname.replace(/^\/api\//, '').split('/').filter(Boolean).map(decodeURIComponent); if (req.headers.get('x-forwarded-proto') === 'https') url.protocol = 'https:';
  try {
    if (!klar()) nej('Databasen mangler. I Vercel: Storage, Upstash for Redis, Connect. Tryk så Redeploy.', 503);
    const n = `${req.method} ${p[0]}`, aaben = Object.hasOwn(R, n), fn = aaben ? R[n] : Object.hasOwn(L, n) ? L[n] : null; if (!fn) nej('Findes ikke', 404); let b = {}, raa;
    if (req.method === 'POST') { const fra = req.headers.get('origin'); if (req.headers.get('x-masitz') !== '1' || (fra && ![url.host, req.headers.get('host')].includes(new URL(fra).host))) nej('Afvist', 403); raa = Buffer.from(await req.arrayBuffer()); if (raa.length > (p[0] === 'billede' ? 1e6 : 3e5)) nej('For stort', 413); if (p[0] !== 'billede' && raa.length) { try { b = JSON.parse(raa.toString()); } catch { nej('Ugyldigt'); } if (!b || typeof b !== 'object') nej('Ugyldigt'); } }
    const s = await A.hvem(req), sik = url.protocol === 'https:'; if (s) s.sik = sik; if (!aaben) { if (!s) nej('Du er logget ud.', 401); if (s.u.status !== 'aktiv') nej('Din bruger er ikke godkendt endnu.', 403); }
    return await fn({ req, url, p, b, raa, s, sik, ip: ctx.ip || '' });
  } catch (e) { if (e instanceof Nej) return json({ fejl: e.message }, e.s); console.error(e); return json({ fejl: 'Der skete en fejl. Prøv igen.' }, 500); }
};

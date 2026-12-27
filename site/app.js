// Werkplan – Lageplan der Fabrik aus geo.json (Bänder, Kabel, Maschinen), Zahlen aus live.json.
import { zeichneKette, endprodukte, nutztWasser } from './ketten.js';
import { mehrzahl, setzeSprache, englisch, zahlenLocale, t as tr, aufzaehlung, uebersetzeSeite } from './sprache.js';
import { bildVon, csvVon, speichere } from './export.js';
import { stockwerkeVon } from './stockwerke.js';
import { alternativRezept, bilanz, freiKapazitaet, genutzteRezepte, plane, ROHSTOFFE, rohkosten, strombedarf, vorkommenFuer } from './planer.js';
import { startePush } from './push.js';
import { zeichneVerlauf, minilinie, trend } from './verlauf.js';

const NS = 'http://www.w3.org/2000/svg';
const $ = (s) => document.querySelector(s);
const svg = $('#karte');
const fmt = (n, d = 0) => (n == null || Number.isNaN(n) ? '–' : n.toLocaleString(zahlenLocale(), { maximumFractionDigits: d, minimumFractionDigits: d }));
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const key = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;

// Grundflächen in Metern (Breite × Länge), grob nach Spiel; unbekannte Gebäude 8 × 8
const FLAECHE = {
  Constructor: [8, 10], Smelter: [6, 9], Assembler: [10, 15], Foundry: [10, 9], Refinery: [10, 20],
  Manufacturer: [18, 20], Packager: [8, 8], Blender: [18, 16], 'Particle Accelerator': [24, 38], Converter: [16, 16],
};
// Rohstoffe stehen nicht in der Produktionsliste – die zeigt, was die Fabrik daraus macht
const ROH = new Set(['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Water', 'Crude Oil', 'Caterium Ore', 'Raw Quartz',
  'Sulfur', 'Bauxite', 'Uranium', 'Nitrogen Gas', 'SAM', 'Leaves', 'Wood', 'Mycelia', 'Biomass', 'Excited Photonic Matter']);

// Icons sind optional: liegen sie in icons/ (siehe icons-einlesen.py), erscheinen sie überall
let icons = {};
const iconUrl = (name) => (icons[name] ? `icons/${icons[name]}` : null);
function iconImg(name, cls = 'ico') {
  const u = iconUrl(name);
  if (!u) return null;
  const i = document.createElement('img');
  i.src = u; i.alt = ''; i.className = cls; i.loading = 'lazy';
  return i;
}

let geo = null, live = null, vb = null, markiert = [], zuege = [], spieler = [], folgeZug = null, lager = null, markierteKisten = [], markierteVorkommen = [];
// Anzeigenamen in der eingestellten Sprache (namen.json vom Sammler); intern bleiben die Spielnamen
let namen = {};
const dt = (n) => namen[n] || n;
// Mehrzahl für Listen mit Mengen und für Zählungen („Schrauben 2.000“, „3 Konstruktoren stehen“) – nur auf Deutsch
const deutsch = () => !englisch() && (live?.sprache ?? 'de') === 'de';
// Mehrzahl nur für Namen, die das Wiki auf Deutsch kennt – englisch gebliebene („SAM Fluctuator“) bleiben unverändert
const dtm = (n) => (deutsch() && namen[n] ? mehrzahl(namen[n]) : dt(n));
const stueckzahl = (n, name) => (deutsch() ? `${fmt(n)} ${n === 1 ? dt(name) : dtm(name)}` : `${fmt(n)} × ${dt(name)}`);
const schichten = {};

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

const REINHEIT = { get Pure() { return tr('rein'); }, get Normal() { return tr('normal'); }, get Impure() { return tr('unrein'); } };

/* ---------------------------------------------------------------- Karte zeichnen */
/* ---------------------------------------------------------------- Spielkarte als Untergrund (aus der eigenen Installation) */
// Ausschnitt der Weltkarte in Metern (Satisfactory 1.0); am Spielstand geprüft: Bänder enden genau an den Vorkommen
const WELT = { x: -3246.988, y: -3750, groesse: 7500 };
let spielkarte = null, mitKarte = false; // spielkarte: { pixel, kacheln } aus karte/karte.json
function zeichneSpielkarte() {
  schichten.karte = el('g', { class: 'spielkarte' }, svg);
  if (!spielkarte) return;
  el('image', { class: 'uebersicht', x: WELT.x, y: WELT.y, width: WELT.groesse, height: WELT.groesse, preserveAspectRatio: 'none' }, schichten.karte);
  const n = spielkarte.kacheln, k = WELT.groesse / n;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    const img = el('image', { x: WELT.x + x * k, y: WELT.y + y * k, width: k, height: k, preserveAspectRatio: 'none' }, schichten.karte);
    img.dataset.kachel = `${x}-${y}`;
  }
  schaltKarte(mitKarte);
}
// Kacheln in voller Auflösung erst laden, wenn die Übersicht zu grob wird, und nur die sichtbaren
function ladeKacheln() {
  if (!mitKarte || !spielkarte || !vb || !schichten.karte) return;
  const ue = schichten.karte.querySelector('.uebersicht'); // auch die Übersicht erst, wenn jemand die Karte einschaltet
  if (ue && !ue.hasAttribute('href')) ue.setAttribute('href', 'karte/uebersicht.jpg');
  if (vb.w / svg.clientWidth > (WELT.groesse / spielkarte.pixel) * 3) return;
  schichten.karte.querySelectorAll('image[data-kachel]:not([href])').forEach((img) => {
    const x = +img.getAttribute('x'), y = +img.getAttribute('y'), w = +img.getAttribute('width');
    if (x < vb.x + vb.w && x + w > vb.x && y < vb.y + vb.h && y + w > vb.y) img.setAttribute('href', `karte/kachel-${img.dataset.kachel}.jpg`);
  });
}
function schaltKarte(an) {
  mitKarte = an && !!spielkarte;
  $('#spielkarte').setAttribute('aria-checked', mitKarte);
  svg.classList.toggle('mit-karte', mitKarte);
  schichten.karte?.classList.toggle('aus', !mitKarte);
  try { localStorage.setItem('werkplan-spielkarte', mitKarte ? '1' : '0'); } catch { /* privat surfen: nur für diese Sitzung */ }
  ladeKacheln();
  merkeAdresse();
}
$('#spielkarte').addEventListener('click', () => schaltKarte(!mitKarte));

const OEL = new Set(['Crude Oil', 'Heavy Oil Residue', 'Fuel', 'Turbofuel', 'Liquid Biofuel', 'Rocket Fuel', 'Ionized Fuel']);
const rohrArt = (f) => (!f ? 'leer' : f === 'Water' ? 'wasser' : OEL.has(f) ? 'oel' : 'sonst');
function zeichne() {
  svg.replaceChildren();
  zeichneSpielkarte();
  const [x0, y0, x1, y1] = geo.bounds;
  const raster = el('g', {}, svg);
  let d = '';
  for (let x = Math.ceil(x0 / 100) * 100; x <= x1; x += 100) d += `M${x} ${y0}V${y1}`;
  for (let y = Math.ceil(y0 / 100) * 100; y <= y1; y += 100) d += `M${x0} ${y}H${x1}`;
  el('path', { d, class: 'r100' }, raster);

  schichten.rohstoffe = el('g', {}, svg);
  geo.nodes.forEach((n, i) => {
    const r = n.p === 'Pure' ? 9 : n.p === 'Normal' ? 7 : 5;
    const p = el('path', { d: `M${n.x} ${n.y - r}L${n.x + r} ${n.y}L${n.x} ${n.y + r}L${n.x - r} ${n.y}Z`, class: `vorkommen${n.e ? ' genutzt' : ''}${markierteVorkommen.includes(i) ? ' markiert' : ''}` }, schichten.rohstoffe);
    p.dataset.tipp = `${dt(n.t)}|${REINHEIT[n.p] || n.p}${n.e ? tr(', wird abgebaut') : tr(', frei')}`;
  });

  schichten.strom = el('g', { class: 'strom' }, svg);
  el('path', { d: geo.cables.map(([a, b, c, e]) => `M${a} ${b}L${c} ${e}`).join('') }, schichten.strom);
  // Masten erst beim Hineinzoomen; sonst laufen Leitungen scheinbar ins Leere, besonders bei Masten dicht nebeneinander
  (geo.masten || []).forEach(([x, y, n, an, max]) => {
    const c = el('circle', { cx: x, cy: y, r: 0.6, class: 'mast' }, schichten.strom);
    c.dataset.tipp = `${dt(n)}|${tr('{0} von {1} Anschlüssen belegt', an, max)}`;
  });

  schichten.baender = el('g', { class: 'baender' }, svg);
  const jeStufe = {};
  for (const [t, pts] of geo.belts) {
    let s = `M${pts[0]} ${pts[1]}`;
    for (let i = 2; i < pts.length; i += 2) s += `L${pts[i]} ${pts[i + 1]}`;
    (jeStufe[t] ||= []).push(s);
  }
  for (const [t, parts] of Object.entries(jeStufe)) el('path', { d: parts.join(''), class: `t${t}` }, schichten.baender);

  // Rohrleitungen: standardmäßig aus; Farbe nach Art der Flüssigkeit (Wasser, Öl und Kraftstoffe, sonstiges, leer)
  schichten.rohre = el('g', { class: 'rohre' }, svg);
  const jeArt = {};
  for (const [f, pts] of geo.pipes || []) {
    let d = `M${pts[0]} ${pts[1]}`;
    for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
    (jeArt[rohrArt(f)] ||= []).push(d);
  }
  for (const [art, parts] of Object.entries(jeArt)) el('path', { d: parts.join(''), class: `rohr-${art}` }, schichten.rohre);

  // Fahrwege der Lastwagen und Autos und Drohnenrouten (Hafen zu Partnerhafen, Luftlinie); beides standardmäßig aus
  schichten.fahrwege = el('g', { class: 'fahrwege' }, svg);
  const wege = (geo.fahrwege || []).map((pts) => { let d = `M${pts[0]} ${pts[1]}`; for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`; return d; });
  if (wege.length) el('path', { d: wege.join('') }, schichten.fahrwege);
  for (const h of geo.lkw || []) {
    const q = el('rect', { x: h.x - 4, y: h.y - 4, width: 8, height: 8, class: 'lkw-halt' }, schichten.fahrwege);
    q.dataset.tipp = `${h.n || tr('Lastwagen-Station')}|${tr('Haltestelle für Lastwagen')}`;
  }
  schichten.drohnen = el('g', { class: 'drohnen' }, svg);
  const hafen = new Map((geo.drohnen || []).map((d) => [d.n, d]));
  const gezogen = new Set();
  for (const d of geo.drohnen || []) {
    const partner = hafen.get(d.p), schluessel = [d.n, d.p].sort().join('|');
    if (partner && !gezogen.has(schluessel)) { gezogen.add(schluessel); el('line', { x1: d.x, y1: d.y, x2: partner.x, y2: partner.y, class: 'drohnen-route' }, schichten.drohnen); }
  }
  for (const d of geo.drohnen || []) {
    const c = el('circle', { cx: d.x, cy: d.y, r: 5, class: 'drohnen-hafen' }, schichten.drohnen);
    c.dataset.tipp = `${d.n}|${d.p ? tr('fliegt zu {0}', d.p) : tr('ohne Partner')}${d.t && d.t !== '00:00:00' ? `, ${tr('Umlauf {0}', d.t)}` : ''}`;
  }

  schichten.bahn = el('g', {}, svg);
  for (const r of geo.rails || []) {
    let s = `M${r[0]} ${r[1]}`;
    for (let i = 2; i < r.length; i += 2) s += `L${r[i]} ${r[i + 1]}`;
    el('path', { d: s, class: 'gleis' }, schichten.bahn);
  }
  for (const b of geo.stations || []) {
    const q = el('rect', { x: b.x - 8, y: b.y - 8, width: 16, height: 16, class: 'bahnhof' }, schichten.bahn);
    q.dataset.tipp = `Bahnhof ${b.n}|`;
  }
  schichten.zuege = el('g', {}, schichten.bahn);

  // Wärmebild der Auslastung: ein weicher Fleck unter jeder Maschine, von rot (steht) über gelb zu grün (voll); standardmäßig aus
  const defs = el('defs', {}, svg);
  for (let k = 0; k <= 10; k++) {
    const g = el('radialGradient', { id: `wg${k}` }, defs), f = k / 10;
    const farbe = f < 0.5 ? mische([229, 99, 77], [231, 181, 86], f * 2) : mische([231, 181, 86], [127, 184, 148], (f - 0.5) * 2);
    el('stop', { offset: '0%', 'stop-color': farbe, 'stop-opacity': 0.8 }, g);
    el('stop', { offset: '100%', 'stop-color': farbe, 'stop-opacity': 0 }, g);
  }
  schichten.waerme = el('g', { class: 'waerme' }, svg);
  const swAlle = stockwerkeVon([...geo.machines, ...geo.generators, ...geo.extractors]);
  const swM = swAlle.slice(0, geo.machines.length), swG = swAlle.slice(geo.machines.length, geo.machines.length + geo.generators.length), swE = swAlle.slice(geo.machines.length + geo.generators.length);
  geo.machines.forEach((m, i) => el('circle', { cx: m.x, cy: m.y, r: 18, fill: 'none', 'data-sw': swM[i] }, schichten.waerme));
  schichten.maschinen = el('g', {}, svg);
  geo.machines.forEach((m, i) => {
    const [w, h] = FLAECHE[m.n] || [8, 8];
    el('rect', { x: m.x - w / 2, y: m.y - h / 2, width: w, height: h, rx: 1, transform: `rotate(${m.rot} ${m.x} ${m.y})`, class: 'maschine frei', 'data-i': i, 'data-sw': swM[i] }, schichten.maschinen);
  });
  geo.generators.forEach((g, gi) => {
    const c = el('circle', { cx: g.x, cy: g.y, r: g.n.includes('Biomass') ? 3 : 6, class: 'kraftwerk' }, schichten.maschinen);
    c.dataset.tipp = `${dt(g.n)}|${fmt(g.cap)} MW`;
    c.dataset.ico = g.n;
    c.dataset.pos = key(g.x, g.y);
    c.dataset.sw = swG[gi];
  });
  geo.extractors.forEach((e, ei) => {
    const p = el('path', { d: `M${e.x} ${e.y - 6}L${e.x + 5.5} ${e.y + 4}L${e.x - 5.5} ${e.y + 4}Z`, class: 'foerderer' }, schichten.maschinen);
    p.dataset.tipp = `${dt(e.n)}|${tr('{0}, bis {1} pro Minute', dt(e.r), fmt(e.max))}`;
    p.dataset.ico = e.r;
    p.dataset.sw = swE[ei];
  });
  // Icons über allem: Maschinen zeigen ihr Produkt, Kraftwerke sich selbst, Förderer ihren Rohstoff
  schichten.icons = el('g', { class: 'karte-icons' }, schichten.maschinen);
  const icon = (name, x, y, g = 6, sw) => { const u = iconUrl(name); if (!u) return;
    const bild = el('image', { href: u, x: x - g / 2, y: y - g / 2, width: g, height: g }, schichten.icons);
    if (sw != null) bild.dataset.sw = sw;
    // Schlägt das Laden fehl (z. B. Proxy-Hänger), einmal neu versuchen, sonst lieber nichts als ein Fehlersymbol
    bild.addEventListener('error', () => {
      if (bild.dataset.neu) return bild.remove();
      bild.dataset.neu = '1';
      setTimeout(() => bild.setAttribute('href', `${u}?neu=${Date.now()}`), 1500);
    });
  };
  geo.machines.forEach((m, i) => icon(m.out[0] || m.n, m.x, m.y, 6, swM[i]));
  geo.generators.forEach((g, i) => icon(g.n, g.x, g.y, g.n.includes('Biomass') ? 5 : 8, swG[i]));
  geo.extractors.forEach((e, i) => icon(e.r, e.x, e.y + 1, 5, swE[i]));
  if (geo.hub) {
    el('circle', { cx: geo.hub.x, cy: geo.hub.y, r: 14, class: 'hub' }, schichten.maschinen);
    el('text', { x: geo.hub.x + 20, y: geo.hub.y + 5, class: 'hub-text' }, schichten.maschinen).textContent = 'HUB';
  }
  schichten.lager = el('g', {}, svg);
  schichten.marken = el('g', { class: 'marken' }, svg);
  schichten.spieler = el('g', {}, svg);
  document.querySelectorAll('[data-ebene]').forEach((c) => schichten[c.dataset.ebene].classList.toggle('aus', !c.checked));
  schichten.maschinen.after(schichten.bahn);
  faerbe();
  zeichneZuege();
  zeichneSpieler();
  zeichneLager();
  zeichneMarken();
  vorkommenTafel();
  if (live) engpaesse();
  fuelleVorschlaege();
}

function zustandVon(m) {
  if (!m.r) return 'frei';
  const pc = live?.eff[key(m.x, m.y)];
  if (pc == null) return 'frei';
  return pc >= 95 ? 'voll' : pc > 0 ? 'teil' : 'steht';
}

const mische = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
function faerbe() {
  if (!geo || !live) return;
  if (schichten.waerme) schichten.waerme.querySelectorAll('circle').forEach((c, i) => {
    const pc = live.eff[key(geo.machines[i].x, geo.machines[i].y)];
    c.setAttribute('fill', pc == null ? 'none' : `url(#wg${Math.max(0, Math.min(10, Math.round(pc / 10)))})`);
  });
  const rects = schichten.maschinen.querySelectorAll('rect.maschine');
  geo.machines.forEach((m, i) => { rects[i].setAttribute('class', `maschine ${zustandVon(m)}${markiert.includes(i) ? ' markiert' : ''}`); });
}

/* ---------------------------------------------------------------- Ausschnitt, Zoom, Verschieben */
function setze(v) {
  vb = v;
  svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  const mProPx = v.w / svg.clientWidth;
  svg.style.setProperty('--mpx', mProPx); // Schrift und Zug-Symbol bleiben beim Zoomen gleich groß
  svg.classList.toggle('nah', mProPx < 0.22); // Maschinen-Icons erst, wenn sie groß genug sind
  const ziel = mProPx * 110;
  const laenge = [5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((l) => l >= ziel * 0.6) || 2000;
  $('#massstab-strich').style.width = `${laenge / mProPx}px`;
  $('#massstab-text').textContent = laenge >= 1000 ? `${laenge / 1000} km` : `${laenge} m`;
  ladeKacheln();
  merkeAdresse();
}

/* ---------------------------------------------------------------- Teilbare Adresse: #ort=x,y,breite&suche=…&ansicht=fluss */
let adresseBereit = false, adresseTimer = 0;
function merkeAdresse() {
  if (!adresseBereit) return; // erst nach dem ersten Laden, sonst überschreibt der Startausschnitt einen geteilten Link
  clearTimeout(adresseTimer);
  adresseTimer = setTimeout(() => {
    const p = new URLSearchParams();
    if (vb) p.set('ort', [vb.x + vb.w / 2, vb.y + vb.h / 2, vb.w].map((v) => Math.round(v)).join(','));
    const q = $('#suche').value.trim();
    if (q) p.set('suche', q);
    if (ansicht === 'fluss') p.set('ansicht', 'fluss');
    if (ansicht === 'fluss' && gewaehlteKette) p.set('kette', gewaehlteKette);
    if (reiter !== 'lage') p.set('tafel', reiter);
    if (mitKarte) p.set('karte', 'spiel');
    if (plan.meilensteine.length) { p.set('planms', plan.meilensteine.map((m) => m.n).join('|')); p.set('planmin', plan.minuten); }
    else if (plan.einzel) p.set('plan', `${plan.einzel.item}:${plan.einzel.menge}`);
    history.replaceState(null, '', `#${p.toString()}`);
  }, 300);
}
function leseAdresse() {
  const p = new URLSearchParams(location.hash.slice(1));
  const ort = (p.get('ort') || '').split(',').map(Number);
  if (ort.length === 3 && ort.every(Number.isFinite) && ort[2] > 0) {
    const h = ort[2] * (svg.clientHeight / svg.clientWidth);
    setze({ x: ort[0] - ort[2] / 2, y: ort[1] - h / 2, w: ort[2], h });
  }
  if (p.get('suche')) { $('#suche').value = p.get('suche'); suche(!ort[2], true); } // mit Ausschnitt: markieren, aber nicht wegzoomen
  if (p.get('kette')) gewaehlteKette = p.get('kette');
  if (p.get('ansicht') === 'fluss') $('[data-ansicht=fluss]').click();
  if (p.get('karte') === 'spiel') schaltKarte(true);
  if (p.get('planms')) planAdresse = { ms: p.get('planms').split('|').slice(0, MAX_MS), minuten: parseInt(p.get('planmin'), 10) > 0 ? parseInt(p.get('planmin'), 10) : 60 };
  else if (p.get('plan')) {
    const i = p.get('plan').lastIndexOf(':'), menge = parseFloat(p.get('plan').slice(i + 1));
    if (i > 0 && menge > 0 && menge < 1e7) planAdresse = { einzel: { item: p.get('plan').slice(0, i), menge } };
  }
  uebernehmePlan();
  const r = p.get('tafel') || (REITER.includes(location.hash.slice(1)) ? location.hash.slice(1) : null); // auch alte Links wie #ziele
  if (r) zeigeReiter(r);
}
async function teile() {
  merkeAdresse();
  await new Promise((r) => setTimeout(r, 350));
  const url = location.href, knopf = $('#teilen');
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: document.title, url }); return; }
    let ok = false;
    if (navigator.clipboard && isSecureContext) ok = await navigator.clipboard.writeText(url).then(() => true, () => false);
    if (!ok) { // im Heimnetz ohne HTTPS gibt es die Zwischenablage-Schnittstelle nicht: alter Weg über ein Textfeld
      const t = Object.assign(document.createElement('textarea'), { value: url });
      document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove();
    }
    if (!ok) throw new Error('kopieren');
    knopf.textContent = tr('Link kopiert');
  } catch { knopf.textContent = tr('Kopieren ging nicht – Adresse oben übernehmen'); }
  setTimeout(() => { knopf.textContent = tr('Diesen Ausschnitt teilen'); }, 2500);
}
$('#teilen').addEventListener('click', teile);

function passe(x0, y0, x1, y1) {
  const r = svg.clientWidth / svg.clientHeight;
  let w = x1 - x0, h = y1 - y0;
  if (w / h > r) h = w / r; else w = h * r;
  setze({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h });
}
const ganz = () => passe(...geo.bounds);
// Erster Blick: die Hauptbasis – alle Maschinen im Umkreis von 350 m um den HUB
function basis() {
  if (!geo.hub) return ganz();
  const nah = geo.machines.filter((m) => Math.hypot(m.x - geo.hub.x, m.y - geo.hub.y) < 350);
  if (nah.length < 5) return ganz();
  const xs = nah.map((m) => m.x), ys = nah.map((m) => m.y);
  passe(Math.min(...xs) - 50, Math.min(...ys) - 50, Math.max(...xs) + 50, Math.max(...ys) + 50);
}

function zoom(faktor, px = svg.clientWidth / 2, py = svg.clientHeight / 2) {
  const w = Math.min(Math.max(vb.w * faktor, 40), mitKarte ? WELT.groesse * 1.4 : (geo.bounds[2] - geo.bounds[0]) * 3); // mit Spielkarte bis zur ganzen Welt
  const f = w / vb.w;
  const mx = vb.x + (px / svg.clientWidth) * vb.w, my = vb.y + (py / svg.clientHeight) * vb.h;
  setze({ x: mx - (mx - vb.x) * f, y: my - (my - vb.y) * f, w, h: vb.h * f });
}

svg.addEventListener('wheel', (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
const zeiger = new Map();
let pinchAbstand = 0;
// Antippen (kurz, ohne Verschieben) zeigt die Details wie das Darüberfahren mit der Maus – am Handy gibt es kein Darüberfahren
let antippen = null;
svg.addEventListener('pointerdown', (e) => {
  antippen = zeiger.size ? null : { target: e.target, x: e.clientX, y: e.clientY, t: performance.now() };
  if (handy() && !zeiger.size) { $('#ebenen').open = false; if (!$('#vt-auf').hidden) klappVerteilung(true); } // Platz für die Karte
  if (zeiger.size) $('#tipp').hidden = true; // zweiter Finger: Zoomen
  e.preventDefault(); getSelection()?.removeAllRanges(); // markierter Text würde sonst als Ziehen-und-Ablegen das Verschieben abbrechen
  if (folgeZug) { folgeZug = null; zeichneZuege(); } svg.setPointerCapture(e.pointerId); zeiger.set(e.pointerId, e); svg.classList.add('zieht'); });
svg.addEventListener('pointermove', (e) => {
  if (!zeiger.has(e.pointerId)) return tippZeigen(e);
  const alt = zeiger.get(e.pointerId);
  zeiger.set(e.pointerId, e);
  if (antippen && Math.hypot(e.clientX - antippen.x, e.clientY - antippen.y) > 8) { antippen = null; $('#tipp').hidden = true; }
  if (zeiger.size === 1) {
    const s = vb.w / svg.clientWidth;
    setze({ ...vb, x: vb.x - (e.clientX - alt.clientX) * s, y: vb.y - (e.clientY - alt.clientY) * s });
  } else if (zeiger.size === 2) {
    const [a, b] = [...zeiger.values()];
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const r = svg.getBoundingClientRect();
    if (pinchAbstand) zoom(pinchAbstand / d, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top);
    pinchAbstand = d;
  }
});
const los = (e) => { zeiger.delete(e.pointerId); pinchAbstand = 0; if (!zeiger.size) svg.classList.remove('zieht'); };
// Ein Finger trifft kleine Symbole selten genau: vom Berührpunkt aus im Umkreis von 18 px nach dem nächsten Objekt mit Details suchen.
// Nicht dem Ziel des Browsers trauen, der verschiebt Fingertipps gern auf ein größeres Nachbarobjekt (Kiste statt Kraftwerk).
const hatDetails = (t) => t && (t.dataset?.i != null || t.dataset?.k != null || t.closest?.('[data-tipp]'));
function unterDemFinger(x, y, fallback) {
  for (const r of [0, 6, 12, 18]) for (let w = 0; w < (r ? 8 : 1); w++) {
    const t = document.elementFromPoint(x + r * Math.cos(w * Math.PI / 4), y + r * Math.sin(w * Math.PI / 4));
    if (svg.contains(t) && hatDetails(t)) return t;
  }
  return fallback;
}
let letzterTipp = null; // Maschine, auf die der Finger zuletzt getippt hat: ein zweiter Tipp öffnet die Rezepte
svg.addEventListener('pointerup', (e) => {
  if (antippen && zeiger.size === 1 && performance.now() - antippen.t < 600) {
    const target = e.pointerType === 'mouse' ? antippen.target : unterDemFinger(e.clientX, e.clientY, antippen.target);
    const idx = target?.dataset?.i;
    if (idx != null && geo.machines[+idx]?.r && (e.pointerType === 'mouse' || letzterTipp === idx)) { letzterTipp = null; $('#tipp').hidden = true; oeffneRezepte(geo.machines[+idx]); }
    else { letzterTipp = e.pointerType === 'mouse' ? null : idx ?? null; tippZeigen({ target, clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType }); }
  }
  antippen = null;
  los(e);
});
svg.addEventListener('pointercancel', los);
svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') $('#tipp').hidden = true; }); // Finger heben löst auch „leave“ aus
document.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => zoom(b.dataset.zoom > 0 ? 1 / 1.5 : 1.5)));
$('[data-ganz]').addEventListener('click', () => { leereSuche(); markiereAlles(); ganz(); });
document.querySelectorAll('[data-ebene]').forEach((c) => c.addEventListener('change', () => schichten[c.dataset.ebene]?.classList.toggle('aus', !c.checked)));
window.addEventListener('resize', () => { if (vb) setze(vb); if (ansicht === 'fluss') fluss(); zeichneVerlaeufe(); });

/* ---------------------------------------------------------------- Ansicht: Lageplan oder Produktionsketten */
let ansicht = 'karte';
// Ketten pro Endprodukt; „Alles“ zeigt das große Flussdiagramm. Wasser nur auf Wunsch, es würde sonst alles überragen.
let gewaehlteKette = null, mitWasser = false;
try { mitWasser = localStorage.getItem('werkplan-wasser') === '1'; } catch { /* privat surfen */ }
const kettenMangel = (n) => { const p = live?.products?.[n]; return p && p.cons - p.prod > 1 ? p.cons - p.prod : 0; };
function maschinenText(name) {
  const m = geo?.machines.filter((x) => x.r && x.out[0] === name) || [];
  if (m.length) return stueckzahl(m.length, m[0].n);
  const e = geo?.extractors.filter((x) => x.r === name) || [];
  return e.length ? stueckzahl(e.length, e[0].n) : '';
}
function fluss() {
  if (!live) return;
  const kette = live.kette || [];
  const ende = endprodukte(kette, mitWasser);
  if (gewaehlteKette !== 'alles' && !ende.some((e) => e.n === gewaehlteKette)) gewaehlteKette = ende[0]?.n || 'alles';
  // Auswahl
  const wahl = $('#ketten-wahl');
  wahl.replaceChildren();
  const knopf = (wert, text, icon, fehlt) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-pressed', String(wert === gewaehlteKette));
    const i = icon && iconImg(icon);
    if (i) b.appendChild(i);
    b.append(text);
    if (fehlt) { const p = document.createElement('span'); p.className = 'punkt'; p.title = tr('In dieser Kette fehlt etwas'); b.appendChild(p); b.setAttribute('aria-label', `${text}, ${tr('in dieser Kette fehlt etwas')}`); }
    b.addEventListener('click', () => { gewaehlteKette = wert; fluss(); merkeAdresse(); });
    wahl.appendChild(b);
  };
  for (const e of ende) {
    const sub = new Set([e.n]);
    for (let neu = true; neu;) { neu = false; for (const [a, b] of e.links) if (sub.has(b) && !sub.has(a)) { sub.add(a); neu = true; } }
    knopf(e.n, dtm(e.n), e.n, [...sub].some(kettenMangel));
  }
  knopf('alles', tr('Alles'));
  // Inhalt
  const alles = gewaehlteKette === 'alles';
  // Der Schalter erscheint nur, wo Wasser im Bild etwas ändert: in „Alles“ oder bei Ketten, die Wasser brauchen
  const wasserWirkt = alles ? kette.some(([a]) => a === 'Water') : nutztWasser(kette, gewaehlteKette);
  $('#wasser').hidden = !wasserWirkt;
  $('#wasser').setAttribute('aria-checked', String(mitWasser));
  // Eine Kette oder, bei „Alles“, alle Endprodukte zusammen: dieselben Karten, nur mehr davon
  zeichneKette(alles ? [...ende.map((e) => e.n), ...(mitWasser && kette.some(([x, y]) => x === 'Water' && y === 'Kraftwerke') ? ['Water'] : [])] : gewaehlteKette, kette, live.products, mitWasser, $('#ketten'), {
    dt, dtm, fmt, iconUrl, maschinenText, mangel: kettenMangel,
    aufKarte: (n) => { $('[data-ansicht=karte]').click(); zeigeImPlan(n); },
  });
  // Strom: Brennstoff gehört zu den Kraftwerken, hier nur als Satz
  const strom = kette.filter(([, b, v]) => b === 'Kraftwerke' && v > 0.05);
  const satz = $('#ketten-strom');
  satz.replaceChildren();
  if (strom.length) {
    const teile = strom.map(([a, , v]) => (a === 'Water' ? tr('{0} m³ Kühlwasser', fmt(v)) : `${fmt(v, v < 10 ? 1 : 0)} ${dtm(a)}`));
    satz.append(tr('Für Strom gehen außerdem {0} pro Minute in die Kraftwerke. ', aufzaehlung(teile)));
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'wort'; b.textContent = tr('Kraftwerke ansehen');
    b.addEventListener('click', () => { $('[data-ansicht=karte]').click(); zeigeReiter('anlagen', true); $('.reiter').scrollIntoView({ block: 'start' }); });
    satz.appendChild(b);
  }
}
$('#wasser').addEventListener('click', () => {
  mitWasser = !mitWasser;
  try { localStorage.setItem('werkplan-wasser', mitWasser ? '1' : '0'); } catch { /* privat surfen */ }
  fluss();
});
document.querySelectorAll('[data-ansicht]').forEach((b) => b.addEventListener('click', () => {
  ansicht = b.dataset.ansicht;
  document.querySelectorAll('[data-ansicht]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  $('.plan').classList.toggle('zeigt-fluss', ansicht === 'fluss');
  $('#fluss-rahmen').hidden = ansicht !== 'fluss';
  $('#tipp').hidden = true;
  if (ansicht === 'fluss') fluss(); else if (vb) setze(vb);
  merkeAdresse();
}));

/* ---------------------------------------------------------------- Tooltip */
const zustandText = (z) => ({ voll: tr('läuft voll'), teil: tr('läuft gedrosselt'), steht: tr('steht'), frei: tr('ohne Rezept oder ohne Daten') })[z];
function tippZeigen(e) {
  const t = e.target, tipp = $('#tipp');
  let titel, text;
  if (t.dataset?.i != null) {
    const m = geo.machines[+t.dataset.i];
    const pc = live?.eff[key(m.x, m.y)];
    titel = m.r ? `${dt(m.n)}: ${dt(m.r)}` : dt(m.n);
    text = `${zustandText(zustandVon(m))}${pc != null && m.r ? ` (${fmt(pc)} %)` : ''}` +
      (m.out.length ? `<br>${m.out.map((o) => `${esc(dtm(o))}: ${tr('bis {0}/min', fmt(m.max[o], 1))}`).join('<br>')}` : '') +
      (m.in.length ? `<br><span>${tr('aus {0}', m.in.map((x) => `${fmtP(m.inMax?.[x] || 0)} ${esc(dtm(x))}`).join(', '))}</span>` : '') +
      (m.r ? `<br><span class="tipp-hinweis">${e.pointerType === 'mouse' || !e.pointerType ? tr('Klicken zeigt alle Rezepte.') : tr('Nochmal tippen zeigt alle Rezepte.')}</span>` : '');
  } else if (t.dataset?.k != null) {
    const k = lager.kisten[+t.dataset.k];
    titel = dt(k.n);
    const zeigen = k.inv.length > 12 ? 10 : k.inv.length; // lange Listen kürzen, sonst passt der Kasten am Handy nicht auf den Schirm
    text = tr('{0} von {1} Plätzen belegt', k.belegt, k.slots) + k.inv.slice(0, zeigen).map(([n, a]) => {
      const u = iconUrl(n);
      return `<br>${u ? `<img class="ico" src="${esc(u)}" alt="">` : ''}${esc(dtm(n))}: ${fmt(a)}`;
    }).join('') + (zeigen < k.inv.length ? `<br><span>${tr('und {0} weitere', k.inv.length - zeigen)}</span>` : '');
  } else if (t.closest?.('[data-tipp]')) {
    [titel, text] = t.closest('[data-tipp]').dataset.tipp.split('|');
    text = esc(text);
  } else { tipp.hidden = true; return; }
  tipp.innerHTML = `<b></b>${text}`;
  tipp.querySelector('b').textContent = titel;
  const quelle = t.closest?.('[data-ico]')?.dataset.ico;
  const ico = t.dataset?.i != null ? iconImg(geo.machines[+t.dataset.i].out[0] || geo.machines[+t.dataset.i].n, 'ico gross') : quelle ? iconImg(quelle, 'ico gross') : null;
  if (ico) tipp.querySelector('b').prepend(ico);
  const r = svg.getBoundingClientRect();
  tipp.hidden = false;
  // Mit dem Finger: über die Stelle, damit der Finger den Kasten nicht verdeckt
  const x = e.clientX - r.left + 14, y = e.pointerType === 'touch' ? e.clientY - r.top - tipp.offsetHeight - 24 : e.clientY - r.top + 14;
  tipp.style.left = `${Math.max(8, Math.min(x, r.width - tipp.offsetWidth - 8))}px`;
  tipp.style.top = `${Math.max(8, Math.min(y < 8 ? e.clientY - r.top + 24 : y, r.height - tipp.offsetHeight - 8))}px`;
}

/* ---------------------------------------------------------------- Tafel */
// Hebt Maschinen, Kisten und Vorkommen hervor und zoomt so, dass alle zu sehen sind
function markiereAlles({ maschinen = [], kisten = [], vorkommen = [], anlagen = [] } = {}, zoomen = true) {
  markiert = maschinen; markierteKisten = kisten; markierteVorkommen = vorkommen;
  faerbe();
  schichten.lager?.querySelectorAll('rect').forEach((r, i) => r.classList.toggle('markiert', kisten.includes(i)));
  schichten.rohstoffe?.querySelectorAll('path').forEach((p, i) => p.classList.toggle('markiert', vorkommen.includes(i)));
  for (const [ebene, liste] of [['lager', kisten], ['rohstoffe', vorkommen], ['maschinen', [...maschinen, ...anlagen]]]) {
    const c = $(`[data-ebene=${ebene}]`);
    if (liste.length && !c.checked) { c.checked = true; schichten[ebene].classList.remove('aus'); }
  }
  const pkt = [...maschinen.map((i) => geo.machines[i]), ...kisten.map((i) => lager.kisten[i]), ...vorkommen.map((i) => geo.nodes[i]), ...anlagen];
  zeichneMarken(pkt);
  if (!pkt.length || !zoomen) return;
  const xs = pkt.map((p) => p.x), ys = pkt.map((p) => p.y);
  // Rand: mindestens 50 m, bei weit verteilten Treffern ein Fünftel der Spanne – so liegt nichts unter Leiste oder Ebenen
  const rand = Math.max(50, 0.2 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));
  passe(Math.min(...xs) - rand, Math.min(...ys) - rand, Math.max(...xs) + rand, Math.max(...ys) + rand);
}
const markiere = (idx) => markiereAlles({ maschinen: idx });
// Ringe in fester Bildschirmgröße: Markiertes bleibt sichtbar, auch wenn die Treffer weit auseinander liegen
let marken = [];
function zeichneMarken(pkt = marken) {
  marken = pkt;
  if (!schichten.marken) return;
  schichten.marken.replaceChildren();
  for (const p of pkt) el('circle', { cx: p.x, cy: p.y, class: 'marke' }, schichten.marken);
}

const offen = { steht: false, prod: false, lager: false, vorkommen: false, engpass: false, meilenstein: false, plan: false };
function kuerze(liste, knopf, wer, n, wort) {
  const alle = [...liste.children];
  alle.forEach((li, i) => { li.hidden = !offen[wer] && i >= n; });
  knopf.hidden = alle.length <= n;
  knopf.textContent = offen[wer] ? tr('weniger zeigen') : `${alle.length - n} ${tr(wort[alle.length - n === 1 ? 0 : 1])}`;
  knopf.onclick = () => { offen[wer] = !offen[wer]; kuerze(liste, knopf, wer, n, wort); };
}

function dauer(s) { const h = Math.floor(s / 3600); return `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} h`; }
function uhr(t) { return new Date(t * 1000).toLocaleTimeString(zahlenLocale(), { hour: '2-digit', minute: '2-digit' }); }

function tafel() {
  $('#welt').textContent = live.session || 'Satisfactory';
  // Ein Satz statt Punkt-Kette: Zustand fett, dann Stufe, Spielzeit, Spieler
  const zustand = !live.running ? tr('Server aus') : live.paused ? tr('Pausiert') : tr('Läuft');
  const teile = [];
  if (live.tier != null) teile.push(tr('Stufe {0}', fmt(live.tier)));
  if (live.playtime) teile.push(tr('{0} gespielt', dauer(live.playtime)));
  teile.push(live.players ? tr('{0} Spieler online', live.players) : tr('niemand online'));
  $('#zustand').innerHTML = `<b${live.running && !live.paused ? ' class="laeuft"' : ''}>${zustand}.</b> ${esc(teile.join(', '))}.` +
    (live.paused || !live.players ? `<br>${tr('Die Zahlen zeigen den Stand vor der Pause.')}` : '');

  // Strom über alle Netze
  const c = Object.values(live.circuits);
  const kap = c.reduce((s, x) => s + (x.power_capacity || 0), 0);
  const verbr = c.reduce((s, x) => s + (x.power_consumed || 0), 0);
  const spitze = c.reduce((s, x) => s + (x.power_max_consumed || 0), 0);
  $('#strom-verbrauch').textContent = fmt(verbr);
  $('#strom-kap').textContent = fmt(kap);
  const skala = Math.max(kap, spitze, 1);
  $('#strom-ist').style.width = `${(verbr / skala) * 100}%`;
  $('#strom-spitze').style.left = `calc(${(kap / skala) * 100}% - 1px)`;
  const h = $('#strom-hinweis');
  if (spitze > kap) {
    h.className = 'hinweis warn';
    h.textContent = tr('Laufen alle Maschinen voll, brauchen sie {0} MW – {1} MW mehr, als die Kraftwerke liefern. Der Strich markiert die Kraftwerksleistung.', fmt(spitze), fmt(spitze - kap));
  } else {
    h.className = 'hinweis';
    h.textContent = tr('Auch bei voller Last ({0} MW) reicht die Kraftwerksleistung.', fmt(spitze));
  }

  // Maschinen
  const n = { voll: 0, teil: 0, steht: 0, frei: 0 };
  const stehend = {};
  geo.machines.forEach((m, i) => {
    const z = zustandVon(m); n[z]++;
    if (z === 'steht') (stehend[`${m.r}|${m.n}`] ||= []).push(i);
  });
  $('#n-voll').textContent = n.voll; $('#n-teil').textContent = n.teil; $('#n-steht').textContent = n.steht;
  const liste = $('#steht-liste');
  liste.replaceChildren();
  stehendeGruppen = Object.entries(stehend).sort((a, b) => b[1].length - a[1].length);
  stehendeGruppen.forEach(([k, idx]) => {
    const [rezept, typ] = k.split('|');
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = dt(rezept);
    const ico = iconImg(geo.machines[idx[0]].out[0] || typ);
    if (ico) b.firstChild.prepend(ico);
    b.lastChild.textContent = `${stueckzahl(idx.length, typ)} ${tr(idx.length === 1 ? 'steht' : 'stehen')}`;
    b.title = tr('Im Plan zeigen');
    b.addEventListener('click', () => markiere(idx));
    li.appendChild(b); liste.appendChild(li);
  });
  kuerze(liste, $('#steht-mehr'), 'steht', 5, ['weiteres Rezept', 'weitere Rezepte']);

  // Produktion (ohne Rohstoffe), meistproduziert zuerst
  const prod = Object.entries(live.products).filter(([name, p]) => !ROH.has(name) && (p.prod || p.cons))
    .sort((a, b) => (b[1].prod || 0) - (a[1].prod || 0));
  const ol = $('#prod-liste');
  ol.replaceChildren();
  for (const [name, p] of prod) {
    const li = document.createElement('li');
    const netto = (p.prod || 0) - (p.cons || 0);
    li.innerHTML = `<span class="name"></span><b>${fmt(p.prod, p.prod < 10 ? 1 : 0)}</b>
      <span class="bar"><span style="width:${Math.min(100, ((p.prod || 0) / Math.max(p.cap || 0, 1)) * 100)}%"></span></span>
      <span class="unter"><span class="netto${netto < -1 ? ' mangel' : ''}">${netto < -1 ? tr('{0} zu wenig', fmt(-netto, 0)) : netto > 1 ? tr('{0} übrig', fmt(netto, 0)) : tr('wird ganz verbraucht')}</span><span>${tr('bis {0} möglich', fmt(p.cap, 0))}</span></span>`;
    li.querySelector('.name').textContent = dtm(name);
    li.dataset.name = name;
    li.tabIndex = 0; li.classList.add('klickbar');
    li.title = tr('{0}: Hersteller, Lager und Vorkommen im Plan zeigen', dtm(name));
    const zeig = () => { $('#suche').value = dtm(name); suche(true); };
    li.addEventListener('click', zeig);
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') zeig(); });
    const ico = iconImg(name);
    if (ico) li.querySelector('.name').prepend(ico);
    ol.appendChild(li);
  }
  kuerze(ol, $('#prod-mehr'), 'prod', 8, ['weiteres Produkt', 'weitere Produkte']);
  zeichneVerlaeufe();
  engpaesse();
  $('#fuss').textContent = tr('Karte von {0}, Zahlen von {1}.', uhr(geo.stand), uhr(live.stand));
  faerbe();
}

/* ---------------------------------------------------------------- Züge (alle 10 s, weich gleitend) */
function zeichneZuege() {
  if (!schichten.zuege) return;
  const da = new Map([...schichten.zuege.children].map((g) => [g.dataset.id, g]));
  for (const z of zuege) {
    let g = da.get(z.id);
    if (!g) {
      g = el('g', { class: 'zug' }, schichten.zuege);
      g.dataset.id = z.id;
      el('path', { d: 'M-18 -5L12 -5L20 0L12 5L-18 5Z' }, g); // Spitze zeigt in Fahrtrichtung
      el('text', { x: 0, y: 0, dy: '-1.1em', 'text-anchor': 'middle', class: 'zug-name' }, g);
      g.style.transition = 'none'; requestAnimationFrame(() => { g.style.transition = ''; });
    }
    da.delete(z.id);
    g.classList.toggle('entgleist', z.entgleist);
    g.style.transform = `translate(${z.x}px, ${z.y}px) rotate(${z.rot}deg)`;
    g.querySelector('text').textContent = z.n;
    g.querySelector('text').style.transform = `rotate(${-z.rot}deg)`;
    g.dataset.tipp = `${z.n}|${z.entgleist ? tr('entgleist! ') : ''}${fmt(z.v)} km/h${z.ziel ? tr(', nach {0}', z.ziel) : ''}${z.lastMax ? tr(', Ladung {0} von {1} t', fmt(z.last / 1000), fmt(z.lastMax / 1000)) : ''}`;
  }
  for (const g of da.values()) g.remove();
  if (folgeZug) { const z = zuege.find((x) => x.id === folgeZug); if (z && vb) setze({ ...vb, x: z.x - vb.w / 2, y: z.y - vb.h / 2 }); }

  const liste = $('#zug-liste');
  liste.replaceChildren();
  $('#zug-leer').hidden = zuege.length > 0;
  for (const z of zuege) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = z.n;
    b.lastChild.textContent = `${z.entgleist ? tr('entgleist, ') : ''}${fmt(z.v)} km/h${z.ziel ? ` ${tr('nach {0}', z.ziel)}` : ''}${folgeZug === z.id ? tr(', wird verfolgt') : ''}`;
    b.title = folgeZug === z.id ? tr('Nicht mehr verfolgen') : tr('Mit der Karte verfolgen');
    b.addEventListener('click', () => {
      folgeZug = folgeZug === z.id ? null : z.id;
      if (folgeZug && $('.plan').classList.contains('zeigt-fluss')) $('[data-ansicht=karte]').click();
      if (folgeZug && vb) setze({ x: z.x - 200, y: z.y - 200 * (vb.h / vb.w), w: 400, h: 400 * (vb.h / vb.w) });
      zeichneZuege();
    });
    li.appendChild(b); liste.appendChild(li);
  }
}
function zeichneSpieler() {
  if (!schichten.spieler) return;
  const da = new Map([...schichten.spieler.children].map((g) => [g.dataset.id, g]));
  for (const s of spieler) {
    let g = da.get(s.n);
    if (!g) {
      g = el('g', { class: 'spieler' }, schichten.spieler);
      g.dataset.id = s.n;
      el('path', { d: 'M9 -4L15 0L9 4Z' }, g); // Blickrichtung
      el('circle', { cx: 0, cy: 0 }, g);
      el('text', { x: 0, y: 0, dy: '1.6em', 'text-anchor': 'middle', class: 'spieler-name' }, g);
      g.style.transition = 'none'; requestAnimationFrame(() => { g.style.transition = ''; });
    }
    da.delete(s.n);
    g.classList.toggle('offline', !s.online);
    g.style.transform = `translate(${s.x}px, ${s.y}px) rotate(${s.rot}deg)`;
    const t = g.querySelector('text');
    t.textContent = s.online ? s.n : `${s.n} (offline)`;
    t.style.transform = `rotate(${-s.rot}deg)`;
    g.dataset.tipp = `${s.n}|${s.tot ? 'tot' : s.online ? 'online' : 'offline – zuletzt hier'}`;
  }
  for (const g of da.values()) g.remove();
}
/* ---------------------------------------------------------------- Suche */
// Alle Namen, die im Plan vorkommen (intern englisch, angezeigt in der eingestellten Sprache)
function alleNamen() {
  const n = new Set();
  for (const m of geo.machines) { n.add(m.n); m.out.forEach((o) => n.add(o)); m.in.forEach((i) => n.add(i)); }
  for (const x of geo.nodes) n.add(x.t);
  for (const x of [...geo.generators, ...geo.extractors]) n.add(x.n);
  for (const x of geo.extractors) if (x.r) n.add(x.r); // auch Wasser und Öl, die es nicht als Vorkommen gibt
  for (const [name] of lager?.summe || []) n.add(name);
  for (const k of lager?.kisten || []) n.add(k.n);
  n.delete('');
  return [...n];
}
function treffer(name) {
  const maschinen = [], kisten = [], vorkommen = [];
  geo.machines.forEach((m, i) => { if (m.n === name || m.out.includes(name)) maschinen.push(i); });
  // Wird es nirgends hergestellt (Holz, Blätter), zeigt die Suche, wer es verbraucht
  const verbraucher = !maschinen.length && !geo.nodes.some((x) => x.t === name);
  if (verbraucher) geo.machines.forEach((m, i) => { if (m.in.includes(name)) maschinen.push(i); });
  lager?.kisten.forEach((k, i) => { if (k.n === name || k.inv.some(([n]) => n === name)) kisten.push(i); });
  geo.nodes.forEach((x, i) => { if (x.t === name) vorkommen.push(i); });
  // Kraftwerke und Förderer markiert die Suche direkt (sie haben keine Nummer wie die Maschinen)
  // Kraftwerke auch, wenn sie es verbrennen oder damit kühlen; Förderer auch, wenn sie es fördern
  const nutzen = new Set((lager?.kraftwerke || []).filter((k) => k.f === name || (name === 'Water' && k.wb)).map((k) => key(k.x, k.y)));
  const kraftwerke = geo.generators.filter((g) => g.n === name || nutzen.has(key(g.x, g.y)));
  const foerderer = geo.extractors.filter((e) => e.n === name || e.r === name);
  return { maschinen, kisten, vorkommen, kraftwerke, foerderer, anlagen: [...kraftwerke, ...foerderer], verbraucher: verbraucher && maschinen.length > 0 };
}
const anzahl = (n, eins, viele) => `${fmt(n)} ${englisch() ? tr(n === 1 ? eins : viele).toLowerCase() : tr(n === 1 ? eins : viele)}`;
let gesucht = null; // zuletzt abgeschickte Suche: „change“ beim Verlassen des Felds sucht sie nicht noch einmal
function suche(zoomen, markieren = zoomen) {
  const q = $('#suche').value.trim().toLowerCase(), aus = $('#such-ergebnis');
  if (markieren) gesucht = $('#suche').value;
  if (!q || !geo) { aus.hidden = true; markiereAlles(); return; }
  const namen = alleNamen();
  const formen = (n) => [dt(n), dtm(n), n].map((x) => x.toLowerCase()); // Einzahl, Mehrzahl, Spielname
  const genau = namen.filter((n) => formen(n).includes(q));
  const gefunden = genau.length ? genau : namen.filter((n) => formen(n).some((f) => f.includes(q)));
  const t = { maschinen: [], kisten: [], vorkommen: [], kraftwerke: [], foerderer: [], anlagen: [] };
  let nurVerbraucher = gefunden.length > 0;
  for (const n of gefunden) { const x = treffer(n); for (const k in t) t[k].push(...x[k]); if (!x.verbraucher) nurVerbraucher = false; }
  for (const k in t) t[k] = [...new Set(t[k])];
  const teile = [];
  if (t.maschinen.length) teile.push(anzahl(t.maschinen.length, 'Maschine', 'Maschinen') + (nurVerbraucher ? tr(t.maschinen.length === 1 ? ' verbraucht es, keine stellt es her' : ' verbrauchen es, keine stellt es her') : ''));
  if (t.kraftwerke.length) teile.push(anzahl(t.kraftwerke.length, 'Kraftwerk', 'Kraftwerke'));
  if (t.foerderer.length) teile.push(anzahl(t.foerderer.length, 'Förderanlage', 'Förderanlagen'));
  if (t.kisten.length) teile.push(anzahl(t.kisten.length, 'Behälter', 'Behälter'));
  if (t.vorkommen.length) teile.push(anzahl(t.vorkommen.length, 'Vorkommen', 'Vorkommen'));
  aus.hidden = false;
  zeigeVerteilung(gefunden.length === 1 ? gefunden[0] : null);
  $('#vt-auf').hidden = $('#verteilung').hidden;
  klappVerteilung(handy());
  $('#such-zeile').textContent = !gefunden.length ? tr('Nichts gefunden')
    : `${gefunden.length > 3 ? tr('{0} und {1} weitere', gefunden.slice(0, 3).map(dtm).join(', '), gefunden.length - 3) : gefunden.map(dtm).join(', ')}: ${teile.join(', ') || tr('nichts im Plan')}`;
  if (markieren) markiereAlles(t, zoomen);
}
// Am Handy verdeckt die Verteilung sonst die halbe Karte: dort erst auf Wunsch aufklappen
const handy = () => matchMedia('(max-width: 860px)').matches;
function klappVerteilung(zu) {
  $('#such-ergebnis').classList.toggle('zu', zu);
  $('#vt-auf').setAttribute('aria-expanded', String(!zu));
}
$('#vt-auf').addEventListener('click', () => klappVerteilung($('#vt-auf').getAttribute('aria-expanded') === 'true'));
function leereSuche() { $('#suche').value = ''; $('#such-ergebnis').hidden = true; zeigeVerteilung(null); merkeAdresse(); }
function fuelleVorschlaege() {
  const dl = $('#such-vorschlaege');
  dl.replaceChildren(...alleNamen().map(dt).sort((a, b) => a.localeCompare(b, englisch() ? 'en' : 'de')).map((n) => Object.assign(document.createElement('option'), { value: n })));
}
$('#suche').addEventListener('input', () => suche(false));
$('#suche').addEventListener('change', () => { if ($('#suche').value !== gesucht) suche(true); merkeAdresse(); });
$('#suche').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); suche(true); }
  if (e.key === 'Escape') { leereSuche(); markiereAlles(); }
});

/* ---------------------------------------------------------------- Engpässe (Planung: alle Maschinen auf 100 %) */
const haeufigste = (liste, schluessel) => {
  const n = new Map();
  for (const x of liste) { const k = schluessel(x); n.set(k, (n.get(k) || [0, x])); n.get(k)[0]++; }
  return [...n.values()].sort((a, b) => b[0] - a[0])[0]?.[1];
};
const IMMER_DA = new Set(['Water']); // Wasser lässt sich überall pumpen, alles andere muss als freie Menge da sein
/** Hinweis, wenn ein freigeschaltetes Alternativrezept den Engpass mit freier Kapazität schließen würde (dieselbe Bilanz wie der Planer). */
function alternative(item, fehlt, vorbild, freiK) {
  const beste = alternativRezept(rezepte.rezepte, item, fehlt, vorbild?.r, freiK, IMMER_DA);
  if (!beste) return null;
  const { r, n } = beste;
  const name = dt(r.n).replace(/^(Alternativ|Alternate): /, '');
  const braucht = aufzaehlung(r.in.map(([i, v]) => `${fmtP(v * n)} ${dtm(i)}`));
  return tr('Alternative: Das freigeschaltete Rezept „{0}“ schließt die Lücke mit {1}. Es braucht {2} pro Minute, das ist frei.', name, stueckzahl(Math.ceil(n - 1e-6), r.m), braucht);
}
function verworfene() { try { return JSON.parse(localStorage.getItem('werkplan-verworfen') || '{}'); } catch { return {}; } }
function speichereVerworfene(w) { try { localStorage.setItem('werkplan-verworfen', JSON.stringify(w)); } catch { /* privat surfen */ } }

/* Ein konkreter Lösungsvorschlag je Engpass (nur auf Wunsch): was bauen, was es kostet, wo es Platz gibt */
function vorschlag(z, freiK, hub) {
  if (z.vonHand) return '';
  const teile = [];
  if (z.mehr && z.typ) {
    teile.push(tr('{0} bauen', stueckzahl(z.mehr, z.typ)));
    const mw = strombedarf({ [z.typ]: z.mehr });
    if (mw > 0) teile.push(tr('das braucht {0} MW Strom', fmt(mw)));
  }
  if (z.roh) {
    const v = vorkommenFuer(geo.nodes, z.item, z.fehlt, hub);
    if (v) teile.push(v.gedeckt ? tr(v.liste.length === 1 ? 'ein freies Vorkommen deckt es, das nächste {1} m vom HUB' : '{0} freie Vorkommen decken es, das nächste {1} m vom HUB', v.liste.length, fmt(v.naechstes)) : tr('alle {0} freien Vorkommen reichen nicht, das nächste liegt {1} m vom HUB', v.liste.length, fmt(v.naechstes)));
    else teile.push(tr('es ist kein freies Vorkommen mehr da'));
  }
  const luecke = (z.dafuer || []).map(([i, v]) => [i, v - (freiK[i] || 0)]).filter(([, d]) => d > 0.5);
  if (z.dafuer?.length) teile.push(luecke.length ? tr('dafür fehlen noch {0} pro Minute', aufzaehlung(luecke.map(([i, d]) => `${fmt(d)} ${dtm(i)}`))) : tr('die nötigen Zutaten sind in der Fabrik frei'));
  return teile.length ? `${tr('Vorschlag:')} ${teile.join('; ')}.` : '';
}
function engpaesse() {
  const { angebot, bedarf, hersteller, quellen: foerderer, fuerStrom } = bilanz(geo.machines, geo.extractors, kraftwerksGruppen());
  const frei = {};
  geo.nodes.forEach((n) => { if (!n.e) (frei[n.t] ||= []).push(n); });
  const hub = geo.hub || { x: 0, y: 0 };
  const freiK = freiKapazitaet({ angebot, bedarf });
  const zeilen = [];
  for (const [item, b] of Object.entries(bedarf)) {
    const fehlt = b - (angebot[item] || 0);
    if (fehlt < 0.5) continue;
    const z = { item, b, a: angebot[item] || 0, fehlt, anteil: fehlt / b, strom: fuerStrom[item] || 0 };
    const vorbild = hersteller[item] && haeufigste(hersteller[item], (m) => `${m.n}|${m.r}`);
    const quelle = foerderer[item] && haeufigste(foerderer[item], (e) => e.n);
    if (vorbild) {
      z.mehr = Math.ceil(fehlt / vorbild.max[item] - 0.01);
      z.typ = vorbild.n;
      z.je = vorbild.max[item];
      z.dafuer = Object.entries(vorbild.inMax || {}).map(([i, v]) => [i, v * z.mehr]);
    } else if (quelle || geo.nodes.some((n) => n.t === item)) {
      z.roh = true;
      if (quelle) { z.typ = quelle.n; z.je = quelle.max; z.mehr = Math.ceil(fehlt / quelle.max - 0.01); }
      const f = (frei[item] || []).map((n) => ({ ...n, ab: Math.hypot(n.x - hub.x, n.y - hub.y) })).sort((a, b) => a.ab - b.ab);
      z.frei = f;
    } else z.vonHand = true; // nirgends hergestellt: Blätter, Holz … kommen von Hand oder aus dem Lager
    if (rezepte && !z.vonHand && !z.roh) z.alt = alternative(item, fehlt, vorbild, freiK);
    zeilen.push(z);
  }
  // Herstellbares zuerst, nach Anteil, der fehlt; was nur von Hand kommt, ans Ende
  zeilen.sort((x, y) => (!!x.vonHand - !!y.vonHand) || (y.anteil - x.anteil));

  // Verworfene Engpässe bleiben weg, solange sich Bedarf und Kapazität kaum ändern
  const weg = verworfene();
  const gleich = (z) => { const v = weg[z.item]; return v && Math.abs(v.b - z.b) < 1 && Math.abs(v.a - z.a) < 1; };
  const nichtMehr = zeilen.filter(gleich);
  for (const k of Object.keys(weg)) if (!zeilen.some((z) => z.item === k)) delete weg[k]; // Engpass behoben: Merker löschen
  speichereVerworfene(weg);
  zeilen.splice(0, zeilen.length, ...zeilen.filter((z) => !gleich(z)));
  const liste = $('#engpass-liste');
  liste.replaceChildren();
  for (const z of zeilen) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = dtm(z.item);
    const ico = iconImg(z.item);
    if (ico) b.firstChild.prepend(ico);
    b.lastChild.textContent = z.vonHand ? tr('nicht hergestellt') : z.mehr ? `+${stueckzahl(z.mehr, z.typ)}` : tr('neues Vorkommen');
    b.title = tr('{0} im Plan zeigen', dtm(z.item));
    b.addEventListener('click', () => { $('#suche').value = dtm(z.item); suche(true); });
    const p = document.createElement('p');
    p.className = 'engpass-detail';
    let text = tr('{0} / min gebraucht{1}, {2} möglich.', fmt(z.b), z.strom ? ` (${z.strom >= z.b - 0.5 ? tr('alles für Kraftwerke') : tr('{0} davon für Kraftwerke', fmt(z.strom))})` : '', fmt(z.a));
    if (z.dafuer?.length) text += ` ${tr('Die zusätzlichen Maschinen brauchen {0} pro Minute.', aufzaehlung(z.dafuer.map(([i, v]) => `${fmt(v)} ${dtm(i)}`)))}`;
    else if (z.typ && z.je) text += ` ${tr('Je {0} {1} / min.', dt(z.typ), fmt(z.je))}`;
    if (z.roh) text += z.frei?.length ? ` ${tr('Frei: {0} Vorkommen, das nächste {1} und {2} m vom HUB.', z.frei.length, REINHEIT[z.frei[0].p] || z.frei[0].p, fmt(z.frei[0].ab))}` : ` ${tr('Rund um die Fabrik ist kein Vorkommen mehr frei.')}`;
    if (z.vonHand) text += ` ${tr('Kommt von Hand oder aus dem Lager.')}`;
    p.textContent = text;
    li.append(b, p);
    const v = document.createElement('button');
    v.type = 'button'; v.className = 'verwerfen'; v.textContent = tr('Verwerfen');
    v.title = tr('Ausblenden, bis sich Bedarf oder Kapazität ändern');
    v.addEventListener('click', () => { const w = verworfene(); w[z.item] = { b: z.b, a: z.a }; speichereVerworfene(w); engpaesse(); });
    const vs = zeigeVorschlaege ? vorschlag(z, freiK, hub) : '';
    if (vs) { const q = document.createElement('p'); q.className = 'engpass-detail engpass-vorschlag'; q.textContent = vs; li.append(q); }
    if (z.alt) {
      const h = document.createElement('p');
      h.className = 'engpass-detail engpass-alt';
      h.textContent = z.alt;
      li.append(h);
    }
    li.append(v);
    liste.appendChild(li);
  }
  $('#engpass-leer').hidden = zeilen.length > 0 || nichtMehr.length > 0;
  const zurueck = $('#engpass-zurueck');
  zurueck.hidden = !nichtMehr.length;
  zurueck.textContent = nichtMehr.length === 1 ? tr('1 verworfenen Engpass wieder zeigen') : tr('{0} verworfene Engpässe wieder zeigen', nichtMehr.length);
  zurueck.onclick = () => { speichereVerworfene({}); engpaesse(); };
  letzteEngpaesse = zeilen;
  kuerze(liste, $('#engpass-mehr'), 'engpass', 4, ['weiterer Engpass', 'weitere Engpässe']);
}

/* ---------------------------------------------------------------- Verteilung: woher ein Gegenstand kommt und wohin er geht (Volllast) */
function verteilung(name) {
  const gruppe = (map, k, neu) => { if (!map.has(k)) map.set(k, neu); return map.get(k); };
  const quellen = new Map(), nutzer = new Map();
  geo.machines.forEach((m, i) => {
    if (!m.r) return;
    if (m.max?.[name]) { const g = gruppe(quellen, `${m.n}|${m.r}`, { n: m.n, r: m.r, idx: [], wert: 0 }); g.idx.push(i); g.wert += m.max[name]; }
    if (m.inMax?.[name]) { const g = gruppe(nutzer, `${m.n}|${m.r}`, { n: m.n, r: m.r, idx: [], wert: 0 }); g.idx.push(i); g.wert += m.inMax[name]; }
  });
  for (const e of geo.extractors) if (e.r === name) { const g = gruppe(quellen, e.n, { n: e.n, anlagen: [], wert: 0 }); g.anlagen.push(e); g.wert += e.max; }
  for (const k of kraftwerksGruppen()) {
    if (k.f === name) nutzer.set(k.n, { n: k.n, anlagen: k.liste, wert: k.bedarf, strom: true });
    if (name === 'Water' && k.wasser) nutzer.set(`${k.n}|Wasser`, { n: k.n, anlagen: k.liste, wert: k.wasser, strom: true });
  }
  const sortiert = (map) => [...map.values()].sort((a, b) => b.wert - a.wert);
  const summe = (l) => l.reduce((x, g) => x + g.wert, 0);
  const q = sortiert(quellen), v = sortiert(nutzer);
  return { quellen: q, nutzer: v, angebot: summe(q), bedarf: summe(v) };
}
const menge = (v) => fmt(v, v < 10 && v % 1 ? 1 : 0);
function zeigeVerteilung(name, box = $('#verteilung')) {
  const v = name && geo ? verteilung(name) : null;
  box.hidden = !v || (!v.quellen.length && !v.nutzer.length);
  if (box.hidden) return;
  box.replaceChildren();
  const zeile = (g, mitRezept) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<span></span><b></b>';
    const anzahl = g.idx ? g.idx.length : g.anlagen.length;
    // „für Schrauben (Gussschrauben)“: Produkt in der Mehrzahl, alternatives Rezept in Klammern
    const m = g.idx && geo.machines[g.idx[0]], produkt = m?.out[0] || g.r, alt = /^Alternat/.test(g.r || '') ? dt(g.r).replace(/^[^:]*:\s*/, '') : '';
    b.firstChild.textContent = stueckzahl(anzahl, g.n) + (mitRezept && produkt && produkt !== name ? ` ${tr('für {0}', dtm(produkt))}${alt ? ` (${alt})` : ''}` : '');
    b.lastChild.textContent = menge(g.wert);
    b.title = tr('Im Plan zeigen');
    b.addEventListener('click', () => markiereAlles(g.idx ? { maschinen: g.idx } : { anlagen: g.anlagen }));
    li.appendChild(b); return li;
  };
  const block = (titel, gruppen, mitRezept) => {
    if (!gruppen.length) return;
    const h = document.createElement('p'); h.className = 'vt-kopf'; h.textContent = titel;
    const ul = document.createElement('ul');
    const zeigen = gruppen.length > 6 ? 5 : gruppen.length;
    gruppen.slice(0, zeigen).forEach((g) => ul.appendChild(zeile(g, mitRezept)));
    if (zeigen < gruppen.length) {
      const rest = gruppen.slice(zeigen), li = document.createElement('li');
      li.className = 'vt-rest'; li.innerHTML = '<span></span><b></b>';
      li.firstChild.textContent = tr('{0} weitere', rest.length); li.lastChild.textContent = menge(rest.reduce((x, g) => x + g.wert, 0));
      ul.appendChild(li);
    }
    box.append(h, ul);
  };
  block(tr('Kommt aus (pro Minute bei Volllast)'), v.quellen, false);
  block(v.quellen.length ? tr('Geht an') : tr('Wird verbraucht von (pro Minute bei Volllast)'), v.nutzer, true);
  if (v.quellen.length && v.nutzer.length) {
    const p = document.createElement('p'), rest = v.angebot - v.bedarf;
    p.className = `vt-saldo${rest < -0.5 ? ' mangel' : ''}`; p.innerHTML = '<span></span><b></b>';
    p.firstChild.textContent = rest < -0.5 ? tr('fehlen') : tr('bleiben übrig');
    p.lastChild.textContent = menge(Math.abs(rest));
    box.appendChild(p);
  }
}

/* ---------------------------------------------------------------- Reiter der Tafel */
let reiter = 'lage';
const REITER = ['lage', 'ziele', 'produktion', 'lager', 'wasser', 'anlagen'];
const sichtbareReiter = () => REITER.filter((r) => !$(`#r-${r}`).hidden);
function zeigeReiter(name, fokus = false) {
  if (!REITER.includes(name) || $(`#r-${name}`).hidden) return;
  reiter = name;
  if (name === 'lage') requestAnimationFrame(zeichneVerlaeufe); // im versteckten Reiter hatte das Diagramm keine Breite
  document.querySelectorAll('[data-reiter]').forEach((b) => {
    const an = b.dataset.reiter === name;
    b.setAttribute('aria-selected', an); b.tabIndex = an ? 0 : -1;
    if (an && fokus) b.focus();
  });
  REITER.forEach((r) => { $(`#p-${r}`).hidden = r !== name; });
  merkeAdresse();
}
document.querySelectorAll('[data-reiter]').forEach((b) => b.addEventListener('click', () => {
  zeigeReiter(b.dataset.reiter);
  if (matchMedia('(max-width: 860px)').matches) $('.reiter').scrollIntoView({ block: 'start', behavior: 'smooth' }); // am Handy: Tafel oben zeigen
}));
$('.reiter').addEventListener('keydown', (e) => { // Pfeiltasten wie bei Reitern üblich
  const R = sichtbareReiter(), i = R.indexOf(reiter), weiter = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (weiter) { e.preventDefault(); zeigeReiter(R[(i + weiter + R.length) % R.length], true); }
  if (e.key === 'Home') { e.preventDefault(); zeigeReiter(R[0], true); }
  if (e.key === 'End') { e.preventDefault(); zeigeReiter(R.at(-1), true); }
});

/* ---------------------------------------------------------------- Wasser: eigener Reiter, sobald Kraftwerke es brauchen (Kohle, Kernkraft) */
function zeichneWasser() {
  const gruppen = geo ? kraftwerksGruppen().filter((g) => g.wasser > 0) : [];
  const da = gruppen.length > 0;
  $('#r-wasser').hidden = !da;
  if (!da) { if (reiter === 'wasser') zeigeReiter('lage'); return; }
  const v = verteilung('Water'), rest = v.angebot - v.bedarf, knapp = rest < -0.5;
  $('#wasser-bedarf').textContent = fmt(v.bedarf);
  $('#wasser-angebot').textContent = fmt(v.angebot);
  const skala = Math.max(v.angebot, v.bedarf, 1);
  $('#wasser-ist').style.width = `${(v.bedarf / skala) * 100}%`;
  $('#wasser-ist').classList.toggle('mangel', knapp);
  $('#wasser-grenze').style.left = `calc(${(v.angebot / skala) * 100}% - 1px)`;
  const strom = v.nutzer.filter((g) => g.strom).reduce((x, g) => x + g.wert, 0);
  const saetze = [tr('Die Kraftwerke brauchen bei Volllast {0} m³ Kühlwasser pro Minute, die Pumpen schaffen {1} m³.', menge(strom), menge(v.angebot))];
  if (v.bedarf - strom > 0.5) saetze.push(tr('Andere Verbraucher nehmen davon {0} m³.', menge(v.bedarf - strom)));
  saetze.push(knapp ? tr('Es fehlen {0} m³: Nicht alle Kraftwerke laufen dann voll.', menge(-rest)) : tr('Es bleiben {0} m³ übrig.', menge(Math.max(0, rest))));
  const ohne = gruppen.reduce((x, g) => x + g.ohneWasser.length, 0);
  if (ohne) saetze.push(tr('{0} Kraftwerke stehen gerade ohne Wasser.', fmt(ohne)));
  $('#wasser-hinweis').textContent = saetze.join(' ');
  $('#wasser-hinweis').classList.toggle('warn', knapp || ohne > 0);
  zeigeVerteilung('Water', $('#wasser-verteilung'));
}

/* ---------------------------------------------------------------- Zu tun: das Dringendste aus allen Auswertungen */
let zeigeVorschlaege = false;
try { zeigeVorschlaege = localStorage.getItem('werkplan-vorschlaege') === '1'; } catch { /* privat surfen */ }
let letzteEngpaesse = [], stehendeGruppen = [];
function zuTun() {
  if (!live || !geo) return;
  const punkte = [];
  // 1. Kraftwerke ohne Brennstoff oder Wasser: liefern gerade keinen Strom
  for (const g of kraftwerksGruppen()) {
    const probleme = [...new Set([...g.leer, ...g.ohneWasser])];
    if (probleme.length) {
      const mw = probleme.reduce((x, k) => x + k.cap, 0);
      punkte.push({ stufe: 'krit', icon: g.n, titel: tr(g.ohneWasser.length && !g.leer.length ? '{0} ohne Wasser' : '{0} ohne Brennstoff', stueckzahl(probleme.length, g.n)),
        text: tr('Zusammen {0} MW, die gerade fehlen.', fmt(mw)), tun: () => markiereAlles({ anlagen: probleme }) });
    }
  }
  // (Strom bei Volllast steht direkt darüber im Strom-Block)
  // 3. Brennstoff, der für die Kraftwerke nicht reicht
  const brennstoffe = new Set();
  for (const g of kraftwerksGruppen()) {
    if (!g.f) continue;
    const v = verteilung(g.f), bleibt = v.angebot - (v.bedarf - g.bedarf);
    if (bleibt < g.bedarf * 0.98) {
      brennstoffe.add(g.f);
      const vt = vorratsTrend(g);
      punkte.push({ stufe: 'warn', icon: g.f, titel: tr('{0} reicht nicht für die {1}', dt(g.f), dtm(g.n)),
        text: `${tr('Es fehlen {0} pro Minute.', menge(g.bedarf - Math.max(0, bleibt)))} ${vt?.leer ? tr('Der Vorrat sinkt und ist gegen {0} aufgebraucht.', uhr(vt.leer)) : tr('Der Vorrat in den Kraftwerken hält {0}.', spanne(g.reicht))}`, tun: () => zeigeImPlan(g.f) });
    }
  }
  // 3b. Vorrat in den Kraftwerken sinkt: Uhrzeit, wann er aufgebraucht ist (aus dem Verlauf)
  for (const g of kraftwerksGruppen()) {
    const vt = vorratsTrend(g);
    if (!vt?.leer || brennstoffe.has(g.f) || vt.leer - Date.now() / 1000 > 6 * 3600) continue; // reicht rechnerisch, sinkt aber trotzdem (Band zu langsam, Lieferung unterbrochen)
    punkte.push({ stufe: 'warn', icon: g.f || g.n, titel: tr('{0}: Brennstoff gegen {1} aufgebraucht', dtm(g.n), uhr(vt.leer)),
      text: tr('Der Vorrat in den Kraftwerken sinkt um {0} pro Minute, obwohl genug hergestellt wird. Vermutlich kommt zu wenig an.', menge(-vt.proMinute)), tun: () => zeigeReiter('anlagen') });
  }
  // 4. Die zwei größten Engpässe, die die Fabrik selbst beheben kann
  for (const z of letzteEngpaesse.filter((z) => !z.vonHand && !brennstoffe.has(z.item)).slice(0, 2)) {
    punkte.push({ stufe: 'warn', icon: z.item, titel: tr('{0}: {1} pro Minute fehlen', dtm(z.item), menge(z.fehlt)),
      text: z.mehr ? tr('{0} mehr würden reichen.', stueckzahl(z.mehr, z.typ)) : tr('Dafür braucht es ein neues Vorkommen.'), tun: () => zeigeImPlan(z.item) });
  }
  // 5. Stehende Maschinen
  const steht = stehendeGruppen.reduce((x, [, idx]) => x + idx.length, 0);
  if (steht) {
    const [k, idx] = stehendeGruppen[0], [rezept, typ] = k.split('|');
    punkte.push({ stufe: 'krit', icon: geo.machines[idx[0]].out[0] || typ, titel: tr(steht === 1 ? '{0} Maschine steht' : '{0} Maschinen stehen', fmt(steht)),
      text: tr('Am meisten: {0} für {1}.', stueckzahl(idx.length, typ), dtm(geo.machines[idx[0]].out[0] || rezept)), tun: () => markiere(stehendeGruppen.flatMap(([, i]) => i)) });
  }
  // 6. Der nächste Meilenstein
  const m = ziele && naechsterMeilenstein();
  if (m) punkte.push({ stufe: 'ziel', titel: tr('Nächster Meilenstein: {0}', dt(m.n)),
    text: m.fehlt.length ? tr('Es fehlen noch {0}.', aufzaehlung(m.fehlt.map(([n, f]) => stueckzahl(f, n)))) : tr('Alles liegt im Lager, er kann gekauft werden.'), tun: () => zeigeReiter('ziele') });

  const liste = $('#tun-liste');
  liste.replaceChildren();
  for (const t of punkte) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.className = `tun-${t.stufe}`;
    b.innerHTML = '<span class="tun-titel"></span><span class="tun-text"></span>';
    b.firstChild.textContent = t.titel;
    const ico = t.icon && iconImg(t.icon);
    if (ico) b.firstChild.prepend(ico);
    b.lastChild.textContent = t.text;
    b.addEventListener('click', t.tun);
    li.appendChild(b); liste.appendChild(li);
  }
  $('#tun-leer').hidden = punkte.length > 0;
}

/* ---------------------------------------------------------------- Kraftwerke: Brennstoff, Vorrat und Nachschub */
/* ---------------------------------------------------------------- Verlauf der letzten Stunden (verlauf.json) */
let verlauf = { punkte: [], stunden: 24, intervall: 300 };
const vorratsWerte = (n) => verlauf.punkte.filter((p) => p.b).map((p) => [p.t, p.b[n] ?? null]);
// Sinkt der Brennstoff stetig, wann ist er weg? Nur mit genug Punkten aus der letzten Stunde.
function vorratsTrend(g) {
  const t = trend(vorratsWerte(g.n), 60);
  if (!t || t.proMinute > -0.05 || t.letzter <= 0) return t;
  return { ...t, leer: t.t + (t.letzter / -t.proMinute) * 60 };
}
function zeichneVerlaeufe() {
  const p = verlauf.punkte, opt = { stunden: verlauf.stunden, intervall: verlauf.intervall, fmt: (v) => fmt(v) };
  const text = $('#strom-verlauf-text');
  $('#strom-legende').hidden = p.length < 2;
  if (p.length < 2) {
    $('#strom-verlauf').replaceChildren();
    text.textContent = tr('Noch kein Verlauf. Der Sammler zeichnet alle {0} Minuten auf, solange das Spiel läuft.', Math.round(verlauf.intervall / 60));
  } else {
    zeichneVerlauf($('#strom-verlauf'), [
      { name: tr('Kraftwerksleistung'), klasse: 'leistung', werte: p.map((x) => [x.t, x.s[1]]), stufe: true },
      { name: tr('Verbrauch'), klasse: 'verbrauch', werte: p.map((x) => [x.t, x.s[0]]) },
    ], { ...opt, einheit: 'MW' });
    const v = p.map((x) => x.s[0]);
    const stunden = Math.max(1, Math.round((p.at(-1).t - p[0].t) / 3600));
    text.textContent = tr(stunden === 1 ? 'Letzte Stunde: Verbrauch zwischen {1} und {2} MW.' : 'Letzte {0} Stunden: Verbrauch zwischen {1} und {2} MW.', stunden, fmt(Math.min(...v)), fmt(Math.max(...v)));
  }
  // Minilinien in der Produktionsliste
  document.querySelectorAll('#prod-liste li[data-name]').forEach((li) => {
    li.querySelector('.mini')?.remove();
    const werte = p.map((x) => [x.t, x.w?.[li.dataset.name] ?? 0]);
    if (p.length > 2) li.querySelector('b').before(minilinie(werte, { ...opt, klasse: 'prod-linie', titel: tr('{0}, letzte {1} Stunden', dtm(li.dataset.name), verlauf.stunden) }));
  });
}
async function ladeVerlauf() {
  try { verlauf = await lade('verlauf.json'); } catch { /* noch keine Datei: leerer Verlauf */ }
  verlauf.punkte ||= [];
  zeichneVerlaeufe(); zeichneKraftwerke(); zuTun();
}

function kraftwerksGruppen() {
  if (!lager?.kraftwerke) return [];
  const gruppen = new Map();
  for (const k of lager.kraftwerke) { if (!gruppen.has(k.n)) gruppen.set(k.n, []); gruppen.get(k.n).push(k); }
  return [...gruppen].map(([n, liste]) => {
    const mit = liste.filter((k) => k.f);
    const f = haeufigste(mit, (k) => k.f)?.f || '';
    const e = f ? lager.brennwerte?.[n]?.[f] : null;
    return {
      n, liste, f, e, mw: liste.reduce((s, k) => s + k.cap, 0),
      bedarf: e ? liste.reduce((s, k) => s + (k.cap * 60) / e, 0) : 0, // Brennstoff pro Minute, wenn alle voll laufen
      wasser: liste.reduce((s, k) => s + (k.wb || 0), 0), // Kühlwasser pro Minute bei Volllast (Kohle, Kernkraft)
      leer: liste.filter((k) => !k.f), ohneWasser: liste.filter((k) => k.wasser === false),
      reicht: mit.length ? Math.min(...mit.map((k) => (k.menge * (k.e || e)) / k.cap)) : 0, // Sekunden bis zum ersten leeren Puffer
    };
  }).sort((a, b) => b.mw - a.mw);
}
const spanne = (s) => (s < 90 ? tr('{0} Sekunden', fmt(Math.max(1, Math.round(s)))) : s < 5400 ? tr('{0} Minuten', fmt(Math.round(s / 60))) : tr('{0} Stunden', fmt(s / 3600, 1)));
function zeichneKraftwerke() {
  zeichneWasser();
  if (!lager?.kraftwerke || !schichten.maschinen) return;
  const stand = new Map(lager.kraftwerke.map((k) => [key(k.x, k.y), k]));
  schichten.maschinen.querySelectorAll('circle.kraftwerk').forEach((c) => {
    const k = stand.get(c.dataset.pos);
    if (!k) return;
    const leer = !k.f || k.wasser === false;
    c.classList.toggle('leer', leer);
    c.dataset.tipp = `${dt(k.n)}|${fmt(k.cap)} MW, ${!k.f ? tr('ohne Brennstoff') : tr('{0} {1} im Puffer', fmt(k.menge), k.menge === 1 ? dt(k.f) : dtm(k.f))}${k.wasser === false ? tr(', ohne Wasser') : ''}`;
  });
  const liste = $('#kraftwerk-liste');
  liste.replaceChildren();
  for (const g of kraftwerksGruppen()) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = stueckzahl(g.liste.length, g.n);
    const ico = iconImg(g.n);
    if (ico) b.firstChild.prepend(ico);
    b.lastChild.textContent = `${fmt(g.mw)} MW`;
    const probleme = [...new Set([...g.leer, ...g.ohneWasser])];
    b.title = probleme.length ? tr('Die ohne Brennstoff oder Wasser im Plan zeigen') : tr('{0} im Plan zeigen', dtm(g.n));
    b.addEventListener('click', () => markiereAlles({ anlagen: probleme.length ? probleme : g.liste }));
    const p = document.createElement('p');
    p.className = 'engpass-detail';
    const saetze = [];
    let knapp = false;
    if (g.f) {
      // Was die übrigen Verbraucher (Gießereien, andere Kraftwerksarten) abziehen, fehlt den Kraftwerken
      const v = verteilung(g.f), andere = v.bedarf - g.bedarf, bleibt = v.angebot - andere;
      knapp = bleibt < g.bedarf * 0.98;
      p.append(knopfFuer(g.f, dt(g.f)), `: ${tr('{0} / min möglich.', menge(v.angebot))} `);
      saetze.push(andere > 0.5 ? tr('Andere Verbraucher brauchen {0}, die {1} bei Volllast {2}.', menge(andere), dtm(g.n), menge(g.bedarf)) : tr('Die {0} brauchen bei Volllast {1}.', dtm(g.n), menge(g.bedarf)));
      const gemessen = vorratsTrend(g)?.leer; // dann steht unten die Uhrzeit aus dem Verlauf statt der Rechnung bei Volllast
      saetze.push(knapp ? (gemessen ? tr('Es fehlen {0}.', menge(g.bedarf - Math.max(0, bleibt))) : tr('Es fehlen {0}, der Vorrat in den Kraftwerken reicht dann {1}.', menge(g.bedarf - Math.max(0, bleibt)), spanne(g.reicht))) : tr('Übrig bleiben {0}.', menge(bleibt - g.bedarf)));
    }
    if (g.wasser) {
      // Kühlwasser: ohne Wasser stehen die Generatoren genauso still wie ohne Brennstoff
      const w = verteilung('Water'), andere = w.bedarf - g.wasser, bleibt = w.angebot - andere;
      const fehlt = g.wasser - Math.max(0, bleibt);
      saetze.push(tr('Dazu {0} m³ Kühlwasser pro Minute bei Volllast, die Pumpen schaffen {1} m³{2}.', menge(g.wasser), menge(w.angebot), andere > 0.5 ? tr(', andere brauchen davon {0} m³', menge(andere)) : ''));
      if (fehlt > 0.5) { saetze.push(tr('Es fehlen {0} m³, dann laufen nicht alle {1}.', menge(fehlt), dtm(g.n))); knapp = true; }
    }
    const vt = vorratsTrend(g);
    if (vt?.leer) saetze.push(tr('Der Vorrat in den Kraftwerken sinkt um {0} pro Minute und ist gegen {1} aufgebraucht.', menge(-vt.proMinute), uhr(vt.leer)));
    if (g.leer.length) saetze.push(tr('{0} ohne Brennstoff.', g.leer.length === g.liste.length ? tr('Alle') : fmt(g.leer.length)));
    if (g.ohneWasser.length) saetze.push(tr('{0} ohne Wasser.', g.ohneWasser.length === g.liste.length ? tr('Alle') : fmt(g.ohneWasser.length)));
    p.append(saetze.join(' '));
    const werte = vorratsWerte(g.n);
    if (werte.length > 2) {
      const ml = minilinie(werte, { stunden: verlauf.stunden, intervall: verlauf.intervall, klasse: `vorrat${vt?.leer ? ' sinkt' : ''}`, titel: tr('Brennstoff in den {0}, letzte {1} Stunden', dtm(g.n), verlauf.stunden) });
      b.lastChild.before(ml);
    }
    if (probleme.length || knapp || vt?.leer) b.classList.add('achtung');
    li.append(b, p); liste.appendChild(li);
  }
}

/* ---------------------------------------------------------------- Nächste Ziele: Weltraumlift und Meilensteine */
let ziele = null;
const imLager = (name) => lager?.summe.find(([n]) => n === name)?.[1] || 0;
const zeigeImPlan = (name) => { $('#suche').value = dtm(name); suche(true); };
function knopfFuer(name, text) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'wort'; b.textContent = text;
  b.title = tr('{0} im Plan zeigen', dtm(name));
  b.addEventListener('click', () => zeigeImPlan(name));
  return b;
}
// Woher der Rest kommt: Herstellung (mit Zeit bei voller Leistung), gesperrtes Rezept oder gar nicht
function herkunft(name, rest) {
  const p = live?.products?.[name], cap = p?.cap || 0, jetzt = p?.prod || 0;
  if (cap > 0) {
    const min = rest / cap;
    const zeit = min < 90 ? tr('{0} Minuten', fmt(Math.max(1, Math.round(min)))) : tr('{0} Stunden', fmt(min / 60, min < 600 ? 1 : 0));
    return tr('Die Fabrik schafft bis {0} / min{1}. Bei voller Leistung fehlt der Rest in {2}.', fmt(cap, 1), !live.paused && jetzt > 0 ? tr(', gerade {0}', fmt(jetzt, 1)) : '', zeit);
  }
  const sperre = ziele.gesperrt?.[name];
  if (sperre) return tr('Das Rezept kommt erst mit dem Meilenstein „{0}“.', dt(sperre));
  return tr('Wird in der Fabrik noch nicht hergestellt.');
}
function meilensteinZeilen() {
  const fuerAufzug = new Set(ziele.aufzug?.teile?.map(([n]) => ziele.gesperrt?.[n]).filter(Boolean));
  return ziele.meilensteine.map((m) => {
    const fehlt = m.kosten.map(([n, , rest]) => [n, rest - Math.min(rest, imLager(n))]).filter(([, f]) => f > 0);
    return { ...m, fehlt, aufzug: fuerAufzug.has(m.n) };
  }).sort((x, y) => (y.aufzug - x.aufzug) || (x.fehlt.length - y.fehlt.length) || x.n.localeCompare(y.n));
}
const naechsterMeilenstein = () => meilensteinZeilen()[0];
function zeichneZiele() {
  if (!ziele || !geo) return;
  const a = ziele.aufzug;
  $('#ziele').hidden = !a;
  $('#meilenstein-leer').hidden = ziele.meilensteine.length > 0;
  const kopf = $('#aufzug-kopf'), liste = $('#aufzug-liste');
  liste.replaceChildren();
  const ab = ziele.nach_aufzug?.stufen?.[0];
  if (!a) kopf.textContent = '';
  else if (a.fertig) kopf.textContent = tr('{0}: alle Phasen abgeschlossen.', dt('Space Elevator'));
  else {
    kopf.textContent = a.bereit ? tr('{0}: alles abgegeben, die nächste Phase kann starten.', dt(a.name))
      : `${dt(a.name)}: ${ab ? tr('Ab Stufe {0} geht es erst weiter, wenn diese Teile abgegeben sind.', ab) : tr('Diese Teile braucht die nächste Phase.')}`;
    for (const [name, gesamt, rest] of a.teile) {
      const li = document.createElement('li'), b = document.createElement('button'), lagernd = imLager(name);
      b.type = 'button'; b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = dtm(name);
      const ico = iconImg(name);
      if (ico) b.firstChild.prepend(ico);
      b.lastChild.textContent = tr('{0} von {1}', fmt(gesamt - rest), fmt(gesamt));
      b.classList.toggle('erledigt', rest === 0 || lagernd >= rest);
      b.title = tr('{0} im Plan zeigen', dtm(name));
      b.addEventListener('click', () => zeigeImPlan(name));
      const p = document.createElement('p');
      p.className = 'engpass-detail';
      p.textContent = rest === 0 ? tr('Vollständig abgegeben.')
        : lagernd >= rest ? tr('Liegt komplett im Lager ({0}), es muss nur noch abgegeben werden.', fmt(lagernd))
        : `${lagernd ? tr('{0} im Lager, es fehlen {1}.', fmt(lagernd), fmt(rest - lagernd)) : tr('Keine im Lager.')} ${herkunft(name, rest - lagernd)}`;
      li.append(b, p); liste.appendChild(li);
    }
  }

  // Meilensteine: zuerst der, der gesperrte Rezepte für den Aufzug bringt, dann was sofort geht, dann nach Fehlmenge
  const zeilen = meilensteinZeilen();
  const ml = $('#meilenstein-liste'), imPlan = new Set(alleNamen());
  ml.replaceChildren();
  for (const m of zeilen) {
    const li = document.createElement('li'), k = document.createElement('div');
    k.className = 'ziel-kopf'; k.innerHTML = '<span></span><small></small>';
    k.firstChild.textContent = dt(m.n);
    k.lastChild.textContent = m.fehlt.length ? tr('Stufe {0}', m.stufe) : tr('Stufe {0}, kaufbar', m.stufe);
    k.lastChild.classList.toggle('gut', !m.fehlt.length);
    const p = document.createElement('p');
    p.className = 'engpass-detail';
    if (m.aufzug) p.append(Object.assign(document.createElement('span'), { className: 'vorrang', textContent: `${tr('Bringt die gesperrten Rezepte für den {0}.', dt(a.name))} ` }));
    if (!m.fehlt.length) p.append(`${tr('Alles Nötige liegt im Lager.')} `);
    else {
      p.append(`${tr('Fehlt:')} `);
      m.fehlt.forEach(([n, f], i) => {
        if (i) p.append(i === m.fehlt.length - 1 ? ` ${tr('und')} ` : ', ');
        p.append(imPlan.has(n) ? knopfFuer(n, stueckzahl(f, n)) : Object.assign(document.createElement('span'), { className: 'fehlt', textContent: stueckzahl(f, n) })); // nur klickbar, wenn es im Plan vorkommt
        const sperre = ziele.gesperrt?.[n];
        if (sperre && sperre !== m.n) p.append(` ${tr('(erst mit „{0}“)', dt(sperre))}`);
        else if (!(live?.products?.[n]?.cap > 0)) p.append(` (${tr('nicht hergestellt')})`);
      });
      p.append('. ');
    }
    const zeigen = m.bringt.length > 5 ? 4 : m.bringt.length, bringt = m.bringt.slice(0, zeigen).map(dt);
    if (bringt.length) p.append(tr('Schaltet frei: {0}.', zeigen < m.bringt.length ? tr('{0} und {1} weitere', bringt.join(', '), m.bringt.length - zeigen) : aufzaehlung(bringt)));
    li.append(k, p);
    if (m.fehlt.length && rezepte) { // Ketten für alles, was noch fehlt, im Planer zeigen
      const drin = plan.meilensteine.some((x) => x.n === m.n), voll = !drin && plan.meilensteine.length >= MAX_MS;
      const plankn = Object.assign(document.createElement('button'), { type: 'button', className: 'mehr plankn', textContent: drin ? tr('Im Plan (entfernen)') : tr('Zum Plan hinzufügen') });
      plankn.setAttribute('aria-pressed', String(drin));
      plankn.disabled = voll;
      if (voll) plankn.title = tr('Höchstens drei Meilensteine gleichzeitig');
      plankn.addEventListener('click', () => schalteMeilenstein(m));
      li.append(plankn);
    }
    ml.appendChild(li);
  }
  kuerze(ml, $('#meilenstein-mehr'), 'meilenstein', 3, ['weiterer Meilenstein', 'weitere Meilensteine']);
  zuTun();
}
async function ladeZiele() {
  try { ziele = await lade('ziele.json'); zeichneZiele(); } catch { /* Datei kommt nach dem ersten Abruf */ }
}

/* ---------------------------------------------------------------- Planer: Was brauche ich für …? */
let rezepte = null, planNamen = [];
const MAX_MS = 3;
const plan = { einzel: null, meilensteine: [], minuten: 60 }; // einzel: { item, menge }; meilensteine: bis zu drei { n, teile: [[item, fehlt]] }
let planAdresse = null; // aus dem Link gelesen, wartet auf Rezepte und Meilensteine
const PLAN_ART = { Milestone: 'Meilenstein', 'M.A.M.': 'M.A.M.-Forschung', Alternate: 'Festplatten-Fund', 'Hard Drive': 'Festplatten-Fund' }; // Anzeige über tr()
function planZiele() {
  if (!plan.meilensteine.length) return plan.einzel ? [plan.einzel] : [];
  const summe = new Map(); // gleiche Gegenstände aus mehreren Meilensteinen zusammenzählen
  for (const m of plan.meilensteine) for (const [item, f] of m.teile) summe.set(item, (summe.get(item) || 0) + f);
  return [...summe].map(([item, f]) => ({ item, menge: f / plan.minuten }));
}
const planMsNamen = () => aufzaehlung(plan.meilensteine.map((m) => `„${dt(m.n)}“`));
// Eingetippt wird deutsch (Einzahl oder Mehrzahl) oder englisch; gerechnet wird mit dem Spielnamen
function planName(text) {
  const k = text.trim().toLowerCase();
  if (!k) return null;
  return planNamen.find((n) => [dt(n), dtm(n), n].some((x) => x.toLowerCase() === k)) || null;
}
function fuellePlanVorschlaege() {
  $('#plan-item').placeholder = tr('z. B. {0}', dt('Modular Frame'));
  $('#plan-vorschlaege').replaceChildren(...planNamen.map(dt).sort((a, b) => a.localeCompare(b, englisch() ? 'en' : 'de'))
    .map((n) => Object.assign(document.createElement('option'), { value: n })));
}
function planGrundlage() {
  const b = bilanz(geo.machines, geo.extractors, kraftwerksGruppen());
  const roh = new Set([...ROHSTOFFE, ...geo.extractors.map((e) => e.r), ...geo.nodes.map((n) => n.t)]);
  return { frei: freiKapazitaet(b), roh, genutzt: genutzteRezepte(geo.machines) };
}
const aufrunden = (n) => Math.ceil(n - 1e-6);
const fmtP = (n) => fmt(n, Math.abs(n - Math.round(n)) < 0.05 ? 0 : 1); // „10“ statt „10,0“, aber „2,7“ bleibt
function zeichnePlaner() {
  const ms = plan.meilensteine.length;
  $('#plan-meilenstein').hidden = !ms;
  $('#plan-form').hidden = !!ms;
  if (ms) $('#plan-ms-name').textContent = ms === 1 ? tr('Meilenstein „{0}“: was noch fehlt, abgegeben', dt(plan.meilensteine[0].n)) : tr('Meilensteine {0}: was noch fehlt, abgegeben', planMsNamen());
  const ziele = planZiele().filter((z) => z.menge > 0);
  $('#plan-ergebnis').hidden = !ziele.length || !rezepte || !geo;
  if ($('#plan-ergebnis').hidden) return;
  const g = planGrundlage();
  const e = plane({ rezepte: rezepte.rezepte, frei: g.frei, roh: g.roh, genutzt: g.genutzt, ziele });
  letzterPlan = { e, ziele };

  // Zusammenfassung: was gebaut werden muss und was an Rohstoffen fehlt
  const proTyp = {}; // jede Maschine läuft nur mit einem Rezept: je Schritt aufrunden, dann zählen
  for (const z of e.zeilen) if (z.anzahl > 1e-6) proTyp[z.maschine] = (proTyp[z.maschine] || 0) + aufrunden(z.anzahl);
  const maschinen = Object.entries(proTyp).sort((x, y) => y[1] - x[1]);
  const summe = $('#plan-summe');
  summe.replaceChildren();
  const fett = (t) => Object.assign(document.createElement('b'), { textContent: t });
  if (maschinen.length) {
    summe.append(`${tr('Neu zu bauen:')} `);
    maschinen.forEach(([m, n], i) => { if (i) summe.append(i === maschinen.length - 1 ? ` ${tr('und')} ` : ', '); summe.append(fett(stueckzahl(n, m))); });
    summe.append(` ${tr('(bei 100 % Takt).')}`);
    const mw = strombedarf(Object.fromEntries(maschinen));
    if (mw > 0) { summe.append(` ${tr('Strom:')} `, fett(`${tr('{0} MW', fmt(mw))}`), '.'); }
  } else if (!e.zeilen.some((z) => z.gesperrt)) summe.append(tr('Es muss nichts gebaut werden: Die freie Kapazität der Fabrik reicht.'));
  const fehlend = e.roh.filter((r) => r.fehlt > 0.05 && !r.hand);
  if (fehlend.length) {
    summe.append(` ${tr('Rohstoffe fehlen:')} `);
    fehlend.forEach((r, i) => {
      if (i) summe.append(i === fehlend.length - 1 ? ` ${tr('und')} ` : ', ');
      summe.append(Object.assign(document.createElement('span'), { className: 'fehlt', textContent: `${fmtP(r.fehlt)} ${dtm(r.item)} / min` }));
    });
    summe.append('.');
  }
  const gesperrt = e.zeilen.filter((z) => z.gesperrt);
  if (gesperrt.length) summe.append(` ${tr(gesperrt.length === 1 ? 'Ein Rezept ist noch gesperrt, dort endet die Rechnung.' : '{0} Rezepte sind noch gesperrt, dort endet die Rechnung.', gesperrt.length)}`);

  // Schritte: vom Ziel zu den Zutaten
  const liste = $('#plan-liste');
  liste.replaceChildren();
  for (const z of e.zeilen) {
    const li = document.createElement('li'), b = document.createElement('button'), p = document.createElement('p');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = dtm(z.item);
    const ico = iconImg(z.item);
    if (ico) b.firstChild.prepend(ico);
    b.title = tr('{0} im Plan zeigen', dtm(z.item));
    b.addEventListener('click', () => { $('#suche').value = dtm(z.item); suche(true); });
    p.className = 'engpass-detail';
    if (z.gesperrt) {
      b.lastChild.textContent = tr('gesperrt');
      const von = z.gesperrt;
      p.textContent = `${tr('{0} / min nötig.', fmtP(z.bedarf))} ${tr('Das Rezept „{0}“ ist noch gesperrt', dt(z.rezept))}${von.n ? tr(': „{0}“ ({1}{2}) schaltet es frei', dt(von.n), tr(PLAN_ART[von.t] || von.t), von.t === 'Milestone' && von.stufe ? tr(', Stufe {0}', von.stufe) : '') : ''}. ${tr('Darunter rechnet der Planer nicht weiter.')}`;
    } else if (z.anzahl == null) {
      b.lastChild.textContent = tr('frei');
      li.classList.add('plan-liste-gedeckt');
      p.textContent = tr('{0} / min nötig, alles aus der freien Kapazität der Fabrik.', fmtP(z.bedarf));
    } else {
      b.lastChild.textContent = `+${stueckzahl(aufrunden(z.anzahl), z.maschine)}`;
      let s = `${tr('{0} / min nötig{1}.', fmtP(z.bedarf), z.ausFrei > 0.05 ? tr(', davon {0} frei in der Fabrik', fmtP(z.ausFrei)) : '')} `;
      s += `${tr(z.alt ? 'Alternativrezept „{0}“, je {1} {2} / min{3}.' : 'Rezept „{0}“, je {1} {2} / min{3}.', dt(z.rezept).replace(/^(Alternativ|Alternate): /, ''), dt(z.maschine), fmtP(z.je), Math.abs(z.anzahl - aufrunden(z.anzahl)) > 0.005 ? tr(', genau {0} Maschinen', fmtP(z.anzahl)) : '')} `;
      s += tr('Braucht {0} pro Minute.', aufzaehlung(z.ein.map(([i, v]) => `${fmtP(v)} ${dtm(i)}`)));
      if (z.neben?.length) s += ` ${tr('Nebenbei: {0}.', aufzaehlung(z.neben.map(([i, v]) => `${fmtP(v)} ${dtm(i)}`)))}`;
      p.textContent = s;
    }
    li.append(b, p); liste.appendChild(li);
  }
  kuerze(liste, $('#plan-mehr'), 'plan', 5, ['weiterer Schritt', 'weitere Schritte']);

  // Rohstoffe: gebraucht, frei, fehlt
  const rl = $('#plan-roh');
  rl.replaceChildren();
  for (const r of [...e.roh].sort((x, y) => (x.hand - y.hand) || (y.bedarf - x.bedarf))) {
    const li = document.createElement('li'), b = document.createElement('button'), p = document.createElement('p');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = dtm(r.item);
    const ico = iconImg(r.item);
    if (ico) b.firstChild.prepend(ico);
    b.lastChild.textContent = `${fmtP(r.bedarf)} / min`;
    b.title = tr('{0} im Plan zeigen', dtm(r.item));
    const vk = r.fehlt > 0.05 && !r.hand ? vorkommenFuer(geo.nodes, r.item, r.fehlt, geo.hub || { x: 0, y: 0 }) : null;
    b.addEventListener('click', () => { if (vk) { leereSuche(); markiereAlles({ vorkommen: vk.liste.map((v) => v.i) }); } else { $('#suche').value = dtm(r.item); suche(true); } });
    if (vk) b.title = tr('Freie Vorkommen im Plan zeigen');
    p.className = 'engpass-detail';
    p.textContent = r.hand ? tr('Wird nirgends hergestellt: kommt von Hand oder aus dem Lager.')
      : r.fehlt > 0.05 ? tr('{0}{1} / min fehlen: mehr fördern.', r.ausFrei > 0.05 ? tr('{0} / min sind frei, ', fmtP(r.ausFrei)) : '', fmtP(r.fehlt))
      : tr('Reicht aus der freien Fördermenge ({0} / min).', fmtP(r.ausFrei));
    if (r.item === 'Water' && r.bedarf > 0.05) p.textContent += ` ${tr('Etwa {0} Wasserpumpen (je 120 m³ / min).', aufrunden(r.bedarf / 120))}`;
    if (vk) {
      const n = vk.liste.length, rein = vk.liste.filter((v) => v.p === 'Pure').length;
      p.textContent += ` ${vk.gedeckt ? tr('Freie Vorkommen: {0} reichen (davon {1} rein), das nächste {2} m vom HUB.', n, rein, fmt(vk.naechstes)) : tr('Alle {0} freien Vorkommen zusammen schaffen nur {1} / min, das nächste {2} m vom HUB.', n, fmtP(vk.rate), fmt(vk.naechstes))}`;
    } else if (r.fehlt > 0.05 && !r.hand && r.item !== 'Water') p.textContent += ` ${tr('Es gibt kein freies Vorkommen mehr.')}`;
    li.append(b, p); rl.appendChild(li);
  }
  $('#plan-roh').previousElementSibling.hidden = !e.roh.length;
  $('#plan-gross').hidden = !breit();
  if (!$('#plan-overlay').hidden) zeichnePlanUebersicht();
}
// Große Übersicht: der geplante Baum als Kette über die ganze Fensterbreite (nur auf breiten Bildschirmen)
let letzterPlan = null;
const breit = () => matchMedia('(min-width: 900px)').matches;
function zeichnePlanUebersicht() {
  if (!letzterPlan) return;
  const { e, ziele } = letzterPlan;
  const wurzel = plan.meilensteine.length > 1 ? tr('Meilensteine: {0}', plan.meilensteine.map((m) => dt(m.n)).join(' + ')) : ziele.length === 1 ? ziele[0].item : (plan.meilensteine.length ? tr('Meilenstein „{0}“', dt(plan.meilensteine[0].n)) : tr('Plan'));
  const links = [], produkte = {}, zeile = new Map(e.zeilen.map((z) => [z.item, z]));
  for (const z of e.zeilen) {
    produkte[z.item] = { prod: z.bedarf };
    for (const [i, v] of z.ein || []) links.push([i, z.item, v]);
  }
  for (const r of e.roh) produkte[r.item] = { prod: r.bedarf };
  const fehlt = new Map(e.roh.filter((r) => r.fehlt > 0.05 && !r.hand).map((r) => [r.item, r.fehlt]));
  const synth = !(ziele.length === 1 && wurzel === ziele[0].item);
  if (synth) {
    produkte[wurzel] = { prod: ziele.reduce((a, z) => a + z.menge, 0) };
    for (const z of ziele) links.push([z.item, wurzel, z.menge]);
  }
  const kopf = $('#plan-gross-summe');
  kopf.replaceChildren(...[...$('#plan-summe').childNodes].map((n) => n.cloneNode(true)));
  const h = {
    dt, fmt, iconUrl,
    dtm: (n) => (synth && n === wurzel ? n : dtm(n)),
    maschinenText: (n) => {
      const z = zeile.get(n);
      if (!z) return e.roh.find((r) => r.item === n)?.hand ? tr('von Hand oder aus dem Lager') : '';
      if (z.gesperrt) return tr('Rezept gesperrt');
      if (z.anzahl == null) return tr('aus freier Kapazität');
      return `+${stueckzahl(aufrunden(z.anzahl), z.maschine)}`;
    },
    mangel: (n) => fehlt.get(n) || 0,
    aufKarte: (n) => { schliessePlanUebersicht(); $('#suche').value = dtm(n); suche(true); },
  };
  zeichneKette(wurzel, links, produkte, true, $('#plan-gross-kette'), h);
}
/* Tastatur in Overlays: Tab bleibt im Fenster, beim Schließen kehrt der Fokus zurück */
let fokusVorher = null;
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Tab') return;
  const offen = [$('#rezept-overlay'), $('#plan-overlay')].find((o) => !o.hidden);
  if (!offen) return;
  const ziele = [...offen.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])')].filter((e) => !e.disabled && e.offsetParent !== null);
  if (!ziele.length) return;
  const erst = ziele[0], letzt = ziele[ziele.length - 1];
  if (!offen.contains(document.activeElement)) { ev.preventDefault(); erst.focus(); }
  else if (ev.shiftKey && document.activeElement === erst) { ev.preventDefault(); letzt.focus(); }
  else if (!ev.shiftKey && document.activeElement === letzt) { ev.preventDefault(); erst.focus(); }
});
function oeffnePlanUebersicht() {
  if (!breit() || !letzterPlan || $('#plan-ergebnis').hidden) return;
  $('#plan-overlay').hidden = false;
  document.body.classList.add('plan-offen');
  zeichnePlanUebersicht();
  $('#plan-gross-zu').focus();
}
function schliessePlanUebersicht() {
  if ($('#plan-overlay').hidden) return;
  $('#plan-overlay').hidden = true;
  document.body.classList.remove('plan-offen');
  $('#plan-gross').focus();
}
$('#plan-gross').addEventListener('click', oeffnePlanUebersicht);
$('#plan-gross-zu').addEventListener('click', schliessePlanUebersicht);
$('#plan-overlay').addEventListener('click', (ev) => { if (ev.target === ev.currentTarget) schliessePlanUebersicht(); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !$('#plan-overlay').hidden) { ev.stopPropagation(); schliessePlanUebersicht(); } }, true);
for (const f of ['#plan-item', '#plan-menge']) $(f).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); oeffnePlanUebersicht(); } });
addEventListener('resize', () => { $('#plan-gross').hidden = !breit() || $('#plan-ergebnis').hidden; if (!$('#plan-overlay').hidden) { if (breit()) zeichnePlanUebersicht(); else schliessePlanUebersicht(); } });

/* ---------------------------------------------------------------- Rezepte: das Rezept einer Maschine und alle anderen Rezepte für dasselbe Produkt */
const rezeptName = (n) => dt(n).replace(/^(Alternativ|Alternate): /, '');
let rezeptMaschine = null, zeigeGesperrte = false;
try { zeigeGesperrte = localStorage.getItem('werkplan-gesperrte') === '1'; } catch { /* privat surfen */ }
function rezeptKarte(r, hier, produkt, anzahl, kosten, basis) {
  const k = document.createElement('article');
  k.className = `rz-karte${hier ? ' hier' : ''}${r.frei ? '' : ' gesperrt'}`;
  const kopf = document.createElement('header');
  const name = document.createElement('h3');
  name.textContent = rezeptName(r.n);
  kopf.append(name);
  const marke = (text, klasse = '') => { const m = document.createElement('span'); m.className = `rz-marke ${klasse}`; m.textContent = text; kopf.append(m); };
  marke(r.alt ? tr('Alternativrezept') : tr('Standardrezept'));
  if (hier) marke(tr('hier im Einsatz'), 'hier');
  if (anzahl) marke(tr(anzahl === 1 ? '1 Maschine nutzt es' : '{0} Maschinen nutzen es', anzahl));
  k.append(kopf);
  const posten = (liste) => {
    const ul = document.createElement('ul');
    for (const [n, v] of liste) {
      const li = document.createElement('li'), i = iconImg(n);
      if (i) li.append(i);
      const t = document.createElement('span'); t.textContent = dtm(n); li.append(t);
      const b = document.createElement('b'); b.textContent = `${fmtP(v)} / min`; li.append(b);
      if (n === produkt) li.classList.add('ziel');
      ul.append(li);
    }
    return ul;
  };
  const fluss = document.createElement('div');
  fluss.className = 'rz-fluss';
  const mitte = document.createElement('div');
  mitte.className = 'rz-masch'; mitte.textContent = dt(r.m);
  fluss.append(posten(r.in), mitte, posten(r.out));
  k.append(fluss);
  // Je Stück: Vergleich der Rezepte, ohne im Kopf zu rechnen
  const aus = r.out.find(([n]) => n === produkt)?.[1];
  if (aus) {
    const p = document.createElement('p'); p.className = 'rz-stueck';
    p.textContent = tr('Für 1 {0}: {1}.', dt(produkt), aufzaehlung(r.in.map(([n, v]) => `${fmtP(v / aus)} ${dtm(n)}`)));
    k.append(p);
  }
  if (kosten) {
    const p = document.createElement('p'); p.className = 'rz-roh';
    const roh = Object.entries(kosten.je).filter(([n]) => n !== 'Water').map(([n, v]) => `${fmt(v, 2)} ${dtm(n)}`);
    p.textContent = tr('Rohstoffe für 1 {0}: {1}.', dt(produkt), roh.length ? aufzaehlung(roh) : tr('keine'));
    if (basis && !hier && basis.gesamt > 0) {
      const d = Math.round((kosten.gesamt / basis.gesamt - 1) * 100);
      if (Math.abs(d) >= 1) {
        const m = document.createElement('b'); m.className = d < 0 ? 'spart' : 'mehr-roh';
        m.textContent = d < 0 ? tr('{0} % weniger als hier', -d) : tr('{0} % mehr als hier', d);
        p.append(' ', m);
      }
    }
    k.append(p);
  }
  if (!r.frei) {
    const p = document.createElement('p'); p.className = 'rz-sperre';
    const von = r.von;
    p.textContent = von && (von.t === 'Alternate' || von.t === 'Hard Drive') ? tr('Noch gesperrt: Es wird über eine Festplatte im M.A.M. freigeschaltet.') : von?.n ? tr('Noch gesperrt: „{0}“ ({1}{2}) schaltet es frei.', dt(von.n), tr(PLAN_ART[von.t] || von.t), von.t === 'Milestone' && von.stufe != null ? `, ${tr('Stufe {0}', von.stufe)}` : '') : tr('Noch gesperrt.');
    k.append(p);
  }
  return k;
}
function zeichneRezepte() {
  const m = rezeptMaschine;
  if (!m) return;
  const produkt = m.out[0] || m.n, inhalt = $('#rezept-inhalt');
  inhalt.replaceChildren();
  $('#rezept-titel').textContent = tr('Rezepte für {0}', dtm(produkt));
  const nutzer = geo.machines.filter((x) => x.r === m.r);
  const pc = live?.eff[key(m.x, m.y)];
  $('#rezept-sub').textContent = `${tr('{0} mit diesem Rezept in der Fabrik', stueckzahl(nutzer.length, m.n))}. ${tr('Diese hier')} ${zustandText(zustandVon(m))}${pc != null ? ` (${fmt(pc)} %)` : ''}.`;
  const eigene = rezepte?.rezepte.find((r) => r.n === m.r) || { // ohne Rezeptliste: das Rezept aus den Maschinendaten
    n: m.r, m: m.n, alt: /^Alternat/.test(m.r), frei: true, in: m.in.map((i) => [i, m.inMax?.[i] || 0]), out: m.out.map((o) => [o, m.max?.[o] || 0]) };
  const zaehler = {};
  for (const x of geo.machines) if (x.r) zaehler[x.r] = (zaehler[x.r] || 0) + 1;
  const g = rezepte ? planGrundlage() : null;
  const kostenVon = (r) => (g ? rohkosten(rezepte.rezepte, r, produkt, g.roh, g.genutzt) : null);
  const basis = kostenVon(eigene);
  const abschnitt = (titel, liste) => {
    const h = document.createElement('h2'); h.textContent = titel;
    const box = document.createElement('div'); box.className = 'rz-liste';
    for (const r of liste) box.append(rezeptKarte(r, r.n === m.r, produkt, zaehler[r.n] || 0, kostenVon(r), basis));
    inhalt.append(h, box);
  };
  abschnitt(tr('Dieses Rezept'), [eigene]);
  if (!rezepte) return;
  const wertung = (r) => (r.frei ? (r.alt ? 1 : 0) : 2);
  const andere = rezepte.rezepte.filter((r) => r.n !== m.r && r.out.some(([n]) => n === produkt) && !['Unpackaging', 'Raw Resource Conversion'].includes(r.k))
    .sort((a, b) => wertung(a) - wertung(b) || a.n.localeCompare(b.n));
  const versteckt = zeigeGesperrte ? 0 : andere.filter((r) => !r.frei).length;
  const alle = zeigeGesperrte ? andere : andere.filter((r) => r.frei);
  // Empfehlung: das freigeschaltete Rezept, das am meisten Rohstoffe spart (ab 5 %)
  const beste = basis && basis.gesamt > 0 ? andere.filter((r) => r.frei).map((r) => ({ r, k: kostenVon(r) })).filter((x) => x.k)
    .sort((a, b) => a.k.gesamt - b.k.gesamt)[0] : null;
  if (beste && beste.k.gesamt < basis.gesamt * 0.95) {
    const p = document.createElement('p'); p.className = 'hinweis empfehlung';
    p.textContent = tr('Tipp: „{0}“ spart {1} % Rohstoffe gegenüber dem Rezept hier (Wasser nicht eingerechnet, Nebenprodukte nicht gutgeschrieben).', rezeptName(beste.r.n), Math.round((1 - beste.k.gesamt / basis.gesamt) * 100));
    inhalt.prepend(p);
  }
  if (alle.length) abschnitt(tr(alle.length === 1 ? 'Das andere Rezept für {0}' : 'Alle anderen Rezepte für {0}', dtm(produkt)), alle);
  else { const p = document.createElement('p'); p.className = 'hinweis'; p.textContent = tr('Für {0} gibt es kein anderes freigeschaltetes Rezept.', dt(produkt)); inhalt.append(p); }
  if (versteckt) { const p = document.createElement('p'); p.className = 'hinweis'; p.textContent = tr(versteckt === 1 ? 'Ein noch gesperrtes Rezept ist ausgeblendet.' : '{0} noch gesperrte Rezepte sind ausgeblendet.', versteckt); inhalt.append(p); }
}
function zeigeGesperrteSchalter() { $('#rezept-gesperrt').setAttribute('aria-checked', String(zeigeGesperrte)); }
$('#vorschlaege').setAttribute('aria-checked', String(zeigeVorschlaege));
$('#vorschlaege').addEventListener('click', () => {
  zeigeVorschlaege = !zeigeVorschlaege;
  try { localStorage.setItem('werkplan-vorschlaege', zeigeVorschlaege ? '1' : '0'); } catch { /* privat surfen */ }
  $('#vorschlaege').setAttribute('aria-checked', String(zeigeVorschlaege));
  if (geo) engpaesse();
});
$('#rezept-gesperrt').addEventListener('click', () => {
  zeigeGesperrte = !zeigeGesperrte;
  try { localStorage.setItem('werkplan-gesperrte', zeigeGesperrte ? '1' : '0'); } catch { /* privat surfen */ }
  zeigeGesperrteSchalter(); zeichneRezepte();
});
function oeffneRezepte(m) {
  rezeptMaschine = m; zeigeGesperrteSchalter();
  if ($('#rezept-overlay').hidden && document.activeElement && document.activeElement !== document.body) fokusVorher = document.activeElement;
  $('#rezept-overlay').hidden = false;
  document.body.classList.add('plan-offen');
  zeichneRezepte();
  $('#rezept-zu').focus();
}
function schliesseRezepte() {
  if ($('#rezept-overlay').hidden) return;
  $('#rezept-overlay').hidden = true; rezeptMaschine = null;
  if ($('#plan-overlay').hidden) document.body.classList.remove('plan-offen');
  if (fokusVorher && fokusVorher.isConnected) fokusVorher.focus();
  fokusVorher = null;
}
$('#rezept-zu').addEventListener('click', schliesseRezepte);
$('#rezept-overlay').addEventListener('click', (ev) => { if (ev.target === ev.currentTarget) schliesseRezepte(); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !$('#rezept-overlay').hidden) { ev.stopPropagation(); schliesseRezepte(); } }, true);

function planAusFormular() {
  const text = $('#plan-item').value, menge = parseFloat($('#plan-menge').value.replace(',', '.'));
  const item = planName(text), fehler = $('#plan-fehler');
  fehler.hidden = !text.trim() || !!item || !rezepte;
  if (!fehler.hidden) fehler.textContent = tr('Diesen Gegenstand kenne ich nicht. Die Vorschläge im Feld zeigen, was sich herstellen lässt.');
  plan.meilensteine = [];
  plan.einzel = item && menge > 0 ? { item, menge } : null;
  zeichnePlaner(); merkeAdresse();
}
function planeMeilensteine(liste, springen = true) {
  plan.meilensteine = liste.slice(0, MAX_MS).map((m) => ({ n: m.n, teile: m.fehlt }));
  plan.einzel = null;
  $('#plan-minuten').value = plan.minuten;
  $('#plan-fehler').hidden = true;
  zeichnePlaner(); zeichneZiele(); merkeAdresse();
  if (springen) $('#plan').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function schalteMeilenstein(m) {
  const drin = plan.meilensteine.some((x) => x.n === m.n);
  const neu = drin ? plan.meilensteine.filter((x) => x.n !== m.n) : [...plan.meilensteine, { n: m.n, fehlt: m.fehlt }];
  planeMeilensteine(neu.map((x) => ({ n: x.n, fehlt: x.fehlt ?? x.teile })), !drin && !plan.meilensteine.length);
}
$('#plan-item').addEventListener('input', planAusFormular);
$('#plan-menge').addEventListener('input', planAusFormular);
$('#plan-form').addEventListener('submit', (ev) => ev.preventDefault());
$('#plan-minuten').addEventListener('input', () => {
  const v = parseInt($('#plan-minuten').value, 10);
  if (v > 0) { plan.minuten = v; zeichnePlaner(); merkeAdresse(); }
});
$('#plan-zurueck').addEventListener('click', () => { plan.meilensteine = []; $('#plan-item').value = ''; planAusFormular(); zeichneZiele(); });
// Ein Link kann Ziel oder Meilenstein vorgeben: erst anwenden, wenn Rezepte und Meilensteine geladen sind
function uebernehmePlan() {
  if (!planAdresse || !rezepte || !geo) return;
  if (planAdresse.einzel) {
    const { item, menge } = planAdresse.einzel;
    $('#plan-item').value = dt(item); $('#plan-menge').value = String(menge);
    plan.einzel = { item, menge }; plan.meilensteine = []; planAdresse = null; zeichnePlaner();
  } else if (planAdresse.ms && ziele) {
    const alle = meilensteinZeilen(), gefunden = planAdresse.ms.map((n) => alle.find((x) => x.n === n)).filter((m) => m?.fehlt.length);
    plan.minuten = planAdresse.minuten; planAdresse = null;
    if (gefunden.length) planeMeilensteine(gefunden, false);
  }
}
async function ladeRezepte() {
  try {
    rezepte = await lade('rezepte.json');
    planNamen = [...new Set(rezepte.rezepte.flatMap((r) => r.out.map(([n]) => n)))];
    fuellePlanVorschlaege(); uebernehmePlan(); zeichnePlaner(); if (rezeptMaschine) zeichneRezepte();
    if (geo) { if (live) engpaesse(); zeichneZiele(); } // Hinweise und Knöpfe, die erst mit den Rezepten möglich sind
  } catch { /* Datei kommt nach dem ersten Abruf */ }
}

/* ---------------------------------------------------------------- Freie Vorkommen */
function vorkommenTafel() {
  const frei = {};
  geo.nodes.forEach((n, i) => { if (!n.e) (frei[n.t] ||= []).push(i); });
  const hub = geo.hub || { x: 0, y: 0 };
  const zeilen = Object.entries(frei).map(([t, idx]) => {
    const ab = Math.min(...idx.map((i) => Math.hypot(geo.nodes[i].x - hub.x, geo.nodes[i].y - hub.y)));
    const je = { Pure: 0, Normal: 0, Impure: 0 };
    idx.forEach((i) => { je[geo.nodes[i].p] = (je[geo.nodes[i].p] || 0) + 1; });
    return { t, idx, ab, je };
  }).sort((a, b) => a.ab - b.ab);
  const liste = $('#vorkommen-liste');
  liste.replaceChildren();
  for (const z of zeilen) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = dt(z.t);
    const ico = iconImg(z.t);
    if (ico) b.firstChild.prepend(ico);
    const rein = Object.entries(z.je).filter(([, n]) => n).map(([p, n]) => `${n} ${REINHEIT[p] || p}`).join(', ');
    b.lastChild.textContent = tr('{0}, ab {1} m', rein, fmt(z.ab));
    b.title = tr('{0}: {1} frei, das nächste {2} m vom HUB – Klick zeigt sie im Plan', dt(z.t), z.idx.length, fmt(z.ab));
    b.addEventListener('click', () => { leereSuche(); markiereAlles({ vorkommen: z.idx }); });
    li.appendChild(b); liste.appendChild(li);
  }
  $('#vorkommen-leer').hidden = zeilen.length > 0;
  kuerze(liste, $('#vorkommen-mehr'), 'vorkommen', 6, ['weiterer Rohstoff', 'weitere Rohstoffe']);
}



/* ---------------------------------------------------------------- Stockwerke: Ebenen einer gestapelten Fabrik ausblenden */
let versteckteEtagen = new Set();
function wendeStockwerkeAn() {
  svg.querySelectorAll('[data-sw]').forEach((n) => { n.style.display = versteckteEtagen.has(Number(n.dataset.sw)) ? 'none' : ''; });
}
function zeichneStockwerke() {
  const zaehler = {};
  svg.querySelectorAll('rect.maschine[data-sw]').forEach((n) => { const k = Number(n.dataset.sw); if (k >= 0) zaehler[k] = (zaehler[k] || 0) + 1; });
  const etagen = Object.keys(zaehler).map(Number).sort((a, b) => a - b);
  const box = $('#stockwerke');
  box.hidden = etagen.length < 2;      // alles auf einer Ebene: nichts zu wählen
  if (box.hidden) { versteckteEtagen.clear(); return; }
  versteckteEtagen = new Set([...versteckteEtagen].filter((k) => etagen.includes(k)));
  const liste = $('#sw-liste');
  liste.replaceChildren();
  [...etagen].reverse().forEach((k) => {            // oben zuerst, wie im Gebäude
    const l = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox'; c.checked = !versteckteEtagen.has(k);
    c.addEventListener('change', () => { if (c.checked) versteckteEtagen.delete(k); else versteckteEtagen.add(k); wendeStockwerkeAn(); });
    l.append(c, k === 0 ? tr('Erdgeschoss') : tr('{0}. Stock', k));
    const n = document.createElement('small'); n.textContent = tr('{0} Maschinen', fmt(zaehler[k])); l.append(n);
    liste.appendChild(l);
  });
  wendeStockwerkeAn();
}


/* ---------------------------------------------------------------- Export: Plan als Bild oder Tabelle */
function planModell() {
  if (!letzterPlan) return null;
  const { e, ziele } = letzterPlan;
  const proTyp = {};
  for (const z of e.zeilen) if (z.anzahl > 1e-6) proTyp[z.maschine] = (proTyp[z.maschine] || 0) + aufrunden(z.anzahl);
  const titel = plan.meilensteine.length ? tr('Plan: {0}', planMsNamen()) : tr('Plan: {0} pro Minute', `${fmtP(ziele[0].menge)} ${dtm(ziele[0].item)}`);
  const welt = live?.session ? `${live.session} · ` : '';
  return {
    titel, untertitel: `${welt}${new Date().toLocaleDateString(deutsch() ? 'de-DE' : 'en-GB')}`,
    bau: Object.entries(proTyp).sort((a, b) => b[1] - a[1]).map(([m, n]) => [n === 1 ? dt(m) : dtm(m), n]),
    strom: strombedarf(proTyp),
    schritte: e.zeilen.map((z) => ({ name: dtm(z.item), rate: z.bedarf, maschine: z.maschine ? dt(z.maschine) : '', anzahl: z.anzahl > 1e-6 ? aufrunden(z.anzahl) : null,
      rezept: z.rezept ? rezeptName(z.rezept) : '' })),
    roh: [...e.roh].sort((x, y) => (x.hand - y.hand) || (y.bedarf - x.bedarf)).map((r) => ({ name: dtm(r.item), bedarf: r.bedarf, fehlt: r.hand ? 0 : r.fehlt })),
    fuss: tr('Werkplan · Maschinen bei 100 % Takt gerechnet'),
  };
}
const exportText = () => ({ schritte: tr('Schritte'), gegenstand: tr('Gegenstand'), proMin: tr('pro Minute'), maschine: tr('Maschine'), anzahl: tr('Anzahl'), rezept: tr('Rezept'),
  rohstoffe: tr('Rohstoffe'), fehlt: tr('fehlt'), strom: tr('Strom (MW)'), stromKurz: tr('Strom:'), bau: tr('Neu zu bauen') });
const dateiName = (ende) => `werkplan-plan-${new Date().toISOString().slice(0, 10)}.${ende}`;
$('#plan-csv').addEventListener('click', () => { const m = planModell(); if (m) speichere(dateiName('csv'), csvVon(m, exportText(), deutsch())); });
$('#plan-bild').addEventListener('click', async () => {
  const m = planModell(); if (!m) return;
  try { await document.fonts.load('600 18px Barlow'); } catch { /* ohne die Schrift: Ersatzschrift */ }
  speichere(dateiName('png'), bildVon(m, exportText()));
});

/* ---------------------------------------------------------------- Lesezeichen: Kartenausschnitte merken (nur im Browser) */
let lesezeichen = [];
try { lesezeichen = JSON.parse(localStorage.getItem('werkplan-lesezeichen') || '[]').filter((l) => l && Number.isFinite(l.x) && Number.isFinite(l.y) && l.w > 0); } catch { lesezeichen = []; }
const speichereLesezeichen = () => { try { localStorage.setItem('werkplan-lesezeichen', JSON.stringify(lesezeichen)); } catch { /* privat surfen */ } };
function lesezeichenName() {
  const mx = vb.x + vb.w / 2, my = vb.y + vb.h / 2, nah = (o, r) => Math.hypot(o.x - mx, o.y - my) < r;
  const bhf = (geo.stations || []).find((st) => nah(st, Math.max(150, vb.w / 3)));
  if (bhf) return tr('Bei {0}', bhf.n);
  if (geo.hub && nah(geo.hub, Math.max(150, vb.w / 3))) return tr('Beim HUB');
  const zaehler = {};
  for (const m of geo.machines) if (m.out?.[0] && m.x > vb.x && m.x < vb.x + vb.w && m.y > vb.y && m.y < vb.y + vb.h) zaehler[m.out[0]] = (zaehler[m.out[0]] || 0) + 1;
  const top = Object.entries(zaehler).sort((a, b) => b[1] - a[1])[0];
  return top ? tr('Fabrik: {0}', dtm(top[0])) : tr('Ausschnitt {0}', lesezeichen.length + 1);
}
function zeichneLesezeichen() {
  const liste = $('#lz-liste');
  liste.replaceChildren();
  lesezeichen.forEach((l, i) => {
    const li = document.createElement('li'), go = document.createElement('button'), um = document.createElement('button'), weg = document.createElement('button');
    go.type = um.type = weg.type = 'button';
    go.className = 'lz-ziel'; go.textContent = l.n;
    go.addEventListener('click', () => {
      if (ansicht !== 'karte') $('[data-ansicht=karte]').click();
      const hoehe = l.w * (svg.clientHeight / svg.clientWidth);
      setze({ x: l.x - l.w / 2, y: l.y - hoehe / 2, w: l.w, h: hoehe });
    });
    um.className = 'lz-klein'; um.textContent = tr('Umbenennen'); um.setAttribute('aria-label', tr('Lesezeichen „{0}“ umbenennen', l.n));
    um.addEventListener('click', () => {
      const neu = prompt(tr('Name des Lesezeichens'), l.n);
      if (neu && neu.trim()) { l.n = neu.trim().slice(0, 40); speichereLesezeichen(); zeichneLesezeichen(); }
    });
    weg.className = 'lz-klein'; weg.textContent = '×'; weg.setAttribute('aria-label', tr('Lesezeichen „{0}“ löschen', l.n)); weg.title = tr('Löschen');
    weg.addEventListener('click', () => { lesezeichen.splice(i, 1); speichereLesezeichen(); zeichneLesezeichen(); });
    li.append(go, um, weg); liste.appendChild(li);
  });
  $('#lz-zahl').textContent = lesezeichen.length ? `(${lesezeichen.length})` : '';
}
$('#lz-neu').addEventListener('click', () => {
  if (!geo || !vb) return;
  const mx = vb.x + vb.w / 2, my = vb.y + vb.h / 2;
  if (lesezeichen.length >= 30) lesezeichen.shift();
  let name = lesezeichenName();
  for (let k = 2; lesezeichen.some((l) => l.n === name); k++) name = `${lesezeichenName()} ${k}`;
  lesezeichen.push({ n: name, x: Math.round(mx), y: Math.round(my), w: Math.round(vb.w) });
  speichereLesezeichen(); zeichneLesezeichen();
  $('#lesezeichen').open = true;
});
zeichneLesezeichen();

/* ---------------------------------------------------------------- Lager (Kisten, jede Minute) */
const KISTE = { 'Industrial Storage Container': [6, 4], 'Storage Container': [5, 2.5] };
function zeichneLager() {
  if (!lager || !schichten.lager) return;
  schichten.lager.replaceChildren();
  lager.kisten.forEach((k, i) => {
    const [w, h] = KISTE[k.n] || [2, 2];
    const r = el('rect', { x: k.x - w / 2, y: k.y - h / 2, width: w, height: h, transform: `rotate(${k.rot} ${k.x} ${k.y})`, 'data-k': i,
      class: `kiste${k.belegt ? '' : ' leer'}${markierteKisten.includes(i) ? ' markiert' : ''}` }, schichten.lager);
    r.style.setProperty('--fuell', k.slots ? k.belegt / k.slots : 0);
  });

  // Gezählt wird in Industrial Storage Containern (48 Plätze): Menge ÷ Stapelgröße ÷ 48
  const isc = lager.isc;
  $('#lager-summe').textContent = tr('{0} von {1} ISC belegt ({2}\u00a0%). Ein ISC sind {3} volle Plätze.', fmt(isc.belegt, 1), fmt(isc.gesamt, 1), fmt(isc.gesamt ? (isc.belegt / isc.gesamt) * 100 : 0), isc.plaetze);
  const inIsc = (v) => (v == null ? '–' : v < 0.05 ? tr('unter 0,1') : fmt(v, 1));
  const liste = $('#lager-liste');
  liste.replaceChildren();
  for (const [name, menge, wo, alsIsc] of lager.summe) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = dtm(name);
    const ico = iconImg(name);
    if (ico) b.firstChild.prepend(ico);
    b.lastChild.innerHTML = '<span></span><b></b>';
    b.lastChild.firstChild.textContent = fmt(menge);
    b.lastChild.lastChild.textContent = inIsc(alsIsc);
    b.title = tr(wo.length === 1 ? '{0}: {1} Stück, liegt in einem Behälter – Klick zeigt sie im Plan' : '{0}: {1} Stück, liegt in {2} Behältern – Klick zeigt sie im Plan', dtm(name), fmt(menge), wo.length);
    b.addEventListener('click', () => markiereKisten(wo));
    li.appendChild(b); liste.appendChild(li);
  }
  kuerze(liste, $('#lager-mehr'), 'lager', 8, ['weiterer Gegenstand', 'weitere Gegenstände']);
}
const markiereKisten = (idx) => markiereAlles({ kisten: idx });
async function ladeLager() {
  try { lager = await lade('lager.json'); zeichneLager(); zeichneKraftwerke(); zeichneZiele(); if (live) engpaesse(); zeichnePlaner(); zuTun(); fuelleVorschlaege(); } catch { /* nächster Versuch in einer Minute */ }
}

async function ladeZuege() {
  try { const d = await lade('zuege.json'); zuege = d.zuege; spieler = d.spieler || []; zeichneZuege(); zeichneSpieler(); } catch { /* nächster Versuch in 10 s */ }
}

/* ---------------------------------------------------------------- Laden */
async function lade(name) { const r = await fetch(name, { cache: 'no-store' }); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); }
async function aktualisiere(mitKarte) {
  try {
    if (mitKarte) {
      const g = await lade('geo.json');
      if (!geo || g.stand !== geo.stand) { const erst = !geo; geo = g; zeichne(); zeichneStockwerke(); if (erst) basis(); }
    }
    live = await lade('live.json');
    tafel();
    zeichneKraftwerke();
    zeichneZiele();
    zuTun();
    if (ansicht === 'fluss') fluss();
  } catch (e) {
    $('#zustand').textContent = tr('Daten gerade nicht erreichbar ({0}).', e.message);
  }
}
if (matchMedia('(max-width: 860px)').matches) $('#ebenen').open = false;
try { icons = await lade('icons/index.json'); } catch { icons = {}; }
try { namen = await lade('namen.json'); } catch { namen = {}; }
try { setzeSprache((await lade('live.json')).sprache); } catch { /* ohne live.json: Deutsch */ }
uebersetzeSeite();
startePush($('#push'), $('#push-test'), $('#push-hinweis'));
try { spielkarte = await lade('karte/karte.json'); } catch { spielkarte = null; }
if (spielkarte) {
  $('#spielkarte').hidden = false;
  try { mitKarte = localStorage.getItem('werkplan-spielkarte') === '1'; } catch { mitKarte = false; }
}
await aktualisiere(true);
await ladeLager();
await ladeZiele();
await ladeRezepte();
leseAdresse();
adresseBereit = true;
setInterval(ladeLager, 60_000);
await ladeVerlauf();
setInterval(ladeVerlauf, 300_000);
setInterval(ladeZiele, 300_000);
setInterval(ladeRezepte, 600_000);
setInterval(() => aktualisiere(false), 30_000);
ladeZuege();
setInterval(ladeZuege, 10_000);
setInterval(async () => { try { namen = await lade('namen.json'); } catch { /* alte Namen behalten */ } aktualisiere(true); }, 600_000);

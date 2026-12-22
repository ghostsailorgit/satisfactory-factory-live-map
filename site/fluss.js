// Produktionsketten als Fluss (Sankey): links die Rohstoffe, rechts Kraftwerke und Überschuss.
// Bandbreite = Menge pro Minute. Eigene, kleine Umsetzung ohne Bibliothek.
const NS = 'http://www.w3.org/2000/svg';
import { t as tr, zahlenLocale } from './sprache.js';
const SENKEN = ['Kraftwerke', 'Lager und Überschuss'];
const fmt = (n) => n.toLocaleString(zahlenLocale(), { maximumFractionDigits: n < 10 ? 1 : 0 });

function el(name, attrs, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
}

export function zeichneFluss(svg, kette, produkte, iconUrl, anzeige, breite, hoeheVerfuegbar = 600) {
  svg.replaceChildren();
  if (!kette.length) {
    el('text', { x: 24, y: 40, class: 'fluss-name' }, svg).textContent = tr('Gerade fließt nichts – keine Maschine meldet Produktion.');
    svg.setAttribute('width', breite); svg.setAttribute('height', 80);
    return;
  }
  const css = getComputedStyle(document.documentElement);
  const farbe = (v) => css.getPropertyValue(v).trim();

  // Knoten und Verbindungen
  const knoten = new Map();
  const k = (name) => knoten.get(name) || knoten.set(name, { name, rein: [], raus: [], tiefe: 0 }).get(name);
  const baender = kette.map(([a, b, v]) => { const l = { von: k(a), nach: k(b), v }; l.von.raus.push(l); l.nach.rein.push(l); return l; });
  for (const n of knoten.values()) n.wert = Math.max(sum(n.rein), sum(n.raus));

  // Spalten: längster Weg ab den Rohstoffen; Senken ganz rechts
  for (let i = 0; i < knoten.size; i++) for (const l of baender) if (!SENKEN.includes(l.nach.name)) l.nach.tiefe = Math.max(l.nach.tiefe, l.von.tiefe + 1);
  const maxTiefe = Math.max(...[...knoten.values()].map((n) => n.tiefe)) + 1;
  for (const n of knoten.values()) if (SENKEN.includes(n.name)) n.tiefe = maxTiefe;
  const spalten = Array.from({ length: maxTiefe + 1 }, () => []);
  for (const n of knoten.values()) spalten[n.tiefe].push(n);

  // Maße: Höhe richtet sich nach der vollsten Spalte, damit kleine Mengen lesbar bleiben
  const randL = 16, randR = 16, knotenB = 12, luecke = 16, platzText = Math.min(190, breite * 0.28);
  const nutzB = breite - randL - randR - platzText;
  const mangel = (n) => { const p = produkte[n.name]; return p && p.cons - p.prod > 1 ? p.cons - p.prod : 0; };
  for (const n of knoten.values()) n.text = mangel(n) ? 52 : 36; // Platz für Name, Menge (und Mangel)
  const hoehe = Math.max(380, hoeheVerfuegbar, Math.max(...spalten.map((s) => sum(s, 'text') + s.length * luecke)));
  const skala = Math.min(...spalten.filter((s) => s.length).map((s) => (hoehe - (s.length - 1) * luecke) / sum(s, 'wert')));
  spalten.forEach((s, i) => s.forEach((n) => { n.x = randL + (i / maxTiefe) * nutzB; n.h = Math.max(3, n.wert * skala); }));

  // Reihenfolge: nach Schwerpunkt der Nachbarn ordnen (weniger Kreuzungen), dann stapeln.
  // Jeder Knoten belegt mindestens so viel Höhe, wie seine Beschriftung braucht.
  let unten = hoehe;
  const stapeln = (s) => {
    let y = 0;
    for (const n of s) { n.y = y + Math.max(0, (n.text - n.h) / 2); y += Math.max(n.h, n.text) + luecke; }
    const rest = Math.max(0, hoehe - (y - luecke)); s.forEach((n) => { n.y += rest / 2; });
    unten = Math.max(unten, y - luecke);
  };
  spalten.forEach((s) => { s.sort((a, b) => b.wert - a.wert); stapeln(s); });
  const mitte = (n) => n.y + n.h / 2;
  for (let runde = 0; runde < 6; runde++) {
    const reihe = runde % 2 ? [...spalten].reverse() : spalten;
    for (const s of reihe) {
      for (const n of s) {
        const nachbarn = runde % 2 ? n.raus.map((l) => [l.nach, l.v]) : n.rein.map((l) => [l.von, l.v]);
        const g = nachbarn.reduce((a, [, v]) => a + v, 0);
        n.ziel = g ? nachbarn.reduce((a, [m, v]) => a + mitte(m) * v, 0) / g : mitte(n);
      }
      s.sort((a, b) => a.ziel - b.ziel); stapeln(s);
    }
  }

  // Bänder: an jedem Knoten nach Lage der Gegenseite sortiert, damit sie sich nicht verdrehen
  for (const n of knoten.values()) {
    let o = n.y; n.raus.sort((a, b) => mitte(a.nach) - mitte(b.nach)).forEach((l) => { l.y0 = o; l.b = Math.max(1, l.v * skala); o += l.b; });
    let u = n.y; n.rein.sort((a, b) => mitte(a.von) - mitte(b.von)).forEach((l) => { l.y1 = u; u += Math.max(1, l.v * skala); });
  }
  const art = (n) => (n.name === 'Kraftwerke' ? '--strom' : n.name === 'Lager und Überschuss' ? '--leise' : !n.rein.length ? '--roh' : '--ficsit');

  svg.setAttribute('width', breite); svg.setAttribute('height', unten + 24);
  svg.setAttribute('viewBox', `0 -12 ${breite} ${unten + 24}`);
  const gB = el('g', {}, svg), gK = el('g', {}, svg);
  for (const l of baender) {
    const x0 = l.von.x + knotenB, x1 = l.nach.x, xm = (x0 + x1) / 2;
    l.pfad = el('path', {
      d: `M${x0} ${l.y0}C${xm} ${l.y0} ${xm} ${l.y1} ${x1} ${l.y1}L${x1} ${l.y1 + l.b}C${xm} ${l.y1 + l.b} ${xm} ${l.y0 + l.b} ${x0} ${l.y0 + l.b}Z`,
      fill: farbe(art(l.von)), class: 'fluss-band',
    }, gB);
    el('title', {}, l.pfad).textContent = tr('{0} → {1}: {2} pro Minute', anzeige(l.von.name), anzeige(l.nach.name), fmt(l.v));
  }
  for (const n of knoten.values()) {
    const g = el('g', { class: 'fluss-knoten', tabindex: 0 }, gK);
    el('rect', { x: n.x, y: n.y, width: knotenB, height: n.h, fill: farbe(art(n)) }, g);
    const rechts = n.tiefe === maxTiefe;
    const ico = iconUrl(n.name);
    const versatz = ico ? 30 : 0; // Platz fürs Icon vor dem Namen
    const tx = rechts ? n.x - 8 - versatz : n.x + knotenB + 8 + versatz, anker = rechts ? 'end' : 'start';
    if (ico) el('image', { href: ico, x: rechts ? n.x - 34 : n.x + knotenB + 6, y: n.y + n.h / 2 - 13, width: 26, height: 26 }, g);
    const ty = n.y + n.h / 2;
    el('text', { x: tx, y: ty - 2, 'text-anchor': anker, class: 'fluss-name' }, g).textContent = anzeige(n.name);
    el('text', { x: tx, y: ty + 15, 'text-anchor': anker, class: 'fluss-menge' }, g).textContent = `${fmt(produkte[n.name]?.prod > 0 ? produkte[n.name].prod : n.wert)} ${tr('/ min')}`; // hergestellte Menge, nicht die Summe der Zutaten
    if (mangel(n)) el('text', { x: tx, y: ty + 31, 'text-anchor': anker, class: 'fluss-mangel' }, g).textContent = `${fmt(mangel(n))} / min zu wenig`;
    // Hervorheben: alles, was in diesen Knoten fließt und aus ihm heraus
    const kette = new Set();
    const hoch = (m) => m.rein.forEach((l) => { if (!kette.has(l)) { kette.add(l); hoch(l.von); } });
    const runter = (m) => m.raus.forEach((l) => { if (!kette.has(l)) { kette.add(l); runter(l.nach); } });
    const an = () => { kette.clear(); hoch(n); runter(n); baender.forEach((l) => l.pfad.setAttribute('class', `fluss-band ${kette.has(l) ? 'an' : 'aus2'}`)); };
    const aus = () => baender.forEach((l) => l.pfad.setAttribute('class', 'fluss-band'));
    g.addEventListener('pointerenter', an); g.addEventListener('focus', an);
    g.addEventListener('pointerleave', aus); g.addEventListener('blur', aus);
  }
}

function sum(liste, feld = 'v') { return liste.reduce((a, x) => a + x[feld], 0); }

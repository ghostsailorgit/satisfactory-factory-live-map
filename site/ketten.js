// Produktionsketten pro Endprodukt: Karten je Stufe, Linien mit der Menge pro Minute.
// Breit (Desktop) von links nach rechts mit Linien, schmal (Handy) als Liste von oben nach unten ohne Linien.
const NS = 'http://www.w3.org/2000/svg';
import { t as tr, aufzaehlung } from './sprache.js';
export const SENKEN = ['Kraftwerke', 'Lager und Überschuss'];
// Flüssigkeiten und Gase zählt das Spiel in m³
const FLUESSIG = new Set(['Water', 'Crude Oil', 'Heavy Oil Residue', 'Fuel', 'Turbofuel', 'Liquid Biofuel', 'Alumina Solution',
  'Sulfuric Acid', 'Nitric Acid', 'Nitrogen Gas', 'Dissolved Silica', 'Ionized Fuel', 'Rocket Fuel', 'Dark Matter Residue', 'Excited Photonic Matter']);
export const einheit = (name) => (FLUESSIG.has(name) ? 'm³' : '');

function el(tag, cls, parent, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

// Alles, was in ein Produkt einfließt (rückwärts), ohne Kraftwerke und Lager
function vorgaenger(links, ziel) {
  const drin = new Set([].concat(ziel)); // ein Ziel oder mehrere (Ansicht „Alles“)
  for (let neu = true; neu;) {
    neu = false;
    for (const [a, b] of links) if (drin.has(b) && !drin.has(a)) { drin.add(a); neu = true; }
  }
  return drin;
}

// Braucht diese Kette Wasser? Nur dann lohnt der Schalter
export function nutztWasser(kette, ziel) {
  const links = kette.filter(([a, b]) => !SENKEN.includes(b));
  return vorgaenger(links, ziel).has('Water');
}

// Endprodukte: was ins Lager geht, die längsten Ketten zuerst
export function endprodukte(kette, mitWasser) {
  const links = kette.filter(([a, b]) => !SENKEN.includes(b) && (mitWasser || a !== 'Water'));
  const namen = [...new Set(kette.filter(([a, b]) => b === 'Lager und Überschuss' && a !== 'Water').map(([a]) => a))];
  return namen.map((n) => ({ n, groesse: vorgaenger(links, n).size, links }))
    .filter((e) => e.groesse > 1 || links.some(([, b]) => b === e.n) || namen.length < 8) // reine Rohstoffe im Lager nur bei kleinen Fabriken
    .sort((a, b) => b.groesse - a.groesse || a.n.localeCompare(b.n));
}

/**
 * Zeichnet die Kette für ein Endprodukt, oder (ziel als Liste) für mehrere zusammen.
 * h = { dt, dtm, fmt, iconUrl, maschinenText(name), mangel(name), aufKarte(name) }
 */
export function zeichneKette(zielOderListe, kette, produkte, mitWasser, behaelter, h) {
  behaelter.replaceChildren();
  const ziele = [].concat(zielOderListe), ziel = ziele[0];
  if (!kette.length || !ziele.length) { el('p', 'hinweis', behaelter, tr('Gerade fließt nichts – keine Maschine meldet Produktion.')); return; }
  const links = kette.filter(([a, b, v]) => !SENKEN.includes(b) && v > 0 && (mitWasser || a !== 'Water'));
  const drin = vorgaenger(links, ziele);
  const eigene = links.filter(([a, b]) => drin.has(a) && drin.has(b));

  // Stufe: längster Weg ab den Rohstoffen
  const stufe = new Map([...drin].map((n) => [n, 0]));
  for (let i = 0; i < drin.size; i++) for (const [a, b] of eigene) stufe.set(b, Math.max(stufe.get(b), stufe.get(a) + 1));
  const spalten = [];
  for (const [n, s] of stufe) (spalten[s] ||= []).push(n);
  // Reihenfolge in jeder Spalte nach der Lage der Lieferanten, damit sich Linien selten kreuzen
  const platz = new Map();
  spalten.forEach((spalte, s) => {
    const mitte = (n) => {
      const von = eigene.filter(([, b]) => b === n).map(([a]) => platz.get(a)).filter((p) => p != null);
      return von.length ? von.reduce((x, y) => x + y, 0) / von.length : 0;
    };
    if (s) spalte.sort((a, b) => mitte(a) - mitte(b) || (produkte[b]?.prod || 0) - (produkte[a]?.prod || 0));
    spalte.forEach((n, i) => platz.set(n, i / Math.max(1, spalte.length - 1)));
  });

  const schmal = behaelter.clientWidth < 700;
  const bahn = el('div', `kette-bahn${schmal ? ' schmal' : ''}`, behaelter);
  const karten = new Map();
  const menge = (n, v) => `${h.fmt(v, v < 10 && v % 1 ? 1 : 0)}${einheit(n) ? ` ${einheit(n)}` : ''}`;
  const reihen = schmal ? [spalten.flat()] : spalten;
  for (const reihe of reihen) {
    const stufeEl = el('div', 'kette-stufe', bahn);
    for (const n of reihe) {
      const p = produkte[n] || { prod: 0 }, fehlt = h.mangel(n), roh = !eigene.some(([, b]) => b === n);
      const k = el('button', `kette-karte${roh ? ' roh' : ''}${fehlt ? ' mangel' : ''}${ziele.includes(n) ? ' ziel' : ''}`, stufeEl);
      k.type = 'button';
      k.title = tr('{0} im Lageplan zeigen', h.dtm(n));
      const kopf = el('span', 'kk-name', k);
      const u = h.iconUrl(n);
      if (u) { const i = el('img', '', kopf); i.src = u; i.alt = ''; i.loading = 'lazy'; }
      el('span', '', kopf, h.dtm(n));
      const z = el('span', 'kk-menge', k, h.fmt(p.prod, p.prod < 10 && p.prod % 1 ? 1 : 0));
      el('small', '', z, ` ${einheit(n) ? `${einheit(n)} ` : ''}/ min`);
      const m = h.maschinenText(n);
      if (m) el('span', 'kk-zeile', k, m);
      const strom = kette.find(([x, y]) => x === n && y === 'Kraftwerke')?.[2] || 0; // Brennstoff und Kühlwasser, die in Kraftwerke gehen
      if (strom > 0.05) el('span', 'kk-zeile strom', k, tr('{0} / min in Kraftwerke', menge(n, strom)));
      if (fehlt) el('span', 'kk-zeile fehlt', k, tr('{0} / min fehlen', menge(n, fehlt)));
      if (ziele.includes(n)) {
        const lager = kette.find(([a, b]) => a === n && b === 'Lager und Überschuss')?.[2] || 0;
        if (lager > 0.05) el('span', 'kk-zeile lager', k, tr('{0} / min ins Lager', menge(n, lager)));
      }
      if (schmal) { // ohne Linien: Zufuhr als Satz
        const rein = eigene.filter(([, b]) => b === n);
        if (rein.length) {
          const teile = rein.map(([a, , v]) => `${menge(a, v)} ${h.dtm(a)}`);
          el('span', 'kk-zeile kk-rein', k, tr('Bekommt {0} pro Minute.', aufzaehlung(teile)));
        }
      }
      k.addEventListener('click', () => h.aufKarte(n));
      karten.set(n, k);
    }
  }
  if (schmal) return;

  // Linien hinter den Karten; Breite nach der Wurzel der Menge, sonst erdrücken Schrauben alles
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'kette-linien');
  svg.setAttribute('aria-hidden', 'true');
  bahn.prepend(svg);
  const box = bahn.getBoundingClientRect();
  const r = (n) => { const b = karten.get(n).getBoundingClientRect(); return { l: b.left - box.left, r: b.right - box.left, t: b.top - box.top, b: b.bottom - box.top }; };
  const stufenRahmen = [...bahn.querySelectorAll('.kette-stufe')].map((s) => {
    const rs = [...s.children].map((k) => k.getBoundingClientRect());
    return { l: Math.min(...rs.map((x) => x.left)) - box.left, r: Math.max(...rs.map((x) => x.right)) - box.left, karten: rs.map((x) => ({ t: x.top - box.top, b: x.bottom - box.top })) };
  });
  const kurve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
  const pfade = [];
  for (const [a, b, v] of eigene) {
    const ra = r(a), rb = r(b);
    let x = ra.r, y = (ra.t + ra.b) / 2;
    const yEnde = (rb.t + rb.b) / 2;
    let d = `M${x} ${y}`, etikett = null;
    // Überspringt die Linie Stufen, läuft sie über oder unter deren Karten vorbei statt dahinter
    for (let s = stufe.get(a) + 1; s < stufe.get(b); s++) {
      const st = stufenRahmen[s], yZiel = y + ((yEnde - y) * (st.l - x)) / Math.max(1, rb.l - x);
      const trifft = st.karten.some((k) => yZiel > k.t - 6 && yZiel < k.b + 6);
      let yW = yZiel;
      if (trifft) {
        const oben = Math.min(...st.karten.map((k) => k.t)) - 16, unten = Math.max(...st.karten.map((k) => k.b)) + 16;
        yW = Math.abs(yZiel - oben) <= Math.abs(yZiel - unten) ? oben : unten;
      }
      d += `${kurve(x, y, st.l - 8, yW)}L${st.r + 8} ${yW}`;
      etikett ||= [(x + st.l) / 2, (y + yW) / 2];
      x = st.r + 8; y = yW;
    }
    d += kurve(x, y, rb.l, yEnde);
    etikett ||= [(x + rb.l) / 2, (y + yEnde) / 2];
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('stroke-width', (1.5 + Math.sqrt(v) * 0.35).toFixed(1));
    if (h.mangel(a)) p.setAttribute('class', 'knapp');
    svg.appendChild(p);
    pfade.push({ a, b, p });
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', etikett[0]); t.setAttribute('y', etikett[1] - 6); t.setAttribute('text-anchor', 'middle');
    t.textContent = menge(a, v);
    svg.appendChild(t);
  }
  svg.setAttribute('width', bahn.scrollWidth); svg.setAttribute('height', bahn.scrollHeight);

  // Fährt man über eine Karte, bleibt nur ihr Weg sichtbar: alles, was in sie hineinfließt und was aus ihr herausgeht
  const weg = (n) => {
    const an = new Set();
    const lauf = (m, vor) => { for (const f of pfade) if ((vor ? f.b : f.a) === m && !an.has(f)) { an.add(f); lauf(vor ? f.a : f.b, vor); } };
    lauf(n, true); lauf(n, false);
    return an;
  };
  for (const [n, k] of karten) {
    const zeigen = () => { const an = weg(n); for (const f of pfade) f.p.classList.toggle('abseits', !an.has(f)); };
    const loeschen = () => { for (const f of pfade) f.p.classList.remove('abseits'); };
    k.addEventListener('pointerenter', zeigen); k.addEventListener('focus', zeigen);
    k.addEventListener('pointerleave', loeschen); k.addEventListener('blur', loeschen);
  }
}

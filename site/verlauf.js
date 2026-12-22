// Verlauf der letzten Stunden: kleine Liniendiagramme ohne Bibliothek.
// Lücken (Pause, Sammler aus) bleiben Lücken, statt sie mit einer geraden Linie zu überbrücken.
import { zahlenLocale } from './sprache.js';
const NS = 'http://www.w3.org/2000/svg';
function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
const uhr = (t) => new Date(t * 1000).toLocaleTimeString(zahlenLocale(), { hour: '2-digit', minute: '2-digit' });

// Linienzug mit Unterbrechung, wo zwei Punkte weiter als `luecke` Sekunden auseinanderliegen
function pfad(werte, x, y, luecke, stufe) {
  let d = '', vorher = null;
  for (const [t, v] of werte) {
    if (v == null) { vorher = null; continue; }
    const px = x(t).toFixed(1), py = y(v).toFixed(1);
    if (!vorher || t - vorher[0] > luecke) d += `M${px} ${py}`;
    else d += stufe ? `H${px}V${py}` : `L${px} ${py}`;
    vorher = [t, v];
  }
  return d;
}

/**
 * Trend der letzten `minuten`: Steigung pro Minute aus einer Ausgleichsgeraden.
 * null, wenn zu wenige Punkte oder sie eine zu kurze Zeit abdecken.
 */
export function trend(werte, minuten = 60) {
  const jetzt = werte.at(-1)?.[0];
  if (jetzt == null) return null;
  const w = werte.filter(([t, v]) => v != null && t >= jetzt - minuten * 60);
  if (w.length < 3 || w.at(-1)[0] - w[0][0] < minuten * 30) return null; // mindestens die halbe Zeitspanne belegt
  const n = w.length, mt = w.reduce((s, [t]) => s + t, 0) / n, mv = w.reduce((s, [, v]) => s + v, 0) / n;
  let oben = 0, unten = 0;
  for (const [t, v] of w) { oben += (t - mt) * (v - mv); unten += (t - mt) ** 2; }
  return unten ? { proMinute: (oben / unten) * 60, seit: w[0][0], letzter: w.at(-1)[1], t: w.at(-1)[0] } : null;
}

/** Winzige Linie für Listenzeilen: nur die Form, Werte stehen daneben als Text. */
export function minilinie(werte, { stunden = 24, intervall = 300, breite = 64, hoehe = 18, klasse = '', titel = '' } = {}) {
  const svg = el('svg', { class: `mini ${klasse}`, width: breite, height: hoehe, viewBox: `0 0 ${breite} ${hoehe}`, role: 'img', 'aria-label': titel });
  if (titel) el('title', {}, svg).textContent = titel;
  const ende = Date.now() / 1000, start = ende - stunden * 3600;
  // Form statt Nullpunkt: von kleinstem bis größtem Wert, damit Schwankungen sichtbar werden; fast gleich = Mitte
  const vs = werte.map(([, v]) => v).filter((v) => v != null);
  // Mindestens 15 % des Werts als Spanne: kleines Rauschen bleibt klein, statt die ganze Höhe zu füllen
  const min = Math.min(...vs), max = Math.max(...vs), spanne = Math.max(max - min, Math.abs(max) * 0.15);
  const flach = !vs.length || max - min <= Math.abs(max) * 0.02;
  const unten = (min + max) / 2 - spanne / 2;
  const x = (t) => ((t - start) / (ende - start)) * (breite - 2) + 1;
  const y = (v) => (flach ? hoehe / 2 : hoehe - 2 - ((v - unten) / spanne) * (hoehe - 4));
  el('path', { d: pfad(werte, x, y, intervall * 2.5) }, svg);
  return svg;
}

/**
 * Größeres Diagramm mit Zeitachse, Grundlinie und Fadenkreuz beim Darüberfahren.
 * serien: [{ name, klasse, werte: [[t, v]], stufe }]
 */
export function zeichneVerlauf(behaelter, serien, { stunden = 24, intervall = 300, einheit = '', fmt = String, hoehe = 96 } = {}) {
  behaelter.replaceChildren();
  const breite = Math.max(200, behaelter.clientWidth);
  const links = 0, rechts = 40, oben = 8, unten = 20;
  const ende = Date.now() / 1000, start = ende - stunden * 3600;
  const alle = serien.flatMap((s) => s.werte.map(([, v]) => v ?? 0));
  const max = Math.max(...alle, 1) * 1.1;
  const x = (t) => links + ((t - start) / (ende - start)) * (breite - links - rechts);
  const y = (v) => oben + (1 - v / max) * (hoehe - oben - unten);
  const svg = el('svg', { class: 'verlauf', width: breite, height: hoehe, viewBox: `0 0 ${breite} ${hoehe}` }, behaelter);

  // Raster: Grundlinie, Höchstwert rechts, Uhrzeiten alle 6 Stunden
  el('line', { class: 'achse', x1: links, x2: breite - rechts, y1: y(0), y2: y(0) }, svg);
  // Eine runde Hilfslinie (1, 2 oder 5 mal Zehnerpotenz) unterhalb des Höchstwerts
  const hoechst = max / 1.1, stufe = Math.pow(10, Math.floor(Math.log10(hoechst)));
  const marke = [5, 2, 1].map((f) => f * stufe).find((m) => m <= hoechst) || stufe;
  if (marke > 0) {
    el('line', { class: 'raster', x1: links, x2: breite - rechts, y1: y(marke), y2: y(marke) }, svg);
    el('text', { class: 'achsen-text', x: breite - rechts + 4, y: y(marke) + 4 }, svg).textContent = `${fmt(marke)}${einheit ? ` ${einheit}` : ''}`;
  }
  el('text', { class: 'achsen-text', x: breite - rechts + 4, y: y(0) + 4 }, svg).textContent = '0';
  const schritt = stunden > 12 ? 6 : stunden > 4 ? 2 : 1;
  const erste = new Date(start * 1000); erste.setMinutes(0, 0, 0); erste.setHours(Math.ceil(erste.getHours() / schritt) * schritt);
  for (let t = erste.getTime() / 1000; t < ende - 1800; t += schritt * 3600) {
    if (t < start + 1200) continue;
    el('line', { class: 'raster', x1: x(t), x2: x(t), y1: oben, y2: y(0) }, svg);
    el('text', { class: 'achsen-text', x: x(t), y: hoehe - 5, 'text-anchor': 'middle' }, svg).textContent = uhr(t);
  }

  for (const s of serien) el('path', { class: `linie ${s.klasse || ''}`, d: pfad(s.werte, x, y, intervall * 2.5, s.stufe) }, svg);

  // Fadenkreuz und Tooltip
  const kreuz = el('line', { class: 'kreuz', y1: oben, y2: y(0), visibility: 'hidden' }, svg);
  const punkte = serien.map((s) => el('circle', { class: `punkt ${s.klasse || ''}`, r: 3.5, visibility: 'hidden' }, svg));
  const tipp = document.createElement('div');
  tipp.className = 'verlauf-tipp'; tipp.hidden = true;
  behaelter.appendChild(tipp);
  const zeiten = [...new Set(serien.flatMap((s) => s.werte.map(([t]) => t)))].sort((a, b) => a - b);
  const zeige = (px) => {
    if (!zeiten.length) return;
    const t = (px - links) / (breite - links - rechts) * (ende - start) + start;
    const naechste = zeiten.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
    if (Math.abs(naechste - t) > intervall * 3) { verstecke(); return; }
    kreuz.setAttribute('x1', x(naechste)); kreuz.setAttribute('x2', x(naechste)); kreuz.setAttribute('visibility', 'visible');
    tipp.replaceChildren();
    const kopf = document.createElement('b'); kopf.textContent = uhr(naechste); tipp.appendChild(kopf);
    serien.forEach((s, i) => {
      const w = s.werte.find(([tt]) => tt === naechste);
      if (!w || w[1] == null) { punkte[i].setAttribute('visibility', 'hidden'); return; }
      punkte[i].setAttribute('cx', x(naechste)); punkte[i].setAttribute('cy', y(w[1])); punkte[i].setAttribute('visibility', 'visible');
      const z = document.createElement('span');
      const k = document.createElement('i'); k.className = `kenn ${s.klasse || ''}`; z.appendChild(k);
      z.append(`${s.name}: ${fmt(w[1])}${einheit ? ` ${einheit}` : ''}`);
      tipp.appendChild(z);
    });
    tipp.hidden = false;
    const links_ = Math.min(Math.max(0, x(naechste) + 10), breite - tipp.offsetWidth);
    tipp.style.left = `${x(naechste) > breite * 0.6 ? Math.max(0, x(naechste) - tipp.offsetWidth - 10) : links_}px`;
  };
  const verstecke = () => { kreuz.setAttribute('visibility', 'hidden'); punkte.forEach((p) => p.setAttribute('visibility', 'hidden')); tipp.hidden = true; };
  svg.addEventListener('pointermove', (e) => zeige(e.clientX - svg.getBoundingClientRect().left));
  svg.addEventListener('pointerdown', (e) => zeige(e.clientX - svg.getBoundingClientRect().left));
  svg.addEventListener('pointerleave', verstecke);
  return svg;
}

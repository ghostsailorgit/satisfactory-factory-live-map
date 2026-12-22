// Deutsche Mehrzahl für Satisfactory-Begriffe („Schraube“ → „Schrauben“, „Modularer Rahmen“ → „Modulare Rahmen“).
// Das Wiki liefert die Namen in der Einzahl; in Listen mit Mengen und in Zählungen braucht es die Mehrzahl.
// Stoffe ohne Mehrzahl (Kohle, Beton, Draht, Wasser …) stehen nicht in der Tabelle und bleiben, wie sie sind.

// Endung des letzten Wortes → Mehrzahl-Endung (längste passende Endung gewinnt)
const ENDUNGEN = [
  ['beschichtung', 'beschichtungen'], ['raffinerie', 'raffinerien'], ['schraube', 'schrauben'], ['batterie', 'batterien'],
  ['maschine', 'maschinen'], ['turbine', 'turbinen'], ['leitung', 'leitungen'], ['patrone', 'patronen'],
  ['einheit', 'einheiten'], ['platine', 'platinen'], ['kristall', 'kristalle'], ['coupon', 'coupons'],
  ['stange', 'stangen'], ['platte', 'platten'], ['sphäre', 'sphären'], ['fabrik', 'fabriken'],
  ['pumpe', 'pumpen'], ['zelle', 'zellen'], ['kugel', 'kugeln'], ['spule', 'spulen'], ['modul', 'module'],
  ['blech', 'bleche'], ['werk', 'werke'], ['kern', 'kerne'], ['tank', 'tanks'], ['rohr', 'rohre'], ['stab', 'stäbe'],
  ['schnecke', 'schnecken'], ['anlage', 'anlagen'], ['gerüst', 'gerüste'], ['erei', 'ereien'], ['ofen', 'öfen'], ['box', 'boxen'], ['tor', 'toren'],
];
// Zählbar, aber Einzahl und Mehrzahl gleich (wichtig für die Adjektive davor: „Modulare Rahmen“)
const GLEICH = ['rahmen', 'träger', 'barren', 'kabel', 'filter', 'computer', 'behälter', 'container', 'montierer',
  'verpacker', 'brenner', 'gehäuse', 'kanister', 'mischer', 'beschleuniger', 'konverter', 'fertiger'];

export function mehrzahl(name) {
  const woerter = name.split(' ');
  const letztes = woerter[woerter.length - 1];
  const klein = letztes.toLowerCase();
  let neu = null;
  for (const [ende, mz] of ENDUNGEN) {
    if (klein.endsWith(ende)) {
      const stamm = letztes.slice(0, letztes.length - ende.length), ersetzt = letztes[stamm.length];
      // Groß bleibt groß: „Schraube“ → „Schrauben“, „Mercer-Sphäre“ → „Mercer-Sphären“
      neu = stamm + (ersetzt !== ersetzt.toLowerCase() ? mz[0].toUpperCase() + mz.slice(1) : mz);
      break;
    }
  }
  if (neu == null && GLEICH.some((e) => klein.endsWith(e))) neu = letztes;
  if (neu == null) return name; // Stoff ohne Mehrzahl oder unbekannt: unverändert
  // Adjektive davor in die Mehrzahl ohne Artikel: „Modularer“ → „Modulare“, „Verstärktes“ → „Verstärkte“
  // auch klein geschriebene: „Schwerer modularer Rahmen“ → „Schwere modulare Rahmen“
  const davor = woerter.slice(0, -1).map((w) => (/^[A-ZÄÖÜa-zäöü][a-zäöüß]+(er|es)$/.test(w) ? w.slice(0, -1) : w));
  return [...davor, neu].join(' ');
}


// ---- Oberfläche in zwei Sprachen. Der deutsche Text ist zugleich der Schlüssel; Platzhalter {0}, {1} … für eingesetzte Werte.
import { EN } from './en.js';
let oberflaeche = 'de';
/** Alles außer Deutsch zeigt die englische Oberfläche (die Namen der Gegenstände kommen aus dem Wiki in der eingestellten Sprache). */
export const setzeSprache = (s) => { oberflaeche = s === 'de' ? 'de' : 'en'; document.documentElement.lang = oberflaeche; };
export const englisch = () => oberflaeche === 'en';
export const zahlenLocale = () => (englisch() ? 'en-US' : 'de-DE');
export const t = (de, ...werte) => (englisch() ? (EN[de] ?? de) : de).replace(/\{(\d)\}/g, (_, i) => werte[i]);
/** Aufzählung: „a, b und c“ / „a, b and c“ */
export const aufzaehlung = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${t('und')} ${l.at(-1)}` : l[0] ?? '');
/** Zeigt das statische HTML in der Oberfläche: Textknoten und title/aria-label/placeholder, deren deutscher Text in der Tabelle steht. */
export function uebersetzeSeite(wurzel = document.body) {
  if (!englisch()) return;
  const w = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const k = n.nodeValue.trim();
    if (k && EN[k]) n.nodeValue = n.nodeValue.replace(k, EN[k]);
  }
  for (const e of wurzel.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) {
    for (const a of ['title', 'aria-label', 'placeholder', 'alt']) { const v = e.getAttribute(a); if (v && EN[v]) e.setAttribute(a, EN[v]); }
  }
  document.title = EN[document.title] ?? document.title;
}

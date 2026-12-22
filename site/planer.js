// Planer: gemeinsame Bilanz (Angebot und Bedarf bei Volllast) und der Rückwärtsrechner „Was brauche ich für …?“.
// Reine Funktionen ohne Browserbezug, damit sie sich ohne Seite testen lassen.

const EPS = 1e-6;

// Rohstoffe, die man fördert statt herstellt (auch solche, die im Plan gerade kein Vorkommen haben)
export const ROHSTOFFE = ['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Crude Oil', 'Water', 'Caterium Ore', 'Sulfur', 'Raw Quartz', 'Bauxite', 'Uranium', 'Nitrogen Gas', 'SAM'];

/**
 * Angebot und Bedarf je Gegenstand bei Volllast (alle Maschinen auf 100 %). Das ist die Grundlage der Engpässe und des Planers,
 * damit beide dieselben Zahlen sehen.
 * @param {object[]} maschinen   geo.machines
 * @param {object[]} foerderer   geo.extractors
 * @param {object[]} kraftwerke  Brennstoff und Kühlwasser der Kraftwerke: { f, bedarf, wasser }
 */
export function bilanz(maschinen, foerderer, kraftwerke = []) {
  const angebot = {}, bedarf = {}, hersteller = {}, quellen = {}, fuerStrom = {};
  for (const m of maschinen) {
    if (!m.r) continue;
    for (const [o, v] of Object.entries(m.max)) { angebot[o] = (angebot[o] || 0) + v; (hersteller[o] ||= []).push(m); }
    for (const [i, v] of Object.entries(m.inMax || {})) bedarf[i] = (bedarf[i] || 0) + v;
  }
  for (const e of foerderer) { angebot[e.r] = (angebot[e.r] || 0) + e.max; (quellen[e.r] ||= []).push(e); }
  for (const g of kraftwerke) {
    if (g.f) { bedarf[g.f] = (bedarf[g.f] || 0) + g.bedarf; fuerStrom[g.f] = (fuerStrom[g.f] || 0) + g.bedarf; }
    if (g.wasser) { bedarf.Water = (bedarf.Water || 0) + g.wasser; fuerStrom.Water = (fuerStrom.Water || 0) + g.wasser; } // ohne Kühlwasser fällt der Strom aus
  }
  return { angebot, bedarf, hersteller, quellen, fuerStrom };
}

/** Freie Kapazität je Gegenstand: was bei Volllast übrig bleibt (nie negativ). */
export function freiKapazitaet({ angebot, bedarf }) {
  const frei = {};
  for (const [item, a] of Object.entries(angebot)) {
    const f = a - (bedarf[item] || 0);
    if (f > EPS) frei[item] = f;
  }
  return frei;
}

/** Welches Rezept stellt in der Fabrik einen Gegenstand am häufigsten her? Item → Rezeptname. */
export function genutzteRezepte(maschinen) {
  const zaehler = {};
  for (const m of maschinen) {
    if (!m.r) continue;
    for (const o of m.out) { const z = (zaehler[o] ||= {}); z[m.r] = (z[m.r] || 0) + 1; }
  }
  const aus = {};
  for (const [item, z] of Object.entries(zaehler)) aus[item] = Object.entries(z).sort((a, b) => b[1] - a[1])[0][0];
  return aus;
}

/**
 * Ein freigeschaltetes Alternativrezept, das `fehlt` pro Minute von `item` herstellt und dabei nur freie Kapazität (oder Rohstoffe) braucht.
 * Von mehreren gewinnt das mit den wenigsten Maschinen. @returns {{r: object, n: number}|null}  n = Maschinen, exakt
 */
export function alternativRezept(rezepte, item, fehlt, eigenes, frei, roh) {
  let beste = null;
  for (const r of rezepte) {
    if (!r.alt || !r.frei || r.n === eigenes) continue;
    const aus = r.out.find(([n]) => n === item)?.[1];
    if (!aus) continue;
    const n = fehlt / aus;
    if (!r.in.every(([i, v]) => roh.has(i) || (frei[i] || 0) >= v * n - EPS)) continue;
    if (!beste || n < beste.n) beste = { r, n };
  }
  return beste;
}

// Auspacken und Rohstoff-Umwandlung sind keine sinnvollen Wege zu einem Zwischenprodukt: nur, wenn es nichts anderes gibt
const UMWEG = new Set(['Unpackaging', 'Raw Resource Conversion']);

/** Die Rezepte, die einen Gegenstand herstellen, in der Reihenfolge, in der der Planer sie wählt. */
export function kandidaten(rezepte, item, genutzt = {}) {
  const wertung = (r) => {
    if (genutzt[item] === r.n) return 0;           // so macht es die Fabrik schon
    if (UMWEG.has(r.k)) return r.frei ? 6 : 8;
    if (r.frei && !r.alt) return 1;                // freigeschaltetes Standardrezept
    if (r.frei) return 2;                          // freigeschaltetes Alternativrezept
    return r.alt ? 5 : 4;                          // gesperrt: Standard vor Alternative
  };
  return rezepte.filter((r) => r.out.some(([n]) => n === item)).sort((a, b) => wertung(a) - wertung(b));
}

/**
 * Rückwärts rechnen: Was braucht es, um `ziele` (Gegenstand und Menge pro Minute) herzustellen?
 * - Die Menge je Gegenstand wird über alle Zweige zusammengezählt, erst danach wird freie Kapazität abgezogen
 *   (jede freie Menge zählt genau einmal, egal wie viele Zweige darauf zugreifen).
 * - Maschinen laufen mit der Rate des Rezepts (100 % Takt). Gezählt wird exakt, aufgerundet wird erst bei der Anzeige.
 * - Rohstoffe (Förderer, Vorkommen) und Dinge, die nirgends hergestellt werden, sind Blätter.
 * - Ein gesperrtes Rezept bricht die Kette dort ab und nennt den Plan, der es freischaltet.
 * - Nebenprodukte (Raffinerie) werden aufgelistet, nicht gegen den Bedarf gerechnet.
 * @returns {{zeilen: object[], roh: object[], maschinen: Object<string, number>, neben: Object<string, number>}}
 */
export function plane({ rezepte, frei = {}, roh = new Set(), genutzt = {}, ziele, verboten = new Set() }) {
  const wahl = new Map();      // Gegenstand → gewähltes Rezept (null: Blatt)
  const stapel = new Set(), nachordnung = [], kreis = new Set();
  const waehle = (item) => {
    if (wahl.has(item)) return;
    if (roh.has(item)) { wahl.set(item, null); return; }
    const r = kandidaten(rezepte, item, genutzt).find((x) => !verboten.has(x.n)) || null;
    wahl.set(item, r);
    if (!r || !r.frei) return;                       // Blatt oder gesperrt: darunter geht es nicht weiter
    stapel.add(item);
    for (const [i] of r.in) {
      if (stapel.has(i)) { kreis.add(i); continue; } // Kreislauf (ein Rezept braucht, was es selbst mittelbar liefert)
      waehle(i);
    }
    stapel.delete(item);
    nachordnung.push(item);                          // Zutaten vor Produkt
  };
  for (const z of ziele) waehle(z.item);
  // Umgekehrt: erst die Produkte, dann ihre Zutaten. So sind alle Verbraucher eines Gegenstands durch, bevor er selbst drankommt.
  const reihe = [...nachordnung.reverse(), ...[...wahl.keys()].filter((i) => !nachordnung.includes(i))];

  const nachfrage = {};
  for (const z of ziele) nachfrage[z.item] = (nachfrage[z.item] || 0) + z.menge;
  const restFrei = { ...frei };
  const zeilen = [], maschinen = {}, neben = {}, blaetter = [];
  for (const item of reihe) {
    const bedarf = nachfrage[item] || 0;
    if (bedarf <= EPS) continue;
    const ausFrei = Math.min(restFrei[item] || 0, bedarf);   // jede freie Menge nur einmal
    restFrei[item] = (restFrei[item] || 0) - ausFrei;
    const netto = bedarf - ausFrei;
    const r = wahl.get(item);
    if (!r) { blaetter.push({ item, bedarf, ausFrei, fehlt: netto, hand: !roh.has(item) }); continue; } // hand: nirgends hergestellt (Blätter, Holz …)
    const z = { item, bedarf, ausFrei, netto, rezept: r.n, maschine: r.m, alt: r.alt, kreis: kreis.has(item) };
    if (!r.frei) { z.gesperrt = r.von || { n: '', t: '' }; zeilen.push(z); continue; }
    if (netto > EPS) {
      const je = r.out.find(([n]) => n === item)[1];
      z.je = je;
      z.anzahl = netto / je;                                  // exakt, ohne Aufrunden
      z.ein = r.in.map(([i, v]) => [i, v * z.anzahl]);
      z.neben = r.out.filter(([n]) => n !== item).map(([n, v]) => [n, v * z.anzahl]);
      maschinen[r.m] = (maschinen[r.m] || 0) + z.anzahl;
      for (const [i, v] of z.ein) nachfrage[i] = (nachfrage[i] || 0) + v;
      for (const [n, v] of z.neben) neben[n] = (neben[n] || 0) + v;
    }
    zeilen.push(z);
  }
  return { zeilen, roh: blaetter, maschinen, neben };
}

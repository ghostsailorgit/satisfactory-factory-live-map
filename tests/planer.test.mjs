// Rechenproben für den Planer. Start: docker run --rm -v "$PWD":/w -w /w node:22-alpine node tests/planer.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { csvVon } from '../site/export.js';
import { stockwerkeVon } from '../site/stockwerke.js';
import { plane, bilanz, freiKapazitaet, genutzteRezepte, kandidaten, alternativRezept, strombedarf, vorkommenFuer, rohkosten } from '../site/planer.js';

const { rezepte } = JSON.parse(readFileSync(new URL('./fixtures/rezepte.json', import.meta.url)));
// Nur freigeschaltete Standardrezepte: so ist das Ergebnis unabhängig vom Spielstand
const standard = rezepte.filter((r) => r.frei && !r.alt);
const ROH = new Set(['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Water', 'Crude Oil', 'Caterium Ore', 'Sulfur', 'Bauxite', 'Raw Quartz', 'Uranium', 'Nitrogen Gas']);
const nahe = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`);
const zeile = (e, item) => e.zeilen.find((z) => z.item === item);
const rohMenge = (e, item) => e.roh.find((r) => r.item === item)?.bedarf;

// 1. 10 Modular Frame / min, nichts frei
let e = plane({ rezepte: standard, roh: ROH, ziele: [{ item: 'Modular Frame', menge: 10 }] });
nahe(zeile(e, 'Modular Frame').anzahl, 5, 'Assembler für Modular Frame');
nahe(zeile(e, 'Reinforced Iron Plate').anzahl, 3, 'Assembler für Reinforced Iron Plate');
nahe(zeile(e, 'Iron Plate').anzahl, 4.5, 'Constructor für Iron Plate');
nahe(zeile(e, 'Screws').anzahl, 4.5, 'Constructor für Screws');
nahe(zeile(e, 'Iron Rod').anzahl, 7, 'Constructor für Iron Rod');
nahe(zeile(e, 'Iron Ingot').anzahl, 8, 'Smelter für Iron Ingot');
nahe(rohMenge(e, 'Iron Ore'), 240, 'Eisenerz');
nahe(e.maschinen.Assembler, 8, 'Assembler gesamt');
nahe(e.maschinen.Constructor, 16, 'Constructor gesamt');

// 2. 30 Barren / min frei: das Erz sinkt auf 210 (bei 180 würde die freie Menge doppelt zählen)
e = plane({ rezepte: standard, roh: ROH, frei: { 'Iron Ingot': 30 }, ziele: [{ item: 'Modular Frame', menge: 10 }] });
nahe(rohMenge(e, 'Iron Ore'), 210, 'Eisenerz mit 30 freien Barren');
nahe(zeile(e, 'Iron Ingot').ausFrei, 30, 'frei genutzt');
nahe(zeile(e, 'Iron Ingot').anzahl, 7, 'Smelter mit freien Barren');

// 3. Freie Menge deckt alles ab: keine Maschinen
e = plane({ rezepte: standard, roh: ROH, frei: { 'Modular Frame': 10 }, ziele: [{ item: 'Modular Frame', menge: 10 }] });
assert.equal(Object.keys(e.maschinen).length, 0, 'nichts zu bauen');
assert.equal(e.roh.length, 0, 'keine Rohstoffe');

// 4. Zwei Ziele teilen sich dieselbe freie Menge nur einmal: 10 Rods + 10 Plates brauchen 10 + 15 = 25 Barren
e = plane({ rezepte: standard, roh: ROH, frei: { 'Iron Ingot': 10 }, ziele: [{ item: 'Iron Rod', menge: 10 }, { item: 'Iron Plate', menge: 10 }] });
nahe(rohMenge(e, 'Iron Ore'), 15, 'Eisenerz bei geteilter freier Menge');

// 5. Gesperrtes Rezept: Kette bricht ab und nennt den Plan
// ein Gegenstand, den es nur über ein gesperrtes Rezept gibt
const nurGesperrt = (r) => r.out.every(([n]) => !rezepte.some((x) => x.frei && x.out.some(([m]) => m === n)));
const gesperrt = rezepte.find((r) => !r.frei && !r.alt && r.von && r.in.length && nurGesperrt(r));
e = plane({ rezepte, roh: ROH, ziele: [{ item: gesperrt.out[0][0], menge: 5 }] });
assert.ok(zeile(e, gesperrt.out[0][0]).gesperrt?.n, 'gesperrtes Rezept nennt den Plan');

// 6. Nebenprodukte: Plastic aus Rohöl liefert Heavy Oil Residue
e = plane({ rezepte: standard, roh: ROH, ziele: [{ item: 'Plastic', menge: 30 }] });
assert.ok((e.neben['Heavy Oil Residue'] || 0) > 0, 'Nebenprodukt Heavy Oil Residue');

// 7. Fabrik-Rezept hat Vorrang: nutzt die Fabrik ein Alternativrezept, wählt der Planer es
const alt = rezepte.find((r) => r.frei && r.alt && r.out.length === 1 && !['Unpackaging', 'Raw Resource Conversion'].includes(r.k));
const gew = kandidaten(rezepte, alt.out[0][0], { [alt.out[0][0]]: alt.n })[0];
assert.equal(gew.n, alt.n, 'Rezept der Fabrik zuerst');

// 8. Bilanz: gemeinsame Rechnung für Engpässe und Planer
const b = bilanz(
  [{ r: 'Iron Ingot', max: { 'Iron Ingot': 30 }, inMax: { 'Iron Ore': 30 }, out: ['Iron Ingot'] }, { r: 'Iron Rod', max: { 'Iron Rod': 15 }, inMax: { 'Iron Ingot': 15 }, out: ['Iron Rod'] }],
  [{ r: 'Iron Ore', max: 60 }], [{ f: 'Coal', bedarf: 45, wasser: 20 }]);
nahe(b.angebot['Iron Ingot'], 30, 'Angebot'); nahe(b.bedarf['Iron Ingot'], 15, 'Bedarf');
nahe(freiKapazitaet(b)['Iron Ingot'], 15, 'frei'); nahe(freiKapazitaet(b)['Iron Ore'], 30, 'frei Erz');
nahe(b.bedarf.Water, 20, 'Kühlwasser zählt mit'); assert.equal(genutzteRezepte([{ r: 'X', out: ['A'] }, { r: 'X', out: ['A'] }, { r: 'Y', out: ['A'] }]).A, 'X');

// Alternativrezept: Fused Wire (Draht) braucht Kupfer- und Caterium-Barren; ohne freie Barren kein Hinweis, mit genug schon
{
  const fw = rezepte.find((r) => r.n === 'Alternate: Fused Wire');
  const mini = [{ ...fw, frei: true }];
  const roh = new Set(['Copper Ore']);
  assert.equal(alternativRezept(mini, 'Wire', 30, 'Wire', {}, roh), null, 'ohne freie Barren kein Hinweis');
  const [[i1, v1]] = fw.in, n = 30 / fw.out[0][1];
  const frei = Object.fromEntries(fw.in.map(([i, v]) => [i, v * n + 1]));
  const g = alternativRezept(mini, 'Wire', 30, 'Wire', frei, roh);
  assert.ok(g && Math.abs(g.n - n) < 1e-9, 'mit genug freien Barren ein Hinweis');
  assert.equal(alternativRezept([{ ...fw, frei: false }], 'Wire', 30, 'x', frei, roh), null, 'gesperrt zählt nicht');
  assert.equal(alternativRezept(mini, 'Wire', 30, 'Alternate: Fused Wire', frei, roh), null, 'das eigene Rezept zählt nicht');
}

// Strom und freie Vorkommen
{
  nahe(strombedarf({ Smelter: 3, Assembler: 2, Refinery: 1 }), 12 + 30 + 30, 'Strombedarf');
  assert.equal(strombedarf({ Unbekannt: 5 }), 0, 'unbekannte Maschine zählt nicht');
  const nodes = [
    { t: 'Iron Ore', p: 'Normal', x: 300, y: 0, e: false }, { t: 'Iron Ore', p: 'Pure', x: 100, y: 0, e: false },
    { t: 'Iron Ore', p: 'Pure', x: 10, y: 0, e: true }, { t: 'Copper Ore', p: 'Impure', x: 50, y: 0, e: false }];
  const v = vorkommenFuer(nodes, 'Iron Ore', 600, { x: 0, y: 0 });
  assert.deepEqual(v.liste.map((x) => x.i), [1, 0], 'nächste zuerst, abgebautes übersprungen');
  assert.ok(v.gedeckt); nahe(v.rate, 720, 'Rate Pure + Normal'); nahe(v.naechstes, 100, 'Abstand');
  assert.ok(!vorkommenFuer(nodes, 'Iron Ore', 2000, { x: 0, y: 0 }).gedeckt, 'reicht nicht');
  assert.equal(vorkommenFuer(nodes, 'Coal', 10, { x: 0, y: 0 }), null, 'kein freies Vorkommen');
  nahe(vorkommenFuer([{ t: 'Crude Oil', p: 'Normal', x: 0, y: 0, e: false }], 'Crude Oil', 100, { x: 0, y: 0 }).rate, 120, 'Öl 120 m³');
}

// Rohstoffkosten je Rezept
{
  const roh = new Set(['Iron Ore', 'Copper Ore', 'Limestone', 'Coal', 'Water', 'Crude Oil']);
  const standard = rezepte.find((r) => r.n === 'Iron Ingot'), pure = rezepte.find((r) => r.n === 'Alternate: Pure Iron Ingot');
  const a = rohkosten(rezepte, standard, 'Iron Ingot', roh), b = rohkosten(rezepte, pure, 'Iron Ingot', roh);
  nahe(a.gesamt, 1, 'Standard: 1 Erz je Barren'); nahe(b.gesamt, 35 / 65, 'Pure Iron Ingot spart Erz'); assert.ok(b.je.Water > 0, 'Wasser wird aufgeführt, zählt aber nicht');
  const rod = rezepte.find((r) => r.n === 'Iron Rod');
  nahe(rohkosten(rezepte, rod, 'Iron Rod', roh).gesamt, 1, 'Vorprodukte werden zu Rohstoffen aufgelöst');
  assert.equal(rohkosten(rezepte, standard, 'Copper Ingot', roh), null, 'Produkt nicht im Rezept');
}

// Stockwerke: Lage im Stapel, nicht absolute Höhe
{
  const stapel = [{ x: 0, y: 0, z: 100 }, { x: 3, y: 0, z: 108 }, { x: 0, y: 4, z: 116 }, { x: 5, y: 5, z: 100.5 }];
  assert.deepEqual(stockwerkeVon(stapel), [0, 1, 2, 0], 'drei Etagen übereinander');
  const hang = [{ x: 0, y: 0, z: 10 }, { x: 40, y: 0, z: 13 }, { x: 80, y: 0, z: 16 }, { x: 120, y: 0, z: 19 }];
  assert.deepEqual(stockwerkeVon(hang), [0, 0, 0, 0], 'Hanglage: alles Erdgeschoss, weil nichts darunter liegt');
  const flach = [{ x: 0, y: 0, z: 5 }, { x: 4, y: 0, z: 6 }, { x: 8, y: 0, z: 7.5 }];
  assert.deepEqual(stockwerkeVon(flach), [0, 0, 0], 'kleine Unterschiede bleiben eine Etage');
  assert.deepEqual(stockwerkeVon([{ x: 0, y: 0 }, { x: 1, y: 1, z: 3 }]), [-1, 0], 'ohne Höhe: -1');
  assert.deepEqual(stockwerkeVon([]), []);
}

// Export als CSV
{
  const m = { titel: 'Plan: 10 Computer / min', schritte: [{ name: 'Computer', rate: 10, maschine: 'Manufacturer', anzahl: 5, rezept: 'Computer' }, { name: 'Kabel; "Spezial"', rate: 7.5, maschine: '', anzahl: null, rezept: '' }],
    roh: [{ name: 'Eisenerz', bedarf: 120.5, fehlt: 0 }], strom: 275 };
  const t = { schritte: 'Schritte', gegenstand: 'Gegenstand', proMin: 'pro Minute', maschine: 'Maschine', anzahl: 'Anzahl', rezept: 'Rezept', rohstoffe: 'Rohstoffe', fehlt: 'fehlt', strom: 'Strom MW' };
  const de = csvVon(m, t, true), en = csvVon(m, t, false);
  assert.ok(de.startsWith('\ufeff') && de.includes('Computer;10;Manufacturer;5;Computer'), 'deutsch: Semikolon');
  assert.ok(de.includes('"Kabel; ""Spezial"""') && de.includes('7,5'), 'Anfuehrungszeichen und Dezimalkomma');
  assert.ok(en.includes('7.5') && en.includes('Computer,10,Manufacturer,5,Computer'), 'englisch: Komma und Punkt');
  assert.ok(de.includes('Eisenerz;120,5;0') && de.includes('Strom MW;275'), 'Rohstoffe und Strom');
}

console.log('Alle Rechenproben bestanden.');

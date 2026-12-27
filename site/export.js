// Export eines Plans: Tabelle (CSV) und Bild (PNG). Das Modell ist reiner Text und Zahlen, damit es sich ohne Seite testen lässt.
//
// Modell: { titel, untertitel, bau: [[Name, Anzahl]], strom (MW), schritte: [{ name, rate, maschine, anzahl, rezept }],
//           roh: [{ name, bedarf, fehlt }], beschriftung: { ... } }

const zelle = (v, trenner) => {
  const s = String(v ?? '');
  return s.includes(trenner) || /["\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
// Excel in deutscher Einstellung erwartet Semikolon und Komma als Dezimalzeichen
const zahl = (n, deutsch) => (Number.isFinite(n) ? (Math.round(n * 100) / 100).toString().replace('.', deutsch ? ',' : '.') : '');

/** CSV-Text eines Plans; t = Beschriftungen { schritt, roh, ... } in der Sprache der Seite */
export function csvVon(modell, t, deutsch) {
  const sep = deutsch ? ';' : ',';
  const zeile = (...z) => z.map((v) => zelle(v, sep)).join(sep);
  const out = [zeile(modell.titel), '', zeile(t.schritte)];
  out.push(zeile(t.gegenstand, t.proMin, t.maschine, t.anzahl, t.rezept));
  for (const s of modell.schritte) out.push(zeile(s.name, zahl(s.rate, deutsch), s.maschine || '', s.anzahl == null ? '' : s.anzahl, s.rezept || ''));
  out.push('', zeile(t.rohstoffe), zeile(t.gegenstand, t.proMin, t.fehlt));
  for (const r of modell.roh) out.push(zeile(r.name, zahl(r.bedarf, deutsch), zahl(r.fehlt, deutsch)));
  if (modell.strom > 0) out.push('', zeile(t.strom, zahl(modell.strom, deutsch)));
  return `\ufeff${out.join('\r\n')}\r\n`;   // BOM, damit Umlaute in Excel stimmen
}

const FARBE = { grund: '#161925', flaeche: '#1d2130', linie: '#2b3044', text: '#ece8df', leise: '#979db8', ficsit: '#fa9549', warn: '#e7b556', krit: '#e5634d', gut: '#7fb894' };

/** Zeichnet das Modell auf eine Leinwand (Breite fest, Höhe nach Inhalt) und gibt sie zurück */
export function bildVon(modell, t, dokument = document) {
  const B = 1200, R = 48, Z = 34;
  const c = dokument.createElement('canvas'), x = c.getContext('2d');
  const schritte = modell.schritte, roh = modell.roh;
  const H = R + 120 + (modell.bau.length ? 70 : 0) + 60 + schritte.length * Z + (roh.length ? 70 + roh.length * Z : 0) + 90;
  c.width = B * 2; c.height = H * 2; x.scale(2, 2);   // doppelte Auflösung
  x.fillStyle = FARBE.grund; x.fillRect(0, 0, B, H);
  const schrift = (px, gewicht = 400) => { x.font = `${gewicht} ${px}px Barlow, "Helvetica Neue", Arial, sans-serif`; };
  const text = (s, px, farbe, xp, yp, gewicht = 400, ausrichtung = 'left') => { schrift(px, gewicht); x.fillStyle = farbe; x.textAlign = ausrichtung; x.fillText(s, xp, yp); };
  let y = R + 28;
  text(modell.titel, 34, FARBE.text, R, y, 600);
  y += 30; text(modell.untertitel, 16, FARBE.leise, R, y);
  y += 28; x.fillStyle = FARBE.ficsit; x.fillRect(R, y, 64, 3); y += 34;
  if (modell.bau.length) {
    text(t.bau, 15, FARBE.leise, R, y); y += 28;
    let px = R;
    for (const [name, n] of modell.bau) {
      const s = `${n} × ${name}`; schrift(18, 600);
      const w = x.measureText(s).width + 28;
      if (px + w > B - R) { px = R; y += 40; }
      x.fillStyle = FARBE.flaeche; x.strokeStyle = FARBE.linie; x.beginPath(); x.roundRect(px, y - 22, w, 34, 6); x.fill(); x.stroke();
      text(s, 18, FARBE.text, px + 14, y + 1, 600); px += w + 10;
    }
    if (modell.strom > 0) text(`${t.stromKurz} ${zahl(modell.strom, false)} MW`, 16, FARBE.warn, B - R, y + 1, 500, 'right');
    y += 52;
  }
  const kopf = (titel, spalten) => {
    text(titel, 20, FARBE.ficsit, R, y, 600); y += 26;
    x.fillStyle = FARBE.linie; x.fillRect(R, y - 14, B - 2 * R, 1);
    spalten.forEach(([s, xp, ausr]) => text(s, 13, FARBE.leise, xp, y + 2, 500, ausr)); y += 14;
  };
  kopf(t.schritte, [[t.gegenstand, R, 'left'], [t.maschine, 470, 'left'], [t.anzahl, 760, 'right'], [t.proMin, B - R, 'right']]);
  y += 14;
  for (const s of schritte) {
    text(s.name, 17, FARBE.text, R, y, 500);
    text(s.maschine || '–', 16, FARBE.leise, 470, y);
    text(s.anzahl == null ? '' : `+${s.anzahl}`, 17, FARBE.ficsit, 760, y, 600, 'right');
    text(zahl(s.rate, false), 17, FARBE.text, B - R, y, 400, 'right');
    y += Z;
  }
  if (roh.length) {
  y += 24; kopf(t.rohstoffe, [[t.gegenstand, R, 'left'], [t.fehlt, 760, 'right'], [t.proMin, B - R, 'right']]); y += 14;
  for (const r of roh) {
    text(r.name, 17, FARBE.text, R, y, 500);
    if (r.fehlt > 0.05) text(zahl(r.fehlt, false), 17, FARBE.krit, 760, y, 600, 'right'); else text('✓', 17, FARBE.gut, 760, y, 600, 'right');
    text(zahl(r.bedarf, false), 17, FARBE.text, B - R, y, 400, 'right');
    y += Z;
  }
  }
  text(modell.fuss, 13, FARBE.leise, R, H - 28);
  return c;
}

/** Speichert Text oder eine Leinwand als Datei über einen Download-Link */
export function speichere(name, inhalt, typ = 'text/csv;charset=utf-8', dokument = document) {
  const fertig = (blob) => {
    const a = dokument.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; dokument.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  if (typeof inhalt === 'string') fertig(new Blob([inhalt], { type: typ })); else inhalt.toBlob(fertig, 'image/png');
}

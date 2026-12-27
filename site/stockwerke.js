// Stockwerke: in gestapelten Fabriken liegen Maschinen übereinander. Weil das Gelände selbst Höhenunterschiede hat,
// zählt nicht die absolute Höhe, sondern die Lage im Stapel: Wer in der Nähe (gleicher Grundriss) nichts unter sich hat,
// steht im Erdgeschoss, die nächste Etage darüber ist das 1. Stockwerk usw. Eine neue Etage beginnt bei mehr als `luecke` Metern Abstand.

/**
 * @param {{x: number, y: number, z?: number}[]} punkte  Positionen in Metern
 * @returns {number[]}  Stockwerk je Punkt (0 = Erdgeschoss), -1 ohne bekannte Höhe
 */
export function stockwerkeVon(punkte, radius = 15, luecke = 4) {
  const zelle = (v) => Math.floor(v / radius), raster = new Map();
  punkte.forEach((p, i) => {
    if (!Number.isFinite(p.z)) return;
    const k = `${zelle(p.x)},${zelle(p.y)}`;
    if (!raster.has(k)) raster.set(k, []);
    raster.get(k).push(i);
  });
  return punkte.map((p) => {
    if (!Number.isFinite(p.z)) return -1;
    const hoehen = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of raster.get(`${zelle(p.x) + dx},${zelle(p.y) + dy}`) || []) {
        if (Math.hypot(punkte[j].x - p.x, punkte[j].y - p.y) <= radius) hoehen.push(punkte[j].z);
      }
    }
    hoehen.sort((a, b) => a - b);
    let etage = 0;
    for (let i = 1; i < hoehen.length && hoehen[i] <= p.z + 1e-6; i++) if (hoehen[i] - hoehen[i - 1] > luecke) etage++;
    return etage;
  });
}

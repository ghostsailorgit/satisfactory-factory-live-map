#!/usr/bin/env python3
"""Liest Icons aus einem Ordner ein und legt sie so ab, dass der Werkplan sie findet (site/icons/ + index.json).

Die Spielgrafiken gehören Coffee Stain Studios und sind deshalb nicht im Repo (site/icons/ steht in .gitignore).
Woher die Bilder kommen, ist egal – zum Beispiel aus der eigenen Spielinstallation exportiert (FModel) oder
von Hand gespeichert. Erkannt werden PNG/WEBP, deren Dateiname zum Namen des Gegenstands passt, etwa
„Iron Plate.png“, „iron-plate.png“, „IconDesc_IronPlates_256.png“, „Desc_IronPlate_C.png“ oder
„desc-ironplate-c_64.png“ (Benennung nach Klassennamen, wie in vielen Satisfactory-Projekten).

Aufruf:  python3 icons-einlesen.py <ordner> [http://localhost:8095]
Nur Python-Standardbibliothek.
"""
import json, os, re, shutil, sys, urllib.request

if len(sys.argv) < 2:
    sys.exit(__doc__)
QUELLE = sys.argv[1]
WERKPLAN = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8095").rstrip("/")
ZIEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site", "icons")


def schluessel(name):
    """Vergleichsform: Präfixe/Suffixe aus Spieldateien weg, nur Kleinbuchstaben und Ziffern, ohne End-s."""
    n = os.path.splitext(name)[0]
    n = re.sub(r"^(IconDesc|Icon|Desc|BP|Build)[-_]", "", n, flags=re.I)
    n = re.sub(r"([-_](\d+|C|new))+$", "", n, flags=re.I)
    n = re.sub(r"[^a-z0-9]", "", n.lower())
    return n[:-1] if n.endswith("s") and len(n) > 3 else n


KLASSEN = {}


def namen():
    lade = lambda p: json.loads(urllib.request.urlopen(f"{WERKPLAN}/{p}", timeout=20).read())
    geo, live = lade("geo.json"), lade("live.json")
    KLASSEN.update(geo.get("klassen", {}))
    n = set(live.get("products", {}))
    for m in geo.get("machines", []):
        n.add(m["n"]); n.update(m.get("out", [])); n.update(m.get("in", []))
    n.update(g["n"] for g in geo.get("generators", []))
    for e in geo.get("extractors", []):
        n.update((e["n"], e.get("r", "")))
    n.update(x["t"] for x in geo.get("nodes", []))
    return sorted(x for x in n if x)


def main():
    dateien = {}
    for wurzel, _, liste in os.walk(QUELLE):
        for d in liste:
            if d.lower().endswith((".png", ".webp")):
                dateien.setdefault(schluessel(d), os.path.join(wurzel, d))
    os.makedirs(ZIEL, exist_ok=True)
    index, fehlt = {}, []
    for name in namen():
        quelle = dateien.get(schluessel(name)) or dateien.get(schluessel(KLASSEN.get(name, "")))
        if not quelle:
            fehlt.append(name)
            continue
        datei = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") + os.path.splitext(quelle)[1].lower()
        shutil.copyfile(quelle, os.path.join(ZIEL, datei))
        index[name] = datei
    with open(os.path.join(ZIEL, "index.json"), "w") as f:
        json.dump(index, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"{len(index)} Icons eingelesen nach {ZIEL}")
    if fehlt:
        print(f"{len(fehlt)} ohne passendes Bild:", ", ".join(fehlt))


if __name__ == "__main__":
    main()

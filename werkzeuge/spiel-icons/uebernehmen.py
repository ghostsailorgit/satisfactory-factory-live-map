#!/usr/bin/env python3
"""Übernimmt exportierte Spiel-Icons und offizielle Namen in den Cache des Werkplans.
- cache/icons/index.json: englischer Anzeigename (so liefert ihn FRM) und Klassenname → Spiel-Icon
- cache/namen-<sprache>.json: offizielle Namen aus den Docs des Spiels, auch Meilensteine (gehen vor die Wiki-Namen)"""
import json, os, sys
klassen = json.load(open(sys.argv[1]))          # docs-liste.py
icons = json.load(open(sys.argv[2]))            # spiel-klassen.json vom Export
cache, sprache = sys.argv[3], sys.argv[4]
index_pfad = f"{cache}/icons/index.json"
index = json.load(open(index_pfad)) if os.path.exists(index_pfad) else {}
# Gegenstände (Desc_) vor Gebäuden (Build_), falls zwei Klassen gleich heißen
for k in sorted(icons, key=lambda k: (not k.startswith("Desc_"), k)):
    index.setdefault("\0" + klassen[k]["en"], icons[k])   # Platzhalter, damit Desc_ gewinnt
for k, v in list(index.items()):
    if k.startswith("\0"):
        index[k[1:]] = v; del index[k]
for k, datei in icons.items():
    index[k] = datei
json.dump(index, open(index_pfad + ".tmp", "w"), ensure_ascii=False, sort_keys=True); os.replace(index_pfad + ".tmp", index_pfad)
if sprache not in ("en", "en-US", ""):
    namen_pfad = f"{cache}/namen-{sprache.split('-')[0]}.json"
    namen = json.load(open(namen_pfad)) if os.path.exists(namen_pfad) else {}
    offiziell = {}
    for k in sorted(klassen, key=lambda k: (not k.startswith("Desc_"), k)):
        e = klassen[k]
        if e.get("uebersetzt"):
            offiziell.setdefault(e["en"], e["uebersetzt"])
    namen.update(offiziell)
    json.dump(namen, open(namen_pfad + ".tmp", "w"), ensure_ascii=False, indent=0, sort_keys=True); os.replace(namen_pfad + ".tmp", namen_pfad)
    print(f"{len(offiziell)} offizielle Namen ({sprache}) übernommen")
print(f"{len(icons)} Icons im Index")

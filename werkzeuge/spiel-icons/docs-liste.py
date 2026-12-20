#!/usr/bin/env python3
"""Aus den Docs des Spiels (CommunityResources/Docs) eine Liste ClassName → Icon-Textur und Namen bauen."""
import json, sys
spiel, sprache = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "de")
def lade(p):
    raw = open(p, "rb").read()
    return json.loads(raw.decode("utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else raw.decode("utf-8-sig"))
def klassen(daten, nur=None):
    return {c["ClassName"]: c for b in daten if not nur or nur in b["NativeClass"] for c in b["Classes"]}
en_daten = lade(f"{spiel}/CommunityResources/Docs/en-US.json")
en = klassen(en_daten)
ziel = klassen(lade(f"{spiel}/CommunityResources/Docs/{sprache}.json"))
eintraege = {}
# Meilensteine und Forschung haben kein Icon in den Docs, aber offizielle Namen (Industrial Manufacturing → Industrielle Fertigung)
for k, c in klassen(en_daten, "FGSchematic'").items():
    if c.get("mDisplayName"):
        eintraege[k] = {"en": c["mDisplayName"], "uebersetzt": ziel.get(k, {}).get("mDisplayName", ""), "textur": ""}
for k, c in en.items():
    icon = c.get("mPersistentBigIcon") or c.get("mSmallIcon") or ""
    desc = en.get("Desc_" + k[len("Build_"):]) if k.startswith("Build_") else None
    if not icon and desc:  # Gebäude: Icon steckt im passenden Desc_
        icon = desc.get("mPersistentBigIcon") or desc.get("mSmallIcon") or ""
    name = c.get("mDisplayName", "")
    if not icon.startswith("Texture2D ") or not name:
        continue
    pfad = icon[len("Texture2D "):].split(".")[0]  # /Game/FactoryGame/.../IconDesc_X_256
    eintraege[k] = {"en": name, "uebersetzt": ziel.get(k, {}).get("mDisplayName", ""), "textur": pfad}
json.dump(eintraege, open(sys.argv[3], "w"), ensure_ascii=False, indent=0)
print(sum(1 for e in eintraege.values() if e["textur"]), "Klassen mit Icon,", len(eintraege), "mit Namen")

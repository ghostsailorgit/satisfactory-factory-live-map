"""Werkplan-Sammler: bereitet Satisfactory-Daten für die Werkplan-Seite auf und liefert sie aus.

Quellen (bewusst sparsam gegenüber dem Spielserver):
  - Geometrie (Bänder, Kabel, Gleise, Maschinen, Kraftwerke, Förderer, Vorkommen) direkt aus
    Ficsit Remote Monitoring (FRM), nur alle GEO_INTERVAL Sekunden (getBelts kann mehrere MB groß sein).
  - Laufende Werte (Strom, Produktion, Auslastung, Spieler):
      * mit PROM_URL aus Prometheus (frmcompanion) – keine zusätzliche Last auf dem Spiel,
      * ohne PROM_URL direkt aus FRM (getPower, getProdStats, getFactory, getSessionInfo, getPlayer).
  - Züge und Spieler alle TRAIN_INTERVAL Sekunden aus FRM (getTrains, getPlayer – beide klein).
  - Icons: nach jedem Geometrie-Abruf lädt der Sammler fehlende Icons aus der öffentlichen Sammlung von
    SatisfactoryTools (ICON_SOURCE) in ICON_DIR und liefert sie selbst aus. Der Browser lädt nichts von außen.
    Eigene Bilder in site/icons/ (icons-einlesen.py) haben Vorrang. ICON_SOURCE=off schaltet das ab.
  - Lager: alle LAGER_INTERVAL Sekunden getStorageInv (Inhalt, Ort und Belegung jeder Kiste) und
    getGenerators (Brennstoff im Puffer jedes Kraftwerks).
  - Ziele: alle ZIELE_INTERVAL Sekunden getSpaceElevator und getSchematics (groß, ändert sich selten).
  - Verlauf: alle VERLAUF_INTERVAL Sekunden ein Messpunkt aus live.json und lager.json (Strom, Produktion,
    Brennstoff in den Kraftwerken), nur solange das Spiel läuft. Die letzten VERLAUF_STUNDEN Stunden liegen
    in CACHE/verlauf.json und überstehen Neustarts. Mit PROM_URL holt der Sammler beim Start fehlende
    Strom- und Produktionswerte aus Prometheus nach. Kein zusätzlicher Abruf beim Spielserver.
  - Namen in SPRACHE (Standard de): einmalig über die Sprachverweise des Satisfactory-Wikis, danach aus dem Cache.
    SPRACHE=en lässt die Namen wie im Spiel.
Ausgabe: geo.json, live.json, zuege.json, lager.json, ziele.json, rezepte.json, verlauf.json – kompakt (Meter statt Zentimeter, gerundet).
Nur Python-Standardbibliothek.
"""
import base64, hashlib, secrets, json, os, re, threading, time, urllib.error, urllib.parse, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

FRM = os.environ.get("FRM_URL", "http://localhost:8080").rstrip("/")
PROM = os.environ.get("PROM_URL", "").rstrip("/")  # leer = alles direkt aus FRM
DATA = os.environ.get("DATA_DIR", "/data")
SITE = os.environ.get("SITE_DIR", "/srv/site")
PORT = int(os.environ.get("PORT", "8080"))
CACHE = os.environ.get("CACHE_DIR", "/cache")  # bleibt über Neustarts erhalten (Icons, Namen)
ICON_DIR = f"{CACHE}/icons"
SPRACHE = os.environ.get("SPRACHE", "de").strip().lower()
LAGER_INTERVAL = int(os.environ.get("LAGER_INTERVAL", "60"))
VERLAUF_INTERVAL = int(os.environ.get("VERLAUF_INTERVAL", "300"))
VERLAUF_STUNDEN = int(os.environ.get("VERLAUF_STUNDEN", "24"))
ZIELE_INTERVAL = int(os.environ.get("ZIELE_INTERVAL", "600"))  # getSchematics ist rund 1 MB groß
ICON_SOURCE = os.environ.get("ICON_SOURCE", "greeny/SatisfactoryTools@master:www/assets/images/items")
WEBHOOK_URL = os.environ.get("WEBHOOK_URL", "").strip()  # leer = keine Benachrichtigungen; die Adresse ist geheim und wird nie ausgegeben
WEBHOOK_ART = os.environ.get("WEBHOOK_ART", "json").strip().lower()  # discord | ntfy | json
WACHE_INTERVAL = int(os.environ.get("WACHE_INTERVAL", "60"))
GEO_INTERVAL = int(os.environ.get("GEO_INTERVAL", "1800"))
LIVE_INTERVAL = int(os.environ.get("LIVE_INTERVAL", "30"))
TRAIN_INTERVAL = int(os.environ.get("TRAIN_INTERVAL", "10"))  # getTrains ist klein


def get(url, timeout=60):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return json.load(r)


def frm(endpoint):
    return get(f"{FRM}/{endpoint}")


def prom(query):
    q = urllib.parse.urlencode({"query": query})
    return get(f"{PROM}/api/v1/query?{q}", timeout=20)["data"]["result"]


def prom_bereich(query, start, ende, schritt):
    q = urllib.parse.urlencode({"query": query, "start": start, "end": ende, "step": schritt})
    return get(f"{PROM}/api/v1/query_range?{q}", timeout=60)["data"]["result"]


def m(v):
    """Zentimeter → Meter, auf 0,1 m gerundet."""
    return round(v / 100, 1)


def write(name, obj):
    tmp = f"{DATA}/.{name}"
    with open(tmp, "w") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, f"{DATA}/{name}")


def tier(name):
    for t in ("Mk.6", "Mk.5", "Mk.4", "Mk.3", "Mk.2", "Mk.1"):
        if t in name:
            return int(t[-1])
    return 1


def build_geo():
    factory = frm("getFactory")
    gens = frm("getGenerators")
    extr = frm("getExtractor")
    belts = frm("getBelts")
    cables = frm("getCables")
    try:
        rohre = frm("getPipes")
    except Exception:  # sehr alte FRM-Versionen
        rohre = []
    def optional(endpunkt):
        try:
            r = frm(endpunkt)
            return r if isinstance(r, list) else []
        except Exception:  # Endpunkt fehlt (ältere FRM-Version) oder das Spiel kennt es nicht
            return []
    drohnen_roh, lkw_roh, wege_roh = optional("getDroneStation"), optional("getTruckStation"), optional("getVehiclePaths")
    try:
        poles = frm("getPowerPoles")
    except Exception:  # ältere FRM-Versionen kennen den Endpunkt nicht
        poles = []
    nodes = frm("getResourceNode")
    hub = frm("getHUBTerminal")
    rails = frm("getTrainRails")
    stations = frm("getTrainStation")

    machines = []
    for f in factory:
        loc = f["location"]
        machines.append({
            "n": f["Name"], "r": f.get("Recipe", ""), "x": m(loc["x"]), "y": m(loc["y"]), "z": round(loc.get("z", 0) / 100), "rot": round(loc.get("rotation", 0)),
            "c": f.get("PowerInfo", {}).get("CircuitGroupID"),
            "out": [p["Name"] for p in f.get("production", [])],
            "in": [p["Name"] for p in f.get("ingredients", [])],
            "max": {p["Name"]: round(p.get("MaxProd", 0), 2) for p in f.get("production", [])},
            "inMax": {p["Name"]: round(p.get("MaxConsumed", 0), 2) for p in f.get("ingredients", [])},
        })
    generators = [{"n": g["Name"], "x": m(g["location"]["x"]), "y": m(g["location"]["y"]), "z": round(g["location"].get("z", 0) / 100),
                   "c": g.get("PowerInfo", {}).get("CircuitGroupID"), "cap": round(g.get("ProductionCapacity") or g.get("BaseProd") or 0, 1)}
                  for g in gens]
    extractors = [{"n": e["Name"], "r": e.get("Recipe", ""), "x": m(e["location"]["x"]), "y": m(e["location"]["y"]), "z": round(e["location"].get("z", 0) / 100),
                   "max": round(sum(p.get("MaxProd", 0) for p in e.get("production", [])), 1)} for e in extr]

    belt_lines = []
    for b in belts:
        pts = b.get("SplineData") or []
        flat, last = [], None
        for p in pts:
            q = (m(p["x"]), m(p["y"]))
            if q != last:
                flat += q
                last = q
        if len(flat) >= 4:
            belt_lines.append([tier(b.get("Name", "")), flat])
    # Rohrleitungen: Linienzug je Rohr mit der Flüssigkeit (leer, wenn nichts fließt); Förderung und Füllstand bleiben außen vor
    pipe_lines = []
    for r in rohre:
        flat, last = [], None
        for p in r.get("SplineData") or []:
            q = (m(p["x"]), m(p["y"]))
            if q != last:
                flat += q
                last = q
        if len(flat) >= 4:
            pipe_lines.append([r.get("Fluid") or "", flat])
    # Drohnen: Hafen mit dem Partner, den er anfliegt; Lastwagen und Autos: Fahrwege (Aufnahmen der Fahrer) und Haltestellen
    drohnen = [{"n": d.get("Name", ""), "x": m(d["location"]["x"]), "y": m(d["location"]["y"]), "p": d.get("PairedStation") or "",
                "s": d.get("DroneStatus", ""), "t": d.get("AvgRndTrip", "")} for d in drohnen_roh if d.get("location")]
    lkw = [{"n": d.get("Name", ""), "x": m(d["location"]["x"]), "y": m(d["location"]["y"])} for d in lkw_roh if d.get("location")]
    fahrwege = []
    for w in wege_roh:
        flat = [v for q in (w.get("PathPoints") or []) for v in (m(q["x"]), m(q["y"]))]
        if len(flat) >= 4:
            fahrwege.append(flat)
    rail_lines = []
    for r in rails:
        pts = r.get("SplineData") or []
        flat = [v for p in pts for v in (m(p["x"]), m(p["y"]))]
        if len(flat) >= 4:
            rail_lines.append(flat)
    bahnhoefe = [{"n": s.get("Name", ""), "x": m(s["location"]["x"]), "y": m(s["location"]["y"])} for s in stations if s.get("location")]
    # Masten: gestapelte Masten (gleiche Stelle, andere Höhe) nur einmal, mit der Summe ihrer Anschlüsse
    masten = {}
    for p in poles:
        loc = p.get("location") or {}
        if "x" not in loc:
            continue
        k = (m(loc["x"]), m(loc["y"]))
        e = masten.setdefault(k, [k[0], k[1], p.get("Name", ""), 0, 0])
        e[3] += p.get("Connections", 0)
        e[4] += p.get("MaxConnections", 0)
    cable_lines = []
    for c in cables:
        a, z = c.get("location0"), c.get("location1")
        if a and z:
            cable_lines.append([m(a["x"]), m(a["y"]), m(z["x"]), m(z["y"])])

    xs = [p["x"] for p in machines + generators + extractors] + [v for _, l in belt_lines for v in l[0::2]]
    ys = [p["y"] for p in machines + generators + extractors] + [v for _, l in belt_lines for v in l[1::2]]
    pad = 120
    xs, ys = xs or [0], ys or [0]  # frische Welt ohne Bauten: eine leere Karte statt Abbruch
    bounds = [min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad]
    near = lambda x, y: bounds[0] - 600 <= x <= bounds[2] + 600 and bounds[1] - 600 <= y <= bounds[3] + 600
    res = [{"t": n["Name"], "p": n.get("Purity", ""), "x": m(n["location"]["x"]), "y": m(n["location"]["y"]), "e": bool(n.get("Exploited"))}
           for n in nodes if n.get("NodeType", "Node") in ("Node", "Fracking Core", "Geyser") and near(m(n["location"]["x"]), m(n["location"]["y"]))]
    h = hub[0]["location"] if hub else None
    # Anzeigename → Klassenname des Spiels (für Icons, die nach Klassennamen benannt sind)
    klassen = {}
    for f in factory + extr + gens:
        klassen.setdefault(f["Name"], f.get("ClassName", ""))
        for p in f.get("production", []) + f.get("ingredients", []):
            klassen.setdefault(p["Name"], p.get("ClassName", ""))
        if f.get("Recipe") and f.get("RecipeClassName", "").startswith("Desc_"):
            klassen.setdefault(f["Recipe"], f["RecipeClassName"])
        for p in f.get("FuelInventory", []):
            klassen.setdefault(p["Name"], p.get("ClassName", ""))
    for n in nodes:
        klassen.setdefault(n["Name"], n.get("ClassName", ""))
    fuels = sorted({i["Name"] for g in gens for i in g.get("FuelInventory", [])} |
                   {g["Supplement"]["Name"] for g in gens if g.get("Supplement", {}).get("Name")})

    write("geo.json", {
        "stand": int(time.time()), "bounds": bounds,
        "machines": machines, "generators": generators, "extractors": extractors,
        "belts": belt_lines, "pipes": pipe_lines, "drohnen": drohnen, "lkw": lkw, "fahrwege": fahrwege, "cables": cable_lines, "masten": list(masten.values()), "nodes": res,
        "hub": {"x": m(h["x"]), "y": m(h["y"])} if h else None,
        "fuels": fuels, "rails": rail_lines, "stations": bahnhoefe, "klassen": {k: v for k, v in klassen.items() if v},
    })
    GEO.update(machines=machines, fuels=fuels)
    g = {"machines": machines, "generators": generators, "extractors": extractors, "nodes": res,
         "klassen": {k: v for k, v in klassen.items() if v}}
    try:
        hole_icons(g)
    except Exception as e:  # ohne Icons geht es auch
        print(f"Icons: {e}", flush=True)
    namen = set(icon_namen(g)) | {mm["r"] for mm in machines if mm["r"]}
    try:
        namen |= set(json.load(open(f"{DATA}/live.json")).get("products", {}))
    except (OSError, ValueError):
        pass
    uebersetze(namen)


GEO = {}  # letzte Geometrie für die Flussberechnung
NAMEN_LOCK = threading.Lock()
NAMEN_FEHLT = set()  # ohne Sprachverweis im Wiki – nicht bei jedem Durchlauf neu fragen


def wiki(sprache, **p):
    pfad = "" if sprache == "en" else f"/{sprache}"
    q = urllib.parse.urlencode({**p, "format": "json"})
    req = urllib.request.Request(f"https://satisfactory.fandom.com{pfad}/api.php?{q}",
                                 headers={"User-Agent": "werkplan/1.0 (Satisfactory factory map)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


ZIELWIKI = {}  # Seiten des Wikis in SPRACHE → ihre Sprachverweise (einmal je Prozess geladen)


def zielwiki():
    if not ZIELWIKI:
        weiter = {}
        while True:
            d = wiki(SPRACHE, action="query", generator="allpages", gapnamespace=0, gapfilterredir="nonredirects",
                     gaplimit="max", prop="langlinks", lllimit="max", **weiter)
            for p in d.get("query", {}).get("pages", {}).values():
                ZIELWIKI.setdefault(p["title"], set()).update((l["lang"], l["*"]) for l in p.get("langlinks", []))
            if "continue" not in d:
                break
            weiter = d["continue"]
            time.sleep(0.5)
    return ZIELWIKI


def uebersetze(namen):
    """Fehlende Übersetzungen aus dem Satisfactory-Wiki holen. Erst über den Sprachverweis der englischen Seite;
    fehlt der, über die Seite im Wiki der Zielsprache, die auf die englische Seite verweist oder dieselbe
    Seite in einer dritten Sprache verlinkt. Ohne Treffer bleibt der Name, wie er im Spiel heißt."""
    if SPRACHE in ("", "en", "off"):
        return
    pfad = f"{CACHE}/namen-{SPRACHE}.json"
    with NAMEN_LOCK:
        try:
            bekannt = json.load(open(pfad))
        except (OSError, ValueError):
            bekannt = {}
        offen = sorted(n for n in namen if n and n not in bekannt and n not in NAMEN_FEHLT)
        neu = 0
        for i in range(0, len(offen), 40):
            teil = offen[i:i + 40]
            d = wiki("en", action="query", titles="|".join(teil), prop="langlinks", lllimit="max", redirects=1).get("query", {})
            umweg = {x["from"]: x["to"] for x in d.get("normalized", []) + d.get("redirects", [])}
            seiten = {p["title"]: {(l["lang"], l["*"]) for l in p.get("langlinks", [])} for p in d.get("pages", {}).values()}
            for n in teil:
                t = n
                while t in umweg:
                    t = umweg[t]
                if schluessel(t) != schluessel(n):  # Weiterleitung auf etwas anderes (Geyser → Geothermal Generator)
                    NAMEN_FEHLT.add(n)
                    continue
                ll = seiten.get(t, set())
                ziel = next((x for lang, x in ll if lang == SPRACHE), "")
                if not ziel:
                    treffer = [z for z, v in zielwiki().items() if ("en", t) in v] or \
                              [z for z, v in zielwiki().items() if ll & v]
                    ziel = treffer[0] if len(treffer) == 1 else ""
                ziel = ziel.split("#")[0].strip()
                if ziel:  # auch gleichlautende (Rotor = Rotor): so weiß die Seite, dass es ein deutscher Name ist
                    bekannt[n] = ziel
                    neu += 1
                else:
                    NAMEN_FEHLT.add(n)
            time.sleep(0.5)
        if neu:
            tmp = f"{pfad}.tmp"
            with open(tmp, "w") as f:
                json.dump(bekannt, f, ensure_ascii=False, indent=0, sort_keys=True)
            os.replace(tmp, pfad)
            print(f"Namen ({SPRACHE}): {neu} neu, {len(bekannt)} bekannt", flush=True)


def schluessel(name):
    """Vergleichsform für Bild-Dateinamen und Namen aus dem Spiel: Präfixe/Suffixe der Spieldateien weg,
    nur Kleinbuchstaben und Ziffern, ohne End-s. „Iron Plate“, „Desc_IronPlate_C“ und
    „desc-ironplate-c_64.png“ ergeben alle „ironplate“."""
    n = os.path.splitext(name)[0] if name.lower().endswith((".png", ".webp")) else name
    n = re.sub(r"^(IconDesc|Icon|Desc|BP|Build)[-_]", "", n, flags=re.I)
    n = re.sub(r"([-_](\d+|C|new))+$", "", n, flags=re.I)
    n = re.sub(r"[^a-z0-9]", "", n.lower())
    return n[:-1] if n.endswith("s") and len(n) > 3 else n


def icon_namen(geo):
    n = set(geo.get("klassen", {}))
    for mm in geo["machines"]:
        n.add(mm["n"]); n.update(mm["out"]); n.update(mm["in"])
    n.update(g["n"] for g in geo["generators"])
    for e in geo["extractors"]:
        n.update((e["n"], e["r"]))
    n.update(x["t"] for x in geo["nodes"])
    return sorted(x for x in n if x)


ICON_FEHLT = set()  # im Wiki-Set nicht gefunden – nicht bei jedem Durchlauf neu suchen


def hole_icons(geo):
    """Fehlende Icons aus der Sammlung laden (je Bild einmal, danach aus dem Cache)."""
    if ICON_SOURCE == "off":
        return
    os.makedirs(ICON_DIR, exist_ok=True)
    repo, _, pfad = ICON_SOURCE.partition(":")
    repo, _, zweig = repo.partition("@")
    index_pfad = f"{ICON_DIR}/index.json"
    index = json.load(open(index_pfad)) if os.path.exists(index_pfad) else {}
    klassen = geo.get("klassen", {})
    offen = [n for n in icon_namen(geo) if n not in index and n not in ICON_FEHLT]
    if not offen:
        return
    baum = get(f"https://api.github.com/repos/{repo}/git/trees/{zweig or 'master'}?recursive=1")["tree"]
    dateien = {}
    for x in baum:
        if x["path"].startswith(pfad + "/") and x["path"].endswith("_64.png"):
            dateien.setdefault(schluessel(x["path"].rsplit("/", 1)[1]), x["path"])
    neu = 0
    for name in offen:
        quelle = dateien.get(schluessel(name)) or dateien.get(schluessel(klassen.get(name, "")))
        if not quelle:
            ICON_FEHLT.add(name)
            continue
        datei = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") + ".png"
        url = f"https://raw.githubusercontent.com/{repo}/{zweig or 'master'}/{urllib.parse.quote(quelle)}"
        with urllib.request.urlopen(url, timeout=30) as r, open(f"{ICON_DIR}/{datei}", "wb") as f:
            f.write(r.read())
        index[name] = datei
        neu += 1
    tmp = f"{ICON_DIR}/.index.json"
    with open(tmp, "w") as f:
        json.dump(index, f, ensure_ascii=False, sort_keys=True)
    os.replace(tmp, index_pfad)
    print(f"Icons: {neu} neu geladen, {len(index)} im Cache, ohne Bild: {', '.join(sorted(ICON_FEHLT)) or '–'}", flush=True)


def kette(eff, products):
    """Produktionsketten als Fluss: Zutat → Produkt (Menge pro Minute), dazu Kraftwerke und Überschuss.
    Jede Maschine trägt ihre Höchstmengen × aktuelle Auslastung bei. Mehrere Produkte eines Rezepts
    (z. B. Raffinerie: Plastic + Heavy Oil Residue) bekommen die Zutaten anteilig nach Menge."""
    links, maschinen_verbrauch = {}, {}
    for mm in GEO.get("machines", []):
        if not mm["r"] or not mm["out"]:
            continue
        e = eff.get(f'{mm["x"]:.1f},{mm["y"]:.1f}', 0) / 100
        if e <= 0:
            continue
        aus = {o: mm["max"].get(o, 0) * e for o in mm["out"]}
        gesamt = sum(aus.values()) or 1
        for i, rate in mm.get("inMax", {}).items():
            r = rate * e
            maschinen_verbrauch[i] = maschinen_verbrauch.get(i, 0) + r
            for o, menge in aus.items():
                links[(i, o)] = links.get((i, o), 0) + r * menge / gesamt
    fuels = set(GEO.get("fuels", []))
    for item, p in products.items():
        rest = p.get("cons", 0) - maschinen_verbrauch.get(item, 0)
        if item in fuels and rest > 0.5:
            links[(item, "Kraftwerke")] = rest
        ueber = p.get("prod", 0) - p.get("cons", 0)
        if ueber > 0.5:
            links[(item, "Lager und Überschuss")] = ueber
    return [[a, b, round(v, 1)] for (a, b), v in sorted(links.items()) if v >= 0.05]


def scalar(query, default=None):
    r = prom(query)
    return float(r[0]["value"][1]) if r else default


def build_live_frm():
    """Ohne Prometheus: dieselben Werte direkt aus FRM."""
    products = {p["Name"]: {"prod": round(p.get("CurrentProd", 0), 1), "cons": round(p.get("CurrentConsumed", 0), 1),
                            "cap": round(p.get("MaxProd", 0), 1)} for p in frm("getProdStats")}
    eff = {}
    for f in frm("getFactory") + frm("getExtractor"):
        k = f'{m(f["location"]["x"]):.1f},{m(f["location"]["y"]):.1f}'
        eff[k] = round(f.get("Productivity", 0), 1)
    circuits = {}
    for c in frm("getPower"):
        circuits[str(c.get("CircuitGroupID"))] = {
            "power_capacity": round(c.get("PowerCapacity", 0), 1), "power_consumed": round(c.get("PowerConsumed", 0), 1),
            "power_max_consumed": round(c.get("PowerMaxConsumed", 0), 1), "battery_percent": round(c.get("BatteryPercent", 0), 1),
            "battery_capacity": round(c.get("BatteryCapacity", 0), 1)}
    s = frm("getSessionInfo")
    s = s[0] if isinstance(s, list) else s
    players = sum(1 for p in frm("getPlayer") if p.get("Online"))
    write("live.json", {
        "sprache": SPRACHE,
        "stand": int(time.time()), "session": s.get("SessionName"), "running": True, "paused": bool(s.get("IsPaused")),
        "players": players, "tick": None, "tier": None, "playtime": s.get("TotalPlayDuration"), "lastPlayed": None,
        "sinkPoints": None, "products": products, "eff": eff, "kette": kette(eff, products),
        "circuits": {k: v for k, v in circuits.items() if v["power_capacity"] or v["power_max_consumed"]},
    })


def build_live():
    if not PROM:
        return build_live_frm()
    products = {}
    for metric, key in (("items_produced_per_min", "prod"), ("items_consumed_per_min", "cons"),
                        ("item_production_capacity_per_min", "cap")):
        for r in prom(f"sum by (item_name) ({metric})"):
            products.setdefault(r["metric"]["item_name"], {})[key] = round(float(r["value"][1]), 1)
    eff = {}
    for r in prom("machine_items_produced_pc"):
        k = f'{m(float(r["metric"]["x"])):.1f},{m(float(r["metric"]["y"])):.1f}'  # gleich wie toFixed(1) im Browser
        eff[k] = max(eff.get(k, 0), round(float(r["value"][1]), 1))
    circuits = {}
    for metric in ("power_capacity", "power_consumed", "power_max_consumed", "battery_percent", "battery_capacity"):
        for r in prom(metric):
            circuits.setdefault(r["metric"].get("circuit_id", "?"), {})[metric] = round(float(r["value"][1]), 1)
    write("live.json", {
        "sprache": SPRACHE,
        "stand": int(time.time()),
        "session": next((r["metric"].get("session_name") for r in prom("items_produced_per_min")[:1]), None),
        "running": scalar('satisfactory_game_running', 0) == 1,
        "paused": scalar('satisfactory_game_paused', 0) == 1,
        "players": int(scalar('satisfactory_players', 0)),
        "tick": scalar('satisfactory_tick_rate'),
        "tier": scalar('satisfactory_tech_tier'),
        "playtime": scalar('satisfactory_play_time_seconds'),
        "lastPlayed": scalar('max_over_time(timestamp(satisfactory_players > 0)[15d:5m])'),
        "sinkPoints": scalar('sum(resource_sink_total_points)'),
        "products": products, "eff": eff, "kette": kette(eff, products),
        "circuits": {k: v for k, v in circuits.items() if v.get("power_capacity", 0) or v.get("power_max_consumed", 0)},
    })


def build_trains():
    zuege = []
    for t in frm("getTrains"):
        loc = t.get("location") or {}
        if "x" not in loc:
            continue
        zuege.append({
            "id": t.get("ID") or t.get("Name"), "n": t.get("Name", "Zug"), "x": m(loc["x"]), "y": m(loc["y"]),
            "rot": round(loc.get("rotation", 0)), "v": round(abs(t.get("ForwardSpeed", 0) or 0)),
            "ziel": t.get("TrainStation", ""), "status": t.get("Status", ""), "entgleist": bool(t.get("Derailed")),
            "last": round(t.get("PayloadMass", 0) or 0), "lastMax": round(t.get("MaxPayloadMass", 0) or 0),
        })
    spieler = [{"n": p.get("Name", "?"), "x": m(p["location"]["x"]), "y": m(p["location"]["y"]), "rot": round(p["location"].get("rotation", 0)),
                "online": bool(p.get("Online")), "tot": bool(p.get("Dead"))} for p in frm("getPlayer") if p.get("location")]
    write("zuege.json", {"stand": int(time.time()), "zuege": zuege, "spieler": spieler})


ISC_PLAETZE = 48  # ein Industrial Storage Container: 48 Plätze – die Einheit, in der das Lager gezählt wird


def build_lager():
    kisten, summe, wo, stapel = [], {}, {}, {}
    for i, k in enumerate(k for k in frm("getStorageInv") if (k.get("location") or {}).get("x") is not None):
        inv = {}
        for s in k.get("Inventory", []):
            inv[s["Name"]] = inv.get(s["Name"], 0) + s["Amount"]
            if s.get("MaxAmount"):
                stapel[s["Name"]] = s["MaxAmount"]
        for n, a in inv.items():
            summe[n] = summe.get(n, 0) + a
            wo.setdefault(n, []).append(len(kisten))
        kisten.append({"n": k.get("Name", "?"), "x": m(k["location"]["x"]), "y": m(k["location"]["y"]),
                       "rot": round(k["location"].get("rotation", 0)), "slots": k.get("Slots", 0),
                       "belegt": k.get("SlotsUsed", 0), "inv": sorted(inv.items(), key=lambda t: -t[1])})
    # Kraftwerke: Brennstoff im Puffer, Energie je Einheit (MJ) und ob Wasser fehlt – ändert sich schneller als die Geometrie
    kraftwerke, brennwerte = [], {}
    for g in frm("getGenerators"):
        energie = {f["Name"]: f["Amount"] for f in g.get("AvailableFuel", [])}
        brennwerte.setdefault(g.get("Name", "?"), energie)
        brennstoff = next((f for f in g.get("FuelInventory", []) if f["Name"] in energie and f.get("Amount", 0) > 0), None)
        zusatz = g.get("Supplement") or {}
        kraftwerke.append({"n": g.get("Name", "?"), "x": m(g["location"]["x"]), "y": m(g["location"]["y"]),
                           "cap": round(g.get("ProductionCapacity", 0), 1),
                           "f": brennstoff["Name"] if brennstoff else "", "menge": round(brennstoff["Amount"], 1) if brennstoff else 0,
                           "e": energie.get(brennstoff["Name"]) if brennstoff else None,
                           "wasser": (zusatz.get("Amount", 0) > 0) if zusatz.get("Capacity") else None,
                           "wb": round(zusatz.get("MaxConsumed", 0), 2) if zusatz.get("Capacity") else 0})  # Kühlwasser pro Minute bei Volllast
    isc = lambda n, a: round(a / stapel[n] / ISC_PLAETZE, 3) if stapel.get(n) else None
    belegt = sum(k["belegt"] for k in kisten)
    plaetze = sum(k["slots"] for k in kisten)
    write("lager.json", {"stand": int(time.time()), "kisten": kisten, "kraftwerke": kraftwerke, "brennwerte": brennwerte,
                         "isc": {"plaetze": ISC_PLAETZE, "belegt": round(belegt / ISC_PLAETZE, 2),
                                 "gesamt": round(plaetze / ISC_PLAETZE, 2)},
                         # [Name, Menge, Kisten, Menge in Industrial Storage Containern] – größter Platzbedarf zuerst
                         "summe": sorted(([n, a, wo[n], isc(n, a)] for n, a in summe.items()),
                                         key=lambda t: -(t[3] if t[3] is not None else t[1] / 1e6))})
    uebersetze(set(summe) | {k["n"] for k in kisten} | {f for e in brennwerte.values() for f in e})


def build_ziele():
    """Was als Nächstes ansteht: die laufende Phase des Weltraumaufzugs und die kaufbaren Meilensteine.
    Für Teile, deren Rezept noch gesperrt ist, steht dabei, welcher Meilenstein es freischaltet."""
    plaene = frm("getSchematics")
    freischalter = {}  # Gegenstand → Meilenstein, der sein Standardrezept bringt
    for sch in plaene:
        if sch.get("Type") != "Milestone":
            continue
        for rez in sch.get("Recipes", []):
            for p in rez.get("Products", []):
                freischalter.setdefault(p.get("Name"), sch)
    kosten = lambda liste: [[c["Name"], c.get("TotalCost", c.get("Amount", 0)), c.get("RemainingCost", c.get("Amount", 0))]
                            for c in liste]
    aufzug = None
    for a in frm("getSpaceElevator")[:1]:
        if a.get("FullyUpgraded"):
            aufzug = {"fertig": True}
            continue
        aufzug = {"name": a.get("Name", "Space Elevator"), "teile": kosten(a.get("CurrentPhase", [])), "bereit": bool(a.get("UpgradeReady"))}
    offen = [sch for sch in plaene if sch.get("Type") == "Milestone" and not sch.get("Purchased") and not sch.get("Locked")]
    meilensteine = [{"n": sch["Name"], "stufe": sch.get("TechTier"), "kosten": kosten(sch.get("Cost", [])),
                     "bringt": [r["Name"] for r in sch.get("Recipes", [])]} for sch in offen]
    meilensteine.sort(key=lambda x: (x["stufe"] or 0, x["n"]))
    gebraucht = {c[0] for m in meilensteine for c in m["kosten"]} | {t[0] for t in (aufzug or {}).get("teile", [])}
    gesperrt = {n: freischalter[n]["Name"] for n in gebraucht if n in freischalter and not freischalter[n].get("Purchased")}
    phase = sorted({sch.get("TechTier") for sch in plaene if sch.get("Type") == "Milestone" and sch.get("LockedPhase")})
    write("ziele.json", {"stand": int(time.time()), "aufzug": aufzug, "meilensteine": meilensteine, "gesperrt": gesperrt,
                         "nach_aufzug": {"stufen": phase, "anzahl": sum(1 for sch in plaene if sch.get("Type") == "Milestone" and sch.get("LockedPhase"))}})
    uebersetze({m["n"] for m in meilensteine} | gebraucht | set(gesperrt.values()) | ({aufzug["name"]} if aufzug and aufzug.get("name") else set()))


# Maschinentypen, die Rezepte herstellen (Klassenname → Anzeigename). Was die Fabrik schon gebaut hat, kommt zusätzlich über geo.klassen.
MASCHINEN = {
    "Build_SmelterMk1_C": "Smelter", "Build_FoundryMk1_C": "Foundry", "Build_ConstructorMk1_C": "Constructor",
    "Build_AssemblerMk1_C": "Assembler", "Build_ManufacturerMk1_C": "Manufacturer", "Build_OilRefinery_C": "Refinery",
    "Build_Packager_C": "Packager", "Build_Blender_C": "Blender", "Build_Converter_C": "Converter",
    "Build_HadronCollider_C": "Particle Accelerator", "Build_QuantumEncoder_C": "Quantum Encoder",
}


def build_rezepte():
    """Alle Rezepte, die eine Fabrikmaschine herstellt (kein Baumenü, keine Werkbank, kein FICSMAS), mit Mengen pro Minute
    bei 100 % Takt. Gesperrte Rezepte nennen den Plan, der sie freischaltet. Das braucht der Planer im Browser,
    um rückwärts zu rechnen (Was brauche ich für …?)."""
    rezepte = frm("getRecipes")
    schalter = {}  # Rezeptname → Plan, der es freischaltet (Meilenstein, M.A.M., Alternativrezept)
    for sch in frm("getSchematics"):
        for r in sch.get("Recipes", []):
            n = r.get("Name") if isinstance(r, dict) else r
            if n and n != "N/A":
                schalter.setdefault(n, sch)
    aus = []
    for r in rezepte:
        maschine = next((p for p in r.get("ProducedIn", []) if p.startswith("Build_")), None)
        if not maschine or r.get("Events") or r.get("Category") == "FICSMAS":
            continue
        dauer = r.get("FactoryDuration") or 0
        if dauer <= 0:
            continue
        rate = lambda l: [[x["Name"], round(x.get("FactoryRate", 0), 4)] for x in l]
        e = {"n": r["Name"], "m": MASCHINEN.get(maschine, maschine), "mk": maschine,
             "k": r.get("Category", ""), "alt": r["Name"].startswith("Alternate"), "frei": bool(r.get("Unlocked")),
             "in": rate(r.get("Ingredients", [])), "out": rate(r.get("Products", []))}
        if not e["frei"] and r["Name"] in schalter:
            s = schalter[r["Name"]]
            e["von"] = {"n": s.get("Name", ""), "t": s.get("Type", ""), "stufe": s.get("TechTier")}
        aus.append(e)
    write("rezepte.json", {"stand": int(time.time()), "rezepte": aus})
    namen = {x[0] for e in aus for x in e["in"] + e["out"]} | {e["m"] for e in aus} | {e["von"]["n"] for e in aus if e.get("von")}
    uebersetze(namen)


VERLAUF = f"{CACHE}/verlauf.json"


def lies_verlauf():
    try:
        with open(VERLAUF) as f:
            return json.load(f).get("punkte", [])
    except (OSError, ValueError):
        return []


def schreib_verlauf(punkte):
    grenze = time.time() - VERLAUF_STUNDEN * 3600
    punkte = sorted((p for p in punkte if p["t"] >= grenze), key=lambda p: p["t"])
    tmp = f"{VERLAUF}.neu"
    with open(tmp, "w") as f:
        json.dump({"intervall": VERLAUF_INTERVAL, "stunden": VERLAUF_STUNDEN, "punkte": punkte}, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, VERLAUF)
    return punkte


def messpunkt(live, lager):
    """Ein Punkt: Strom [Verbrauch, Leistung, Spitze] in MW, Produktion je Gegenstand, Brennstoff je Kraftwerksart."""
    c = live.get("circuits", {}).values()
    punkt = {
        "t": int(live.get("stand") or time.time()),
        "s": [round(sum(x.get(k, 0) for x in c), 1) for k in ("power_consumed", "power_capacity", "power_max_consumed")],
        "w": {n: p["prod"] for n, p in live.get("products", {}).items() if p.get("prod", 0) >= 0.05},
    }
    if lager and lager.get("kraftwerke"):
        vorrat = {}
        for k in lager["kraftwerke"]:
            vorrat[k["n"]] = round(vorrat.get(k["n"], 0) + (k.get("menge") or 0), 1)
        punkt["b"] = vorrat
    return punkt


def nachholen(punkte):
    """Mit Prometheus: Lücken der letzten Stunden mit Strom und Produktion füllen (ohne Pausen)."""
    ende = int(time.time())
    start = ende - VERLAUF_STUNDEN * 3600
    schritt = VERLAUF_INTERVAL
    werte = lambda r: {int(float(t)): float(v) for t, v in r["values"]}
    pause = {}
    for r in prom_bereich("satisfactory_game_paused", start, ende, schritt):
        pause.update(werte(r))
    strom = []
    for metrik in ("power_consumed", "power_capacity", "power_max_consumed"):
        r = prom_bereich(f"sum({metrik})", start, ende, schritt)
        strom.append(werte(r[0]) if r else {})
    waren = {}
    for r in prom_bereich("sum by (item_name) (items_produced_per_min)", start, ende, schritt):
        for t, v in werte(r).items():
            if v >= 0.05:
                waren.setdefault(t, {})[r["metric"]["item_name"]] = round(v, 1)
    belegt = [p["t"] for p in punkte]
    neu = 0
    for t in sorted(strom[0]):
        if pause.get(t, 0) == 1 or any(abs(t - b) < schritt / 2 for b in belegt):
            continue
        punkte.append({"t": t, "s": [round(strom[i].get(t, 0), 1) for i in range(3)], "w": waren.get(t, {}), "nachgeholt": 1})
        neu += 1
    print(f"verlauf: {neu} Punkte aus Prometheus nachgeholt", flush=True)
    return punkte


def build_verlauf():
    try:
        with open(f"{DATA}/live.json") as f:
            live = json.load(f)
    except (OSError, ValueError):
        return  # live.json kommt gleich
    try:
        with open(f"{DATA}/lager.json") as f:
            lager = json.load(f)
    except (OSError, ValueError):
        lager = None
    punkte = lies_verlauf()
    if PROM and not getattr(build_verlauf, "nachgeholt", False):
        build_verlauf.nachgeholt = True
        try:
            punkte = nachholen(punkte)
        except Exception as e:
            print(f"verlauf: Prometheus nicht erreichbar ({e})", flush=True)
    # Nur aufzeichnen, solange das Spiel läuft; pausiert ändern sich die Werte nicht
    if live.get("running") and not live.get("paused") and (not punkte or live.get("stand", 0) - punkte[-1]["t"] >= VERLAUF_INTERVAL / 2):
        punkte.append(messpunkt(live, lager))
    schreib_verlauf(punkte)


# ---------------------------------------------------------------- Wächter: Benachrichtigung bei Stromausfall, Sicherung, leeren Kraftwerken, fehlendem Wasser
# Gemeldet wird nur beim Wechsel (Beginn und Ende einer Störung), nicht bei jeder Abfrage. Die Regeln sind reine Funktionen und lassen sich ohne Spiel testen.
ENTPRELLEN = {"sicherung": 1, "ausfall": 2, "leer": 3, "wasser": 3, "entgleist": 1, "zug": 10, "lager": 3, "engpass": 60}  # so viele Abfragen in Folge, bis eine Störung gilt (und ebenso, bis sie als behoben gilt)
HANDBETRIEB = {"Biomass Burner"}  # werden von Hand befüllt und sind oft leer: kein Alarm


def messung(kreise, kraftwerke, pausiert):
    """Aus den FRM-Antworten getPower und getGenerators die Störungen dieses Augenblicks: {Schlüssel: Anzahl}. Wird pausiert, gibt es keine."""
    if pausiert:
        return None
    st = {}
    for c in kreise:
        kid = str(c.get("CircuitGroupID"))
        if c.get("FuseTriggered"):
            st[f"sicherung:{kid}"] = 1
        if c.get("PowerMaxConsumed", 0) > 0 and c.get("PowerCapacity", 0) <= 0:
            st[f"ausfall:{kid}"] = 1
    for g in kraftwerke:
        name = g.get("Name", "?")
        if name in HANDBETRIEB or g.get("IsPaused"):
            continue
        brennbar = {f["Name"] for f in g.get("AvailableFuel", [])}
        if brennbar and not any(f.get("Amount", 0) > 0 and f["Name"] in brennbar for f in g.get("FuelInventory", [])):
            st[f"leer:{name}"] = st.get(f"leer:{name}", 0) + 1
        zusatz = g.get("Supplement") or {}
        if zusatz.get("Capacity") and zusatz.get("Amount", 0) <= 0:
            st[f"wasser:{name}"] = st.get(f"wasser:{name}", 0) + 1
    return st


LAGER_VOLL = 95   # Prozent der Industrial Storage Container, ab denen das Lager als voll gilt


def messung_dazu(zuege, lager, produkte):
    """Weitere Störungen aus den fertigen Dateien (zuege.json, lager.json, live.json), ohne den Spielserver noch einmal zu fragen:
    entgleiste oder stehende Züge, ein fast volles Lager und ein Engpass (es wird mehr verbraucht als hergestellt). {Schlüssel: Wert}."""
    st = {}
    for z in (zuege or {}).get("zuege", []):
        name = f"{z.get('ziel') or '?'} ({str(z.get('id', ''))[-4:]})"
        if z.get("entgleist"):
            st[f"entgleist:{name}"] = 1
        elif z.get("status") == "Self-Driving" and z.get("v", 0) < 1:
            st[f"zug:{name}"] = 1       # fährt laut Fahrplan, steht aber (Be- und Entladen dauert nur Minuten)
    isc = (lager or {}).get("isc") or {}
    if isc.get("gesamt"):
        prozent = round(isc.get("belegt", 0) / isc["gesamt"] * 100)
        if prozent >= LAGER_VOLL:
            st["lager:ISC"] = prozent
    for item, p in (produkte or {}).items():
        if p.get("cons", 0) > 0.5 and p.get("prod", 0) < p["cons"] - max(1, 0.1 * p["cons"]):
            st[f"engpass:{item}"] = 1
    return st


TEXTE = {
    "de": {"sicherung": ("Sicherung ausgelöst", "Stromkreis {n}: Die Sicherung ist durchgebrannt."),
           "ausfall": ("Stromausfall", "Stromkreis {n}: Es kommt kein Strom mehr an."),
           "leer": ("Kraftwerke ohne Brennstoff", "{n}: {z} ohne Brennstoff."),
           "wasser": ("Kühlwasser fehlt", "{n}: Bei {z} fehlt das Kühlwasser."),
           "entgleist": ("Zug entgleist", "Zug nach {n} ist entgleist."),
           "zug": ("Zug steht", "Zug nach {n} steht seit über 10 Minuten still."),
           "lager": ("Lager fast voll", "Die Industrial Storage Container sind zu {z} % belegt."),
           "engpass": ("Engpass seit über einer Stunde", "{n}: Es wird seit über einer Stunde mehr verbraucht als hergestellt."),
           "wieder": "Wieder in Ordnung: {t}", "pausiert": ""},
    "en": {"sicherung": ("Fuse triggered", "Circuit {n}: the fuse has blown."),
           "ausfall": ("Power outage", "Circuit {n}: no power is arriving."),
           "leer": ("Power plants out of fuel", "{n}: {z} out of fuel."),
           "wasser": ("Cooling water missing", "{n}: cooling water is missing at {z}."),
           "entgleist": ("Train derailed", "The train to {n} has derailed."),
           "zug": ("Train stopped", "The train to {n} has been standing still for over 10 minutes."),
           "lager": ("Storage almost full", "Industrial Storage Containers are {z} % full."),
           "engpass": ("Shortage for over an hour", "{n}: more has been consumed than produced for over an hour."),
           "wieder": "Back to normal: {t}", "pausiert": ""},
}


def text_zu(schluessel, anzahl, wieder=False, sprache=None):
    sprache = sprache or SPRACHE
    t = TEXTE["de"] if sprache == "de" else TEXTE["en"]
    art, name = schluessel.split(":", 1)
    titel, satz = t[art]
    z = anzahl if art in ("leer", "wasser", "lager") else 1
    if art == "lager":
        return (t["wieder"].format(t=titel), "Industrial Storage Container") if wieder else (titel, satz.format(n=name, z=z))
    zahl = f"{z} Kraftwerk{'en' if z != 1 else ''}" if art == "wasser" else f"{z} Kraftwerk{'e' if z != 1 else ''}" if sprache == "de" else f"{z} plant{'s' if z != 1 else ''}"
    if wieder:
        return t["wieder"].format(t=titel), (f"Stromkreis {name}" if art in ("sicherung", "ausfall") else name) if sprache == "de" else (f"Circuit {name}" if art in ("sicherung", "ausfall") else name)
    return titel, satz.format(n=name, z=zahl)


def pruefe(zustand, st, sprache=None):
    """Aus dem alten Zustand und der Messung der Störungen den neuen Zustand und die Meldungen [(Titel, Text)] machen.
    zustand = {"aktiv": {Schlüssel: Anzahl}, "reihe": {Schlüssel: Abfragen in Folge (+ gestört, − in Ordnung)}}. st = None: pausiert, nichts ändert sich."""
    zustand = {**(zustand or {}), "aktiv": dict((zustand or {}).get("aktiv", {})), "reihe": dict((zustand or {}).get("reihe", {}))}
    if st is None:
        return zustand, []
    meldungen = []
    for k in sorted(set(st) | set(zustand["aktiv"]) | set(zustand["reihe"])):
        n = zustand["reihe"].get(k, 0)
        n = max(n, 0) + 1 if k in st else min(n, 0) - 1
        grenze = ENTPRELLEN[k.split(":")[0]]
        if k in st and n >= grenze and k not in zustand["aktiv"]:
            zustand["aktiv"][k] = st[k]
            meldungen.append(text_zu(k, st[k], False, sprache))
        elif k not in st and -n >= grenze and k in zustand["aktiv"]:
            meldungen.append(text_zu(k, zustand["aktiv"].pop(k), True, sprache))
        if k in zustand["aktiv"]:
            if k in st:
                zustand["aktiv"][k] = st[k]
            zustand["reihe"][k] = max(-grenze, min(grenze, n))
        elif k in st:
            zustand["reihe"][k] = n      # steigt, bis die Störung lange genug da war
        else:
            zustand["reihe"].pop(k, None)  # war nie gemeldet und ist wieder weg
    return zustand, meldungen


def nach_pause(zustand, pausiert, sprache=None):
    """Läuft das Spiel nach einer Pause wieder, kommt eine einzige Meldung, falls dann noch Störungen offen sind
    (sie wurden vorher gemeldet, aber wer weg war, will wissen, wie es jetzt steht). Der Zustand merkt sich die Pause."""
    zustand = dict(zustand or {})
    war = bool(zustand.get("pause"))
    zustand["pause"] = bool(pausiert)
    offen = len(zustand.get("aktiv", {}))
    if not war or pausiert or not offen:
        return zustand, []
    de = (sprache or SPRACHE) == "de"
    if de:
        return zustand, [("Das Spiel läuft wieder", f"{offen} Störung{'en' if offen != 1 else ''} noch offen.")]
    return zustand, [("The game is running again", f"{offen} fault{'s' if offen != 1 else ''} still open.")]


def webhook_koerper(art, titel, text):
    """Daten und Kopfzeilen für den Webhook: discord, ntfy oder allgemeines JSON (Home Assistant, eigene Dienste)."""
    if art == "ntfy":
        return text.encode(), {"Title": titel.encode("utf-8").decode("latin-1"), "Content-Type": "text/plain; charset=utf-8"}
    if art == "discord":
        return json.dumps({"content": f"**{titel}**\n{text}"}).encode(), {"Content-Type": "application/json"}
    return json.dumps({"title": titel, "message": text, "source": "werkplan"}).encode(), {"Content-Type": "application/json"}


def sende(titel, text, url=None, art=None):
    """Ein Webhook-Aufruf, bei 429 und Netzwerkfehlern mit Wartezeit wiederholt. Die Adresse steht nie in Ausgaben."""
    url, art = url or WEBHOOK_URL, art or WEBHOOK_ART
    daten, kopf = webhook_koerper(art, titel, text)
    for versuch in range(4):
        try:
            req = urllib.request.Request(url, data=daten, headers={**kopf, "User-Agent": "werkplan"}, method="POST")
            with urllib.request.urlopen(req, timeout=15):
                return True
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                print(f"wache: Webhook antwortet mit {e.code}", flush=True)
                return False
            warte = float(e.headers.get("Retry-After") or 0) if e.code == 429 else 0
        except Exception as e:
            print(f"wache: Webhook nicht erreichbar ({type(e).__name__})", flush=True)
            warte = 0
        time.sleep(min(warte or 2 ** (versuch + 1), 30))
    return False


def lies_datei(name):
    try:
        with open(f"{DATA}/{name}") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def lies_wache():
    try:
        with open(f"{CACHE}/wache.json") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def build_wache():
    if not WEBHOOK_URL and not lies_push():
        return  # niemand zu benachrichtigen: den Spielserver nicht fragen
    s = frm("getSessionInfo")
    s = s[0] if isinstance(s, list) else s
    pausiert = bool(s.get("IsPaused"))
    st = messung(frm("getPower"), frm("getGenerators"), pausiert)
    if st is not None:
        st.update(messung_dazu(lies_datei("zuege.json"), lies_datei("lager.json"), (lies_datei("live.json") or {}).get("products")))
    zustand, meldungen = pruefe(lies_wache(), st)
    zustand, mehr = nach_pause(zustand, pausiert)
    meldungen += mehr
    for titel, text in meldungen:
        if WEBHOOK_URL:
            threading.Thread(target=sende, args=(titel, text), daemon=True).start()  # ein toter Webhook hält die Abfrage nicht auf
        threading.Thread(target=melde, args=(titel, text), daemon=True).start()
    if meldungen or zustand != lies_wache():
        tmp = f"{CACHE}/.wache.json"
        with open(tmp, "w") as f:
            json.dump(zustand, f)
        os.replace(tmp, f"{CACHE}/wache.json")  # überlebt einen Neustart: sonst käme mitten in einer Störung alles noch einmal


# ---------------------------------------------------------------- Browser-Benachrichtigungen (Web Push)
# Das Spiel schickt der Push-Dienst des Browsers (Google, Mozilla, Apple, Microsoft) ein leeres Signal; der Service Worker holt dann
# meldungen.json und zeigt die Meldung. So braucht es keine Verschlüsselung der Nutzdaten, nur die Signatur der Absender-Kennung (VAPID, ES256).
# P-256 ist hier selbst gerechnet, weil die Standardbibliothek keine elliptischen Kurven kennt; die Probe vergleicht mit Node.js.
P256 = dict(p=0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF, n=0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551,
            b=0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B,
            gx=0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296, gy=0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5)


def _pt_add(a, b):
    """Addition auf der Kurve (affine Koordinaten, None = unendlich fern)."""
    p = P256["p"]
    if a is None: return b
    if b is None: return a
    (x1, y1), (x2, y2) = a, b
    if x1 == x2:
        if (y1 + y2) % p == 0: return None
        l = (3 * x1 * x1 - 3) * pow(2 * y1, -1, p) % p
    else:
        l = (y2 - y1) * pow(x2 - x1, -1, p) % p
    x3 = (l * l - x1 - x2) % p
    return x3, (l * (x1 - x3) - y1) % p


def _pt_mul(k, pt):
    r = None
    while k:
        if k & 1: r = _pt_add(r, pt)
        pt = _pt_add(pt, pt); k >>= 1
    return r


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def ec_schluessel():
    d = secrets.randbelow(P256["n"] - 1) + 1
    return d, _pt_mul(d, (P256["gx"], P256["gy"]))


def ec_signiere(d, nachricht):
    """ECDSA P-256 mit SHA-256, Ergebnis r‖s zu je 32 Byte (Form für JWT/ES256)."""
    n = P256["n"]; z = int.from_bytes(hashlib.sha256(nachricht).digest(), "big")
    while True:
        k = secrets.randbelow(n - 1) + 1
        r = _pt_mul(k, (P256["gx"], P256["gy"]))[0] % n
        sg = pow(k, -1, n) * (z + r * d) % n
        if r and sg: return r.to_bytes(32, "big") + sg.to_bytes(32, "big")


def pub_bytes(pt):
    return b"\x04" + pt[0].to_bytes(32, "big") + pt[1].to_bytes(32, "big")


VAPID_LOCK = threading.Lock()
VAPID_PAAR = None  # (d, Punkt): einmal gelesen oder erzeugt, danach aus dem Speicher (die Punktrechnung in Python ist langsam)


def vapid_schluessel():
    """Absender-Schlüsselpaar: wird einmal erzeugt und in /cache aufbewahrt (der private Teil wird nie ausgegeben)."""
    global VAPID_PAAR
    with VAPID_LOCK:  # sonst könnten zwei Aufrufe beim ersten Start verschiedene Schlüssel erzeugen
        if VAPID_PAAR:
            return VAPID_PAAR
        pfad = f"{CACHE}/vapid.json"
        try:
            with open(pfad) as f: d = int(json.load(f)["d"], 16)
            VAPID_PAAR = (d, _pt_mul(d, (P256["gx"], P256["gy"])))
        except (OSError, ValueError, KeyError):
            d, pt = ec_schluessel()
            os.makedirs(CACHE, exist_ok=True)
            fd = os.open(pfad, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f: json.dump({"d": f"{d:064x}"}, f)
            VAPID_PAAR = (d, pt)
        return VAPID_PAAR


def vapid_kopf(endpoint, absender, schluessel=None, jetzt=None):
    """Kopfzeile Authorization für einen Push-Aufruf. aud = Herkunft des Push-Dienstes, sub = Adresse dieser Seite, Gültigkeit 12 Stunden."""
    d, pt = schluessel or vapid_schluessel()
    u = urllib.parse.urlparse(endpoint)
    kopf = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    inhalt = b64u(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(jetzt or time.time()) + 12 * 3600, "sub": absender}, separators=(",", ":")).encode())
    sig = ec_signiere(d, f"{kopf}.{inhalt}".encode())
    return f"vapid t={kopf}.{inhalt}.{b64u(sig)}, k={b64u(pub_bytes(pt))}"


# Nur die Push-Dienste der Browser: sonst könnte jeder, der die Seite erreicht, den Sammler beliebige Adressen im Netz aufrufen lassen
PUSH_HOSTS = ["fcm.googleapis.com", ".push.services.mozilla.com", "web.push.apple.com", ".push.apple.com", ".notify.windows.com"]
PUSH_MAX = 20
push_lock = threading.Lock()


def push_erlaubt(endpoint):
    try:
        u = urllib.parse.urlparse(endpoint if isinstance(endpoint, str) else "")
        h, port = (u.hostname or "").lower(), u.port  # u.port wirft bei kaputter Portangabe
    except ValueError:
        return False
    return u.scheme == "https" and not port and not u.username and any(h == x or (x.startswith(".") and h.endswith(x)) for x in PUSH_HOSTS)


def lies_push():
    try:
        with open(f"{CACHE}/push.json") as f: return json.load(f)
    except (OSError, ValueError): return []


def schreibe_push(liste):
    tmp = f"{CACHE}/.push.json"
    with open(tmp, "w") as f: json.dump(liste, f)
    os.replace(tmp, f"{CACHE}/push.json")


def push_id(endpoint):
    return hashlib.sha256(endpoint.encode()).hexdigest()[:16]


def push_anmelden(daten):
    """Eine Anmeldung des Browsers speichern. Gibt True zurück, wenn sie gültig war."""
    ep, herkunft = daten.get("endpoint"), daten.get("origin")
    if not push_erlaubt(ep) or not (isinstance(herkunft, str) and urllib.parse.urlparse(herkunft).scheme == "https"):
        return False
    with push_lock:
        liste = [x for x in lies_push() if x["endpoint"] != ep]
        liste.append({"endpoint": ep, "origin": herkunft[:200]})
        schreibe_push(liste[-PUSH_MAX:])
    return True


def push_abmelden(endpoint):
    with push_lock:
        schreibe_push([x for x in lies_push() if x["endpoint"] != endpoint])


class _KeineUmleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None  # die Kennung geht nur an den Push-Dienst aus der Liste, nie an eine Weiterleitung


OHNE_UMLEITUNG = urllib.request.build_opener(_KeineUmleitung)


def push_senden(abo, urgency="high"):
    """Leeres Push-Signal an eine Anmeldung. Gibt zurück: True (angekommen), False (Fehler), None (Anmeldung ist abgelaufen)."""
    try:
        req = urllib.request.Request(abo["endpoint"], data=b"", method="POST", headers={
            "Authorization": vapid_kopf(abo["endpoint"], abo["origin"]), "TTL": "3600", "Urgency": urgency, "Content-Length": "0"})
        with OHNE_UMLEITUNG.open(req, timeout=15):
            return True
    except urllib.error.HTTPError as e:
        return None if e.code in (404, 410) else False
    except Exception:
        return False


TEST_ZULETZT = {}
TEXTE_TEST = {"de": "Testnachricht: So melden sich Störungen.", "en": "Test message: this is how faults will appear."}
MELDUNGEN = []  # zuletzt gemeldet: [{"id","t","titel","text","fuer"}], der Service Worker holt sie nach dem Signal


MELDE_LOCK = threading.Lock()  # mehrere Meldungen gleichzeitig (je eigener Thread) dürfen meldungen.json nicht gegeneinander überschreiben


def melde(titel, text, nur=None):
    """Eine Meldung merken (meldungen.json) und alle Anmeldungen anstoßen; `nur` = nur diese Anmeldung (Testnachricht)."""
    eintrag = {"id": secrets.token_hex(6), "t": int(time.time()), "titel": titel, "text": text}
    if nur: eintrag["fuer"] = push_id(nur["endpoint"])
    with MELDE_LOCK:
        MELDUNGEN.append(eintrag); del MELDUNGEN[:-20]
        write("meldungen.json", MELDUNGEN)
    for abo in [nur] if nur else lies_push():
        if push_senden(abo) is None: push_abmelden(abo["endpoint"])  # Browser hat die Anmeldung zurückgezogen


def loop(fn, interval, name):
    while True:
        try:
            fn()
        except Exception as e:  # weiterlaufen, alte Datei bleibt stehen
            print(f"{name}: {e}", flush=True)
            time.sleep(min(interval, 120))
            continue
        time.sleep(interval)


class Handler(SimpleHTTPRequestHandler):
    timeout = 20  # hängende oder absichtlich langsame Verbindungen geben ihren Thread wieder frei

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=SITE, **kw)

    def translate_path(self, path):
        p = urllib.parse.urlparse(path).path
        if p in ("/geo.json", "/live.json", "/zuege.json", "/lager.json", "/ziele.json", "/rezepte.json", "/meldungen.json"):
            return f"{DATA}{p}"
        if p == "/verlauf.json":
            return VERLAUF
        if p.startswith("/karte/"):  # Spielkarte aus der eigenen Installation (werkzeuge/spiel-icons), nur im Cache
            return os.path.join(CACHE, "karte", os.path.basename(p))
        if p.startswith("/icons/") and p != "/icons/index.json":
            eigen = super().translate_path(path)  # eigene Bilder in site/icons haben Vorrang
            if os.path.exists(eigen):
                return eigen
            return os.path.join(ICON_DIR, os.path.basename(p))
        return super().translate_path(path)

    def do_GET(self):
        p = urllib.parse.urlparse(self.path).path
        if p == "/icons/index.json":  # Cache und eigene Bilder zusammen (eigene gewinnen)
            return self.json_aus(f"{ICON_DIR}/index.json", f"{SITE}/icons/index.json")
        if p == "/push/schluessel":
            return self.antwort(200, {"key": b64u(pub_bytes(vapid_schluessel()[1]))})
        if p == "/namen.json":
            return self.json_aus(f"{CACHE}/namen-{SPRACHE}.json")
        return super().do_GET()

    def antwort(self, code, obj=None):
        body = json.dumps(obj if obj is not None else {}).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        """Anmeldung für Browser-Benachrichtigungen. Kleine Körper, nur diese vier Wege."""
        p = urllib.parse.urlparse(self.path).path
        # Nur die eigene Seite darf anmelden: ein fremdes Skript im Browser des Nutzers soll weder Anmeldungen verdrängen noch Tests auslösen.
        # JSON als Inhaltstyp erzwingt bei fremden Seiten eine Vorabfrage, die dieser Server nicht beantwortet.
        herkunft = self.headers.get("Origin")
        if (herkunft and urllib.parse.urlparse(herkunft).netloc not in (self.headers.get("Host"), self.headers.get("X-Forwarded-Host"))) or \
                not (self.headers.get("Content-Type") or "").startswith("application/json"):
            self.close_connection = True
            return self.antwort(403)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if not 0 < n <= 4096:
                self.close_connection = True  # den Körper nicht lesen: danach wäre die Verbindung nicht mehr sauber
                return self.antwort(400)
            daten = json.loads(self.rfile.read(n))
        except (ValueError, OSError):
            return self.antwort(400)
        if not isinstance(daten, dict) or p not in ("/push/anmelden", "/push/abmelden", "/push/test"):
            return self.antwort(404)
        ep = daten.get("endpoint")
        if p == "/push/anmelden":
            return self.antwort(200 if push_anmelden(daten) else 400)
        if not push_erlaubt(ep):
            return self.antwort(400)
        if p == "/push/abmelden":
            push_abmelden(ep)
            return self.antwort(200)
        abo = next((x for x in lies_push() if x["endpoint"] == ep), None)  # Test nur an die, die ihn verlangt hat und angemeldet ist
        jetzt = time.time()
        if not abo or jetzt - TEST_ZULETZT.get(ep, 0) < 10:
            return self.antwort(429 if abo else 404)
        TEST_ZULETZT[ep] = jetzt
        threading.Thread(target=melde, args=(TEXTE_TEST[SPRACHE if SPRACHE == "de" else "en"], "", abo), daemon=True).start()
        return self.antwort(200)

    def json_aus(self, *pfade):
        index = {}
        for pfad in pfade:
            try:
                index.update(json.load(open(pfad)))
            except (OSError, ValueError):
                pass
        body = json.dumps(index, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                         "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Werkplan: FRM {FRM}, Werte aus {'Prometheus ' + PROM if PROM else 'FRM'}, Port {PORT}", flush=True)
    threading.Thread(target=loop, args=(build_geo, GEO_INTERVAL, "geo"), daemon=True).start()
    threading.Thread(target=loop, args=(build_live, LIVE_INTERVAL, "live"), daemon=True).start()
    threading.Thread(target=loop, args=(build_trains, TRAIN_INTERVAL, "zuege"), daemon=True).start()
    threading.Thread(target=loop, args=(build_lager, LAGER_INTERVAL, "lager"), daemon=True).start()
    threading.Thread(target=loop, args=(build_ziele, ZIELE_INTERVAL, "ziele"), daemon=True).start()
    threading.Thread(target=loop, args=(build_rezepte, ZIELE_INTERVAL, "rezepte"), daemon=True).start()
    if WEBHOOK_URL:
        print(f"Wächter: Webhook per {WEBHOOK_ART} an eine eingestellte Adresse", flush=True)
    threading.Thread(target=loop, args=(build_wache, WACHE_INTERVAL, "wache"), daemon=True).start()  # tut nichts, solange weder Webhook noch Browser angemeldet sind
    threading.Thread(target=lambda: (time.sleep(20), loop(build_verlauf, VERLAUF_INTERVAL, "verlauf")), daemon=True).start()  # erst, wenn live.json und lager.json da sind
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()

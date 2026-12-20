"""Werkplan-Sammler: bereitet Satisfactory-Daten für die Werkplan-Seite auf und liefert sie aus.

Quellen (bewusst sparsam gegenüber dem Spielserver):
  - Geometrie (Bänder, Kabel, Gleise, Maschinen, Kraftwerke, Förderer, Vorkommen) direkt aus
    Ficsit Remote Monitoring (FRM), nur alle GEO_INTERVAL Sekunden (getBelts kann mehrere MB groß sein).
  - Laufende Werte (Strom, Produktion, Auslastung, Spieler):
      * mit PROM_URL aus Prometheus (frmcompanion) – keine zusätzliche Last auf dem Spiel,
      * ohne PROM_URL direkt aus FRM (getPower, getProdStats, getFactory, getSessionInfo, getPlayer).
  - Züge und Spieler alle TRAIN_INTERVAL Sekunden aus FRM (getTrains, getPlayer – beide klein).
Ausgabe: geo.json, live.json, zuege.json – kompakt (Meter statt Zentimeter, gerundet).
Nur Python-Standardbibliothek.
"""
import json, os, threading, time, urllib.parse, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

FRM = os.environ.get("FRM_URL", "http://localhost:8080").rstrip("/")
PROM = os.environ.get("PROM_URL", "").rstrip("/")  # leer = alles direkt aus FRM
DATA = os.environ.get("DATA_DIR", "/data")
SITE = os.environ.get("SITE_DIR", "/srv/site")
PORT = int(os.environ.get("PORT", "8080"))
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
    nodes = frm("getResourceNode")
    hub = frm("getHUBTerminal")
    rails = frm("getTrainRails")
    stations = frm("getTrainStation")

    machines = []
    for f in factory:
        loc = f["location"]
        machines.append({
            "n": f["Name"], "r": f.get("Recipe", ""), "x": m(loc["x"]), "y": m(loc["y"]), "rot": round(loc.get("rotation", 0)),
            "c": f.get("PowerInfo", {}).get("CircuitGroupID"),
            "out": [p["Name"] for p in f.get("production", [])],
            "in": [p["Name"] for p in f.get("ingredients", [])],
            "max": {p["Name"]: round(p.get("MaxProd", 0), 2) for p in f.get("production", [])},
            "inMax": {p["Name"]: round(p.get("MaxConsumed", 0), 2) for p in f.get("ingredients", [])},
        })
    generators = [{"n": g["Name"], "x": m(g["location"]["x"]), "y": m(g["location"]["y"]),
                   "c": g.get("PowerInfo", {}).get("CircuitGroupID"), "cap": round(g.get("ProductionCapacity") or g.get("BaseProd") or 0, 1)}
                  for g in gens]
    extractors = [{"n": e["Name"], "r": e.get("Recipe", ""), "x": m(e["location"]["x"]), "y": m(e["location"]["y"]),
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
    rail_lines = []
    for r in rails:
        pts = r.get("SplineData") or []
        flat = [v for p in pts for v in (m(p["x"]), m(p["y"]))]
        if len(flat) >= 4:
            rail_lines.append(flat)
    bahnhoefe = [{"n": s.get("Name", ""), "x": m(s["location"]["x"]), "y": m(s["location"]["y"])} for s in stations if s.get("location")]
    cable_lines = []
    for c in cables:
        a, z = c.get("location0"), c.get("location1")
        if a and z:
            cable_lines.append([m(a["x"]), m(a["y"]), m(z["x"]), m(z["y"])])

    xs = [p["x"] for p in machines + generators + extractors] + [v for _, l in belt_lines for v in l[0::2]]
    ys = [p["y"] for p in machines + generators + extractors] + [v for _, l in belt_lines for v in l[1::2]]
    pad = 120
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
        "belts": belt_lines, "cables": cable_lines, "nodes": res,
        "hub": {"x": m(h["x"]), "y": m(h["y"])} if h else None,
        "fuels": fuels, "rails": rail_lines, "stations": bahnhoefe, "klassen": {k: v for k, v in klassen.items() if v},
    })
    GEO.update(machines=machines, fuels=fuels)


GEO = {}  # letzte Geometrie für die Flussberechnung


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
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=SITE, **kw)

    def translate_path(self, path):
        p = urllib.parse.urlparse(path).path
        if p in ("/geo.json", "/live.json", "/zuege.json"):
            return f"{DATA}{p}"
        return super().translate_path(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Werkplan: FRM {FRM}, Werte aus {'Prometheus ' + PROM if PROM else 'FRM'}, Port {PORT}", flush=True)
    threading.Thread(target=loop, args=(build_geo, GEO_INTERVAL, "geo"), daemon=True).start()
    threading.Thread(target=loop, args=(build_live, LIVE_INTERVAL, "live"), daemon=True).start()
    threading.Thread(target=loop, args=(build_trains, TRAIN_INTERVAL, "zuege"), daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()

"""Rechenproben für den Wächter. Start: docker run --rm -v "$PWD":/w -w /w python:3.13-alpine python tests/wache_test.py"""
import json, os, sys, threading, http.server
os.environ.setdefault("CACHE_DIR", "/tmp"); os.environ.setdefault("DATA_DIR", "/tmp")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import sammler as S

def lauf(st_liste, zustand=None):
    ausgaben = []
    for st in st_liste:
        zustand, m = S.pruefe(zustand, st, "de")
        ausgaben.append(m)
    return zustand, ausgaben

# Sicherung: sofort melden, einmal, und wenn sie wieder ok ist, "wieder in Ordnung" (nach 1 Abfrage)
z, a = lauf([{}, {"sicherung:0": 1}, {"sicherung:0": 1}, {"sicherung:0": 1}, {}])
assert [len(x) for x in a] == [0, 1, 0, 0, 1], a
assert a[1][0][0] == "Sicherung ausgelöst" and a[4][0][0].startswith("Wieder in Ordnung"), a
assert z["aktiv"] == {} and z["reihe"] == {}, z
# Brennstoff: kurzes Flackern (2 Abfragen) meldet nichts, 3 in Folge schon; Anzahl ändern wiederholt nicht
z, a = lauf([{"leer:Coal-Powered Generator": 2}] * 2 + [{}] + [{"leer:Coal-Powered Generator": 2}] * 3 + [{"leer:Coal-Powered Generator": 5}])
assert [len(x) for x in a] == [0, 0, 0, 0, 0, 1, 0], a
assert "2 Kraftwerke" in a[5][0][1], a
# Behoben erst nach 3 Abfragen in Folge, ein kurzes Auffüllen zwischendurch zählt nicht
z, a = lauf([{"leer:X": 1}] * 3 + [{}, {}, {"leer:X": 1}, {}, {}, {}])
assert [len(x) for x in a] == [0, 0, 1, 0, 0, 0, 0, 0, 1], [len(x) for x in a]
# Pause: nichts ändert sich und nichts wird gemeldet, auch mitten in einer Störung
z1, a = lauf([{"sicherung:0": 1}])
z2, m = S.pruefe(z1, None); assert z2 == z1 and m == []
z3, m = S.pruefe(z2, {"sicherung:0": 1}); assert m == [], "nach der Pause nicht noch einmal melden"
# Neustart mit gespeichertem Zustand: keine Wiederholung
z4, m = S.pruefe(json.loads(json.dumps(z1)), {"sicherung:0": 1}); assert m == []
# Englisch
z, m = S.pruefe({}, {"ausfall:3": 1, "sicherung:3": 1}, "en"); z, m2 = S.pruefe(z, {"ausfall:3": 1, "sicherung:3": 1}, "en")
assert [t for t, _ in m + m2] == ["Fuse triggered", "Power outage"], (m, m2)

# Messung aus FRM-Daten
kreise = [{"CircuitGroupID": 0, "FuseTriggered": False, "PowerCapacity": 100, "PowerMaxConsumed": 50},
          {"CircuitGroupID": 1, "FuseTriggered": True, "PowerCapacity": 0, "PowerMaxConsumed": 10},
          {"CircuitGroupID": 2, "FuseTriggered": False, "PowerCapacity": 0, "PowerMaxConsumed": 0}]  # leerer Kreis: kein Ausfall
kohle = lambda menge, wasser=50: {"Name": "Coal-Powered Generator", "AvailableFuel": [{"Name": "Coal"}], "FuelInventory": [{"Name": "Coal", "Amount": menge}, {"Name": "Water", "Amount": wasser}],
                                   "Supplement": {"Capacity": 50, "Amount": wasser}}
kw = [kohle(10), kohle(0), kohle(0), kohle(5, 0), {"Name": "Biomass Burner", "AvailableFuel": [{"Name": "Leaves"}], "FuelInventory": []},
      {"Name": "Coal-Powered Generator", "IsPaused": True, "AvailableFuel": [{"Name": "Coal"}], "FuelInventory": []}]
st = S.messung(kreise, kw, False)
assert st == {"sicherung:1": 1, "ausfall:1": 1, "leer:Coal-Powered Generator": 2, "wasser:Coal-Powered Generator": 1}, st
assert S.messung(kreise, kw, True) is None

# Webhook-Formate und echter Versand an einen lokalen Empfänger
assert json.loads(S.webhook_koerper("discord", "T", "x")[0]) == {"content": "**T**\nx"}
d, h = S.webhook_koerper("ntfy", "Sicherung ausgelöst", "x"); assert d == b"x" and "Title" in h
assert json.loads(S.webhook_koerper("json", "T", "x")[0])["message"] == "x"
empfangen, antworten = [], [429, 200]
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        empfangen.append(self.rfile.read(int(self.headers["Content-Length"])))
        c = antworten.pop(0) if antworten else 200
        self.send_response(c); self.send_header("Retry-After", "0"); self.end_headers()
    def log_message(self, *a): pass
srv = http.server.HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
assert S.sende("T", "x", f"http://127.0.0.1:{srv.server_port}/geheim", "json") is True and len(empfangen) == 2, "429 wird wiederholt"

# Neue Störungen: Züge, Lager, Engpass über eine Stunde, Rückkehr aus der Pause
zug = {"zuege": [{"id": "BP_Train_C_2147176909", "ziel": "Dordrecht Centraal", "status": "Self-Driving", "v": 0, "entgleist": False},
                 {"id": "BP_Train_C_1111", "ziel": "Crater", "status": "Self-Driving", "v": 80, "entgleist": False},
                 {"id": "BP_Train_C_2222", "ziel": "Weg", "status": "Self-Driving", "v": 0, "entgleist": True}]}
d = S.messung_dazu(zug, {"isc": {"belegt": 96, "gesamt": 100}}, {"Iron Ore": {"prod": 10, "cons": 50}, "Wire": {"prod": 100, "cons": 99}, "Tiny": {"prod": 0, "cons": 0.2}})
assert set(d) == {"zug:Dordrecht Centraal (6909)", "entgleist:Weg (2222)", "lager:ISC", "engpass:Iron Ore"}, d
assert d["lager:ISC"] == 96
assert S.messung_dazu(None, {"isc": {"belegt": 90, "gesamt": 100}}, None) == {}, "unter der Grenze und ohne Daten nichts"
# Entgleist sofort, stehender Zug erst nach 10 Abfragen, Lager nach 3, Engpass nach 60
z, a = lauf([{"entgleist:A": 1}]); assert a[0][0][0] == "Zug entgleist", a
z, a = lauf([{"zug:A": 1}] * 10); assert [len(x) for x in a] == [0] * 9 + [1] and a[9][0][0] == "Zug steht", a
z, a = lauf([{"lager:ISC": 97}] * 3); assert a[2][0][0] == "Lager fast voll" and "97 %" in a[2][0][1], a
z, a = lauf([{"engpass:Iron Ore": 1}] * 59); assert sum(len(x) for x in a) == 0
z, a = lauf([{"engpass:Iron Ore": 1}] * 60); assert a[59][0][0] == "Engpass seit über einer Stunde", a
z, a = lauf([{"lager:ISC": 97}] * 3 + [{}] * 3); assert a[5][0][0].startswith("Wieder in Ordnung"), a
# Rückkehr aus der Pause: eine Meldung, nur wenn noch etwas offen ist
z, _ = lauf([{"sicherung:0": 1}])
z, m = S.nach_pause(z, True, "de"); assert m == [] and z["pause"] is True
z, _ = S.pruefe(z, None); assert z["pause"] is True and z["aktiv"], "pruefe behält die Pause"
z, m = S.nach_pause(z, False, "de"); assert m == [("Das Spiel läuft wieder", "1 Störung noch offen.")], m
z, m = S.nach_pause(z, False, "de"); assert m == [], "nur einmal"
z, m = S.nach_pause({"aktiv": {}, "pause": True}, False, "en"); assert m == [], "nichts offen: keine Meldung"
z, m = S.nach_pause({"aktiv": {"a:1": 1, "b:2": 1}, "pause": True}, False, "en"); assert m[0][1] == "2 faults still open.", m

print("Alle Rechenproben bestanden.")

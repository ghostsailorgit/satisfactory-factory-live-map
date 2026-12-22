"""Rechenproben für Browser-Benachrichtigungen. Start: sh tests/push_test.sh (nutzt Docker: Python erzeugt, Node prüft die Signatur)."""
import json, os, sys, tempfile, threading, http.server
d = tempfile.mkdtemp(); os.environ.update(CACHE_DIR=d, DATA_DIR=d)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import sammler as S

# Kurve: 1·G = G, n·G = unendlich fern, bekannter öffentlicher Schlüssel zu d = 2 (aus den NIST-Tabellen)
G = (S.P256["gx"], S.P256["gy"])
assert S._pt_mul(1, G) == G and S._pt_mul(S.P256["n"], G) is None
assert S._pt_mul(2, G)[0] == 0x7CF27B188D034F7E8A52380304B51AC3C08969E277F21B35A60B48FC47669978
x, y = S._pt_mul(0xC51E4753AFDEC1E6B6C6A5B992F43F8DD0C7A8933072708B6522468B2FFB06FD, G)  # Punkt aus den NIST-Prüfwerten
assert (y * y - x ** 3 + 3 * x - S.P256["b"]) % S.P256["p"] == 0, "liegt auf der Kurve"

# Ein JWT und den Schlüssel für die Gegenprobe in Node ausgeben
schluessel = S.ec_schluessel()
kopf = S.vapid_kopf("https://fcm.googleapis.com/fcm/send/abc", "https://werkplan.example", schluessel, jetzt=2_000_000_000)
t = kopf.split("t=")[1].split(",")[0]; k = kopf.split("k=")[1]
assert kopf.startswith("vapid t=") and len(S.base64.urlsafe_b64decode(k + "==")) == 65
json.dump({"jwt": t, "key": k}, open(os.path.join(d, "jwt.json"), "w"))
nutz = json.loads(S.base64.urlsafe_b64decode(t.split(".")[1] + "=="))
assert nutz == {"aud": "https://fcm.googleapis.com", "exp": 2_000_000_000 + 12 * 3600, "sub": "https://werkplan.example"}, nutz
print(os.path.join(d, "jwt.json"))

# Schutz vor Missbrauch: nur Push-Dienste der Browser, nur https, kein Port
for ok in ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/x"]:
    assert S.push_erlaubt(ok), ok
for schlecht in ["http://fcm.googleapis.com/x", "https://10.21.3.250:8090/x", "https://evil.example/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x", "https://x.notify.windows.com.evil.io/", None, 5, "file:///etc/passwd"]:
    assert not S.push_erlaubt(schlecht), schlecht

# Anmelden, Abmelden, Obergrenze
ep = "https://fcm.googleapis.com/fcm/send/abc"
assert S.push_anmelden({"endpoint": ep, "origin": "https://werkplan.example"}) and len(S.lies_push()) == 1
assert not S.push_anmelden({"endpoint": "https://evil.example/x", "origin": "https://werkplan.example"})
assert not S.push_anmelden({"endpoint": ep, "origin": "http://werkplan.example"}), "Herkunft muss https sein"
S.push_anmelden({"endpoint": ep, "origin": "https://werkplan.example"}); assert len(S.lies_push()) == 1, "doppelt zählt nicht"
for i in range(30): S.push_anmelden({"endpoint": f"https://fcm.googleapis.com/fcm/send/{i}", "origin": "https://w.example"})
assert len(S.lies_push()) == S.PUSH_MAX
S.push_abmelden(f"https://fcm.googleapis.com/fcm/send/29"); assert len(S.lies_push()) == S.PUSH_MAX - 1
# Schlüsselpaar bleibt über Neustarts gleich und der private Teil ist nur für den Besitzer lesbar
a = S.vapid_schluessel(); b = S.vapid_schluessel(); assert a == b and oct(os.stat(f"{d}/vapid.json").st_mode)[-3:] == "600"

# Push-Aufruf gegen einen lokalen Dienst: Kopfzeilen und Abgelaufen-Erkennung
gesehen, antwort = [], [201]
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        gesehen.append({k.title(): v for k, v in self.headers.items()}); self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.send_response(antwort[0]); self.end_headers()
    def log_message(self, *a): pass
srv = http.server.HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
abo = {"endpoint": f"http://127.0.0.1:{srv.server_port}/x", "origin": "https://werkplan.example"}
assert S.push_senden(abo) is True
h = gesehen[0]; assert h["Authorization"].startswith("vapid t=") and h["Ttl"] == "3600" and h["Urgency"] == "high" and h["Content-Length"] == "0", h
antwort[0] = 410; assert S.push_senden(abo) is None, "410 = abgelaufen"
antwort[0] = 500; assert S.push_senden(abo) is False
# Meldung: gemerkt, an die Anmeldung geschickt, Testnachricht trägt die Kennung nur ihres Empfängers
antwort[0] = 201; S.melde("Titel", "Text", abo)
m = json.load(open(f"{d}/meldungen.json"))[-1]; assert m["titel"] == "Titel" and m["fuer"] == S.push_id(abo["endpoint"]), m
print("Alle Rechenproben bestanden.")

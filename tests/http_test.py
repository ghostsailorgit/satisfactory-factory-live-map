"""Prüft die Schutzregeln des Webservers ohne Spiel: fremde Herkunft, Inhaltstyp, Pfade, Kopfzeilen, Größe."""
import http.client, json, os, sys, tempfile, threading
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
d = tempfile.mkdtemp()
os.environ.update(DATA_DIR=d, CACHE_DIR=d, SITE_DIR=d)
open(f"{d}/index.html", "w").write("x")
import sammler
from http.server import ThreadingHTTPServer
srv = ThreadingHTTPServer(("127.0.0.1", 0), sammler.Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOST = f"127.0.0.1:{port}"
JSON = {"Content-Type": "application/json"}


def anfrage(methode, pfad, body=None, kopf=None):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    c.request(methode, pfad, body=body, headers=kopf or {})
    r = c.getresponse(); r.read()
    return r.status, r


ok = json.dumps({"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "origin": "https://werkplan.example"})
fehler = []
def pruefe(name, ist, soll):
    if ist != soll: fehler.append(f"{name}: {ist} statt {soll}")

pruefe("fremde Herkunft", anfrage("POST", "/push/anmelden", ok, {**JSON, "Origin": "https://evil.example"})[0], 403)
pruefe("Text statt JSON", anfrage("POST", "/push/anmelden", ok, {"Content-Type": "text/plain"})[0], 403)
pruefe("eigene Herkunft", anfrage("POST", "/push/anmelden", ok, {**JSON, "Origin": f"http://{HOST}"})[0], 200)
pruefe("Weiterleitung per Proxy-Kopf", anfrage("POST", "/push/abmelden", ok, {**JSON, "Origin": "https://p.example", "X-Forwarded-Host": "p.example"})[0], 200)
pruefe("fremder Dienst", anfrage("POST", "/push/anmelden", json.dumps({"endpoint": "https://evil.example/x", "origin": "https://a.b"}), JSON)[0], 400)
pruefe("kaputter Port", anfrage("POST", "/push/anmelden", json.dumps({"endpoint": "https://fcm.googleapis.com:abc/x", "origin": "https://a.b"}), JSON)[0], 400)
pruefe("Zugangsdaten in der Adresse", anfrage("POST", "/push/anmelden", json.dumps({"endpoint": "https://u:p@fcm.googleapis.com/x", "origin": "https://a.b"}), JSON)[0], 400)
pruefe("zu groß", anfrage("POST", "/push/anmelden", "x" * 5000, JSON)[0], 400)
pruefe("unbekannter Weg", anfrage("POST", "/push/anderes", "{}", JSON)[0], 404)
for pfad in ("/../sammler.py", "/%2e%2e/%2e%2e/etc/passwd", "/karte/..%2f..%2fetc%2fpasswd", "/icons/..%2f..%2fetc%2fpasswd", "/vapid.json"):
    pruefe(f"Pfad {pfad}", anfrage("GET", pfad)[0], 404)
st, r = anfrage("GET", "/")
pruefe("Startseite", st, 200)
for k in ("Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy"):
    pruefe(f"Kopfzeile {k}", r.getheader(k) is not None, True)
if fehler:
    raise SystemExit("\n".join(fehler))
print("Alle Rechenproben bestanden.")

"""Browser-Test ohne Spiel: startet den Sammler mit festen Beispieldaten (tests/fixtures/data) und prüft die Seite in Chromium.
Aufruf im Projektordner:  python tests/browser_test.py  (braucht playwright und axe-playwright-python)
Prüft: keine Skriptfehler, alle Reiter und Ansichten, Planer und Übersichten, Rezepte, Verwerfen, Zugänglichkeit (axe)."""
import os, shutil, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("TEST_PORT", "8123"))
BASE = f"http://127.0.0.1:{PORT}/"
fehler, notiert = [], []


def pruefe(name, bedingung, detail=""):
    if not bedingung:
        fehler.append(f"{name} {detail}".strip())
        print(f"  FEHLER: {name} {detail}")


def starte():
    daten, cache = tempfile.mkdtemp(), tempfile.mkdtemp()
    for f in os.listdir(f"{ROOT}/tests/fixtures/data"):
        shutil.copy(f"{ROOT}/tests/fixtures/data/{f}", daten)
    env = {**os.environ, "FRM_URL": "http://127.0.0.1:1", "DATA_DIR": daten, "CACHE_DIR": cache, "SITE_DIR": f"{ROOT}/site",
           "PORT": str(PORT), "SPRACHE": "en", "ICON_SOURCE": "off"}
    p = subprocess.Popen([sys.executable, f"{ROOT}/sammler.py"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            urllib.request.urlopen(BASE + "live.json", timeout=1); return p
        except OSError:
            time.sleep(0.2)
    p.kill(); raise SystemExit("Sammler startet nicht")


def maschine_in_sicht(seite):
    return seite.evaluate("""()=>{const k=document.querySelector('#karte').getBoundingClientRect();
      for(const r of document.querySelectorAll('.maschine.voll,.maschine.teil')){const b=r.getBoundingClientRect();
        if(b.width>3&&b.left>k.left+20&&b.right<k.right-20&&b.top>k.top+60&&b.bottom<k.bottom-20&&document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===r)return [b.x+b.width/2,b.y+b.height/2]}return null}""")


def lauf(browser, breite):
    print(f"Breite {breite}")
    seite = browser.new_page(viewport={"width": breite, "height": 950})
    meldungen = []
    seite.on("pageerror", lambda e: meldungen.append(f"Skript: {e}"))
    seite.on("console", lambda m: m.type == "error" and "404" not in m.text and meldungen.append(f"Konsole: {m.text}"))
    seite.on("response", lambda r: r.status >= 400 and not r.url.endswith(("/karte/karte.json", "/verlauf.json")) and meldungen.append(f"HTTP {r.status} {r.url}"))
    seite.goto(BASE); seite.wait_for_timeout(2500)
    pruefe("Karte hat Maschinen", seite.locator(".maschine").count() > 50)
    for t in ("ziele", "produktion", "lager", "anlagen", "lage"):
        seite.click(f"[data-reiter={t}]")
        pruefe(f"Reiter {t} sichtbar", seite.locator(f"#p-{t}").is_visible())
    pruefe("Wasser-Reiter da (Kohlekraftwerke)", seite.locator("#r-wasser").is_visible())
    seite.click("#r-wasser"); pruefe("Wasser-Tafel", seite.locator("#wasser-bedarf").inner_text() not in ("", "–"))
    # Engpass verwerfen und zurückholen
    seite.click("[data-reiter=produktion]")
    pruefe("Vorschläge sind standardmäßig aus", seite.locator(".engpass-vorschlag").count() == 0)
    seite.click("#vorschlaege"); seite.wait_for_timeout(200)
    pruefe("Vorschläge lassen sich einschalten", seite.locator(".engpass-vorschlag").count() >= 1 or seite.locator("#engpass-liste li").count() == 0)
    seite.click("#vorschlaege"); seite.wait_for_timeout(200)
    pruefe("Vorschläge lassen sich ausschalten", seite.locator(".engpass-vorschlag").count() == 0)
    vorher = seite.locator("#engpass-liste li").count()
    if vorher:
        seite.locator(".verwerfen").first.click()
        pruefe("Verwerfen blendet aus", seite.locator("#engpass-liste li").count() == vorher - 1)
        seite.click("#engpass-zurueck")
        pruefe("Zurückholen", seite.locator("#engpass-liste li").count() == vorher)
    # Ketten: alle Endprodukte und „Alles“ mit Wasser
    seite.click("[data-ansicht=fluss]"); seite.click("#ketten-wahl button:last-child"); seite.wait_for_timeout(400)
    pruefe("Alles zeigt Karten", seite.locator("#ketten .kette-karte").count() > 3, str(seite.locator("#ketten .kette-karte").count()))
    if seite.locator("#wasser").is_visible():
        n = seite.locator("#ketten .kette-karte").count(); seite.click("#wasser")
        pruefe("Wasser-Schalter fügt eine Karte hinzu", seite.locator("#ketten .kette-karte").count() == n + 1)
        seite.click("#wasser")
    seite.click("[data-ansicht=karte]")
    # Wärmebild: aus, bis man es einschaltet
    pruefe("Wärmebild ist standardmäßig aus", not seite.locator("#karte .waerme").is_visible())
    seite.locator("#ebenen").evaluate("e=>e.open=true")
    seite.check("[data-ebene=waerme]")
    pruefe("Wärmebild lässt sich einschalten", seite.locator("#karte .waerme").evaluate("e=>!e.classList.contains('aus')") and seite.locator("#karte .waerme circle[fill^='url']").count() > 10)
    seite.uncheck("[data-ebene=waerme]")
    # Rohrleitungen: aus, bis man sie einschaltet
    pruefe("Rohre gezeichnet", seite.locator("#karte .rohre path").count() >= 1)
    pruefe("Rohre sind standardmäßig aus", seite.locator("#karte .rohre").evaluate("e=>e.classList.contains('aus')"))
    seite.check("[data-ebene=rohre]"); pruefe("Rohre lassen sich einschalten", seite.locator("#karte .rohre").evaluate("e=>!e.classList.contains('aus')")); seite.uncheck("[data-ebene=rohre]")
    # Fahrwege und Drohnenrouten: aus, bis man sie einschaltet
    for ebene, selektor in (("fahrwege", ".fahrwege path"), ("drohnen", ".drohnen-route")):
        pruefe(f"{ebene} gezeichnet", seite.locator(f"#karte {selektor}").count() >= 1)
        pruefe(f"{ebene} standardmäßig aus", seite.locator(f"#karte g.{ebene}").evaluate("e=>e.classList.contains('aus')"))
        seite.check(f"[data-ebene={ebene}]"); pruefe(f"{ebene} einschaltbar", seite.locator(f"#karte g.{ebene}").evaluate("e=>!e.classList.contains('aus')")); seite.uncheck(f"[data-ebene={ebene}]")
    # Stockwerke: Ebenen ausblenden und wieder zeigen
    pruefe("Stockwerke werden angeboten", seite.locator("#stockwerke").is_visible() or seite.locator("#ebenen").evaluate("e=>!e.open"))
    seite.locator("#ebenen").evaluate("e=>e.open=true")
    if seite.locator("#stockwerke").is_visible():
        alle = seite.locator("#karte [data-sw]").count()
        sichtbar = lambda: seite.locator("#karte [data-sw]").evaluate_all("n=>n.filter(x=>x.style.display!=='none').length")
        pruefe("alle Ebenen sichtbar", sichtbar() == alle)
        seite.locator("#sw-liste input").first.uncheck()
        pruefe("oberes Stockwerk ausgeblendet", 0 < sichtbar() < alle, f"{sichtbar()} von {alle}")
        seite.locator("#sw-liste input").first.check()
        pruefe("Stockwerk wieder da", sichtbar() == alle)
    # Lesezeichen: merken, woanders hinzoomen, zurückspringen, löschen
    seite.click("[data-reiter=lage]")
    vor = seite.get_attribute("#karte", "viewBox")
    seite.click("#lesezeichen summary") if not seite.locator("#lesezeichen").evaluate("e=>e.open") else None
    seite.click("#lz-neu"); pruefe("Lesezeichen angelegt", seite.locator("#lz-liste li").count() == 1)
    seite.click("[data-zoom='1']"); seite.click("[data-zoom='1']"); seite.wait_for_timeout(400)
    pruefe("Zoom ändert den Ausschnitt", seite.get_attribute("#karte", "viewBox") != vor)
    seite.click(".lz-ziel"); seite.wait_for_timeout(300)
    nach = [float(x) for x in seite.get_attribute("#karte", "viewBox").split()]; ziel = [float(x) for x in vor.split()]
    pruefe("Lesezeichen springt zurück", abs(nach[2] - ziel[2]) / ziel[2] < 0.02 and abs(nach[0] - ziel[0]) < ziel[2] * 0.02, f"{nach} {ziel}")
    seite.reload(); seite.wait_for_timeout(1500)
    pruefe("Lesezeichen bleibt nach dem Neuladen", seite.locator("#lz-liste li").count() == 1)
    seite.locator("#lesezeichen").evaluate("e=>e.open=true")
    seite.click(".lz-klein[aria-label*='öschen'], .lz-klein[aria-label*='elete']"); pruefe("Lesezeichen gelöscht", seite.locator("#lz-liste li").count() == 0)
    # Planer und Übersicht (nur breit)
    seite.click("[data-reiter=ziele]")
    seite.fill("#plan-item", "Computer"); seite.fill("#plan-menge", "5"); seite.wait_for_timeout(300)
    pruefe("Planer zeigt Ergebnis", seite.locator("#plan-ergebnis").is_visible())
    pruefe("Planer nennt den Strombedarf", "MW" in seite.locator("#plan-summe").inner_text(), seite.locator("#plan-summe").inner_text())
    with seite.expect_download() as d1:
        seite.click("#plan-csv")
    pfad = d1.value.path(); inhalt = open(pfad, encoding="utf-8-sig").read()
    pruefe("CSV-Export enthält Schritte", "Computer" in inhalt and inhalt.count("\n") > 5, inhalt[:120])
    with seite.expect_download() as d2:
        seite.click("#plan-bild")
    png = open(d2.value.path(), "rb").read()
    pruefe("Bild-Export ist ein PNG", png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) > 10000, str(len(png)))
    if os.environ.get("EXPORT_BILD"): open(os.environ["EXPORT_BILD"], "wb").write(png)
    seite.fill("#plan-menge", "3000"); seite.wait_for_timeout(300)
    roh = seite.locator("#plan-roh").inner_text()
    pruefe("Planer nennt freie Vorkommen", any(w in roh for w in ("freien Vorkommen", "free nodes")), roh[:200])
    seite.fill("#plan-menge", "5"); seite.wait_for_timeout(300)
    if breite >= 900:
        seite.press("#plan-menge", "Enter"); seite.wait_for_timeout(300)
        pruefe("Plan-Übersicht öffnet", seite.locator("#plan-overlay").is_visible())
        pruefe("Plan-Übersicht hat Karten", seite.locator("#plan-gross-kette .kette-karte").count() >= 1)
        for _ in range(12): seite.keyboard.press("Tab")
        pruefe("Tab bleibt in der Plan-Übersicht", seite.evaluate("document.querySelector('#plan-overlay').contains(document.activeElement)"))
        seite.keyboard.press("Escape")
        pruefe("Esc schließt die Plan-Übersicht", not seite.locator("#plan-overlay").is_visible())
        # Rezeptübersicht per Klick auf eine Maschine
        pos = maschine_in_sicht(seite)
        pruefe("Maschine im Bild gefunden", pos is not None)
        if pos:
            seite.mouse.click(*pos); seite.wait_for_timeout(400)
            pruefe("Rezeptübersicht öffnet", seite.locator("#rezept-overlay").is_visible())
            pruefe("Rezeptübersicht zeigt das eigene Rezept", seite.locator(".rz-karte.hier").count() == 1)
            pruefe("Rezeptübersicht nennt Rohstoffkosten", seite.locator(".rz-roh").count() >= 1)
            ohne = seite.locator(".rz-karte.gesperrt").count()
            pruefe("Gesperrte Rezepte sind standardmäßig aus", ohne == 0)
            seite.click("#rezept-gesperrt"); seite.wait_for_timeout(200)
            pruefe("Schalter zeigt gesperrte Rezepte", seite.locator(".rz-karte.gesperrt").count() >= 0 and seite.get_attribute("#rezept-gesperrt", "aria-checked") == "true")
            seite.click("#rezept-gesperrt")
            for _ in range(15): seite.keyboard.press("Tab")
            pruefe("Tab bleibt in der Rezeptübersicht", seite.evaluate("document.querySelector('#rezept-overlay').contains(document.activeElement)"))
            seite.keyboard.press("Escape")
            pruefe("Esc schließt die Rezeptübersicht", not seite.locator("#rezept-overlay").is_visible())
    for m in meldungen: pruefe("Browser meldet", False, m)
    return seite


def zugaenglichkeit(seite, name):
    from axe_playwright_python.sync_playwright import Axe
    ergebnis = Axe().run(seite)
    pruefe("axe hat Regeln geprüft", len(ergebnis.response.get("passes", [])) > 10)
    for v in ergebnis.response["violations"]:
        zeile = f"[{name}] {v['impact']}: {v['id']} – {v['help']} ({len(v['nodes'])}x)"
        notiert.append(zeile)
        if v["impact"] in ("critical", "serious") and os.environ.get("AXE_STRENG", "1") == "1":
            pruefe("Zugänglichkeit", False, zeile)


if __name__ == "__main__":
    server = starte()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            for breite in (1500, 390):
                s = lauf(b, breite)
                for tafel in ("lage", "ziele", "produktion", "lager", "wasser", "anlagen"):
                    s.click(f"[data-reiter={tafel}]"); s.wait_for_timeout(150)
                    zugaenglichkeit(s, f"{breite}px {tafel}")
                s.click("[data-ansicht=fluss]"); s.wait_for_timeout(300); zugaenglichkeit(s, f"{breite}px Ketten")
            b.close()
    finally:
        server.kill()
    for z in dict.fromkeys(notiert): print("  Hinweis:", z)
    if fehler:
        raise SystemExit(f"{len(fehler)} Fehler")
    print("Alle Browserproben bestanden.")

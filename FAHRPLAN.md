# Fahrplan

Vorschläge für die nächsten Releases. Das sind Ideen, keine Zusagen. Sortiert ist nach dem Nutzen für eine laufende Fabrik: zuerst, was Ausfälle verhindert, dann, was beim Planen hilft.

## v0.2.0: Ketten und Kühlwasser

Veröffentlicht, siehe [Release v0.2.0](https://github.com/ghostsailorgit/satisfactory-factory-live-map/releases/tag/v0.2.0).

- **Produktionsketten pro Endprodukt:** Karten je Stufe mit Menge, Maschinen und dem, was fehlt. „Alles“ zeigt weiter das Flussdiagramm, jetzt mit der hergestellten Menge statt der Summe der Zutaten.
- **Kühlwasser:** Der Wasserbedarf der Kohlegeneratoren zählt bei Kraftwerken, Engpässen und in der Suche mit. Ohne Wasser fällt der Strom genauso aus wie ohne Kohle.
- **Wasser auf Wunsch:** Der Schalter erscheint nur dort, wo Wasser im Bild etwas ändert.
- **Handy:** Suchergebnis und Ebenen klappen zu, damit die Karte frei bleibt.
- **Einzelspieler** ist im README beschrieben.

## v0.3.0: Verlauf

In Arbeit auf `main`: Verlauf von Strom, Produktion und Brennstoff, Vorwarnung, wann Kraftwerke leer laufen. Offen sind die Tests mit echten Zügen und im Einzelspieler.

Bisher zeigt der Werkplan nur den Augenblick. Viele Fragen brauchen aber den Verlauf: Lief die Fabrik heute Nacht durch? Seit wann fehlt Eisen?

- **Verlauf über 24 Stunden** für Produktion, Strom und den Brennstoff in den Kraftwerken. Der Sammler legt die Werte sparsam ab, zum Beispiel alle 5 Minuten in einer Datei im Cache.
- **Vorwarnung:** Sinkt der Vorrat in den Kraftwerken stetig, nennt „Zu tun“ die Uhrzeit, zu der er leer ist.
- **Züge mit echten Fahrten** prüfen und nachschärfen. Bisher fehlen Testdaten, weil im Spielstand noch kein Zug fährt.
- **Einzelspieler** selbst ausprobieren und das README danach anpassen.

## v0.4.0: Planen (umgesetzt im Zweig `v0.4`, noch nicht veröffentlicht)

- **„Was brauche ich für …?“:** Man gibt eine Menge pro Minute vor, zum Beispiel 10 modulare Rahmen, und die Kette rechnet rückwärts, wie viele Maschinen und Rohstoffe dafür noch fehlen. Grundlage sind die eigenen Rezepte der Fabrik.
- **Meilensteine als Ziel:** Ein Klick auf einen offenen Meilenstein zeigt die Ketten für alle Teile, die noch fehlen.
- **Alternative Rezepte:** Hinweis, wenn ein freigeschaltetes Rezept einen Engpass umgehen würde.

## v0.5.0: Benachrichtigen und öffnen (umgesetzt im Zweig `v0.5`, noch nicht veröffentlicht)

- **Benachrichtigungen** bei Stromausfall, durchgebrannter Sicherung, leeren Kraftwerken oder fehlendem Wasser. Der Versand läuft über einen Webhook, etwa für Discord, ntfy oder Home Assistant. Die Sicherung meldet FRM schon heute (`FuseTriggered`).
- **Englische Oberfläche**, damit Spieler außerhalb des deutschen Sprachraums den Werkplan nutzen können. Die Namen aus dem Spiel gibt es schon in allen Sprachen.
- **Fertiges Container-Image** (GitHub Container Registry), damit niemand mehr klonen muss.

## Ideen ohne festen Platz

- Rohrleitungen als eigene Ebene, falls FRM sie liefert.
- Stockwerke ausblenden, wenn Fabriken übereinander gebaut sind.
- Drohnen- und LKW-Routen auf der Karte.
- Kartenausschnitte als Lesezeichen, etwa „Stahlwerk“ oder „Ölfeld“.

Wünsche und Rückmeldungen gern als [Issue](https://github.com/ghostsailorgit/satisfactory-factory-live-map/issues).

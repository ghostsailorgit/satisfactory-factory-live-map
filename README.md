# Werkplan – Satisfactory Factory Live Map

Ein Lageplan und die Produktionsketten deiner Satisfactory-Fabrik im Browser, live vom Dedicated Server oder aus dem laufenden Einzelspieler-Spiel.

*A live site plan and production-chain view for Satisfactory (dedicated server or single player), drawn from the factory's own belts, cables and machines. German UI.*

![Lageplan](docs/lageplan.png)

## Was die Seite zeigt

Rechts neben der Karte steht die Tafel mit fünf Reitern: **Lage**, **Ziele**, **Produktion**, **Lager** und **Anlagen**. Der gewählte Reiter steht im Link, ein geteilter Link öffnet also denselben Bereich.

- **Zu tun (Reiter Lage):** Das Dringendste aus allen Auswertungen, nach Wichtigkeit sortiert. Dazu gehören Kraftwerke ohne Brennstoff, Brennstoff, der nicht reicht, die größten Engpässe, stehende Maschinen und der nächste Meilenstein. Ein Klick zeigt die Stelle im Plan.
- **Lageplan:** Bänder, Stromleitungen, Gleise und Maschinen, gezeichnet aus den Koordinaten im Spielstand. Die Maschinen haben ihre echte Größe und Ausrichtung. Ein Kartenbild braucht der Plan nicht, die Spielkarte lässt sich aber zuschalten (siehe unten).
  - Ein Rahmen zeigt den Zustand jeder Maschine: läuft voll, gedrosselt oder steht.
  - Zoomen geht mit Mausrad oder zwei Fingern.
  - Beim Hineinzoomen erscheinen die Strommasten als Punkte. So sieht man, wo jede Leitung endet.
  - Details zu Maschine, Kiste, Kraftwerk oder Mast zeigt das Darüberfahren mit der Maus, am Handy ein kurzer Tipp. Ein Tipp ins Leere schließt den Kasten.
  - Der Schalter **Spielkarte** legt die Weltkarte aus dem Spiel darunter. Mit ihr lässt sich bis zur ganzen Welt herauszoomen. Die Karte kommt aus der eigenen Installation (siehe [Icons, Namen und Karte aus dem eigenen Spiel](#icons-namen-und-karte-aus-dem-eigenen-spiel)). Ohne sie bleibt der Schalter verborgen.
  - Ein Tooltip zeigt Rezept, Auslastung und Zutaten.
- **Produktionsketten:** Oben stehen die Endprodukte, also alles, was ins Lager geht. Ein roter Punkt zeigt, dass in dieser Kette etwas fehlt. Ein Klick zeigt die Kette von den Rohstoffen bis zum Endprodukt.
  - Jede Stufe ist eine Karte mit Menge pro Minute, Anzahl der Maschinen und dem, was fehlt. Ein Klick auf eine Karte zeigt die Maschinen im Lageplan.
  - Die Linien tragen die Menge. Ihre Breite wächst mit der Wurzel der Menge, damit 2.000 Schrauben nicht alles andere erdrücken. Rot heißt, beim Lieferanten fehlt schon etwas.
  - Wasser bleibt ausgeblendet, bis man den Schalter **Wasser** einschaltet. Der Schalter erscheint nur, wo er etwas ändert: in „Alles“ und bei Ketten, die Wasser brauchen. Brennstoff für die Kraftwerke steht als Satz unter der Kette.
  - **Alles** zeigt die ganze Fabrik als Flussdiagramm (Sankey). Fährt man über einen Knoten, leuchtet die ganze Kette auf.
  - Am Handy stehen die Karten untereinander, jede Karte nennt ihre Zufuhr.
- **Strom:** Verbrauch, Kraftwerksleistung und Spitzenbedarf. Die Seite warnt, wenn die Kraftwerke bei Volllast nicht reichen.
  - Darunter steht der Verlauf der letzten 24 Stunden: Verbrauch und Kraftwerksleistung. Fährt man darüber oder tippt darauf, zeigt die Seite die Werte zur Uhrzeit.
  - Jede Kraftwerksart zeigt, wie viel Brennstoff und Kühlwasser sie bei Volllast braucht und ob die Pumpen reichen. Fehlt Wasser, erscheint das wie fehlender Brennstoff unter den Engpässen.
  - Beim Brennstoff steht dabei, wie viel nach den anderen Verbrauchern übrig bleibt, etwa nach den Gießereien bei Kohle.
  - Reicht der Nachschub nicht, steht da, wie lange der Vorrat in den Kraftwerken hält.
  - Sinkt der Vorrat in den Kraftwerken stetig, nennt die Seite aus dem Verlauf der letzten Stunde die Uhrzeit, zu der er aufgebraucht ist. Das steht auch unter „Zu tun“, selbst wenn rechnerisch genug hergestellt wird, aber zu wenig ankommt.
  - Kraftwerke ohne Brennstoff oder Wasser sind auf der Karte rot umrandet. Ein Klick zeigt sie im Plan.
- **Nächste Ziele:** Was die nächste Phase des Weltraumlifts braucht und welche Meilensteine offen sind. Für jedes Teil steht da, wie viel schon abgegeben ist, wie viel im Lager liegt und wie lange die Fabrik für den Rest braucht. Ist ein Rezept noch gesperrt, nennt die Seite den Meilenstein, der es freischaltet. Bei jedem Meilenstein sieht man, was noch fehlt.
- **Rezepte einer Maschine:** Fährt man mit der Maus über eine Maschine, nennt der Hinweis das Rezept mit den Mengen pro Minute. Ein Klick (am Handy ein zweiter Tipp) öffnet die Rezeptübersicht: das Rezept der Maschine und alle anderen Rezepte für dasselbe Produkt, auch Alternativrezepte, mit Zutaten, Menge pro Stück, den Maschinen, die sie schon nutzen, und dem, was noch gesperrte Rezepte freischaltet. Dazu steht, wie viele Rohstoffe 1 Stück nach jedem Rezept kostet. Ein Tipp nennt das freigeschaltete Rezept, das am meisten spart.
- **Planer („Was brauche ich für …?“):** Im Reiter Ziele eine Menge pro Minute eingeben, zum Beispiel 10 Modulare Rahmen. Der Planer rechnet rückwärts, wie viele Maschinen und welche Rohstoffe noch fehlen, mit den Rezepten der eigenen Fabrik und der freien Kapazität, die schon da ist. Bei offenen Meilensteinen plant „Zum Plan hinzufügen“ alles, was noch fehlt, mit einer einstellbaren Frist (Standard 60 Minuten); bis zu drei Meilensteine lassen sich zusammen planen. Der Planer nennt auch den Strombedarf der neuen Maschinen, die nötigen Wasserpumpen und für fehlende Rohstoffe die nächsten freien Vorkommen. Auf breiten Bildschirmen zeigt „Als große Übersicht öffnen“ die ganze Kette im Vollbild-Overlay. „Als Bild speichern“ und „Als Tabelle speichern“ exportieren den Plan als PNG und als CSV. Ein noch gesperrtes Rezept bricht die Kette ab und nennt den Meilenstein, der es freischaltet. Die Eingabe steht im Link.
- **Engpässe:** Was fehlt, wenn alle Maschinen voll laufen, mit einem konkreten Vorschlag: „Eisenbarren: +29 Schmelzöfen, die brauchen 870 Eisenerz pro Minute“. Würde ein freigeschaltetes Alternativrezept die Lücke mit freier Kapazität schließen, steht darunter ein Hinweis. Verwerfen blendet einen Engpass aus, bis sich die Zahlen ändern. Der Schalter „Lösungsvorschläge zeigen“ (standardmäßig aus) ergänzt je Engpass einen Satz: was zu bauen ist, wie viel Strom es braucht, ob die Zutaten frei sind und wo ein freies Vorkommen liegt.
- **Benachrichtigungen im Browser:** Unten in der Tafel schaltet der Knopf „Benachrichtigungen einschalten“ die Meldungen ein. Der Browser fragt dann nach der Erlaubnis, danach kommen die Meldungen als Benachrichtigung auf dem Gerät an, auch wenn der Tab zu ist. „Testnachricht senden“ prüft den Weg. Das geht nur, wenn der Werkplan über **HTTPS** aufgerufen wird (Reverse-Proxy); über `http://<IP>:8095` zeigt der Knopf einen Hinweis. Auf dem iPhone muss der Werkplan zuerst zum Home-Bildschirm hinzugefügt werden (iOS 16.4 oder neuer). Der Sammler braucht dafür keine Einstellung: Er erzeugt einen eigenen Absender-Schlüssel (`cache/vapid.json`) und merkt sich die angemeldeten Browser in `cache/push.json`. Er ruft dabei ausschließlich die Push-Dienste von Google, Mozilla, Apple und Microsoft auf. Der Wächter fragt den Spielserver nur, solange ein Browser oder ein Webhook angemeldet ist.
- **Benachrichtigungen per Webhook:** Auf Wunsch meldet der Werkplan per Webhook (Discord, ntfy oder allgemeines JSON), wenn eine Sicherung auslöst, ein Stromkreis ausfällt, Kraftwerke ohne Brennstoff stehen, Kühlwasser fehlt, ein Zug entgleist oder länger als 10 Minuten steht, das Lager zu 95 % voll ist oder ein Engpass (mehr Verbrauch als Herstellung) über eine Stunde anhält, und wenn es wieder in Ordnung ist. Läuft das Spiel nach einer Pause wieder und ist noch etwas offen, kommt eine Erinnerung. Gemeldet wird nur beim Wechsel. Kurzes Flackern, Pausen und handbefüllte Biomassebrenner lösen nichts aus. Einschalten mit `WEBHOOK_URL` und `WEBHOOK_ART` in `.env`; die Adresse ist geheim. Bei Rohstoffen nennt die Seite das nächste freie Vorkommen. Der Brennstoff der Kraftwerke zählt mit.
- **Produktion:** Menge pro Minute, was möglich wäre und was fehlt. Eine kleine Linie neben jeder Zahl zeigt den Verlauf der letzten 24 Stunden.
- **Stehende Maschinen:** Nach Rezept gruppiert. Ein Klick zoomt im Plan hin.
- **Züge:** Alle 10 Sekunden aktuell und weich gleitend, mit Geschwindigkeit, nächstem Bahnhof und Ladung. Auf Wunsch folgt die Karte einem Zug.
- **Lager:** Was in den Kisten liegt, zusammengezählt und gemessen in Industrial Storage Containern (48 volle Plätze). So sieht man, wie viel Platz jeder Gegenstand braucht und wie voll das Lager ist. Ein Klick auf einen Gegenstand zeigt im Plan, in welchen Kisten er liegt. Fährt man über eine Kiste, sieht man ihren Inhalt.
- **Englische Oberfläche:** `SPRACHE=de` zeigt alles auf Deutsch, jede andere Sprache (`en`, `fr`, `es` …) die englische Oberfläche. Die Namen der Gegenstände kommen dabei in der gewählten Sprache aus dem Wiki, bei `en` wie im Spiel. Die Texte stehen in `site/en.js`, ein neuer Text braucht dort nur einen Eintrag.
- **Deutsche Namen:** Gegenstände, Maschinen und Rohstoffe heißen wie in der deutschen Spielfassung (siehe [Namen](#namen)).
- **Suche:** Ein Gegenstand, eine Maschine oder ein Rohstoff, auf Deutsch oder Englisch. Der Plan zeigt, welche Maschinen ihn herstellen, in welchen Behältern er liegt und wo es Vorkommen gibt. Ein Klick auf ein Produkt in der Liste macht dasselbe.
  - Zu jedem Gegenstand zeigt die Suche, woher er kommt und wohin er geht. Gemeint ist die Menge pro Minute bei Volllast, je Maschinenart und Rezept, einschließlich der Kraftwerke. Darunter steht, was übrig bleibt oder fehlt. Beispiel Kohle: 1.200 aus den Minern, 540 an die Gießereien, 240 an die Kraftwerke, 420 übrig.
  - Am Handy ist diese Aufstellung zugeklappt, damit die Karte frei bleibt. „Woher und wohin“ klappt sie auf. Ein Tipp auf die Karte klappt sie und die Ebenen wieder zu.
  - Ein Klick auf eine Zeile zeigt genau diese Maschinen im Plan.
- **Freie Vorkommen:** Welche Rohstoffe rund um die Fabrik noch frei sind, nach Reinheit und Entfernung zum HUB. Ein Klick zeigt sie im Plan.
- **Ebenen auf dem Plan:** Zuschaltbar sind Rohrleitungen (nach Flüssigkeit gefärbt), Fahrwege der Lastwagen und Autos, Drohnenrouten (Luftlinie zwischen den Häfen) und ein Wärmebild der Auslastung. Stehen Maschinen übereinander, lassen sich die Stockwerke einzeln ausblenden. Zählen tut dabei die Lage im Stapel, nicht die Höhe über dem Boden.
- **Lesezeichen:** „Diese Ansicht merken“ speichert den Ausschnitt mit einem passenden Namen (nach Bahnhof, HUB oder dem häufigsten Produkt). Ein Klick springt zurück, Umbenennen und Löschen sind dabei. Sie bleiben im Browser.
- **Teilbare Links:** Die Adresse merkt sich Ausschnitt, Suche und Ansicht. „Diesen Ausschnitt teilen“ kopiert den Link, am Handy öffnet sich das Teilen-Menü.
- **Spieler:** Wer online ist, steht live mit Blickrichtung auf der Karte. Wer offline ist, erscheint blass dort, wo er sich ausgeloggt hat.

| Produktionsketten | Handy |
|---|---|
| ![Produktionsketten](docs/produktionsketten.png) | ![Handy](docs/handy.png) |

## Voraussetzungen

- Satisfactory mit der Mod [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (FRM), auf einem Dedicated Server oder im Einzelspieler (siehe unten). Der Web-Server der Mod muss laufen, Standard-Port 8080.
- Docker mit Compose.
- Optional: Prometheus mit [ficsit-remote-monitoring-companion](https://github.com/featheredtoast/satisfactory-monitoring). Dann kommen die laufenden Werte von dort, und der Spielserver wird seltener abgefragt.

## Start

```bash
cp .env.example .env            # FRM_URL eintragen
docker compose up -d
```

Danach ist die Seite unter `http://<host>:8095` erreichbar.

### Fertiges Image statt Klon

Wer nichts klonen will, nimmt das Image aus der GitHub Container Registry. Es enthält Sammler und Seite, eingebunden wird nur ein Volume für den Cache:

```bash
curl -O https://raw.githubusercontent.com/ghostsailorgit/satisfactory-factory-live-map/main/compose.image.yml
curl -o .env https://raw.githubusercontent.com/ghostsailorgit/satisfactory-factory-live-map/main/.env.example   # FRM_URL eintragen
docker compose -f compose.image.yml up -d
```

`WERKPLAN_VERSION` in der `.env` legt die Version fest (Standard `latest`). Das Image entsteht automatisch, wenn im Repo ein Tag `v…` gesetzt wird (`.github/workflows/image.yml`), und läuft mit denselben Einschränkungen wie die Compose-Datei: Benutzer 1000, Dateisystem schreibgeschützt, keine zusätzlichen Rechte.

### Einzelspieler

FRM läuft auch im Einzelspieler-Spiel. Dann ist der Spiel-PC der Server:

- Die Mod mit dem [Satisfactory Mod Manager](https://smm.ficsit.app/) installieren und in ihren Einstellungen den Web-Server einschalten.
- In der `.env` `FRM_URL=http://<IP des Spiel-PCs>:8080` eintragen. Die Firewall des PCs muss den Port für den Rechner mit dem Werkplan freigeben.
- Neue Zahlen gibt es nur, solange das Spiel läuft. Ist es aus, zeigt die Seite den letzten Stand.

Getestet ist der Werkplan bisher nur mit einem Dedicated Server. Rückmeldungen aus dem Einzelspieler sind willkommen.

### Von außen erreichbar machen (HTTPS und Anmeldung)

Der Werkplan hat keine eigene Anmeldung und darf nicht ungeschützt ins Internet. Davor gehört ein Reverse-Proxy, der HTTPS spricht und nach Benutzer und Passwort fragt. Browser-Benachrichtigungen und die Installation als App am Handy funktionieren nur über HTTPS.

Beispiel mit Caddy (auf OPNsense das Plugin `os-caddy`, sonst direkt):

```
werkplan.example.org {
	basic_auth {
		benutzer <Hash aus: caddy hash-password>
	}
	reverse_proxy 192.168.1.10:8095
}
```

- Die Anmeldung gilt für die ganze Seite. Das Manifest wird mit `crossorigin="use-credentials"` geladen, damit die Installation hinter Basic Auth klappt.
- Der Port 8095 selbst darf nicht aus dem Internet erreichbar sein, nur der Proxy. Wer ihn nur lokal braucht, setzt in `.env` `WERKPLAN_PORT=127.0.0.1:8095` (der Proxy läuft dann auf demselben Rechner).
- Der Sammler schickt Sicherheits-Kopfzeilen (Content-Security-Policy, nosniff) und nimmt Anmeldungen für Benachrichtigungen nur von der eigenen Seite an (Herkunft muss zum `Host`- oder `X-Forwarded-Host`-Kopf passen).
- Der Werkplan liest vom Spielserver nur; schreibend sind lediglich `/push/anmelden`, `/push/abmelden` und `/push/test`.

### Prometheus

Hängt Prometheus in einem anderen Compose-Netz, kopierst du `compose.override.example.yml` nach `compose.override.yml`, passt den Netznamen an und setzt `PROM_URL=http://prometheus:9090`.

## Icons

Die Seite zeigt Icons an vier Stellen:
- in den Listen
- im Tooltip
- in den Produktionsketten
- auf der Karte, sobald man hineinzoomt

Die Icons lädt der Sammler **automatisch** aus der öffentlichen Icon-Sammlung von [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools). Er holt dabei nur die Bilder, die in deiner Fabrik vorkommen, und nur einmal. Danach liegen sie im Ordner `cache/icons/` und überstehen Neustarts. Kommt ein neues Produkt hinzu, lädt er dessen Icon beim nächsten Geometrie-Abruf nach. Der Browser selbst lädt nichts von außen.

Die Spielgrafiken und die Weltkarte gehören Coffee Stain Studios, deshalb sind sie **nicht in diesem Repo**.

| Einstellung | Bedeutung |
|---|---|
| `ICON_SOURCE` | Quelle im Format `besitzer/repo@zweig:pfad`. Standard: `greeny/SatisfactoryTools@master:www/assets/images/items`. `off` schaltet das automatische Laden ab, dann zeigt die Seite einfach keine Icons. |

Eigene Bilder gehen vor. Mit `icons-einlesen.py` übernimmst du Bilder aus einem beliebigen Ordner nach `site/icons/`:

```bash
python3 icons-einlesen.py /pfad/zu/bildern
```

Das Skript ordnet die Bilder über den Dateinamen zu. Es versteht sowohl Anzeigenamen als auch die internen Klassennamen des Spiels, etwa `Iron Plate.png`, `IconDesc_IronPlates_256.png`, `Desc_IronPlate_C.png` oder `desc-ironplate-c_64.png`. Am Ende meldet es, welche Bilder noch fehlen.

### Icons, Namen und Karte aus dem eigenen Spiel

Wer Satisfactory installiert hat, kann alle Icons, die offiziellen Namen und die Weltkarte direkt aus den Spieldateien holen. Das ist vollständiger als jede Sammlung im Netz und immer auf dem Stand der eigenen Spielversion:

```bash
werkzeuge/spiel-icons/einlesen.sh /pfad/zu/Satisfactory de
```

- Gebraucht werden nur zwei Ordner der Windows-Installation: `FactoryGame/Content/Paks` und `CommunityResources`. Ein Linux-Server liefert keine Bilder, nur leere Platzhalter.
- Das Skript liest die Liste aller Gegenstände und Gebäude aus `CommunityResources/Docs`. Dann holt es mit [CUE4Parse](https://github.com/FabianFG/CUE4Parse) die passenden Texturen aus den Paks, als PNG mit 128 px.
- Gebaut und ausgeführt wird im offiziellen .NET-SDK-Container, also braucht es nur Docker. Beim ersten Lauf lädt CUE4Parse die Oodle-Bibliothek zum Entpacken nach.
- Die Weltkarte (8192 × 8192 px) zerlegt das Skript in eine Übersicht und 16 Kacheln, zusammen etwa 7 MB. Die Seite lädt eine Kachel erst, wenn man in ihren Bereich hineinzoomt.
- Icons, Namen und Karte landen in `cache/`. Sie gehen dort den automatisch geladenen vor. Die offiziellen Namen ersetzen auch die aus dem Wiki.
- Die Sprache ist das Kürzel einer Datei in `CommunityResources/Docs`, etwa `de`, `fr` oder `es` (für `es-ES`).
- Stimmt nach einem großen Spiel-Update die Engine-Version nicht mehr, hilft `UE_VERSION=GAME_UE5_7` vor dem Aufruf.

## Namen

FRM liefert alle Namen auf Englisch. Der Sammler übersetzt sie einmal über das [Satisfactory-Wiki](https://satisfactory.fandom.com) und speichert sie in `cache/`. Er nimmt dafür den Sprachverweis der englischen Wiki-Seite. Fehlt der, sucht er die Seite im Wiki der Zielsprache, die zur englischen Seite gehört. Wo das Wiki keinen Namen kennt, bleibt der englische Spielname stehen.

Genauer sind die offiziellen Namen aus dem Spiel selbst, siehe [Icons, Namen und Karte aus dem eigenen Spiel](#icons-namen-und-karte-aus-dem-eigenen-spiel).

| Einstellung | Bedeutung |
|---|---|
| `SPRACHE` | Wiki-Sprachkürzel, Standard `de`. Andere Sprachen wie `fr` oder `es` gehen genauso, soweit das Wiki sie hat. `en` lässt die Namen wie im Spiel. |

## Wie oft der Spielserver gefragt wird

FRM läuft im Spielserver selbst, also fragt der Werkplan sparsam ab:

| Daten | FRM-Endpunkte | Abstand |
|---|---|---|
| Geometrie | getFactory, getGenerators, getExtractor, getBelts, getCables, getPowerPoles, getTrainRails, getTrainStation, getResourceNode, getHUBTerminal | `GEO_INTERVAL`, Standard 30 min |
| Laufende Werte | aus Prometheus, oder ohne `PROM_URL` getPower, getProdStats, getFactory, getExtractor, getSessionInfo, getPlayer | `LIVE_INTERVAL`, Standard 30 s |
| Züge und Spieler | getTrains, getPlayer | `TRAIN_INTERVAL`, Standard 10 s |
| Lager und Brennstoff der Kraftwerke | getStorageInv, getGenerators | `LAGER_INTERVAL`, Standard 60 s |
| Weltraumlift und Meilensteine | getSpaceElevator, getSchematics (rund 1 MB) | `ZIELE_INTERVAL`, Standard 10 min |
| Benachrichtigung (nur mit `WEBHOOK_URL`) | getPower, getGenerators, getSessionInfo | `WACHE_INTERVAL`, Standard 60 s |
| Verlauf | keine eigenen Abrufe: ein Messpunkt aus den schon geholten Werten, nur solange das Spiel läuft | `VERLAUF_INTERVAL`, Standard 5 min, `VERLAUF_STUNDEN` 24 |

Der Browser fragt nie direkt beim Spielserver an. Er lädt nur die aufbereiteten Dateien vom Werkplan: `geo.json` mit ein paar hundert KB, `live.json`, `zuege.json`, `lager.json` und `ziele.json` mit wenigen KB, dazu `verlauf.json` mit bis zu einigen hundert KB.

Der Verlauf liegt in `cache/verlauf.json` und übersteht Neustarts. Mit Prometheus holt der Sammler beim Start die Strom- und Produktionswerte der letzten Stunden nach, die er selbst nicht aufgezeichnet hat.

## Aufbau

- `sammler.py`: Holt die Daten, rechnet sie auf Meter um, berechnet die Produktionsketten und liefert Seite und JSON aus. Es nutzt nur die Python-Standardbibliothek.
- `site/`: Reines HTML, CSS und JavaScript ohne Build-Schritt und ohne Bibliotheken.
  - `app.js`: Lageplan als SVG, Tafel, Lager, Züge und Spieler.
  - `fluss.js`: Sankey-Layout.
- Die Schrift ist [Barlow](https://github.com/jpt/barlow) (SIL Open Font License, siehe `site/fonts/OFL.txt`). Sie liegt selbst gehostet im Repo, der Browser lädt nichts von außen nach.
- `werkzeuge/spiel-icons/`: Holt Icons, Namen und die Weltkarte aus einer Spielinstallation (C# mit CUE4Parse, läuft im Docker-Container).
- `cache/`: Automatisch geladene Icons und übersetzte Namen. Der Ordner ist nicht im Repo.

## Wie es weitergeht

Vorschläge für die nächsten Releases stehen im [Fahrplan](FAHRPLAN.md).

## Andere Projekte

Je nachdem, was du suchst, passt vielleicht eins dieser Projekte besser:

- [Fade97/satisfactory-logistics-map](https://github.com/Fade97/satisfactory-logistics-map): Live-Karte mit Produktion, Strom, Logistik, Verlauf und Produktionsplaner. Größer als der Werkplan, englische Oberfläche.
- [Jonathan-Hofmann/ficsit-remote-monitoring-dasboard](https://github.com/Jonathan-Hofmann/ficsit-remote-monitoring-dasboard) und [KingOfPoptart/FicsitRemoteMonitoringFrontEnd](https://github.com/KingOfPoptart/FicsitRemoteMonitoringFrontEnd): Dashboards für FRM.
- [featheredtoast/satisfactory-monitoring](https://github.com/featheredtoast/satisfactory-monitoring): Grafana und Prometheus für FRM. Der Werkplan kann dessen Prometheus mitnutzen.
- [Sankeyfactory](https://github.com/Sankeyfactory/sankeyfactory.github.io): Produktionsketten als Sankey zum *Planen*, nicht live.

So unterscheidet sich der Werkplan davon:
- deutsche Oberfläche
- keine Abhängigkeiten: nur die Python-Standardbibliothek, kein Build
- Produktionsketten live aus den echten Maschinenwerten
- schont den Spielserver
- keine Grafiken aus dem Spiel

## Unterstützen

Der Werkplan ist kostenlos und bleibt es. Wer die Weiterentwicklung unterstützen möchte, kann das über [GitHub Sponsors](https://github.com/sponsors/ghostsailorgit) oder mit einem Trinkgeld auf [Ko-fi](https://ko-fi.com/ghostsailorgit) tun – vielen Dank!

## Lizenz

MIT, siehe [LICENSE](LICENSE). Die Schrift Barlow steht unter der SIL Open Font License (`site/fonts/OFL.txt`).

## Rechtliches

Satisfactory ist eine Marke von Coffee Stain Studios. Dieses Projekt ist ein Fan-Werkzeug, steht in keiner Verbindung zu Coffee Stain und enthält keine Grafiken aus dem Spiel.

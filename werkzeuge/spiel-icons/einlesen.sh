#!/bin/sh
# Icons, offizielle Namen und die Weltkarte aus der eigenen Satisfactory-Installation in den Werkplan übernehmen.
# Aufruf: werkzeuge/spiel-icons/einlesen.sh /pfad/zu/Satisfactory [sprache]
# Braucht Docker; gebaut wird im offiziellen .NET-SDK-Container, auf dem Rechner selbst wird nichts installiert.
set -eu
SPIEL=$(cd "$1" && pwd); SPRACHE=${2:-de}
HIER=$(cd "$(dirname "$0")" && pwd); WERKPLAN=$(cd "$HIER/../.." && pwd)
[ -f "$SPIEL/CommunityResources/Docs/en-US.json" ] || { echo "Keine Docs unter $SPIEL/CommunityResources – ist das der Spielordner?"; exit 1; }
# Docs-Datei zur Sprache: de.json, sonst etwa es-ES.json; gibt es keine, nur Icons übernehmen
DOCS=$SPIEL/CommunityResources/Docs
DOCS_SPRACHE=$(basename "$(ls "$DOCS/$SPRACHE.json" "$DOCS/$SPRACHE"-*.json 2>/dev/null | head -1)" .json)
NAMEN_SPRACHE=$SPRACHE
[ -n "$DOCS_SPRACHE" ] || { DOCS_SPRACHE=en-US; NAMEN_SPRACHE=en; echo "Keine Namen für '$SPRACHE' im Spiel, übernehme nur Icons."; }
ARBEIT=$(mktemp -d); trap 'rm -rf "$ARBEIT"' EXIT
python3 "$HIER/docs-liste.py" "$SPIEL" "$DOCS_SPRACHE" "$ARBEIT/klassen.json"
mkdir -p "$WERKPLAN/cache/icons" "$WERKPLAN/cache/karte" "$HIER/.bau"
docker run --rm -v "$HIER:/src" -v "$SPIEL:/spiel:ro" -v "$ARBEIT:/arbeit" -v "$WERKPLAN/cache:/aus" -w /src \
  -e NUGET_PACKAGES=/src/.bau/nuget -e DOTNET_CLI_TELEMETRY_OPTOUT=1 -e DOTNET_NOLOGO=1 ${UE_VERSION:+-e UE_VERSION=$UE_VERSION} \
  mcr.microsoft.com/dotnet/sdk:10.0 sh -c "dotnet build -c Release -o /src/.bau/bin -v q --nologo >/arbeit/bau.log 2>&1 || { cat /arbeit/bau.log; exit 1; }
    dotnet /src/.bau/bin/iconx.dll /spiel /arbeit/klassen.json /aus/icons /aus/karte; chown -R $(id -u):$(id -g) /aus/icons /aus/karte /src/.bau /arbeit"
python3 "$HIER/uebernehmen.py" "$ARBEIT/klassen.json" "$WERKPLAN/cache/icons/spiel-klassen.json" "$WERKPLAN/cache" "$NAMEN_SPRACHE"
echo "Fertig. Der Werkplan zeigt die neuen Icons, Namen und die Spielkarte nach dem nächsten Neuladen der Seite."

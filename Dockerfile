# Werkplan als fertiges Image: Sammler und Seite sind eingebaut, nichts muss eingebunden werden.
# Nur Python-Standardbibliothek, daher ein sehr kleines Image.
FROM python:3.13-alpine
LABEL org.opencontainers.image.title="Werkplan" \
      org.opencontainers.image.description="Lageplan und Produktionsketten für Satisfactory, Daten aus Ficsit Remote Monitoring" \
      org.opencontainers.image.source="https://github.com/ghostsailorgit/satisfactory-factory-live-map" \
      org.opencontainers.image.licenses="MIT"
# Sicherheitskorrekturen der Alpine-Pakete, die das Basis-Image noch nicht enthält (wöchentlich von audit.yml geprüft)
RUN apk upgrade --no-cache
WORKDIR /srv
COPY sammler.py /srv/sammler.py
COPY site /srv/site
# /data ist ein tmpfs (die aufbereiteten JSON-Dateien), /cache ein Volume (Icons, Namen, Verlauf); beides gehört dem Benutzer 1000
RUN mkdir -p /data /cache && chown 1000:1000 /data /cache
USER 1000:1000
ENV PORT=8080 DATA_DIR=/data CACHE_DIR=/cache SITE_DIR=/srv/site
EXPOSE 8080
VOLUME ["/cache"]
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8080/live.json', timeout=4)" || exit 1
CMD ["python", "-u", "/srv/sammler.py"]

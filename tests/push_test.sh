#!/bin/sh
# Rechenproben für Web Push: Python erzeugt und prüft, Node bestätigt die Signatur. Aufruf im Projektordner.
set -e
mkdir -p /tmp/werkplan-push
docker run --rm -v "$PWD":/w -v /tmp/werkplan-push:/tmp/out -w /w python:3.13-alpine sh -c 'python tests/push_test.py | tee /tmp/out/log; cp "$(head -1 /tmp/out/log)" /tmp/out/jwt.json'
docker run --rm -v "$PWD":/w -v /tmp/werkplan-push:/tmp/out -w /w node:22-alpine node tests/push_verify.mjs /tmp/out/jwt.json

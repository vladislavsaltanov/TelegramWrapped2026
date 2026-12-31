#!/bin/sh
# Deploy / update on the server (host Caddy + app in Docker, docs/DEPLOY.md §11).
# Run: cd /opt/tgwrapped && git pull --ff-only && sh deploy.sh
set -e
cd /opt/tgwrapped
docker compose up -d --build api
docker compose build caddy
mkdir -p www
id=$(docker create tgwrapped-caddy:local)
docker cp "$id":/srv/www/. ./www/
docker rm "$id"

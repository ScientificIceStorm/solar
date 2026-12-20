#!/bin/sh
# Builds and (re)starts the Solar API from the latest main. Run as root on the
# Oracle host after /etc/solar/solar.env exists (ROBOEVENTS_API_KEY and
# SOLAR_ORIGIN_TOKEN). Listens on 127.0.0.1:8787 only; the Cloudflare tunnel
# is the way in.
set -eu
cd /opt/solar
git fetch --depth 1 origin main
git reset --hard origin/main
docker build -t solar-api .
install -d -o 10001 -g 10001 /var/cache/solar
docker rm -f solar-api >/dev/null 2>&1 || true
docker run -d --name solar-api --restart unless-stopped \
  --env-file /etc/solar/solar.env -e SOLAR_BACKGROUND=1 \
  -v /var/cache/solar:/var/cache/solar \
  -p 127.0.0.1:8787:8787 solar-api
echo "Solar API started."

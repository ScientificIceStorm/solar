#!/bin/sh
# Builds the Solar API for Linux on this machine and installs it on the Oracle
# host, then restarts it. Run from the repository root (Git Bash on Windows):
#   sh deploy/oracle/update.sh
# Needs the Dart SDK and the SSH key ~/.ssh/solar_oracle.
set -eu
HOST=${SOLAR_HOST:-ubuntu@129.153.104.197}
KEY=${SOLAR_KEY:-$HOME/.ssh/solar_oracle}
ARCH=${SOLAR_ARCH:-x64}  # arm64 on an Ampere VM
BUILD=$(mktemp -d)
trap 'rm -rf "$BUILD"' EXIT
cp deploy/origin/pubspec.yaml "$BUILD/"
cp -r bin lib "$BUILD/"
(cd "$BUILD" && dart pub get >/dev/null &&
  dart compile exe bin/solar_rankings_site.dart --target-os linux --target-arch "$ARCH" -o solar-site)
scp -q -i "$KEY" "$BUILD/solar-site" "$HOST:/tmp/solar-site"
ssh -i "$KEY" "$HOST" 'set -e
  sudo git -c safe.directory=/opt/solar -C /opt/solar fetch -q --depth 1 origin main
  sudo git -c safe.directory=/opt/solar -C /opt/solar reset -q --hard origin/main
  sudo install -m 755 /tmp/solar-site /opt/solar-bin/solar-site && rm /tmp/solar-site
  sudo systemctl restart solar-api
  sleep 5; systemctl is-active solar-api'

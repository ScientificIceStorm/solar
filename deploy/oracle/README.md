# Solar API on Oracle Cloud (Always Free)

Replaces Railway. The Dart API (`bin/solar_rankings_site.dart`) runs as a
systemd service on an Always Free Oracle VM, and a Cloudflare tunnel connects
it to `https://api.skyloft.tech`. The VM opens no web ports. The Pages worker
reaches it through the Pages secrets `SOLAR_API_ORIGIN`
(`https://api.skyloft.tech`) and `SOLAR_ORIGIN_TOKEN`.

## What is on the VM

- Host: `ubuntu@129.153.104.197` (VM.Standard.E2.1.Micro, Ubuntu 24.04), SSH
  key `~/.ssh/solar_oracle` on the developer's PC. 4 GB swap in `/swapfile`.
- `/opt/solar-bin/solar-site`: the API, compiled on the PC for Linux (the VM
  has too little memory to build it).
- `/opt/solar`: a shallow clone of `main`, for `site/` and `deploy/seed/`.
- `/etc/solar/solar.env` (root, mode 600): `ROBOEVENTS_API_KEY`,
  `SOLAR_ORIGIN_TOKEN`, `SOLAR_SITE_CACHE_DIR=/var/cache/solar`,
  `SOLAR_SITE_SEED_DIR=/opt/solar/deploy/seed`, `SOLAR_BACKGROUND=1`. Write it
  with Unix line endings: a stray carriage return breaks the key and token.
- `solar-api.service`: runs the API as user `solar` on `127.0.0.1:8787`,
  restarts on failure and at boot. Cache in `/var/cache/solar`.
- `cloudflared.service`: tunnel `solar-api`, config in
  `/etc/cloudflared/config.yml` (`api.skyloft.tech` → `http://127.0.0.1:8787`).

## Updating

```sh
sh deploy/oracle/update.sh
```

builds the API on this machine, copies it over, updates `/opt/solar` to `main`
and restarts the service.

## Checking

```sh
ssh -i ~/.ssh/solar_oracle ubuntu@129.153.104.197 'systemctl status solar-api cloudflared --no-pager; journalctl -u solar-api -n 50 --no-pager'
```

## Moving to a bigger VM

The Ampere A1 shape (up to 4 OCPUs and 24 GB, also Always Free) is much
faster when Oracle has capacity. Create it with Ubuntu 24.04 and the same SSH
key, repeat the setup above (swap optional), build with `SOLAR_ARCH=arm64`,
copy `/etc/solar/solar.env` and `/etc/cloudflared/` across, and point
`SOLAR_HOST` at it. The tunnel follows the VM that runs it; no DNS change.

# Solar API on Oracle Cloud (Always Free)

Replaces Railway. The Dart API (`bin/solar_rankings_site.dart`, root `Dockerfile`)
runs in Docker on an Always Free Ampere VM. A Cloudflare tunnel connects it to
`api.skyloft.tech`, so the VM needs no open web ports, and the Pages worker
reaches it through `SOLAR_API_ORIGIN`.

## 1. Create the VM (Oracle console)

1. Sign up at <https://signup.cloud.oracle.com>. The home region can't be
   changed later; pick one near you. Oracle verifies with a card and doesn't
   charge it on the free tier.
2. **Compute > Instances > Create instance**.
   - Name: `solar`.
   - Image: **Canonical Ubuntu 24.04**.
   - Shape: **Ampere > VM.Standard.A1.Flex**, 4 OCPUs, 24 GB memory
     (Always Free covers this). If it says out of capacity, try another
     availability domain, 2 OCPUs / 12 GB, or again later.
   - Networking: keep the defaults (new network, **public IPv4 address**).
   - SSH keys: **Paste public keys**, the key from `~/.ssh/solar_oracle.pub`.
   - **Show advanced options > Management > Paste cloud-init script**: the
     contents of `cloud-init.yaml`.
3. Create. When it says Running, copy its **Public IP address**.

cloud-init installs Docker, git and cloudflared, clones this repository to
`/opt/solar` and builds the image (about 10 minutes). It writes
`/var/lib/solar-ready` when done.

## 2. Secrets, server and tunnel (over SSH)

```sh
ssh -i ~/.ssh/solar_oracle ubuntu@<ip>
```

- `/etc/solar/solar.env` (mode 600): `ROBOEVENTS_API_KEY=…` and
  `SOLAR_ORIGIN_TOKEN=…` (the same token as the Pages secret).
- `sudo sh /opt/solar/deploy/oracle/install.sh` builds the latest `main` and
  starts the container (restarts by itself; on `127.0.0.1:8787`).
- Tunnel: `cloudflared tunnel login` (open the printed link, pick
  skyloft.tech), `cloudflared tunnel create solar-api`,
  `cloudflared tunnel route dns solar-api api.skyloft.tech`, a config pointing
  `api.skyloft.tech` at `http://127.0.0.1:8787`, then
  `sudo cloudflared service install`.
- Pages: `SOLAR_API_ORIGIN=https://api.skyloft.tech` and the new
  `SOLAR_ORIGIN_TOKEN`, then redeploy the site.

## Updating

After pushing to `main`: `ssh … sudo sh /opt/solar/deploy/oracle/install.sh`.
The cache in `/var/cache/solar` survives rebuilds.

Oracle may reclaim an Always Free VM that stays nearly idle for a week; the
API's background crawl keeps it busy.

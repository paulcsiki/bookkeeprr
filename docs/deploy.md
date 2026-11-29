# Deploying bookkeeprr

Operator guide. For day-to-day operations after deploy, see [maintain.md](./maintain.md).

## What you're deploying

bookkeeprr is a single-container application. The container runs **two processes** under `tini` as PID 1:

- **Web** (`node server-wrapper.mjs`) - Next.js standalone server on port 3000, started through a small wrapper that records each request's real peer address.
- **Worker** (`node dist/worker.cjs`) - Job scheduler that polls indexers, drives qBittorrent, imports completed downloads.

Both processes share the same SQLite database file and the same media root. If either exits, `tini` sends SIGTERM to the other and the container exits - your orchestrator (systemd, docker-compose, k8s) restarts the whole thing.

## Quick start (docker run)

```bash
docker run -d \
  --name bookkeeprr \
  --restart unless-stopped \
  -p 3000:3000 \
  -v /srv/bookkeeprr/config:/config \
  -v /srv/media:/media \
  ghcr.io/paulcsiki/bookkeeprr:latest
```

Then visit `http://<host>:3000` and complete the first-run wizard.

## docker-compose

```yaml
services:
  bookkeeprr:
    image: ghcr.io/paulcsiki/bookkeeprr:latest
    container_name: bookkeeprr
    restart: unless-stopped
    ports:
      - '3000:3000'
    environment:
      BOOKKEEPRR_LOG_LEVEL: info
      # Optional: pin user/group to match host file ownership
      # PUID: 1000
      # PGID: 1000
    volumes:
      - /srv/bookkeeprr/config:/config
      - /srv/media:/media
    healthcheck:
      test: ['CMD', 'wget', '-q', '--spider', 'http://localhost:3000/api/health']
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 30s
```

## Image

| Field        | Value                                                                   |
| ------------ | ----------------------------------------------------------------------- |
| Registry     | `ghcr.io`                                                               |
| Repository   | `ghcr.io/paulcsiki/bookkeeprr`                                          |
| Tag          | `latest` (only tag published; pushes to `main` overwrite it in place)   |
| Base image   | `node:22-bookworm-slim`                                                 |
| Pinned tools | `tini` (PID 1), `p7zip-full` (importer auto-extract), `ca-certificates` |
| Architecture | Whatever GitHub's `ubuntu-latest` builds; currently `linux/amd64` only  |

There are no versioned tags. The project hasn't cut a 1.0 yet, so every `main` push overwrites `:latest`. Pin a sha-tagged digest if you need image immutability:

```bash
docker pull ghcr.io/paulcsiki/bookkeeprr:latest
docker inspect ghcr.io/paulcsiki/bookkeeprr:latest --format '{{.Id}}'
# Use sha256:... in your compose file under image:
```

## Environment variables

| Variable                       | Default                         | Notes                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BOOKKEEPRR_CONFIG_DIR`        | `/config`                       | DB, backups, runtime config. **Must be writable.**                                                                                                                                                                                                                                                                                                                                                        |
| `BOOKKEEPRR_DB_PATH`           | `${CONFIG_DIR}/bookkeeprr.db`   | Override only if you want the DB outside `/config`.                                                                                                                                                                                                                                                                                                                                                       |
| `BOOKKEEPRR_MEDIA_ROOT`        | `/media`                        | Parent of the per-type subdirs (`comics`, `books`, `audiobooks`, etc.).                                                                                                                                                                                                                                                                                                                                   |
| `BOOKKEEPRR_PORT`              | `3000`                          | Web server port. Must be 1-65535.                                                                                                                                                                                                                                                                                                                                                                         |
| `BOOKKEEPRR_LOG_LEVEL`         | `info`                          | One of `fatal` / `error` / `warn` / `info` / `debug` / `trace`.                                                                                                                                                                                                                                                                                                                                           |
| `BOOKKEEPRR_7Z_BIN`            | `7z` (container) / `7zz` (host) | Path to the 7-zip binary. Debian ships `p7zip-full` as `7z`.                                                                                                                                                                                                                                                                                                                                              |
| `BOOKKEEPRR_ALLOW_LOCAL_LOGIN` | unset                           | Break-glass: `1` turns password sign-in back on even when SSO only is set in Settings → Authentication. Use it if your identity provider locks you out, then remove it.                                                                                                                                                                                                                                   |
| `BOOKKEEPRR_TRUSTED_PROXIES`   | unset                           | Comma-separated CIDRs or single addresses of your reverse proxies (for example `172.18.0.0/16` or `172.17.0.1`). Entries that are neither are ignored with a warning in the log. Only from these addresses is `X-Forwarded-For` believed when working out a client's IP. See [Client IP](#client-ip).                                                                                                     |
| `BOOKKEEPRR_SETUP_TOKEN`       | unset                           | Optional. A secret needed to create the first admin while no account exists (web wizard, mobile app and the first-run routes). Recommended when the server is reachable from the internet before you set it up; it has no effect once an admin exists.                                                                                                                                                    |
| `BOOKKEEPRR_SESSION_SECRET`    | unset (generated)               | Optional. Secret the server signs its short-lived sign-in tokens with (two-factor step, mobile password change, remembered devices, SSO state, reader links). Unset, a random secret is generated on first start and kept in the database. If set, use at least 32 characters (shorter values are ignored with a warning); changing it signs out pending two-factor steps and forgets remembered devices. |
| `BOOKKEEPRR_TOTP_ENC_KEY`      | unset (generated)               | Optional. 32-byte base64 key that encrypts two-factor secrets in the database. Unset, a key is generated on first start into `/config/totp-secret.key` and existing secrets are encrypted with it. Back the key file up with your database backups: without it, users with two-factor turned on cannot complete sign-in after a restore.                                                                  |
| `BOOKKEEPRR_SIGNIN_*`          | see below                       | Sign-in rate limits (failed attempts per account / IP, lockout lengths, TOTP guesses). See [Sign-in rate limits](#sign-in-rate-limits).                                                                                                                                                                                                                                                                   |
| `NODE_ENV`                     | `production`                    | Set by the Dockerfile.                                                                                                                                                                                                                                                                                                                                                                                    |
| `NEXT_TELEMETRY_DISABLED`      | `1`                             | Set by the Dockerfile.                                                                                                                                                                                                                                                                                                                                                                                    |

bookkeeprr has its own sign-in (local accounts with optional two-factor codes, single sign-on, forward-auth and API keys generated in the app; there is no `BOOKKEEPRR_API_KEY` env var). It serves plain HTTP, so do not expose port 3000 directly to the public internet - put it behind a reverse proxy that terminates TLS, see [Reverse proxy](#reverse-proxy) and [Hardening](#hardening).

## Volumes

| Mount     | Purpose                                                                                                                                     | Permissions      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `/config` | SQLite DB (`bookkeeprr.db` + WAL files), nightly backups (`backups/bookkeeprr-YYYY-MM-DD.db`), the two-factor key file (`totp-secret.key`). | RW, ~hundred MB. |
| `/media`  | Your library. Subdirs: `comics/`, `books/`, `audiobooks/` (auto-created by the first-run wizard).                                           | RW, large.       |

**Important:** if you bind-mount an existing media tree, make sure the user inside the container has write access to it. The container runs as root by default. If you set `PUID`/`PGID` via your orchestrator, those overrides happen outside the container - bookkeeprr itself doesn't handle drop-privileges.

## Media layout

bookkeeprr expects `BOOKKEEPRR_MEDIA_ROOT` to be the **parent** of per-type directories:

```
/media/
├── comics/       # manga, comics, light novels (currently colocated)
├── books/        # ebooks
└── audiobooks/   # audiobooks
```

Light novels currently go under `/media/comics/<series>/` - this matches the user's existing layout but isn't load-bearing. The per-type subdir map is in `src/server/content-type/paths.ts`.

> **Migrating from an older media layout?** If `BOOKKEEPRR_MEDIA_ROOT` previously pointed at `/media/comics` (the original manga-only layout), the entrypoint logs a warning at startup. Update the env var to the parent (`/media`) before the next deploy.

## Reverse proxy

bookkeeprr serves HTTP only - terminate TLS at your reverse proxy.

**The mobile app and plain HTTP.** The app connects over plain `http://` only to home-network addresses: private IPv4 ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), the Tailscale/CGNAT range (`100.64.0.0/10`), loopback, link-local, IPv6 unique-local and link-local addresses, and single-label host names such as `nas`, and host names ending in `.local`, `.lan`, `.home.arpa`, `.internal` or `.ts.net`. Any other address needs `https://` with a certificate the phone trusts: one from a public CA, or from your own CA once that CA is installed and trusted on the phone (a bare self-signed certificate is not supported), so put bookkeeprr behind one of the proxies below (Caddy and Traefik can get a certificate automatically) or use Tailscale HTTPS before using the app away from home. The app shows an "Unencrypted connection" note for every `http://` server.

**Tell bookkeeprr which address your proxy connects from** with `BOOKKEEPRR_TRUSTED_PROXIES`. It only lets bookkeeprr read the client address the proxy forwards. Use the Trusted proxies list under Settings → Authentication → Forward-auth instead only if this proxy also signs users in (forward-auth): addresses there are also trusted to say who the user is, so once forward-auth is on, anything connecting from them can sign in as any user (set the shared secret header too). Without it, every request appears to come from the proxy, all clients share one IP for the sign-in rate limits, the audit log and the session list (see [Client IP](#client-ip)). Each example below shows the setting. The address to trust is the one bookkeeprr sees as the TCP peer:

- **Proxy on the Docker host, bookkeeprr published with `-p`:** connections arrive from the Docker bridge gateway, not `127.0.0.1`. For the default bridge that is `172.17.0.1`; for a compose network it is that network's gateway (`docker network inspect <network> --format '{{(index .IPAM.Config 0).Gateway}}'`, often `172.18.0.1`).
- **Proxy in a container on the same Docker network:** the proxy container's address. Trust the network's subnet, and pin it in compose (`ipam.config.subnet`) so it does not change.
- **Kubernetes ingress:** the ingress controller pods' addresses, so the cluster's pod CIDR (for example `10.42.0.0/16` on k3s, `10.244.0.0/16` with kubeadm and flannel).

Not sure? Sign in once through the proxy: bookkeeprr logs a warning naming the address when a private address sends `X-Forwarded-For` without being trusted, and admins see it under Settings → Authentication → Forward-auth (the `proxyWarning` field of `GET /api/auth/forward-auth/config`). List only your proxies, never client ranges.

### Caddy

```caddy
bookkeeprr.example.com {
  reverse_proxy 127.0.0.1:3000
  encode gzip
}
```

Caddy sends `X-Forwarded-For` on its own. With bookkeeprr in Docker and Caddy on the host, trust the bridge gateway:

```yaml
environment:
  BOOKKEEPRR_TRUSTED_PROXIES: 172.17.0.1/32 # or your compose network's gateway
```

### nginx

```nginx
server {
  listen 443 ssl http2;
  server_name bookkeeprr.example.com;

  ssl_certificate     /etc/letsencrypt/live/bookkeeprr.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/bookkeeprr.example.com/privkey.pem;

  client_max_body_size 100M;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host              $host;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Real-IP         $remote_addr;

    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
  }
}
```

The `X-Forwarded-For` line is what bookkeeprr reads. Trust the address nginx connects from (the bridge gateway when bookkeeprr runs in Docker on the same host):

```yaml
environment:
  BOOKKEEPRR_TRUSTED_PROXIES: 172.17.0.1/32
```

### Traefik (labels)

```yaml
labels:
  - 'traefik.enable=true'
  - 'traefik.http.routers.bookkeeprr.rule=Host(`bookkeeprr.example.com`)'
  - 'traefik.http.routers.bookkeeprr.entrypoints=websecure'
  - 'traefik.http.routers.bookkeeprr.tls.certresolver=letsencrypt'
  - 'traefik.http.services.bookkeeprr.loadbalancer.server.port=3000'
```

Traefik sends `X-Forwarded-For` on its own and reaches bookkeeprr over a Docker network, so trust that network's subnet (pin it in compose so it stays put):

```yaml
services:
  bookkeeprr:
    environment:
      BOOKKEEPRR_TRUSTED_PROXIES: 172.30.0.0/24
    networks: [proxy]
networks:
  proxy:
    ipam:
      config:
        - subnet: 172.30.0.0/24
```

### Kubernetes ingress

Ingress controllers (ingress-nginx, Traefik, ...) send `X-Forwarded-For` and connect from their pod addresses. Trust the pod CIDR:

```yaml
env:
  - name: BOOKKEEPRR_TRUSTED_PROXIES
    value: '10.42.0.0/16' # your cluster's pod CIDR
```

If the controller itself sits behind a load balancer, configure it to pass the real client address on (for example ingress-nginx `use-forwarded-headers` or the PROXY protocol), otherwise every client shows up as the load balancer.

### Reverse proxy checklist

Whatever proxy you use, check these once:

1. **Only the proxy can reach bookkeeprr.** Publish port 3000 on a private or loopback address (or an internal network) so clients cannot bypass the proxy. Keep the image's default start command; the container starts the server through a small wrapper that records the real connection address, and starting `server.js` directly skips it.
2. **Set `BOOKKEEPRR_TRUSTED_PROXIES`** to the address your proxy connects from. Comma-separate several addresses or ranges. It is an environment variable, so set it where you set the others and restart the container:

   ```yaml
   # docker compose
   environment:
     BOOKKEEPRR_TRUSTED_PROXIES: 172.18.0.0/16,192.168.1.10
   ```

   ```bash
   # docker run
   docker run -e BOOKKEEPRR_TRUSTED_PROXIES=172.17.0.1 ... ghcr.io/paulcsiki/bookkeeprr:latest
   ```

   Entries that are not an IP address or a CIDR range are ignored with a warning in the log. List your proxies only, never client or LAN ranges.

3. **Headers the proxy must send** on every request:

   | Header                                                 | Why                                                               |
   | ------------------------------------------------------ | ----------------------------------------------------------------- |
   | `Host`                                                 | The address users open, so links and redirects are correct        |
   | `X-Forwarded-For`                                      | The client's address, for rate limits, the audit log and sessions |
   | `X-Forwarded-Proto`                                    | `https`, so cookies are marked Secure                             |
   | Upgrade / Connection (nginx: `proxy_http_version 1.1`) | Streaming responses and long downloads                            |

   If another proxy or CDN sits in front of yours (Cloudflare, a load balancer), your proxy must pass its `X-Forwarded-For` on rather than replace it, and `BOOKKEEPRR_TRUSTED_PROXIES` must also list that outer proxy's addresses. bookkeeprr takes the rightmost `X-Forwarded-For` entry that is not a trusted proxy, so an outer proxy left out of the list shows up as the client.

   Set **Server address** under Settings, Authentication to your public `https://` URL. It is used for the MCP and OAuth addresses and calendar feed links; left empty, bookkeeprr detects it from the `Host`, `X-Forwarded-Host` and `X-Forwarded-Proto` headers your proxy sends.

4. **If you use forward-auth** (the proxy signs users in), also do the following. The full settings are in [Forward-auth](use.md#forward-auth-reverse-proxy-sso).
   - Add your proxy's address to **Trusted proxies** under Settings, Authentication, Forward-auth. Addresses in this list are trusted to say who the user is, so list only the proxy.
   - Make the proxy **set** the identity headers (`Remote-User`, and optionally `Remote-Email` and `Remote-Groups`) from its own sign-in result, and **strip** any copy of those headers, and of your shared-secret header, that arrives from the client. Never pass client-supplied identity headers through.
   - Set a shared-secret header name and a long random value in the forward-auth settings, and have the proxy add that header to every request it forwards.
   - Use **Validate connection** from a browser that goes through the proxy before turning forward-auth on. It shows the address bookkeeprr saw, which must be your proxy.

   Examples of a proxy overwriting the identity headers once it has authenticated the user:

   ```nginx
   # nginx with auth_request (headers from your auth service)
   auth_request /auth;
   auth_request_set $user  $upstream_http_remote_user;
   auth_request_set $email $upstream_http_remote_email;
   proxy_set_header Remote-User  $user;   # replaces anything the client sent
   proxy_set_header Remote-Email $email;
   proxy_set_header Remote-Groups "";     # or set it from the auth service
   proxy_set_header X-Proxy-Secret "your-long-random-value";
   ```

   ```caddy
   # Caddy forward_auth
   forward_auth authelia:9091 {
     uri /api/authz/forward-auth
     copy_headers Remote-User Remote-Email Remote-Groups
   }
   reverse_proxy 127.0.0.1:3000 {
     header_up X-Proxy-Secret "your-long-random-value"
   }
   ```

   Caddy's `copy_headers` replaces those headers with the auth service's answer.

5. **Check it worked.** Sign in through the proxy, then open Settings, Audit log or your session list: the address shown should be your own, not the proxy's. If every request shows the proxy, `BOOKKEEPRR_TRUSTED_PROXIES` does not contain the address bookkeeprr saw (the warning in the log and under Forward-auth names it).

## Hardening

bookkeeprr has its own sign-in, rate limited (see below), but it speaks plain HTTP and is a self-hosted app with access to your files. **Do not bind port 3000 to a public interface.** Three reasonable options:

1. **LAN-only access** - only the loopback or LAN binding. `-p 127.0.0.1:3000:3000` instead of `-p 3000:3000`.
2. **Reverse proxy + HTTP basic auth** - put the proxy in front, require basic auth, terminate TLS.
3. **VPN / Tailscale / WireGuard** - keep the service entirely off the public internet; access via VPN.

The Readarr-compatible API (`/api/readarr/v1/*`) uses the `X-Api-Key` generated under Settings → API Access (a signed-in session works too).

Additional defenses worth considering:

- Run the container with `--read-only --tmpfs /tmp` if your filesystem layout allows it. The only writable paths bookkeeprr touches are `/config`, `/media`, and `/tmp` (for archive extraction).
- Drop capabilities: `--cap-drop=ALL --cap-add=DAC_OVERRIDE` (the last one is occasionally needed when the importer renames files across owners). Test in your environment.
- Set resource limits: `--memory=1g --cpus=2` is more than enough for a typical home library.
- Outbound network: bookkeeprr talks to AniList, ComicVine, MangaDex, OpenLibrary, Google Books, Audnex, Nyaa.si, and the indexers you configure. If you firewall outbound by host, allow those plus your qBittorrent + Calibre + Audiobookshelf endpoints.

### Sign-in rate limits

Password sign-in (web and mobile), the two-factor step, the mobile "choose your password" step and first-admin registration are rate limited in the server process. Failed attempts are counted per account and per client IP (IPv6 addresses count per /56, the block a home connection is usually given); when a budget runs out, that account or IP is locked out for a while (doubling with each further failure) and sign-in answers **429** with a `Retry-After` header. Attempts still being checked count against the budget too, so firing many guesses in parallel does not get more of them checked.

Lockouts escalate: once a budget is used up, every further failure locks the key again for twice as long, up to an hour, and a key that has been locked keeps its count for a day after the lockout ends (instead of the usual 15-minute window), so someone guessing patiently gets only about one try an hour. An account lockout is strict: while an account is locked, nobody can try it, whatever IP they come from, so guesses spread over many addresses (including two-factor codes) share one budget per account. The owner gets back in from a **known device**: after a complete sign-in (password, and the code when two-factor sign-in is on) the browser keeps an HttpOnly cookie (for a year, or until the browser closes when "Keep me signed in" was off) and the mobile app keeps a token in the device's secure storage. A sign-in from a known device ignores the account and IP lockouts and has its own small failure budget instead; the password (and code) are still checked. Users who are already signed in (a browser session or the mobile app) can still change their password, turn off two-factor sign-in or delete their account during a lockout: those password checks have their own small budget per user. Known devices are forgotten when the password changes (or an admin resets it) and on "sign out everywhere"; the device that made the change, or asked to sign out everywhere, stays known. Browsers and app installs that were already signed in before they had a known device are handed one automatically, but all of those share a single small failure budget per user (only a complete sign-in gives a device a budget of its own), so a stolen session or app token cannot keep minting fresh guesses. A successful sign-in clears the account's count (unless a known device signs in while the account is locked), but never an IP's own count. On an account with two-factor sign-in, the counters are only cleared once the code is accepted. Each two-factor challenge also dies after a few wrong codes, so the user has to enter their password again.

An IP lockout is strict for public addresses. A private, loopback or CGNAT address (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `fd00::/8`, ...) that is over its budget still lets through attempts at accounts that are not over their own budget, because such an address is usually a reverse proxy that is missing from the trusted list (see [Client IP](#client-ip)): every client then shares its address, and one person guessing must not lock everyone else out. The per-account budgets still apply.

If someone keeps an account locked and the user has no known device, an admin can clear it: **Settings > Users**, the user's row menu (or the user's actions in the mobile app), **Unlock sign-in**. This clears that account's lockout (and its known devices'), not per-IP lockouts, and is recorded in the audit log. Counters live in memory, so restarting the container is the last-resort recovery: it clears every lockout at once.

The lockout memory is a deliberate trade-off. Because a locked account keeps its count for a day and each failure doubles the lockout, someone guessing slowly (one attempt an hour is enough) can keep an account locked indefinitely, and the owner signing in from a **new** device (no known-device cookie or token yet) stays locked out with them. Forgetting failures sooner would hand that guesser a fresh budget instead. Recovery is one of: sign in from a known device (it ignores the account lockout), have an admin use **Unlock sign-in**, or restart the container.

| Variable                                     | Default | Description                                                                                                                                              |
| -------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BOOKKEEPRR_SIGNIN_RATE_LIMIT`               | on      | `off` (or `0` / `false`) turns the account and IP limits off.                                                                                            |
| `BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT` | `5`     | Failed attempts for one username before it is locked out.                                                                                                |
| `BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP`      | `20`    | Failed attempts from one client IP (any username) before it is locked.                                                                                   |
| `BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_DEVICE`  | `5`     | Failed attempts from one known device before it is locked out.                                                                                           |
| `BOOKKEEPRR_SIGNIN_LOCKOUT_SECONDS`          | `30`    | First lockout; each further failure doubles it.                                                                                                          |
| `BOOKKEEPRR_SIGNIN_MAX_LOCKOUT_SECONDS`      | `3600`  | Longest lockout.                                                                                                                                         |
| `BOOKKEEPRR_SIGNIN_FAILURE_WINDOW_SECONDS`   | `900`   | Failures that never caused a lockout are forgotten after this long without a new one.                                                                    |
| `BOOKKEEPRR_SIGNIN_LOCKOUT_MEMORY_SECONDS`   | `86400` | Once locked, failures are kept until this long after the last lockout ended without a new failure, so waiting out a lockout does not buy a fresh budget. |
| `BOOKKEEPRR_TOTP_MAX_ATTEMPTS`               | `5`     | Wrong two-factor codes per challenge before the user must sign in again.                                                                                 |

Passwords longer than 1024 characters and sign-in usernames longer than 320 are refused everywhere.

### Client IP

Rate limits, the audit log and the session list use the client's IP. bookkeeprr starts from the address of the TCP connection itself, which a client cannot fake. Only when that address is one of your trusted proxies does it read `X-Forwarded-For`, taking the rightmost entry that is not itself a trusted proxy; anything further left was written by the client and is ignored. Trusted proxies are the **Trusted proxies** list under **Settings → Authentication → Forward-auth** (it counts even while forward-auth is off) plus `BOOKKEEPRR_TRUSTED_PROXIES`.

**Behind a reverse proxy, set `BOOKKEEPRR_TRUSTED_PROXIES` to your proxy's address** (use the forward-auth list only for a proxy that also does forward-auth sign-in, see above) (see [Reverse proxy](#reverse-proxy) for which address that is). Otherwise every request appears to come from the proxy and all clients share one IP. Sign-in keeps working for everyone (a private proxy address over its IP budget still admits accounts within their own budget, and known devices skip lockouts), but the IP budget no longer separates clients, and the audit log and session list show the proxy instead of the client. When a private address sends `X-Forwarded-For` without being trusted, bookkeeprr logs a warning (once per address) and shows admins the address in the forward-auth settings. The address shown is always the TCP peer, never anything from the header; when several addresses do this, the one that sent the most such requests is shown, since any device on your network can send the header. Check that it is your proxy before trusting it. List only your proxies, never client ranges.

## First-run wizard

The first request to bookkeeprr after a fresh install redirects to `/first-run`. It walks the operator through:

1. **Welcome** - what setup covers.
2. **Your account** - the first admin (email and password; you sign in with the email). When `BOOKKEEPRR_SETUP_TOKEN` is set, this step also asks for it.
3. **Storage** - checks that the app data folder (`BOOKKEEPRR_CONFIG_DIR`) and the library folder (`BOOKKEEPRR_MEDIA_ROOT`, or a path you enter when it is unset) are writable, and shows the subfolder each content type uses.
4. **Downloads** - qBittorrent and, optionally, Suwayomi. At least one has to be saved.
5. **Launch** - a summary with links back to each step.

Continue stays disabled until a step is ready, and the footer says why. The steps after **Your account** run signed in as that admin: once an account exists, only an admin can change the library folder or finish the wizard. If you close the browser midway, sign in as the admin to pick up where you left off. Pressing **Launch bookkeeprr** sets a flag in the `settings` table; the middleware then lets normal traffic through, and the wizard suggests next steps (Discover, importing from disk, connecting a phone, metadata keys).

**Exposed to a network before you open it?** Until the first admin exists, whoever reaches `/first-run` first can create it. Set `BOOKKEEPRR_SETUP_TOKEN` to any secret value before the first start: creating the first admin (web or the mobile app) and the wizard's routes then require it, and the account step asks for it. Without it the wizard is open, and its account step recommends setting one for internet-exposed installs.

If you need to redo the wizard (e.g. a fresh database), wipe `settings.first_run_complete` (the image has no `sqlite3` binary, so use Node):

```bash
docker exec -w /app/apps/web bookkeeprr node -e "require('better-sqlite3')('/config/bookkeeprr.db').prepare(\"DELETE FROM settings WHERE key = 'first_run_complete'\").run();"
```

## Smoke-test checklist

After the container is running, verify the install:

```bash
# 1. Health endpoint
curl -s http://localhost:3000/api/health
# {"status":"healthy"}

# 2. First-run status
curl -s http://localhost:3000/api/first-run/status
# {"complete":false} on first boot

# 3. Migrations applied
sqlite3 /srv/bookkeeprr/config/bookkeeprr.db ".tables"
# settings indexers quality_profiles series volumes chapters ...

# 4. Worker heartbeat (look for "tick" in logs)
docker logs --tail 30 bookkeeprr | grep tick

# 5. Worker bundle present
docker exec bookkeeprr ls -l /app/dist/worker.cjs
# should be ~700KB

# 6. 7z binary
docker exec bookkeeprr 7z --help | head -3
# 7-Zip ... : Copyright ...
```

## Connecting qBittorrent

bookkeeprr expects a qBittorrent WebUI instance it can authenticate against. Configure it under **Settings → qBittorrent**:

| Field    | Value                                                                |
| -------- | -------------------------------------------------------------------- |
| Host     | qBittorrent's hostname or IP (reachable from bookkeeprr's container) |
| Port     | WebUI port (default 8080)                                            |
| Username | qBittorrent WebUI user                                               |
| Password | qBittorrent WebUI password                                           |
| HTTPS    | toggle if you've fronted qBT with TLS                                |

The "Test connection" button hits `/api/qbt/test-connection` - it logs in and pings the version endpoint without writing anything.

**Categories.** bookkeeprr uses qBT categories to track which torrents it owns. Each content type gets its own category (`bookkeeprr-manga`, `bookkeeprr-comic`, etc.). The categories are auto-created when first used; do not delete them in the qBT UI.

## Connecting indexers

One indexer is seeded by default:

- **Nyaa.si** - anime/manga torrents. Enabled by default. No credentials needed.

Add additional indexers (Torznab/Prowlarr, MAM, private trackers) under Settings - Indexers. Set per-indexer content-type allowlists to narrow scope.

## Logging

bookkeeprr uses pino (structured JSON). Logs go to stdout/stderr; let your container runtime collect them:

```bash
docker logs -f bookkeeprr
```

Set `BOOKKEEPRR_LOG_LEVEL=debug` to see verbose worker activity (job claims, indexer poll results, parser decisions). `trace` is even louder - useful for diagnosing a specific request but noisy for normal operation.

Each log line has at minimum:

```json
{ "level": 30, "time": "...", "app": "bookkeeprr", "component": "...", "msg": "..." }
```

`component` is the module that emitted the log (e.g. `metadata_hydrate`, `qbt_watch`, `importer`).

## Updating

```bash
docker pull ghcr.io/paulcsiki/bookkeeprr:latest
docker stop bookkeeprr && docker rm bookkeeprr
# re-run docker run / docker-compose up -d
```

Migrations apply automatically on boot (worker process). The first request after an update may take a few extra seconds while migrations finish - `/api/health` returns 503 until the heartbeat resumes.

## Troubleshooting deploy issues

| Symptom                                    | Likely cause                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Container exits immediately                | Migration failure - check stdout. Often a permissions issue on `/config`.                            |
| `/api/health` returns 503                  | Worker hasn't sent a heartbeat in 30s. Check worker logs for crashes.                                |
| First-run wizard fails on media-root step  | `/media` not writable inside the container, or the volume mount is read-only.                        |
| qBittorrent connection test fails with 401 | Re-enter credentials. qBT cookies expire - bookkeeprr handles this with a re-login retry.            |
| Imports stuck in "importing" status        | Worker not running, OR file is on a different filesystem than the qBT download dir. EXDEV → copy.    |
| "7z: command not found" in importer logs   | `BOOKKEEPRR_7Z_BIN=7zz` was set but Debian ships it as `7z`. Unset the env var or set to `7z`.       |
| GHCR pull denied                           | The image is public - re-check the registry path. `docker pull ghcr.io/paulcsiki/bookkeeprr:latest`. |

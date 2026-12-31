# Isoko — upgraded prototype (v0.3.0)

Isoko is a QR-enabled ordering and service platform prototype for businesses in Rwanda. v0.2.0 kept the plain HTML/CSS/JavaScript application and added the agreed business categories, annual registration metadata, clearer commission accounting, and safer demo payment wording. v0.3.0 is a functional-hardening pass: it fixes bugs that broke ordering, tickets, verification and offline mode, and improves reliability of the demo without changing the prototype's scope. It is still a demo — see "Current limitations".

## Agreed business model

- **Business categories:** Restaurants, Supermarkets, Hotels, Shops, Other service providers, Pharmacies, and Salons.
- **Annual registration fee:** 50,000 RWF for a 12-month period. The amount is a configurable prototype constant (`FEE`) in `public/index.html`.
- **Transaction commission:** 5% of the order total (`COM`). The prototype records/calculates the commission and the business net amount for each new order.
- **Important distinction:** the prototype calculates and displays commission; it does **not** automatically collect or remit real money. Cash-order commission is not automatically recovered. Provider-side split settlement, deduction, or invoicing must be implemented before launch.

## Run locally

Requires Node.js 18+.

```bash
npm install
npm start
```

Open `http://localhost:3000`.

Demo accounts:

- `bistro@demo.rw` / `bistro123`
- `market@demo.rw` / `market123`

These are demonstration accounts only. Replace them before any public deployment.

## What's changed in this upgrade

1. Business registration now offers all seven agreed categories.
2. New registrations show a yearly fee of 50,000 RWF and a 12-month term.
3. The demo registration flow no longer asks the user to type a mobile-money PIN. It explicitly labels the action as a simulated payment.
4. A newly registered demo business receives subscription start/expiry metadata and a demo payment status. The business dashboard displays its annual partnership status and expiry date.
5. New orders store the commission rate, calculated commission amount, and estimated business net amount.
6. Order IDs include a timestamp and random suffix to reduce collisions.
7. Business QR codes use a real QR library and encode a business URL with a `business` query parameter. Opening that URL selects the business in the customer view.
8. Server writes are disabled when `NODE_ENV=production` until authenticated API access and verified payment processing are implemented. The development server adds basic security headers, request-size limits, write-rate limiting, and safer atomic JSON-file replacement.

## What's changed in v0.3.0 (bug fixes and reliability)

**Ordering and tickets**
- Fixed a crash on startup caused by an undefined `qrBusiness` variable when reading the `?business=` deep link.
- Fixed business-side order buttons (Ready/New, mark no-show, finish) that passed unquoted order IDs into inline handlers, which broke for non-numeric IDs.
- Fixed customer "Your orders" ticket buttons (`openTicket`) and the `finish` handler failing on string order IDs.
- Fixed order syncing turning IDs into `NaN` (`id: +x.id`) and sorting orders by a non-existent field.
- Cash delivery is now an explicit mode that resets for each new order instead of leaking the previous order's on-site/delivery choice.
- A cash order for a phone flagged as a no-show is now blocked; no-show flags also work in browser-only (localStorage) mode.
- The dashboard QR code now encodes the logged-in business instead of a hard-coded ID.
- Phone numbers, addresses, names, and card labels are trimmed and length-limited before storage.

**Forms and navigation**
- Form fields keep what you typed when the 3-second server poll redraws the screen (drafts per screen, cleared on navigation/logout/registration completion).
- A cash-on-delivery limit of `0` is respected instead of silently becoming 10,000 RWF.
- The payment-method selection is sanitized when the business's methods change.
- Registration "Back" from the fee screen keeps the form values; poor-network/PIN screens are only reachable during registration.
- Business login session is remembered across page reloads; logout added; a stale session for a deleted business is cleared.
- Added a light/dark/auto theme toggle (persisted).

**Offline and connectivity**
- The connection-lost banner now shows when the server is unreachable and hides again when it returns.
- Polling skips re-rendering when nothing changed; API errors surface the server's message instead of a bare status code.
- Added a pure-JS SHA-256 fallback so logins and flags work when the page is opened in a non-secure context (where `crypto.subtle` is unavailable).
- QR generation and scanning libraries are now bundled locally in `public/vendor/` (no CDN dependency) and are cached by the service worker; service worker is network-first with proper offline fallback and cache cleanup.

**Server hardening (demo API)**
- IDs are validated (`[a-z0-9_]`, max 80 chars) and prototype-pollution keys (`__proto__`, `constructor`, `prototype`) are rejected; collections use null-prototype objects.
- JSON body parsing errors return 400/413 JSON; unknown collections return 404 JSON; non-object bodies are rejected.
- Atomic JSON writes create the data directory if missing and flush pending writes on shutdown.
- Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`) and the existing write rate limit now prunes stale entries.

## Deploy a live demo (Render)

The repo ships a Render Blueprint (`render.yaml`) that runs the full Express API and static app on Render's free tier.

1. Open <https://render.com/deploy?repo=https://github.com/PERENYAM/isoko> (or in Render: **New + → Blueprint** and pick this repository).
2. Sign in with GitHub and approve the Blueprint. Render creates a web service named `isoko`, runs `npm ci --omit=dev` and starts it with `npm start`.
3. When the deploy is live, Render shows a URL like `https://isoko-xxxx.onrender.com`. Open it — QR deep links and the app use the current origin automatically.

Blueprint settings and why:

- `NODE_ENV=demo` keeps the write-enabled prototype API. `NODE_ENV=production` intentionally returns 503 for all writes until real authentication exists.
- `TRUST_PROXY=1` makes the write rate limit apply per visitor IP instead of per Render proxy.
- `healthCheckPath: /api/health`.

Demo-host caveats:

- **Public and unauthenticated:** anyone with the URL can read and change the demo data. Keep fake data only.
- **Ephemeral storage:** the JSON data file lives on the instance's temporary disk and resets on redeploy or restart (a paid persistent disk is required to keep data).
- **Free tier sleeps:** the service spins down after ~15 minutes idle, so the first visit may take up to a minute. The browser then falls back to local-only mode until the server wakes.

## Deploy split: Cloudflare Pages (front-end) + Vercel (API)

The static app in `public/` can run on Cloudflare Pages while the API runs as a Vercel serverless function backed by Upstash Redis (free tier). `vercel.json` rewrites `/api/*` to `api/index.js`, which hands requests to the same Express app from `server/server.js`.

**1. Vercel (API)**

1. In Vercel: **Add New → Project**, import `PERENYAM/isoko`. Framework Preset: *Other*; Root Directory: `./`; leave Build Command and Output Directory empty.
2. In the project's **Storage** tab, add **Upstash for Redis** (Marketplace, free plan). Vercel injects `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically (the server also accepts `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
3. In **Settings → Environment Variables** add:
   - `ISOKO_DEMO=1` — Vercel forces `NODE_ENV=production`; this keeps the write-enabled prototype API (otherwise writes return 503 by design).
   - `TRUST_PROXY=1` — per-visitor-IP write rate limiting.
   - `ALLOWED_ORIGIN=https://<your-project>.pages.dev` — optional; demo mode defaults to `*`. Set it to your Pages domain to restrict CORS.
4. Deploy. `https://<your-project>.vercel.app/api/health` should return `{"ok":true,"storage":"kv"}`.

**2. Cloudflare front-end (choose one)**

*Option A — Cloudflare Pages (static only, needs `ISOKO_API`):*

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → pick `PERENYAM/isoko`.
2. Framework preset: *None*; Build command: leave empty; Build output directory: `public`. Save and Deploy → you get `https://<your-project>.pages.dev`.
3. Point the front-end at the API: set `window.ISOKO_API = 'https://<your-project>.vercel.app';` in `public/config.js` and commit/push. Pages rebuilds automatically.

*Option B — Cloudflare Worker + static assets (same-origin, no `ISOKO_API` change):*

The repo includes `worker.js` and `wrangler.toml`. A Worker named `isoko` connected to this repo serves `public/` as static assets and proxies `/api/*` to `API_ORIGIN` (set in `wrangler.toml` `[vars]`), so the front-end and API appear same-origin — no CORS, no `config.js` edit. Open the Worker's `https://isoko.<your-subdomain>.workers.dev` URL.

Notes:

- The browser calls the Vercel API cross-origin; the API answers CORS preflights and sends `Access-Control-Allow-Origin` (controlled by `ALLOWED_ORIGIN`).
- KV storage holds one JSON value per collection (`isoko:biz`, `isoko:orders`, `isoko:flags`, `isoko:img`). Each write is read-modify-write — fine for a demo, not race-safe under heavy concurrent writes.
- On Vercel without KV env vars the server falls back to a per-instance `/tmp` file that is not shared between instances — configure Upstash for a working live demo.
- QR deep links and the service worker keep working on Pages: QR links use the page's own origin, and the service worker only caches same-origin assets.

## Project layout

```text
public/
  index.html       Customer and business application
  api-db.js        Client for the prototype REST API
  config.js        API host configuration (ISOKO_API for split hosting)
  sw.js            Service worker
  manifest.webmanifest and icons
  vendor/          Vendored qrcode-generator 1.4.4 and jsQR 1.4.0 (local, no CDN)
server/
  server.js        Express API and static web server (JSON file or Upstash KV storage)
  seed.json        Demo business data
api/
  index.js         Vercel serverless entry that forwards /api/* to the Express app
worker.js          Cloudflare Worker entry (static assets + /api proxy to the Vercel API)
wrangler.toml      Cloudflare Worker configuration for worker.js
vercel.json        Rewrites for the Vercel serverless API
render.yaml        Render Blueprint for the single-host hosted demo
```

## Current limitations — do not treat as production-ready

- **Payments are not real.** The registration payment button is explicitly a demo simulation. Customer payment flows are also prototype flows. No MTN MoMo/Airtel Money/card provider transaction is initiated or verified.
- **Commission is accounting only.** The app calculates 5% but does not split, collect, or remit the commission automatically.
- **Annual renewal is not yet a payment workflow.** New registrations receive demo start/expiry dates. A renewal payment page, reminders, grace period, suspension rules, and provider webhook verification remain to be implemented.
- **Authentication is not production-grade.** Browser-side SHA-256 password handling is not suitable for production authentication. The API has no user/session authorization or per-business access control. Production API writes are therefore blocked as a precaution, but production reads and the demo frontend must also be replaced with a properly authenticated service before launch.
- **Storage is a JSON file or one Redis value per collection.** Writes are read-modify-write and can overwrite concurrent changes. Use PostgreSQL with migrations, transactions, backups, and audit history before launch.
- **Business QR deep links** depend on the application being hosted at the same origin as the generated QR code. Configure and test the final public domain before printing codes.
- **No production approval is implied.** Complete security review, provider onboarding, legal/privacy work, and end-to-end testing before accepting real customer funds.

## Production work still required

1. Replace the JSON store with PostgreSQL.
2. Implement server-side password hashing (Argon2id or bcrypt), sessions, CSRF protection where applicable, and role/business-level authorization.
3. Rework API endpoints so customers see only public business/menu information and private payout/account details remain private.
4. Integrate MTN MoMo and Airtel Money through server-side APIs; verify signed callbacks/webhooks and reconcile payment states idempotently.
5. Implement annual registration checkout, verified activation, renewal, expiry, reminders, grace periods, and suspension.
6. Implement 5% commission settlement for digital payments and an auditable collection process for cash orders. Never rely on client-calculated totals.
7. Calculate prices, taxes/fees, order totals, commission, and net payout on the server from trusted product records.
8. Add automated tests, monitoring, backups, privacy policy, terms, and Rwanda compliance review.

## Configuration

- `PORT`: HTTP port (default `3000`).
- `DATA_FILE`: persistent JSON file path for prototype development.
- `ALLOWED_ORIGIN`: explicit allowed origin. Required in production; wildcard is rejected.
- `NODE_ENV=production`: enables production-safe read-only API mode until authentication is implemented.
- `ISOKO_DEMO=1`: keeps the write-enabled demo API even when `NODE_ENV=production` (needed on Vercel, which forces production mode).
- `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`): store collections in Upstash Redis instead of the local JSON file (used by the Vercel serverless API).
- `TRUST_PROXY=1`: trust one reverse-proxy hop (for hosts like Render) so rate limiting uses the client IP.

Do not expose provider credentials in `public/` or commit secrets to source control.

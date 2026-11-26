# Image Playground

A schema-driven, multi-provider image generation playground built with React, TypeScript, Vite, and Express. Supports **Kie.ai** and **BytePlus ModelArk (ByteDance Seedream)** out of the box through a pluggable provider adapter layer (`lib/providers/`).

## Providers

- **Kie.ai** (`KIE_API_KEY`) — Live-synced catalog of official English image models from `https://docs.kie.ai/llms.txt`, async task polling, credit balance display, and reference uploads.
- **BytePlus ModelArk** (`ARK_API_KEY` or `BYTEPLUS_API_KEY`) — Seedream 5.5, 5.0 Pro, 5.0 Flash, 5.0 Lite, 4.5, and 4.0 with region selection (`ap-southeast-1`, `eu-west-1`), local reference staging (automatically encoded as Base64 data URIs on submit), `url` / `b64_json` output caching, layer decomposition, and per-model **`endpoint_id`** override (`ep-...`) for custom inference endpoints.

Adding another provider only requires adding an adapter module in `lib/providers/` and registering it in `lib/providers/index.mjs`.

## Local development

```sh
npm ci
npm run catalog:refresh
npm run dev
```

Open `http://127.0.0.1:5173`. Set `KIE_API_KEY` and/or `ARK_API_KEY` in `.env` (or connect keys in the UI; UI keys live only in server memory until restart).

## Hosting (Docker / VPS)

```sh
npm run build
NODE_ENV=production HOST=0.0.0.0 PORT=3401 PUBLIC_HOST=img.lvnsn.me ACCESS_PASSCODE=... node server.mjs
```

Environment variables for hosted deployments:
- `PUBLIC_HOST` — Allowed public hostname (e.g. `img.lvnsn.me`). Enables reverse-proxy trust, HTTPS origin checks, and the built-in login gate.
- `ACCESS_PASSCODE` — Passphrase / secret token for signing in (via the login screen or `https://<host>/?token=<passcode>`). Sets an `HttpOnly`, `SameSite=Lax`, `Secure` cookie.
- `STORAGE_DIR` — Persistent directory for jobs, cached images, workspace settings, and staged reference uploads (default `data/runtime`).
- `CATALOG_DATA_DIR` — Optional persistent directory for refreshed Kie catalog snapshots (falls back to bundled `data/catalog.json`).
- `KIE_API_KEY`, `ARK_API_KEY`, `ARK_REGION` — Provider credentials and default region.

## Verify

```sh
npm test
npm run build
npx playwright test
```

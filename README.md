# ManaDent — mock API

A development backend for the ManaDent app, built on [json-server](https://github.com/typicode/json-server) 0.17.
It exists so the front-end can be built against **real HTTP endpoints** with a **documented contract**
before the real MongoDB backend is written.

> Not for production: data lives in a JSON file, passwords are plain text and tokens are not signed.

## The real API (in progress)

MongoDB backend in `src/`, replacing the mock below step by step: see
[DMS-0006](./docs/tickets/DMS-0006_Real_Backend_With_MongoDB.md).

```bash
cp .env.example .env   # then fill in MONGODB_URI
npm run admin:create   # once: creates your login (also sets a new password later)
npm run import:mock    # optional, once: clinic profile and price list from db.json
npm run api:dev        # http://localhost:3002/health
npm run check          # typecheck, lint, tests
```

## Run the mock

```bash
npm install
npm start          # http://localhost:3001  (creates db.json with demo data on first run)
npm run dev        # same, restarts when server.js / openapi.yaml change
npm run reset      # wipe db.json and re-seed demo data (appointments are relative to today)
```

| URL | What |
|---|---|
| http://localhost:3001/docs | Interactive API docs (Swagger UI) — click **Authorize** and paste the token from `/auth/login` |
| http://localhost:3001/openapi.yaml | The contract (OpenAPI 3) |
| http://localhost:3001/api | API base URL |

**Demo login:** `admin@manadent.local` / `admin123`

**From your Android phone:** phone and PC on the same Wi-Fi; use the `Network:` URL printed at startup
(e.g. `http://192.168.1.36:3001/api`). Allow Node through the Windows firewall if asked.

Environment variables: `PORT` (default 3001), `HOST` (default 0.0.0.0), `AUTH=off` (skip the token check while debugging).

## What the server adds on top of plain json-server

| Area | Behaviour |
|---|---|
| Auth | `POST /api/auth/login` → bearer token; every other `/api` route requires it; `GET/PATCH /api/me` for the profile and preferences (`language`: `en` / `it` / `sq`) |
| Validation | 400 `{ error, message, fields }` for missing/invalid fields |
| Delete | Soft delete: `DELETE` moves the record to a `trash` list in db.json (not exposed by the API) instead of erasing it |
| Timestamps & ids | `id`, `createdAt`, `updatedAt` are set by the server |
| Patients | Auto code `P-0001…`; **DELETE is refused (409)** if the patient has appointments or invoices (json-server would silently cascade-delete them) — set `status: "inactive"` instead |
| Services | Price per currency: `prices: { ALL, EUR }`; name per language: `translations: { en, it, sq }` (null = use `name`) |
| Appointments | `reasons`: a non-empty list of `{ serviceId, label }` (a service or free text); `end > start`, patient must exist, dates normalised to UTC so `start_gte` / `start_lte` range filters work |
| Invoices | Number `PF-YYYY-0001` from clinic settings, totals computed server-side, `currency` ALL or EUR per invoice, patient & clinic **snapshots** frozen at creation (since 0.4.0 the clinic snapshot includes the dentist's licence number and signature; invoices carry `language`, `paymentMethod` and `showDueDate`; a duplicate (`duplicateOf`) is stored without the signature; pairs with app 0.6.0) |
| Dashboard | `GET /api/dashboard?date=YYYY-MM-DD` — day counts by status, next patient, today's list, upcoming, patient totals |

Everything else (filters, search `q`, sorting, pagination with `X-Total-Count`, `_expand`, `_embed`) is standard
json-server — see the table at the top of `/docs`.

## Files

```
server.js      custom routes + middleware, then the json-server router under /api
migrate.js     upgrades an older db.json on start (0.2.0: service translations, appointment reasons; 0.4.0: dentist licence and signature on invoice snapshots, PDF options on invoices); backs it up first
seed.js        demo data generator (db.json)
openapi.yaml   API contract — keep it in sync when endpoints change
db.json        runtime data (git-ignored); db.before-<version>.json is the backup an upgrade leaves
```

## Replacing it later

The real backend (Node + MongoDB Atlas) must implement `openapi.yaml`. The front-end only knows the base URL,
so switching is a configuration change.

## Future: more than one clinic (noted 2026-12-12, DMS-0004-1, not planned)

The owner may later offer ManaDent to other users: one instance per client (possibly a repository each) with its own
design, app name, logo and some different functionality, plus a **super admin** view across all instances and
**insight / incident reports** showing what happened in each. Full note: `PLAN.md` §10 in the client repository.

What it will mean for the real backend (to decide then, nothing to build now):
- tenancy: a database per instance, or a tenant id on every record and every query;
- a super admin role, separate from the clinic admin, with limited access to patient data;
- per-instance configuration (branding, feature flags) served by the API;
- audit and error logging per instance, without patient data in the logs.

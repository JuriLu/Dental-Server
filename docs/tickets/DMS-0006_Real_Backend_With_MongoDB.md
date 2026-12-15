# DMS-0006 — Real backend with MongoDB (Phase 6)

**Status: approved 2026-12-14 (with the defaults in §9). Steps 1–5 of 6 done; step 6: server side live (2026-12-15), app side to do.**

## 1. Summary

Replace the json-server mock in `Dental-Server` with a real API backed by MongoDB Atlas, so real patient data can safely
go online. The app keeps the same contract (`openapi.yaml`), so screens do not change.

**Done when:** the Android app and the local web app work against the hosted API with every current feature, the security
items in §4 are tested, and a backup has been restored successfully at least once.

**Not in this phase:** web hosting, APK release, over-the-air updates (all Phase 7). The server itself went `1.0.0` on 2026-12-15, once it was live.

## 2. Already set up (2026-12-14)

- Atlas free cluster (AWS, Frankfurt) with a database user
- Expo project linked; `EXPO_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` in the app repo's GitHub secrets
- Server repository: `JuriLu/Dental-Server` (`develop` / `master`)

## 3. Proposed choices

| Topic | Proposal | Why |
|---|---|---|
| API host | **Render**, free web service, Frankfurt | No card needed, HTTPS, deploys from GitHub. Same region as the database. |
| Language | Node LTS + **TypeScript** (strict, same rules as the app) | One language across the project |
| Framework | **Fastify** | Validates requests against JSON Schema out of the box |
| Database access | Official `mongodb` driver behind repository classes | No extra layer; matches the OOP rules |
| Passwords | **argon2id** | Current recommendation for password hashing |
| Login tokens | Random token, **stored hashed** in a `sessions` collection, auto-expiring | Logout and "sign out everywhere" really revoke it. The app already treats the token as opaque. |
| Tests | Vitest with an in-memory MongoDB | The same contract tests run against the mock and the new API to prove parity |

**Limits of the free host** ([Render docs](https://render.com/docs/free)):

- The service **sleeps after 15 minutes** without requests and takes **about a minute to wake**. The app currently gives up
  after 15 s (`REQUEST_TIMEOUT_MS`), so it needs a "Starting the server…" state and a longer first wait.
- 750 instance hours a month, no persistent disk (fine, data lives in Atlas), and Render may restart it at any time.
- The only real fix for the sleeping is a paid instance. It can be upgraded later without code changes.

Rejected: **Cloudflare Workers** does not sleep, but its free plan allows 10 ms of CPU per request, which password hashing
is likely to exceed (inference, not tested).

## 4. Security

- Every body and query is validated against a schema; unknown fields are rejected and types are **not** coerced. This blocks
  operator injection such as `{"$gt": ""}`.
- Search text (`q`, `_like`) is escaped before it becomes a regular expression. Sort and filter fields are allow-listed.
- Login is rate limited (proposal: 5 failures in 15 minutes) and never says whether the email exists.
- CORS allows only the web app's origin and local development. Security headers on every response.
- Request body limit lowered from 10 MB to 2 MB.
- Logs contain no request bodies, tokens or patient data.
- Database user can read and write the `manadent` database only. Atlas network access is limited to Render's Frankfurt
  outbound ranges ([shared by all Render services there](https://render.com/docs/outbound-ip-addresses), so the password
  still matters).
- The admin account is created by a script **you** run, which asks for the password. No default login.
- The connection string lives only in Render's settings and your local, git-ignored `.env`.
- Swagger `/docs` is off in production.
- CI: tests, `npm audit`, Dependabot.

## 5. Behaviour to preserve (easy to get wrong)

- **Time zone.** The mock uses the computer's local time for "today" (dashboard, invoice issue date). A cloud server runs in
  UTC, so the API must compute dates in `Europe/Tirane`.
- Invoice numbers are assigned atomically, so two requests can never get the same one. Totals and patient/clinic snapshots
  are computed by the server.
- Soft delete; a patient with appointments or invoices cannot be deleted (409); patient codes are never reused, maybe a logic to permanently delte after 90 days.
- `_page`, `_limit`, `_sort`, `_expand`, `_embed` and the `X-Total-Count` header (exposed through CORS).
- IDs stay strings.

## 6. Data

**Collections:** `users`, `sessions`, `clinic`, `services`, `patients`, `appointments`, `invoices`, `trash`, `counters`.

**Photos, logo, signature:** stay as base64 inside the records, so the contract is unchanged. The free cluster holds
**0.5 GB**, so patient photos change from PNG to JPEG (much smaller). Logo and signature stay PNG for transparency.
Moving images to object storage is left for later. This replaces the "upload instead of base64" line in the app repository's `PLAN.md`.

**Backups:** Atlas offers free-cluster backups only as a
[private preview](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations.md), so we do not rely on them.
Proposal: a script that runs on your PC (Windows Task Scheduler, daily), saves an **encrypted** copy and keeps the last 30.
Atlas pauses a free cluster after 30 days with no connections; it can be resumed.

**Existing data:** proposal is to start empty. Clinic settings and the price list can be imported from `db.json`.

## 7. Steps

Each step ends with passing tests. The mock stays usable until step 6.

1. Server skeleton: TypeScript, Fastify, configuration, health check, lint, tests, CI
2. Auth: users, argon2id, sessions, rate limit, `/me`, admin creation script.
3. Clinic and services
4. Patients, appointments, dashboard
5. Invoices: numbering, totals, snapshots
6. Deploy to Render; point the app at it; "Starting the server…" state; HTTPS only in production builds; JPEG photos;
   backup and restore; remove the mock; update the docs

**Versions:** server 0.4.0 → 1.0.0 (owner's decision, 2026-12-15, when it went live), app 0.7.0 → 0.8.0 (new features while still `0.x`).

## 8. What the owner does

1. Create a Render account (sign in with GitHub) and give it access to `Dental-Server` only.
2. Paste the settings into Render when asked (`MONGODB_URI` and others). Never into chat or the repository.
3. Add Render's outbound ranges in Atlas → Network Access.
4. Run the admin creation script and keep the password in a password manager.
5. Test on the phone at the end of step 6.

## 9. Decisions (approved 2026-12-14)

| # | Question | Decision |
|---|---|---|
| 1 | Accept the one-minute wake-up on the free host? | Yes; upgrade later if it bothers you |
| 2 | How long should a login last? | Signs out after 14 days unused, 90 days at most |
| 3 | Backups on your PC, as in §6? | Yes |
| 4 | Start with an empty database, importing only clinic settings and services? | Yes |

## 10. Open points

- Unverified: whether Render offers the free instance type in Frankfurt and lists its outbound ranges for it. Check when
  creating the service (step 6, or earlier).
- Health data is sensitive under GDPR and Albanian data protection law. Free tiers come with no uptime guarantee. Read the
  Atlas and Render data processing terms before entering real patients. This plan is not legal advice.

## 11. Progress

### Step 1: server skeleton (2026-12-14)

| File | What it does |
|---|---|
| `src/main.ts` | Loads the configuration, connects, listens, shuts down cleanly |
| `src/app.ts` | Builds the Fastify app: strict validation, security headers, CORS, body limit, logs without query strings |
| `src/config/app-config.ts` | Reads and checks environment variables; errors name settings, never values |
| `src/database/` | `Database` interface and its MongoDB implementation |
| `src/http/error-handler.ts` | Every failure in the contract's `{ error, message, fields }` shape |
| `src/routes/health-route.ts` | `GET /health`: 200, or 503 when the database is down |
| `.github/` | CI (checks, build, audit) and Dependabot |

Verified locally: `npm run check` (17 tests) and `npm run build` pass, `npm audit --omit=dev` reports 0 vulnerabilities,
and the built server answered `/health` against an in-memory database. The owner also ran it against the Atlas
cluster successfully. **Not** verified: the CI workflow.

On the owner's PC, Node asks a DNS server that does not answer (`ECONNREFUSED querySrv`), so the local `.env` sets
`DNS_SERVERS` (see `.env.example`). A failed start prints the error type and code only.

**Step 2 (auth):** see [DMS-0007](./DMS-0007_Auth.md). **Step 3 (clinic and services):** see [DMS-0008](./DMS-0008_Clinic_And_Services.md). **Step 4 (patients, appointments, dashboard):** see [DMS-0009](./DMS-0009_Patients_Appointments_Dashboard.md). **Step 5 (invoices):** see [DMS-0010](./DMS-0010_Invoices.md). **Step 6 (deploy, backups, removing the mock):** see [DMS-0012](./DMS-0012_Deploy_And_Backups.md).

The first test run downloads a MongoDB binary (about 900 MB on Windows).

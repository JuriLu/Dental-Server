# DMS-0012 — Deploy, backups and removing the mock (DMS-0006, step 6, server side)

**Status: server side done 2026-12-15, not yet deployed.** Server 0.5.0-alpha.8. The app side (the "Starting the server…"
state, HTTPS only, JPEG photos) is still to do in the app repository.

## What changed here

- **Backups:** `npm run backup` writes `backups/manadent-YYYYMMDD-HHMMSS.backup`: every collection except `sessions`,
  compressed and encrypted (AES-256-GCM, key from `BACKUP_PASSPHRASE`). It reads the file back to check it, then keeps the
  last 30. A wrong passphrase or a changed file is refused.
- **Restore:** `npm run backup:restore -- <file> <database>` only fills an **empty** database and compares the counts at the
  end. It never merges or overwrites. To rehearse, use a new name (`manadent-restore-test`); after a real loss, the live name.
  Indexes are not in the backup: the server creates them when it starts.
- **Render:** [render.yaml](../../render.yaml) is the blueprint (free plan, Frankfurt, deploys `master`, health check `/health`).
- **CORS in production** now also accepts `http://localhost:<port>`, so the local web app can be tried against the hosted API.
- **The mock is gone:** `server.js`, `seed.js`, `migrate.js` and the json-server, Swagger and YAML packages. `openapi.yaml` stays
  as the contract. Your local `db.json` stays on your PC (it is git-ignored) for `npm run import:mock`. There is no `/docs`
  page any more, so nothing to switch off in production.

## What you do

1. **Atlas:** keep the cluster, and in Network Access add Render's outbound addresses for Frankfurt (Render lists them in its
   documentation and dashboard; look for "outbound IP addresses") once the service exists.
2. **Render:** sign in with GitHub, give it access to `Dental-Server` only, choose *New → Blueprint*, pick the repository.
   When asked, paste `MONGODB_URI` and `CORS_ORIGINS` (for now `http://localhost:8081`; add the real web address in Phase 7).
   Never paste them into chat or the repository. Check that the free instance is offered in Frankfurt.
3. **Admin login:** with the same `MONGODB_URI` in your local `.env`, run `npm run admin:create`, and keep the password in a
   password manager. Optionally `npm run import:mock` once for the clinic profile and the price list.
4. **Backup passphrase:** make a long one (16+ characters), keep it in the password manager, and put it in `.env` as
   `BACKUP_PASSPHRASE`. **Without it a backup cannot be opened.**
5. **Rehearse the restore once** (this is part of "done"): `npm run backup`, then
   `npm run backup:restore -- backups/<file> manadent-restore-test`, check the counts, then drop that database in Atlas.
6. **Daily backup:** Windows Task Scheduler, daily, action *Start a program*: `cmd.exe`, arguments
   `/c cd /d C:\Users\lubon\Projects\Dental-Clinic\Dental-Server && npm run backup >> backups\backup.log 2>&1`.
   Tick "Run task as soon as possible after a scheduled start is missed", since the PC is not always on.
7. **Test on the phone** at the end.

## To check after the first deploy (not verifiable from here)

- **Login limit and proxy (checked 2026-12-15):** Render puts three proxies in front of the server, so `TRUST_PROXY_HOPS` is `3`.
  With 1 and 2, six wrong logins in a row never gave a `429`, because the server saw a different address each time. With 3,
  the sixth gave `429`, and a made-up `X-Forwarded-For` header did not get around the block. If Render changes its setup,
  repeat that test: it should give five `401` and then `429`.
- **First request after sleep** takes about a minute.
- Render's `/health` check and the free plan's restart behaviour.

## Not covered

- The dump is not one instant across collections: a change made while it runs can be half in it. Fine for a clinic at night.
- Backups stay on your PC only. Copy `backups/` to another place (cloud drive, USB) if the PC itself is a risk.
- Backups keep patients erased by the 90-day rule until the file is removed (the last 30 are kept), as noted in DMS-0009.

## Verified

`npm run check` (286 tests), `npm run build` and `npm audit --omit=dev` pass. `npm run backup` and `backup:restore` ran
against a throwaway local database: backup, `--check`, restore into a new name, refusal to restore into a non-empty database,
refusal of a wrong passphrase. **Not** verified: Atlas, Render, the Task Scheduler setup, the CI workflow.

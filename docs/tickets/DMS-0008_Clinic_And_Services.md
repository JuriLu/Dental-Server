# DMS-0008 — Clinic and services in the real API (DMS-0006, step 3)

**Status: done 2026-12-14.** Server 0.5.0-alpha.3. The mock and the app are unchanged. Builds on DMS-0007.

## What it does

| Route | Behaviour |
|---|---|
| `GET /api/clinic` | The profile; a blank one (name "Saranda Dental Center") before it is first saved |
| `PUT` / `PATCH /api/clinic` | Replace, or merge top-level fields, as in the contract |
| `GET /api/services` | Search, filters, sorting, paging with `X-Total-Count` |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE /api/services/{id}` | Delete moves the record to `trash` |

`npm run import:mock` copies the clinic profile and price list from `db.json`. It never overwrites a saved profile, and
imports services only if none were ever saved. Imported services get new ids; nothing else is imported that would refer
to the old ones.

Shared pieces that steps 4 and 5 will reuse: `src/http/list-query.ts` (list parameters) and
`src/database/record-repository.ts` (timestamps and soft delete).

## Differences from the mock

- Unknown fields and unknown list parameters are refused with 400; the mock accepts or ignores them.
- `q` searches the service's name, category and translations; the mock searches every text field.
- Sorting by name ignores letter case.
- A `PUT /clinic` without `invoice` keeps the current numbering instead of removing it.
- `_expand` and `_embed` are not built yet (step 4).

## For step 5 (invoices)

The clinic form sends `invoice.nextNumber` back with every save. A form opened before an invoice was created would move
the counter backwards and repeat a number. Step 5 has to prevent that.

## Verified

`npm run check` (66 tests) and `npm run build` pass. The import ran on the local `db.json` against an in-memory
database, and the imported profile and services could be saved back through the API. **Not** verified: a run against
Atlas, the app's screens against this API, and the CI workflow.

# DMS-0009 — Patients, appointments and dashboard in the real API (DMS-0006, step 4)

**Status: done 2026-12-14.** Server 0.5.0-alpha.4. The mock and the app are unchanged.

## What it does

| Route | Behaviour |
|---|---|
| `/api/patients`, `/{id}` | List, search, sort, page; create, replace, change, delete |
| `/api/patients/{id}/appointments`, `/invoices` | That patient's records (invoices stay empty until step 5) |
| `/api/appointments`, `/{id}` | Calendar ranges, `_expand=patient`; create, replace, change, delete |
| `/api/dashboard` | The day's counts, next and upcoming visits, patient totals |

- Patient codes (`P-0001`) come from a counter, so they are unique and never reused.
- A patient with appointments or invoices cannot be deleted (409).
- "Today" and day boundaries are in `Europe/Tirane`, including the 23 and 25 hour days.

## The 90-day rule (approved by the owner, 2026-12-14)

A deleted patient goes to `trash`. After 90 days MongoDB erases that copy (an index on `trash`, limited to patients).
The patient code is still never reused. There is no restore screen; recovering one means editing the database.

**Not covered**, to decide if wanted:

- **Future development:** deleted **appointments** stay in `trash` with no time limit, including their reasons and
  notes, even after their patient is erased. Owner's decision (2026-12-14): keep them for now, and give them the same
  90-day rule when the database moves to larger storage. It is the same kind of index as the patients' one.
- Backups (step 6) keep erased patients until the backup file is removed (the last 30 are kept).
- The mock does not erase anything.

## Differences from the mock

- Unknown fields and list parameters are refused; dates must be real dates and times need a time zone.
- A missing optional patient field is stored as `null`.
- `GET /api/dashboard` refuses a badly written `date` instead of using today.

## Verified

`npm run check` (90 tests, including the 90-day expiry) and `npm run build` pass. **Not** verified: a run against
Atlas, the app's screens against this API, and the CI workflow.

# DMS-0010 — Invoices in the real API (DMS-0006, step 5)

**Status: done 2026-12-15.** Server 0.5.0-alpha.5. The mock and the app are unchanged. Builds on DMS-0008 and DMS-0009.

## What it does

| Route | Behaviour |
|---|---|
| `GET /api/invoices` | Search (`q`: number, patient name and code, line descriptions), filters (`patientId`, `status`, `currency`, `issueDate_gte/_lte`), sorting, paging with `X-Total-Count` |
| `POST /api/invoices` | Creates one; the server decides the number, defaults, amounts and snapshots |
| `GET`, `PUT`, `PATCH`, `DELETE /api/invoices/{id}` | Delete moves the record to `trash` |
| `/api/patients/{id}/invoices`, `?_embed=invoices` | Now return real invoices |

- **Number:** `{prefix}-{issue year}-{0001}`, from an atomic counter. It is never reused, also after a delete, and a
  refused request does not use one up. A unique index backs this.
- **Defaults:** currency from the clinic, issue date today **in `Europe/Tirane`**, valid-until = issue date + the clinic's
  validity days, status `issued`.
- **Amounts** (`lineTotal`, `subtotal`, `discountTotal`, `total`) are always computed here, rounded to cents. Sending
  them is refused as an unknown field.
- **Snapshots:** the clinic and patient are copied at creation so the PDF never changes. A change of the invoice's patient
  refreshes the patient snapshot; nothing refreshes the clinic snapshot or the number.
- **Duplicates:** `duplicateOf` (create only) points at the first pro-forma of its family, and the copy has no signature.
- `PUT` replaces the invoice, but currency, dates and status that the body leaves out keep their values.

## The numbering fix promised in DMS-0008

The clinic form sends `invoice.nextNumber` back on every save, so a form opened before an invoice was made would have
moved the counter back. Now the counter alone decides:

- `GET`/`PUT`/`PATCH /api/clinic` show `invoice.nextNumber` as the number the **next invoice will get**.
- Saving a **higher** number raises the numbering (how the owner starts at, say, 40, or carries on from a paper book).
  Saving a **lower** one is silently ignored, and the response shows the real next number.
- The prefix can change at any time; the sequence continues.

## Differences from the mock

- Unknown fields and list parameters are refused with 400; the mock accepts them.
- Numbering cannot be lowered. The mock could (and then repeated numbers).
- `q` searches the number, the patient snapshot's name and code, and line descriptions.
- The year in the number is the issue date's year, and the sequence does not restart each year (as in the mock).
- Validation reports the first group of problems, not every field at once.
- The status is not checked against the validity date: nothing turns `issued` into `expired` by itself (as in the mock).

## Not covered

- A crash between taking a number and saving the invoice leaves a gap in the numbers. Rare, and it never repeats one.
- Invoices stay in `trash` with no time limit (like appointments, see DMS-0009).

## Verified

`npm run check` (262 tests) and `npm run build` pass. **Not** verified: a run against Atlas, the app's screens against
this API, and the CI workflow.

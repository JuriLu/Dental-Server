# DMS-0007 — Login for the real API (DMS-0006, step 2)

**Status: done 2026-12-14.** Server 0.5.0-alpha.2. The mock and the app are unchanged.

## What it does

| Route | Behaviour |
|---|---|
| `POST /api/auth/login` | Returns `{ token, user }`. A wrong password and an unknown email get the same 401. |
| `POST /api/auth/logout` | Revokes that token. |
| `GET` / `PATCH /api/me` | Profile and preferences; `preferences` is merged. Unknown fields are refused. |

- Every other route under `/api` must go in the protected block of `src/routes/api-routes.ts`.
- Passwords are hashed with argon2id (built into Node, so `engines` is now `>=24.7`), at least 12 characters.
- Tokens are random; only their SHA-256 is stored. A session ends after 14 days unused, 90 days at most.
- After 5 failed logins in 15 minutes a client gets 429. The count is per IP address and held in memory, so a restart
  clears it.
- `npm run admin:create` creates the admin. Run again with the same email, it sets a new password and signs out
  everywhere.

## To check at deploy time (step 6)

- Set `TRUST_PROXY_HOPS` on Render, and confirm the server then sees the real client address. Left at 0, all clients
  share the proxy's address, so anyone's failed logins would block you. Too high, and a client can fake its address.
- The app shows the server's English message on a 429. Check how that reads on the login screen.

## Verified

`npm run check` (42 tests) and `npm run build` pass, `npm audit --omit=dev` reports 0 vulnerabilities, and the built
server handled login, `/me` and logout against an in-memory database. The owner ran `admin:create` against Atlas and
the user was saved. **Not** verified: the CI workflow. There are no tests comparing the answers
with the mock's (DMS-0006 §3).

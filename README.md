# ManaDent — API

The REST API of the ManaDent app: Fastify and TypeScript on MongoDB. The contract is [openapi.yaml](./openapi.yaml);
how it was built is in [docs/tickets](./docs/tickets/DMS-0006_Real_Backend_With_MongoDB.md).

```bash
cp .env.example .env   # then fill in MONGODB_URI
npm install
npm run admin:create   # once: creates your login (also sets a new password later)
npm run import:mock    # optional, once: clinic profile and price list from an old db.json
npm run api:dev        # http://localhost:3002/health
npm run check          # typecheck, lint, tests (the first run downloads a MongoDB binary)
npm run build && npm start
```

| Command | What |
|---|---|
| `npm run backup` | Encrypted copy of the database in `backups/` (needs `BACKUP_PASSPHRASE`); keeps the last 30 |
| `npm run backup:restore -- <file> <database>` | Fills an **empty** database from a backup; `<file> --check` only opens it |

The backup, restore and deploy steps are explained in [DMS-0012](./docs/tickets/DMS-0012_Deploy_And_Backups.md).

## Settings

Environment variables, or a git-ignored `.env`. Never commit real values.

| Name | |
|---|---|
| `MONGODB_URI` | Required |
| `MONGODB_DB` | Default `manadent` |
| `PORT`, `HOST` | Default `3002`, `0.0.0.0` |
| `NODE_ENV` | `production` on the host |
| `CORS_ORIGINS` | Web origins allowed to call the API. In production: `https://` only, plus `http://localhost:<port>` to try the web app |
| `TRUST_PROXY_HOPS` | Proxies in front of the server (`3` on Render, measured; see DMS-0012); the login limit needs it |
| `DNS_SERVERS` | Only if startup fails with `ECONNREFUSED querySrv` |
| `BACKUP_PASSPHRASE`, `BACKUP_DIR` | For `npm run backup` |

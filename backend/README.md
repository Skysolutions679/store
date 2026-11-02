# OtaraFiles API

This Express API provides JWT account registration/login/logout, revocable
sessions, basic item validation, per-user item ownership, ID-based item upsert,
soft archive, and authenticated server-sent inventory change events. Runtime
data is stored in SQLite with versioned schema migrations, foreign keys and
transactional account/item writes. The schema currently covers users, sessions
and inventory items; tenant roles, stock ledgers, backups and restore are not
implemented.

## Local development

Requires Node.js 22 or newer for the SQLite driver.

```bash
npm install
npm start
```

The app can call `http://localhost:4000/api` directly, or use the root
`server.py` development proxy at `http://localhost:8000`.

Set `JWT_SECRET` to a unique random secret outside development. Production mode
refuses to start unless it is at least 32 bytes. `DATABASE_FILE` selects the
SQLite file and defaults to `otarafiles.sqlite` beside the legacy JSON path.
`LEGACY_DB_FILE` selects the one-time JSON import source; it defaults to
`DB_FILE` for backward compatibility, then to `backend/db.json`. The importer
leaves the source file unchanged and records completion in SQLite. Back up the
legacy JSON and SQLite files before deploying this change. `WEB_ROOT` configures
the static client directory. Docker Compose requires `JWT_SECRET` and mounts a
named data volume.

## Current API

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`
- `GET /api/me`
- `GET /api/items`, `POST /api/items`, `PUT /api/items/:id`,
  `DELETE /api/items/:id`
- `GET /api/events` (SSE)

All routes other than registration and login require `Authorization: Bearer
<token>`. Tokens use HS256 with a fixed issuer and audience, are backed by a
persisted per-login session, and expire after seven days. Logout revokes that
session immediately. Tokens issued before session support was added must be
replaced by signing in again. Production requires a `JWT_SECRET` of at least 32
bytes. Login is limited to 10 attempts per IP per 15 minutes; registration is
limited to 5 attempts per IP per hour. These limits use in-memory storage and
therefore need a shared store before running multiple API instances.

Same-origin API requests need no CORS configuration. For a separate frontend,
set `CORS_ORIGINS` to a comma-separated list of exact origins, for example
`https://inventory.example.com`. Local development allows the Python proxy at
`http://localhost:8000` and `http://127.0.0.1:8000` by default. Helmet security
headers are enabled; its CSP is disabled because the current client uses inline
scripts and styles, so a strict CSP requires moving those into external files.
The Vercel deployment uses `API_ORIGIN` for its same-origin `/api/*` proxy; set
it to the backend's HTTPS origin without a path.

Item deletion archives instead of removing a row. `GET /api/items` includes
archive tombstones so clients can reconcile offline state. A stale `updatedAt`
write receives `409` and the current server record.

# OtaraFiles API

This Express API provides JWT account registration/login, basic item validation,
per-user item ownership, ID-based item upsert, soft archive, and authenticated
server-sent inventory change events. Development persistence is a LowDB JSON
file; this is not a relational production database and does not provide
migrations, tenant/role authorization, backups, or restore.

## Local development

```bash
npm install
npm start
```

The app can call `http://localhost:4000/api` directly, or use the root
`server.py` development proxy at `http://localhost:8000`.

Set `JWT_SECRET` to a unique random secret outside development. Production mode
refuses to start without it. `DB_FILE` can point the JSON adapter at a persistent
volume; `WEB_ROOT` configures the static client directory. Docker Compose
requires `JWT_SECRET` and mounts a named data volume.

## Current API

- `POST /api/auth/register`, `POST /api/auth/login`
- `GET /api/me`
- `GET /api/items`, `POST /api/items`, `PUT /api/items/:id`,
  `DELETE /api/items/:id`
- `GET /api/events` (SSE)

All routes other than registration and login require `Authorization: Bearer
<token>`. Item deletion archives instead of removing a row. `GET /api/items`
includes archive tombstones so clients can reconcile offline state. A stale
`updatedAt` write receives `409` and the current server record.

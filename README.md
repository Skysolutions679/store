# OtaraFiles

OtaraFiles is a plain-JavaScript inventory dashboard with a self-hostable API,
an installable PWA shell, and a Capacitor configuration. This audit records the
actual state after the offline foundation changes; it does not describe planned
features as if they were already implemented.

## 1. A–Z gap audit

| Area | Existing state / fix in this pass | Remaining gap: screens, components, functions, endpoints, tables, validation, permissions |
|---|---|---|
| Access and accounts | Local sign-in/register UI; backend JWT login/register/logout; normalized email identity; persisted revocable sessions; production secret strength check; constrained JWT verification; endpoint throttles; security headers; configurable CORS; API item reads/writes and SSE are scoped to the authenticated user. | Password reset, email verification, session refresh and device management, MFA, user administration, account deletion, distributed rate-limit storage, production CSP and role/permission enforcement. |
| Dashboard | Existing KPI cards, value/category charts, recent-item cards. | Realtime refresh, accurate stock valuation/turnover/shrinkage, alert inbox, location filters, loading skeletons, chart empty/error handling, dashboard permissions. |
| Catalog and item CRUD | Add/edit/list/detail; IndexedDB-backed records; offline add/update/archive queue; search/category/sort; UI icon placeholder. | Products versus variants, SKU/barcode uniqueness, structured category and unit management, restore/archive screen, bulk actions, richer validation, form draft recovery, editable audit metadata. |
| Stock and locations | Existing item quantity and free-text location only. | Location and bin screens, per-location stock balances, stock ledger, opening balances, stock-in/out/adjustment, transfers, unit-of-measure rules, negative-stock prevention, reason codes, permissions and audit entries. |
| Batches and expiry | None. | Batch/lot screen, expiry date and quantity validation, FIFO/FEFO selection, expiry alerts, batch ledger and corresponding tables/endpoints. |
| Suppliers and purchasing | None. | Supplier list/detail/form, purchase-order list/detail/create/approve/receive/cancel, line items, expected delivery, currency/tax validation, supplier permissions and audit history. |
| Sales and returns | None. | Sales/order entry, fulfillment, return authorization/receipt/refund, stock valuation rules, customer records, payment integration boundary, validation and role checks. |
| Disposal and decluttering | Existing delete action now archives locally and asks for confirmation. | Disposal request/review/approval/log screens; damage/expiry/obsolete/return-to-supplier reasons; reviewer separation; dead-stock/slow-mover rules; bulk archive/purge policy; scheduled rules and immutable disposal log. |
| Analytics and reports | Existing value comparison, category/condition charts and print reports. | Stock turnover, shrinkage, dead-stock aging, expiry and disposal reports; CSV/XLSX import/export; report filters, authorization, server-side pagination. |
| Offline and synchronization | IndexedDB is the durable item store; legacy localStorage data migrates once; optimistic local cache; persisted write queue; online retry/Background Sync notification; sync status; authenticated SSE change notifications; archived records are retained. | Cross-device identity for offline-created records, durable background sync while no window is open, robust multi-tab locking, per-field conflict merge/review UI, retries/backoff and idempotency keys, attachment sync, migration/version UI, storage quota/export recovery. |
| Backend and data | Express JWT API; versioned SQLite schema; one-time legacy JSON import; foreign-key ownership; transactional account/session/item writes; item upsert by client ID; soft archive; per-user access; authenticated SSE notifications. | Tenant hierarchy and role authorization; stock and purchasing tables; distributed rate-limit storage; structured logging/metrics; request IDs; idempotency; backup/restore/export endpoints and operational runbooks. |
| Files and scanning | Image input exists on the add-item form. | Binary file storage, image resizing, upload validation/virus scanning, barcode/QR camera workflow, OCR, file API and retention policy. |
| Design system and accessibility | Dark/light/auto tokens, named font stacks with fallbacks, keyboard-operable item cards, visible sync status and focus outlines. | Licensed local Montserrat/Eras Demi/Sakana font files were not supplied; the browser therefore uses fallbacks. Full keyboard audit, screen-reader review, WCAG contrast audit, command palette, shortcuts, toast queue, skeletons and all-page error/empty states remain. |
| Mobile and deployment | PWA manifest/service worker, Capacitor config, allowlist-only mobile web bundle, configurable API base, Docker files and several static hosting configs. | Native device permission flows, native build/test automation, push notifications, CSP/security headers, deployment smoke tests and tested upgrades. |
| Tests and operations | JavaScript syntax checks; integration coverage for authentication/session revocation, SQLite import/transactions, and Cloudflare Worker routing. | Broader domain/e2e/accessibility coverage, backup restore drills, CSV fixture tests, migration upgrade matrix, audit retention, structured logs, monitoring and release pipeline. |

### Gap → fix checklist

- [x] Establish IndexedDB item storage and migrate existing browser data once.
- [x] Persist local create/update/archive mutations and retry them when online.
- [x] Expose a visible online/offline/pending/syncing/error status.
- [x] Avoid overwriting pending local edits during a remote refresh; reconcile by `updatedAt`.
- [x] Add authenticated server-sent inventory change events and client reconnect.
- [x] Replace sample seeded inventory/emoji placeholders with an empty editable workspace and inline SVG placeholder.
- [x] Remove Supabase runtime integration and externally loaded font dependency.
- [x] Make local dev API routing and Python SSE proxy use the actual workspace path.
- [x] Add Capacitor build scripts and stage only public web assets outside the repository root.
- [x] Replace JSON runtime with an initial versioned SQLite schema, transactional routes, foreign keys and legacy import.
- [ ] Add purchasing, locations, batches, movements, transfers, sales, returns and disposal/approval modules.
- [ ] Add bulk import/export, barcode scanning, file storage, backups, restore and export APIs.
- [ ] Add role-based authorization, distributed rate limits, production logging and broader domain tests.

## 2. Architecture and folder tree

**Current runtime:** static HTML/CSS/JavaScript client → IndexedDB and a
localStorage compatibility cache → authenticated Express API → SQLite database.
The service worker caches the app shell and asks open clients to flush the write
queue. SSE is used for change notifications; inventory is not polled.

```text
.
├── index.html / auth.html / inventory.html / add-item.html / analytics.html / reports.html
├── app.js                 shared UI, SVG registry, theme, status, contacts
├── data.js                IndexedDB repository, write queue, API sync, SSE
├── config.js              per-deployment API base
├── scripts/build-web.js   stages only public files in www/ for Capacitor
├── dashboard.js           dashboard calculations and charts
├── inventory.js           search, filter, list/grid, detail and archive
├── add-item.js            item entry and edit
├── analytics.js / reports.js
├── style.css / manifest.json / service-worker.js / capacitor.config.json
├── icons/
├── backend/
│   ├── src/server.js      Express auth, item API and SSE
│   ├── src/database.js    SQLite schema and one-time JSON importer
│   └── db.json            legacy import source; runtime uses otarafiles.sqlite
└── README.md
```

**Target as the system grows:** keep the current web client and Capacitor shell;
add `src/domain/` for shared inventory rules, `src/storage/` for IndexedDB and
native SQLite adapters, `src/features/` for reusable UI, and
`backend/src/{routes,services,db,migrations,storage,auth}`. Keep UI-independent
domain rules shared instead of duplicating them in native screens.

## 3. Design tokens, fonts and icons

- Type roles: UI/body `Montserrat`, display/headings `Eras Demi`, brand/accent
  `Sakana`, each followed by system sans-serif fallbacks. No font binaries were
  included in the project; use licensed local font files before expecting the
  named faces to render. No remote font request is made.
- `style.css` defines a dark base, light theme, automatic `prefers-color-scheme`,
  spacing steps, motion, radius, elevation and semantic color variables.
- The top-bar control cycles `auto → light → dark`; the preference is persisted.
- `iconSvg()` in `app.js` is the shared inline SVG registry entry point. Icons
  use `currentColor`; missing product images use the box SVG, never emoji.
- Dashboard and analytics charts use the small local SVG renderer in `app.js`;
  they need no CDN or runtime chart package.

## 4. Database schema

### Implemented now

IndexedDB database `otarafiles`:

- `items` keyed by `id`: existing item fields plus `updatedAt` and optional
  `archivedAt`.
- `writeQueue` keyed by mutation `id`, indexed by `createdAt`: `operation`,
  `itemId`, `payload`, `createdAt`.

The compatibility cache uses `otarafiles_inventory`. Existing data is migrated
from that cache if the IndexedDB item store is empty. The server stores `users`,
`items` and `sessions` in `backend/otarafiles.sqlite` by default. Its versioned
schema uses foreign keys and WAL mode; legacy records are imported once from
`backend/db.json`, which remains unchanged. SQLite suits a persistent
single-instance deployment, not horizontally scaled concurrent writers.

### Additional relational domain (not yet implemented)

| Table | Core columns / purpose |
|---|---|
| `users`, `roles`, `permissions`, `user_roles` | Identity, scoped access and role mapping. |
| `products`, `variants`, `categories` | Product master, attributes, SKU/barcode and editable classification. |
| `suppliers`, `product_suppliers` | Supplier records and product sourcing. |
| `locations` | Warehouses, stores and bins. |
| `stock_balances` | Quantity by variant, location and batch; derived/transactionally maintained. |
| `batches` | Lot code, received date, expiry and supplier reference. |
| `purchase_orders`, `purchase_order_lines` | Draft/approval/receipt lifecycle and expected quantities/costs. |
| `stock_movements` | Immutable receipt, issue, adjustment, transfer and return ledger. |
| `sales`, `sale_lines`, `returns`, `return_lines` | Sales and reverse movements. |
| `disposal_requests`, `disposal_lines`, `disposal_events` | Reason, evidence, request/review/approval, posting and final disposal log. |
| `declutter_rules` | Editable thresholds and schedule for dead stock/slow movers. |
| `audit_events` | Actor, action, entity, before/after, reason and timestamp. |
| `attachments`, `sync_changes` | File metadata and replayable/idempotent sync change stream. |

Use UUID identifiers, UTC timestamps, foreign keys, unique `(tenant_id, sku)`
and `(tenant_id, barcode)` constraints, integer quantities in the smallest
supported unit, and database transactions around every stock movement.

## 5. API routes

### Present

| Method and route | Auth | Current behavior |
|---|---|---|
| `POST /api/auth/register` | No | Basic email/name/password validation; returns a JWT. |
| `POST /api/auth/login` | No | Verifies password and returns a JWT. |
| `GET /api/me` | Bearer JWT | Returns the token claims. |
| `GET /api/items` | Bearer JWT | Returns item records including archive tombstones for sync reconciliation. |
| `POST /api/items` | Bearer JWT | Validated client-ID upsert (legacy create surface). |
| `PUT /api/items/:id` | Bearer JWT | Validated upsert used by offline queue. |
| `DELETE /api/items/:id` | Bearer JWT | Sets `archivedAt`, preserving the row. |
| `GET /api/events` | Bearer JWT | SSE inventory-change notification stream. |

### Required next

`/api/products`, `/api/variants`, `/api/categories`, `/api/suppliers`,
`/api/locations`, `/api/batches`, `/api/purchase-orders`,
`/api/stock-movements`, `/api/transfers`, `/api/sales`, `/api/returns`,
`/api/disposals` (request/review/approve/post), `/api/declutter-rules`,
`/api/imports`, `/api/exports`, `/api/attachments`, `/api/audit`,
`/api/backups`, `/api/restore`, and `/api/sync` with cursor, idempotency and
conflict records. These routes do not exist yet.

## 6. Component inventory

**Present:** shared sidebar/top bar, dashboard KPI/chart cards, inventory
filters and grid/list, item detail modal, add/edit form, analytics charts,
printable report, toast helper, SVG placeholder registry, theme toggle, sync
status, PWA shell.

**Missing product surfaces:** product/variant editor, stock ledger and
adjustment form, location and transfer workflows, supplier and PO workspace,
batch/expiry view, sale/return forms, disposal approval inbox/log, import
wizard, export/backup/restore settings, audit viewer, user/role editor,
command palette, global search, help/error pages, and offline conflict review.

## 7. Offline and sync strategy

1. UI updates the compatibility cache optimistically; IndexedDB is the durable
   local record store and mutation queue.
2. Create/update/archive operations are persisted locally before network sync.
   An authenticated bearer token is required to send queued mutations.
3. On reconnect, the ordered queue is replayed with stable item IDs. The server
   upserts by ID; successful operations are removed from the queue.
4. Remote refresh merges local and server records by `updatedAt`; items with a
   queued local mutation are retained locally. This is a basic last-write-wins
   foundation, not a complete multi-field merge or user-mediated conflict flow.
5. Authenticated SSE messages trigger a refresh, and the stream reconnects after
   disconnect. The UI reports offline, pending, syncing, synced, local-only or
   error state.
6. Background Sync wakes open clients to flush. It cannot complete work without
   a client and an authenticated session; a secure native/background sync
   strategy and retry backoff still need implementation.
7. Service worker caches same-origin app assets/navigation, not API responses.
   API calls return explicit offline `503` responses. IndexedDB storage/export
   recovery for quota exhaustion remains to be implemented.

## 8. Store and disposal module specification

The intended workflow is: products/variants define SKU, barcode, unit and
reorder policy; location balances are updated only through immutable stock
movements; batches record expiry and supplier receipt; purchase orders move
through draft → submitted → approved → partially/fully received; transfers
create paired source/destination movements; sales and returns create auditable
issues/receipts.

Disposal must be a separate workflow, never a direct delete: requester selects
damaged, expired, obsolete or return-to-supplier reason, affected location/batch
and quantity, adds evidence, then submits. A different authorized approver
reviews and approves/rejects with a reason. Posting creates the stock movement
and immutable disposal log. Detect dead stock and slow movers from configurable
last-movement/turnover thresholds; show candidates for review. Bulk purge must
be permission-gated, previewed, backed up and limited to already archived
records. Scheduled declutter rules create review candidates rather than silently
removing stock.

Required metrics: stock value (quantity × cost by location), turnover
(period issues ÷ average stock), shrinkage (unexplained negative adjustment
value), low-stock/reorder alerts, expiry windows, dead-stock value and disposal
by reason. These are specifications only; the module and calculations are not
implemented yet.

## 9. Build order

1. Add tenant/role authorization, stock-domain tables and backup/restore tests
   to the versioned SQLite schema.
2. Add product/variant/category/SKU/barcode and location/balance models.
3. Implement stock movement ledger, batches/expiry, transfers and audit events.
4. Implement supplier and purchase order approval/receiving.
5. Implement sales, returns, low-stock and valuation metrics.
6. Implement disposal approvals, declutter rules and reporting.
7. Add CSV/XLSX validation/import/export, image storage and barcode/QR capture.
8. Complete sync cursor/idempotency, conflict review/merge queue and offline
   attachment handling across web and native clients.
9. Add role enforcement, rate limits, logging, backup/restore operations,
   security headers and user/admin settings.
10. Add unit/API/e2e/accessibility tests; validate native Android/iOS builds,
    responsive layouts and measured load/interaction budgets.

## 10. Run and validate

```bash
# Terminal 1: API
cd backend
npm install
npm start

# Terminal 2: web client + local /api proxy and SSE support
python server.py
```

Open `http://localhost:8000`. Set `JWT_SECRET` to a strong secret outside local
development. For a production web deployment, set `window.OTARAFILES_API_BASE`
in `config.js` when the API is not same-origin. For Capacitor, set the
`OTARAFILES_API_BASE` environment variable before building the bundle.
For Vercel, configure the `API_ORIGIN` project variable to the backend's HTTPS
origin without an `/api` suffix; the `/api/*` serverless proxy uses that value.
Back up both `backend/db.json` and the configured SQLite file before migration;
the legacy source is retained after import. Automated backup and restore are
not implemented.

`npm run check` verifies JavaScript syntax. `npm run build:web` creates the
allowlist-only `www/` bundle for Capacitor. Set `OTARAFILES_API_BASE` before
`npm run cap:sync` when building a mobile client. It is not a substitute for the
missing automated behavior, API, accessibility and native-client tests listed
above.
See [mobile-build.md](./mobile-build.md) for one-time Android/iOS setup and
device API configuration.

Support: [skypro1@atomicmail.io](mailto:skypro1@atomicmail.io) ·
[+254 705 995 775](tel:+254705995775)

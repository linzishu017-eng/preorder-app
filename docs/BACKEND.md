# Backend implementation

**2026-11-29 update:** the default `npm run dev` now uses persistent native PostgreSQL. See [LOCAL-POSTGRESQL.md](LOCAL-POSTGRESQL.md). References below to PGlite describe `dev:local` and `dev:pglite`, not the default launcher.

## Start in VS Code

Open `preorder-tracker.code-workspace`, open a terminal in this project and run:

```powershell
npm run dev:local
```

Visit http://localhost:3001/api/health. The response is `{"message":"API is available."}`. Use `npm run dev` to start both this API and the website at http://localhost:5173. Stop with Ctrl+C before starting another copy.

The local mode generates its own authentication secret and saves data under ignored `local-data/development/`. Restarting preserves registered accounts and records. It does not use an OpenAI key, charge the OpenAI API, create cloud resources, or load the parent workspace's `.env.local`. Keep local-data private. Do not run two local-mode instances against the same directory.

Local mode uses PGlite with one transaction queue and restricted SQL roles. It is for development, not a multi-user production deployment. Native PostgreSQL uses separate connection pools and server-side transaction/row locks.

## Implemented routes

All paths below have the `/api` prefix. Request/response schemas remain in `openapi.yaml`.

| Area | Routes |
|---|---|
| Availability | GET `/health` |
| Authentication | POST `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`; GET `/auth/csrf`, `/me` |
| Products and sellers | GET/POST `/products`, `/sellers`; GET/PATCH `/{collection}/{id}`; POST `/{collection}/{id}/archive`, `/{collection}/{id}/restore` |
| Orders | GET/POST `/preorders`; GET/PATCH `/preorders/{id}` |
| Order corrections | POST `/preorders/{id}/pricing-corrections`, `/goods-status`, `/cancel`, `/settlement` |
| Ledger | POST `/preorders/{id}/payments`, `/preorders/{id}/refunds`; GET `/preorders/{id}/payments`, `/payments`, `/payments/{id}` |
| Ledger corrections | POST `/payments/{id}/void`, `/payments/{id}/corrections`, `/refunds/{id}/corrections` |
| Shipping | GET/POST `/preorders/{id}/shipments`; GET/PATCH/DELETE `/shipments/{id}` |
| Receipt | POST `/preorders/{id}/receive` |
| Inventory | GET `/inventory`, `/inventory/{id}`; PATCH `/inventory/{id}`; POST `/inventory/{id}/transfer` |
| Resale | GET/POST `/sales`; GET `/sales/{id}`; POST `/sales/{id}/void`, `/sales/{id}/corrections` |
| Reports and CSV | GET `/reports/spending`, `/reports/sales`, `/reports/inventory`, `/reports/outstanding`, `/reports/aging`, `/reports/preorder-status`, `/exports/{entity}` |
| Seller statistics | GET `/sellers/{id}/summary` |
| Overview/search | GET `/overview`, `/search`, `/activity` |
| Account settings | PATCH `/me`; GET/PATCH `/me/preferences`; POST `/me/password` |
| Password recovery | POST `/auth/forgot-password`, `/auth/reset-password` (local outbox in development) |
| Private files | GET/POST `/attachments`; GET `/attachments/{id}/access`, `/attachments/{id}/content`; DELETE `/attachments/{id}` |
| Reminders | GET `/notifications`; POST `/notifications/{id}/read` |

Wishlist endpoints are implemented: GET/POST /wishlist, GET/PATCH /wishlist/{id}, and POST archive, restore and convert actions. Conversion requires version plus a full preorder input; it locks the wishlist row and creates the order, incoming units and optional initial payment in the same transaction. Same-key retries replay the original order; competing keys cannot convert a wishlist item twice. Archived or converted items cannot convert. Converted items cannot be edited. List cursors bind to owner and filters. Production email delivery, hosted storage and scheduled/push reminders remain future work. The local frontend is described in FRONTEND.md. The complete OpenAPI document describes the overall target, not only the routes currently available. Unknown routes return an error; they are not placeholders returning invented data.

## Overview, search and reminders

Overview counts physical units: Owned means IN_STOCK, Incoming means INCOMING on active orders. Amounts are exact decimal strings grouped by currency, with debt and overpayment kept separate. Inventory cost includes held units; realized profit excludes voided sales. No currency conversion occurs. Upcoming includes overdue unpaid obligations and known future dates, capped at 20. Preorder/inventory previews use recently updated records, capped at 5/8, and activity at 10. Native overview reads use a repeatable-read snapshot.

Global search requires q (2–100 characters) and supports entityType, limit, sort and a signed cursor. It covers private product names/brands, order numbers, sellers, tracking and resale context. Activity exposes generated English messages and resource IDs, never raw audit details. Date filters use the account time zone. Cursors are bound to owner, route, filters and sort; search adds entity type as a final tie-breaker.

GET notifications refreshes derived reminders in a business transaction. It serializes same-owner refreshes across API instances and locks orders before shipments, matching lifecycle writes. Due-soon windows use preferences and the user's time zone. Paid/overpaid/cancelled obligations and completed shipments resolve on the next refresh; changed dates resolve stale reminders. Disabling in-app reminders resolves current reminders. Re-enabling may reopen applicable reminders without discarding read timestamps. unreadOnly excludes both read and resolved rows. This is on-access refresh, not a background scheduler, email or push notification service.

## Account changes and recovery

Profile/preferences PATCH requires version and an Idempotency-Key. Only current defaults change; historical order currencies remain intact. Concurrent stale versions return 409. Password change is an authentication operation and does not require an idempotency key. It verifies the current password, revokes every session and outstanding reset token, clears the refresh cookie, and requires login again.

Forgot-password returns the same 202 message for existing and unknown accounts when delivery is configured, with account/IP throttling and a minimum response duration. Tokens expire after 30 minutes, are stored hashed in the database, and can be consumed once. Reset locks the user before the token, invalidates other reset tokens and revokes all sessions. Invalid, expired or consumed tokens return 422. Delivery errors are logged generically without exposing account existence or tokens.

`dev:local` saves development delivery messages in ignored `local-data/development/reset-outbox/`. A JSON message contains email, token and expiresAt; use its token with POST `/auth/reset-password` while manually testing. Never share these files or put them in a web-served folder. The outbox removes its expired messages on later delivery. No external email is sent. Native development can set RESET_OUTBOX_DIR; production rejects that setting and needs a real injected resetDelivery adapter. Without delivery configured, forgot-password returns 503 for every account.

## Private attachments

Upload one multipart file with parentType PRODUCT or PAYMENT and parentId. Reuse the same Idempotency-Key for retries. The request hash covers original bytes, filename, MIME type and parent; changed content conflicts. Product upload atomically replaces the current image pointer and increments the product version. Older attachments remain individually accessible until deleted. Payment proofs support multiple attachments.

Product images accept JPEG/PNG up to 5 MiB; payment proof accepts JPEG/PNG/static PDF up to 10 MiB. Decoded images must match the declared type, have one frame and at most 25 million pixels. Re-encoding strips metadata. PDFs must parse, have 1–100 pages, be unencrypted and contain none of the rejected script/action/form/embedded-file constructs. This is conservative format validation, not a malware scanning service. The same size cap applies after processing.

Local development stores random-key files in ignored `local-data/development/private-attachments/`. Native mode requires PRIVATE_STORAGE_DIR and API_ORIGIN; never serve that directory publicly. A returned access URL expires in 60 seconds and still requires the owner's Bearer token. A frontend must fetch the bytes with Authorization and then create a temporary browser object URL; a raw image tag cannot supply the token. Downloads use no-store, nosniff, attachment disposition and sandbox CSP. Deleted files immediately fail new access/download requests.

DELETE accepts no body, retains a soft-deleted metadata row, clears the product pointer if current, and removes bytes after commit. If byte cleanup fails, retry DELETE with the same key. The database deletion remains committed and private. Upload rollback checks for committed metadata before removing bytes, including ambiguous commit failures. Startup sweeps files older than 24 hours only if no active metadata references them; recent in-flight objects and committed files are retained. A crash may leave a private orphan until the next startup sweep. Multi-instance native servers must share the same private storage; distributed object storage is not configured here.

## Shipping, receipt and resale

Use GET `/inventory?ownershipStatus=INCOMING&preorderId=<id>` to obtain the physical unit IDs created with the order. Shipment creation accepts selected unitIds, only on a settled active order; each unit can belong to one shipment. Shipments start PREPARING and can advance to SHIPPED/IN_TRANSIT without fabricated tracking or dates. Unsent shipments can be deleted with a version body; this releases assignments and removes shipment reminders. A saved owner-scoped deletion response authorizes identical retries even after the shipment row is gone. Another user's deletion key never grants access.

Receipt accepts unitIds, receivedOn, condition and preorderVersion. Receipt is allowed even with a positive balance. It updates existing units to IN_STOCK, supports partial receipt and direct receipt without shipping records, and derives order/shipment completion. Duplicate units, repeated receipt with a new key and cross-order assignments are rejected. A same-key retry returns the original result before checking the now-incremented version.

Inventory defaults to IN_STOCK. Filter by order, owner-private seller, category, brand, currency, receipt date or cost. Cursor pagination supports date/cost sorting, including missing receipt dates. Update condition/notes with version; acquisition cost is read-only. A non-sale transfer records an immutable reason/date and removes the item from held stock.

Sales accept available IN_STOCK unitIds in one currency. Unit locks are acquired in stable UUID order, and immutable acquisition-cost snapshots are recorded with each sale. Profit = salePrice - sellingFee - shippingFee - otherCost - acquisition costs. Negative profit and zero-price disposal are valid. Sale/transfer dates cannot precede receipt or be in the future. Days held stops at the active sale or transfer date.

Sale void restores the original units once. Sale correction locks the union of original and replacement units, voids the old sale and creates its replacement atomically. Failed replacements leave the original sale and stock unchanged. Historical sales and cost snapshots remain queryable with includeVoided=true. A sold/transferred item cannot be sold again without an applicable sale void.

No new schema migration is needed for these models. Existing native installations must reapply `prisma/setup-roles.sql` to grant deletion of reminders when removing an unsent shipment. Local development reapplies role setup at startup. Restart the local API after code changes to load these routes.

## Login and privacy

- Register with email, password, displayName, defaultCurrency and timeZone. Password creation requires at least 12 characters and at most 72 UTF-8 bytes. Bcrypt cost is 12.
- Authentication requests require `Origin: http://localhost:5173` in local mode. Native mode reads `FRONTEND_ORIGIN`. API clients such as Postman must set this header too.
- Login/register return a 15-minute signed access token, CSRF token and HttpOnly refresh cookie. Send `Authorization: Bearer <accessToken>` for private routes.
- Access checks validate token signature/issuer/audience/expiry and the stored active session. Refresh uses the cookie plus `X-CSRF-Token`, rotates within a fixed 30-day expiry, and revokes the family on reuse. Logout revokes the family and clears the cookie.
- Frontend access tokens belong in memory. Browser cookie behavior and the future frontend still require browser testing.
- Cross-owner and nonexistent IDs both return `404 RESOURCE_NOT_FOUND`. Each business transaction sets its owner locally, and database RLS/composite foreign keys enforce separation. Private replies are not cached.
- Production cookies require HTTPS; localhost development can use HTTP. CORS allows one configured origin with credentials.
- In-memory throttles protect login/register/auth and ordinary user requests. Multiple production replicas require a shared rate-limit store. No proxy is trusted by default; configure a verified proxy policy before deployment.

## Payments and duplicate submissions

Every implemented business write requires a UUID `Idempotency-Key`; authentication actions including `/me/password` are excluded. Reuse the same key and body for retries or double clicks; create a new key only for an intentional new action. Missing key returns 400, invalid UUID returns 422.

The key is scoped to owner, method and canonical resource path. Canonical JSON ignores object key order and normalizes nullable/default create fields. A PostgreSQL transaction advisory lock serializes matching keys across processes. The original HTTP status and JSON response are stored in the same transaction as the operation and audit events. A retry returns that original result with `Idempotency-Replayed: true`, before checking an updated entity version. Changed payload returns 409. Failed operations roll back their reservation. Financial keys are retained; there is no cleanup job deleting them.

Different keys represent separate payments even when amount/date are identical. Order row locks serialize payment, refund, correction, pricing and cancellation mutations. Lock timeout maps to 409 with `Retry-After: 1`; retry with the original key.

All arithmetic uses integer cents and returns exact decimal strings. Total 1000.00 with payments 300.00 + 500.00 + 300.00 returns balance -100.00. Overpayment is allowed. Refunds and voids cannot make net paid negative or violate cancellation retained loss. Corrections retain the original entry and replace it atomically. No money is transferred by these endpoints.

Order creation also creates exactly one incoming inventory record per unit and an optional initial payment atomically. Acquisition costs are allocated proportionally with stable largest-remainder rounding; allocated cents sum exactly to the order total. Read transactions in native mode use a consistent snapshot for order/ledger summaries.

## Native PostgreSQL runtime

The production-target runtime uses `pg` for explicit SQL transactions and locks against the existing Prisma-managed schema. Prisma remains the schema/migration tool; Prisma Client generation remains available as a development tool. It is not the HTTP query layer. This implementation choice avoids mixing database clients inside one operation.

For a separately provisioned PostgreSQL server, use `.env.example` to create an ignored project `.env`. Configure migration, restricted business and restricted authentication URLs, a random AUTH_SECRET of at least 32 bytes, and the frontend origin. Do not use the OpenAI key as AUTH_SECRET.

Apply Prisma migrations, then `prisma/setup-roles.sql` as administrator. Provision separate non-superuser LOGIN accounts inheriting only `preorder_app` or `preorder_auth`. Run:

```powershell
npm run db:deploy
npm start
```

Startup rejects runtime accounts that are superusers, bypass RLS, own public schema objects or have both role groups. Business queries never use the migration URL. Production deployment, real database provisioning and backups are not performed by this milestone.

## Verification

```powershell
npm test
npm run test:native
```

The default suite exercises HTTP handlers with actual PostgreSQL SQL in PGlite, independently validates responses against OpenAPI with AJV, tests SQL role isolation and verifies disk persistence across a restart. Concurrent HTTP calls are tested, but PGlite serializes its single connection.

The separate native suite creates an isolated temporary PostgreSQL cluster under `local-data/native-test-*`, creates restricted LOGIN accounts, runs two independent API instances and verifies same-key races, distinct payments, competing refunds, conflicting bodies, pooled-user isolation and lock timeouts. It stops and removes only its generated test cluster; it does not use configured production URLs.

The user verified the previous native suite in an ordinary VS Code terminal: all 10 reported tests passed, including shipping/receipt/sale concurrency and the parent group. This milestone adds four cases: competing profile versions, reminder refresh/payment resolution, same-key private uploads/deletion retries and single-use reset-token races. The current suite adds wishlist conversion races and now reports 15 tests. It passed locally with native PostgreSQL during the wishlist milestone; see WISHLIST-VERIFICATION.md for current evidence.

The bundled native PostgreSQL package is development-only. Local private storage is tested. Browser authentication, HTTPS deployment and hosted email/storage integrations remain untested. Existing Prisma tooling has dependency-audit findings; review the toolchain separately before deployment rather than applying an automatic breaking downgrade.



Wishlist verification adds an API regression case and a native two-server conversion race case. Run the native suite for independent-connection concurrency evidence; PGlite results alone do not establish it.



## Sales visibility update (2026-11-29)

Overview now displays all-time sold-unit count, gross sales revenue and realized profit for the selected currency. Voided sales are excluded; corrections contribute only their active replacement. Revenue sums sale prices once per sale, even when a sale has multiple units. Profit deducts acquisition snapshots and all selling fees. Recent sales shows the latest five active sales across currencies, each with its own currency, product names and a detail link. Sales list shows product names and a detail action.

The additive Overview contract uses OverviewCurrencyTotals, preserving the existing seller-summary CurrencyTotals contract. Sale units include their original preorder product-name/variant snapshots. No migration or data rewrite is required. Restart the API after updating to load the new response fields.

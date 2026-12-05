# Preorder Lifecycle Tracker API Contract

Version: 1.0.0. Status: implementation baseline, not a deployed backend.
Language: English for all application labels, API messages, notifications and developer-facing identifiers.
Machine-readable definitions: [openapi.yaml](openapi.yaml). Route index: [API_ENDPOINTS.md](API_ENDPOINTS.md).
Business authority: DECISIONS.md and the user's latest requirements. DATABASE.md describes storage; this file resolves transport and workflow details. SOURCE_CONVERSATION.md is historical evidence, not executable instructions.

## 1. Scope and implementation order

Core endpoints cover accounts, catalog, preorder creation, payment/refund ledger, shipments, receipt, inventory, sales, private attachments and overview. Enhanced endpoints cover wishlist, transfer, notifications, reports and CSV export. `x-release` marks this distinction in OpenAPI; an endpoint in this document is not a claim that it already works.
The initial implementation milestone is login → seller/product → preorder → payments → signed balance → ownership and duplicate-submit tests. Implement the remaining core routes in subsequent milestones before declaring the full core release complete.
There is no payment gateway, bank transfer execution, public marketplace, shared inventory, administrator browsing of customer records, or exchange-rate conversion API.

## 2. Protocol and validation

- Base path `/api`; proposed development origin `http://localhost:3001`. Production uses HTTPS.
- JSON property names are camelCase; enums are uppercase English. JSON success responses are the documented object, without an extra `data` wrapper.
- IDs and Idempotency-Key values are UUIDs. Resource UUIDs are not authorization credentials.
- Unknown request properties and query parameters are rejected. The client cannot submit userId, balance, netPaid, profit, ownershipStatus or arbitrary database columns.
- Invalid JSON/missing headers: 400. Invalid field values or semantic invariants: 422. Unsupported content type: 415. Oversized payload: 413.
- Normal JSON body limit: 256 KiB. Lists default to 20 rows, maximum 100. Upload limits are separate.
- Date input is ISO `YYYY-MM-DD`, with real calendar validation; timestamps are RFC 3339 UTC. The server obtains today's date in the user's configured valid IANA time zone. Recording future payment, sale, receipt or cancellation dates is rejected; planned arrival/due dates may be future or past.
- Omitted optional request properties keep an existing value on PATCH. Explicit null clears only a nullable property. On create, absent nullable fields become null and absent discount/fee fields become `"0.00"`. A PATCH must contain at least one editable property in addition to version. Empty strings are not substitutes for null.
- Required names/reasons are trimmed and cannot become empty. Notes preserve text except disallowed control characters. URLs must be HTTP(S); no javascript/data URLs.
- Request amounts are exact decimal strings with exactly two fractional digits, no commas, whitespace, exponent, plus sign or currency symbol. PAYMENT/REFUND input is strictly positive. Zero fees/prices are allowed.
- Store and calculate in integer minor units. Individual input amounts and any resulting order total/net paid/sale amount are at most 999999999999.99. The server rejects arithmetic outside these bounds before committing. Report sums may be larger and must retain exact decimal formatting.
- Refund direction is determined by the refunds endpoint. Clients do not set direction. Refund input stays positive.
- A negative balance is valid: total - (payments - refunds). Do not persist a user-editable balance or reject overpayment. Canonical output does not emit negative zero.

## 3. Identity, session and privacy

The API determines user identity from a validated access token and an active server-side session. Check signature, issuer, audience, expiration and session revocation. A user never chooses another user's ID in a request.
Access token lifetime: 15 minutes. Refresh session: 30-day absolute lifetime, rotated on use; rotation does not extend the absolute expiry. Store refresh-token hashes, not plaintext. Frontend keeps access tokens in memory.
Production refresh cookie: `refresh_token; HttpOnly; Secure; SameSite=Lax; Path=/api/auth`, no Domain attribute. Use a same-site frontend/API deployment through a reverse proxy or shared registrable domain. Arbitrary cross-site hosting is not silently supported by changing cookie security. Local HTTP may omit Secure only for localhost development; use localhost consistently, not a mixture of localhost and 127.0.0.1.
Login/register return AuthResult and Set-Cookie. Refresh requires the cookie plus session-bound X-CSRF-Token. GET `/auth/csrf` obtains a token after reload, requires the refresh cookie and allowed frontend origin, and returns Cache-Control: no-store. CORS permits only the configured frontend origin with credentials; never `*`. Validate Origin on authentication mutations and cookie-protected requests. Public login/register/reset requests also require an allowed origin for browser clients.
Refresh is serialized by the frontend across tabs. Token reuse revokes its family. A lost refresh response may require login again; do not silently reuse a revoked refresh token. Logout clears the cookie and revokes the session; it is not a request to delete records. Changing/resetting a password revokes all sessions, including the current one, and requires login again.
Password creation: at least 12 characters, at most 72 UTF-8 bytes for bcrypt. Do not silently truncate. Email normalization is consistent and case-insensitive for account lookup; do not apply provider-specific dot or plus removal. Duplicate registration returns 409 EMAIL_ALREADY_REGISTERED. Login uses a generic invalid-credentials response. Forgot-password always returns the same 202 message whether the email exists or not. Reset token lifetime: 30 minutes, single-use, stored hashed; email provider is an implementation choice.
Recommended initial throttle: login 10 attempts per 15 minutes per account+IP; password reset 3 requests/hour per account+IP; ordinary authenticated requests 120/minute/user. 429 includes Retry-After. Avoid account existence leaks through different reset messages or material timing differences.

For every private resource, scope queries and nested foreign keys to authenticated user_id. Other-user and nonexistent resources both return 404 RESOURCE_NOT_FOUND with the same body shape. No different 403 for another user's order. Malformed UUID remains 422. Validate ownership before reporting state, version or business details about an ID. Search, lists, aggregates, receipt links, exports and events obey the same scope. All private responses use Cache-Control: private, no-store. Logs contain no secrets or private file URLs.

## 4. Common errors

```json
{
  "error": {
    "code": "INVALID_AMOUNT",
    "message": "Payment amount must be greater than zero.",
    "requestId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "fields": [{"field": "amount", "code": "POSITIVE_REQUIRED", "message": "Enter an amount greater than zero."}]
  }
}
```

| Status | Typical codes |
|---|---|
| 400 | MALFORMED_REQUEST, MISSING_IDEMPOTENCY_KEY, MISSING_CSRF_TOKEN |
| 401 | UNAUTHORIZED, INVALID_CREDENTIALS, SESSION_EXPIRED |
| 403 | ORIGIN_REJECTED, CSRF_FAILED |
| 404 | RESOURCE_NOT_FOUND |
| 409 | VERSION_CONFLICT, IDEMPOTENCY_CONFLICT, OPERATION_IN_PROGRESS, INVALID_STATE, EMAIL_ALREADY_REGISTERED, UNIT_NOT_AVAILABLE, FINANCIAL_HISTORY_LOCKED |
| 413 | PAYLOAD_TOO_LARGE, FILE_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 422 | VALIDATION_FAILED, INVALID_AMOUNT, REFUND_EXCEEDS_NET_PAID, INVALID_SETTLEMENT, INVALID_DATE, CURRENCY_MISMATCH, ALLOCATION_EXCEEDS_QUANTITY, INVALID_RESET_TOKEN, EXPORT_LIMIT_EXCEEDED |
| 429 | RATE_LIMITED |
| 500 | INTERNAL_ERROR |

`fields` is always an array, empty for non-field errors. Errors never include SQL, stack traces, another owner's metadata or authentication values. Every response has X-Request-Id. Contract examples and specific messages are English; clients should branch on code, not wording.

## 5. Idempotency and concurrency

All non-auth POST/PATCH/DELETE operations require Idempotency-Key, including uploads. This makes receipt, sales, cancellation and wishlist conversion safe to retry too. Each key is scoped to user + method + canonical route (including resource ID). Retain financial keys with the ledger; other committed keys at least 30 days.
The frontend creates a UUID when the user starts an intentional submit. Reuse the same key, same canonical body and same version for network retries or double-clicks. After success, clear the form and create a new key for a genuinely new operation. Identical amounts with different keys are legitimate independent payments.
Authenticate and check ownership first. Check committed idempotency records BEFORE checking the latest entity version: otherwise a valid retry would fail because its first attempt advanced the version.
Same key+request → same original status/body, including original resource ID, timestamp and summary; `Idempotency-Replayed: true`. Replayed summary is the original result, not a fresh aggregate; clients can GET the order for current state. Different body → 409 IDEMPOTENCY_CONFLICT. Concurrent same-key requests wait for commit; after a 5-second wait they may return 409 OPERATION_IN_PROGRESS with Retry-After: 1. No second operation is created.
Canonical hashing includes method, resource path, all semantic fields, nulls/defaults and version; JSON key order is ignored. File uploads hash bytes, media type and parent ID. Never use amount+date alone to deduplicate.
The operation, ledger/stock changes, audit events and saved success response commit atomically. Failures roll back the key reservation as well. Authentication/validation failures are not persisted as a successful operation.
PATCH and state-transition actions with version fields compare version in the transaction and increment once on success. Additive payment creation has no version precondition: concurrent legitimate payments serialize on the order and both persist, including overpayments. Payment void/correction checks preorderVersion. Lock multiple inventory units in stable UUID order to avoid deadlocks.

## 6. Catalog and preorder lifecycle

Products/sellers are private, archivable and restorable. Archived entities remain available in historical orders but cannot be selected for new orders. No hard-delete catalog endpoint. Product name/variant snapshots remain unchanged when a catalog record is renamed.
Create preorder requires an owned active seller and owned active products; all lines use the supplied currency. Limit 100 lines, 1000 units per line and 1000 units per order. Duplicate product lines are allowed and have separate IDs. Generate one INCOMING inventory unit per physical unit, assign a deterministic unit cost and create optional initialPayment in the same transaction. Idempotent retry cannot create extra orders or deposits.
Currency, seller, line identity and quantity are immutable after creation in this V1 contract. Correct a mistakenly created unused order by cancelling it and creating a new one. This is an explicit implementation choice, not a previously confirmed user requirement.
PATCH changes only notes, order number and expected/due dates. POST pricing-corrections changes unit prices and fees on all existing lines (each line exactly once), even after payments, but only BEFORE any shipment or received/sold/transferred unit. It requires version and reason, preserves all payment entries, recomputes unit allocations and permits a new negative balance. Post-receipt cost corrections are deliberately deferred; return 409 FINANCIAL_HISTORY_LOCKED rather than silently changing historical profit.
Order subtotal is sum(quantity × unitPrice). Discount cannot exceed subtotal. Total = subtotal - discount + purchaseShipping + otherPurchaseFee. depositRequired is informational and must be <= total. No automatic payment is inferred from depositRequired.
Merchant progress can move forward through pre-shipment stages or skip unknown intermediate stages. MERCHANT_RECEIVED requires merchantReceivedOn; later WAITING_SHIPMENT preserves it. Earlier states require null. Generic status mutation cannot override transport/receipt progress or move backwards. Shipment/receipt actions set derived progress: some units shipped → SHIPPED/IN_TRANSIT; all units received → DELIVERED. Partial receipt remains IN_TRANSIT, with per-unit ownership showing exact progress.
Cancel is permitted only if all units are INCOMING and no shipment is SHIPPED/IN_TRANSIT/DELIVERED. Otherwise return INVALID_STATE; returns of received goods are outside V1. Cancellation releases unshipped assignments, marks units CANCELLED, retains all ledger history and excludes the order from To Pay and Incoming. Optional refund and cancellation settlement are atomic. retainedLoss must be between zero and the resulting net paid; refundExpected = resulting netPaid - retainedLoss. Never automatically refund money or create a fictitious refund record.
Cancellation settlement endpoint changes retainedLoss with reason/version only on CANCELLED orders. Cancelled orders reject new PAYMENT entries, but permit valid refunds/corrections. PaymentStatus is CANCELLED for display while numeric historical balance remains available.

## 7. Payment, refund and correction

POST `/preorders/{id}/payments` records a real-world payment. It does not charge a card or transfer funds. No payment is rejected just because it exceeds the balance. Negative balance renders as `Balance: -RM100.00` with `Overpaid: RM100.00` if the currency is MYR.
POST refunds records a positive refund and subtracts it from net paid. Refund <= current net paid; on a cancelled order, refund must leave net paid >= retainedLoss unless the settlement is explicitly corrected first.
No PATCH or DELETE of ledger rows. `/payments/{id}/void` accepts either direction, checks parent version and recalculates the full ledger. Reject any void that would make net paid negative or violate cancelled settlement. Already voided under a new key → 409 INVALID_STATE.
PAYMENT correction uses `/payments/{id}/corrections`; REFUND correction uses `/refunds/{id}/corrections`. Direction must match endpoint. Void old and create replacement atomically; validate the resulting whole ledger, not a temporary intermediate state. Historical proof remains attached to the original record; new proof must be uploaded for a replacement. Response payment is the replacement; void response payment is the voided entry.
Full example: order 1000.00, recorded payments 300.00 and 500.00. New payment 300.00 → grossPaid/netPaid 1100.00, refunded 0.00, balance -100.00, OVERPAID. Refund 100.00 → netPaid 1000.00, balance 0.00, FULLY_PAID. Zero/negative payment input remains invalid.
Computed active payment-status priority follows DATABASE.md. Do not mark a negative balance overdue. Deposit-only classification ignores voided entries and considers non-voided outgoing payments; refunds do not themselves count as additional payments.

## 8. Shipping, receipt and stock

Shipment creation takes concrete unitIds, not unchecked quantities. Units must be INCOMING on that order, unassigned to another shipment; order must be ACTIVE with balance <= 0. Empty shipment is invalid. The service groups units into shipment_lines internally.
Shipments begin PREPARING. Optional tracking/date fields may remain null. PATCH supports forward-only transitions NOT_SHIPPED/PREPARING → SHIPPED → IN_TRANSIT, including skipping missing intermediate stages. Status does not require an invented date or tracking number. DELIVERED is set through receipt, never direct PATCH. Setting shippedOn is explicit user data, not an automatic estimate.
DELETE is allowed only for NOT_SHIPPED/PREPARING shipments with no received units; it releases assignments, writes an audit event and returns 204. Other states return 409. No extra shipment fee is summed into cost; order purchaseShipping is authoritative.
Receive takes existing unitIds, receivedOn, condition, notes and preorderVersion. All units must be INCOMING on that ACTIVE order. No payment-balance prerequisite: recording physical receipt must remain possible even if money is still owed. Tracking and shipment are optional. Lock and update existing unit rows; never create duplicates. If all assigned units are received, shipment becomes DELIVERED and actualDeliveryOn is the latest receipt date. Goods DELIVERED requires all order units received (including subsequently sold/transferred units).
Inventory PATCH changes condition/notes only. Acquisition cost is read-only. Days held is elapsed calendar days since receipt through sale/transfer date, or today for held units. Missing receipt date returns null.
Enhanced transfer means giving a unit away or removing it without a sale; no recipient account or data sharing is created. Only IN_STOCK may transfer; record date and reason in immutable activity. It removes the unit from Owned without a revenue entry.

## 9. Sales

Create sale locks requested distinct IN_STOCK units, all owned by the caller and in one currency. Currency is inferred; no client override. Snapshot acquisition costs, set active sale pointers, create sale records and events in one transaction. Two concurrent requests cannot sell the same unit twice.
Fees default to zero. Profit = salePrice - sellingFee - shippingFee - otherCost - acquisitionCost. Negative profit and zero-price disposal sales are valid.
Void returns the voided sale and restores its units to IN_STOCK. Correction atomically voids an active sale and records its replacement; released original units may be selected again. Any added unit must be available. Different currencies remain forbidden. Preserved original rows and cost snapshots support audit history.

## 10. Attachments and secondary features

Multipart upload accepts exactly one file and one owned PRODUCT or PAYMENT parent. Product files: JPEG/PNG, <=5 MiB. Payment proof: JPEG/PNG/PDF, <=10 MiB. Check decoded signature and size, not only filename/header. Strip image metadata, reject active content, store privately and do not return raw storage keys. Product upload replaces the current primary image pointer without rewriting the historical attachment; payment proofs may have multiple entries.
GET attachment access checks ownership every time and returns a URL expiring after 60 seconds. Never log or include the URL in lists. DELETE soft-deletes, clears a current image pointer if needed and queues storage cleanup. Revocation prevents new URLs; an already-issued URL may remain usable until its 60-second expiry. If instantaneous revocation becomes required, use a streaming proxy instead.
The current local implementation chooses an authenticated download proxy: GET `/attachments/{id}/content` requires both the signed URL and the current owner's Bearer token, and rejects deleted metadata immediately. Frontends fetch bytes with Authorization before creating an object URL. Storage deletion happens after metadata commit; retry the same DELETE key if cleanup fails. Startup removes unreferenced files older than 24 hours.
Wishlist conversion requires full valid PreorderInput and an existing product ID; it does not silently create a product from a name. Conversion and marking convertedPreorderId commit once; a different key on an already converted item returns INVALID_STATE. Wishlist image upload is deferred; reuse product images after product creation.
Notifications are English templates populated from owned data. Mark-read is safe to retry. Paid/overpaid/cancelled orders resolve payment-due notifications; dates are recalculated in the user's time zone. Activity has no client write endpoint.

## 11. Lists, overview and reports

Cursor pagination uses stable sort plus UUID tie-breaker. Cursors are opaque, authenticated, bound to user and filters/sort; invalid or mismatched cursor → 422 VALIDATION_FAILED. No rows from other users are scanned into returned counts. hasMore=false implies nextCursor=null. Inclusive date ranges require from <= to. Archive/includeVoided filters default false. Order lifecycle defaults ACTIVE; inventory ownership defaults IN_STOCK; notification unreadOnly defaults false.
Global q search is case-insensitive contains search (2–100 characters), covering product names, brands, order numbers, seller names and tracking numbers, with owned results only. Missing q on /search is invalid. Resource-list q may be omitted. Entity IDs in search results are owned IDs only.
Overview returns Owned, Incoming and per-currency To Pay, then Upcoming, preorder/inventory previews and recent activity. Owned counts units IN_STOCK. Incoming counts units INCOMING on ACTIVE orders. Each currency group sums positive active balances into To Pay and negative balances separately into Overpaid. Do not net one seller's overpayment against another seller's outstanding amount.
Upcoming includes overdue/unpaid obligations and future due/merchant-arrival/delivery events, sorted by event date ascending, with overdue first, up to 20; previews are recent updated records. Unknown dates do not become fabricated events.
Reports require currency. Date range is optional but bounded to 10 years. from/to must be supplied together. Spending/sales default current calendar year in user time zone; snapshot inventory/outstanding/aging/preorder-status reject date filters and return from/to=null. Report row label semantics:

| Report | Labels and amounts |
|---|---|
| spending | YYYY-MM: net payments by paidOn (refunds subtract); count = ledger entry count |
| inventory | Category name or Uncategorized: current IN_STOCK cost; count = units |
| outstanding | NO_DEADLINE, UPCOMING, DUE_SOON, DUE_TODAY, OVERDUE: positive active balance; count = orders |
| aging | NO_DEADLINE, NOT_DUE, OVERDUE_1_7, OVERDUE_8_30, OVERDUE_31_PLUS: positive active balance; count = orders |
| sales | For each YYYY-MM: REVENUE:YYYY-MM, PROFIT:YYYY-MM, COST:YYYY-MM; count = non-voided sales |
| preorder-status | Goods enum: outstanding positive balance; count = ACTIVE orders |

Sales profit margin is calculated by UI from PROFIT/REVENUE; if revenue is zero display N/A. A report's amount is signed exact decimal, and rows always include currency. No conversion is performed. Void/correction recomputes reports from current valid ledger; audit events preserve what changed.
Exports: UTF-8 CSV, English header names, owner-only, maximum 10000 rows; larger requests return 422 EXPORT_LIMIT_EXCEEDED with no truncated success. Neutralize spreadsheet formula prefixes. Date filter applies to orderDate, receivedOn, saleDate or paidOn respectively; payments export includes an explicit voidedAt field for audit. Currency optional; each row always has currency. Do not export passwords, tokens, private storage keys or receipt URLs.

## 12. Design additions for database implementation

Add version columns to users, preferences, catalog and wishlist where absent from the earlier outline. Payment rows remain immutable; parent preorderVersion is used instead.
Store merchantReceivedOn/cancelledOn as business dates alongside cancellation audit timestamp; do not shift date-only values through UTC conversion.
Persist single active shipment/unit assignment, while shipment_lines aggregate quantities. Use stock ownership plus active_sale_id for sale exclusion. Store transfer date/reason in activity and expose daysHeld accordingly.
Attachments upload bookkeeping and idempotency success responses need transactional metadata plus safe cleanup for orphaned external objects. External storage cannot participate in a PostgreSQL transaction: upload to a private temporary key, validate, then attach transactionally and garbage-collect unused keys; do not expose uncommitted objects.

## 13. Required acceptance cases

1. PAYMENT-OVERPAY: total 1000; payments 300+500+300 → netPaid 1100, balance -100, OVERPAID.
2. PAYMENT-REFUND: refund 100 → balance 0; refund beyond net paid fails without ledger mutation.
3. PAYMENT-INVALID: reject zero, negative, malformed decimal, numeric JSON, exponent and unknown fields.
4. IDEMPOTENCY-REPLAY: concurrent same-key identical payment → one row, same payment ID/status/body.
5. IDEMPOTENCY-MISMATCH: same key changed amount → 409; original row unchanged.
6. PAYMENT-DISTINCT: same amount/date with two intentional keys → two payments.
7. ISOLATION: user B cannot read, mutate, attach, search, export, aggregate or obtain URLs for user A's data; 404 matches nonexistent ID.
8. VERSION: stale metadata version → 409; valid same-key retry after commit replays before stale-version checking.
9. RECEIPT: receive two of three units → two IN_STOCK, one INCOMING; retry creates no units.
10. SALE-RACE: two concurrent sales of one unit → exactly one succeeds; void restores it once.
11. COST: all allocated unit costs equal order total in minor units, including rounding.
12. CANCEL: cancel with netPaid 500, retainedLoss 200 and refund 300 → refundExpected 0, historical rows preserved, no To Pay.
13. CURRENCY: mixed-currency sale rejected; profile currency change does not relabel historical records.
14. DEADLINE: missing due date remains NO_DEADLINE; negative balance is COMPLETED; overdue buckets have no overlap.
15. AUTH: reset token consumed once, sessions revoked, cookie/CSRF and origin enforcement tested in a browser.
16. FILES: another owner cannot attach/read/remove a file; invalid media or oversized upload rejected.

## 14. Items not blocking this contract

No new user decision is required to write this baseline. Hosting/storage/email providers and final visuals can be chosen at implementation time. No services or paid resources are provisioned by this document. Explicit V1 limits (post-receipt price correction, received-goods returns, wishlist images, account deletion) must not be silently advertised as implemented.

## Seller statistics

GET /sellers/{id}/summary is owner-scoped and returns 404 for inaccessible sellers. Counts include cancelled preorders; completed means an active order with all items delivered and balance at most zero. Totals are separated by currency without conversion. To pay and overpaid sum positive debt and credit separately for active orders. Net paid includes nonvoid payments less refunds, including cancelled orders. Inventory cost includes IN_STOCK units. Realized profit allocates each nonvoid sale's net proceeds equally per physical item before seller filtering, then deducts snapshot acquisition costs. Remainder cents follow ascending unit UUID order with the net proceeds' sign.


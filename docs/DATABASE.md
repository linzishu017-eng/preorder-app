# Database design baseline

Status: designed from the imported requirements and the user's delegated design authority. No database has been provisioned and no migrations have been executed.
Stack: PostgreSQL with Prisma; Express owns authentication, authorization and business transactions.
Precedence: DECISIONS.md > API_CONTRACT.md (transport and lifecycle refinements) > this design > imported source conversation. API_CONTRACT.md section 12 records storage additions needed by the complete API.
All enum values, identifiers and application-facing text use English.

## 1. Shared conventions

- Primary keys: UUID. Business records have created_at and updated_at timestamptz.
- Every private business table has user_id. A user_id always comes from the authenticated session, never the request body.
- Money: bigint minor units. MYR 1000.00 is 100000. Supported initial currencies MYR, USD, CNY, SGD, GBP and EUR all use two minor digits.
- API amounts: decimal strings such as "300.00"; do not convert database bigint to an unsafe JavaScript Number. Parse and calculate exactly.
- Event timestamps use timestamptz. User-entered business dates use date. Due-day calculations use the user's stored IANA time zone.
- Required foreign keys use ON DELETE RESTRICT. Archiving preserves business history; no cascading deletion of payment or sales records.
- Changes requiring several rows use one database transaction. A failed transaction must leave no partial ledger, inventory or event writes.
- Mutable aggregates have version integer for optimistic concurrency. Clients send the version they edited; stale writes return 409.
- Text fields have application limits; monetary values have explicit maximums enforced in validation and database constraints before bigint overflow is possible.

## 2. Accounts and sessions

### users

id; email_normalized varchar(254) UNIQUE NOT NULL; password_hash NOT NULL; display_name varchar(100) NOT NULL; default_currency char(3) NOT NULL; time_zone NOT NULL; date_format; email_verified_at nullable; created_at; updated_at.
Normalize email consistently for account lookup. Store a password hash only. Default currency applies to new orders, never existing records.

### auth_sessions

id; user_id FK users; family_id UUID; refresh_token_hash UNIQUE; expires_at; revoked_at nullable; replaced_by_id nullable FK auth_sessions; created_at; last_used_at.
Store refresh-token hashes, rotate refresh tokens, and revoke the token family on detected reuse. Logout revokes the active session. Password reset revokes all sessions.
Access tokens are short-lived JWTs; refresh tokens use Secure, HttpOnly cookies with an explicit SameSite/CSRF policy in the API design.

### password_reset_tokens

id; user_id FK users; token_hash UNIQUE; expires_at; used_at nullable; created_at.
Tokens are single-use. Reset consumption and password update occur atomically. Never log plaintext tokens.

## 3. Catalog

### products

id; user_id; name varchar(200) NOT NULL; brand nullable; category nullable; variant nullable; sku nullable; description nullable; notes nullable; image_attachment_id nullable; archived_at nullable; timestamps.
Product names and SKU are not globally unique. A product is private to its owner, not a shared global catalog.

### sellers

id; user_id; name varchar(200) NOT NULL; platform nullable; contact nullable; website nullable; notes nullable; archived_at nullable; timestamps.
Seller statistics are calculated from orders and ledgers, not manually stored counters.

## 4. Orders

### preorders

id; user_id; seller_id; order_number nullable; currency char(3); order_date date NOT NULL; expected_merchant_arrival date nullable; merchant_received_at nullable; final_payment_due_date date nullable; discount_minor bigint default 0; purchase_shipping_minor bigint default 0; other_purchase_fee_minor bigint default 0; deposit_required_minor bigint nullable; lifecycle enum(ACTIVE,CANCELLED); cancelled_at nullable; cancellation_reason nullable; retained_loss_minor bigint nullable; goods_status; notes nullable; version; timestamps.
Goods status: PREORDERED, WAITING_PRODUCTION, WAITING_MERCHANT_ARRIVAL, MERCHANT_RECEIVED, WAITING_SHIPMENT, SHIPPED, IN_TRANSIT, DELIVERED.
MERCHANT_RECEIVED means factory-to-merchant arrival; it is not delivery to the buyer.
Expected and due dates are optional. No shipment or deadline is fabricated when the date is missing.
Order number is not globally unique. Discount and fees must be nonnegative; discount cannot exceed the line subtotal. Total is calculated from lines and fees.
Once payment entries or received units exist, price/quantity/currency edits require a dedicated correction flow; a generic PATCH cannot silently rewrite historical accounting.

### preorder_lines

id; user_id; preorder_id; product_id; product_name_snapshot; variant_snapshot nullable; quantity integer NOT NULL CHECK(quantity > 0); unit_price_minor bigint NOT NULL CHECK(unit_price_minor >= 0); timestamps.
Snapshot product name and variant so later catalog edits do not rewrite order history. One order can contain one or more products from the same seller in one currency.
line subtotal = quantity × unit_price_minor.
order total = sum(line subtotals) - discount_minor + purchase_shipping_minor + other_purchase_fee_minor.
Do not persist an independently editable total_paid, outstanding_balance or balance column.

## 5. Payment ledger and balance

### payment_entries

id; user_id; preorder_id; direction enum(PAYMENT,REFUND); payment_type enum(DEPOSIT,ADDITIONAL,FINAL,REFUND); amount_minor bigint CHECK(amount_minor > 0); paid_on date; method enum(BANK_TRANSFER,CREDIT_CARD,CASH,DUITNOW,TOUCH_N_GO,PAYPAL,OTHER); reference nullable; notes nullable; voided_at nullable; void_reason nullable; created_at.
Require REFUND direction iff payment_type is REFUND. Currency is inherited from the order; clients cannot choose a different payment currency.
Posted entries are immutable. Correct a mistaken entry by voiding it with an audit event and creating a replacement in a transaction. Do not hard-delete ledger rows.
Refunds are positive inputs with a subtractive direction. The UI makes direction explicit.

For non-voided entries:

```text
grossPaid = sum(PAYMENT amounts)
refunded = sum(REFUND amounts)
netPaid = grossPaid - refunded
balance = orderTotal - netPaid
```

Negative balances are valid and must be returned as negative values.
Example: total 1000.00, payments 300.00 + 500.00 + 300.00 → netPaid 1100.00, balance -100.00.
Refund 100.00 afterwards → netPaid 1000.00, balance 0.00.
No CHECK or application rule may impose payment <= balance or balance >= 0.
Refunds cannot exceed existing net paid. Serialize refund and void operations with a lock on the parent order to prevent concurrent excessive refunds.

Derived payment status for ACTIVE orders, in priority order:

1. balance < 0: OVERPAID.
2. balance = 0: FULLY_PAID (including a zero-total free order).
3. netPaid = 0: UNPAID.
4. merchant_received_at present and balance > 0: FINAL_PAYMENT_PENDING.
5. only deposit payments and positive netPaid: DEPOSIT_PAID.
6. otherwise: PARTIALLY_PAID.

Cancellation is a lifecycle state, not a payment amount. Cancelling retains all payments and refunds and excludes the order from future To Pay totals.
At cancellation, record agreed retained_loss_minor >= 0 and <= netPaid. Refund still expected = max(netPaid - retainedLoss, 0); show separately from balance. Subsequent refunds cannot reduce netPaid below retainedLoss without an explicit correction to the settlement.
The original order balance remains historical arithmetic; it is not a cancelled order's enforceable amount due.

### idempotency_requests

id; user_id; operation varchar(120); key UUID; request_hash; response_status; response_body jsonb; created_at.
UNIQUE(user_id, operation, key). For payment creation, operation includes order ID and HTTP action. Financial-operation keys are retained with the ledger rather than expiring during V1.
The response contains only the authenticated user's data. Store no raw authentication material.

Payment create transaction:

1. Authenticate and locate the order using BOTH id and user_id. An inaccessible order returns 404.
2. Validate a positive exact-decimal amount and enum/date fields. Do not reject overpayment.
3. Insert the idempotency row and acquire the unique key. Concurrent requests with the same key wait for the transaction outcome.
4. If already committed: same canonical request hash → replay original response; different hash → 409 IDEMPOTENCY_CONFLICT.
5. Lock the parent order, check lifecycle, insert payment, calculate totals, append timeline/audit events and save the response in the same transaction.
6. Commit. If anything fails, roll back everything. A retry after lost network response replays the committed result.

The frontend generates one key per intentional operation and reuses it for double-clicks and retries. A genuinely new payment receives a new key, even if amount/date are identical.
Disabling the submit button is additional UX protection, not the database guarantee.

## 6. Shipping, receipt and inventory

### shipments

id; user_id; preorder_id; courier nullable; tracking_number nullable; status enum(NOT_SHIPPED,PREPARING,SHIPPED,IN_TRANSIT,DELIVERED); shipped_on date nullable; expected_delivery_on date nullable; actual_delivery_on date nullable; notes nullable; version; timestamps.
Several shipments may belong to one order. The order's purchase_shipping_minor is the cost source of truth: do not count a shipment fee a second time.
Normal shipment creation requires active order and balance <= 0; overpaid orders are eligible.

### shipment_lines

id; user_id; shipment_id; preorder_line_id; quantity integer CHECK(quantity > 0).
The shipment and line must belong to the same order and owner. Under a parent-order lock, allocations across shipments cannot exceed purchased quantity.

### inventory_units

id; user_id; preorder_line_id; unit_number integer; shipment_line_id nullable; active_sale_id nullable FK sales; received_on date nullable; condition enum(NEW,OPENED,DAMAGED,USED,OTHER) nullable; ownership_status enum(INCOMING,IN_STOCK,SOLD,TRANSFERRED,CANCELLED); acquisition_cost_minor bigint >= 0; notes nullable; version; timestamps.
UNIQUE(user_id,preorder_line_id,unit_number). Generate one row for each purchased unit; for quantity 3, there are three units. Receipt of two leaves one INCOMING; selling one leaves one IN_STOCK and one SOLD.
Receipt may be recorded without a tracking number or shipment when the user has no shipping details. Inventory appearance is based on actual receipt, not payment status alone.
Allocate order discount and purchase fees to units in proportion to unit price, using integer minor units. Distribute rounding remainders deterministically by largest fractional remainder then stable unit ID. If all base prices are zero, split evenly.
Allocated unit costs must sum exactly to order total. Freeze costs upon receipt; later changes require an explicit adjustment and audit history. Do not add payment amounts on top of acquisition cost.
Repeated receive requests must not create extra units. Lock affected rows and transition only INCOMING → IN_STOCK.

## 7. Sales

### sales

id; user_id; currency; sale_date date; platform nullable; buyer nullable; sale_price_minor bigint >= 0; selling_fee_minor bigint >= 0; shipping_fee_minor bigint >= 0; other_cost_minor bigint >= 0; notes nullable; voided_at nullable; version; timestamps.

### sale_items

id; user_id; sale_id; inventory_unit_id; acquisition_cost_snapshot_minor bigint >= 0.
Use inventory_units.active_sale_id as the single active-sale reference, assigned under a row lock. Enforce SOLD iff active_sale_id is present. UNIQUE(sale_id,inventory_unit_id) prevents duplicates inside a sale. Voiding a sale clears active_sale_id atomically and retains historical sale_items.
Only IN_STOCK units can be sold. All items in a sale must use the sale currency. Create sale, item allocations, inventory transitions and events atomically.
profit = sale_price - selling_fee - shipping_fee - other_cost - sum(acquisition_cost_snapshot).
Profit may be negative. Void a sale with audit history and release units back to IN_STOCK; never silently erase the transaction.

## 8. Supporting features

### attachments

id; user_id; storage_key UNIQUE; original_filename; mime_type; size_bytes; product_id nullable; payment_entry_id nullable; created_at; deleted_at nullable.
Exactly one parent reference is set. Enforce same-owner foreign keys. JPG/PNG product images; JPG/PNG/PDF payment proofs with explicit size limits.
Store a private object key, not an unrestricted permanent public receipt URL. Serve via an ownership-checked endpoint or short-lived signed URL; do not expose one user's receipts to another.

### wishlist_items

id; user_id; name; brand nullable; expected_price_minor nullable; currency; expected_release_on nullable; seller_id nullable; priority enum(LOW,MEDIUM,HIGH); notes nullable; converted_preorder_id nullable; archived_at nullable; timestamps.
Wishlist conversion creates the order and links it atomically and idempotently.

### activity_events

id; user_id; preorder_id nullable; inventory_unit_id nullable; sale_id nullable; event_type; occurred_at; safe_details jsonb.
Append only. No passwords, tokens or private attachment URLs in event payloads. The owner alone can read the timeline.

### notifications

id; user_id; preorder_id nullable; shipment_id nullable; kind; scheduled_for date; read_at nullable; resolved_at nullable; created_at.
Deduplicate per user + entity + kind + scheduled date with a concrete unique index. Recompute eligibility when dates or balances change. English content is rendered from type and parameters.

### user_preferences

user_id PK/FK users; in_app_reminders boolean; due_soon_days integer default 3 CHECK(0 <= value AND value <= 30); timestamps.

## 9. Private data boundaries

- Every business table has UNIQUE(user_id,id) so composite foreign keys can prevent cross-owner references.
- Examples: payment_entries(user_id,preorder_id) → preorders(user_id,id); preorders(user_id,seller_id) → sellers(user_id,id).
- All reads, writes, lists, counts, exports, search, notifications, uploads and reports are scoped by authenticated user_id. Never fetch by an arbitrary ID without ownership.
- Return the same 404 shape for nonexistent and other-user entities. Do not reveal owner names, existence, record counts or receipt paths.
- Add PostgreSQL row-level security as defense in depth for private tables. Runtime role must not own the tables or have BYPASSRLS. Use FORCE ROW LEVEL SECURITY where appropriate.
- In each short Prisma transaction, set the authenticated user ID transaction-locally; use identical USING and WITH CHECK owner predicates. Never keep identity in a session-wide pooled connection setting.
- Authentication lookup/session verification uses a narrowly scoped trusted access path before business-table identity is available. Never expose auth table queries to clients.
- Separate migration/admin credentials from the application runtime role. Test the actual runtime role, including raw queries and transaction pooling.

## 10. Read models and indexes

- Owned = IN_STOCK unit count. Incoming = INCOMING units on ACTIVE orders. Counts refer to physical units, not order count.
- To Pay = sum(max(balance,0)) for ACTIVE orders, grouped by currency. Overpaid = sum(max(-balance,0)) separately.
- Inventory cost = sum(IN_STOCK unit costs). Sold profit comes from non-voided sales and historical cost snapshots.
- Deadline: cancelled → NOT_APPLICABLE; balance <= 0 → COMPLETED; no due date → NO_DEADLINE; then OVERDUE / DUE_TODAY / DUE_SOON / UPCOMING using local calendar dates.
- Aging buckets: Not due, 1–7 days, 8–30 days, 31+ days. No date is separate, not overdue.
- Index every FK. Add (user_id,created_at DESC,id) on lists; (user_id,lifecycle,final_payment_due_date) on preorders; (user_id,preorder_id,paid_on) on payment_entries; (user_id,ownership_status,received_on) on inventory_units; (user_id,sale_date) on sales.
- Use paginated user-scoped queries. Start with indexed SQL aggregation; do not store mutable balance caches in V1.

## 11. Implementation sequence and acceptance

1. Migrate users, sessions, products, sellers, orders, lines, ledger and idempotency first.
2. Add shipping/inventory/sales with transaction and allocation tests.
3. Add private attachments, timeline, notifications, wishlist and reporting in separate migrations.
4. Generate Prisma models from this design, add custom SQL for checks, RLS and partial indexes, and review a migration diff before deploying.

Required integration tests: payment 300 against balance 200 returns -100; zero/negative input rejected; refund 100 restores zero; same idempotency key returns one ledger row; same key with changed input returns 409; identical legitimate payments with different keys both persist; two users cannot read/update/export/search each other's records; cross-owner foreign keys fail; simultaneous receipt/sale operations cannot duplicate stock; unit allocation exactly matches total; currency changes never rewrite history; cancellation creates no future amount due.

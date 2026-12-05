# Preorder Payment Tracker — frontend design specification

## Source and status

The user selected VoltAgent/awesome-design-md as the frontend design reference library.
The library is available in `design-references/awesome-design-md/`, including its MIT license.
Pinned source commit: `f6961238d5cddcf8042a74a70fc400ec67181abb`.
Repository: https://github.com/VoltAgent/awesome-design-md

Provisional reference selected by the assistant: `design-references/awesome-design-md/design-md/linear.app/DESIGN.md`.
The user has not selected a particular brand template or approved a final visual mockup.
Use this document as the project adaptation; the reference describes a marketing website,
whereas this project needs a working collection and payment management application.
This document does not authorize deployment or claim that frontend pages exist.

## Product and language

- Visible interface copy supports eight languages through translation catalogs, with English source keys. Arabic uses RTL; user-entered content remains unchanged.
- Product name: Preorder Payment Tracker. Do not copy Linear logos, proprietary assets or brand names.
- Support the existing API contract in `docs/openapi.yaml` and implemented scope in `docs/BACKEND.md`.
- Preserve recorded amounts and currencies; this application records payments and does not transfer money.

## Visual direction

A restrained, precise collection ledger: dark layered surfaces, readable amounts, product thumbnails,
and a clear order lifecycle. Favor useful rows and details over decorative marketing sections.
Use one lavender-blue action accent, thin separators and consistent alignment. Avoid gradients,
oversized hero headings, ornamental charts, fake data and repeated giant cards.

| Token | Value | Purpose |
|---|---|---|
| canvas | #010102 | Application background |
| surface | #0f1011 | Sidebar and panels |
| surface-raised | #141516 | Dialogs and selected rows |
| border | #34343a | Visible controls and dividers |
| text | #f7f8f8 | Primary text |
| text-muted | #d0d6e0 | Supporting text |
| text-subtle | #8a8f98 | Secondary metadata |
| action | #5e6ad2 | Primary action backgrounds |
| focus | #828fff | Focus outlines and links |

Use white labels on primary action backgrounds; hover should darken the action background rather
than place white text on the much lighter focus color. Semantic status colors are a deliberate
project extension: pair red/amber/green indicators with text and icons, never color alone.
Check WCAG AA contrast in the actual rendered interface before accepting a component.

Typography: use a licensed sans-serif such as bundled IBM Plex Sans, with a system fallback.
Use 14–16px body text, 12–13px metadata, 24–28px page titles and tabular numerals for money.
Do not fetch proprietary Linear fonts. Monetary columns are right aligned.
Spacing uses 4/8/12/16/24/32px steps. Controls use 6–8px corners; panels use 12px.

## Layout and navigation

Desktop: a 224–240px sidebar, compact top bar with search/account access, and a flexible content area.
Primary navigation: Overview, Preorders, Inventory, Payments, Products, Sellers, Sales, Notifications,
Reports, Wishlist and Settings. Only expose working features.
At tablet sizes collapse the sidebar; below 768px use a navigation drawer and single-column forms.
Convert essential table rows to readable stacked records on narrow screens; retain labeled scrolling
tables when comparing columns is necessary. Avoid whole-page horizontal overflow at 360px width.

Overview: Owned and Incoming counts, currency-specific To Pay and Overpaid amounts, Upcoming,
recently updated preorder/inventory previews and recent activity. Never sum different currencies.
Preorders: filterable list, clear payment and goods statuses, then a detail view with lines,
payment/refund history, attachments and shipment/receipt actions. Keep financial and goods statuses distinct.
Inventory: product imagery and availability, with acquisition cost and resale details accessible.
Forms: persistent labels, inline errors, explicit currency, grouped fields and one primary action.

## Financial and interaction rules

- Display exact API decimal strings without floating-point recalculation.
- A balance of -100.00 is valid: show the signed balance and an Overpaid status, not an error.
- Never offset an order's overpayment against another order's debt in overview totals.
- Payment submission says Record payment; do not imply checkout or a real bank transfer.
- Disable a submitting action and retain its idempotency key for uncertain retries. A deliberate new
  transaction gets a new key. After a version conflict, reload the record and explain the change.
- Show truthful loading, empty, success, unavailable and recoverable error states. An API failure
  must not render as a successful empty account or a fabricated zero balance.
- Confirm destructive actions with their consequence; preserve the backend's void/correction history.
- Attachment previews fetch authenticated bytes and use revocable browser object URLs. Do not embed
  private access links in logs or expose local filesystem paths. Explain supported formats and limits.
- Password reset is currently a development outbox flow; do not promise actual email delivery.

## Accessibility and acceptance

Keyboard-accessible navigation, visible focus, semantic forms/tables, labeled icon buttons and
dialog focus management are required. Use touch targets of at least 44px where practical.
Respect reduced-motion preferences; keep transitions around 120–180ms and avoid decorative loops.
Verify desktop/mobile layouts, long names, large amounts, missing images, overdue and overpaid states,
empty accounts and API failures. Test real login/order/payment flows against the backend before
declaring a page complete. This specification is design input, not evidence of those tests passing.

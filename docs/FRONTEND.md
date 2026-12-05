# Frontend

## Run locally

From the preorder-tracker folder, run `npm run dev`, then open http://localhost:5173.
From the sibling ai-dev-team folder, use `npm --prefix ../preorder-tracker run dev`.
Keep the terminal open; Ctrl+C stops both services. If the local API is already running on port 3001, use `npm run dev:web` instead.
Register an account, add Products and Sellers, then create a Preorder.
Development data persists in local-data/development. No OpenAI key is needed.

`npm run build` creates frontend/dist. It does not deploy the app. Production hosting needs the documented backend configuration and a same-origin /api reverse proxy.

## Available workflows

For isolated browser QA, run `node scripts/ui-test-server.mjs` from this folder and open http://127.0.0.1:5175. Keep that terminal open. This uses a temporary database, not local-data/development. Use the exact printed address because authentication checks the origin. `node scripts/ui-test-server.mjs --check` checks the frontend HTTP response and API proxy, then closes the test server; it does not validate rendered browser interactions.

- Registration, login, session refresh, logout and password/recovery forms.
- Overview by currency, recent orders/activity, upcoming deadlines and search.
- Product/seller creation, editing, archive/restore and private product images.
- Multi-line preorders, optional initial payment, metadata, cancellation and goods progress.
- Payments/refunds, voiding ledger entries and private payment proofs.
- Shipment creation/progress, receipt into inventory, condition/notes and transfer.
- Sales, fees/profit, and sale voiding to restore stock.
- In-app reminders, profile, date format and reminder preferences.

Amounts come from exact server decimals. RM200 ordered and RM300 paid displays RM -100.00 and Overpaid.
Forms guard double clicks and retain the same key/body after an uncertain response for safe retry within the running page.
Unconfirmed submission keys survive reloads in the same tab using sessionStorage. Resubmitting the exact same action and body reuses its key; confirmed actions release it. Only request hashes and keys are stored, not form contents or authentication tokens. Storage failures block sending the request. Account changes/logout clear pending identities. Closing the tab, changing the request, or clearing browser storage is outside this recovery guarantee: check recorded history before resubmitting. Forms themselves are not restored after reload.
For version conflicts, close the form and refresh before editing again.
List dates follow profile preferences; native date inputs follow browser/OS language.

## Correcting recorded information

- In a preorder's Payments tab, choose Correct on an active payment or refund. Change the amount, date or method and provide a reason. The original entry is voided and preserved; existing proofs remain attached to it.
- Choose Adjust pricing in an active preorder to revise unit prices, shipping, discount, other purchase fees or required deposit. This is permitted only before shipment or receipt; quantities and payments are unchanged.
- In Sales, choose Correct sale to revise sold items, date, price, fees or other details. Saving preserves the voided original sale and recalculates profit. Removed items return to stock.
- In a cancelled preorder, choose Edit settlement to revise the seller's retained loss. This updates the expected refund; use Record refund separately when money is actually returned.

All corrections require a reason. Use Reload latest values after a version conflict; this discards unsaved form edits. Submission uses the shared duplicate-click and uncertain-response retry protection.

## Current boundaries

This is a local frontend milestone. Payment, pricing, sale and cancellation settlement corrections are available in the UI.
Wishlist supports creation, editing, priority/search filters, archive/restore and conversion to a preorder. Search opens the matching product, seller, inventory unit, sale or preorder detail URL. Detail URLs can be refreshed and enforce the same owner-scoped API access.
Recovery email is not sent: local development uses a private recovery outbox. No payment processing or public deployment is enabled.

## Design

Follows DESIGN.md and the pinned awesome-design-md reference: dark surfaces, lavender actions, compact navigation and monetary columns.
Concept image generation was unavailable due to a quota error; implementation follows the Markdown reference, not an approved image mockup.
Narrow screens use a keyboard-contained navigation drawer. Forms use native dialogs; tables scroll internally.
Mobile tables retain readable minimum column widths rather than breaking words into individual letters. Swipe horizontally within the table to reach the remaining columns.

## Seller statistics

Open Sellers and a seller's details to view order counts and per-currency net paid, outstanding, overpaid, inventory cost and realized profit. Statistics load on demand with loading, empty and retry states. Net sale proceeds use equal per-item allocation.



## Reports and exports

Reports opens six owner-scoped reports with one currency at a time. Apply report filters refreshes the table. Spending and sales default to the current year; other reports show current snapshots. Download report CSV exports the displayed result; Download records CSV uses the form currency/date values and selected record type. Empty record-export dates mean all history. Dates filter orderDate, receivedOn, saleDate or paidOn. Exports include voided sales/payments for audit and reject over 10,000 rows. CSV cells with spreadsheet formula prefixes are escaped; negative amounts remain exact text. Profit margin is profit divided by gross sale revenue, truncated to two decimal places, or N/A for zero revenue.


## Wishlist

Open Wishlist, choose Add wishlist item, and record an optional expected price, release date and seller. Convert to preorder opens the full order form; explicitly choose a catalog product and review actual pricing. Conversion creates one order and retains a link on the wishlist item. Converted items cannot be edited or converted again, but can be archived/restored. Archive never cancels an order. Reload latest values discards unsaved edits after a version conflict.

## Interface languages
The login page and Settings include a language selector for en, zh, fr, ja, ko, es, pt and ar. The preference is saved in browser localStorage and synchronized across tabs. Arabic uses RTL layout. Switching preserves mounted form state. Catalogs live in frontend/src/locales; user-entered names, notes and monetary values are not translated. API identifiers and CSV column contracts remain unchanged.


### Language loading and readability (2026-12-02)
English is bundled as the fallback; the other seven catalogs are separate lazy-loaded assets. Successful loads are cached for the current page. A request sequence prevents an older download from overriding a newer selection. Loading has a 10-second limit; failure preserves the current interface and form inputs, with a retry control. A saved locale is loaded before mounting the app, with a startup status instead of a blank screen. Browser storage changes synchronize other tabs.
Quantity summaries use complete translated phrases rather than appending an English plural suffix. Chinese navigation terminology now consistently distinguishes products, sellers and preorder records. Long translated headings/buttons wrap, and Arabic keeps the mirrored layout.


## Workflow tools
See [WORKFLOW-TOOLS.md](WORKFLOW-TOOLS.md) for batch receipt/archive, saved filters, XLSX/CSV import, image previews, monthly charts, backup status and Help. New controls follow the existing eight-language catalogs.


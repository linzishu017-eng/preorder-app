# Workflow tools — local release (2026-12-02)

## Where to use each feature

1. **Preorders:** select up to 20 orders on the current page. Batch receive confirms all remaining incoming units using one receipt date/condition. The full transaction rolls back if any selected order has changed, is cancelled, or has no incoming units. At most 1000 units per batch. Archive/restore only changes list visibility; financial totals, reminders, inventory and history remain intact. Use Archive view to restore.
2. **Preorders filters:** seller, product, order dates, payment status, lifecycle and archive view, with order-date/creation-date sorting. Remember filters saves this user's selection in this browser; Reset filters removes it. Changing filters resets pagination/selection.
3. **Import records:** download the CSV template. Excel .xlsx reads the first worksheet; .csv supports quoted commas/newlines. Maximum 1 MiB/100 rows/1000 units. Use existing unique active seller/product names. Import orders first, then payments linked by a unique order number. Repeat an external order ID only for additional product lines with matching order details. Permanent external IDs detect reimports even after browser restart. Exact prior imports are skipped; changed IDs/content, same-file duplicates and matching existing records are blocked for review. The authenticated preview is bound to the user and the current target versions. Commit is atomic and idempotent. No financial records are overwritten.
4. **Inventory/Products:** authenticated thumbnails, missing-image state, retry on image failure, and keyboard-dismissible full-size preview. Object URLs are revoked on unmount/change.
5. **Reports:** Monthly trends shares applied currency/date filters. Switch between net spending, sales revenue and realized profit. Refunds reduce spending, voided sales are excluded, missing months show zero, and currencies are never combined. Exact text amounts are retained; only visual bar lengths are scaled. Negative values extend left of zero. Snapshot reports use the current calendar year for the trend panel.
6. **Settings / Local backups:** shows completion/incomplete metadata from the default local PostgreSQL backup folder (latest 20 from latest 200 standard-named directories). No credentials, paths or business rows are exposed. A completion manifest is not a fresh integrity verification. Custom folders are not included. Create/verify/restore remain offline terminal operations with existing safeguards; the page explains commands. This read-only status is enabled only by the localhost development API.
7. **Help:** first-use banner and persistent Help navigation explain catalog → preorder → payment → receipt → sale, plus archive and import behavior. Dismissal is stored per account/browser.

## Activation

All source changes are in the Z-drive project. Do not start a second copy of the application. Stop the current `npm run dev` with Ctrl+C. Before restarting, create the usual offline backup (`npm run backup:postgres`). Then run `npm run dev` again. The existing launcher applies new migrations and roles before starting the API. Migration `202612020001_workflow_tools` adds nullable archive/import columns and indexes only; it does not delete or rewrite business records. No real-database migration was executed during development.

## Developer notes

- API additions: POST `/preorders/batch`, POST `/imports/preview`, POST `/imports/commit`, GET `/local/backup-status`; list `/preorders` accepts `archived` and `productId`.
- Normal write idempotency and owner isolation apply. Imports use a user-scoped transaction advisory lock plus unique `(user_id, import_key)` indexes. Order rows lock in stable order for batch actions and payment import validation.
- New source: `src/workflow-tools.mjs`, `src/backup-status.mjs`, `frontend/src/OrderWorkspace.jsx`, `ImportData.jsx`, `import-file.js`, `MonthlyTrends.jsx`, `Help.jsx`.
- XLSX parser is loaded only when an XLSX file is selected. Documentation: https://github.com/catamphetamine/read-excel-file . No uploaded business spreadsheet is sent to an AI service; parsing is local and only normalized preview rows go to the local API.
- Visual design: one monthly measure at a time, React/CSS bars with zero baseline, exact numeric labels, table semantics, no animation and no chart-library dependency. Mobile uses the same directly labelled rows. Loading/errors and empty results are explicit.
- Test files: `test/workflow-tools.test.mjs` and added native concurrency cases in `test/native.test.mjs`. Browser evidence lives under `../../work/workflow-qa/browser` (installed Chrome via Playwright; Browser plugin not available).

## Verification completed

- Automated regression: 95 tests passed (`work/workflow-regression.log`).
- Native PostgreSQL: 18 tests passed, including separate API instances competing for batch receipt, archive and import (`work/workflow-native.log`).
- Existing browser workflows: 17 checks passed (`work/workflow-existing-browser.log`).
- New browser workflows: 8 grouped checks passed, covering real XLSX/CSV parsing, preview/no-write, duplicate handling, filters persisted after reload, receipt/archive/restore, private image preview, negative-profit chart, synthetic backup status, and Chinese mobile layout (`work/workflow-browser.log`).
- Production dependency audit via the official npm registry: zero reported vulnerabilities (`work/workflow-audit.json`). The configured mirror did not provide an audit endpoint; official registry was used for the completed audit.
- Locale key/placeholder checks and production build passed. Excel parsing remains a separate on-demand bundle.
- Tests used synthetic records and isolated databases. Real database migration/activation remains the user's next restart step.

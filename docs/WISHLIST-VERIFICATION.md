# Wishlist verification — 2026-10-19

Implemented the remaining local Wishlist feature against the existing API and database contract: owner-scoped creation, editing, search/priority filters, cursor pagination, archive/restore, and atomic conversion to a preorder. Converted records retain their order link and cannot convert again. The existing order form supports actual pricing, multiple lines and an optional initial payment. All product copy remains English.

Validation completed:

- Full default suite: 65 passed, 0 failed (PGlite/API and client tests).
- Native PostgreSQL suite: 15 passed, 0 failed, including two independent API instances racing to convert the same wishlist item with identical and distinct keys.
- Final frontend build passed.
- Browser at http://127.0.0.1:5177: created a wishlist item at RM123.45; separately verified conversion to a preorder with one unit and a matching RM123.45 total, then confirmed Converted and Open preorder on the wishlist.
- Archive, archived filter and restore verified through the browser against an isolated synthetic account.
- 360 by 800 viewport: document width 360; table scrolls internally. Desktop screenshot saved in the workspace under work/frontend-qa/wishlist-final.png. No browser warning/error logs at final verification.

The temporary QA database is separate from local development data. Native results above supersede older notes describing sandbox limitations. This milestone does not deploy the app or configure external email, hosted file storage, background push reminders or production backups.

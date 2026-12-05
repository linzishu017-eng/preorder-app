# Search detail verification — 2026-10-19

Search results now route to individual product, seller, inventory and sale details; preorder detail routing is retained.

## Verified

- Frontend production build passed (`work/search-details-build.log`).
- Browser search for Moonlit opened its product detail; reloading retained the detail and authenticated content.
- Search for Example opened the matching seller detail with seller statistics.
- Search for Search QA opened the SOLD inventory item, showing unit number, condition, receipt date, days held and RM 100.00 cost.
- The item's Open sale action opened its sale: price RM 150.00, fee RM 10.00, net RM 140.00 and profit RM 40.00; the item cost snapshot remained RM 100.00.
- Seller detail at a 360 × 800 viewport had no horizontal page overflow (document width 345); captured browser warnings/errors were empty.
- Evidence: `work/frontend-qa/search-detail-mobile.png` and `work/frontend-qa/search-sale-detail.png` in the parent workspace.

Only synthetic local test records were used. Backend regression results remain the earlier 65 default and 15 native tests documented in WISHLIST-VERIFICATION.md; they were not rerun for this frontend-only change. Missing/foreign-record browser error screens and additional device/browser coverage remain to be checked. No public deployment was performed.

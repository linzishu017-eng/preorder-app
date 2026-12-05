# Language and performance verification — 2026-12-02

Scope: frontend only; all writes and artifacts under Z:\下载\GPT\Preorder-Payment-Tracker. No real business database changes.

- Seven non-English catalogs are loaded only on selection; English remains the fallback.
- Main JavaScript changed from 659.13 kB (2026-11-29 build) to 357.64 kB, about 46% smaller before compression. This is a bundle-size comparison, not a measured page-load time claim.
- Production browser requests confirmed no unused catalogs downloaded, selected catalogs reused, delayed selections cannot override newer choices, cross-tab synchronization, and failed-download retry without losing input.
- All eight languages passed desktop navigation/form checks and 360px Settings containment. French and Arabic screenshots were visually reviewed. Original user names/notes remain untranslated.
- Chinese navigation terminology and quantity summaries were refined. Quantity labels no longer append English plural suffixes.
- 92 automated tests passed; 17 complete isolated browser workflow checks passed; final production build passed.
- Browser plugin not available; installed Chrome was exercised through Playwright. Browser business tests used isolated in-memory PGlite and synthetic records only. No native PostgreSQL claim is made for this frontend-only change.

Evidence (relative to project parent ../../work):
- i18n-polish-tests.log
- i18n-polish-regression.log
- i18n-lazy-browser.log
- i18n-lazy-production.log
- i18n-lazy-build.log
- i18n-qa/browser/polish-fr-360.png
- i18n-qa/browser/polish-ar-360.png

Usage: refresh the running website, then Settings > Language. No database migration is required.

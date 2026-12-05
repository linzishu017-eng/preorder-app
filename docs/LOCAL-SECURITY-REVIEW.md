# Local security review — 2026-11-28

## Outcome and scope

The local-version review is complete for the scope below. Two confirmed security issues were fixed and regression-tested. No confirmed security finding remains open within this reviewed scope. This is not a guarantee that the application has no vulnerabilities or an approval for public deployment.

The active project is `Z:\下载\GPT\Preorder-Payment-Tracker\outputs\preorder-tracker`. Controlled source changes, generated build files, test data, logs, temporary files and npm cache for this review were placed on Z. The original C project was not edited. Application-managed/system logging is outside this storage guarantee. The earlier managed scan associated with the C project was not finalized or updated; this is the independent Z-project review record.

Reviewed backend areas: authentication and refresh, CSRF/origin validation, database roles and owner isolation, catalog/order/payment flows, lifecycle and inventory, idempotency, seller statistics/reports, wishlist, private attachments, password recovery, account deactivation/restoration/purge, and local backup/restore. All 23 backend modules and five operational scripts received source review. Initial schema/migration and contract review was selective. Frontend JavaScript/JSX modules, API client, development server configuration and entry point were reviewed. Dependency internals, Windows ACLs, live secrets, real user records and production infrastructure were excluded.

## Confirmed findings and fixes

### 1. In-flight requests could cross account changes — fixed

Risk: with overlapping account changes in the same browser, an A request receiving 401 could retry using B's current session. A late profile response could overwrite current profile state; delayed downloads could finish after the account changed. This required an account switch and an overlapping request, not simply knowing another user's identifier. Backend ownership checks already protected existing records but did not prevent replaying creation payloads under the new identity.

`frontend/src/api.js` now captures the initiating owner and session generation, checks both before retries and after asynchronous results, rejects stale refresh/login/download/list results, and refuses profile updates for another owner. Ordinary token refresh for the same owner still works. The pre-fix reproduction failed three account-boundary cases; the expanded fixed suite covers those cases, delayed CSV and attachment bodies, and normal same-owner refresh.

Evidence: `test/session-boundary.test.mjs`; `../../../work/session-before.log`; `../../../work/final-test.log`.

### 2. Development server could serve private workspace files — fixed

Risk: Vite's workspace filesystem allowance included files outside the frontend, including local data. A synthetic marker in an isolated local-data directory could be fetched through `/@fs/`. No real secret was read for this reproduction. Exposure was through the loopback development server, not a demonstrated public deployment compromise.

`frontend/vite.config.mjs` now explicitly allows only the frontend and its dependencies, keeps strict filesystem checks, and disables cross-origin resource sharing. The regression test verifies frontend modules still load, the synthetic private marker is denied, and an unrelated local origin receives no CORS grant.

Evidence: `test/dev-files.test.mjs`; `../../../work/dev-files-before.log`; `../../../work/final-test.log`.

## Reliability fixes

- Local startup now releases the database lease when attachment initialization or port binding fails. Repeated close calls share the same shutdown promise. Three scenarios plus their parent test passed.
- Windows native PostgreSQL bootstrap failed on the Chinese physical path. The native helper temporarily maps an unused ASCII drive letter to this Z project, uses that alias for PostgreSQL, and removes it after normal shutdown or initialization failure. It never relocates the files or changes the system locale. No mapping remained after the completed test. If a process is forcibly terminated, inspect `subst` before removing a leftover mapping; never remove an unrelated user's drive mapping. An available drive letter and permission to create it are required for native tests.

## Final verification

| Check | Result |
| --- | --- |
| `npm test` | 90 passed, 0 failed |
| `npm run test:native` | 16 passed, 0 failed, real isolated PostgreSQL |
| `npm run build` | Passed |
| `node scripts/ui-test-server.mjs --check` | Frontend HTTP and proxied API health passed |
| `node --test test/run-helper.test.mjs` after native helper change | Passed |

Logs are in `Z:\下载\GPT\Preorder-Payment-Tracker\work`. Native tests validate separate API/database connections, concurrent financial and stock operations, owner identity reset, upload retries, reset-token consumption, wishlist conversion, and deletion/restoration/purge serialization. The default suite covers API contracts and functional isolation using isolated PGlite databases. Counts include parent tests. No fresh visual browser acceptance or third-party dependency vulnerability scan was performed in this closing pass.

## Local operation and deferred public launch

Open the Z project's `preorder-tracker.code-workspace`, then create a new terminal so its Z-based temporary/cache settings apply. Run `npm run dev` and visit `http://localhost:5173`. Alternatively run `Z:\下载\GPT\Preorder-Payment-Tracker\Start-Local.ps1`. Keep the terminal open; stop with Ctrl+C. Follow `LOCAL-BACKUP.md` for offline backups; retain backups on Z. Backup restore accepts trusted snapshots only and revokes sessions/reset tokens.

The local version assumes a trusted Windows workstation and loopback-only access. Public deployment remains deferred by user choice: hosting, HTTPS/domain, real email delivery, production storage/backup policy, abuse controls and aggregate quotas, and deployment-specific security verification must be settled before opening registration to the internet. These are not enabled by this local completion.


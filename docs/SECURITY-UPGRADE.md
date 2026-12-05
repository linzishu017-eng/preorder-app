# Local security upgrade — 2026-11-29

The authorized upgrade is complete. All controlled files remain under Z:\下载\GPT\Preorder-Payment-Tracker.

## Active versions and data

- Native PostgreSQL: 18.7, selected directory `local-data/postgresql-18.7-20261129`.
- Prisma and Prisma Client: 7.10.1. Configuration now lives in `prisma.config.ts`. The API continues to use pg and the custom SQL migration ledger; do not run Prisma migrate deploy against the existing local database.
- Prisma's effect dependency is overridden to 3.22.1; deepmerge is 8.0.2.
- PGlite: 0.6.1 / PostgreSQL 19. Its separately migrated data lives in `local-data/development-v19`; it does not synchronize with the native database. Original `local-data/development` remains unchanged.
- Node: ^22.12 or >=24.0.

The real database was backed up, restored to a new directory, compared table-by-table before/after opening with 18.7, then selected. Business row hashes matched. Restoring intentionally revoked sessions/reset tokens; existing passwords remain valid. No business records were deliberately edited for tests.

## Verification

All logs are under `Z:\下载\GPT\Preorder-Payment-Tracker\work`:

| Check | Result | Evidence |
| --- | --- | --- |
| Application regression | 90 passed | upgraded-test.log |
| Native concurrency | 16 passed | upgraded-test-native.log |
| Backup/restore including old 18.4 snapshots | 12 passed | upgraded-test-backup-postgres.log |
| PGlite/native migration | 1 passed | upgraded-test-migration.log |
| Frontend build | Passed | upgraded-build.log |
| Actual native stack startup/health | Passed | upgraded-stack-check.log |
| Full npm dependency audit | 0 known findings | final-upgrade-audit.json |
| Prisma validation/client generation | Passed | Completed during upgrade |
| Real migration comparison | Matched | completed-security-upgrade.json |

Earlier browser acceptance covered 17 journeys on isolated PGlite and native PostgreSQL 18.7, including mobile viewport, account isolation and lost-response payment retry. Evidence: browser-qa/results.json and results-pglite.json. That browser run preceded the final dependency upgrade; the table above records subsequent checks. No Safari or physical mobile-device acceptance is claimed. Zero npm findings does not establish absence of all security defects. Retained rollback dependencies intentionally remain old and are not the active installation.

This record supersedes unresolved upgrade items in work/final-qa-security-assessment.json; that earlier report is preserved as historical evidence.

## Preserved recovery points

Relative to the task root:

- Old program and installed dependencies: `outputs/rollback-before-security-20261129`.
- Original native data: `outputs/preorder-tracker/local-data/postgresql`.
- Pre-upgrade native backup: `outputs/backups/postgresql-2026-11-29T07-00-52.644Z`.
- Post-upgrade native backup: `outputs/backups/postgresql-2026-11-29T07-04-53.275Z`.
- Legacy PGlite backup: `outputs/backups/pglite-before-v19-20261129`.

Keep these private. Do not delete the retained program: runtime-compat.json references its 18.4 binaries for old snapshot restoration.

## Emergency full program rollback

Stop the website and wait for PostgreSQL to stop. A data-directory selection alone does not revert program binaries. To recover the pre-upgrade state with the retained program, open a PowerShell terminal and run:

```powershell
$env:TEMP='Z:\下载\GPT\Preorder-Payment-Tracker\temp'
$env:TMP=$env:TEMP
$env:npm_config_cache='Z:\下载\GPT\Preorder-Payment-Tracker\cache\npm'
Set-Location 'Z:\下载\GPT\Preorder-Payment-Tracker\outputs\rollback-before-security-20261129'
New-Item -ItemType Directory -Force -Path '.\local-data' | Out-Null
npm run restore:postgres -- 'Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups\postgresql-2026-11-29T07-00-52.644Z' 'Z:\下载\GPT\Preorder-Payment-Tracker\outputs\rollback-before-security-20261129\local-data\postgresql'
```

Only if restore succeeds, run `npm run dev` in that same retained-program folder. The target must not already exist. Current upgraded data remains untouched. This restores the backup-date state, so later changes are absent. Old security issues return with the old program; use only for emergency recovery. The retained-program manual command sequence itself has not been executed against real data; isolated tests validated old-runtime restoration and upgrade compatibility.

## Remaining choices

No additional user action is required for the completed local upgrade. Normal use: open the main Z workspace, run `npm run dev`, visit http://localhost:5173, and sign in again.

Not configured: automatic backup time/retention, another-device backup destination, public hosting/domain/email and production operations. These require user decisions; public launch remains deferred. Same-drive backups do not protect against losing Z. Business acceptance by the owner remains a human review, rather than an automated guarantee.

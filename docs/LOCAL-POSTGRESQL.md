# Persistent local PostgreSQL

Configured on 2026-11-29. `npm run dev` now starts persistent native PostgreSQL, the API and the frontend together. No separate PostgreSQL installation, Docker, cloud account or OpenAI key is required. It uses the project's existing embedded-postgres binary as a real PostgreSQL server, not PGlite.

## Daily use

Open `Z:\下载\GPT\Preorder-Payment-Tracker\outputs\preorder-tracker\preorder-tracker.code-workspace`, create a new terminal and run `npm run dev`. Visit `http://localhost:5173`. Keep the terminal open; Ctrl+C stops the frontend, API and PostgreSQL. Data remains after shutdown. `Z:\下载\GPT\Preorder-Payment-Tracker\Start-Local.ps1` also starts this mode.

Sign in with the previous email and password. Sessions and outstanding password-reset tokens were not copied; this intentionally requires a new login. This does not install a Windows auto-start service. Only loopback connections are enabled.

| Component | Address/location |
| --- | --- |
| Frontend | http://localhost:5173 |
| API | http://localhost:3001/api/health |
| PostgreSQL | 127.0.0.1:55432 |
| Database | preorder_tracker |
| Persistent data root | Z:\下载\GPT\Preorder-Payment-Tracker\outputs\preorder-tracker\local-data\postgresql-18.7-20261129 |
| Database files | pgdata under that root |
| Private attachments | private-attachments under that root |
| Generated local credentials | credentials.json under that root; keep private |
| Migration summary | migration-report.json under that root |
| Original PGlite data | local-data/development; retained |
| Migration backup | Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups\before-postgresql-* |

Credentials are generated locally, passed directly to the API process, and never printed. There is no need to copy secrets into chat or to edit `.env` for `npm run dev`. The API uses separate restricted business/authentication logins; only the local bootstrap/migration process uses the administrator connection.

All controlled temporary files and cache paths are set to Z. A temporary ASCII drive alias pointing to the same Z project works around native PostgreSQL's Windows Chinese-path bootstrap issue. It is removed on normal shutdown. Files physically remain on Z. If the terminal or computer crashes, do not blindly delete lock directories or unrelated drive mappings: first confirm the API/database have stopped. The launcher deliberately refuses conflicting ports and an occupied runtime lock.

## Migration and validation

An offline backup was made before import. Import uses a disposable copy, preserving the original PGlite data. Business records are copied in one transaction, with exact JSON text transport to preserve numeric precision. Every imported table is compared by sorted row content hash; all foreign keys are revalidated before commit. Attachments are verified against backup hashes before copying. Import refuses a nonempty database or a completed import, and does not run again on normal startup.

Actual migrated counts: 2 users, 1 product, 1 seller, 1 preorder, 1 preorder line, 1 inventory unit, 3 activity events and 3 idempotency records. There were no payment entries or attachment files to transfer. The original password hashes were preserved.

`npm run test:migration` exercises import into isolated native PostgreSQL, session exclusion, overwrite refusal and persistence after restart. `npm run postgres:check` starts the real local stack, checks the website/API connection, then stops it. Stop the running website before these real-stack checks.

The local launcher tracks migration file checksums in `local_schema_migrations`. Do not run `prisma migrate deploy` against this already-bootstrapped database: Prisma uses a different migration ledger. New SQL migration directories are applied by the launcher; applied migration files must not be edited.

## Backups and fallback

The previous `backup:local` / `restore:local` commands are specifically for PGlite and must not be used for the PostgreSQL directory. The migration backup is a preserved PGlite recovery point, not an ongoing backup of new PostgreSQL writes. Native PostgreSQL manual backup, verification, isolated restore and explicit activation are now available; see [POSTGRESQL-BACKUP.md](POSTGRESQL-BACKUP.md). Scheduling and retention remain unconfigured. Do not delete or replace the original recovery point.

`npm run dev:pglite` runs PGlite 0.6.1 (PostgreSQL 19) from the separately migrated `local-data/development-v19` directory, only while the native stack is stopped. It is a fallback, not a synchronized copy: new PostgreSQL records will not appear there. Normally use only `npm run dev` to avoid diverging data.

Public deployment remains disabled. No database password, API key, real user's record contents or local auth secret should be shared in logs/screenshots.


The active native server was upgraded to PostgreSQL 18.7 after backup on 2026-11-29. See [SECURITY-UPGRADE.md](SECURITY-UPGRADE.md) for verification and full rollback instructions.


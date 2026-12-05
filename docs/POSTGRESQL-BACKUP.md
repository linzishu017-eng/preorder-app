# PostgreSQL daily backup and recovery

Implemented and verified on 2026-11-29. These commands are for the native PostgreSQL local version. The older `backup:local` and `restore:local` commands apply only to PGlite.

## Make a backup

1. Stop the website with Ctrl+C and wait for shutdown to finish.
2. In the Z project workspace terminal, run:

```powershell
npm run backup:postgres
```

The command creates a new timestamped folder under:

```text
Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups
```

It briefly starts the database in maintenance mode, without the API, web UI or account cleanup, then shuts it down cleanly before copying. It includes the full database cluster, credentials needed to reopen it, and private attachments. Logs and the local password-reset outbox are excluded. Empty database directories are preserved. A file inventory and SHA-256 hashes are checked before success is reported; a completion manifest is written only after copying finishes. Existing destinations are never overwritten.

The first backup has already been created and verified:

```text
Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups\postgresql-2026-11-29T06-39-36.941Z
```

Restart with `npm run dev` when finished. A practical manual routine is to back up after a day of important changes and before an upgrade or correction involving many records. No scheduled task, automatic deletion or retention rule has been enabled.

## Verify a backup

Use the exact folder printed by the backup command:

```powershell
npm run backup:verify -- "Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups\postgresql-2026-11-29T06-39-36.941Z"
```

Verification checks the full inventory, sizes, hashes, directory structure, operating system, architecture and PostgreSQL binary version. It rejects extra/missing files, invalid paths and symbolic links. This is corruption detection, not proof of authenticity: use only backups you created and trust.

## Restore without overwriting the current database

Stop the website before switching databases. Restore the chosen backup into a **new, nonexistent** directory inside this project's `local-data`:

```powershell
npm run restore:postgres -- "Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups\postgresql-2026-11-29T06-39-36.941Z" "Z:\下载\GPT\Preorder-Payment-Tracker\outputs\preorder-tracker\local-data\postgresql-restored-20261129"
```

Choose another new directory name if this one already exists. Restore validates the backup before copying, verifies copied bytes, boots the restored database on an isolated temporary port, revokes old sessions and reset tokens, rotates the application signing secret, and shuts it down. It does not expose the restored database through the website or run scheduled account cleanup during the drill. The original database and backup remain untouched.

If interrupted, `restore-in-progress` remains and the launcher will reject that directory. Do not remove the marker to bypass verification; investigate the failure and restore again into another new directory.

## Explicitly switch to the restored data

After restore reports success, and with the website stopped:

```powershell
npm run postgres:use -- "Z:\下载\GPT\Preorder-Payment-Tracker\outputs\preorder-tracker\local-data\postgresql-restored-20261129"
npm run dev
```

Sign in again using the password valid at the backup date. Check orders, amounts and attachments. Selection is saved in `local-data/postgres-active.json`, so subsequent `npm run dev`, `postgres:check` and `backup:postgres` use the selected directory. Switching is serialized with application startup and refuses in-use or incomplete directories. Neither database is overwritten.

To return to the current upgraded database, stop the website and run:

```powershell
npm run postgres:use -- "Z:\下载\GPT\Preorder-Payment-Tracker\outputs\preorder-tracker\local-data\postgresql-18.7-20261129"
npm run dev
```

The two databases are independent: records added after a backup are not present in its restored copy, and records added after switching are not merged back automatically. A restore rolls back account/deletion state as well as orders; an older backup may contain accounts or records subsequently deleted. Check this before using restored data.

## Storage and compatibility

- All controlled backup, restore, test, temporary and cache writes stay under `Z:\下载\GPT`. Normal application/system-managed logs are outside this guarantee.
- Backups contain private business data, password hashes and local database credentials. They are not encrypted by this tool. Keep the folder private; do not upload it to a public repository or share it in chat.
- These are physical local backups. Restore requires the same OS and architecture. Current 18.7 snapshots use the current runtime. Trusted 18.4 snapshots use the retained runtime registered in runtime-compat.json first, then the restored copy is checked with 18.7 before activation is allowed. Other versions are rejected. Keep outputs/rollback-before-security-20261129 intact; this is not a general major-version migration tool.
- Same-drive backups protect against accidental edits but not loss of Z itself. An additional disk/cloud destination would require a separate decision, consistent with the current Z-only storage rule.
- Automatic schedules, retention deletion and off-device copies are not configured. Existing backups are never automatically removed.

## Verification record

`npm run test:backup:postgres`: 12 tests passed, including running-instance and lock rejection, valid snapshot/empty directories, overwrite refusal, corrupted attachment/path rejection, restored records and attachment contents, session invalidation, explicit activation/rollback with an isolated selection file, and unchanged original records. No user database was replaced during testing.

The real local database received its first backup (1,432 files), followed by a successful frontend/API/native-database startup check. Test logs are in `Z:\下载\GPT\Preorder-Payment-Tracker\work\postgres-backup-test.log` and `postgres-backup-stack-check.log`.

Full regression after these changes: `npm test` passed 90 tests, with 0 failures. See `Z:\下载\GPT\Preorder-Payment-Tracker\work\postgres-backup-regression.log`.

Latest upgrade verification: work/upgraded-test-backup-postgres.log also covers an 18.4 snapshot restored and opened on 18.7 while its source remains unchanged. Latest backup: outputs/backups/postgresql-2026-11-29T07-04-53.275Z. Full program rollback is described in [SECURITY-UPGRADE.md](SECURITY-UPGRADE.md); selecting the old data directory alone is not a binary rollback.


## Automatic backup after stopping the website

After starting with `npm run dev`, press Ctrl+C once to stop the website normally. The launcher closes the web server and API, stops PostgreSQL, releases the runtime lock, then creates and verifies a complete backup in `Z:\下载\GPT\Preorder-Payment-Tracker\outputs\backups`.

Keep the terminal open until `Automatic backup verified: ...` appears. Each stop creates a separate snapshot; old backups are not automatically deleted. If copying or verification fails, the terminal reports an error instead of success. Review the error and retry the manual backup command when the application is stopped.

Closing a browser tab does not stop the server or trigger backup. Closing the terminal window, terminating processes or losing power cannot guarantee a backup. Do not press Ctrl+C again while backup is running. Startup failures and `npm run postgres:check` do not trigger automatic backup.

An already-running launcher must be restarted to load this change. Its first stop still uses the previous launcher; automatic backup takes effect after the next `npm run dev`.

No second-disk destination has been configured. These snapshots remain on Z and do not protect against loss of that drive. There is no scheduled background task or automatic retention deletion.

Validation: isolated PostgreSQL backup/restore checks cover the new automatic snapshot, attachment inventory and preservation of source data. Signal handling, graceful API shutdown requests, cleanup ordering and failure paths have separate unit tests. Actual Windows console Ctrl+C behavior with the user's running site was not exercised; no real business records were changed by these tests.
# Local backup and recovery

This workflow supports the local PGlite development database only. It does not back up an external PostgreSQL server. Run commands from the preorder-tracker project folder. Stop the app with Ctrl+C first, and restart once after upgrading from a version without the data lock before relying on its running-process protection.

## Create a backup

Choose a new destination name each time; its parent directory must exist.

```powershell
npm run backup:local -- local-data/development local-data/backup-2026-10-22
```

The backup contains the database and private attachments, including empty database directories and a SHA-256 file manifest. It excludes auth-secret and the password-reset outbox. An active local database blocks backup. Existing destinations are never overwritten. An interrupted backup without a complete manifest is unusable; retry with a new destination.

## Restore without overwriting current data

```powershell
npm run restore:local -- local-data/backup-2026-10-22 local-data/restored-2026-10-22
```

Restoration verifies file paths, inventory and hashes, applies current migrations, and revokes saved sessions and password-reset links. Password hashes and business records remain; sign in again with your existing password. Failed restores may leave a partial directory: do not start it, and retry using a new destination after resolving the failure. Restore only backups you created and trust: hashes detect damage, not malicious modification of both data and manifest.

After successful restoration, use the recovered directory in the current PowerShell terminal:

```powershell
$env:LOCAL_DATA_DIR = (Resolve-Path 'local-data/restored-2026-10-22').Path
npm run dev
```

Check your records and attachments. The original development directory remains untouched. To return to it, stop the app, remove the override, then start again:

```powershell
Remove-Item Env:LOCAL_DATA_DIR
npm run dev
```

## Retention and limitations

- Backups contain private business data and password hashes and are not encrypted by this tool. Store them in a private location; do not commit or upload them publicly.
- No backups are created or removed automatically. Retention and external copies remain operator decisions.
- Restoring an old backup reverts to its historical account state. Reconcile account-deletion requests made after that snapshot before using it; requests already in the snapshot retain their original deadlines and the normal startup cleanup applies them.
- A backup on the same disk protects against some accidental changes, not disk loss. External backup destinations are optional and must be chosen by the operator.
- After a crash, the exclusive database.lock directory may remain. Only remove that empty lock after confirming every app/backup process using this data has stopped. Never delete the database directory to clear a lock.

## Automated verification

`node --test test/local-backup.test.mjs test/local.test.mjs` uses disposable synthetic data. It checks active-writer exclusion, non-overwriting destinations, restored database records and attachment bytes, revoked sessions/reset links, corruption detection, path traversal rejection and ordinary persistence. It never restores over the user's development data.

Verified on 2026-10-22: full regression passed 77 tests with zero failures (`work/local-backup-regression.log` in the workspace root). A subsequent additional startup test verified the restored directory through `startLocalApi`; the updated backup suite passed all 7 tests (`work/local-backup-test.log`). No user database was backed up or overwritten. These checks cover local PGlite recovery, not external PostgreSQL recovery or a completed security audit.

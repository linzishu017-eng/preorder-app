# Account deletion and restoration

Owner decision: deactivate immediately, allow cancellation for 30 days, then delete business data. Public deployment remains deferred.

## Local behavior

- Settings > Delete account requires the current password and typing DELETE.
- Deactivation revokes sessions. Normal login and business requests cannot access the account.
- Sign-in > Restore a deactivated account accepts the existing email and password before the deadline. Restoration preserves records and creates a new session; old sessions stay revoked.
- Repeated deletion requests preserve the original deadline.
- The cleanup worker runs at startup and every minute in the local development and production server entry points. If the app is closed, overdue deletion waits until the next startup.
- Due cleanup removes account records transactionally. Attachment keys enter a durable cleanup queue; failed file removal retries later.
- Exported reports and independently created backups are outside this cleanup mechanism. Backup retention remains a separate decision.

## Database upgrade

Apply migration `202610200001_account_deletion`, then reapply `prisma/setup-roles.sql` with the database administrator connection. Local development applies migrations through its normal startup path. Runtime business roles cannot directly invoke permanent account cleanup.

## Verification — 2026-10-21

- Full regression: 71 passed, 0 failed (`work/account-deletion-regression.log`, relative to workspace root).
- After adding missing-row guards for concurrent cleanup during refresh/reset: targeted auth and account deletion suites, 28 passed, 0 failed (`work/account-deletion-auth-recheck.log`).
- Previous native PostgreSQL run: 16 passed, 0 failed (`work/account-deletion-native.log`). This run preceded the final missing-row guards; it is not a fresh native validation of those guards.
- Frontend build passed in the previous checkpoint (`work/account-deletion-build.log`).
- Browser: isolated synthetic account signed in, opened Settings, deactivated, returned to sign-in, restored using the existing credentials, and still displayed Moonlit Figure on Products. No captured warning/error console entries. Evidence: `work/frontend-qa/account-restored.png`.
- API tests cover deadline preservation, session invalidation, restoration, expiry, owner isolation, transactional purge and failed file cleanup retry. Native tests cover competing deletion/restoration/cleanup requests.

This is feature verification, not completion of the broader security audit or approval for public launch. Local backup/restore verification was completed subsequently; see LOCAL-BACKUP.md. The broader security review and external PostgreSQL backup/restore verification remain outstanding.

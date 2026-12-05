# Public pilot plan

## Confirmed by the owner — 2026-10-19

- Registration will be open to anyone.
- Start with free service allowances; their limitations are acceptable.
- Initial audience: Malaysia and Singapore.
- Do not purchase services or create paid resources without specific authorization.
- Finish the local version first; public deployment is deferred.
- Account deletion: deactivate immediately, allow restoration for 30 days, then delete business data and attachments.

## Pending decisions

- Hosting/database/private storage/email providers, after verifying current free allowances and regional availability.
- Domain and sender identity; a provider subdomain may be used for a pilot if accepted.
- Expected initial user count, storage quotas and acceptable downtime.
- Draft recovery: whether financial form contents may persist on users' devices.
- Backup retention and notification channels. The account deletion grace period is already agreed at 30 days.
- Operator identity and contact details for privacy information and support.

## Work before public release

- Verify email ownership and add registration abuse controls.
- Provide account deletion and appropriate data retention behavior, with policy decisions agreed first.
- Configure transactional recovery/verification email, persistent private attachments and backups.
- Prepare deployment, migration, rollback, health monitoring and production configuration.
- Review dependency risks and application security, then test capacity with synthetic data.
- Verify HTTPS authentication, owner isolation, retries, file access and restoration in the chosen environment.

Existing local functionality and passing tests are not production readiness approval. No public deployment has been performed.

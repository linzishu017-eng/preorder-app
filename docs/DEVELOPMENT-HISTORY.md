# Preorder Payment Tracker

**Local database update (2026-11-29):** `npm run dev` now runs persistent native PostgreSQL. Existing local data has been migrated. See [LOCAL-POSTGRESQL.md](docs/LOCAL-POSTGRESQL.md) for startup, data locations and backup limitations. `npm run dev:pglite` is the preserved legacy mode.

Frontend design reference: [DESIGN.md](DESIGN.md), adapted from the locally downloaded
[VoltAgent awesome-design-md library](design-references/README.md). Frontend work should read
this specification first. The React frontend now connects to the local API.

This is the formal product project, separate from `ai-dev-team`. All application-facing content and identifiers use English.

## Completed

- 19 Prisma models and 11 enums based on the agreed API/database design.
- Initial PostgreSQL migration for tables, relations and indexes.
- Custom migration for monetary checks, immutable payment history, private-data row-level security and relationship constraints.
- Separate restricted business and authentication database roles.
- Generated Prisma Client and executable local database tests.
- Express login/session, private catalog, preorder and payment/refund APIs.
- Transactional idempotency response replay, order locking, pricing/cancellation and ledger corrections.
- Persistent local development mode and HTTP/OpenAPI integration tests. See [BACKEND.md](docs/BACKEND.md) for implemented routes and test limits.
- Shipment assignment/progress, partial and direct receipt, inventory browsing/updates, resale profit, sale void/correction and non-sale transfer.
- Overview totals/previews, owner-private global search, activity history and in-app reminders.
- Profile/preferences updates, password change and single-use password recovery with a local development outbox.
- Private product images/payment proofs, validated upload, primary-image replacement and short-lived authenticated downloads.

- English frontend, seller statistics, six reports, CSV exports and wishlist-to-preorder conversion.
- Account deactivation with a 30-day restoration window and overdue cleanup. See [ACCOUNT-DELETION.md](docs/ACCOUNT-DELETION.md).
- Offline local backup and non-overwriting restore with file integrity checks. See [LOCAL-BACKUP.md](docs/LOCAL-BACKUP.md).

## PostgreSQL backup and recovery

Stop the website, then run `npm run backup:postgres` to create a verified Z-drive backup. See [POSTGRESQL-BACKUP.md](docs/POSTGRESQL-BACKUP.md) for verification, restore to a new directory, explicit activation and rollback. The old `backup:local` command is PGlite-only.

## Local completion review

See [the local security review](docs/LOCAL-SECURITY-REVIEW.md) for the Z-drive project location, resolved findings, verification results and public-launch exclusions. Open the Z-drive workspace and create a new terminal to apply its temporary/cache paths.

## Open in VS Code

Open `preorder-tracker.code-workspace`. In its terminal:

```powershell
npm run dev
```

Open http://localhost:5173 for the website. Register an account, add Products and Sellers, then create a Preorder. Keep the terminal open; Ctrl+C stops the website and API. Data persists across restarts. See [FRONTEND.md](docs/FRONTEND.md) for available workflows and limitations. Run `npm test` for automated API checks and `npm run test:native` for native PostgreSQL concurrency checks.

Default tests run actual migrations in isolated PGlite instances and do not affect development accounts. Feature verification records are in docs/WISHLIST-VERIFICATION.md, docs/ACCOUNT-DELETION.md and docs/LOCAL-BACKUP.md. Native PostgreSQL checks are separate from PGlite tests. No OpenAI API call is needed.

To validate the Prisma model without a real database, set a harmless connection placeholder for that terminal:

```powershell
$env:DATABASE_URL='postgresql://validation:validation@localhost:5432/validation'
npm run db:validate
npm run db:generate
```

These two commands do not connect to that placeholder database. Do not use it for deployment. Dependencies are installed here; on another machine run `npm ci` first.

## Files

| File | Purpose |
|---|---|
| `prisma/schema.prisma` | ORM models and owner-scoped relations |
| `prisma/migrations/202609230001_initial/migration.sql` | Tables, indexes and foreign keys |
| `prisma/migrations/202609230002_guards/migration.sql` | Checks, triggers and row-level security |
| `prisma/setup-roles.sql` | Restricted NOLOGIN role setup after migrations |
| `docs/API_CONTRACT.md` | API behavior and business rules |
| `docs/openapi.yaml` | Request and response schemas |
| `docs/DATABASE_IMPLEMENTATION.md` | Security setup and remaining service responsibilities |
| `test/database.test.mjs` | Executable PostgreSQL migration tests |

## Deployment later

No hosted database has been provisioned. For a native PostgreSQL 15+ database, put its URLs in an ignored `.env`, and run `npm run db:deploy`. Run `prisma/setup-roles.sql` as its administrator, then provision separate LOGIN accounts inheriting only `preorder_app` or `preorder_auth`. Configure the remaining values from `.env.example`, then run `npm start`.

Never run user-facing business queries with the migration account. Do not use `prisma db push`: it does not represent custom SQL checks/RLS/triggers. See the implementation document before configuring a real database.

## Remaining deployment work

The English frontend, seller statistics, reports/CSV and wishlist are implemented. Production deployment remains unconfigured. Recovery uses a private local outbox, not an email provider; reminders refresh when fetched, not through a push service. See [BACKEND.md](docs/BACKEND.md) for the exact current boundary.




Local dependency/database upgrade and recovery notes: [SECURITY-UPGRADE.md](docs/SECURITY-UPGRADE.md).

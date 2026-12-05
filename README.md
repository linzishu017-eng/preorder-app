# Preorder Payment & Inventory Tracker

## Download and start on Windows

**[Download the Windows ready-to-run ZIP](https://github.com/linzishu017-eng/preorder-app/releases/download/v0.1.0-windows-preview/Preorder-Tracker-Windows-x64-0.1.0.zip)** · [Release page and checksums](https://github.com/linzishu017-eng/preorder-app/releases/tag/v0.1.0-windows-preview)

No Node.js or PostgreSQL installation, terminal commands, or OpenAI API key is required. The ZIP includes the runtime and database.

1. Download **Preorder-Tracker-Windows-x64-0.1.0.zip** using the link above, or open the release page, expand **Assets**, and select that exact filename.
2. Right-click the downloaded ZIP and choose **Extract All**. Extract the entire package into a writable local folder. Do not launch it from inside the ZIP.
3. Open the extracted **Preorder-Tracker-Windows-x64-0.1.0** folder and double-click **Start.cmd**. Keep `app`, `runtime` and `Start.cmd` together.
4. Keep the startup window open. First startup initializes a new database and may take a minute. Your browser opens **http://localhost:5180** when ready; if it does not, open that address manually after the window displays **READY**.
5. Choose **Create an account**, register your own account, then start recording your preorders and payments. Each installation begins with empty data.

**To stop:** return to the startup window and press **Enter once**. Wait until **Automatic backup verified** appears before closing the window. Closing the browser tab alone does not stop the application. Closing the startup window directly can interrupt shutdown and backup.

**Which ZIP should I choose?** For double-click use, download the **Windows-x64** ZIP linked above. **Code → Download ZIP**, **Source code (zip)** and **preorder-app-source-0.1.0.zip** contain source for developers and are not the ready-to-run Windows package.

### If startup does not work

- Use **Windows x64** and extract every file; keep the bundled folders together.
- Choose a writable local folder outside Program Files. Do not run multiple copies at once.
- Ports **5180** and **55440** must be free. Read the error in the startup window if another application occupies them.
- This is an unsigned preview build. If Windows or antivirus blocks it, keep system protections enabled and check the published checksum before seeking help.
- Your records are in `app/local-data`; backups are in `backups`. Keep these folders when updating and make a separate backup first.

## Features

Preorders, payment history, receipts, inventory, sales and profit tracking; batch actions; CSV/Excel import previews; reports and CSV exports; product images; local backups; eight interface languages (English, Chinese, French, Japanese, Korean, Spanish, Portuguese and Arabic).

## Local data

Data stays in `app/local-data` inside the extracted folder. Backups are in `backups`. No existing user's accounts, orders, private attachments or credentials are included in the download. No cloud service is deployed. Keep separate copies of your data before upgrading.

## Preview limits

Windows x64 only. Tested on the maintainer's Windows machine in an isolated package, not yet on a clean second PC or Windows ARM. The app package is unsigned. Website and database ports 5180 and 55440 must be free. Email delivery and automatic updates are not configured. Password recovery messages are written to a private local reset-outbox folder. See the bundled README for details.

## Source and license

The full application source is now available directly in this repository: `frontend/`, `src/`, `prisma/`, `scripts/`, `packaging/`, `test/` and `docs/`. Clone the repository or use Code → Download ZIP. The historical preview source archive remains available under Releases. The application is MIT licensed (see LICENSE). Bundled third-party components retain their own licenses; the portable package includes a component inventory and runtime license.

Checksums are published with the release. The ZIP contains a per-file release manifest. Normal user data and backups are never intended for this public repository.

## Repository structure and development

- `frontend/src`: React interface and eight language catalogs.
- `src`: Express API, authorization, ledger and inventory logic.
- `prisma`: schema, migrations and restricted database roles.
- `scripts`: development servers, database and backup tools.
- `packaging`: Windows portable launcher, build scripts and smoke tests.
- `test`: regression and native database tests.
- `docs`: OpenAPI contract, architecture and historical validation notes.
- `design-references`: vendored MIT design references with upstream attribution.

Install dependencies with `npm ci`; build with `npm run build`; run isolated regressions with `npm test`. For a ready-to-run desktop experience, use the Windows release ZIP. The historical developer/native backup tools retain the original Z-drive workspace convention; see docs before running migration or restore commands. No previous installation data is supplied. `runtime-compat.json` is intentionally empty: private rollback binaries are not distributed. `.env.example` contains placeholders only.

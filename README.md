# Preorder Payment & Inventory Tracker

A local Windows app for preorders, payments, inventory and resale tracking. MIT licensed.

## Download / 下载

Open [Releases](https://github.com/linzishu017-eng/preorder-app/releases) and download **Preorder-Tracker-Windows-x64-0.1.0.zip** from the Windows preview release. Do not download GitHub's automatically generated "Source code" ZIP if you want the ready-to-run app.

1. Extract the entire ZIP into a writable local folder.
2. Double-click **Start.cmd**. Node.js and PostgreSQL are included; no developer tools or API key are needed.
3. The browser opens http://localhost:5180. Register your own account.
4. When finished, press **Enter** in the startup window and wait for **Automatic backup verified** before closing it.

下载 Windows ZIP，完整解压后双击 **Start.cmd**。首次运行会创建空白数据库，请注册自己的账号。结束时在启动窗口按一次回车，等待备份校验完成再关闭。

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

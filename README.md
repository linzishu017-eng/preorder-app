# Preorder Payment & Inventory Tracker

A local-first Windows workspace for collectors and individuals who want to keep preorders, payments, inventory and resale records together.

Track the full journey: **Preorder → Payment → Receipt → Inventory → Sale**. See what is still on the way, how much remains to be paid, what you currently own, and the profit or loss on items you have sold.

## Why use it?

- **One connected workflow:** keep products, sellers, preorder lines, payment records, received items and sales linked, instead of maintaining separate spreadsheets.
- **Clear payment history:** record deposits, additional payments, refunds and corrections. Outstanding balances are calculated from the records; overpayments remain visible as negative balances.
- **Inventory that follows each item:** confirm full or partial receipt, track owned units, and record sales with item costs and selling fees to calculate realized profit.
- **Useful day-to-day tools:** batch receipt and order archiving, saved filters, product thumbnails and image previews, a wishlist, reminders and an in-app guide.
- **Reports and data portability:** review monthly spending, sales revenue and profit trends by currency; export CSV reports or preview CSV/Excel imports and check duplicates before committing.
- **Private local storage:** the application and PostgreSQL database run on your computer. Each account sees its own business records. Normal shutdown creates a verified local backup.
- **Eight interface languages:** English, Simplified Chinese, French, Japanese, Korean, Spanish, Portuguese and Arabic, including right-to-left Arabic layout.
- **Easy Windows startup:** extract the portable ZIP and double-click `Start.cmd`. Node.js and PostgreSQL are included.
- **MIT open source:** inspect, modify, redistribute or use the application commercially under the MIT license.

Amounts remain separated by currency; this is a record-keeping tool and does not process payments. Local account isolation does not encrypt files against someone who has access to your Windows account or disk. Email delivery, cloud synchronization and automatic updates are not configured in this preview.

## 项目介绍

这是一个面向收藏者和个人使用的**预购付款与库存管理工具**，将「预购 → 付款 → 收货 → 库存 → 出售」串成完整流程，方便查看还有哪些商品没到货、还需付多少钱、目前持有哪些商品，以及出售后的实际盈亏。

主要特点：

- **订单与付款关联**：统一记录商家、商品、订金、补款、退款和更正历史，自动计算余额，超额付款也能保留记录。
- **从收货到出售**：支持分批收货、逐件库存追踪，以及根据商品成本和销售费用计算已实现利润。
- **减少重复操作**：提供批量收货、订单归档、常用筛选条件、商品图片、愿望清单、提醒和使用帮助。
- **方便整理旧数据**：CSV／Excel 导入前可预览和检查重复；报表支持 CSV 导出，趋势按币种分别展示。
- **本机保存数据**：内置 PostgreSQL，账号之间隔离业务记录，正常关闭后自动生成并校验备份。
- **八种界面语言**：支持英文、简体中文、法语、日语、韩语、西班牙语、葡萄牙语和阿拉伯语。
- **解压双击启动**：Windows 运行包已包含运行环境，无需安装开发工具。
- **MIT 开源许可**：允许查看、修改、再分发和商用。

本项目用于记录付款，不实际转账或收款。当前为 Windows x64 本机预览版，未配置邮件发送、云同步或自动更新。

## Built with a four-agent development team

This project was developed with a four-agent development team, supporting requirements planning, implementation, testing and review. Work was checked through automated tests and isolated database and browser validation.

This describes how the project was developed. The distributed tracker runs as a local application; using its order, payment and inventory features does not require an LLM service or an OpenAI API key. The separate AI development-team tooling is not part of this application repository.

## 四 Agent 协同开发

本项目使用此前搭建的**四个 Agent 开发团队协同开发**，辅助完成需求规划、功能实现、测试与审查，并结合自动化测试、隔离数据库验证和浏览器检查推进开发。

这是项目的开发方式。发布的软件在本机运行，日常管理订单、付款和库存无需调用大模型，也无需提供 OpenAI API Key。独立的 AI 开发团队工具不包含在本应用仓库中。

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

### 下载和双击启动（中文）

1. 点击上方 **Download the Windows ready-to-run ZIP**，或进入发行页面，在 **Assets** 中下载 **Preorder-Tracker-Windows-x64-0.1.0.zip**。
2. 右键 ZIP，选择 **全部解压 / Extract All**，将整个压缩包解压到可写入的本机文件夹。不要直接在压缩包内运行。
3. 打开解压后的文件夹，双击 **Start.cmd**。无需安装 Node.js、PostgreSQL，也无需 API Key。
4. 保持启动窗口打开。首次启动会创建空白数据库，可能需要等待约一分钟。浏览器会自动打开 **http://localhost:5180**；如果没有自动打开，等窗口显示 **READY** 后手动访问该网址。
5. 点击 **Create an account** 注册自己的账号，即可开始使用。登录页的 **Language** 可切换中文等界面语言。
6. 使用结束后，在启动窗口按一次 **回车**，等出现 **Automatic backup verified** 再关闭窗口。只关闭浏览器不会停止程序。

要双击使用，请下载上述 **Windows-x64** 运行包；仓库的 **Code → Download ZIP** 和 **Source code** 是开发源码。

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

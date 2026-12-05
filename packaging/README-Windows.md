# Preorder Payment & Inventory Tracker — Windows portable edition

Windows x64 local application. No Node.js, npm, PostgreSQL installation or API key is needed. MIT licensed; third-party licenses remain in their package directories and runtime/LICENSE.txt.

1. Extract the entire ZIP into a writable local folder. Do not run it inside the ZIP or Program Files. Keep the `app` and `runtime` folders beside `Start.cmd`.
2. Double-click **Start.cmd**. Initial database setup may take a minute. The browser opens http://localhost:5180 when ready.
3. Register your own account. Each copy starts with an empty database. No sample account or business records are supplied.
4. Keep the terminal window open while using the application. To finish, return to that window and press **Enter** once. Wait for **Automatic backup verified** before closing it. Ctrl+C is also supported, but closing the window directly or powering off can interrupt backup.

Data and attachments live in `app/local-data/postgresql`; verified offline backups go in `backups`. Temporary files stay in `temp`. Back up the entire folder to a separate disk. Do not replace or delete `app/local-data` during an update. This edition has no automatic updates or GitHub synchronization.

Only this computer can connect. Ports 5180 (website) and 55440 (database) must be free. Close an existing copy before starting another. An in-use lock is never deleted automatically. If shutdown was interrupted, do not delete locks while any matching Node/PostgreSQL process is running.

Password recovery is local: no email service is configured. Recovery messages, when requested, are private JSON files under `app/local-data/postgresql/reset-outbox`. The owner of this Windows account can read local data, backups and recovery messages; use a trusted personal computer.

To verify a backup, drag its folder onto **Verify-backup.cmd**. Restore is deliberately explicit: use the bundled Node runtime with `app/packaging/portable.mjs restore BACKUP NEW_DIRECTORY`, where NEW_DIRECTORY is a new folder inside `app/local-data`. This verifies an isolated restore and does not overwrite active data. Keep the current database until you have checked recovery and arranged an explicit switch.

The binaries are not code-signed as a complete application. Windows policy or antivirus may block execution. Do not disable system protections; use the published checksum to identify the downloaded release and ask for help if it is blocked. Windows on ARM and 32-bit Windows are not covered by this release.

## 中文快速开始

完整解压 ZIP 后双击 **Start.cmd**。无需安装开发环境。浏览器自动打开后注册自己的账号。使用结束，在启动窗口按一次回车，等出现 **Automatic backup verified** 再关闭。所有数据保存在解压目录；请勿删除 `app/local-data`，并定期把整个目录备份到另一块硬盘。

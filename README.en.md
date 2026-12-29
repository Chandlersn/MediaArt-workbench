<div align="center">

<img src="public/images/mediaart.png" alt="" width="82" height="82">

# MediaArt Workbench

**Run an arts competition on your own computer** from the first registration spreadsheet to the last certificate delivery.

[简体中文](README.md) · **English**

[Quick start](#quick-start) · [Try the sample](#try-the-sample) · [Event guide](docs/workflows.en.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/report-dark.png">
  <img src="docs/images/report.png" alt="Project dashboard with 112 registrations, 83% of attendance records confirmed, 72% of certificates received and seven outstanding tasks" width="100%">
</picture>

Project dashboard · v2.8.0 · Sample data · [Narrow screen preview](docs/images/report-mobile.png)

</div>

## Running an event

In the example above, 78 performers have checked in and 70 have scores. Select **已到场待记分** to open score entry for the preliminary round. When performers advance, the finals coordinator can see who still needs a slot. The original running order and scores stay with the preliminary round.

The application interface is in Simplified Chinese. This README and the [English event guide](docs/workflows.en.md) include the on-screen labels so you can follow along.

| Stage | What the team does | What you keep |
| --- | --- | --- |
| [Registration](docs/workflows.en.md#registration-and-files) | Merge Excel and CSV files, review duplicates and follow up on missing documents by organization. | Participant files, outstanding items and follow-up dates |
| [Event day](docs/workflows.en.md#event-day) | Schedule performances, check performers in by number, paste scores and resolve ties at the cutoff. | Running orders, group rankings and advancement history |
| [Awards and printing](docs/workflows.en.md#awards-and-printing) | Assign awards, reuse registration details and print through PrintPress or Workbench. | Award review sheets, certificate batches and built-in print history |
| [Delivery](docs/workflows.en.md#certificate-delivery) | Scan certificates by recipient, record pickup or shipping and confirm receipt manually. | A manifest for each handoff, including cancelled deliveries |
| [Reporting](docs/workflows.en.md#project-dashboard) | Review progress by round, organization and batch. View project finances with the appropriate permissions. | A copyable summary and an Excel workbook |

**New in 2.14 · [Connect PrintPress from Home](docs/workflows.en.md#printpress-handoff)**

Select 批印坊 next to the date on Home to check the detected version, scan again or choose an installation. Confirm the executable before running a test in a temporary folder. Built-in printing and spreadsheet export remain available. The resource library now supports folder search and pagination. [10,000-file benchmark](docs/性能验证.md)

**[Project tasks](docs/workflows.en.md#project-tasks).** Select a project once, then open the right round, certificate batch or delivery list from Home. Check missing files on demand or [review possible duplicates, missing scores and advancement records](docs/workflows.en.md#registration-and-score-checks). [Desktop](docs/images/desk.png) · [Narrow screen](docs/images/desk-mobile.png)

**Codex and WorkBuddy.** Copy your local MCP configuration from Help (使用说明) in the desktop app. Ask your assistant for a progress report or certificate check. Participant rows stay in Workbench. [Connection guide and prompts](docs/external-tools.en.md)

> Use mediaart to check outstanding tasks and missing files for Winter Showcase. Give me the three highest priorities. Ask me to choose if several projects match. List unverified files separately. Read only.

**PrintPress handoff.** Workbench manages registrations, awards, certificate numbers and delivery. The Windows desktop app can send a reviewed list to a local copy of PrintPress (批印坊). Reuse an existing list and template, then check a proof before printing. Review recent PrintPress jobs in Workbench and confirm physical output at the printer. [Preview the handoff](docs/images/printpress.png) · [See which fields are shared](docs/workflows.en.md#printpress-handoff)

## Quick start

### Windows desktop

The local build `MediaArt-Workbench-2.28.0-win-x64.exe` can [prepare a project review](docs/workflows.en.md#write-a-project-review) from a completed project. Check the figures, add your own lessons and resume longer drafts in the same tab.

The workbench generates [import templates from saved fields](docs/workflows.en.md#import-templates). Download a blank form in Settings (设置 → 导入模板下载) or on a list page. Excel files include choices and entry hints. Preview checks the latest field settings again.

Version 2.26.0 added [project presets](docs/workflows.en.md#project-presets) and a [visual certificate numbering tool](docs/workflows.en.md#certificate-numbering). Choose a competition, class, performance or exhibition to start with matching stages and optional fields. Press `Ctrl+K` and search for 证书编号 to choose a format and check the next three numbers.

Version 2.25.0 added a [guided overview](docs/workflows.en.md#project-setup). Start with a project or an existing registration file, then follow a suggestion based on the selected project.

Version 2.24.0 added [reusable art categories](docs/workflows.en.md#registration-and-files) and [archive tools](docs/workflows.en.md#archive-management) for batch uploads, file search, duplicate filenames and undoing deletions.

Version 2.23.0 introduced [business libraries](docs/workflows.en.md#business-libraries). Group cards by activity, define fields, link records to projects, organizations or participants and export filtered results to Excel. Start a linked review from the dashboard after closing a project.

[Project costs and payments](docs/workflows.en.md#project-costs-and-payments) support [custom stages](docs/workflows.en.md#competition-stages). People, expenses and vendors share the same directory as finance, with multiple rates per person and [reusable groups for quick entry](docs/workflows.en.md#multiple-rates-quick-entry-and-reusable-groups). The download links below point to the published 2.16.0 release.

Version 2.16.0 adds [custom fields](docs/workflows.en.md#custom-fields) to projects, organizations and entrants. Keep a field on one record or reuse it on new forms and import templates. Each new record starts with blank values.

[Download for Windows x64](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/MediaArt-Workbench-2.16.0-win-x64.exe) · [SHA-256 checksum](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/SHA256.txt) · [Release notes](https://github.com/Chandlersn/MediaArt-workbench/releases/tag/v2.16.0)

The unsigned installer includes Python and SQLite. Before upgrading, quit the previous version and back up the working directory and any custom archive locations. Run the installer, then open the desktop shortcut.

On the first launch with an empty database, the app creates an `admin` account. Find its initial password in `%APPDATA%\MediaArt-workbench\workbench\data\initial_password.txt`. Change it after signing in and protect the password file.

[Windows installation and upgrades (Chinese)](BUILD_README.md) · [Build the installer](#development-and-testing)

### Run from source

Installers are distributed separately from the source tree. The following Windows PowerShell commands require Git, Node.js, npm and Python on your path. We tested with Node.js 24 and Python 3.12. The first dependency installation requires an internet connection.

```powershell
git clone https://github.com/Chandlersn/MediaArt-workbench.git
Set-Location MediaArt-workbench
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe scripts/init_admin.py
.\.venv\Scripts\python.exe -m server.main
```

Open [the local app](http://127.0.0.1:8080) and sign in as `admin` with the password printed in the terminal. The initialization script also saves it in `data/initial_password.txt`. Press `Ctrl+C` to stop the service. For subsequent starts, double-click `启动工作台.bat` in the repository root.

> The desktop and source versions use separate data directories and both default to port 8080. Close one before starting the other.

## Try the sample

To practice without changing the roster, open **概览 → 上手模式 → 用示例练习查重**. Check the second entry for 李青, read the feedback and click 仅选无冲突项 to reset. The exercise uses fictional data and discards changes when closed.

To test a real import, use a test project.

1. Add an organization under **机构**, then select it when creating a test project under **项目**. Save the [sample CSV](docs/examples/registration.csv). It contains three fictional entries, two for 李青 and one for 陈云.
2. Select **创建并导入报名** and choose the CSV. Check the project and organization carried over from the form, along with the work titles and instructors in the file.
3. With an empty roster, the preview shows **已选 2 / 3 人**. The second entry for 李青 is marked **疑似重复** and left unchecked for review. Previewing the file leaves the roster unchanged.
4. Select **导入所选 2 人** to import the two checked entries. Choose **去编排** to schedule the preliminary round. Before you assign slots, the project dashboard (**项目看板**) shows two registrations and two participants awaiting a slot.

[Registration preview](docs/images/registration.png) · [Certificate packing](docs/images/delivery.png) · [Full event guide](docs/workflows.en.md)

## Data and backups

- **Storage** — The desktop working directory defaults to `%APPDATA%\MediaArt-workbench\workbench`. The source version uses the repository root unless you set `WORKBENCH_HOME` before account initialization and startup. The database lives at `data/workbench.db` under that directory.
- **Migration** — Stop the service and copy the entire working directory, including hidden files and any separate archive and asset directories. JSON exports omit attachments. Full backups can contain account records and password hashes. Keep a separate copy before restoring.
- **Sharing** — Dashboard summaries and workbooks omit participant details, tracking numbers and financial amounts. Delivery exports can contain names, tracking numbers and notes. Review the manifest before any action marked **整批**, which can include other projects in the same batch.
- **Access** — Administrators can configure view, edit and delete permissions by module for editors and viewers. Personal tasks and follow-ups belong to individual accounts. Press `Ctrl+K` to search across the workspace.

## Development and testing

Vue 3, Pinia and Vite power the interface. A local Python service serves the API and built frontend, with SQLite for storage. On Windows, Electron starts the service and opens the desktop window.

For frontend development, leave the Python service running and run `npm.cmd run dev` in a second terminal. Open [the Vite development server](http://localhost:3004). Restart the Python service after backend changes.

| Command | Purpose |
| --- | --- |
| `npm.cmd test` | Run frontend unit and regression tests |
| `.\.venv\Scripts\python.exe -m pytest tests/python -q` | Test backend logic, permissions, persistence and startup |
| `npm.cmd run lint:quiet` and `npm.cmd run check` | Run lint and static checks |
| `npm.cmd run test:e2e` | Build the frontend and test browser workflows against an isolated database. Windows uses Edge by default. |
| `npm.cmd run build:win` | Build the Windows x64 installer in `dist-output-final/` |

[Documentation](docs/README.md) · [Architecture](docs/architecture.md#maintainer-guide) · [Testing guide](tests/README.md) · [Benchmarks](docs/性能验证.md) · [OpenAPI specification](server/swagger/openapi.yaml) · [Brand assets](branding/README.md)

## Contributing

[Report an issue](https://github.com/Chandlersn/MediaArt-workbench/issues) or follow the [contributing guide](CONTRIBUTING.md) to propose a change. Include your version, operating system, steps to reproduce and expected result. Use fictional records and remove names, contact details, ID numbers, passwords and tokens from logs and screenshots.

Released under the [MIT License](LICENSE).

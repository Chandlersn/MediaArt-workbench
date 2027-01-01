<div align="center">

<img src="public/images/mediaart.png" alt="" width="82" height="82">

# MediaArt Workbench

**A local workspace for arts competitions and showcases.**<br>
Use one roster for scheduling, scoring, awards and certificate delivery.

[简体中文](README.md) · **English**

[Quick start](#quick-start) · [Try the sample](#try-the-sample) · [Event guide](docs/workflows.en.md) · [Codex and WorkBuddy](#filing-records-with-codex-or-workbuddy) · [Changelog](CHANGELOG.md)

**Source version v2.35.0** · [Windows release v2.16.0](https://github.com/Chandlersn/MediaArt-workbench/releases/tag/v2.16.0) · [MIT](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/report-dark.png">
  <img src="docs/images/report.png" alt="The Winter Youth Showcase dashboard lists outstanding scores, performance slots and certificate deliveries by round" width="100%">
</picture>

Project dashboard · Sample data · [Narrow screen](docs/images/report-mobile.png) · [Project tasks](docs/images/desk.png)

</div>

## Running an event

In the preliminary round above, 78 performers checked in and 70 have scores. Select **成绩录入** next to **已到场待记分** to see [just the eight performers who still need scores](docs/images/task-focus.png). Each save moves the cursor to the next eligible performer. After the last score, the app checks the latest counts and returns to the dashboard. The finals coordinator can open **出场编排** to schedule the 12 performers waiting for slots.

The interface is in Simplified Chinese. This page and the [English event guide](docs/workflows.en.md) include the labels you will see in the app.

| Task | How it works |
| --- | --- |
| Combine registrations | Set up [rounds](docs/workflows.en.md#competition-stages), then [download a template](docs/workflows.en.md#import-templates) with your saved fields. Merge Excel and CSV files and review duplicates and missing documents. [Import preview](docs/images/registration.png) |
| Schedule performances once | Use the same running numbers for [check-in, scoring and advancement](docs/workflows.en.md#event-day). Generate [programs for organizers, hosts, stage crew and audiences](docs/workflows.en.md#event-program) from the saved schedule. |
| Prepare supplies and manage costs | [Supply lists](docs/workflows.en.md#supply-lists) total quantities by unit and produce preparation and issue checklists. [Estimate meals, certificates and supplies](docs/workflows.en.md#project-estimates) and review the difference before saving. Manage rates, wages and reimbursements in [project costs](docs/workflows.en.md#project-costs-and-payments). |
| Issue and deliver certificates | Assign [awards](docs/workflows.en.md#awards-and-printing) by rank or score. Check certificate numbers and fields, then [scan certificates by recipient](docs/workflows.en.md#certificate-delivery) and record shipping, pickup and receipt. [Delivery list](docs/images/delivery.png) |
| Close the project | Export a [project report](docs/workflows.en.md#project-dashboard) and carry figures into a [project review](docs/workflows.en.md#write-a-project-review). Keep notes, venue records and lessons learned in [business libraries](docs/workflows.en.md#business-libraries). |

| [Event program](docs/images/program-sheet.png) | [Supply list](docs/images/supply-sheet.png) |
| --- | --- |
| [![Generate a program with the original running numbers and times](docs/images/program-sheet.png)](docs/images/program-sheet.png) | [![Reuse supplies and total quantities by unit](docs/images/supply-sheet.png)](docs/images/supply-sheet.png) |

**Changed a registration by mistake?** Select **核对报名** on the event page. Compare the scheduled entry with the current registration, then restore the original fields, adopt the correction or keep both registrations. Workbench preserves the running number, attendance and score and returns to the same tab. [Recovery guide](docs/workflows.en.md#review-registration-changes) · [Screenshot](docs/images/event-recovery.png)

## From awards to PrintPress

Open **赛事现场 → 评奖与制证**. Switch between [award review](docs/images/awards.png) and [certificate fields](docs/images/awards-fields.png) without losing your draft. Editing certificate text leaves the rankings intact.

| Art category | Proficiency level | Group | Round | Project name |
| --- | --- | --- | --- | --- |
| Piano solo | Grade 8 | Junior | Provincial showcase | Winter Arts Showcase |

PrintPress (批印坊) receives **11 separate fields**. The five shown above travel alongside the certificate number, name, award, work title, instructor and submitting organization. Running numbers, scores and ranks stay on the review sheet.

1. On the Windows desktop, select **批印坊** on Home and check the detected installation. You can also download a single Excel sheet without installing PrintPress.
2. After issuing a batch, select **核对批印坊名单**. The first eight columns keep their names and order. The three new columns are art category, proficiency level and project name. Check any older group labels flagged for review.
3. Confirm the handoff, select a template in PrintPress, bind fields by column name and review a proof before printing. For future imports, keep the full ledger workbook. The print sheet contains only layout data.

[Handoff preview](docs/images/printpress.png) · [Field sources and earlier certificates](docs/workflows.en.md#certificate-fields-and-sync) · [Connection and reprints](docs/workflows.en.md#printpress-handoff)

## Quick start

| Choose a version | Start here |
| --- | --- |
| **v2.35.0** with the features shown above | [Run from source](#run-from-source) or [build the Windows installer](#development-and-testing). The local installer is named `MediaArt-Workbench-2.35.0-win-x64.exe`. |
| **v2.16.0** prebuilt release | [Windows x64 installer](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/MediaArt-Workbench-2.16.0-win-x64.exe) · [SHA-256](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/SHA256.txt) · [Release notes](https://github.com/Chandlersn/MediaArt-workbench/releases/tag/v2.16.0). This earlier version predates the certificate workflow, program formats and supply lists shown here. |

### Windows desktop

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
2. Select **创建并导入报名** and choose the CSV. Check the project and organization carried over from the form. The sample keeps 钢琴 (piano), 八级 (Grade 8) and 少年组 (junior) in separate columns for category, level and group.
3. With an empty roster, the preview shows **已选 2 / 3 人**. The second entry for 李青 is marked **疑似重复** and left unchecked for review. Previewing the file leaves the roster unchanged.
4. Select **导入所选 2 人** to import the two checked entries. Choose **去编排** to schedule the preliminary round. Before you assign slots, the project dashboard (**项目看板**) shows two registrations and two participants awaiting a slot.

## Filing records with Codex or WorkBuddy

In the desktop app, open Help (使用说明) and copy the local MCP configuration into your preferred client. Start with a read-only request.

> Use mediaart to check outstanding tasks and missing files for Winter Showcase. Give me the three highest priorities. Ask me to choose if several projects match. List unverified files separately. Read only.

To file meeting notes or a project review, select **复制助手指令** in a library or on a closed project's dashboard. Your assistant can prepare up to 20 drafts using the library's current fields. Edit the drafts, exclude duplicate titles and confirm which records to save. You can also save local archive copies. Share only material suitable for the assistant you choose.

[Setup and sample prompts](docs/external-tools.en.md) · [Draft review](docs/images/agent-review.png) · [Batch filing and local copies](docs/workflows.en.md#batch-filing-and-local-copies)

## Data and backups

- **Before restoring** — Review additions, changes and deletions when importing JSON or restoring a business backup. On confirmation the app saves a recovery copy. To undo a restore, open 备份管理 and choose the corresponding 恢复前 snapshot. Review any edits made since that restore before proceeding.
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

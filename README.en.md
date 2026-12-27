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
| [Awards and printing](docs/workflows.en.md#awards-and-printing) | Apply rank or score thresholds, check missing fields and print from templates. | Award review sheets, certificate batches and print history |
| [Delivery](docs/workflows.en.md#certificate-delivery) | Scan certificates by recipient, record pickup or shipping and confirm receipt manually. | A manifest for each handoff, including cancelled deliveries |
| [Reporting](docs/workflows.en.md#project-dashboard) | Review progress by round, organization and batch. View project finances with the appropriate permissions. | A copyable summary and an Excel workbook |

## Quick start

### Windows desktop

If you have the Windows x64 installer, run `MediaArt-Workbench-2.8.0-win-x64.exe` and open the desktop shortcut. The installer includes Python and SQLite. Before upgrading, quit the previous version and back up the working directory and any custom archive locations.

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

1. Create a test project under **项目** and an organization under **机构**. Save the [sample CSV](docs/examples/registration.csv). It contains three fictional entries, two for 李青 and one for 陈云.
2. Open **报名与资料 → 合并报名表**, select the CSV, then choose the project and organization you created as the defaults.
3. With an empty roster, the preview shows **已选 2 / 3 人**. The second entry for 李青 is marked **疑似重复** and left unchecked for review. Previewing the file leaves the roster unchanged.
4. Select **导入所选 2 人** to import the two checked entries. Open **项目看板** and select the test project. You should see two registrations and two performers awaiting a slot. Select **出场编排** to schedule the preliminary round.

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

[Testing guide](tests/README.md) · [Benchmarks](docs/性能验证.md) · [OpenAPI specification](server/swagger/openapi.yaml) · [Brand assets](branding/README.md)

## Contributing

[Report an issue](https://github.com/Chandlersn/MediaArt-workbench/issues) or follow the [contributing guide](CONTRIBUTING.md) to propose a change. Include your version, operating system, steps to reproduce and expected result. Use fictional records and remove names, contact details, ID numbers, passwords and tokens from logs and screenshots.

Released under the [MIT License](LICENSE).

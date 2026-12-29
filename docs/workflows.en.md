# Event operations guide

[Back to MediaArt Workbench](../README.en.md) · [简体中文](workflows.md) · **English**

This guide follows an arts competition through a preliminary round and a final, from the first registration to the last certificate. For a first run, use a few fictional entries. Chinese labels in parentheses match the controls in the app.

[Project setup](#project-setup) · [Registration and files](#registration-and-files) · [Event day](#event-day) · [Awards and printing](#awards-and-printing) · [Certificate delivery](#certificate-delivery) · [Project dashboard](#project-dashboard)

## Project setup

Choose **上手模式** on the overview (概览). To try duplicate detection, select 用示例练习查重. The three practice rows come from the bundled sample file and are never saved to the roster.

1. For your first project, enter a name and select a type. The organization is optional. Expand 更多设置 for the budget, dates, organizer, rounds and custom fields. If you have an Excel or CSV file, choose 已有报名表 followed by 创建并导入报名. The import page selects the new project and any single organization you picked.
2. Select a project to see a suggested next step. Open 查看进度与全部待办 for other tasks. Switch to 完整概览 to see personal tasks, metrics and the next 14 days of events. The app remembers your choice on this device for the current account.
3. Administrators can adjust role permissions under 用户管理. To view an event, staff need permission to view projects, participants and organizations. To record changes, they also need permission to edit projects and participants.

Press `Ctrl+K` or `Command+K` to search by task (导入名单, 签到, 打分, 报销 or 复盘), project, participant name or certificate number. Use the arrow keys to select a result, `Enter` to open it and `Esc` to close search. Filters narrow the results to business records. Clear the filters to see task shortcuts again.

New users start in 常用. Follow the four numbered steps for registration, event operations, certificates and delivery. Existing users who finished onboarding keep the full menu (全部). Switch views at the top of the sidebar.

### Project presets

Pick an activity under 新建项目 and enter its name. Use 填写选填项 to add details. The cost editor offers categories for each activity. Selecting a project never creates expenses.

| Activity | Stages | Optional details | Suggested costs |
| --- | --- | --- | --- |
| 举办比赛 · Competition | Preliminary, semifinal, final | Venue, division, registration deadline | Judges, prizes |
| 开展培训 · Training | Enrollment, classes, completion | Instructor, venue, class hours | Teaching, materials |
| 组织演出 · Performance | Rehearsal, dress rehearsal, show | Venue, show count, rehearsal date | Performers, lighting and sound |
| 举办展览 · Exhibition | Submissions, installation, opening | Venue, curator, booth count | Installation, transport |

Switch presets or use 取消套用 to remove suggestions. Your custom stages and completed fields stay in place. To start with shared defaults, choose the project type from the dropdown without selecting a preset. Existing project stages and fields stay unchanged. Guided mode adapts shortcuts and suggestions to the activity.

## Business libraries

Open **业务资料库** under **常用 → 基础资料** or **全部 → 资源与工具**. Each card opens a separate collection. The search box covers library names, field labels, tags and record content.

1. **Create and group**　Start with project reviews, equipment, contacts or venues. Choose **新建资料库** to add a card. Type a new group name or pick an existing one. Select an icon and a color.
2. **Define fields**　For a performance program, add a selection for event type, a numeric duration, a performance date and multiline stage notes. Enter one choice per line. Fields can be required, renamed and reordered. Clear all values in a column before removing it or changing its type.
3. **Work with records**　Choose **新增资料** inside the library. Link records to projects, participants or organizations. Switch between cards and a table, filter by tag or choice and export the filtered results to Excel.
4. **Organize**　Use a card’s settings to rename it, change groups or duplicate the structure without the records. Choose **调整顺序** to reorder cards within a group. Users with deletion rights can remove individual records and empty libraries.

Finance cards use finance permissions. Open the relevant card to search and maintain the people, expenses and vendors used in cost entry.

**Upgrade**　Earlier records appear in **历史资料**. Old links redirect to the new screens. Browsing does not rewrite records. The new structure is persisted on the first successful save. Back up the database and upgrade all clients using it before making changes.

### Write a project review

1. Choose **记录复盘** on a completed project’s report, or select a completed project when adding a record in **业务资料库 → 项目复盘**.
2. Expand **项目记录** to check dates, attendance, scores and certificate delivery totals. The review uses available aggregates and excludes personal lists and financial figures. **补齐空白项** fills empty sections. **撤回带入** removes only unchanged suggestions.
3. Paste notes or insert an outline in **经验与改进**. Open **展开写作** for a larger editor. Return to the form and click **保存资料** to file the record.
4. **暂存返回** keeps a draft for the current tab and login. Return through the same entry point to resume it. Save before closing the tab or signing out. If the record has changed, copy the text from the draft and reconcile it manually.
5. Under **资料库设置**, each multiline field supports a writing hint, an optional outline and a source for project totals. Save these settings to reuse them across new entries.

## Project costs and payments

### People, expenses and vendors

Open **运营管理 → 成本与结算 → 人才与费用库**. Create profiles ahead of time or enter costs as usual. New entries save reusable names, expense categories and vendors with the transaction. Older entries are searchable and can be completed in the library. Finance permissions apply across projects. Keep identity documents, bank details and passwords out of profile labels and notes.

- Search by name, job, alias, expense description, vendor or approximate Chinese initials. Click to select or use the arrow keys and Enter. Escape dismisses suggestions. Current-project matches take priority at equal relevance.
- Give people with the same name distinct labels and select the intended profile. Reviews and exports retain their identity and saved label. Check pasted names manually when ambiguous.
- A profile can fill blank fields and suggest a rate for payroll or estimates. Claims and ledger expenses require actual amounts. Profile changes and deactivation leave saved transactions intact.
- Use **显示已停用** to restore inactive entries. Full backups include the library. Importing an earlier snapshot without a library preserves the current one.

### Multiple rates, quick entry and reusable groups

- **Roles and rates**　Add another role with **＋ 添加岗位**. A person can charge ¥800 per day for photography and ¥160 per clip for editing. Search by name or role and pick a rate for payroll or estimates. A manually entered rate takes priority. Claims require an actual amount.
- **Quick entry**　Choose **快速录入** when adding estimates, wages or claims. Use Enter or Tab to advance and Shift to go back. Use the arrow keys and Enter to pick a suggestion. Press Ctrl+D to copy the number above or drag the lower-right corner of a number cell. Rates and counts must use the same billing unit. Click a row number for details, including project duration.
- **Recovery**　Undo or redo up to 25 changes. After a refresh, reopen the same project and entry type in the same tab and choose **恢复草稿** to recover a new draft. Recovery never posts entries. Clipboard previews, copies, edits and conversions are excluded. Saving, explicitly abandoning the draft or signing out clears its backup.
- **Reusable groups**　Expand **常用组合** on a payroll or estimate draft to save up to 200 lines. Reuse a team in payroll or estimates. Check people and quoted prices before including rows. Potential duplicates start unchecked. Project counts and dates refresh for the destination project. Overtime, receipts, notes and payment status stay behind. Saving a group does not post any entries.

**Faster entry**

- In an estimate, choose current registrations or check-ins for the selected stage. Without a stage, the counts cover the whole project. Check-ins count attendances across sessions. Active certificates always cover the entire project. Project duration includes both dates.
- Type a number to override a source. Saving freezes counts, duration and their source. To refresh an estimate, edit it and select the source again. Reusing a source-based estimate recalculates it for the target project. If its stage has no count, select another stage or enter the quantity.
- Paste names alone for payroll, or paste 事项 and 金额 columns for claims. Enter a shared rate or claimant once. Explicit row values and stages take precedence. A blank title uses the category. A matching title with a single known project category can supply a missing category.
- The payroll header 合计 includes overtime. The editor subtracts overtime once, derives the rate and checks the rounded result against the total. Verify names before accepting a suggested project rate. Conflicting rates are omitted.
- Click a pending amount in the per-person summary to select matching rows for review. For ordinary ledger entries, **保存并继续** keeps type, project, organization, category and date. It clears the amount, title and notes.

**Full workflow**

1. Set a budget in the project form. Select the project in **运营** or follow the link from the dashboard's finance tab. Direct expenses already count as paid. Pending work on the ledger page is scoped to the selected project.
2. Use **＋ 测算** for quantity × occurrences × unit price. Assign an optional stage, type a category or reuse estimates from another project. Estimates are for comparison only.
3. Convert estimates individually or in batches, or enter expenses directly. Split a claim into equal parts, then adjust people, categories or amounts. Remainders are distributed in cents. You can add more claims or wages to an estimate. Verify overruns and duplicate receipt references. Keep original receipts separately.
4. Wages are quantity × days × rate, rounded to cents, plus overtime once per line. Use 0.5 for half a day. Enter one line per payee and distinguish identical names with an identifier.
5. For bulk entry, use **从表格粘贴** and paste up to 200 rows copied from Excel or WPS. Include Chinese column headers such as 姓名, 天数, 单价 and 加班费 for wages. A wage column labeled 金额 is base pay before overtime. Review skipped columns, invalid or repeated rows and subtotals before adding to the draft. Fill missing fields in bulk, then save.
6. Filter by person, category, stage, registration month or missing receipt reference. Review items together within one project and status. Record the payment date after paying externally. Reversal restores the payable. Both actions require finance edit access. The app does not transfer or refund money.
7. Budget remaining equals budget less paid and unpaid expenses, including those awaiting review. Export includes selected items first, otherwise the filtered details. Clear selections and filters for the six-sheet workbook covering the current project scope. The separate ledger export only includes matching cash transactions.

## Competition stages

1. With settings edit permission, open **资料配置** and choose **配置阶段**. Add, rename, remove and reorder stages, then save. For example, use Portfolio review, Live performance and Showcase.
2. For a different sequence, open the project form and choose **配置阶段**, then **应用到项目**. Save the project. Choose **沿用通用阶段** to follow the shared list again.
3. New entrants and blank registration cells start at the first stage for their project. Explicit stage names in spreadsheets take priority. For a one-off stage, choose **自定义阶段** on the entrant form. Filter the roster by stage to review the results.
4. Stages with identical names share document requirements. Promotion suggests the next stage and waits for confirmation. At the last stage there is no automatic suggestion.
5. In **证书管理 → 从选手同步**, choose a project and a certificate stage. To issue certificates only to entrants currently in that stage, tick **仅同步当前阶段与证书阶段相同的选手** and check the count. The default includes the whole project. Synchronization checks the participant, project and certificate stage together and skips ambiguous matches. Matching registration details can fill missing work titles and instructors while preserving manual entries and award decisions. You can also enter a one-off stage for event awards or a single certificate.
6. Stage names containing 国赛 or 全国展演 use the national numbering template. Other names use the regular numbering rule. Check the rules before issuing certificates. When custom stages are present, the grouped Excel ledger includes **③ 赛事阶段统计** with counts by stage, organization and award.

Each list supports up to 50 distinct, archive-compatible names of up to 50 characters. Changing a list preserves existing entrants, files, scores, schedules and certificates. After renaming a stage, configure the requirements for its new name separately.

## Custom fields

On a project, organization or entrant form, choose **添加字段** (Add field). Enter a name and choose short text, multiline text, number, date, single choice or yes/no. Enter one choice per line. Add the field to the form and save the record. You can view the values on the detail page.

For example, add a venue to a project, a billing name to an organization or a costume size to an entrant. Select **设为常用字段** to reuse the definition and choices on new records of the same kind. Values start blank. You can add a saved field to an older record or remove it and stop reusing it. Other saved records keep their original fields and values.

### Import templates

1. Select 设为常用字段 and save the entire project, organization or participant record. New templates follow the saved field names, order, types and choices. Record-specific fields and filled values stay out of the template.
2. Download Excel or CSV in 设置 → 导入模板下载 or under 批量导入 on a list page. For multiple registration sheets, use 报名与资料. Selecting a project there provides that project's stage choices. Files already downloaded do not change.
3. Keep the first row of headings. You may reorder columns. Excel includes hints, dropdowns and text formatting in the first 500 data rows. CSV contains only headings. Open phone, ID and code columns as text to keep long numbers and leading zeros. Use dates such as `2028-05-01`, the exact choice label, or 是 / 否 for yes/no.
4. Check unrecognized columns and row errors during preview. Prefix additional columns with `自定义·`, as in `自定义·School`. If a reusable field was renamed, the old heading triggers a warning and retains the value as text. Update the heading to the new name to keep the field type.
5. A field change after preview stops the entire batch before any rows are written. List imports keep your file so you can preview it again. Registration sheets are checked again automatically. Review the new results before confirming.

Use a full backup to retain field types, choices and reusable definitions on another machine.

Both participant import screens use the selected project and its first stage for missing values. Check suspected duplicates and rows assigned to a different project before selecting them. Changes to the roster, projects, organizations or stage settings require a fresh preview.

## Project tasks

![Home with outstanding registrations, scheduling and packing for a sample project](images/desk.png)

1. Choose a project under 项目待办 on Home, or open the task list from project details. The first visit favors an active project. Your choice lasts for the current login in this tab. If the project disappears, select another one.
2. Filter tasks and click a card to open the relevant stage, batch or delivery list. The registration importer on Home defaults to the selected project. A participant or certificate may occur in multiple tasks. Keep participant counts, appearances and certificates separate.
3. Click 核对资料 to check files against stage and organization requirements. Missing rules, ambiguous legacy files and failed scans appear separately. Recheck after changing files. Refreshing or switching projects clears the previous check.
4. The [daily priorities prompt](external-tools.en.md) can request both checks from an external assistant.

### Registration and score checks

Choose a project and click 报名与成绩预检. Use 查看项目名单 to review possible duplicates. The two group counts can overlap. The check is read-only. Collapse the results and reopen them to refresh after edits.

Select 补录 for the relevant stage to enter scores or 核实 to review advancement records. Zero is a valid score. Later advancement does not invalidate a matching earlier batch. You can also [ask an assistant for a summary](external-tools.en.md#registration-and-score-checks).

## Registration and files

When adding or editing a participant, choose **自定义类别…** under 艺术类别 or click **手动输入**. Save a category such as “Street Dance” to reuse it on the next profile. The roster filter includes imported values. Suggestions combine differences in spacing, case and character width. A custom category disappears when the last participant using it is removed or reclassified.

![Import preview showing a suspected duplicate left unchecked when merging Excel and CSV files](images/registration.png)

1. Select 创建并导入报名 when creating a project, or open 报名与资料 → 合并报名表. Selecting one partner organization on the project form sets it as the default. Download the template if needed, then select one or more Excel or CSV files, up to 16 MB each. Put the name column header in the first 20 rows. The importer skips hidden worksheets. Each row needs a name. Format identification numbers as text so the spreadsheet preserves every digit.
2. Default values for the project, organization and round fill empty cells only. Rows that explicitly name a different project do not inherit the current project’s default organization or round. The importer can also match organizations by worksheet or file name. Review unmapped columns and suspected duplicates. The importer leaves entries unchecked if they share a name within the same project and organization, or an ID number within the same project.
3. Confirm to add the selected entries. Existing records stay intact. If the roster changes while you review the preview, refresh it and check your selections again. After import, select 去编排 to schedule participants or 核对资料 to check documents. If more than one project or round was imported, choose a group first.
4. Open 整理资料 and select documents, photos, audio or video. Include the participant’s name and file type in the filename, as in `陈云_报名表.pdf`. For ambiguous matches or shared names, confirm the participant and round. The app checks file contents for duplicates within each participant, round and file type.
5. Before leaving the page, staff with delete permission can move unchanged archive copies to the recycle bin. After leaving, manage files from the participant’s profile.
6. Under 机构催收, select the project, round and organization. Export a list of missing files or copy the message and contact the organization yourself. Check records separately if no file requirements were set, a scan failed or an older file matches several participants by name.

Record the reply and a follow-up date to see a reminder on your home page. Each account keeps the latest reminder per organization, project and round, along with its full contact history. An administrator’s full data backup includes tasks and follow-ups for all accounts.

## Archive management

1. Open 归档管理 to see file counts, disk usage and recent changes. Click a card to browse its local folder. The link below it opens the related workspace. For example, store receipts under 财务管理 and enter costs in 成本核算.
2. Use 新建分类 to add a category. Open it to create folders, drop in multiple files and adjust their titles. Duplicate filenames receive a numeric suffix. Only failed uploads remain in the retry list.
3. Search from the home view or within a folder. Click a file to preview it, 定位 to reveal its location or 打开 to use a local application. With participant viewing rights, search for a name to find folders stored by ID. Use the ID suffix to distinguish identical names and manage attachments on the participant’s profile.
4. With the relevant permissions, rename items or move them to the recycle bin. Users who can edit settings can undo the latest deletion. Built-in categories, participant ID folders and registered print snapshots are protected.

业务资料文件 keeps the original `05_知识资源` path on disk. Manage records in [Business libraries](#business-libraries). 系统备份 holds copies placed there manually. **Business data exports omit archive files.** To migrate, quit Workbench and copy the entire working directory, including hidden files and any separate archive and asset directories. Switching archive locations leaves existing files in place.

## Event day

### Scheduling and check-in

1. Open 赛事现场 from the project details. Select a round, then enter the venue, start time, time per participant and break schedule. Each project has one running order per round.
2. Group participants by category, by category and level, or keep everyone together. You can space out participants from the same organization, draw lots or sort by name. Adjust the order and save.
3. Under 现场签到, enter a participant’s running number and press `Enter`. Check the organization and running number when names match. The bulk absence action covers pending check-ins on **all pages of the filtered results**. It skips entries with changed registration details.
4. You can rearrange the schedule until the first check-in or absence. After that, append late entries under 出场编排 to keep existing numbers unchanged.

### Scoring and advancement

- **Enter scores** for checked-in participants from 0 to 100, with up to two decimal places. Zero counts as a score. Press `Enter` to move to the next participant or `Ctrl+Enter` to save. To undo a check-in, first clear the score and save.
- **Paste from Excel** using either three columns (running number, name, score) or two (running number, score). Open 从 Excel 粘贴, review the matches, load the draft and save. The three-column format also checks names. Blank cells leave saved scores unchanged.
- **Review rankings** by group in 排名与晋级. If two people tie for first, the next person ranks third. Selecting the top N includes everyone tied at the cutoff. Review the selection, choose the next round and confirm.
- **Undo a batch** under 已晋级批次 → 撤销本批晋级. The entire batch stays in place if anyone in it has already been scheduled for the next round, had their advancement history edited or changed rounds. The original session retains its attendance and scores.
- **Export saved results** to get group rankings and advancement status. The separate running order and check-in sheet omits scores, phone numbers and ID numbers. Both exports use saved data.

If another window saves changes first, the app may reject your submission. Keep a copy of your draft before refreshing and reviewing the changes.

## Certificate numbering

1. Press `Ctrl+K` and search for 证书编号, open 证书管理 → 更多 → 编号规则, or select 调整编号规则 next to the sample in the roster sync panel.
2. Edit the two rules independently. Stage names containing 国赛 or 全国展演 use the national rule. All others use 常规阶段. Saving applies to future certificates across all projects during roster sync and award issuance. Existing certificates and imported ledgers retain their numbers.
3. Choose 按年编号, enter prefix `YS`, year `2028`, start 1, minimum width 4 and increment 1. With an empty ledger the next three numbers are `YS-2028-0001`, `YS-2028-0002` and `YS-2028-0003`. Check them before clicking 保存规则.
4. The app checks all batches for the highest matching number. With `YS-2028-0010` on record and an increment of 2, the next number is `YS-2028-0012`. You can choose a higher starting number. Previewing does not reserve numbers.
5. Under 自由组合格式, type literal text and place the cursor where you want a value. Use the buttons to insert a region, prefix, year or sequence. 恢复已保存的样式和设置 resets the current rule. 取消 discards both drafts.

## Awards and printing

1. Save the scores and open 评奖与制证. Confirm whether the certificates are for the provincial or national showcase. Numbering follows the template in 证书管理.
2. Set up to 10 award tiers by group rank or minimum score. For rank, enter the last qualifying place for each award. If gold goes to first place and silver extends through third, two people tied for first both receive gold and the third-place participant receives silver. Score thresholds apply from highest to lowest and include the cutoff score.
3. For each participant, apply the rules (按规则), choose an award manually or defer the certificate (暂不发证). The app fills in the work title and instructor from the registration for that participant, project and round. Edit or clear them, then refresh the preview (重新预览). Check the work again after advancement. Export the rules and individual results for a second reviewer.
4. Confirm to create a new batch containing **every entry marked 待生成 across all pages**. Filters affect only what you see. The app skips participants who have yet to check in, are absent, lack a score, have changed registration details or already have a certificate. Manually check older certificates that match by name but lack a linked participant ID.
5. The app saves the rules and deferrals when it successfully creates the batch. Leaving earlier discards unsaved changes. If scores, rankings, advancement or awards change after issuance, reopen the original session and review the 生成后有变化 flags.
6. Follow the link for missing work titles if needed. Choose PrintPress or Workbench for printing.

If you already use Codex or WorkBuddy locally, ask your assistant to check a batch and open the review below. See [setup and prompts](external-tools.en.md).

### Import an existing certificate ledger

In 证书管理, click 导入台账 or drop an Excel workbook (.xlsx or .xls) onto the page. Check the preview for missing fields and duplicate numbers. When the same number appears twice in the import, the last row wins. Review missing participant or organization links before accepting blank associations. Confirm the active certificate batch before selecting a print range.

### PrintPress handoff

**Check the local installation first.** On Windows, select 批印坊 next to the date on Home. 已检测 means that Workbench found the executable, package metadata and CLI. Verify its origin before use. Automatic discovery checks the last known location, desktop and Start menu shortcuts, common installation folders and the Windows registry. Select 重新检测 to check system locations first after installing or moving PrintPress.

- For a custom installation, use 选择程序 to select a trusted `批印坊.exe`. The choice is local to the Windows user. If a pinned path breaks, choose the new executable or select 恢复自动检测 to resume discovery.
- Select 测试连接 and confirm the path to read the CLI environment and an empty list in a temporary directory. The test cleans up on exit. Check the real database, template match and printed output separately.
- Select 停用联动 to stop detection and handoff across restarts. Built-in printing and Excel export stay available. Use 恢复自动检测 or 选择程序 to enable the integration again.

![Review the batch, withdrawn participants, missing work titles and eight fields before transfer](images/printpress.png)

1. Select 核对批印坊名单 after issuing certificates or choose a batch under 证书管理 and select 交给批印坊. With no rows checked, the default includes all pages of the filtered list. If any checked entries fall outside the filter, the app defaults to the filtered list. Choose 已勾选 to include those checked entries instead.
2. Review up to 10,000 certificates per transfer. Withdrawn participants are excluded. A missing name blocks the transfer. The only fields shared are certificate number, name, group, award, round, work title, instructor and submitting organization. The missing-title filter changes the preview only. The app checks the ledger again before transfer and asks you to review any changes.
3. When the Windows desktop app detects PrintPress (批印坊), select 交接并打开批印坊 and confirm the local program path. Identical batches with the same content and row order reuse the existing list. Changed content creates a new list. If someone edited the original list in PrintPress, review it manually. Workbench enables populated columns on new lists only and suggests a compatible template when available.
4. In PrintPress, choose the list and template, check a proof and confirm printing. The handoff leaves templates, Workbench print history and delivery status unchanged. Each app stores its own copy. Send a new list after changes.
5. Reusing a list automatically checks its recorded jobs. For a separate check, select the same batch, filters and order, click 核对批印坊进度 and confirm the local application path. A renamed list still matches by source file and all eight columns. Manual imports, duplicate sources and content edits can prevent a match.

**Before reprinting, check full and partial submissions.** Counts cover all recognized jobs, deduplicated by ID. Details show the latest five. Trials, exports, failures, cancellations and unrecognized records are reported separately. Jobs can overlap. Check the physical output by certificate number before deciding what to reprint. Looking up history leaves packing, delivery and receipt status unchanged.

Workbench checks up to three template candidates, favoring active columns and the current binding. Review missing column names and print switches in PrintPress. Confirm a proof even if the fields match. Workbench leaves existing template bindings intact.

If PrintPress has its database open, close it and retry or download the single-sheet Excel file for manual import. In a browser or when PrintPress is unavailable, use 证书管理 → 导出台账 → 批印坊名单. Keep downloaded files private.

### Built-in printing

Upload the background and arrange fields under 模板管理. Select certificates and click 批量打印. If PrintPress is detected, use 更多 → 内置批量打印. Fill missing values or remove unused fields and check the preview. View archived output in 打印中心. A reprint uses the original roster and template ID with current ledger values and creates a new print record.

## Certificate delivery

Opening delivery from Project tasks or the project dashboard keeps both project and batch filters. Certificates for the same recipient in other projects remain separate. To receive or void a mixed delivery, use 查看完整批次 and review the full order. The global delivery shortcut still opens the entire batch.

![Certificate numbers and packing status grouped by recipient organization](images/delivery.png)

1. Choose a batch in 证书管理 and open 证书交付. When the recipient is blank, the app uses the organization that submitted the entry. If both are blank, click the certificate number to correct the record. Viewing deliveries requires project view permission. Recording changes requires project edit permission.
2. Enter the full certificate number and press `Enter`, or use a keyboard-style scanner configured to send Enter after each scan. You can also pack or unpack individual rows. Check any warnings about withdrawals, duplicates, previous deliveries or mismatched recipients. The batch distinguishes certificates with the same number.
3. Open 登记交付 and verify the manifest. It includes **every packed certificate awaiting dispatch for this recipient in this batch**, across all pages and projects, including certificates marked packed in older records. Withdrawn entries are excluded. Unpacked certificates can go in a later delivery.
4. For courier shipments, enter the carrier and tracking number. Record receipt manually once the recipient confirms delivery. For pickup, enter the collector’s name. The app marks the certificates received immediately. Staff arrange shipments, send notifications and track parcels separately.
5. To correct a mistake, open 查看明细 and void the delivery. The original record stays in the history, and the certificates become available for another delivery. Handle any parcels already in transit separately.
6. Search by organization, participant name, certificate number or tracking number. If the certificate records change, the original manifest remains available and the app flags differences. A data restore rebuilds links to active deliveries. Restoring an older backup that omits deliveries preserves the existing delivery history.

> **Check the export before sharing.** The full batch workbook (导出本批清单) includes packing progress, delivery records, itemized manifests and voided deliveries, regardless of filters. It may contain names, tracking numbers and notes. For a progress update, use the dashboard’s Copy brief (复制简报) option.

## Project dashboard

After a project is marked **已结束**, **已归档** or the legacy **已完成**, library editors can use **项目复盘 → 记录复盘** at the bottom of the dashboard to start a linked review with a prefilled title. The planned end date alone does not enable the action. Reopening a project hides it.

Open 项目看板 from the sidebar, a project card, project details or the event screen. The dashboard loads data when you open it. If others are working on the same event, click 刷新 to refresh. Select a pending task to open the relevant round, certificate batch or participant list.

| Metric | How to read it |
| --- | --- |
| Registrations and unscheduled participants | Each participant counts in their current round. After advancing, they count as unscheduled in the new round until assigned a slot. |
| Attendance confirmed | The number of confirmed arrivals and absences divided by all scheduled appearances. Earlier rounds retain their attendance records. |
| Organizations | Registrations use the current organization. Appearances count toward the organization recorded when the schedule was created. |
| Certificates and awards | Counts include valid certificates across the project’s batches. Withdrawals appear separately. A missing work title can overlap with a packing or delivery status. |
| Receipt rate | The number of certificates received divided by all valid certificates. Project tasks count certificates. The global shortcut counts outstanding deliveries. One delivery can contain multiple certificates. |
| Project finances | Staff with finance view permission can see records linked to this project with a valid transaction type and amount. |

Copy brief (复制简报) creates a text summary. If clipboard access is unavailable, select and copy it manually. Export project report (导出项目报表) includes all pages regardless of the current search. Both omit personal details, tracking numbers and financial amounts.

The dashboard requires project view permission. Round and organization statistics also require permission to view participants and organizations. The app omits restricted sections and their corresponding worksheets.

# Event operations guide

[Back to MediaArt Workbench](../README.en.md) · [简体中文](workflows.md) · **English**

This guide follows an arts competition through a preliminary round and a final, from the first registration to the last certificate. For a first run, use a few fictional entries. Chinese labels in parentheses match the controls in the app.

[Project setup](#project-setup) · [Registration and files](#registration-and-files) · [Event day](#event-day) · [Event program](#event-program) · [Supply lists](#supply-lists) · [Awards and printing](#awards-and-printing) · [Certificate delivery](#certificate-delivery) · [Project dashboard](#project-dashboard)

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

### Batch filing and local copies

- **Manual entry**　Use the add button on a library card. **保存并继续** keeps the linked project and clears all other links, values, tags and the archive option for the next entry.
- **Assisted entry**　[Connect the desktop app](external-tools.en.md). Choose **复制助手指令** in a library or on a completed project dashboard. Paste it into the connected assistant with your notes. To request copies, add “Create one record per item and save local archive copies.” Each batch uses the current fields and choices and holds up to 20 items. Share only material appropriate for your assistant's service.
- **Review**　Edit the proposed values in Workbench. Matching titles in the same scope start unchecked. Selecting a match creates another record. Correct or deselect invalid rows, then confirm once. Pending proposals last up to 10 minutes and clear when dismissed, declined or disconnected. Request a fresh preview if the library or project data changes.
- **Local copies**　With archive edit access, opt in when saving or file a copy from the record details later. Under **归档管理 → 业务资料文件**, reviews go to **经验总结** and other records to **业务资料** under their library name. Anyone with directory access can read these UTF-8 text files. Workbench reuses matching copies and keeps previous versions even if a record changes or is removed. Retry only the missing copies after an archive failure.

### Write a project review

1. Choose **记录复盘** on a completed project’s report, or select a completed project when adding a record in **业务资料库 → 项目复盘**.
2. Expand **项目记录** to check dates, attendance, scores and certificate delivery totals. The review uses available aggregates and excludes personal lists and financial figures. **补齐空白项** fills empty sections. **撤回带入** removes only unchanged suggestions.
3. Paste notes or insert an outline in **经验与改进**. Open **展开写作** for a larger editor. Return to the form and click **保存资料** to file the record.
4. **暂存返回** keeps a draft for the current tab and login. Return through the same entry point to resume it. Save before closing the tab or signing out. If the record has changed, copy the text from the draft and reconcile it manually.
5. Under **资料库设置**, each multiline field supports a writing hint, an optional outline and a source for project totals. Save these settings to reuse them across new entries.

## Project costs and payments

### Project estimates

Open **运营管理 → 成本与结算 → 自动测算** and choose a project. Each save applies to the current tab.

| Cost | Calculation | What to check |
| --- | --- | --- |
| Staff meals | People × days × meals per day × price per meal. Both project dates count. | Payroll IDs identify people across roles. Enter headcount manually if payroll is missing, an ID is absent or a line covers multiple people. You can also override the days. |
| Certificates | Active certificates across all project batches plus reprints, multiplied by the unit price. | Withdrawals are excluded. Count each reprint once. |
| Supplies | Quantities with the same name, specification and unit are combined within one project list. | Click **测算物料成本** on a saved list. Enter prices or pick catalog rates. The app ignores prices in older lists. Check for duplicate purchases across lists. |

Choose **核对差额** to compare the formulas and amounts. For three days at two meals per day and ¥35 per meal, raising headcount from 20 to 25 changes the estimate from ¥4,200 to ¥5,250. Use **返回调整** to revise the inputs or **确认保存测算** to save.

![Reviewing the ¥1,050 increase in staff meal costs](images/cost-estimate.png)

**重新测算** updates the same record and keeps its original amount. If the inputs change during review, select **重新取数** and check again. Converted estimates are locked. Manual entries and older estimates for removed or renamed supplies remain in the ledger. The review lists other estimates with an identical title. Check differently named entries separately for duplicates.

Estimates leave cash transactions unchanged. The review compares the new amount with the last save. Workbook and finance CSV exports include the source, formula, first amount, difference from that first amount and retrieval time.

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

**Enter proficiency level and competition group separately.** A registration could have “Piano” under 类别, “Grade 8” under 级别 and “Junior” under 参赛组别. Participant and registration templates use the saved field `自定义·参赛组别` or `自定义·组别` if available. Otherwise the template adds an optional text column called 参赛组别.

The importer maps either 组别 or 参赛组别 to the participant field `自定义·参赛组别`. Keep one matching group column per sheet. If an older spreadsheet used 组别 for proficiency levels, rename that column 专业等级 before importing. Check previously saved values against the original registration.

Use a full backup to retain field types, choices and reusable definitions on another machine.

Both participant import screens use the selected project and its first stage for missing values. Check suspected duplicates and rows assigned to a different project before selecting them. Changes to the roster, projects, organizations or stage settings require a fresh preview.

## Project tasks

![Home with outstanding registrations, scheduling and packing for a sample project](images/desk.png)

1. Choose a project under 项目待办 on Home, or open the task list from project details. The first visit favors an active project. Your choice lasts for the current login in this tab. If the project disappears, select another one.
2. Filter tasks and click a card to open the relevant stage, batch or delivery list. The registration importer on Home defaults to the selected project. A participant or certificate may occur in multiple tasks. Keep participant counts, appearances and certificates separate.
3. Click 核对资料 to check files against stage and organization requirements. Missing rules, ambiguous legacy files and failed scans appear separately. Recheck after changing files. Refreshing or switching projects clears the previous check.
4. The [daily priorities prompt](external-tools.en.md) can request both checks from an external assistant.

### Working through tasks

Open a task from 项目待办 on Home or 待处理 on the project dashboard. The app selects the correct project and stage or certificate batch. Scheduling shows the unscheduled participants. Registration review shows entries that differ from the running order. Check-in shows pending participants. Scoring shows only people who attended and still need a score. Review any registration changes before recording attendance or scores.

![Eight pending scores in a preliminary round with 100 scheduled participants](images/task-focus.png)

In this example 78 people attended and 70 have scores. Each save moves the cursor to the next eligible performer. After the final save, the app checks the counts again and returns to the source page if the task is complete. Opening the scoring page directly from the sidebar keeps it open after saving.

Choose 处理下一项 to check the latest queue and continue within the same project and selected Home category. This button does not save edits. Use 返回项目待办 or 返回项目看板 to review the latest counts. Local file checks still require a separate click.

### Registration and score checks

Choose a project and click 报名与成绩预检 → 对比重复报名. Review matching ID numbers and matching names within an organization where at least one ID is missing. The groups can overlap. The comparison shows whether an ID is on file and hides the number itself. Select a name to inspect the participant, then return to the same comparison page. If an edit affects the running order, review the scheduled entry first. The check never merges or removes entries.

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
4. With the relevant permissions, rename items or move them to the recycle bin. Users who can edit settings can undo the latest deletion. Built-in categories, participant ID folders and registered print snapshots from older versions are protected.

业务资料文件 keeps the original `05_知识资源` path on disk. Manage records in [Business libraries](#business-libraries). 系统备份 holds copies placed there manually. **Business data exports omit archive files.** To migrate, quit Workbench and copy the entire working directory, including hidden files and any separate archive and asset directories. Switching archive locations leaves existing files in place.

## Event day

### Scheduling and check-in

1. Open 赛事现场 from the project details. Select a round, then enter the venue, start time, time per participant and break schedule. Each project has one running order per round.
2. Group participants by category, by category and level, or keep everyone together. You can space out participants from the same organization, draw lots or sort by name. Adjust the order and click 保存编排.
3. Under 现场签到, enter a participant’s running number and press `Enter`. Check the organization and running number when names match. The bulk absence action covers pending check-ins on **all pages of the filtered results**. It skips entries with changed registration details.
4. You can rearrange the schedule until the first check-in or absence. After that, append late entries under 出场编排 to keep existing numbers unchanged.

### Review registration changes

![Compare the original running order with the current registration](images/event-recovery.png)

Open the original project and round under 赛事现场 and select **核对报名** in the banner or the affected row. Choose the running number if several registrations need review. Save outstanding edits first. Check the project, round, name, organization, category and level, then select an available action.

- **恢复原报名** restores the changed registration fields from the saved running order.
- **更新本场信息** adopts a correction in the same round. Review rankings if the group changes. Existing promotions or certificates can prevent regrouping.
- **保留两边的报名** creates a separate registration for the original event. Only the work and instructor explicitly attributed to this round can carry over. Contacts, ID documents, notes and advancement history stay on the existing record.
- **撤回误转** restores the original entry and removes a mistaken slot from the other round. It requires a second confirmation and delete permissions for projects and entrants. Only an untouched final slot in an unstarted schedule with other entrants can qualify. Linked certificates and advancement records can prevent removal.
- **补回已移除的报名** rebuilds a missing basic record from the saved entry under the original participant ID.

After confirmation the current tab refreshes with the original running number, attendance and score intact. Certificates remain unchanged. If either schedule changes during review, check the latest details before retrying. Viewers can inspect differences. Saving requires project and participant edit permissions. Check 操作日志 for the audit record.

### Event program

![Preview saved running numbers, times and program details for a group](images/program-sheet.png)

1. Open 赛事现场 and select a project and round. For a new session, set the order under 出场编排 and click 保存编排. For a saved session, go straight to the 节目单 tab or search for 节目单 with `Ctrl+K`. Viewing a program requires access to projects, participants and organizations.
2. Select all ranking groups (全部分组) or one group. The program displays the scheduled art category and proficiency level separately from the group entered at registration. It includes performers awaiting check-in and those present. It skips absences and changed registrations. Filtering preserves running numbers and times. If number 8 is absent, number 9 still appears at the scheduled time.
3. Check titles, performers and instructors. The title defaults to 作品名称 and the instructor comes from the same registration for this project and round. The preview is read-only. Use [scheduling](#scheduling-and-check-in) to change the running order or append a late entry.
4. Select an output format (输出用途), then choose 导出 Excel or 交给批印坊. Both include all pages for the current group and format. Windows desktop supports up to 10,000 rows per handoff. Confirm the local program path, choose a template in PrintPress, check a proof and start printing manually. Excel export remains available without PrintPress. See [PrintPress handoff](#printpress-handoff) for setup.

If the registration for the current round has no title, add a [custom field](#custom-fields) named 节目名称 or 曲目 to the participant profile. Use 舞台提示 or 舞台备注 for stage cues. Check registration details again when changing rounds.

| Output format | Contents |
| --- | --- |
| Full program (完整节目单) | Running number, title, performer, art category, proficiency level, group, estimated start, slot duration, submitting organization, instructor, stage cues, project, round and venue |
| Host cue sheet (主持人提示单) | Running number, estimated start, title, performer, submitting organization, instructor and slot duration |
| Stage crew sheet (舞台执行单) | Running number, estimated start, slot duration, title, performer, stage cues and venue |
| Audience program (观众节目单) | Only running number, title, performer and submitting organization |

### Scoring and advancement

- **Enter scores** for checked-in participants from 0 to 100, with up to two decimal places. Zero counts as a score. Press `Enter` to move to the next participant or `Ctrl+Enter` to save. To undo a check-in, first clear the score and save.
- **Paste from Excel** using either three columns (running number, name, score) or two (running number, score). Open 从 Excel 粘贴, review the matches, load the draft and save. The three-column format also checks names. Blank cells leave saved scores unchanged.
- **Review rankings** by group in 排名与晋级. If two people tie for first, the next person ranks third. Selecting the top N includes everyone tied at the cutoff. Review the selection, choose the next round and confirm.
- **Undo a batch** under 已晋级批次 → 撤销本批晋级. The entire batch stays in place if anyone in it has already been scheduled for the next round, had their advancement history edited or changed rounds. The original session retains its attendance and scores.
- **Export saved results** to get group rankings and advancement status. The separate running order and check-in sheet omits scores, phone numbers and ID numbers. Both exports use saved data.

**Recover a score draft.** Return to the same event in the same tab and login session and select 恢复成绩草稿. Manual entries and rows loaded from the paste area are retained, including zeros and cleared values. Save before closing the tab or signing out. Unloaded clipboard text is discarded.

Check-ins and scores for other participants can be saved independently. If the same entry has changed, compare the original score, current score and your draft. Resolve each conflict and save again. If a correction affects issued certificates, review the changes to scores and group ranks, including those of other participants. The app records corrections in the audit log and preserves the issued certificates.

![Changing the second participant's score from 92 to 99 affects both issued certificates](images/score-impact.png)

## Supply lists

![Reuse supplies across projects and review quantities grouped by unit](images/supply-sheet.png)

1. Open 物料清单 from the sidebar or project dashboard (项目看板), or find it with `Ctrl+K`. Choose a project or a general list (通用清单 · 不关联项目) and give the list a name. Under 已有清单, you can also open a project list or copy a reusable list from a previous event.
2. Use 添加物料 to enter items. If the equipment library already has entries, search by keyword, select an item and check the quantity. Adding it leaves stock levels unchanged.
3. For bulk entry, choose 下载模板 and keep column headers such as 物料名称 in the first row. Select 导入 Excel / CSV. If prompted, check the row count and ignored columns, then choose 加入当前清单. Rows are appended, including repeated names. Files must be at most 16 MB. Keep one visible worksheet per workbook and up to 1,000 items per list.
4. Enter positive quantities up to 1,000,000 with at most two decimal places. The summary totals each unit separately. For example, two speaker sets, three microphones and two spare microphones give two sets and five individual items. Items with no unit form a separate group.
5. Save to the project (保存到项目) to retain notes. Reopen the project list to save changes (保存修改) or make a copy (另存为新清单). Choose 存为常用 to reuse only item names, specifications, units and quantities across projects. Editing a copy leaves the original intact.
6. Select an output format (输出用途), then export Excel (导出 Excel) or [send to PrintPress](#printpress-handoff). Both use the same columns. When a project is selected and you have event view access, save your changes and choose 现场节目单 at the top to see the running order.

All three formats include sequence, item name, specification, unit and quantity. Only the full list includes notes. The checklists provide blank columns for staff to fill in on site.

| Output format | When to use it |
| --- | --- |
| Full list (完整物料表) | Review requirements and notes internally. |
| Preparation checklist (备货核对表) | Record quantities ready, quantities outstanding and the verifier. |
| Issue checklist (领用核对表) | Record quantities issued, recipients, quantities returned and the verifier. |

**Prices in earlier lists.** Starting with 2.31.0, Workbench ignores price and amount columns when opening or importing older lists. Saving or exporting the list also omits these columns. Keep the original file if you need its prices. See [Project costs and payments](#project-costs-and-payments) for accounting.

Lists are stored in 业务资料库 → 常用物料清单. Reading and saving require the corresponding library permissions. You can still prepare and export a temporary list without library access. If the data has changed, use 刷新资料 to review the stored list before saving.

## Certificate numbering

1. Press `Ctrl+K` and search for 证书编号, open 证书管理 → 编号规则, or select 调整编号规则 next to the sample in the roster sync panel.
2. Edit the two rules independently. Stage names containing 国赛 or 全国展演 use the national rule. All others use 常规阶段. Saving applies to future certificates across all projects during roster sync and award issuance. Existing certificates and imported ledgers retain their numbers.
3. Choose 按年编号, enter prefix `YS`, year `2028`, start 1, minimum width 4 and increment 1. With an empty ledger the next three numbers are `YS-2028-0001`, `YS-2028-0002` and `YS-2028-0003`. Check them before clicking 保存规则.
4. The app checks all batches for the highest matching number. With `YS-2028-0010` on record and an increment of 2, the next number is `YS-2028-0012`. You can choose a higher starting number. Previewing does not reserve numbers.
5. Under 自由组合格式, type literal text and place the cursor where you want a value. Use the buttons to insert a region, prefix, year or sequence. 恢复已保存的样式和设置 resets the current rule. 取消 discards both drafts.

## Awards and printing

![Award review showing the scheduled category, level, score, group rank and award](images/awards.png)

1. Save scores and open 赛事现场 → 评奖与制证. Check the project and certificate stage. Workbench applies the [certificate numbering rules](#certificate-numbering).
2. Set up to 10 award tiers by group rank or minimum score. For rank, enter the last qualifying place for each award. If gold goes to first place and silver extends through third, two people tied for first both receive gold and the third-place participant receives silver. Score thresholds apply from highest to lowest and include the cutoff score.
3. Under 评奖核对, check the scheduled category, level, score, group rank and suggested award. Apply the rules (按规则), choose an award manually or defer the certificate (暂不发证).
4. Switch to 证书字段. With edit permission, you can change or clear the group, art category, proficiency level, work title and instructor for eligible entries. Press Enter to move to the next person, then select 重新预览 to refresh awards and numbers. Use 导出评奖核对表 for a second review. The spreadsheet lists event results separately from the 11 certificate fields.
5. Confirm to create a batch containing **every entry marked 待生成 across all pages**. Filters affect only what you see. The app skips participants who have yet to check in, are absent, lack a score, have changed registration details or already have a certificate. Check older certificates that match by name but lack a linked participant ID.
6. Workbench saves rules and deferrals when the batch is created. If scores, rankings, advancement or awards change later, reopen the original session and review the 生成后有变化 flags. Follow the link for missing titles if needed, then [hand the list to PrintPress](#printpress-handoff).

If you already use Codex or WorkBuddy locally, ask your assistant to check a batch and open the review below. See [setup and prompts](external-tools.en.md).

### Certificate fields and sync

![Check group, category, proficiency level, work title, instructor and project name before issuing certificates](images/awards-fields.png)

An event can rank performers under “Piano · Grade 8” and print “Piano”, “Grade 8” and “Junior” as separate values. Editing certificate text leaves scores and rankings intact.

| Certificate field | Source |
| --- | --- |
| Art category (艺术类别) and proficiency level (专业等级) | Event issuance uses the saved running order. Participant sync uses the corresponding profile fields. |
| Group (组别) | The participant’s 参赛组别 field, then 组别, for the same project and current round. It stays blank if no value is available or the participant has advanced to another round. |
| Project name (项目名称) | The name saved with the event or the participant’s linked project during sync. You can change the printed name in certificate management while keeping the project link. |
| Work title (作品名称) and instructor (指导老师) | The registration for that participant, project and round. Check the new round’s work after advancement. |
| Round (赛段) | The handoff uses the certificate stage. A preliminary session (初赛) can issue certificates labeled 省级展演. |

**Sync from participants.** Under 证书管理 → 从选手同步, select the project and certificate stage. To include only participants currently in that stage, select 仅同步当前阶段与证书阶段相同的选手. New certificates form a new batch. For a unique participant, project and stage match, ordinary certificates refresh the name and organization. Category, level, group, project name, title and instructor only fill blank fields. Sync skips confirmed event certificates entirely, including intentionally cleared fields.

**Review earlier event certificates.** When Workbench can verify the original entry, it displays the category, level and project name saved with that event. If the old group exactly matches the automatically generated ranking label, the certificate group appears blank. Other text stays intact. Viewing or exporting leaves the stored record unchanged. If the source cannot be verified, the [PrintPress review](#printpress-handoff) flags the original group text. Select 核对 to correct each field. If the original group text is correct, check 本次沿用原文 to send or download this list as shown. A changed list requires a new confirmation. Workbench never guesses by splitting text or borrowing current profile details.

### Import an existing certificate ledger

1. In 证书管理, select 导入台账 or drop an Excel ledger (.xlsx or .xls) with one sheet per recipient organization onto the page. The importer reads the earlier 12-column layout. The new layout appends 艺术类别, 专业等级 and 项目名称 after 打包核对 for a total of 15 columns. Columns are matched by label. Keep 赛事阶段, 证书编号 and 选手姓名. The original 组别 text stays intact.
2. Select 归属项目 to prioritize matches within that project by participant and organization name. The project name in the workbook takes precedence. If blank, the selected project can supply it. Leave the selection empty for independent certificates.
3. Check missing fields and duplicate numbers. The last row for each number wins within the imported file. Resolve missing links or confirm blank associations. Each import creates a fresh batch. Keep the ledger for future imports and use the 11-column PrintPress sheet for layout.

### PrintPress handoff

When results have changed or the original record is unavailable, review the affected certificates before transferring or downloading the list. The review filter leaves the output selection intact. A further change requires a fresh confirmation.

**Check the local installation first.** On Windows, select 批印坊 next to the date on Home. 已检测 means that Workbench found the executable, package metadata and CLI. Verify its origin before use. Automatic discovery checks the last known location, desktop and Start menu shortcuts, common installation folders and the Windows registry. Select 重新检测 to check system locations first after installing or moving PrintPress.

- For a custom installation, use 选择程序 to select a trusted `批印坊.exe`. The choice is local to the Windows user. If a pinned path breaks, choose the new executable or select 恢复自动检测 to resume discovery.
- Select 测试连接 and confirm the path to read the CLI environment and an empty list in a temporary directory. The test cleans up on exit. Check the real database, template match and printed output separately.
- Select 停用联动 to stop detection and handoff across restarts. You can still review the list and export Excel. Use 恢复自动检测 or 选择程序 to enable the integration again.

![Review the batch, withdrawn participants, blank columns and all 11 fields before transfer](images/printpress.png)

**Check template bindings by column name.** The certificate section of the award review workbook, the list preview, the Excel download and the desktop handoff share the same 11 columns. The first eight keep their original names and positions. Running numbers, scores, ranks and status stay in the event review.

| Positions | Field names in PrintPress |
| --- | --- |
| 1–4 | 证书编号 (certificate number), 姓名 (name), 组别 (group), 奖项 (award) |
| 5–8 | 赛段 (certificate stage), 作品名称 (work title), 指导老师 (instructor), 选送机构 (submitting organization) |
| 9–11 | 艺术类别 (art category), 专业等级 (proficiency level), 项目名称 (project name) |

1. In 证书管理, choose a batch, check the certificates you want and select 交给批印坊. With no boxes checked, the app uses all pages of the filtered list. If any checked entries fall outside that filter, review the filtered list first or switch to 已勾选 to use the checked entries.
2. On Windows desktop, Workbench can go straight to local program confirmation if PrintPress is available, the list matches the ledger, names and titles are complete and there are no withdrawals, hidden selections or earlier groups awaiting review. To inspect the list first, use 导出台账 → 批印坊名单. Selecting 核对批印坊名单 after issuance or using an external assistant always opens the review first.
3. Review up to 10,000 certificates per transfer. Workbench excludes withdrawals. Missing names block transfer and download. Check any warnings about entirely blank columns. With edit access, open the review manually and select 补录 in a blank name, group, title, instructor, organization, category, level or project name cell. Select 核对 for a flagged group. 保存并返回名单 rechecks the original selection. Filtering the preview for missing titles leaves that selection intact.
4. From the review, select 交接并打开批印坊 and confirm the program path. If ledger data has changed, check it again before proceeding. Identical batches with the same content and row order reuse the existing list. Changed content creates a new list. If someone edited the original list in PrintPress, review it manually. Workbench enables populated print columns on new lists only.
5. In PrintPress, choose the list and template, adjust the layout, check a proof and start printing manually. Handoff never starts printing and leaves existing templates and delivery status unchanged. Each app keeps a separate copy. Send a new list after changes.
6. Reusing a list automatically checks its recorded jobs. For a separate check, select the same batch, filters and order, open 导出台账 → 批印坊名单, choose 核对批印坊进度 and confirm the program path. A renamed list still matches by source file and all 11 columns. Manual imports, duplicate sources and content edits can prevent a match.

**Upgrading from eight columns.** Workbench creates a separate 11-column list. Check earlier jobs against the original list in PrintPress. Existing templates keep their bindings. If a template used 组别 to print “Piano · Grade 8”, bind 艺术类别 and 专业等级 separately. Bind 组别 for “Junior”. Check one proof before printing the batch.

**Before reprinting, check full and partial submissions.** Counts cover all recognized jobs, deduplicated by ID. Details show the latest five. Trials, exports, failures, cancellations and unrecognized records are reported separately. Jobs can overlap. Check the physical output by certificate number before deciding what to reprint. Looking up history leaves packing, delivery and receipt status unchanged.

Workbench checks up to three template candidates, favoring active columns and the current binding. Review missing column names and print switches in PrintPress. Confirm a proof even if the fields match. Workbench leaves existing template bindings intact.

If PrintPress has its database open, close it and retry or download the single-sheet Excel file for manual import. In a browser or when PrintPress is unavailable, use 证书管理 → 导出台账 → 批印坊名单. Keep downloaded files private.

**Upgrading from an earlier version.** Version 2.30 preserves `printTemplates` data from older backups. When moving to another computer, copy the entire archive directory separately to keep earlier print files. See [Archive management](#archive-management).

## Certificate delivery

Opening delivery from Project tasks or the project dashboard keeps both project and batch filters. Certificates for the same recipient in other projects remain separate. To receive or void a mixed delivery, use 查看完整批次 and review the full order. The global delivery shortcut still opens the entire batch.

待打包 and 已打包待交付 open the first recipient with matching certificates. After scanning the last item, check the physical package before choosing 下一个机构. Recording a dispatch selects the next recipient with packed certificates. Completing the task returns you to the source page.

![Certificate numbers and packing status grouped by recipient organization](images/delivery.png)

1. Choose a batch in 证书管理 and open 证书交付. When the recipient is blank, the app uses the organization that submitted the entry. If both are blank, click the certificate number to correct the record. Viewing deliveries requires project view permission. Recording changes requires project edit permission.
2. Enter the full certificate number and press `Enter`, or use a keyboard-style scanner configured to send Enter after each scan. You can also pack or unpack individual rows. Check any warnings about withdrawals, duplicates, previous deliveries or mismatched recipients. The batch distinguishes certificates with the same number.
3. Open 登记交付 and verify the manifest. It includes **every packed certificate awaiting dispatch for this recipient in the current scope**, across all pages, including certificates marked packed in older records. Only the full batch can include multiple projects. Withdrawn entries are excluded. Unpacked certificates can go in a later delivery.
4. For courier shipments, enter the carrier and tracking number. Record receipt manually once the recipient confirms delivery. For pickup, enter the collector’s name. The app marks the certificates received immediately. Staff arrange shipments, send notifications and track parcels separately.
5. To correct a mistake, open 查看明细 and void the delivery. The original record stays in the history, and the certificates become available for another delivery. Handle any parcels already in transit separately.
6. Search by organization, participant name, certificate number or tracking number. If the certificate records change, the original manifest remains available and the app flags differences. A data restore rebuilds links to active deliveries. Restoring an older backup that omits deliveries preserves the existing delivery history.

If a scan request fails, compare the refreshed ledger with the pending numbers. Retry only unsaved scans. Duplicate scans and recipient mismatches remain listed with the reason. Check each exception, then choose 已核对 to resume scanning. The queue lasts until you close the page.

Confirm affected certificates separately when packing and dispatching. If a reprint is required, undo packing first. Open 查看明细 → 交付时的证书 to compare the 11 original print fields with current values. Older manifests label fields they did not capture as 未留存.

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

# 工作台架构与维护指南

[English](#maintainer-guide) · [接口契约](../server/swagger/openapi.yaml) · [测试入口](../tests/README.md) · [性能实测](性能验证.md)

工作台采用模块化单体架构。Vue 负责呈现和交互，Python 在本机处理权限与业务规则，SQLite 保存业务数据。Electron 管理桌面运行环境和外部助手的临时授权。网页版和桌面版共用业务接口。

## 修改功能时从哪里开始

| 需求 | 界面或接入层 | 业务边界 | 优先运行的测试 |
| --- | --- | --- | --- |
| 维护业务资料库 | [分组卡片](../src/views/LibrariesView.vue)、[单库](../src/views/LibraryView.vue)、[字段设置](../src/components/LibrarySettings.vue) | [前端规则与旧资料转换](../src/utils/businessLibraries.js)、[快照管理](../src/stores/knowledge.js)、[服务端校验](../server/database/libraries.py) | [字段与兼容性](../tests/unit/business-libraries.test.js)、[持久化与权限](../tests/python/test_business_libraries.py)、[浏览器](../tests/e2e/business-libraries.spec.js) |
| 新增设置项 | [SettingsView](../src/views/SettingsView.vue) 负责导航和弹窗 | [settings](../src/components/settings/) 按备份、清理、导出、资源分类和目录等独立维护 | [设置模块](../tests/unit/settings-modules.test.js) |
| 证书补录与交接 | [证书台账](../src/views/CertificatesView.vue)、[批印坊名单](../src/components/PrintPressHandoff.vue) | [筛选与勾选](../src/composables/useCertificateLedger.js)、[导入](../src/composables/useCertificateIntake.js)、[连续补录](../src/composables/useCertificateQuickEdit.js)、[交接范围与定向补录](../src/composables/useCertificateHandoff.js) | [名单核对](../tests/unit/certificate-handoff.test.js)、[浏览器补录](../tests/e2e/certificate-preflight.spec.js)、[交接与历史](../tests/e2e/printpress.spec.js) |
| 现场节目单 | [赛事现场](../src/views/EventsView.vue)、[出场编排](../src/components/events/SchedulePanel.vue)、[只读预览](../src/components/ProgramSheet.vue) | [场次接口](../server/resources/events.py)、[编排时间](../src/utils/eventDay.js)、[场次与报名资料](../src/utils/programSheet.js)、[报名字段匹配](../src/utils/certificateSync.js) | [字段范围及权限](../tests/python/test_program_sheet.py)、[节目单](../tests/unit/program-sheet.test.js)、[现场节目单验收](../tests/e2e/program-sheet.spec.js) |
| 物料清单 | [项目与通用清单选择](../src/views/SheetsView.vue)、[清单明细](../src/components/SupplySheet.vue) | [物料导入、分单位汇总和保存](../src/utils/supplySheet.js) | [物料清单](../tests/unit/supply-sheet.test.js)、[清单验收](../tests/e2e/supply-sheet.spec.js) |
| 表格导出与交接 | [输出用途与操作](../src/components/SheetActions.vue) | [列选择、Excel 和交接数据](../src/utils/activitySheets.js) | [七种用途与批印坊列映射](../tests/unit/activity-sheets.test.js) |
| 待办定位与返回 | [TaskNavigation](../src/components/TaskNavigation.vue)、[项目看板](../src/components/reports/ReportTable.vue)、[首页](../src/components/ProjectDesk.vue) | [taskNavigation.js](../src/utils/taskNavigation.js) 只识别固定来源与筛选条件。下一项和完成返回都重新读取当前项目的待办，按目标路径和查询字段匹配 | [导航规则](../tests/unit/task-navigation.test.js)、[现场筛选](../tests/unit/event-tasks.test.js)、[交付筛选](../tests/unit/delivery-task.test.js) |
| 调整报名和成绩预检 | [ProjectRiskCheck](../src/components/ProjectRiskCheck.vue)、[重复报名分组](../src/components/DuplicateRegistrations.vue) | [project_risks.py](../server/resources/project_risks.py) 复用分组口径，外部助手只读取汇总，对比名单按需分页 | [预检规则](../tests/python/test_project_risks.py)、[对比与权限](../tests/python/test_duplicate_review.py)、[首页](../tests/e2e/project-desk.spec.js) |
| 修改保存逻辑 | [dataService](../src/services/dataService.js) 管理能力与版本，[选手](../src/stores/player.js)和[证书](../src/stores/certificate.js)各自串行更新 | [snapshots.py](../server/resources/snapshots.py) 负责访问控制与协议，[row_commands.py](../server/database/row_commands.py) 负责验证和事务 | [单条保存](../tests/python/test_row_commands.py)、[证书状态](../tests/unit/certificate-workflow.test.js) |

## 一次请求经过哪些模块

1. [入口](../server/api/router.py)将资源请求交给 [ResourcesRouter](../server/resources/routes.py)。[operations.py](../server/resources/operations.py) 按 HTTP 方法与路径选择已登记的处理函数。新增业务操作时，登记固定模块与函数，在业务函数中检查对应的模块权限。
2. 共用的 [HTTP 读写](../server/resources/http.py)、[授权](../server/resources/access.py)、[路径配置](../server/resources/locations.py)和[文件名处理](../server/resources/file_names.py)由业务模块直接引用。[备份与恢复](../server/resources/backups.py)独立维护。禁止从业务模块回引资源路由，见[边界测试](../tests/python/test_resource_contracts.py)。
3. [请求连接管理](../server/database/request_connections.py)按数据库实例保留至多 4 条空闲连接。活跃请求各自独占连接，嵌套调用沿用当前事务。异常退出、事务未结束或外键检查关闭时丢弃连接。服务关闭时释放空闲连接。[并发测试](../tests/python/test_request_connections.py)覆盖请求隔离和未提交写入。
4. 向外部助手增加能力时，同步更新 [MCP 参数与提示](../scripts/mediaart_mcp.py)、[桌面通道](../electron/external.cjs)、[授权说明](../src/utils/externalTools.js)、[服务端业务入口](../server/resources/external_tools.py)和[输出字段白名单](../src/utils/externalToolResults.js)。复用现有统计函数。用[桥接测试](../tests/unit/external-bridge.test.js)与[授权流程](../tests/e2e/external-tools.spec.js)检查撤销和字段范围。

## 选手列表与批印坊

- [选手查询](../server/database/player_roster.py)为 `GET /api/data/load` 提供两种只读视图。`view=roster` 返回列表所需字段、资料规则和可见字典。`view=playerChoices` 只返回项目与机构的编号和名称。两种结果不进入可写快照。旧服务忽略视图参数时，前端走原有加载流程。
- [本机安装检测](../electron/printpress-discovery.cjs)由桌面主进程统一维护。并发扫描合并，状态最多复用 60 秒。用户主动重新检测、连接测试、历史查询和交接均重新核对安装。手动路径来自原生文件选择器，网页只能发送固定操作名。连接测试、安装切换和交接互斥。仅向本机工作台显示安装路径，外部助手只能取得可用性。
- 2.32.0 的[证书快照](../server/database/certificate_fields.py)分别保存 `category`、`level`、`groupName` 和 `projectName`。排名按场次分组。组别只取匹配项目和当前赛段的「参赛组别」或「组别」。[从选手同步](../src/stores/certificate.js)跳过现场确认的整行，普通证书仅补空白的四项。[台账列](../src/utils/certificateLedger.js)在原 12 列后追加艺术类别、专业等级和项目名称，导入按表头匹配。
- 旧现场证书的三个新增列均为 `NULL` 时，按原事件条目、选手、项目和赛段查找快照。原组别恰好等于当时自动生成的排名标签才显示为空。读取时保留原值，与这些字段无关的写入仍使用原值。无法核实的旧现场组别保留原文，并由 `reviewGroups` 返回待核对的证书编号。避免根据分隔符或当前选手资料重建旧记录。
- 从 2.30 起，[证书名单接口](../server/print/routes.py)只接受 `POST /api/print/handoff`。请求需项目查看权限，客户端提交批次及编号。2.32.0 的[名单列](../src/utils/certificateFields.js)保留原 8 列并追加上述 3 列。评奖表中的证书数据、名单预览、单表下载和桌面交接使用相同的 11 列。服务端核对内容、顺序和退赛状态，外部助手还需提供原核对范围和版本。编辑时保留原来的名单范围，补录后重新读取。仅从台账主动点击且范围明确、核对通过时，才直接请求桌面确认。
- [批印坊适配器](../electron/printpress.cjs)负责本机确认、命令行调用与同源名单复核。批次、列名及顺序、行顺序和内容相同才复用。即使新列全空，也不会复用原 8 列名单。[模板与任务核对](../electron/printpress-review.cjs)按任务编号去重，只向页面提供汇总和最近五条。排版、样张及出纸由批印坊处理，任务历史不改变工作台交付状态。
- 2.31.0 起，`/events?tab=program` 只读展示已保存场次。节目单请求在 `GET /api/data/events` 的项目和赛段参数上添加 `view=program`，由服务端校验项目、选手和机构的查看权限，按允许字段返回报名资料。出场顺序、出场号和时间均来自「出场编排」。按项目、选手和赛段匹配报名资料，排除缺席与报名有变的条目，筛选分组后仍保留原号和原时间。旧链接 `/sheets?tab=program` 保留查询参数跳转到赛事现场。
- `/sheets` 专用于物料清单，旧地址 `/templates` 和 `/print` 仍重定向至此。项目清单和常用清单共用业务资料库 `lib_supply_lists`，按资料库权限及版本保存。读取旧清单时忽略价格列，数量按单位以百分之一为最小精度汇总。项目清单可带备注，常用清单不带项目关联和备注。
- [表格操作](../src/components/SheetActions.vue)按「输出用途」选取字段，Excel 和批印坊共用同一组列和明细。完整节目单将现场艺术类别、专业等级与报名组别分列，沿用现场排名分组筛选。观众节目单仅保留出场号、节目名称、表演者和选送机构。备货和领用表省略备注并追加空白核对栏。

## 现场更正与恢复

- [场次接口](../server/resources/events.py)的签到、记分请求带目标行的 `entryVersions`。每条都须通过报名与现场状态校验，若场次版本已变化但目标行一致，写入后随响应返回全场最新详情。旧客户端仍校验整场版本。前端按登录会话、项目、赛段、场次[暂存成绩](../src/composables/useScoreDraft.js)，保留原行版本供冲突核对。
- [改分影响和发证快照](../server/resources/issued_review.py)与评奖共用排名逻辑。新版保存时复核 `scorePreview` 返回的 `impactVersion`。交接和交付按批次、证书号和原现场记录核对，返回需确认的版本，不传递成绩。仅仅改变同场其他人的签到不会使单证确认过期。
- [交付](../server/resources/delivery.py)沿用批印坊印制字段和历史兼容投影。快照存进 `manifest`，只有确认过的证书额外记录当时核对的版本。差异和缺失字段在读取时计算。重试打包请求前先重新载入批次，逐张核对版本与原证内容。
- [恢复预览](../server/resources/backups.py)按业务段核对差异。确认时在同一写事务内校验预览、发布恢复前副本、替换业务数据。副本是业务 JSON，按实际备份范围回退，不包含附件和提交链接。完整 SQLite 恢复沿用单独的校验和回滚流程。

## 归档管理

[目录浏览](../src/composables/useArchiveBrowser.js)独立请求当前层列表和递归汇总。切换目录时中止旧请求，输入停止 250 毫秒后搜索，结果分页渲染。[归档扫描](../server/archive/scan.py)按请求读取归档根目录，单次遍历计算总量、直接子目录小计和最近八份文件。无法读取的目录、链接和重解析点会触发部分统计提示。[选手目录](../server/archive/owners.py)只在具备选手查看权限时按编号批量查询姓名。

归档文件操作传 `scope=archive`，素材库传 `scope=library`。显式归档上传要求目标目录已存在，同名文件用独占创建和序号处理。物理目录由[归档分类](../server/archive/taxonomy.py)定义，显示名称可独立更新。切换归档位置时保留旧目录。旧版 `printTemplates` 数据段保留备份兼容性，旧归档文件需随原目录另行迁移。

## 资源中心

[资源目录索引](../server/resources/catalog.py)使用 `os.scandir` 读取元数据，跳过符号链接和 Windows 重解析点。`GET /api/list-files?page=1&pageSize=20` 只传输当前页，可组合 `q`、`category` 和 `sort`。省略分页参数保留完整列表接口。仅缓存一份不超过 5 万项的索引和最近一种排序，以素材库根目录和分类定义隔离。缓存 30 秒后由 HTTP 服务循环释放，上传、删除、手动刷新会提前失效。`scope=library` 限制资源操作在素材库内，避免归档同名路径优先匹配。

[前端查询](../src/composables/useResourceLibrary.js)对检索输入延迟 200 毫秒，取消过期请求。二进制资源响应按 256 KiB 分块发送。关闭或切换预览时中断请求并释放 Blob 地址。浏览器会先接收当前预览的完整文件，再交给媒体控件。

## 单条保存和批量保存

`GET /api/data/load` 按数据段声明 `playerCreate`、`playerEdit` 和 `certificateEdit` 能力。前端仅在服务端明确支持时启用对应命令。`POST /api/data/save` 每次只接受一个操作命令，禁止与整段快照混用。

| 操作 | 请求字段 | 并发约束 |
| --- | --- | --- |
| 新增选手 | `_playerCreate` 传可编辑字段 | 服务端生成编号与时间。网络中断后先查名单再决定是否重试，避免重复创建 |
| 编辑选手 | `_playerEdit` 传 `before` 和 `changes` | 以选手编号查原行，事务内比较完整原值 |
| 编辑证书 | `_certificateEdit` 传 `before` 和 `changes` | 以批次和证书号定位，旧批次别名必须唯一。作品缺失与退赛标记由服务端计算 |
| 选手列表删除 | `_playerDelete` 传选中行的 `id` 和 `rowVersion` | 需要查看、编辑和删除权限。事务内逐一核对完整行，包含未展示字段。任何选中行已变更或不存在都中止整组删除 |
| 批量导入、其他删除与旧服务兼容 | `_snapshot`、`_revisions` 和业务段 | 校验段版本。单条写入后旧段版本失效，后续整段写入须重新读取并核对 |

原记录已变更、被删除或匹配不唯一时，服务端返回 HTTP 409。保留用户输入，重新核对后再提交。数据库写入和已就绪的[搜索索引](../server/search/index.py)在同一事务内更新。索引未就绪时留待下次搜索重建。升级后首次全文搜索有重建成本。

选手列表仍需读取所有展示行，编辑和详情页仍使用完整记录。性能复测应单独衡量列表、导入和详情页的成本。复测保持相同数据量、预热方式和计时边界。

## 赛事阶段

`config.stages` 存通用顺序，`projects[].stageNames` 存项目专用顺序，对应 SQLite 的 `projects.stage_names` JSON 列。项目值为空时沿用通用顺序，通用值为空时使用内置列表。旧库启动时自动补列。调整顺序只写配置，选手、场次、资料和证书继续使用当时的名称。资料要求以阶段名为键保存在 `config.stageMaterials`。

前端 `src/utils/stages.js` 和后端 `server/database/stages.py` 负责校验与默认值。导入时按项目建立首阶段索引，表格明确填写的名称优先。现场列表只显示有选手或场次的阶段，按项目顺序展示并保留历史项。

## 成本与结算

`CostEstimate.vue` 同时读取财务段和 `GET /api/data/cost-sources`。项目和财务查看权限控制日期与证书总数，资料库查看权限控制项目清单。工资人员取自当前财务段。每项的计算依据与首次金额保存在 `costDetail.estimate`，物料按清单 ID、名称、规格和单位定位。为支持小数数量，物料在账内用数量 1 乘以合并数量，导出时还原实际数量和单位。

自动测算保存单独提交 `finances`，附带 `_revisions.finances` 和 `_costEstimate`。写事务中再次读取项目来源，比对版本，再由 `server/database/estimates.py` 核对数量、首次金额、来源唯一性与转单关联。普通保存可以转单，不能改写来源。恢复备份时检查明细内部一致性，保留当时的测算依据。

`costCatalog` 使用独立的快照版本和财务权限。财务表单按需与 `finances` 合并读取。首次录入的可复用字段由 `costCatalog.js` 提取，新增资料与明细同一事务提交。资料没有变化时只提交财务明细。历史条目使用稳定键，手工维护和停用优先于自动建议。旧备份未提供该段时保留本地资料。

同一人才的 `rates` 共用人员 ID。岗位名称和计费单位区分报价。组合单独存为 `kind: 组合`，在 `costKits.js` 中按允许字段生成快照。引用时复核人员、单价与重复项，按目标项目和阶段刷新动态数量。明细表单与 `CostSheet` 共享草稿和计算结果。新增草稿由 `useCostJournal` 在当前标签页按登录会话、项目和单据类型隔离，退出登录清除。后端在 `server/database/costs.py` 校验资料、组合、计费单位及金额。

`CostLookup` 只在本地检索，`costSearch.js` 缓存候选对象的检索字段。选择人员后将 ID 和当时的识别标签写入 `costDetail`，不通过动态关联回写历史明细。单价、摘要等自动填入的字段在草稿内记录来源，手动修改后解除关联，草稿用的标记不随单据提交。

财务记录沿用 `finances` 的权限、版本校验和备份。可选的 `costDetail` 对应 SQLite JSON 文本列 `cost_detail`。直接记账保留原结构，测算与待结算不计入流水。登记付款时原记录改为支出，`date` 是付款日，`submitted` 保存登记日。撤销登记恢复原日期，不新增冲销行。

每个分摊项由项目、来源测算 `planId` 和序号 `part` 共同定位。旧记录省略序号时按 1 处理。保存和恢复均检查关联与金额。数量为整数，次数可有两位小数。基础金额乘完四舍五入到分，再加整行加班费。计算与草稿见 `src/utils/costs.js`、`src/utils/costDraft.js`，服务端校验见 `server/database/costs.py`。

## 自定义字段

项目、机构和选手的 `extraFields` 数组随记录保存。每项含 `name`、`type` 和字符串 `value`，下拉类型另含 `options`。选手的 `customFields` 仍用于作品、指导老师和报名范围。前端定义与校验在 `src/utils/extraFields.js`，后端在 `server/database/extra_fields.py`。每条记录最多 100 项，字段名按 NFKC 归一化并忽略大小写判重。

常用定义分区为 `projectFieldDefaults`、`organizationFieldDefaults`、`playerFieldDefaults`，结构为 `{fields: [...]}`，不包含 `value`，权限跟随各自模块。项目和机构保存时在同一快照提交修改的定义与版本。单条选手命令可在 `_playerCreate` 或 `_playerEdit` 内附加 `_fieldDefaults: {value, revision}`，与选手变更一起提交或回滚。

## Maintainer guide

The desktop and web clients share a local Python API and SQLite database. Electron hosts the desktop bridge. Keep feature logic in Vue composables or settings components. Pinia stores serialize mutations, while the data service negotiates write capabilities.

- Register feature routes by method and path in [operations.py](../server/resources/operations.py). Import HTTP, authorization and file helpers directly. Each feature checks its own permissions.
- Use a single row command per save when advertised. Compare the original record inside the transaction. On HTTP 409, keep the draft and review the current row. Identify certificates by both batch and number. Check the list before retrying a create after a lost response.
- Keep `roster` and `playerChoices` out of the snapshot cache. For roster deletions, pass the original row versions and check every selected record inside one transaction. A stale selection cancels the operation.
- Version 2.32.0 stores `category`, `level`, `groupName` and `projectName` independently. Read the group only from a matching participant registration for the current project and round. Participant sync skips confirmed event certificates and only fills blanks in these four fields on other certificates. The ledger retains its original 12 columns and appends category, level and project name. Import matches headers by label.
- For older event certificates where all three added columns are `NULL`, [look up the original event](../server/database/certificate_fields.py) by entry, participant, project and round. Display a blank group only when the saved text matches the automatically generated ranking label. Preserve raw values on unrelated writes. Keep unverified text and flag affected certificate numbers in `reviewGroups`. Never infer older values from separators or current participant details.
- Since 2.30 the certificate endpoint accepts only `POST /api/print/handoff`. Check project view access and resolve certificate numbers within a batch. From 2.32.0 the certificate section of the award workbook, list preview, Excel download and desktop transfer share [11 ordered fields](../src/utils/certificateFields.js). The desktop adapter includes the ordered headers in the list identity, keeping eight-column lists separate even if the extra fields are empty. A correction preserves the original selection and triggers another check. Only an explicit action on a verified ledger selection can go directly to desktop confirmation. Assistant requests always stop at review.
- PrintPress handles layout, proofs and physical output. Its adapter checks the same list before reading jobs. Deduplicate by job ID before counting submissions. Do not add partial row counts to infer coverage or use job history as proof of output. Preserve the legacy `printTemplates` backup section and migrate historical files separately.
- In 2.31.0, `/events?tab=program` reads the saved session and matches registrations by project, participant and round. The client adds `view=program` to the project and round query for `GET /api/data/events`. The server checks project, participant and organization view permissions and limits registration fields to an allowlist. Excluding absences and changed registrations or filtering by group preserves original running numbers and times. The old `/sheets?tab=program` route forwards its query parameters to the event page.
- The `/sheets` page manages supply lists. Legacy `/templates` and `/print` routes redirect here. Project and reusable lists share `lib_supply_lists` and its library permissions and revision. Ignore legacy prices, total quantities in hundredths by unit and keep notes only on project lists. Reusable lists omit project links and notes.
- The selected output format determines the columns shared by Excel and PrintPress. The full program displays the scheduled category, proficiency level and registered group separately. Filtering still uses the ranking group. The audience program includes only running number, title, performer and submitting organization. Preparation and issue checklists omit notes and add blank columns for staff to fill in.
- Other bulk edits still use section revisions. Refresh invalidated sections before a bulk write. Keep ready search indexes consistent with the transaction. A request owns its connection exclusively. Up to four idle connections are kept per database.
- Reuse the same read-only query for Home and MCP. Update the tool schema, consent text, desktop dispatch and result allowlist together. See the [external tools guide](external-tools.en.md).
- Run the [test suites](../tests/README.md) and [benchmarks](性能验证.md) separately. Compare warm save times, in-memory edits and list reads independently. Opening a page, rebuilding an index and importing an entire roster have separate costs.

# 测试指南

## 运行测试

自动测算的浏览器用例见 [estimate-costs.spec.js](e2e/estimate-costs.spec.js)。示例核对工作餐差额 1,050 元、证书取数冲突、物料小数舍入和转报销后锁定。后端用例分别检查[来源权限](python/test_cost_sources.py)和[保存事务](python/test_cost_estimate_save.py)。[导出测试](unit/cost-estimates.test.js)覆盖首次金额和原始计量单位。

Python 测试在收集模块之前设置临时 `WORKBENCH_HOME`、测试密钥和独立数据目录。数据库备份保存在对应临时库旁。新增测试请使用临时夹具，避免直接使用仓库的业务路径。

[桌面首启与升级](python/test_desktop_runtime.py)覆盖首启、升级副本和异常中止。Windows x64 上该套件会生成独立运行环境，在 PATH 仅包含 System32 且 Python 环境变量无效的条件下，通过随机端口验证状态接口和首次登录。浏览器的 `review-regressions.spec.js` 覆盖财务图例和分页、单行晋级请求、过期删除、会话切换、CSV 重试及同号证书的搜索跳转。

```bash
# 前端单元及回归测试
npm test

# Node 监听已导入的模块，动态读取的 Vue 源文件改动后需手动重跑
npm run test:watch

# 后端、权限、持久化、启动器和业务 API 回归
python -m pytest tests/python -q

# 静态检查
npm run lint:quiet
npm run check

# 构建后运行真实浏览器完整业务验收
npm run test:e2e
```

Python 依赖见根目录 `requirements.txt`。浏览器验收使用 Python 3.12 和 Node.js 24。Windows 默认使用已安装的 Microsoft Edge，其他平台需先执行 `npx playwright install chromium`。

## 选手、证书与批印坊

- [选手视图](python/test_player_roster.py)验证字段裁剪、机构权限、资料回退、整组删除冲突和搜索一致性。[浏览器验收](e2e/project-desk.spec.js)覆盖隐藏勾选项和并发修改。
- [证书字段](python/test_certificate_dimensions.py)验证艺术类别、专业等级、组别和项目名称的独立存储、旧场次还原及已制证记录的复核。[名单校验](unit/certificate-handoff.test.js)检查 11 列表头、顺序、证书编号和补录范围。[交接接口](python/test_print_handoff.py)按批次从台账读取名单。
- [批印坊任务](unit/printpress.test.js)使用本机命令模拟，检查名单改名、模板、失败、取消、部分提交、任务去重与重印风险。[名单界面](e2e/printpress.spec.js)核对窄屏和查询失败时的提示。
- [文档检查](unit/documentation.test.js)验证本地链接、图片、章节锚点和当前版本号，随 `npm test` 执行。

### 可选的本机交接测试

常规测试无需安装批印坊。若要验证本机版本，请在 Windows 上将下方示例路径替换为已安装且可信的 `批印坊.exe`，从仓库根目录运行。

```powershell
node tests/integration/printpress-sheets.mjs 'C:\Program Files\批印坊\批印坊.exe'
```

[集成脚本](integration/printpress-sheets.mjs)先核实命令行工具使用的是临时空库，再交接四种节目单、三种物料表和一份证书名单。脚本核对打印列、相同名单的复用、同名选手的 11 列回读结果及打印任务数，结束后清理临时目录。实际版式和出纸效果需在批印坊中另行确认。

## 模块边界与性能

- [路由依赖、权限与 OpenAPI 方法](python/test_resource_contracts.py)、[连接隔离与回滚](python/test_request_connections.py)、[单条保存与搜索](python/test_row_commands.py)。
- [项目预检](python/test_project_risks.py)、[设置模块](unit/settings-modules.test.js)、[证书补录队列](unit/certificate-quick-edit.test.js)。
- [保存请求与补录队列复测](../docs/性能验证.md)使用模拟数据。耗时随设备而变，回归测试单独断言数据正确性。

## 本地 MCP

[协议测试](python/test_mediaart_mcp.py)检查握手、通知、工具参数、提示和错误脱敏。[连接器测试](python/test_connect.py)在临时目录中用模拟回环服务验证配置、复用和断线处理。[授权查询测试](python/test_external_tools.py)覆盖真实 JWT、项目权限、分页、退赛、同号和交接前复核。[桌面通信测试](unit/external-bridge.test.js)只在本机临时端口运行，[返回字段测试](unit/external-tools.test.js)验证输出白名单。以上测试不需要外部助手账号。

## 浏览器验收

- [成绩草稿](e2e/score-drafts.spec.js)用两个标签页验证签到、记分、刷新恢复和同一出场记录冲突。[成绩接口](python/test_score_drafts.py)与[制证后复核](python/test_issued_review.py)检查同组名次变化和过期确认。
- [待办导航](unit/task-navigation.test.js)校验项目、分类和批次边界。[首页](e2e/project-desk.spec.js)覆盖三组重复报名对比、首次编排与追加、签到后继续记分、补录证书、跨机构登记交付和签收。[看板](e2e/project-report.spec.js)核对 78 人到场、70 人已记分时待办仅列出 8 人。[扫码中断](e2e/delivery.spec.js)模拟已入库后丢失响应、未保存及收件机构不符同时发生。
- [改分后的交接与打包](e2e/awards.spec.js)、[中断后续扫](e2e/delivery.spec.js)和[交付快照](python/test_delivery_review.py)核对 11 个字段、历史缺项、复核与已落库但响应丢失的请求。
- [JSON 恢复保护](python/test_restore_preview.py)检查预览与提交间的变更、备份写入失败、恢复后回退、旧资料库兼容。[业务流程](e2e/business-workflow.spec.js)覆盖设置中两个恢复入口。
[项目待办与万人检索](e2e/project-desk.spec.js)验证跨项目交付隔离、资料核对、迟到的响应、缺失项目和窄屏布局。检索用例创建 10,000 条模拟报名，记录新页面从导航到报名人数可见的时间，以及 30 个精确姓名从输入事件到结果更新后下一帧的中位数、P95 和最大耗时。测试按结果正确性判定，耗时供同机比较。配套的[项目查询测试](python/test_project_tasks.py)与[交付测试](python/test_delivery.py)覆盖跨项目重名、权限、旧文件和混合交付单。

[外部工具验收](e2e/external-tools.spec.js)模拟桌面通信，使用临时后端检查拒绝授权、两个独立连接、名单修改、打开核对页、取消共享、配置展示与退出账号。

[建项到报名](e2e/intake-flow.spec.js)覆盖项目和赛段传递、混合导入、切换默认值和手动取消勾选。[导入模板](e2e/import-templates.spec.js)验证模板读取已保存的常用字段，检查专业等级与参赛组别分别导入，并在设置变化后拦截过期提交。

[现场报名核对](e2e/event-recovery.spec.js)用模拟的国赛 011 号和另一项目初赛 013 号复现误改，分别验证分开报名后制证、撤回误排并保留成绩、取消和重新核对。[接口测试](python/test_event_recovery.py)检查同名、缺失档案、权限、并发更改、晋级和已发证书的保护，以及写入失败时的整笔回滚。

项目看板流程见 [project-report.spec.js](e2e/project-report.spec.js)。使用模拟项目核对出勤和签收进度、跳转到指定赛段和证书批次、Excel 导出内容、无权限时的栏目隐藏、过期请求和手动复制简报。在[报名测试](unit/intake.test.js)中另行检查[双语首页的 CSV 示例](../docs/examples/registration.csv)，确保空名单首次预览时只勾选两条记录。

`npm run test:e2e` 会构建前端，再把 `server` 和 `dist` 复制到系统临时目录，使用空数据库与专用测试账号，在 `127.0.0.1:18080` 启动真实后端。不会复制或修改项目内的业务数据库、上传目录和账号文件，也不会复用已运行的服务。端口被占用时直接报错。

- [完整业务流程](e2e/business-workflow.spec.js)从登录、建项与录入选手开始，检查分阶段上传和删除资料、重复同步证书、导出批印坊备用单表、备份恢复及退出登录。测试在工作台调用 `window.print()` 时直接报错。
- [节目单](e2e/program-sheet.spec.js)检查筛选和缺席不会改变其他人的出场号与时间。[物料清单](e2e/supply-sheet.spec.js)覆盖导入、按单位汇总数量、保存及复用。
- [评奖与制证](e2e/awards.spec.js)检查重名选手、评奖核对与证书字段切换、单独修改或清空字段、保持原排名、导出核对表和按批跳转。
- [名单复核](e2e/certificate-preflight.spec.js)检查旧组别原文确认、同号跨批隔离、回车连续补录、Esc 取消和保存失败重试。[批印坊交接](e2e/printpress.spec.js)使用模拟桌面接口配合真实临时后端，核对退赛排除、台账变化、筛选、重试和 Excel 单表下载。
- [助手批量收录](e2e/agent-entries.spec.js)和[资料归档](e2e/library-archive.spec.js)覆盖同名资料核对、授权变化、连续录入和副本生成失败后的重试。

浏览器测试优先使用项目虚拟环境，也可在 PowerShell 指定已安装依赖的解释器。

```powershell
$env:WORKBENCH_TEST_PYTHON = 'C:\path\to\venv\Scripts\python.exe'
npm.cmd run test:e2e
```

可用 `WORKBENCH_E2E_PORT` 指定独立测试端口（禁止 8080），用 `WORKBENCH_TEST_BROWSER` 指定已安装的浏览器通道，如 `msedge` 或 `chrome`。默认无头运行。调试时先构建，再执行 `npx playwright test --headed`。

HTML 报告位于 `test-results/report/index.html`。失败时保存截图和 trace，可用 `npx playwright show-report test-results/report` 查看报告。测试完成后通过仅存在于验收服务器的令牌保护接口退出，并清理临时目录。

这些检查覆盖核心业务链路，不代表实体打印效果、安装包分发或所有页面都已经验收。

## 测试结构

```
tests/
├── run.js                    # 前端测试运行器（会等待异步测试）
├── unit/                     # Store、请求、表单、资料、证书及交接回归
├── python/                   # pytest 后端与启动器测试，使用隔离数据
├── integration/              # 可选的批印坊本机命令行测试
└── e2e/                      # Playwright 界面与真实后端验收
```

## 编写测试

在 `tests/unit/` 创建 `*.test.js`，使用 `describe`、`it` 和 Node 的严格断言 `assert`。可用 `node tests/run.js tests/unit/printpress.test.js` 单独执行某个文件。后端用例使用临时数据库及 `workflow_api`，浏览器用例在 `finally` 中还原模拟数据。项目测试不会要求用户提供业务库或打印机。

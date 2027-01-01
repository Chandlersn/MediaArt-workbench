<div align="center">

<img src="public/images/mediaart.png" alt="" width="82" height="82">

# 媒体艺术智能工作台

**MediaArt Workbench** 是为比赛和展演团队设计的本地工作台。<br>
一份报名表贯穿出场编排、现场记分、评奖制证与交付。

**简体中文** · [English](README.en.md)

[快速开始](#快速开始) · [试用示例](#用三行报名表试一次查重) · [操作手册](docs/workflows.md) · [接入通用助手](#用-codex-或-workbuddy-整理资料) · [更新日志](CHANGELOG.md)

**源码版本 v2.35.0** · [Windows 已发布版 v2.16.0](https://github.com/Chandlersn/MediaArt-workbench/releases/tag/v2.16.0) · [MIT](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/report-dark.png">
  <img src="docs/images/report.png" alt="冬季青少年艺术展演的项目看板，按赛段列出待记分、待编排和待交付事项" width="100%">
</picture>

项目看板 · 模拟数据 · [窄屏预览](docs/images/report-mobile.png) · [查看项目待办](docs/images/desk.png)

</div>

## 一场展演如何运转

上图中，初赛有 78 人到场，70 人已记分。点「已到场待记分」旁的 **成绩录入**，[名单只列出剩下的 8 人](docs/images/task-focus.png)。每次保存后，光标移到下一位可记分的选手。全部补齐后，工作台核对进度并返回看板。决赛负责人可直接打开 **出场编排**，安排待上场的 12 人。

| 团队要完成的事 | 在工作台里怎么做 |
| --- | --- |
| 合并多家机构的报名表 | 建立[项目和赛段](docs/workflows.md#赛事阶段)，按已保存的[自定义字段下载模板](docs/workflows.md#按当前字段导入)。合并 Excel 和 CSV，核对疑似重复和缺件。[看报名预览](docs/images/registration.png) |
| 排一次出场顺序 | [赛事现场](docs/workflows.md#现场执行)沿用出场号签到、记分和晋级。保存编排后直接生成[完整、主持、舞台和观众四版节目单](docs/workflows.md#现场节目单)。 |
| 准备物料与核算费用 | [物料清单](docs/workflows.md#物料清单)按单位汇总数量，可导出备货表或领用表。在[成本与结算](docs/workflows.md#成本与结算)里按项目[测算工作餐、证书和物料费用](docs/workflows.md#项目自动测算)，核对差额后再保存。 |
| 评奖并交付证书 | 按名次或分数[评奖](docs/workflows.md#评奖与打印)，核对编号和打印字段。按收件机构[扫码打包](docs/workflows.md#证书交付)，登记快递、自取和签收。[看交付清单](docs/images/delivery.png) |
| 复盘和归档 | 从[项目看板](docs/workflows.md#项目看板)导出报表，结项后带入项目数据[写复盘](docs/workflows.md#写项目复盘)。将纪要、场地资料和经验保存在[业务资料库](docs/workflows.md#业务资料库)。 |

| [现场节目单](docs/images/program-sheet.png) | [物料清单](docs/images/supply-sheet.png) |
| --- | --- |
| [![沿用原出场号和时间生成节目单](docs/images/program-sheet.png)](docs/images/program-sheet.png) | [![复用物料并按单位汇总数量](docs/images/supply-sheet.png)](docs/images/supply-sheet.png) |

**报名误改后怎么办？** 在「赛事现场」点击 **核对报名**，对照原编排和当前档案，再决定恢复原值、采用更正或保留两边的报名。处理后回到原来的现场页，出场号、签到和成绩保留。[查看处理步骤](docs/workflows.md#核对报名变更) · [核对窗口](docs/images/event-recovery.png)

**记分遇到冲突怎么办？** 在原标签页回到该场次，恢复[成绩草稿](docs/workflows.md#记分和晋级)，逐人比对原分、最新分和草稿。改分会影响已制证选手时，先核对名单和排名。打印交接、打包和[交付](docs/workflows.md#证书交付)时还会提示复核。

## 从评奖到批印坊

在 **赛事现场 → 评奖与制证** 切换[评奖核对](docs/images/awards.png)和[证书字段](docs/images/awards-fields.png)。两页共用一份草稿。调整证书内容不会改变现场排名。

| 艺术类别 | 专业等级 | 组别 | 赛段 | 项目名称 |
| --- | --- | --- | --- | --- |
| 钢琴独奏 | 八级 | 少年组 | 省级展演 | 冬季艺术展演 |

工作台按 **11 个独立字段** 交接证书。上面五列与证书编号、姓名、奖项、作品名称、指导老师、选送机构分别传递。出场号、分数和名次留在现场核对表里。

1. 在 Windows 桌面版首页点击 **批印坊**，核对检测到的本机程序。未安装时仍可下载 Excel 单表。
2. 生成证书批次后点 **核对批印坊名单**。新版名单保留旧版前八列的列名和顺序，新增三列为艺术类别、专业等级和项目名称。遇到来源不明的旧组别，先核对原文。
3. 确认交接，在批印坊里选择模板、按列名绑定内容、检查样张并打印。再次导入台账时请使用台账工作簿，交接单表只包含排版字段。

[查看名单预览](docs/images/printpress.png) · [字段来源与历史数据](docs/workflows.md#证书字段与同步) · [连接、交接与补打](docs/workflows.md#交给批印坊)

## 快速开始

| 使用方式 | 从这里开始 |
| --- | --- |
| 使用本页展示的 **v2.35.0** | [从源码运行](#从源码运行)，或按[构建说明](BUILD_README.md#构建和验收)自行打包。Windows 本地安装包文件名为 `MediaArt-Workbench-2.35.0-win-x64.exe`。 |
| 安装已发布的 **v2.16.0** | [Windows x64 安装包](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/MediaArt-Workbench-2.16.0-win-x64.exe) · [SHA-256](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/SHA256.txt) · [版本说明](https://github.com/Chandlersn/MediaArt-workbench/releases/tag/v2.16.0)。此版本不含本页介绍的新版制证、节目单和物料清单。 |

### 使用 Windows 桌面版

安装包内置 Python 和 SQLite，当前版本未签名。升级前请完整退出旧版，备份工作目录和自定义归档目录。运行安装程序后，从桌面快捷方式启动。

首次启动空库时，程序创建 `admin` 账号。初始密码保存在 `%APPDATA%\MediaArt-workbench\workbench\data\initial_password.txt`。登录后请修改密码并妥善处理该文件。

[Windows 安装、升级与启动排查](BUILD_README.md) · [自行构建安装包](#开发与测试)

### 从源码运行

仓库提供源码，安装包单独分发。以下命令适用于 Windows PowerShell，需安装 Git、Node.js、npm 和 Python。当前版本使用 Node.js 24 与 Python 3.12 验证，首次安装依赖需要联网。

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

打开 [本机工作台](http://127.0.0.1:8080)，使用 `admin` 和终端生成的密码登录。源码版初始密码也会写入 `data/initial_password.txt`。按 `Ctrl+C` 停止服务。下次可以双击根目录的 `启动工作台.bat`。

> 桌面版和源码版默认使用不同的数据目录，均占用本机 8080 端口。切换前请先退出正在运行的版本。

## 用三行报名表试一次查重

只想试用时，点「概览 → 上手模式 → 用示例练习查重」。勾选第二条「李青」，查看提示，再点「仅选无冲突项」。关闭练习即清空选择，不会读写正式名单。

要验证实际导入，可在测试项目中按以下步骤操作。

1. 在「机构」添加一家测试机构，再新建项目并选中这家机构。下载 [示例报名表](docs/examples/registration.csv)，其中有两行相同的「李青」和一行「陈云」。
2. 点击 **创建并导入报名**，选择 CSV 文件。核对已带入的项目和机构。示例表里「钢琴」「八级」「少年组」分别填在类别、级别和参赛组别三列。
3. 在空名单上，应看到 **已选 2 / 3 人**。第二行「李青」会标为「疑似重复」，由工作人员决定是否保留。到这一步还没有写入选手。
4. 点击「导入所选 2 人」，选择 **去编排** 直接安排初赛。也可以打开 **项目看板**，未安排场次时，报名和待编排均为 2 人。

## 用 Codex 或 WorkBuddy 整理资料

在桌面版「使用说明」复制本机 MCP 配置，接入已有的助手。可以先从一次只读查询开始。

> 用 mediaart 查「冬季展演」的待办和资料缺件，列出最影响进度的三件事。同名项目先问我，未核实的资料单列。只查询。

要保存会议纪要或项目复盘，在资料库或已结项的项目看板点「复制助手指令」。助手按当前字段准备草稿，每批最多 20 条。你可以逐条修改、排除同名项，确认收录后另存本地归档副本。只把适合交给所选助手处理的材料发给它。

[接入指南与可复制指令](docs/external-tools.md) · [核对草稿截图](docs/images/agent-review.png) · [批量收录与归档](docs/workflows.md#批量收录与归档)

## 数据与备份

- **恢复前核对**　从设置导入 JSON 或恢复业务备份时，先核对新增、修改、删除的数量。确认后自动保存恢复前快照。需要撤销时，在「备份管理」找到对应的「恢复前」记录，核对后再次恢复。此操作也会覆盖之后的修改。
- **存储位置**　桌面版默认工作目录是 `%APPDATA%\MediaArt-workbench\workbench`。源码版默认写入项目根目录，可在初始化账号和启动服务前设置 `WORKBENCH_HOME`。SQLite 数据库位于工作目录下的 `data/workbench.db`。
- **完整迁移**　停用服务后复制整个工作目录和自定义归档、素材目录，保留隐藏文件。JSON 业务备份不包含附件。完整备份可能含账号和密码哈希，请妥善保管，恢复前另存一份可回退的副本。
- **分享范围**　看板简报和项目报表省略选手明细、运单和收支金额。交付清单可能含姓名、运单和备注。标有「整批」的操作可能涉及其他项目，请先核对清单。
- **访问权限**　管理员可按模块配置编辑者和查看者的查看、编辑与删除权限。全局搜索支持 `Ctrl+K`，个人待办和机构跟进按账号保存。

## 开发与测试

Vue 3、Pinia 和 Vite 构建前端。Python 服务在本机提供 API 和构建后的页面，数据存入 SQLite。Windows 桌面版由 Electron 启动本机服务并打开应用窗口。

修改前端时，保持 Python 服务运行，在第二个终端执行 `npm.cmd run dev`，访问 [Vite 开发页面](http://localhost:3004)。修改后端代码后需重启 Python 服务。

| 命令 | 用途 |
| --- | --- |
| `npm.cmd test` | 前端单元与回归测试 |
| `.\.venv\Scripts\python.exe -m pytest tests/python -q` | 后端、权限、数据与启动测试 |
| `npm.cmd run lint:quiet` 和 `npm.cmd run check` | 代码与静态检查 |
| `npm.cmd run test:e2e` | 构建前端并在隔离数据库运行浏览器流程，Windows 默认使用 Edge |
| `npm.cmd run build:win` | 在 Windows x64 上打包，输出至 `dist-output-final/` |

[文档目录](docs/README.md) · [架构与模块边界](docs/architecture.md) · [测试指南](tests/README.md) · [性能验证与复测](docs/性能验证.md) · [OpenAPI 接口定义](server/swagger/openapi.yaml) · [品牌资源](branding/README.md)

## 参与贡献

欢迎[报告问题](https://github.com/Chandlersn/MediaArt-workbench/issues)或按[贡献指南](CONTRIBUTING.md)提交改动。报告问题时请附版本、操作系统、复现步骤和预期结果。请用虚构记录复现，移除截图与日志中的姓名、联系方式、证件号、密码和令牌。

本项目采用 [MIT 许可证](LICENSE)。

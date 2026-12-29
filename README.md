<div align="center">

<img src="public/images/mediaart.png" alt="" width="82" height="82">

# 媒体艺术智能工作台

**MediaArt Workbench** 帮助展演和比赛的组织团队在本机完成报名核对、现场记分和证书交付。

**简体中文** · [English](README.en.md)

[快速开始](#快速开始) · [试用示例](#用三行报名表试一次查重) · [操作手册](docs/workflows.md) · [更新日志](CHANGELOG.md) · [MIT](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/report-dark.png">
  <img src="docs/images/report.png" alt="项目看板显示 112 人报名、83% 的出勤记录已确认、72% 的有效证书已签收，下方列出 7 项待处理事项" width="100%">
</picture>

项目看板 · v2.8.0 · 模拟数据 · [查看窄屏布局](docs/images/report-mobile.png)

</div>

## 一场展演如何运转

初赛结束，78 人到场，70 人已有成绩。点看板里的 **已到场待记分**，就能回到初赛的成绩录入页。选手晋级后，决赛负责人能看到还需编排的人数，初赛的出场号和分数仍可查阅。

| 工作阶段 | 团队可以做什么 | 留下的记录 |
| --- | --- | --- |
| [报名与资料](docs/workflows.md#报名与资料) | 合并 Excel 和 CSV，核对重名，按机构追踪缺件 | 选手档案、缺件清单和跟进日期 |
| [赛事现场](docs/workflows.md#现场执行) | 编排出场顺序，按出场号签到，粘贴成绩，处理并列晋级 | 出场表、组内排名和晋级历史 |
| [评奖与打印](docs/workflows.md#评奖与打印) | 按名次或分数评奖，复用报名信息，在批印坊或工作台排版打印 | 评奖核对表、证书批次和内置打印记录 |
| [证书交付](docs/workflows.md#证书交付) | 按收件机构扫码打包，登记快递或自取，手动确认签收 | 每次交付时的证书清单和作废历史 |
| [项目复盘](docs/workflows.md#项目看板) | 比较各赛段、机构和批次的进度，按权限查看项目收支 | 可复制的简报和 Excel 项目报表 |

**2.14 · [从首页连接本机批印坊](docs/workflows.md#交给批印坊)**

点击首页日期旁的「批印坊」查看版本和来源，重新检测或指定安装位置。确认程序路径后可用临时目录测试连接。未安装时仍能使用内置打印或导出名单。资源中心支持按文件夹名搜索和分页浏览。[查看一万份素材的实测结果](docs/性能验证.md)

在**[项目待办](docs/workflows.md#项目待办)**中选一次项目，从首页直接进入对应赛段、证书批次或交付清单。点击「核对资料」可查看缺件人数和未能核实的情况。[报名与成绩预检](docs/workflows.md#报名与成绩预检)列出疑似重复报名、漏分和晋级异常。[查看桌面版](docs/images/desk.png) · [查看窄屏版](docs/images/desk-mobile.png)

**Codex 和 WorkBuddy。** 在桌面版「使用说明」复制本机 MCP 配置，就能让常用助手盘点进度、核对证书缺项并打开指定批次。选手明细留在工作台。[接入指南与可复制指令](docs/external-tools.md)

> 用 mediaart 查「冬季展演」的待办和资料缺件，先列最影响进度的三件事。同名项目先问我，未核实的资料单列。只查询。

**批印坊交接。** 工作台负责报名、评奖、证书编号和交付。Windows 桌面版可将核对后的名单直接交给本机批印坊，继续使用已有模板。名单相同就复用，正式打印前由你确认样张。可在工作台核对最近的批印坊任务，实际出纸需要现场确认。[查看名单预览](docs/images/printpress.png) · [了解交接范围](docs/workflows.md#交给批印坊)

## 快速开始

### 使用 Windows 桌面版

本地构建版 `MediaArt-Workbench-2.28.0-win-x64.exe` 可从结项看板准备[项目复盘](docs/workflows.md#写项目复盘)。核对带入的项目数据后，只需补充想留下的经验。长文可展开写，草稿可在当前标签页恢复。

工作台支持[按当前字段导入](docs/workflows.md#按当前字段导入)。从「设置 → 导入模板下载」或各业务页获取空白表。Excel 带常用字段、下拉选项和填写提示。上传后会重新核对最新设置。

2.26.0 支持[按场景建项](docs/workflows.md#按场景建项)和[可视化证书编号](docs/workflows.md#证书编号规则)。选比赛、培训、演出或展览，系统带入相应阶段和选填项。按 `Ctrl+K` 搜「证书编号」，选择样式，核对接下来的三个编号再保存。

2.25.0 新增[上手模式](docs/workflows.md#准备项目)。在概览选择「新建项目」或「已有报名表」，之后按项目进度查看建议。

2.24.0 支持[自定义选手艺术类别](docs/workflows.md#报名与资料)和[归档管理](docs/workflows.md#归档管理)批量上传、搜索定位、同名文件保留和撤销删除。

2.23.0 提供[业务资料库](docs/workflows.md#业务资料库)。按业务分组创建卡片，自定义表单字段，关联项目、机构和选手，筛选并导出 Excel。结项后可从看板直接记录复盘。

[成本与结算](docs/workflows.md#成本与结算)支持按项目和[自定义赛事阶段](docs/workflows.md#赛事阶段)核算。人才、费用和商户卡片与财务共用，支持多岗位报价、[快速录入和常用组合](docs/workflows.md#多岗位快速录入和常用组合)。以下下载链接指向已发布的 2.16.0。

2.16.0 支持在项目、机构和选手表单里[添加自定义字段](docs/workflows.md#自定义字段)。可以只填本条记录，也可以设为常用，让之后的表单和导入模板自动带上这些字段。

[下载 Windows x64 安装包](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/MediaArt-Workbench-2.16.0-win-x64.exe) · [SHA-256 校验文件](https://github.com/Chandlersn/MediaArt-workbench/releases/download/v2.16.0/SHA256.txt) · [版本说明](https://github.com/Chandlersn/MediaArt-workbench/releases/tag/v2.16.0)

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
2. 点击 **创建并导入报名**，选择 CSV 文件。核对已带入的项目和机构，以及表中的作品名和指导老师。
3. 在空名单上，应看到 **已选 2 / 3 人**。第二行「李青」会标为「疑似重复」，由工作人员决定是否保留。到这一步还没有写入选手。
4. 点击「导入所选 2 人」，选择 **去编排** 直接安排初赛。也可以打开 **项目看板**，未安排场次时，报名和待编排均为 2 人。

[查看报名核对界面](docs/images/registration.png) · [查看交付清单界面](docs/images/delivery.png) · [完整操作手册](docs/workflows.md)

## 数据与备份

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

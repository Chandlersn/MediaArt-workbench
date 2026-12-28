# 贡献指南

从[源码运行](README.md#快速开始)使用的环境开始。先查阅[模块职责和写入协议](docs/architecture.md)，再选择对应的[测试](tests/README.md)。本地开发时启动 Python 服务，在另一终端执行 `npm.cmd run dev`，访问 http://localhost:3004。

## 开发约定

- **Vue 组件**使用 Composition API 和 `<script setup>`。视图组合交互，独立流程放在组件或组合函数。使用已有主题变量，给键盘和窄屏用户保留完整操作路径。
- **数据访问**通过服务层发请求。只读列表和可写快照分开保存。切换账号、范围或页面后，忽略已失效的响应。保存冲突时保留草稿，让用户核对最新数据。
- **Python 接口**按现有功能模块注册路由。[资源业务注册表](server/resources/operations.py)统一处理登录检查。业务函数仍需校验自身的查看、编辑和删除权限。公共工具从 [HTTP](server/resources/http.py) 和[权限模块](server/resources/access.py)直接导入。
- **字段与目录**沿用[数据模型](server/database/db.py)的键名转换。[分类定义](server/archive/taxonomy.py)和[用户配置](server/resources/locations.py)共同决定归档路径。打印字段以实际记录为准，空库时才回退到表结构。
- **证书和外部工具**以批次、证书号共同定位记录。交接前复核范围、字段和权限。打印机提交、现场出纸、交付签收分别确认。外部助手仅能接收已授权的必要字段。

## 验证与提交

1. 用合成记录或临时副本复现问题，添加失败用例。提交内容中排除业务数据、账号、密钥、打印件和归档清单。
2. 运行 `npm.cmd test`、`npm.cmd run lint:quiet`、`npm.cmd run check` 和 `python -m pytest tests/python -q`。交互变更再运行 `npm.cmd run test:e2e`。Windows 安装和迁移的验收范围见[安装指南](BUILD_README.md)。
3. 在 PR 中说明变更、测试与兼容影响。性能数据请写明设备、规模、基线、预热和计时范围。接口或使用方式变更时同步更新中英文说明。
4. 提交摘要可用中文或英文，建议按改动选择 `feat`、`fix`、`refactor`、`perf`、`docs` 或 `test` 前缀。

涉及安全问题时请私下联系维护者，避免在公开 Issue 附上敏感信息。

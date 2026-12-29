-- ============================================
-- 媒体艺术展览工作台数据库表结构
-- 版本: 1.0
-- 创建时间: 2026-03-06
-- ============================================

-- ========== 项目表 ==========
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT,
    status TEXT DEFAULT '筹备中',
    start_date TEXT,
    end_date TEXT,
    manager TEXT,
    budget REAL,
    stage_names TEXT,  -- Ordered project stages, NULL or [] inherits config.stages
    description TEXT,
    org_ids TEXT,  -- JSON 数组存储
    extra_fields TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_projects_type ON projects(type);
CREATE INDEX IF NOT EXISTS idx_projects_created ON projects(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_status_created ON projects(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_start_date ON projects(start_date);

-- ========== 机构表 ==========
CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT,
    level TEXT DEFAULT '普通合作',
    contact TEXT,
    phone TEXT,
    address TEXT,
    note TEXT,
    extra_fields TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_organizations_type ON organizations(type);
CREATE INDEX IF NOT EXISTS idx_organizations_created ON organizations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organizations_type_created ON organizations(type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organizations_level ON organizations(level);

-- ========== 选手表 ==========
CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    gender TEXT,
    category TEXT,
    level TEXT,
    org_id TEXT,
    project_id TEXT,
    phone TEXT,
    note TEXT,
    stage TEXT DEFAULT '初赛',
    stage_history TEXT,  -- JSON 数组存储
    id_card TEXT,
    custom_fields TEXT,  -- JSON 对象存储
    extra_fields TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (org_id) REFERENCES organizations(id),
    FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX IF NOT EXISTS idx_players_category ON players(category);
CREATE INDEX IF NOT EXISTS idx_players_stage ON players(stage);
CREATE INDEX IF NOT EXISTS idx_players_org_id ON players(org_id);
CREATE INDEX IF NOT EXISTS idx_players_project_id ON players(project_id);

-- ========== 财务表 ==========
CREATE TABLE IF NOT EXISTS finances (
    id TEXT PRIMARY KEY,
    cost_detail TEXT,
    org_id TEXT,
    project_id TEXT,
    type TEXT,  -- '收入' 或 '支出'
    category TEXT,
    amount REAL,
    date TEXT,
    title TEXT,
    note TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (org_id) REFERENCES organizations(id),
    FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX IF NOT EXISTS idx_finances_type ON finances(type);
CREATE INDEX IF NOT EXISTS idx_finances_category ON finances(category);
CREATE INDEX IF NOT EXISTS idx_finances_date ON finances(date);
CREATE INDEX IF NOT EXISTS idx_finances_org_id ON finances(org_id);
CREATE INDEX IF NOT EXISTS idx_finances_project_id ON finances(project_id);

-- ========== 用户表 ==========
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'viewer',
    real_name TEXT,
    email TEXT,
    password_hashed INTEGER DEFAULT 0,
    password_migrated_at TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    is_active INTEGER DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- ========== 配置表 ==========
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT,  -- JSON 存储
    description TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- ========== 资料类型表 ==========
CREATE TABLE IF NOT EXISTS material_types (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT,
    required INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- ========== 业务资料库记录表 ==========
-- 自定义库定义存放在 settings.knowledgeLibraries，不参与记录数量统计。
-- tags / fields / links 以 JSON 字符串承载结构化内容
CREATE TABLE IF NOT EXISTS knowledge (
    id TEXT PRIMARY KEY,
    type TEXT,  -- lib_* 或历史分类 guide / troubleshoot / case / tip / reference
    title TEXT NOT NULL,
    description TEXT,
    author TEXT,
    date TEXT,
    tags TEXT,        -- JSON 数组：标签
    fields TEXT,      -- JSON 对象：按类型模板的结构化字段
    links TEXT,       -- JSON 数组：关联业务实体（project/player/org）
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_knowledge_type ON knowledge(type);

-- ========== 通知表 ==========
CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT,
    type TEXT DEFAULT 'info',
    read INTEGER DEFAULT 0,
    created_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at);

-- ========== 审计日志表 ==========
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    username TEXT,
    action TEXT,
    resource_type TEXT,
    resource_id TEXT,
    details TEXT,  -- JSON 存储
    ip_address TEXT,
    created_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);

-- ========== 模板表 ==========
CREATE TABLE IF NOT EXISTS templates (
    id TEXT PRIMARY KEY,
    type TEXT,  -- 'contracts', 'forms'
    name TEXT NOT NULL,
    content TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_templates_type ON templates(type);

-- ========== 清单表 ==========
CREATE TABLE IF NOT EXISTS checklists (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    items TEXT,  -- JSON 数组存储
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- ========== 清单状态表 ==========
CREATE TABLE IF NOT EXISTS checklist_states (
    id TEXT PRIMARY KEY,
    checklist_key TEXT NOT NULL,
    checked INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(checklist_key)
);

-- ========== 数据版本表 ==========
CREATE TABLE IF NOT EXISTS data_version (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT,
    schema_version TEXT DEFAULT '1.0',
    last_migration TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- ========== 证书表 ==========
-- 复合主键 (cert_number, session_id)：同一证书编号可存在于不同「导入会话」中，
-- 会话隔离靠 session_id 区分；单会话内按 cert_number 去重（INSERT OR REPLACE）。
CREATE TABLE IF NOT EXISTS certificates (
    cert_number TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    project_id TEXT,
    org_id TEXT,
    org_name TEXT,
    player_id TEXT,
    player_name TEXT,
    group_name TEXT,
    category TEXT,
    level TEXT,
    project_name TEXT,
    award TEXT,
    cert_round TEXT,
    work_name TEXT,
    instructor TEXT,
    language TEXT,
    promotion TEXT,
    packed TEXT,
    missing_work_name INTEGER DEFAULT 0,
    is_withdrawn INTEGER DEFAULT 0,
    receiving_org TEXT,
    source_sheet TEXT,
    import_id TEXT,
    created_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (cert_number, session_id)
);

CREATE INDEX IF NOT EXISTS idx_certificates_project_id ON certificates(project_id);
CREATE INDEX IF NOT EXISTS idx_certificates_org_id ON certificates(org_id);
CREATE INDEX IF NOT EXISTS idx_certificates_player_id ON certificates(player_id);
CREATE INDEX IF NOT EXISTS idx_certificates_award ON certificates(award);
CREATE INDEX IF NOT EXISTS idx_certificates_cert_round ON certificates(cert_round);

-- ========== 资料提交免登录链接表 ==========
-- 给选手/机构生成一条带 token 的链接，对方免登录上传资料，文件直接落到归档。
-- ⚠️ 本表刻意**不纳入** POST /api/data/save 的全量快照：
--    1) token 必须由服务端独占签发，不能由前端构造或改写；
--    2) 全量保存会逐表 DELETE+回填，纳入快照会被前端整体覆盖。
-- 因此这里不进 save_all_data 的 sections 列表。
CREATE TABLE IF NOT EXISTS submit_links (
    token          TEXT PRIMARY KEY,   -- secrets.token_urlsafe(32)
    entity_type    TEXT NOT NULL,      -- 'player' | 'org'
    entity_id      TEXT NOT NULL,
    entity_name    TEXT NOT NULL,      -- 冗余存储，便于列表展示与改名后追溯
    stage          TEXT,               -- 选手赛段，决定要求交哪些资料
    required_types TEXT,               -- JSON 数组：本次要求提交的资料类型名
    expires_at     TEXT,               -- ISO 时间；为空表示不过期
    max_uses       INTEGER DEFAULT 0,  -- 0 = 不限次（允许补交/重传）
    used_count     INTEGER DEFAULT 0,
    revoked        INTEGER DEFAULT 0,
    created_by     TEXT,               -- 创建人 user_id
    created_at     TEXT,
    updated_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_submit_links_entity ON submit_links(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_submit_links_revoked ON submit_links(revoked);

-- ========== 打印模板表（底图 + 勾选字段）==========
-- 模板登记 = 「上传底图 + 需要替换的字段」，字段集合来自数据库表的列。
-- 底图承载所有固定内容（花纹/Logo/主办单位），字段承载所有变化内容。
CREATE TABLE IF NOT EXISTS print_templates (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,          -- 「2026 全国展演获奖证书」
    doc_type      TEXT NOT NULL,          -- 'certificate' | 'roster' | 'report'

    -- ---- 底图（模板主体）----
    background    TEXT NOT NULL,          -- 底图相对路径（resources 下）
    page_width    REAL,                   -- 底图像素宽（上传时自动读取）
    page_height   REAL,                   -- 底图像素高（上传时自动读取）
    page_size     TEXT,                   -- 纸张 key：A4_L / A4_P / A3_L / A3_P / CUSTOM

    -- ---- 替换字段（用户从数据库表列勾选 + 定位）----
    -- JSON: [{column, label, x, y, fontSize, align, color, fontFamily}]
    -- x / y 为百分比（相对底图），换分辨率不会错位
    fields        TEXT,

    -- ---- 归属维度（全部可空 = 通用模板）----
    project_id    TEXT,
    cert_round    TEXT,
    year          TEXT,

    -- ---- 可选：设计稿源文件（便于从工作台一键打开设计软件）----
    source_path   TEXT,
    source_ext    TEXT,
    source_mtime  TEXT,

    note          TEXT,
    created_at    TEXT,
    updated_at    TEXT
);

CREATE INDEX IF NOT EXISTS idx_print_tpl_scope
    ON print_templates(doc_type, project_id, cert_round, year);

-- ========== 打印留痕表 ==========
-- 由服务端在打印/归档时写入，**不纳入**全量快照（不能被前端整体覆盖）。
CREATE TABLE IF NOT EXISTS print_logs (
    id                TEXT PRIMARY KEY,
    doc_type          TEXT NOT NULL,      -- 'certificate' | 'roster' | 'report'
    title             TEXT NOT NULL,      -- 「省赛获奖证书」
    template_id       TEXT,               -- 当时用的模板（可能已被改/被删）
    template_snapshot TEXT,               -- 当时的模板定义快照 JSON（保证可原样重印）
    entity_type       TEXT,               -- 'project' | 'player' | 'org'
    entity_id         TEXT,
    entity_name       TEXT,
    item_count        INTEGER DEFAULT 0,  -- 本批多少份
    ref_ids           TEXT,               -- JSON：涉及的证书编号 / 选手 id
    snapshot_path     TEXT,               -- 归档的 HTML 相对路径
    printed_by        TEXT,
    printed_at        TEXT,
    ip_address        TEXT
);

CREATE INDEX IF NOT EXISTS idx_print_logs_time ON print_logs(printed_at DESC);
CREATE INDEX IF NOT EXISTS idx_print_logs_entity ON print_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_print_logs_type ON print_logs(doc_type);

-- 批量导入重试记录，同一用户和同一提交编号只执行一次。
CREATE TABLE IF NOT EXISTS import_receipts (
    actor TEXT NOT NULL,
    request_id TEXT NOT NULL,
    digest TEXT NOT NULL,
    result TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor, request_id)
);
CREATE INDEX IF NOT EXISTS idx_import_receipts_time ON import_receipts(created_at);

-- ========== 全局搜索全文索引（FTS5）==========
-- 为什么不用 trigram：trigram 要求查询至少 3 个字符，
--   中文两字词（「张三」「金奖」）在 trigram 下**恒为 0 结果**（已实测）。
-- 方案：入库时把文本**按字符切开**（"张三" → "张 三"），查询时用 phrase 语法
--   （"张 三" 表示「张」紧跟「三」），等价于子串匹配，任意长度都能走索引。
-- 每个模块只保留一个待刷新标记，触发器随 DataStore 在旧表迁移后安装。
CREATE TABLE IF NOT EXISTS search_dirty (module TEXT PRIMARY KEY);

CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
    doc_id        UNINDEXED,
    module        UNINDEXED,
    display_title UNINDEXED,
    display_sub   UNINDEXED,
    category      UNINDEXED,
    entity_names  UNINDEXED,
    doc_date      UNINDEXED,
    route         UNINDEXED,
    body,
    tokenize = 'unicode61'
);

-- 初始化数据版本
INSERT OR IGNORE INTO data_version (id, version, schema_version)
VALUES (1, '2.3', '1.0');

-- 交付单独立保存当时的证书清单，避免台账后续修改影响已交付凭据。
CREATE TABLE IF NOT EXISTS deliveries (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    session_name TEXT NOT NULL,
    receiving_org TEXT NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('courier', 'pickup')),
    carrier TEXT NOT NULL DEFAULT '',
    tracking TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('sent', 'received', 'cancelled')),
    manifest TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    received_at TEXT NOT NULL DEFAULT '',
    cancelled_at TEXT NOT NULL DEFAULT '',
    actor TEXT NOT NULL,
    revision TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deliveries_session ON deliveries(session_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status, session_id);

-- 仅索引未作废的清单，恢复备份时重建。逐份核对无需遍历交付历史。
CREATE TABLE IF NOT EXISTS delivery_claims (
    session_id TEXT NOT NULL,
    cert_number TEXT NOT NULL,
    delivery_id TEXT NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, cert_number)
);
CREATE INDEX IF NOT EXISTS idx_delivery_claims_id ON delivery_claims(delivery_id);

-- 每个账号独立的待办和机构跟进。保留历史名称，删除业务对象不会丢失记录。
CREATE TABLE IF NOT EXISTS work_items (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('task', 'followup')),
    title TEXT NOT NULL,
    due_date TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    org_id TEXT NOT NULL DEFAULT '',
    project_id TEXT NOT NULL DEFAULT '',
    stage TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_work_items_owner ON work_items(owner, kind, created_at DESC);

-- 保留赛时名单快照，选手晋级或项目改名后仍能重现原场次。
CREATE TABLE IF NOT EXISTS event_runs (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    project_name TEXT NOT NULL,
    stage TEXT NOT NULL,
    venue TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    slot_minutes INTEGER NOT NULL CHECK(slot_minutes BETWEEN 1 AND 240),
    break_every INTEGER NOT NULL CHECK(break_every BETWEEN 0 AND 10000),
    break_minutes INTEGER NOT NULL CHECK(break_minutes BETWEEN 0 AND 240),
    group_mode TEXT NOT NULL CHECK(group_mode IN ('all','category','categoryLevel')),
    revision TEXT NOT NULL,
    UNIQUE(project_id,stage)
);
CREATE INDEX IF NOT EXISTS idx_event_start ON event_runs(starts_at);

CREATE TABLE IF NOT EXISTS event_entries (
    id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES event_runs(id),
    player_id TEXT NOT NULL,
    position INTEGER NOT NULL CHECK(position > 0),
    name TEXT NOT NULL,
    org_id TEXT NOT NULL,
    org_name TEXT NOT NULL,
    category TEXT NOT NULL,
    level TEXT NOT NULL,
    attendance TEXT NOT NULL DEFAULT 'pending' CHECK(attendance IN ('pending','present','absent')),
    checked_at TEXT NOT NULL DEFAULT '',
    score INTEGER CHECK(score IS NULL OR (attendance='present' AND typeof(score)='integer' AND score BETWEEN 0 AND 10000)),
    advanced_to TEXT NOT NULL DEFAULT '',
    advance_batch TEXT NOT NULL DEFAULT '',
    history_revision TEXT NOT NULL DEFAULT '',
    UNIQUE(run_id, position),
    UNIQUE(run_id, player_id),
    CHECK((advanced_to='' AND advance_batch='') OR (advanced_to!='' AND advance_batch!='' AND score IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_event_player ON event_entries(player_id, run_id);

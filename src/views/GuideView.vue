<template>
  <div class="guide-page desk-page">
    <PageHeader title="使用说明" description="快速了解工作台各模块的功能和操作方式" />

    <div class="guide-nav">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="guide-nav-btn"
        :class="{ active: activeTab === tab.id }"
        :aria-pressed="activeTab === tab.id"
        @click="activeTab = tab.id"
      >
        <WorkspaceIcon :name="tab.icon" :size="16" />
        <span class="guide-nav-label">{{ tab.label }}</span>
      </button>
    </div>

    <div class="guide-body">
      <template v-if="activeTab === 'overview'">
        <div class="overview-hero">
          <div class="overview-hero-icon"><WorkspaceIcon name="check" :size="18" /></div>
          <div class="overview-hero-text">
            <h3>第一次使用，从概览开始</h3>
            <p>打开「概览 → 上手模式」，新建项目或导入报名表。选比赛、培训、演出或展览，可带入对应阶段和选填项。选中已有项目就能看到下一步。切换到「完整概览」可查看个人待办、日程和统计。</p>
          </div>
        </div>

        <div class="module-grid">
          <button type="button" v-for="m in modules" :key="m.name" class="module-card" @click="activeTab = m.tab">
            <div class="module-icon"><WorkspaceIcon :name="m.icon" :size="22" /></div>
            <div class="module-info">
              <div class="module-name">{{ m.name }}</div>
              <div class="module-desc">{{ m.desc }}</div>
            </div>
            <span class="module-arrow">→</span>
          </button>
        </div>

        <details v-if="hasConnector" class="quick-start connector">
          <summary>用 Codex 或 WorkBuddy 调用工作台</summary>
          <p>点选客户端，复制本机配置。将内容合并到对应的 MCP 配置中，保留已有服务。配置只需添加一次，不需要提供登录密码。</p>
          <div>
            <button class="btn-secondary" @click="showConfig('codex')">Codex · config.toml</button>
            <button class="btn-secondary" @click="showConfig('workbuddy')">WorkBuddy · mcp.json</button>
          </div>
          <template v-if="configuration">
            <textarea :value="configuration" readonly rows="6" aria-label="MCP 配置片段" @focus="$event.target.select()" />
            <button class="btn-secondary" @click="copyConfig">复制配置</button>
          </template>
          <span role="status">{{ copyState }}</span>
          <p>保持桌面版运行并登录，在外部助手中试试「用 mediaart 盘点冬季展演的进度，只汇总缺项」。首次访问请回到工作台确认授权。</p>
          <p>整理资料时，在资料库或结项看板点「复制助手指令」，把指令和材料一起发给助手。可要求「整理为多条资料并生成本机归档副本」。在工作台核对后一次收录，助手只收到处理状态和数量。也可选择提示模板 mediaart_file_records。</p>
          <p>每天开工时可以说「用 mediaart 核对冬季展演的待办和资料缺件。未配置、同名或扫描失败请单列，给出优先做的三件事，只查询」。支持提示模板的客户端可选 mediaart_daily_priorities。</p>
          <p>预检时可以说「用 mediaart 查冬季展演的疑似重复报名、漏分和晋级异常。按组数和人次分别报告，只读，不合并名单」。提示模板为 mediaart_risk_review。也可以直接在首页点「报名与成绩预检」。</p>
          <p>核对证书时可说「检查冬季展演初赛金奖证书，列出缺项数量并打开批印坊名单核对页」。核对页中的选手明细只在工作台显示，交接和打印由你确认。</p>
        </details>
        <div class="quick-start">
          <h3><WorkspaceIcon name="arrow" :size="18" /> 快速上手</h3>
          <div class="steps-row">
            <div class="step-item">
              <div class="step-num">1</div>
              <div class="step-label">创建项目</div>
              <div class="step-detail">选好类型，填写名称。机构可后补</div>
            </div>
            <div class="step-arrow">→</div>
            <div class="step-item">
              <div class="step-num">2</div>
              <div class="step-label">核对报名</div>
              <div class="step-detail">核对重名、作品和老师，点击「去编排」</div>
            </div>
            <div class="step-arrow">→</div>
            <div class="step-item">
              <div class="step-num">3</div>
              <div class="step-label">赛事现场</div>
              <div class="step-detail">编排、签到、记分，再评奖制证</div>
            </div>
            <div class="step-arrow">→</div>
            <div class="step-item">
              <div class="step-num">4</div>
              <div class="step-label">打印与交付</div>
              <div class="step-detail">交给批印坊打印后打包签收</div>
            </div>
          </div>
          <p>在首页「项目待办」选项目，直接进入待处理赛段或证书批次。点「核对资料」后才会扫描本地资料。跨项目交付单请在「查看完整批次」中核对。</p>
          <p>从侧栏「常用」按顺序办赛。按 Ctrl+K，输入「报销」「签到」「打分」或「找文件」，可直接打开相关功能。</p>
          <p>在首页日期旁点击「批印坊」，查看本机安装状态、版本和路径。安装后点「重新检测」，也可点「选择程序」指定可信的批印坊.exe。测试连接使用临时空目录。手动路径失效时，请重新选择或恢复自动检测。</p>
          <p>在「证书管理 → 编号规则」选样式，核对接下来的 3 个编号。点「自由组合格式」可插入年份、地区和流水号。保存后所有项目新生成的证书使用该规则，已有编号不变。</p>
          <p>在「证书管理」勾选证书或筛选名单，点击「交给批印坊」。工作台复核当前数据，跳过退赛项。需补充时先核对名单，确认交接后在批印坊选模板、预览并打印。未安装或资料库占用时，可用「导出台账 → 批印坊名单」下载 Excel。</p>
          <p>在「赛事现场」保存出场编排，点「节目单」按组导出。缺席的选手会自动跳过，其余人的出场号和时间保持不变。「物料清单」支持手填、导入或从设备物料库选取，按单位统计数量，保存为常用清单后可跨项目套用。两类表格都可交给批印坊。</p>
        </div>
      </template>

      <template v-if="activeTab === 'project'">
        <div class="section-header">
          <span class="section-icon"><WorkspaceIcon name="folder" :size="18" /></span>
          <h3>项目管理</h3>
        </div>

        <div class="feature-cards">
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="check" :size="18" /> 项目列表</div>
            <div class="feature-desc">查看所有项目，支持按状态筛选和关键词搜索</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>点击项目卡片进入详情页</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="chart" :size="18" /> 项目看板</div>
            <div class="feature-desc">从项目卡片进入看板，按赛段、机构或制证批次核对进度。点击待处理事项可直接前往对应页面。</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>复制简报和导出 Excel 均省略个人明细与项目收支。整批交付可能涉及多个项目，请核对清单。</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="plus" :size="18" /> 新建项目</div>
            <div class="feature-desc">填写项目名称、类型、状态、负责人、日期等信息</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>项目状态可在详情页随时更新</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="edit" :size="18" /> 自定义字段</div>
            <div class="feature-desc">项目、机构和选手表单都可以「添加字段」。例如给选手加服装尺码，选择下拉单选，每行填写一个选项。添加后记得保存整张表单。</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>勾选「设为常用字段」并保存后，新建表单和下一次下载的模板会带上该字段。批量导入时也可以自行增加「自定义·学校」这样的列。</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="copy" :size="18" /> 资料管理</div>
            <div class="feature-desc">在项目详情页上传、预览、打开和删除资料文件</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>上传的资料会自动归档到对应目录</span>
            </div>
          </div>
        </div>

        <div class="workflow">
          <h4>操作流程</h4>
          <div class="workflow-steps">
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">新建项目</div>
                <div class="wf-step-desc">填写名称和类型即可创建。预算、负责人、赛段与自定义字段可在「更多设置」里填写，也能稍后编辑。</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">关联机构</div>
                <div class="wf-step-desc">项目详情页 → 关联机构区域 → 搜索并添加机构</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">上传资料</div>
                <div class="wf-step-desc">项目详情页 → 资料管理 → 选择类型 → 上传文件</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">更新状态</div>
                <div class="wf-step-desc">项目详情页 → 编辑项目 → 修改状态（筹备中 / 进行中 / 已结束 / 已归档）并保存</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">项目复盘</div>
                <div class="wf-step-desc">项目已结束或已归档后，有资料编辑权限的成员可在项目看板底部点击「记录复盘」。系统会关联当前项目，带入概况、执行和交付数据。可直接写经验，点「展开写作」整理长文，或「暂存返回」稍后在同一标签页续写。仅到达结束日期不会自动结项。</div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-if="activeTab === 'player'">
        <div class="section-header">
          <span class="section-icon"><WorkspaceIcon name="team" :size="18" /></span>
          <h3>选手管理</h3>
        </div>

        <div class="feature-cards">
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="search" :size="18" /> 资料完整性检测</div>
            <div class="feature-desc">系统自动检测每位选手的资料是否齐全，缺资料的选手自动排在列表最前面</div>
            <div class="feature-tip highlight">
              <span class="tip-icon"><WorkspaceIcon name="warning" :size="18" /></span>
              <span>红色标记 = 缺少必填资料，需尽快补充</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="chart" :size="18" /> 阶段资料管理</div>
            <div class="feature-desc">在「资料配置 → 配置阶段」设置通用顺序，或在项目表单里单独编排。报名未填阶段时使用第一项，同名阶段共用资料要求。</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>晋级时会推荐下一阶段，确认后生效。调整顺序不会改写历史资料。</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="upload" :size="18" /> 批量导入</div>
            <div class="feature-desc">下载最新 Excel 或 CSV 模板，填好后上传预览。若常用字段有变，请按最新提示重新核对。</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>导入前请确保模板字段完整，避免导入失败</span>
            </div>
          </div>
        </div>

        <div class="workflow">
          <h4>操作流程</h4>
          <div class="workflow-steps">
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">添加选手</div>
                <div class="wf-step-desc">打开「选手」后添加或批量导入。艺术类别可选「自定义类别…」手动填写，保存或导入后即可在下拉框和名单筛选中复用。</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">上传资料</div>
                <div class="wf-step-desc">选手详情 → 选择阶段 → 上传对应资料文件</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">检查完整性</div>
                <div class="wf-step-desc">选手列表页查看红色标记，及时催收缺失资料</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">选手晋级</div>
                <div class="wf-step-desc">选手详情 → 晋级到下一阶段 → 上传新阶段资料</div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-if="activeTab === 'organization'">
        <div class="section-header">
          <span class="section-icon"><WorkspaceIcon name="building" :size="18" /></span>
          <h3>机构管理</h3>
        </div>

        <div class="feature-cards">
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="building" :size="18" /> 机构信息</div>
            <div class="feature-desc">管理合作机构名称、类型、级别、联系人、联系方式等</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="arrow" :size="18" /> 关联项目</div>
            <div class="feature-desc">机构详情页直接展示关联项目，点击项目名即可跳转</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>也可以在项目详情页反向关联机构</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title">⭐ 合作等级</div>
            <div class="feature-desc">支持战略合作伙伴、重要合作伙伴、普通合作伙伴三个等级</div>
          </div>
        </div>
      </template>

      <template v-if="activeTab === 'finance'">
        <div class="section-header">
          <span class="section-icon"><WorkspaceIcon name="finance" :size="18" /></span>
          <h3>财务管理</h3>
        </div>

        <div class="feature-cards">
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="edit" :size="18" /> 收支记录</div>
            <div class="feature-desc">记录每笔收入和支出，支持分类、备注、关联项目和机构</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="finance" :size="18" /> 成本与结算</div>
            <div class="feature-desc">「自动测算」按项目核算工作餐、证书和物料。先核对数量、单价和差额，再保存测算。普通测算可带入报名人数、到场人次和项目天数。报销和工资可以批量核对，实际付款后登记一次即可同步流水。</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="chart" :size="18" /> 统计图表</div>
            <div class="feature-desc">收支趋势图、分类占比图，直观展示财务状况</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="search" :size="18" /> 筛选查询</div>
            <div class="feature-desc">按类型、机构、项目、月份筛选，快速定位特定记录</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="download" :size="18" /> 导出报表</div>
            <div class="feature-desc">收支流水按当前条件导出。在成本页，勾选后只导出所选项，筛选后只导出匹配项。清除明细筛选及选择可导出项目完整核算表。</div>
          </div>
        </div>
      </template>

      <template v-if="activeTab === 'archive'">
        <div class="section-header">
          <span class="section-icon"><WorkspaceIcon name="archive" :size="18" /></span>
          <h3>归档管理</h3>
        </div>

        <div class="feature-cards">
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="folder" :size="18" /> 分类浏览</div>
            <div class="feature-desc">按分类查看文件数量和占用空间。点击卡片浏览本地文件，点击卡片底部的业务入口可查看对应记录。</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="search" :size="18" /> 搜索和定位</div>
            <div class="feature-desc">按文件名、文件夹名或选手姓名搜索。在结果和最近更新中点击「定位」，直接回到原目录。</div>
            <div class="feature-tip highlight">
              <span class="tip-icon"><WorkspaceIcon name="award" :size="18" /></span>
              <span>业务数据备份不含附件，请另外复制归档目录并保留隐藏文件。</span>
            </div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="download" :size="18" /> 上传与新建</div>
            <div class="feature-desc">首页可新建分类，进入分类后可建文件夹或一次上传多个文件。系统会为重名文件编号。</div>
          </div>
        </div>

        <div class="workflow">
          <h4>操作流程</h4>
          <div class="workflow-steps">
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">进入分类</div>
                <div class="wf-step-desc">点击分类卡片进入对应目录</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">浏览文件</div>
                <div class="wf-step-desc">点击文件名预览，点击「打开」调用本地软件。按编号归档的选手资料请从选手详情维护。</div>
              </div>
            </div>
            <div class="wf-step">
              <div class="wf-step-dot"></div>
              <div class="wf-step-content">
                <div class="wf-step-title">管理文件</div>
                <div class="wf-step-desc">有权限时可改名或移入回收站。有系统设置编辑权限时可撤销最近一次删除。以往的打印归档保留在原目录。</div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-if="activeTab === 'other'">
        <div class="section-header">
          <span class="section-icon"><WorkspaceIcon name="parcel" :size="18" /></span>
          <h3>更多模块</h3>
        </div>

        <div class="feature-cards">
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="layout" :size="18" /> 业务资料库</div>
            <div class="feature-desc">按业务分组管理资料库。点击卡片查看和新增资料，点设置修改字段、分组和外观。人才、费用和商户与成本核算共用。</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="images" :size="18" /> 素材库</div>
            <div class="feature-desc">上传和管理图片、视频、文档等各类素材文件，图片自动显示缩略图</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="edit" :size="18" /> 物料清单</div>
            <div class="feature-desc">按单位汇总数量，跨项目复用清单，导出备货表或领用表</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="settings" :size="18" /> 资料配置</div>
            <div class="feature-desc">配置赛事阶段和资料类型，设置每个阶段的必交资料。证书同步时也可按选手当前阶段筛选。</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="done" :size="18" /> 检查清单</div>
            <div class="feature-desc">项目启动/执行/收尾阶段的检查事项，含易漏事项提醒，可自定义添加</div>
          </div>
          <div class="feature-card">
            <div class="feature-title"><WorkspaceIcon name="team" :size="18" /> 用户权限</div>
            <div class="feature-desc">管理员/编辑者/查看者三种角色，各司其职</div>
            <div class="feature-tip">
              <span class="tip-icon"><WorkspaceIcon name="help" :size="18" /></span>
              <span>仅管理员可管理用户账号</span>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { ref } from 'vue'

const activeTab = ref('overview')
const hasConnector = typeof window.electronAPI?.externalConfiguration === 'function'
const configuration = ref('')
const copyState = ref('')
let configRequest = 0
async function showConfig(client) {
  const id = ++configRequest
  configuration.value = ''
  copyState.value = '正在读取本机路径…'
  const text = await window.electronAPI.externalConfiguration(client).catch(() => '')
  if (id !== configRequest) return
  configuration.value = text
  copyState.value = text ? '' : '配置读取失败，请检查桌面安装文件。'
}
async function copyConfig() {
  try {
    await navigator.clipboard.writeText(configuration.value)
    copyState.value = '已复制配置'
  } catch { copyState.value = '请选中上方文字手动复制。' }
}

const tabs = [
  { id: 'overview', icon: 'home', label: '总览' },
  { id: 'project', icon: 'folder', label: '项目' },
  { id: 'player', icon: 'team', label: '选手' },
  { id: 'organization', icon: 'building', label: '机构' },
  { id: 'finance', icon: 'finance', label: '财务' },
  { id: 'archive', icon: 'archive', label: '归档' },
  { id: 'other', icon: 'parcel', label: '更多' }
]

const modules = [
  { name: '项目管理', icon: 'folder', desc: '创建和跟踪项目，管理项目资料', tab: 'project' },
  { name: '选手管理', icon: 'team', desc: '选手信息、资料检测、批量导入', tab: 'player' },
  { name: '机构管理', icon: 'building', desc: '合作机构信息与项目关联', tab: 'organization' },
  { name: '财务管理', icon: 'finance', desc: '收支记录、统计图表、导出报表', tab: 'finance' },
  { name: '归档管理', icon: 'archive', desc: '批量上传、分类浏览、搜索定位', tab: 'archive' },
  { name: '更多模块', icon: 'parcel', desc: '业务资料库、物料清单、素材库、检查清单等', tab: 'other' }
]
</script>

<style scoped>
.guide-nav-icon {
  font-size: 15px;
}

.guide-nav-label {
  font-weight: 500;
}

.guide-body {
  min-height: 400px;
}

.overview-hero {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 28px 32px;
  background: linear-gradient(135deg, var(--accent-light) 0%, var(--surface) 100%);
  border-radius: 12px;
  margin-bottom: 24px;
}

.overview-hero-icon {
  font-size: 48px;
  flex-shrink: 0;
}

.overview-hero-text h3 {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 6px;
}

.overview-hero-text p {
  font-size: 14px;
  color: var(--text-secondary);
  margin: 0;
  line-height: 1.6;
}

.module-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
  margin-bottom: 28px;
}

.module-card {
  text-align:left; font:inherit; color:inherit;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  background: var(--surface);
  border: 1px solid var(--border-light);
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.15s;
}

.module-card:hover {
  border-color: var(--accent);
  box-shadow: var(--shadow-sm);
  transform: translateY(-1px);
}

.module-icon, .section-icon { background:var(--accent-light); color:var(--accent); }
.module-icon {
  width: 42px;
  height: 42px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
}

.module-info {
  flex: 1;
  min-width: 0;
}

.module-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 2px;
}

.module-desc {
  font-size: 12px;
  color: var(--text-secondary);
}

.module-arrow {
  color: var(--text-tertiary);
  font-size: 14px;
  flex-shrink: 0;
}

.module-card:hover .module-arrow {
  color: var(--accent);
}

.quick-start {
  background: var(--surface);
  border: 1px solid var(--border-light);
  border-radius: 12px;
  padding: 24px;
}

.connector { margin-bottom: 18px; }
.connector summary { cursor: pointer; font-weight: 600; }
.connector div { display: flex; gap: 10px; flex-wrap: wrap; margin: 12px 0; }
.connector textarea { display: block; width: 100%; color: var(--text-primary); background: var(--bg-secondary); border: 1px solid var(--border); margin-bottom: 8px; padding: 10px; }
.connector span { margin-left: 8px; font-size: 13px; }

.quick-start h3 {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 20px;
}

.quick-start p {
  margin: 14px 0 0;
  line-height: 1.7;
  color: var(--text-secondary);
}

.steps-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
}

.step-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  min-width: 100px;
}

.step-num {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--text-inverse);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 700;
}

.step-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.step-detail {
  font-size: 12px;
  color: var(--text-secondary);
  text-align: center;
}

.step-arrow {
  color: var(--text-tertiary);
  font-size: 18px;
  margin-bottom: 30px;
}

.section-header {
  display: flex;
  align-items: center;
  /* 必须显式声明：全局 style.css 的 .section-header 是 space-between，
     本组件 scoped 规则若不覆盖，图标与标题会被拉到两端。这里要让标题紧贴图标靠左。 */
  justify-content: flex-start;
  gap: 12px;
  margin-bottom: 20px;
}

.section-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
}

.section-header h3 {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}

.feature-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
  margin-bottom: 24px;
}

.feature-card {
  padding: 18px 20px;
  background: var(--surface);
  border: 1px solid var(--border-light);
  border-radius: 10px;
  transition: all 0.15s;
}

.feature-card:hover {
  border-color: var(--accent);
  box-shadow: var(--shadow-sm);
}

.feature-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}

.feature-desc {
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin-bottom: 10px;
}

.feature-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 12px;
  background: var(--bg-tertiary);
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.feature-tip.highlight {
  background: var(--accent-light, #eff6ff);
  color: var(--accent);
}

.tip-icon {
  flex-shrink: 0;
  font-size: 13px;
}

.workflow {
  background: var(--surface);
  border: 1px solid var(--border-light);
  border-radius: 10px;
  padding: 20px 24px;
}

.workflow h4 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 16px;
}

.workflow-steps {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.wf-step {
  display: flex;
  gap: 14px;
  position: relative;
  padding-bottom: 20px;
}

.wf-step:last-child {
  padding-bottom: 0;
}

.wf-step-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
  margin-top: 4px;
  position: relative;
}

.wf-step:not(:last-child) .wf-step-dot::after {
  content: '';
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  width: 2px;
  height: calc(100% + 8px);
  background: var(--border);
}

.wf-step-content {
  flex: 1;
}

.wf-step-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 2px;
}

.wf-step-desc {
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.5;
}
</style>

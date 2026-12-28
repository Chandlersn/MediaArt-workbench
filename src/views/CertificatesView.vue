<template>
  <div
    class="certificates-page desk-page"
    :class="{ 'is-dragging': isFileDragOver }"
    @dragenter.prevent="onPageDragEnter"
    @dragover.prevent="onPageDragOver"
    @dragleave.prevent="onPageDragLeave"
    @drop.prevent="onPageDrop"
  >
    <div v-if="isFileDragOver" class="page-drop-mask">松开鼠标即可导入台账（支持 .xlsx / .xls）</div>
    <PageHeader title="证书管理">
      <template #actions>
        <button class="btn-secondary" :disabled="!!quickDraft || saving"
          @click="router.push({ path: '/delivery', query: { sessionId: activeSessionId || undefined, projectId: activeSessionId && ctxProjectId || undefined } })"><WorkspaceIcon name="parcel" :size="16" />证书交付</button>
        <CertificateActions :selected="selectedCount" :filtered="filtered.length" :total="visibleCertificates.length"
          :press-ready="pressReady" @handoff="handoff = true"
          :disabled="!!quickDraft || saving" :print-busy="openingPrint || printing"
          @sync="toggleSync" @import="triggerFile" @rules="showRules = !showRules"
          @templates="router.push('/templates')" @history="router.push('/print')" @print="openPrint"
          @bulk-edit="openBulkEdit" @bulk-delete="bulkDelete"
          @export-filtered="exportLedger(filtered, '导出当前筛选结果')" @export-batch="exportLedger(visibleCertificates, '导出当前整个批次')" />
        <input ref="fileInput" type="file" accept=".xlsx,.xls" style="display: none" @change="onFileChange" />
      </template>
    </PageHeader>

    <PrintPressHandoff v-if="handoff" :key="activeSessionId" :session-id="activeSessionId"
      :title="sessions.find(s => s.id === activeSessionId)?.name || '证书'"
      :filtered="filtered" :selected="selectedList" :ready="pressReady" @close="handoff = false" />

    <!-- 字段完整度概览：空值在维护数据时就可见（只提示不拦截，补全后打印更完整） -->
    <div v-if="incompleteFields.length" class="completeness-bar">
      <span class="bar-label">字段完整度：</span>
      <span
        v-for="f in incompleteFields"
        :key="f.column"
        class="comp-item"
        :title="`${f.label} 还有 ${f.missing} 份未填（共 ${f.total} 份）`"
      >{{ f.label }} {{ f.total - f.missing }}/{{ f.total }}</span>
      <span class="bar-hint">— 补全后批量打印不会留空</span>
    </div>

    <!-- 自动关联：从已有选手/机构数据生成证书 -->
    <div v-if="showSync" class="panel" :inert="!!quickDraft">
      <div class="panel-title">从选手与机构数据自动生成证书（自动关联）</div>
      <div class="panel-desc">
        选择赛事项目与赛事阶段后，系统会读取已录入的「选手」「机构」数据，为每位选手自动建立一张证书，
        自动带出姓名、选送机构、组别；赛事阶段、奖项、作品名称等可在下方明细中补填。
        可选择项目阶段或临时输入证书阶段。名称含「国赛」或「全国展演」时用国赛编号模板，其余用省赛模板。
        已关联同一选手、同一赛事阶段的证书<b>只刷新身份字段</b>，保留原批次与手工填写内容；
        只有新增证书才建立新批次，再次同步已有选手不会产生空批次。
      </div>
      <div class="panel-actions">
        <label class="field">
          赛事项目
          <CustomSelect aria-label="同步项目" v-model="syncProjectId" :disabled="syncing" style="width: 260px">
            <option value="">（不限项目，按全部选手）</option>
            <option v-for="p in projectOptions" :key="p.id" :value="p.id">{{ p.name }}</option>
          </CustomSelect>
        </label>
        <label class="field">
          赛事阶段
          <CertificateStageSelect label="同步阶段" v-model="syncRound" :names="certificateStages(syncProjectId)"
            :disabled="syncing" style="width: 180px" />
        </label>
        <label class="field" v-if="!loadingRoster">
          <input v-model="matchStage" type="checkbox" :disabled="syncing">仅同步当前阶段与证书阶段相同的选手
        </label>
        <button class="btn-primary" :disabled="syncing || loadingRoster" @click="runSync">
          {{ syncing ? '同步中…' : loadingRoster ? '正在加载名单…' : '开始同步' }}
        </button>
        <span v-if="!loadingRoster" class="muted">本次同步 {{ syncCount }} 人，选手库共 {{ playerCount }} 人</span>
      </div>
    </div>

    <!-- 编号规则：可配置编号模板（变量化），换项目/换赛事阶段均可复用 -->
    <div v-if="showRules" class="panel" :inert="!!quickDraft">
      <div class="panel-title">证书编号规则（可复用模板）</div>
      <div class="panel-desc">
        用占位变量编排编号格式，导入或同步时按模板自动生成。可用变量：
        <code>{province}</code> 省份、<code>{code}</code> 编号前缀、<code>{year}</code> 年份、
        <code>{seq}</code> 序号、<code>{seq:N}</code> 补零到 N 位（如 <code>{seq:4}</code>）。
        省赛与国赛分别配置；下方默认值决定生成时的省份/前缀/年份。
      </div>
      <div class="rules-grid">
        <label class="field col">
          省赛模板
          <input v-model="tplProvince" class="form-input mono" placeholder="【{province}】{code}{year}{seq:4}" />
        </label>
        <label class="field col">
          国赛模板
          <input v-model="tplNational" class="form-input mono" placeholder="Q{seq}" />
        </label>
        <label class="field">
          默认省份
          <input v-model="defProvince" class="form-input" style="width:90px" placeholder="川" />
        </label>
        <label class="field">
          默认编号前缀
          <input v-model="defCode" class="form-input mono" style="width:150px" placeholder="CNRCSOV" />
        </label>
        <label class="field">
          默认年份
          <input v-model.number="defYear" type="number" class="form-input" style="width:100px" />
        </label>
      </div>
      <div class="rules-preview">
        <span class="muted">预览：</span>
        <span class="pill mono">省赛 {{ previewProvince }}</span>
        <span class="pill mono">国赛 {{ previewNational }}</span>
      </div>
      <div class="panel-actions">
        <button class="btn-primary" :disabled="savingRules" @click="saveRules">
          {{ savingRules ? '保存中…' : '保存规则' }}
        </button>
        <span class="warn-text">保存后立即生效，并随数据持久化；切换项目时直接改这里即可复用。</span>
      </div>
    </div>

    <!-- 导入预览 -->
    <div v-if="preview" class="panel" :inert="!!quickDraft">
      <div class="panel-head">
        <div>
          <strong>导入预览：{{ preview.fileName }}</strong>
          <span class="muted">（{{ preview.orgSheets }} 个机构分表，提取 {{ preview.raw }} 行）</span>
        </div>
        <button class="btn-text" @click="cancelImport">收起</button>
      </div>
      <div class="preview-stats">
        <div class="stat"><span class="num">{{ preview.unique }}</span><span class="lbl">去重后证书数</span></div>
        <div class="stat"><span class="num">{{ preview.dup }}</span><span class="lbl">重复编号（将被合并）</span></div>
        <div class="stat"><span class="num">{{ preview.missingWorkName }}</span><span class="lbl">缺作品名</span></div>
      </div>
      <div class="preview-dist">
        <div class="dist-block">
          <div class="dist-title">按奖项</div>
          <span v-for="(c, k) in preview.byAward" :key="k" class="pill">{{ k }}：{{ c }}</span>
        </div>
        <div class="dist-block">
          <div class="dist-title">按赛事阶段</div>
          <span v-for="(c, k) in preview.byRound" :key="k" class="pill">{{ k }}：{{ c }}</span>
        </div>
      </div>
      <div class="panel-actions">
        <label class="field">
          归属项目
          <CustomSelect aria-label="归属项目" v-model="importProjectId" :disabled="importing" style="width: 260px">
            <option value="">（未选择，仅作独立证书）</option>
            <option v-for="p in projectOptions" :key="p.id" :value="p.id">{{ p.name }}</option>
          </CustomSelect>
        </label>
        <button class="btn-primary" :disabled="importing" @click="confirmImport">
          {{ importing ? '导入中…' : '确认导入' }}
        </button>
        <span class="warn-text">导入按证书编号合并覆盖；重复编号只保留最后一条</span>
      </div>
    </div>

    <!-- 统计卡片 -->
    <div v-if="stats.total > 0" class="stat-cards desk-metrics">
      <DeskMetric class="stat-card" icon="award" label="证书总数" :value="stats.total" />
      <DeskMetric class="stat-card" icon="parcel" label="已打包" :value="stats.packed" />
      <DeskMetric class="stat-card" icon="clock" label="未打包" :value="stats.unpacked" />
      <DeskMetric class="stat-card" icon="edit" label="缺作品名" :value="stats.missingWorkName" />
    </div>

    <!-- 导入或同步新增证书形成批次；切换批次仅改变本标签页的查看范围 -->
    <div v-if="sessions.length > 0" class="session-bar">
      <span class="session-label">证书批次</span>
      <div class="session-chips">
        <div v-for="s in sessions" :key="s.id" class="session-chip" :class="{ active: s.id === activeSessionId }">
          <button class="session-switch" :aria-pressed="s.id === activeSessionId"
            :disabled="!!quickDraft" @click="switchSession(s.id)">
            <span class="session-name">{{ s.name }}</span>
            <span class="session-count">{{ s.count }}</span>
          </button>
          <button type="button" class="session-del" :disabled="!!quickDraft || saving"
            :aria-label="'删除批次 ' + s.name"
            :title="s.id === 'legacy-import' ? '删除将抹除全部历史导入数据' : '删除该批次（仅抹除本批）'"
            @click="removeSession(s)">
            <WorkspaceIcon name="close" :size="14" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="eventSource?.projectId && eventSource?.stage" class="event-origin">
      <RouterLink :to="{ path: '/events', query: { project: eventSource.projectId, stage: eventSource.stage, tab: 'awards' } }">
        返回{{ eventSource.stage }}评奖名单
      </RouterLink>
      <span>来自赛事现场，{{ eventSource.awardPolicy?.mode === 'score' ? '按分数' : '按组内名次' }}评奖</span>
    </div>

    <!-- 来源上下文：从机构 / 项目详情页的「关联证书」跳转带入 -->
    <div v-if="ctxActive" class="ctx-bar">
      <span class="ctx-label">已限定来源：{{ ctxLabel }}{{ reportIssue === 'org' ? ' · 缺收件机构（不含退赛）' : reportIssue === 'work' ? ' · 缺作品名（不含退赛）' : '' }}</span>
      <button class="btn-text" :disabled="!!quickDraft" @click="clearContext">清除筛选</button>
    </div>

    <!-- 筛选栏 -->
    <div v-if="visibleCertificates.length > 0" class="filter-bar">
      <CustomSelect aria-label="筛选奖项" v-model="filterAward" :disabled="!!quickDraft" style="width:150px">
        <option value="">全部奖项</option>
        <option v-for="a in awardOptions" :key="a" :value="a">{{ a }}</option>
      </CustomSelect>
      <CustomSelect aria-label="筛选阶段" v-model="filterRound" :disabled="!!quickDraft" style="width:150px">
        <option value="">全部阶段</option>
        <option v-for="r in roundOptions" :key="r" :value="r">{{ r }}</option>
      </CustomSelect>
      <CustomSelect aria-label="筛选打包状态" v-model="filterPacked" :disabled="!!quickDraft" style="width:150px">
        <option value="">全部打包状态</option>
        <option value="已打包">已打包</option>
        <option value="未打包">未打包</option>
        <option value="待核对">待核对</option>
      </CustomSelect>
      <button class="btn-secondary btn-sm" :disabled="!!quickDraft" :aria-pressed="ctxMissing" :class="{ active: ctxMissing }" @click="ctxMissing = !ctxMissing">
        仅缺作品名
      </button>
      <input v-model="keyword" :disabled="!!quickDraft" class="form-input" @keydown.esc="keyword = ''" placeholder="搜索姓名 / 机构 / 作品 / 证书号" style="flex:1; min-width:180px;" />
    </div>

    <div v-if="visibleCertificates.length" class="ledger-view">
      <button v-if="stats.total && !chartFailed" class="btn-text chart-toggle" :aria-expanded="showCharts" @click="showCharts = !showCharts">
        <WorkspaceIcon name="chart" :size="16" />{{ showCharts ? '收起统计图' : '展开统计图' }}
      </button>
      <button v-if="filterAward || filterRound || filterPacked || keyword || ctxMissing" class="btn-text"
        :disabled="!!quickDraft" @click="resetFilters">重置筛选</button>
    </div>
    <!-- 图表 -->
    <p v-if="stats.total && chartFailed" class="muted" role="status">统计图加载失败，仍可查看和编辑证书明细。</p>
    <div v-if="stats.total > 0" v-show="!chartFailed && showCharts" class="charts">
      <div class="chart-card">
        <div class="chart-title">奖项分布</div>
        <div class="chart-plot"><canvas ref="awardChart"></canvas></div>
      </div>
      <div class="chart-card">
        <div class="chart-title">按机构 TOP 10</div>
        <div class="chart-plot"><canvas ref="orgChart"></canvas></div>
      </div>
    </div>

    <!-- 明细表 -->
    <div v-if="filtered.length" class="ledger-toolbar">
      <span>当前 {{ filtered.length }} 份<span v-if="selectedCount"> · 已选 {{ selectedCount }} 份</span></span>
      <span v-if="canEditCertificates" class="muted">{{ quickDraft ? 'Enter 保存并填写下一条 · Esc 取消当前修改' : '点击作品名称或指导老师可快速补录' }}</span>
    </div>
    <div v-if="filtered.length > 0" ref="quickTable" class="cert-table-wrap" tabindex="0" role="region" aria-label="证书明细">
      <table class="cert-table">
        <thead>
          <tr>
            <th class="sel-col"><input type="checkbox" :checked="allPagedSelected" title="全选本页" @change="toggleSelectPage" /></th>
            <th>证书编号</th>
            <th>选手姓名</th>
            <th>组别</th>
            <th>奖项</th>
            <th>赛事阶段</th>
            <th>作品名称</th>
            <th>指导老师</th>
            <th>选送机构</th>
            <th>收件机构</th>
            <th>打包</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in pagedRows" :key="certKey(c)">
            <td class="sel-col"><input type="checkbox" :aria-label="'选择证书 ' + c.certNumber" :checked="selectedKeys.has(certKey(c))" @change="toggleSelect(c)" /></td>
            <td class="mono">{{ c.certNumber }}</td>
            <td>{{ c.playerName }}</td>
            <td>{{ c.groupName }}</td>
            <td><span :class="['badge', awardClass(c.award)]">{{ c.award || '待填' }}</span></td>
            <td>{{ c.certRound }}</td>
            <td v-for="field in quickFields" :key="field.column" class="quick-cell" :class="{ 'cell-warn': !c[field.column] }">
              <div v-if="isQuickEditing(c, field.column)" class="quick-editor">
                <input v-model="quickDraft.value" class="form-input quick-input" :aria-label="`${c.playerName}的${field.label}`" :disabled="quickBusy"
                  @keydown.enter="!$event.isComposing && saveQuickEdit(true)" @keydown.esc.prevent="cancelQuickEdit" />
                <div class="quick-controls">
                  <button class="btn-text" :disabled="quickBusy" @click="saveQuickEdit(false)">{{ quickBusy ? '保存中…' : '保存' }}</button>
                  <button class="btn-text" :disabled="quickBusy" @click="cancelQuickEdit">取消</button>
                </div>
                <span v-if="quickError" class="quick-error" role="alert">{{ quickError }}</span>
              </div>
              <button v-else-if="canEditCertificates" class="quick-value" :disabled="!!quickDraft || saving"
                :aria-label="`填写${c.playerName}的${field.label}`" @click="beginQuickEdit(c, field.column)">{{ c[field.column] || '点击补录' }} <span aria-hidden="true">✎</span></button>
              <span v-else>{{ c[field.column] || '待补录' }}</span>
            </td>
            <td>{{ c.orgName }}</td>
            <td>{{ c.receivingOrg || c.orgName }}</td>
            <td>
              <CustomSelect :aria-label="c.certNumber + ' 打包状态'" :model-value="c.packed" :disabled="!!quickDraft || !canEditCertificates" style="width:110px" @update:model-value="setPacked(c, $event)">
                <option value="已打包">已打包</option>
                <option value="未打包">未打包</option>
                <option value="待核对">待核对</option>
              </CustomSelect>
            </td>
            <td>
              <div class="row-actions">
                <span
                  v-if="printHist(c)"
                  class="print-hist"
                  :title="`最近打印：${printHist(c).last}（${printHist(c).title}）`"
                >打印 {{ printHist(c).count }} 次</span>
                <span
                  v-if="legacyPrintHist(c)"
                  class="print-hist"
                  :title="`历史记录未保存批次；最近打印：${legacyPrintHist(c).last}（${legacyPrintHist(c).title}）`"
                >历史 {{ legacyPrintHist(c).count }} 次（批次未记录）</span>
                <button class="btn-text" :disabled="!canEditCertificates || saving || !!quickDraft" @click="openEdit(c)">填写</button>
                <span class="row-sep"></span>
                <button class="btn-text danger" :disabled="!!quickDraft" @click="removeCert(c)">删除</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div class="table-foot" :inert="!!quickDraft">
        <Pagination
          :total-items="filtered.length"
          :page-size="pageSize"
          :current-page="currentPage"
          @page-change="currentPage = $event"
          @page-size-change="onPageSizeChange"
        />
      </div>
    </div>

    <div v-if="certificates.length === 0" class="empty-state">
      暂无证书数据。可点击上方「导入台账」导入既有 Excel，或用「从选手同步」由系统中已录入的选手自动生成。
    </div>
    <div v-else-if="visibleCertificates.length === 0" class="empty-state">
      当前批次暂无证书。可在上方「证书批次」中切换到其他批次，或导入新的台账 / 从选手同步。
    </div>
    <div v-else-if="filtered.length === 0" class="empty-state">当前筛选下暂无证书，可调整筛选条件继续查看。</div>

    <!-- 批量打印弹窗 -->
    <div v-if="showPrint" class="drawer-mask" @click.self="closePrint">
      <div class="print-modal" role="dialog" aria-modal="true" aria-label="批量打印证书">
        <div class="drawer-head">
          <strong>批量打印证书（已选 {{ printReferences.length }} 份）</strong>
          <button class="btn-text" :disabled="printing || saving" @click="closePrint">关闭</button>
        </div>
        <div class="print-workspace">
        <div class="drawer-body print-settings">
          <div v-if="printTemplates.length === 0" class="muted">
            还没有打印模板。请先到左侧导航「模板管理」上传底图、勾选字段创建模板。
          </div>
          <template v-else>
            <div class="drawer-row">
              <span class="drawer-label">打印模板</span>
              <CustomSelect aria-label="打印模板" v-model="printTplId" :disabled="printing || saving" style="width: 100%">
                <option v-for="t in printTemplates" :key="t.id" :value="t.id">
                  {{ t.name }}（{{ (t.fields || []).length }} 个字段）
                </option>
              </CustomSelect>
            </div>
            <div class="drawer-row">
              <span class="drawer-label">已选证书</span>
              <div class="print-sel-list">
                <span v-for="c in printRecords.slice(0, 20)" :key="certKey(c)" class="pill mono">{{ c.certNumber }} {{ c.playerName }}</span>
                <span v-if="printReferences.length > 20" class="muted">…等 {{ printReferences.length }} 份</span>
              </div>
            </div>
            <section class="print-preflight" aria-live="polite" :aria-busy="checkingPrint">
              <div class="print-preflight-head">
                <strong>打印前检查</strong>
                <button class="btn-text" :disabled="checkingPrint || printing || saving" @click="checkPrint">重新检查</button>
              </div>
              <p v-if="checkingPrint" class="muted">正在检查本次 {{ printReferences.length }} 份证书…</p>
              <p v-else-if="printCheckError" class="print-check-error">检查失败：{{ printCheckError }}。请重新检查后再生成。</p>
              <template v-else-if="printCheck">
                <p v-if="!printIssueCount" class="print-check-ok">检查通过，未发现打印字段问题。</p>
                <p v-else class="muted">
                  本次发现 {{ printIssueCount }} 项问题。
                  {{ printCheck.canGenerate ? '可去填写修正；若确认保留，可选择“仍要生成并打印”。' : '模板存在错误，请修正或更换模板后重新检查。' }}
                </p>
                <div v-for="(issue, index) in printCheck.issues" :key="index" class="print-issue" :class="{ 'print-issue-error': issue.severity === 'error' }">
                  <div class="print-issue-detail">
                    <strong>{{ issue.reference ? `${issue.reference.certNumber} ${issue.playerName || ''}` : '打印模板' }} · {{ issue.label || '版面' }}</strong>
                    <span>{{ issue.message }}</span>
                    <span v-if="issue.value !== null && issue.value !== undefined && String(issue.value).trim()" class="muted">当前值：{{ issue.value }}</span>
                  </div>
                  <button v-if="canFillPrintIssue(issue)" class="btn-secondary btn-sm" :disabled="!canEditCertificates || saving || printing || checkingPrint" @click="fillPrintIssue(issue)">去填写</button>
                </div>
                <p v-if="printCheck.truncated" class="muted">仅显示前 {{ printCheck.issues.length }} 项，其他问题尚未展开；修正后请重新检查。</p>
                <p v-if="printIssueCount && !canEditCertificates" class="muted">当前账户可查看检查结果；补录需要证书修改权限。</p>
              </template>
              <p v-else class="muted">等待检查。</p>
              <p v-if="printAttemptError" class="print-check-error">{{ printAttemptError }}</p>
            </section>
            <div v-if="printWarnings.length" class="print-warn">
              <div class="side-title">部分字段取值为空，请确认：</div>
              <div v-for="w in printWarnings" :key="w.column" class="muted">
                {{ w.label }}：{{ w.count }} 份为空
              </div>
            </div>
            <div class="muted">生成后自动打开打印预览窗口，请在打印对话框中选择「缩放 100%」并关闭页眉页脚。</div>
          </template>
        </div>
        <CertificatePrintPreview :template-id="printTplId" :references="printReferences" :check="printCheck" :disabled="printing || checkingPrint"
          @ready="onPrintPreviewReady" @recheck="checkPrint" />
        </div>
        <div class="drawer-foot print-footer">
          <span class="muted">本次 {{ printReferences.length }} 份 · 确认预览后生成打印件</span>
          <button class="btn-primary" :disabled="printing || saving || checkingPrint || !printReady || printPreviewToken !== printCheck?.validationToken" @click="runPrint">
            {{ printing ? '生成中…' : checkingPrint ? '检查中…' : printIssueCount && printCheck?.canGenerate ? '仍要生成并打印' : '生成并打印' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 填写抽屉 -->
    <div v-if="editing" class="drawer-mask" @click.self="closeEdit">
      <div ref="editDrawer" class="drawer">
        <div class="drawer-head">
          <strong>填写证书信息</strong>
          <button class="btn-text" :disabled="saving" :title="editFromPrint ? '取消补录并返回打印检查' : '收起填写窗口'" @click="closeEdit">收起</button>
        </div>
        <div class="drawer-body">
          <div class="drawer-row">
            <span class="drawer-label">证书编号</span>
            <span class="mono">{{ editing.certNumber }}</span>
          </div>
          <div class="drawer-row">
            <span class="drawer-label">选手姓名</span>
            <input v-model="editing.playerName" data-cert-field="playerName" aria-label="选手姓名" :disabled="saving || !canEditCertificates" class="form-input" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">赛事阶段</span>
            <CertificateStageSelect v-model="editing.certRound" :names="certificateStages(editing.projectId)"
              data-cert-field="certRound" label="赛事阶段" :disabled="saving || !canEditCertificates" style="width:100%" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">组别</span>
            <input v-model="editing.groupName" data-cert-field="groupName" aria-label="组别" :disabled="saving || !canEditCertificates" class="form-input" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">奖项</span>
            <CustomSelect v-model="editing.award" data-cert-field="award" aria-label="奖项" :disabled="saving || !canEditCertificates" style="width:100%">
              <option value="">（待定）</option>
              <option v-for="a in awardOptionsAll" :key="a" :value="a">{{ a }}</option>
            </CustomSelect>
          </div>
          <div class="drawer-row">
            <span class="drawer-label">作品名称</span>
            <input v-model="editing.workName" data-cert-field="workName" aria-label="作品名称" :disabled="saving || !canEditCertificates" class="form-input" placeholder="必填，用于证书印制" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">指导老师</span>
            <input v-model="editing.instructor" data-cert-field="instructor" aria-label="指导老师" :disabled="saving || !canEditCertificates" class="form-input" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">语种</span>
            <input v-model="editing.language" data-cert-field="language" aria-label="语种" :disabled="saving || !canEditCertificates" class="form-input" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">晋级情况</span>
            <input v-model="editing.promotion" data-cert-field="promotion" aria-label="晋级情况" :disabled="saving || !canEditCertificates" class="form-input" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">选送机构（校区）</span>
            <input v-model="editing.orgName" data-cert-field="orgName" aria-label="选送机构（校区）" :disabled="saving || !canEditCertificates" class="form-input" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">收件机构</span>
            <input v-model="editing.receivingOrg" data-cert-field="receivingOrg" aria-label="收件机构" :disabled="saving || !canEditCertificates" class="form-input" placeholder="决定导出时分到哪张表" />
          </div>
          <div class="drawer-row">
            <span class="drawer-label">打包状态</span>
            <CustomSelect v-model="editing.packed" data-cert-field="packed" aria-label="打包状态" :disabled="saving || !canEditCertificates" style="width:100%">
              <option value="已打包">已打包</option>
              <option value="未打包">未打包</option>
              <option value="待核对">待核对</option>
            </CustomSelect>
          </div>
        </div>
        <div class="drawer-foot">
          <button class="btn-primary" :disabled="saving || !canEditCertificates" @click="saveEdit">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 批量修改弹窗：把同一个值写入所有勾选的证书 -->
    <div v-if="showBulkEdit" class="bulk-mask" @click.self="showBulkEdit = false">
      <div class="bulk-dialog" role="dialog" aria-modal="true" aria-label="批量修改证书">
        <header class="bulk-head">
          <strong>批量修改证书（已选 {{ selectedCount }} 份）</strong>
          <button class="bulk-x" aria-label="关闭" @click="showBulkEdit = false">×</button>
        </header>
        <div class="bulk-body">
          <div class="bulk-row">
            <span class="drawer-label">字段</span>
            <CustomSelect aria-label="批量修改字段" v-model="bulkEditField" style="width: 160px">
              <option v-for="f in BULK_EDITABLE_FIELDS" :key="f.key" :value="f.key">{{ f.label }}</option>
            </CustomSelect>
          </div>
          <div class="bulk-row">
            <span class="drawer-label">新值</span>
            <input
              v-model="bulkEditValue"
              class="bulk-input"
              :placeholder="`新的${bulkEditFieldLabel}（留空表示清空该字段）`"
              @keyup.enter="applyBulkEdit"
            />
          </div>
          <p class="bulk-hint">只影响当前批次里勾中的 {{ selectedCount }} 份，未勾选的不动。</p>
        </div>
        <footer class="bulk-foot">
          <button class="btn-secondary" @click="showBulkEdit = false">取消</button>
          <button class="btn-primary" :disabled="bulkEditBusy" @click="applyBulkEdit">
            {{ bulkEditBusy ? '应用中…' : `应用到 ${selectedCount} 份` }}
          </button>
        </footer>
      </div>
    </div>
  </div>
</template>

<script setup>
import { chartPalette, useChartTheme, applyChartTheme } from '../composables/useChartTheme.js'
import DeskMetric from '../components/DeskMetric.vue'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { ref, computed, onMounted, onActivated, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useToast } from '../composables/useToast'
import { useConfirmDialog } from '../composables/useConfirmDialog'
import { useCertificateStore } from '../stores/certificate'
import { useProjectStore } from '../stores/project'
import { useOrganizationStore } from '../stores/organization'
import { usePlayerStore } from '../stores/player'
import { useUserStore } from '../stores/user'
import { useCertificatePrintWorkflow } from '../composables/useCertificatePrintWorkflow.js'
import { useCertificatePrintHistory } from '../composables/useCertificatePrintHistory.js'
import { useCertificateQuickEdit } from '../composables/useCertificateQuickEdit'
import PrintPressHandoff from '../components/PrintPressHandoff.vue'
import CertificateActions from '../components/CertificateActions.vue'
import CertificatePrintPreview from '../components/CertificatePrintPreview.vue'
import { useCertificateLedger, useCertificateSelection } from '../composables/useCertificateLedger.js'
import { useCertificateIntake } from '../composables/useCertificateIntake.js'
import CertificateStageSelect from '../components/CertificateStageSelect.vue'
import { stagesFor, withHistory } from '../utils/stages.js'
import { validatePrint, generatePrint, archivePrint, openHtmlWindow, fetchPrintLogs, fetchFieldCatalog } from '../services/print'
import * as dataService from '../services/dataService'
import CustomSelect from '../components/CustomSelect.vue'
import Pagination from '../components/Pagination.vue'

const { success, error: toastError, warning } = useToast()
const { confirm } = useConfirmDialog()
const certStore = useCertificateStore()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()
const playerStore = usePlayerStore()
const userStore = useUserStore()
const canEditCertificates = computed(() => userStore.can('projects', 'edit'))

const certificates = computed(() => certStore.certificates)
const visibleCertificates = computed(() => certStore.visibleCertificates)
const sessions = computed(() => certStore.sessions)
const activeSessionId = computed(() => certStore.activeSessionId)
const handoff = ref(false)
const pressReady = ref(false)
const detectPrintPress = async () => {
  try {
    pressReady.value = !!(await window.electronAPI?.printPressStatus?.())?.available
  } catch { pressReady.value = false }
}
const eventSource = computed(() => {
  const meta = certStore.certSettings?.sessionMeta?.[activeSessionId.value]
  return meta?.kind === 'event' ? meta : null
})
const showRules = ref(false)
const projectOptions = computed(() => (projectStore.projects || []).map(p => ({ id: p.id, name: p.name })))
const commonStages = ref([])
function certificateStages(projectId) {
  const project = projectStore.getProjectById(projectId)
  return withHistory(stagesFor(project, commonStages.value), [
    ...(!projectId ? projectStore.projects.flatMap(p => p.stageNames || []) : []),
    ...roundOptions.value
  ])
}
const {
  fileInput, preview, importing, syncing, importProjectId, showSync, syncProjectId, syncRound, playerCount, matchStage, syncCount,
  triggerFile, cancelImport, onFileChange, isFileDragOver, onPageDragEnter, onPageDragOver, onPageDragLeave,
  onPageDrop, loadingRoster, confirmImport, toggleSync, runSync, exportLedger
} = useCertificateIntake({
  certStore, playerStore, orgStore, projectOptions, isLoaded: dataService.isLoaded, confirm, toastError, warning, success
})
onBeforeUnmount(cancelImport)

// 编号规则编辑（绑定到 certSettings 的模板与默认值）
const tplProvince = ref('')
const tplNational = ref('')
const defProvince = ref('')
const defCode = ref('')
const defYear = ref(new Date().getFullYear())
const savingRules = ref(false)

const previewProvince = computed(() => {
  try { return certStore.formatCertNumber('省级展演', 1, { province: defProvince.value || '川', code: defCode.value || 'CNRCSOV', year: defYear.value || new Date().getFullYear() }) } catch (e) { return '（模板无效）' }
})
const previewNational = computed(() => {
  try { return certStore.formatCertNumber('全国展演', 1, { province: defProvince.value || '川', code: defCode.value || 'CNRCSOV', year: defYear.value || new Date().getFullYear() }) } catch (e) { return '（模板无效）' }
})

const route = useRoute()
const router = useRouter()
const {
  filterAward, filterRound, filterPacked, keyword, ctxProjectId, ctxMissing, ctxActive, ctxLabel, reportIssue,
  awardOptions, roundOptions, awardOptionsAll, currentPage, pageSize, pagedRows,
  onPageSizeChange, setQuery, clearScope, candidates, filtered
} = useCertificateLedger({ visibleCertificates, activeSessionId, projectOptions })
const {
  certKey, selectedKeys, selectedCount, selectedList, toggleSelect, toggleSelectPage, allPagedSelected
} = useCertificateSelection(visibleCertificates, pagedRows)
const showCharts = ref(true)
function resetFilters() {
  filterAward.value = filterRound.value = filterPacked.value = keyword.value = ''
  ctxMissing.value = false
}

const stats = computed(() => certStore.getCertStats({}, candidates.value))

const applyRouteQuery = async () => {
  if (route.path !== '/certificates') { handoff.value = false; return }
  const q = route.query || {}
  setQuery(q)
  if (q.sessionId && certStore.loaded && q.sessionId !== activeSessionId.value) {
    await switchSession(String(q.sessionId))
  }
  if (route.query !== q) return
  currentPage.value = 1
  if (q.handoff === '1' && q.sessionId && certStore.loaded && q.sessionId === activeSessionId.value && !quickDraft.value) {
    selectedKeys.value = new Set()
    handoff.value = true
    const query = { ...q }
    delete query.handoff
    router.replace({ path: '/certificates', query })
  }
}

const clearContext = () => {
  clearScope()
  // 同时清掉地址栏参数，避免刷新又回到筛选态
  if (Object.keys(route.query || {}).length) router.replace({ path: '/certificates' })
}

const awardChart = ref(null)
const orgChart = ref(null)
const chartInstances = { award: null, org: null }
const chartFailed = ref(false)

const quickFields = [{ column: 'workName', label: '作品名称' }, { column: 'instructor', label: '指导老师' }]
const quickTable = ref(null)
const { draft: quickDraft, busy: quickBusy, error: quickError, begin: beginQuick, cancel: cancelQuickEdit, save: commitQuickEdit, indexIn: quickIndexIn } = useCertificateQuickEdit({
  canEdit: () => canEditCertificates.value,
  records: () => certificates.value,
  update: (...args) => certStore.updateCert(...args)
})
const isQuickEditing = (record, column) => quickDraft.value?.column === column && certKey(quickDraft.value) === certKey(record)
const focusQuickEdit = async () => {
  if (!quickDraft.value) return
  const index = quickIndexIn(filtered.value)
  if (index >= 0) currentPage.value = Math.floor(index / pageSize.value) + 1
  await nextTick()
  const input = quickTable.value?.querySelector('.quick-input')
  input?.focus()
  input?.select()
}
const beginQuickEdit = async (record, column) => {
  if (beginQuick(record, column, filtered.value)) await focusQuickEdit()
}
const saveQuickEdit = async advance => {
  if (await commitQuickEdit(advance)) {
    if (quickDraft.value) await focusQuickEdit()
    else success('已保存')
  }
}
const leaveQuickEdit = async () => {
  if (quickBusy.value) { warning('正在保存，请稍候再离开'); return false }
  if (!quickDraft.value) return true
  if (quickDraft.value.value !== quickDraft.value.original) {
    const discard = await confirm({ title: '补录内容尚未保存', message: '离开会丢弃当前输入，已保存的内容不受影响。',
      confirmText: '放弃并离开', cancelText: '继续填写', type: 'default' })
    if (!discard) return false
  }
  cancelQuickEdit()
  return true
}
onBeforeRouteLeave(leaveQuickEdit)
onBeforeRouteUpdate(leaveQuickEdit)

const awardClass = (award) => {
  if (award === '特金奖') return 'a-gold'
  if (award === '金奖') return 'a-silver'
  if (award === '银奖') return 'a-bronze'
  if (award === '铜奖') return 'a-copper'
  return 'a-other'
}

const setPacked = async (c, packed) => {
  try {
    await certStore.updateCert(c.certNumber, { packed }, c.sessionId)
  } catch (err) {
    toastError('更新打包状态失败：' + (err.message || err))
  }
}

const {
  loadFieldCatalog, incompleteFields, loadPrintIndex, printHist, legacyPrintHist
} = useCertificatePrintHistory({ certificates, fetchFieldCatalog, fetchPrintLogs })

const {
  showPrint, printTemplates, printTplId, printing, openingPrint, printWarnings, printAttemptError,
  printPreviewToken, onPrintPreviewReady, printRecords, printReferences, checkingPrint, printCheck,
  printCheckError, printReady, printIssueCount, checkPrint, closePrint, openPrint, runPrint,
  saving, editing, editDrawer, editFromPrint, canFillPrintIssue, openEdit, fillPrintIssue, closeEdit, saveEdit
} = useCertificatePrintWorkflow({
  certificates, canEditCertificates, updateCert: certStore.updateCert, certKey, selectedList, selectedKeys,
  async loadTemplates() {
    await Promise.all([dataService.load(['printTemplates']), userStore.loadPermissions()])
    return dataService.getData('printTemplates')
  },
  openTemplates: () => router.push('/templates'),
  loadPrintIndex, validatePrint, generatePrint, archivePrint, openHtmlWindow, warning, toastError, success
})

const removeCert = async (c) => {
  const ok = await confirm({
    title: '删除证书',
    message: `确定删除证书「${c.certNumber}」（选手：${c.playerName || '—'}）吗？该操作仅影响当前批次下的这一条。`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'danger'
  })
  if (!ok) return
  try {
    await certStore.deleteCert(c.certNumber, c.sessionId)
    success('已删除')
  } catch (err) {
    toastError('删除失败：' + (err.message || err))
  }
}

// ===== 批量操作（删除 / 修改字段）=====
// 复用与批量打印同一套勾选（selectedKeys）。勾选只在当前批次内有效，
// 所以这两个操作的作用范围也是「当前批次里勾中的那些」。

/** 可批量修改的字段（与证书表单口径一致） */
const BULK_EDITABLE_FIELDS = [
  { key: 'award', label: '奖项' },
  { key: 'certRound', label: '赛段' },
  { key: 'groupName', label: '组别' },
  { key: 'language', label: '语种' },
  { key: 'instructor', label: '指导老师' },
  { key: 'orgName', label: '选送机构' },
  { key: 'receivingOrg', label: '收件机构' },
  { key: 'promotion', label: '晋级情况' },
  { key: 'workName', label: '作品名称' },
]

const showBulkEdit = ref(false)
const bulkEditField = ref('award')
const bulkEditValue = ref('')
const bulkEditBusy = ref(false)

const bulkEditFieldLabel = computed(() =>
  (BULK_EDITABLE_FIELDS.find(f => f.key === bulkEditField.value) || {}).label || '')

const openBulkEdit = () => {
  if (!selectedList.value.length) return
  bulkEditField.value = BULK_EDITABLE_FIELDS[0].key
  bulkEditValue.value = ''
  showBulkEdit.value = true
}

const applyBulkEdit = async () => {
  const list = selectedList.value
  if (!list.length || bulkEditBusy.value) return
  const patch = { [bulkEditField.value]: bulkEditValue.value }
  bulkEditBusy.value = true
  try {
    const n = await certStore.patchCerts(
      list.map(c => ({ certNumber: c.certNumber, sessionId: c.sessionId || '' })), patch)
    success(`已把 ${n} 份证书的「${bulkEditFieldLabel.value}」改为「${bulkEditValue.value || '（空）'}」`)
    showBulkEdit.value = false
  } catch (err) {
    toastError('批量修改失败：' + (err.message || err))
  } finally {
    bulkEditBusy.value = false
  }
}

const bulkDelete = async () => {
  const list = selectedList.value
  if (!list.length) return
  const ok = await confirm({
    title: '批量删除证书',
    message: `确定删除选中的 ${list.length} 份证书吗？此操作不可撤销，建议先到「设置 → 备份管理」创建一份备份。`,
    confirmText: `删除 ${list.length} 份`,
    cancelText: '取消',
    type: 'danger'
  })
  if (!ok) return
  try {
    const n = await certStore.deleteCerts(
      list.map(c => ({ certNumber: c.certNumber, sessionId: c.sessionId || '' })))
    selectedKeys.value = new Set()
    success(`已删除 ${n} 份证书`)
  } catch (err) {
    toastError('批量删除失败：' + (err.message || err))
  }
}

// 切换证书批次（仅改变可视范围）
const switchSession = async (id) => {
  if (quickDraft.value) return
  try {
    await certStore.switchSession(id)
  } catch (err) {
    toastError('切换批次失败：' + (err.message || err))
  }
}

// 删除证书批次：仅抹除该批次下的证书
const removeSession = async (s) => {
  if (quickDraft.value) return
  const isLegacy = s.id === 'legacy-import'
  const ok = await confirm({
    title: isLegacy ? '删除历史导入批次' : '删除证书批次',
    message: isLegacy
      ? `「历史导入」包含 ${s.count} 条证书，删除后将彻底抹除且不可恢复。确定继续吗？`
      : `确定删除批次「${s.name}」吗？将抹除该批次下的 ${s.count} 条证书，其它批次不受影响。`,
    confirmText: '删除',
    cancelText: '取消',
    type: 'danger'
  })
  if (!ok) return
  try {
    const removed = await certStore.deleteSession(s.id)
    success(`已删除批次，抹除 ${removed} 条证书`)
  } catch (err) {
    toastError('删除批次失败：' + (err.message || err))
  }
}

// 保存编号规则（模板 + 默认省/前缀/年）
const saveRules = async () => {
  savingRules.value = true
  try {
    await certStore.updateTemplateSettings({
      templates: { province: tplProvince.value, national: tplNational.value },
      defaults: { province: defProvince.value, code: defCode.value, year: defYear.value }
    })
    success('编号规则已保存')
    showRules.value = false
  } catch (err) {
    toastError('保存规则失败：' + (err.message || err))
  } finally {
    savingRules.value = false
  }
}

const syncRulesFromStore = () => {
  tplProvince.value = certStore.templates.province
  tplNational.value = certStore.templates.national
  defProvince.value = certStore.defaults.province
  defCode.value = certStore.defaults.code
  defYear.value = certStore.defaults.year
}

// Only request Chart.js for a populated ledger. Never paint an obsolete or detached canvas.
const renderCharts = async ([summary, award, org], previous, onCleanup) => {
  if (!summary.total || !award || !org) return destroyCharts()
  let current = true
  onCleanup(() => { current = false })
  try {
    const { default: Chart } = await import('chart.js/auto')
    if (!current) return
    chartFailed.value = false
    renderBar(Chart, 'award', award, summary.byAward, 0, 'x')
    renderBar(Chart, 'org', org, summary.byOrg, 1, 'y')
  } catch (err) {
    if (!current) return
    destroyCharts()
    chartFailed.value = true
    console.warn('证书统计图加载失败', err)
  }
}
const destroyCharts = () => {
  for (const key of Object.keys(chartInstances)) {
    chartInstances[key]?.destroy()
    chartInstances[key] = null
  }
}
const renderBar = (Chart, key, canvas, rows, tone, indexAxis) => {
  const labels = rows.map(row => row[key])
  const data = rows.map(row => row.count)
  const chart = chartInstances[key]
  if (chart && chart.canvas === canvas) {
    chart.data.labels = labels
    chart.data.datasets[0].data = data
    chart.update('none')
    return
  }
  chart?.destroy()
  chartInstances[key] = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label: '证书数', data, tone, borderRadius: 5, maxBarThickness: 42 }] },
    options: {
      indexAxis, animation: false, responsive: true, maintainAspectRatio: false,
      scales: {
        [indexAxis]: { grid: { display: false } },
        [indexAxis === 'x' ? 'y' : 'x']: { beginAtZero: true, ticks: { precision: 0 } }
      },
      plugins: { legend: { display: false } }
    }
  })
  applyChartTheme(chartInstances[key], chartPalette())
}
useChartTheme(palette => {
  for (const chart of Object.values(chartInstances)) if (chart) applyChartTheme(chart, palette)
})

// 关键词只过滤明细。图表依赖聚合统计，不深度监听台账中的每个字段。
watch([stats, awardChart, orgChart], renderCharts, { flush: 'post' })
onBeforeUnmount(destroyCharts)

const loadLedger = async () => {
  await Promise.all([
    certStore.loadCertificates(),
    userStore.loadPermissions(),
    projectStore.loadProjects(),
    dataService.load(['config']).catch(() => warning('未能读取通用阶段，仍可手动填写证书阶段'))
  ])
  commonStages.value = dataService.getData('config')?.stages || []
  if (!certStore.loaded || !projectStore.loaded) {
    toastError('证书数据加载失败，请刷新后重试')
    return
  }
  syncRulesFromStore()
  await applyRouteQuery()
  await Promise.all([loadFieldCatalog(), loadPrintIndex()])
}
let mounted = false
onMounted(async () => {
  detectPrintPress()
  await loadLedger()
  mounted = true
})
onActivated(() => {
  if (mounted) {
    detectPrintPress()
    loadLedger()
  }
})

// 地址栏 query 变化（例如从另一个机构再点进来）时重新应用上下文
watch(() => route.query, () => applyRouteQuery())
</script>

<style scoped>
.event-origin { display:flex; gap:16px; align-items:center; flex-wrap:wrap; margin:8px 0 14px; color:var(--text-secondary,#576374); font-size:13px; }
.event-origin a { color:var(--accent,#285eb8); font-weight:600; }

/* 拖拽导入遮罩：把 Excel 拖到页面任意处即可导入台账 */
.page-drop-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(59, 130, 246, 0.08);
  border: 3px dashed var(--accent, #3b82f6);
  font-size: 15px;
  font-weight: 500;
  color: var(--accent, #3b82f6);
  pointer-events: none;
}

.panel { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 20px; }
.panel-title { font-size: 15px; font-weight: 600; color: var(--text-primary); margin-bottom: 8px; }
.panel-desc { font-size: 13px; color: var(--text-secondary); line-height: 1.7; margin-bottom: 12px; }
.panel-head { display: flex; justify-content: space-between; align-items: center; }
.panel-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.field { font-size: 13px; color: var(--text-secondary); display: flex; align-items: center; gap: 8px; }

.preview-stats { display: flex; gap: 24px; margin: 12px 0; }
.stat { display: flex; flex-direction: column; }
.stat .num { font-size: 22px; font-weight: 700; color: var(--accent); }
.stat .lbl { font-size: 12px; color: var(--text-secondary); }
.preview-dist { display: flex; gap: 24px; flex-wrap: wrap; margin-bottom: 12px; }
.dist-title { font-size: 13px; color: var(--text-secondary); margin-bottom: 6px; }
.pill { display: inline-block; background: var(--bg-primary); border: 1px solid var(--border); border-radius: 12px; padding: 2px 10px; font-size: 12px; margin: 0 6px 6px 0; }
.warn-text { font-size: 12px; color: var(--text-secondary); }

.ctx-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; padding: 8px 14px; background: var(--accent-light); border-left: 3px solid var(--accent); border-radius: 6px; }
.ctx-label { font-size: 13px; font-weight: 600; color: var(--accent); }

.charts { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--desk-gap); margin-bottom:var(--desk-gap); }
.chart-card { padding:16px 18px; }
.chart-title { font-size:15px; font-weight:600; margin-bottom:10px; color:var(--text-primary); }
.chart-plot { position:relative; height:172px; min-width:0; }
@media (max-width:820px) { .charts { grid-template-columns: minmax(0,1fr); } }

.ledger-view { display:flex; gap:18px; margin:-4px 0 12px; }
.ledger-view:empty { display:none; }
.chart-toggle { display:inline-flex; align-items:center; gap:6px; }
.cert-table :is(.row-actions,.badge,.mono) { white-space:nowrap; }
.cert-table td { overflow-wrap:anywhere; }
.cert-table td:nth-child(3) { min-width:6em; }
.cert-table td:nth-child(4) { min-width:7em; }
.cert-table td:nth-child(6) { min-width:6em; }
.cert-table-wrap { background: var(--surface); border-radius: 12px; padding: 0 0 8px; overflow-x: auto; }
.cert-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.cert-table th, .cert-table td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; }
.cert-table th { color: var(--text-secondary); font-weight: 600; }
.mono { font-family: ui-monospace, monospace; font-size: 12px; }
.cell-warn { color: var(--accent); }
.badge { padding: 2px 8px; border-radius: 10px; font-size: 12px; }
.a-gold { background: var(--warning-light); color: var(--warning); }
.a-silver { background: var(--border); color: var(--text-secondary); }
.a-bronze { background: var(--warning-light); color: var(--warning); }
.a-copper { background: var(--bg-secondary); color: var(--text-secondary); }
.a-other { background: var(--bg-primary); color: var(--text-secondary); }
.table-foot { position:sticky; left:0; padding:0 16px; }
.cert-table tr:has(.sel-col input:checked) td { background:var(--accent-light); }
.cert-table :is(th,td):last-child {
  position:sticky; right:0;
  box-shadow:-1px 0 var(--border);
}
.cert-table td:last-child { background:var(--surface); }
.cert-table tr:hover td:last-child { background:var(--bg-secondary); }
.cert-table .row-actions { flex-wrap:wrap; gap:8px; min-width:78px; max-width:148px; }
.cert-table .print-hist { white-space:normal; }
.cert-table .row-actions .btn-text { min-height:30px; }
@media(max-width:640px) {
  .cert-table :is(th,td):last-child { position:static; box-shadow:none; }
}
.ledger-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; font-size: 13px; color: var(--text-primary); }
.quick-cell { min-width: 140px; max-width: 260px; }
.quick-value { display: flex; align-items: center; gap: 8px; text-align: left; font: inherit; color: inherit; border: 1px solid transparent; background: transparent; cursor: text; padding: 5px; border-radius: 5px; overflow-wrap: anywhere; }
.quick-value span { opacity: .35; }
.quick-value:hover, .quick-value:focus-visible { border-color: var(--border); background: var(--bg-primary); }
.quick-value:disabled { cursor: default; }
.quick-editor { display: flex; flex-direction: column; gap: 5px; min-width: 160px; }
.quick-input { width: 100%; min-width: 0; }
.quick-controls { display: flex; gap: 12px; }
.quick-error { font-size: 12px; line-height: 1.5; color: var(--danger); }
.muted { color: var(--text-secondary); font-size: 13px; }

.drawer-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 1000; }
.drawer { position: absolute; top: 0; right: 0; width: 420px; max-width: 92vw; height: 100%; background: var(--bg-primary); display: flex; flex-direction: column; box-shadow: -4px 0 16px rgba(0,0,0,0.18); }
.drawer-head { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--border); }
.drawer-body { padding: 16px 20px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 14px; }
.drawer-row { display: flex; flex-direction: column; gap: 6px; }
.drawer-label { font-size: 12px; color: var(--text-secondary); }
.drawer-foot { padding: 14px 20px; border-top: 1px solid var(--border); }
.btn-text { background: none; border: none; color: var(--accent); cursor: pointer; font-size: 13px; }
.btn-text.danger { color: var(--danger); }
.empty-state { padding: 60px 20px; text-align: center; color: var(--text-secondary); }

/* 证书批次条 */
.session-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
.session-label { font-size: 13px; color: var(--text-secondary); white-space: nowrap; }
.session-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.session-chip { display: inline-flex; align-items:center; min-width:0; max-width:100%; padding-right:4px; border: 1px solid var(--border); border-radius: 18px; background: var(--bg-secondary); color: var(--text-primary); cursor: pointer; font-size: 13px; }
.session-chip.active { border-color: var(--accent); background: var(--accent-light); color: var(--accent); font-weight: 600; }
.session-chip button { border:0; background:none; font:inherit; color:inherit; display:inline-flex; align-items:center; gap:8px; cursor:pointer; }
.session-chip button:disabled { cursor:not-allowed; opacity:.54; }
.session-chip .session-switch { padding:6px 4px 6px 12px; min-width:0; border-radius:16px; }
.session-chip .session-del { padding:5px; border-radius:50%; }
.session-chip .session-del:hover { color:var(--danger); background:var(--danger-light); }
.session-name { max-width: min(200px, 47vw); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-count { background: rgba(0,0,0,0.06); border-radius: 10px; padding: 0 6px; font-size: 12px; }
.session-chip.active .session-count { background: var(--accent-light); }

/* 行操作：填写与删除拉开间距，避免误点 */
.row-actions { display: inline-flex; align-items: center; gap: 14px; }
.row-sep { width: 1px; height: 14px; background: var(--border); }
/* 字段完整度概览条 */
.completeness-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; background: var(--bg-secondary); border: 1px dashed var(--border); border-radius: 10px; padding: 8px 14px; margin-bottom: 14px; font-size: 13px; color: var(--text-secondary); }
.completeness-bar .bar-label { color: var(--text-primary); font-weight: 600; }
.completeness-bar .comp-item { background: var(--bg-primary); border: 1px solid var(--border); border-radius: 12px; padding: 2px 10px; }
.completeness-bar .bar-hint { opacity: 0.8; }
/* 行内打印历史 */
.print-hist { color: var(--text-secondary); font-size: 12px; cursor: default; }

/* 勾选列与批量打印弹窗 */
.sel-col { width: 36px; text-align: center; }
.print-modal { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 1180px; max-width: 96vw; height: 88vh; background: var(--bg-primary); border-radius: 12px; display: flex; flex-direction: column; box-shadow: 0 8px 32px rgba(0,0,0,0.25); overflow: hidden; }

/* ---------- 批量修改弹窗 ---------- */
.bulk-mask { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, 0.35); display: flex; align-items: center; justify-content: center; }
.bulk-dialog { width: 460px; max-width: 92vw; background: var(--bg-primary); border-radius: 12px; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25); overflow: hidden; }
.bulk-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--border); }
.bulk-head strong { font-size: 15px; color: var(--text-primary); }
.bulk-x { border: 0; background: transparent; font-size: 20px; line-height: 1; color: var(--text-secondary); cursor: pointer; padding: 0 4px; }
.bulk-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; }
.bulk-row { display: flex; align-items: center; gap: 12px; }
.bulk-input { flex: 1; min-width: 0; border: 1px solid var(--border); border-radius: 7px; background: var(--bg-primary); color: var(--text-primary); padding: 8px 10px; font-size: 13px; }
.bulk-input:focus { outline: none; border-color: var(--accent); }
.bulk-hint { margin: 0; font-size: 12px; color: var(--text-tertiary); }
.bulk-foot { display: flex; justify-content: flex-end; gap: 10px; padding: 14px 18px; border-top: 1px solid var(--border); }
.print-workspace { display: grid; grid-template-columns: 350px minmax(0, 1fr); flex: 1; min-height: 0; }
.print-settings { border-right: 1px solid var(--border); min-height: 0; padding: 16px; }
.print-footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
@media (max-width: 850px) {
  .print-workspace { grid-template-columns: minmax(0, 1fr); overflow-y: auto; }
  .print-settings { overflow: visible; border-right: 0; }
  .print-footer { flex-wrap: wrap; }
  .print-workspace :deep(.certificate-preview) { min-height: 480px; }
}
.print-sel-list { display: flex; flex-wrap: wrap; gap: 6px; }
.print-sel-list .pill { display: inline-block; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px; padding: 2px 8px; font-size: 12px; }
.print-warn { background: var(--warning-light); border: 1px solid var(--warning-light); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }
.print-warn .side-title { font-size: 13px; font-weight: 600; color: var(--warning); }
.print-preflight { border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
.print-preflight-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.print-preflight p { margin: 8px 0; line-height: 1.6; }
.print-issue { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--border); }
.print-issue-detail { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 13px; }
.print-issue button { flex-shrink: 0; }
.print-check-error, .print-issue-error { color: var(--danger); }
.print-check-ok { color: var(--success, #26734d); }

/* 编号规则面板 */
.rules-grid { display: flex; gap: 16px; flex-wrap: wrap; align-items: flex-end; margin: 12px 0; }
.rules-grid .field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--text-secondary); }
.rules-grid .col { flex: 1 1 260px; }
.rules-grid .mono { font-family: ui-monospace, monospace; }
.rules-preview { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
.rules-preview .pill { background: var(--bg-primary); border: 1px solid var(--border); border-radius: 12px; padding: 2px 10px; font-size: 12px; }
.rules-preview .mono { font-family: ui-monospace, monospace; }
</style>

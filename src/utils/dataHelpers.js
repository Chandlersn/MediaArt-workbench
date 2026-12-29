export const parseOrgIds = orgIds => {
  if (Array.isArray(orgIds)) return orgIds
  if (typeof orgIds === 'string') {
    try {
      const parsed = JSON.parse(orgIds)
      if (Array.isArray(parsed)) return parsed
    } catch {
      // 非 JSON 字符串，按"解析失败"处理，返回空数组
    }
  }
  return []
}

export const libraryLinks = {
  project: { label: '项目', section: 'projects', route: 'ProjectDetail' },
  org: { label: '机构', section: 'organizations', route: 'OrganizationDetail' },
  player: { label: '选手', section: 'players', route: 'PlayerDetail' }
}

// 关联名称由录入页按权限和 ID 重新读取，标题可在表单中单独修改。
export const libraryEntryRoute = (linkType, target) => ({
  path: '/libraries/new',
  query: {
    library: linkType === 'project' ? 'lib_reviews' : 'lib_contacts',
    linkType,
    linkId: String(target.id),
    title: linkType === 'project' ? `${target.name} - 项目复盘` : target.name
  }
})

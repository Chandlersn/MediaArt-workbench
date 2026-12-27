export const navigation = [
  { label: '工作台', items: [
    ['/', '概览', 'home'], ['/projects', '项目', 'folder'], ['/reports', '项目看板', 'chart'],
    ['/organizations', '机构', 'building'],
    ['/players', '选手', 'team'], ['/finance', '运营', 'finance']
  ] },
  { label: '赛事执行', items: [
    ['/intake', '报名与资料', 'upload'], ['/events', '赛事现场', 'stage'],
    ['/certificates', '证书管理', 'award'], ['/delivery', '证书交付', 'parcel']
  ] },
  { label: '资源与工具', items: [
    ['/templates', '模板管理', 'layout'], ['/print', '打印中心', 'print'], ['/archive', '归档管理', 'archive'],
    ['/resources', '资源中心', 'images'], ['/knowledge', '知识库', 'book'], ['/checklists', '检查清单', 'check']
  ] },
  { label: '系统', items: [
    ['/material-config', '资料配置', 'sliders'], ['/users', '用户管理', 'user'], ['/audit-logs', '操作日志', 'clock'],
    ['/settings', '设置', 'settings'], ['/guide', '使用说明', 'help']
  ] }
].map(group => ({
  ...group, items: group.items.map(([route, title, icon]) => ({ route, title, icon, section: group.label }))
}))

export const destinations = navigation.flatMap(group => group.items)

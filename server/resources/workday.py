"""Private tasks, project milestones and one active reminder per follow-up scope."""
from datetime import date, datetime, timedelta
from uuid import uuid4

from server.database.store import data_store
from server.resources.routes import _json_body, _ok, _qp
from server.utils.permissions import has_permission
from server.resources.events import can_view_events


def _error(message, status=400):
    return _ok({'success': False, 'message': message}, status)


def _milestones(today):
    rows = data_store.db.fetchall("""
        SELECT id, name, start_date, end_date FROM projects
        WHERE COALESCE(status,'') NOT IN ('已归档', '已完成', '已取消')
          AND (start_date BETWEEN ? AND ? OR end_date BETWEEN ? AND ?)
    """, (today.isoformat(), (today + timedelta(days=14)).isoformat()) * 2)
    events = []
    for row in rows:
        for field, label in [('start_date', '开始'), ('end_date', '截止')]:
            day = row[field] or ''
            if today.isoformat() <= day <= (today + timedelta(days=14)).isoformat():
                events.append({'id': row['id'], 'name': row['name'], 'date': day, 'label': label})
    return sorted(events, key=lambda item: item['date'])


def _sessions(today):
    return data_store.db.fetchall('''
        SELECT project_id AS projectId, project_name AS name, stage, venue, starts_at AS startsAt
        FROM event_runs WHERE starts_at>=? AND starts_at<? ORDER BY starts_at, project_name
    ''', (today.isoformat(), (today + timedelta(days=15)).isoformat()))


def _read(owner, role, can_follow, history):
    today = date.today()
    rows = data_store.db.fetchall("""
        SELECT id, kind, title, due_date AS dueDate, done, org_id AS orgId,
               project_id AS projectId, stage, created_at AS createdAt
        FROM work_items WHERE owner=? AND (kind='task' OR ? OR (done=0 AND due_date!=''))
        ORDER BY created_at DESC, rowid DESC
    """, (owner, history))
    return _ok({
        'success': True, 'today': today.isoformat(),
        'tasks': [r for r in rows if r['kind'] == 'task'],
        'followups': [r for r in rows if r['kind'] == 'followup'] if can_follow else [],
        'upcoming': _milestones(today) if has_permission(role, 'projects', 'view') else [],
        'pendingDeliveries': data_store.db.fetchval(
            "SELECT COUNT(*) FROM deliveries WHERE status='sent'")
            if has_permission(role, 'projects', 'view') else None,
        'canImport': has_permission(role, 'players', 'edit'),
        'canUpload': has_permission(role, 'players', 'edit') and has_permission(role, 'resources', 'edit'),
        'canUndo': has_permission(role, 'players', 'edit') and has_permission(role, 'resources', 'delete'),
        'canFollow': can_follow,
        'canViewEvents': can_view_events(role),
        'sessions': _sessions(today) if can_view_events(role) else [],
    })


def workday(ctx):
    user = ctx['user']
    owner = user.get('user_id') or user.get('id') or user['username']
    role = user.get('role', 'viewer')
    can_follow = all(has_permission(role, key, 'view') for key in ('organizations', 'players'))
    if ctx['method'] == 'GET':
        return _read(owner, role, can_follow, _qp(ctx, 'history') == '1')

    data = _json_body(ctx)
    if not isinstance(data, dict):
        return _error('请提交待办内容')
    action = data.get('action')
    if action not in ('add', 'followup', 'toggle', 'remove'):
        return _error('未知的操作')
    with data_store.db.transaction(immediate=True) as conn:
        if action in ('toggle', 'remove'):
            item_id = data.get('id')
            if not isinstance(item_id, str):
                return _error('缺少记录编号')
            row = conn.execute('SELECT kind FROM work_items WHERE owner=? AND id=?',
                               (owner, item_id)).fetchone()
            if not row or (row[0] == 'followup' and not can_follow):
                return _error('记录不存在', 404)
            if action == 'remove':
                if row[0] != 'task':
                    return _error('跟进记录仅支持完成')
                conn.execute('DELETE FROM work_items WHERE owner=? AND id=?', (owner, item_id))
            else:
                done = data.get('done')
                if not isinstance(done, bool) or (row[0] == 'followup' and not done):
                    return _error('完成状态无效')
                conn.execute('UPDATE work_items SET done=? WHERE owner=? AND id=?', (done, owner, item_id))
        else:
            follow = action == 'followup'
            if follow and not can_follow:
                return _error('无权查看选手或机构', 403)
            title, due = data.get('title'), data.get('dueDate', '')
            if not isinstance(title, str) or not 1 <= len(title.strip()) <= 300:
                return _error('请填写 1 至 300 字的内容')
            try:
                if due != '' and date.fromisoformat(due).isoformat() != due:
                    raise ValueError()
            except (TypeError, ValueError):
                return _error('日期无效')
            org = project = stage = ''
            if follow:
                org, project, stage = (data.get(k, '') for k in ('orgId', 'projectId', 'stage'))
                if not all(isinstance(v, str) and len(v) <= 200 for v in (org, project, stage)):
                    return _error('跟进范围无效')
                if not conn.execute('SELECT 1 FROM organizations WHERE id=?', (org,)).fetchone():
                    return _error('机构不存在，请刷新', 409)
                if project and not conn.execute('SELECT 1 FROM projects WHERE id=?', (project,)).fetchone():
                    return _error('项目不存在，请刷新', 409)
                conn.execute("""UPDATE work_items SET done=1 WHERE owner=? AND kind='followup'
                                AND org_id=? AND project_id=? AND stage=?""", (owner, org, project, stage))
            item_id = str(uuid4())
            conn.execute("""INSERT INTO work_items
                (id,owner,kind,title,due_date,done,org_id,project_id,stage,created_at)
                VALUES (?,?,?,?,?,?,?,?,?,?)""",
                         (item_id, owner, 'followup' if follow else 'task', title.strip(), due,
                          follow and not due, org, project, stage, datetime.now().isoformat()))
    return _ok({'success': True, 'id': item_id})

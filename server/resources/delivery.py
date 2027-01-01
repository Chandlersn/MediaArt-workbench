"""Certificate packing, immutable handover lists and manual receipt confirmation."""
from datetime import datetime, timezone
import hashlib
import json
from uuid import uuid4

from server.database.certificate_fields import PRINT_COLUMNS, legacy_snapshots, print_values
from server.database.store import data_store
from server.resources.http import _json_body, _ok, _qp
from server.resources.issued_review import issued_reviews
from server.utils.permissions import has_permission


LEGACY = 'legacy-import'
FIELDS = tuple(data_store.certificates._from_db_field(column) for column in PRINT_COLUMNS)


class DeliveryError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _check(ok, message, status=400):
    if not ok:
        raise DeliveryError(message, status)


def _field(data, key, limit=200, required=True):
    value = data.get(key, '')
    _check(isinstance(value, str) and len(value) <= limit and (not required or value.strip()),
           '请检查必填项或输入长度')
    return value.strip()


def _name(settings, session):
    meta = (settings.get('sessionMeta') or {}).get(session) or {}
    return meta.get('name') or ('历史导入' if session == LEGACY else '批次 ' + session[-4:])


def _sessions(conn):
    settings = data_store._load_cert_settings()
    sessions = {}
    for row in conn.execute("""SELECT COALESCE(NULLIF(session_id,''),?) AS id, COUNT(*) AS n,
                               MAX(created_at) AS created FROM certificates GROUP BY 1""", (LEGACY,)):
        sid = row['id']
        sessions[sid] = {'id': sid, 'name': _name(settings, sid), 'count': row['n'],
                         'pending': 0, 'created': row['created'] or ''}
    for row in conn.execute("""SELECT session_id, session_name, SUM(status='sent') AS n,
                               MAX(sent_at) AS latest FROM deliveries GROUP BY session_id"""):
        sid = row['session_id']
        item = sessions.setdefault(sid, {'id': sid, 'name': row['session_name'], 'count': 0,
                                         'created': row['latest']})
        item['pending'] = row['n']
    return sorted(sessions.values(), key=lambda s: (s['pending'] > 0, s['created'], s['id']), reverse=True)


def _certs(conn, session, number=None, *, reviews=None):
    # Single lookups use the certificate primary key and the active claims index.
    sql = f"""SELECT {', '.join('c.' + column for column in PRINT_COLUMNS)}, c.import_id,
             c.receiving_org AS receivingOrg, c.is_withdrawn AS withdrawn, c.packed,
             c.session_id, c.project_id AS projectId, c.updated_at AS updatedAt, d.delivery_id AS deliveryId
             FROM certificates c LEFT JOIN delivery_claims d
               ON d.session_id=? AND d.cert_number=c.cert_number WHERE c.session_id IN (?,?)"""
    args = (session, session, '' if session == LEGACY else session)
    if number is not None:
        sql += ' AND c.cert_number=?'
        args += (number,)
    if reviews is None:
        reviews = issued_reviews(conn, session, None if number is None else {number})
    legacy = None
    for row in conn.execute(sql + ' ORDER BY c.cert_number', args):
        if legacy is None and row['project_name'] is None and (row['import_id'] or '').startswith('event:'):
            legacy = legacy_snapshots(conn, sessions=args[1:3], number=number)
        values, _ = print_values(row, legacy or {})
        item = dict(zip(FIELDS, values))
        # Include projected legacy values too. An original schedule can change independently of the ledger.
        version = hashlib.sha256(json.dumps([tuple(row), values], ensure_ascii=False).encode()).hexdigest()
        if row['cert_number'] in reviews:
            item['resultReview'] = reviews[row['cert_number']]
        if row['projectId']:
            item['projectId'] = row['projectId']
        yield {**item, 'receivingOrg': (row['receivingOrg'] or item['orgName']).strip(),
               'withdrawn': row['withdrawn'] not in (0, '0', '', None) or '退赛' in item['award'],
               'packed': row['packed'] == '已打包', 'deliveryId': row['deliveryId'] or '', 'version': version}


def _check_results(data, rows):
    affected = {r['certNumber']: r['resultReview'] for r in rows if r.get('resultReview')}
    _check(data.get('reviewedResults', {}) == affected,
           '制证后现场记录有变化，请刷新并核对受影响的证书后再确认', 409)
    return affected


def _compare(item, row, org):
    # Older manifests contain only seven fields. Never backfill their missing values from today's ledger.
    item['unrecorded'] = [key for key in FIELDS if key not in item]
    differences = {}
    issues = []
    if not row:
        issues.append('台账中缺少该证书')
    else:
        differences = {key: row[key] for key in FIELDS if key in item and item[key] != row[key]}
        if row['receivingOrg'] != org:
            differences['receivingOrg'] = row['receivingOrg']
        if not row['packed']:
            issues.append('已撤回打包')
        if row['withdrawn']:
            issues.append('已退赛')
        if row.get('resultReview') and row['resultReview'] != item.get('reviewedResult'):
            issues.append('制证后的现场记录需重新核对')
    item.update(changed=bool(differences or issues), differences=differences, issues=issues)


def _scope(conn, session, project):
    """Do not split or silently expand legacy, cross-project delivery orders."""
    info = conn.execute('SELECT name FROM projects WHERE id=?', (project,)).fetchone()
    _check(info and session, '指定项目或批次不可用，请返回项目待办重新选择', 409)
    if session == LEGACY:
        ambiguous = conn.execute("""SELECT 1 FROM certificates WHERE session_id IN ('',?)
            GROUP BY cert_number HAVING count(*)>1 AND sum(project_id=?)>0 LIMIT 1""", (LEGACY, project)).fetchone()
        _check(not ambiguous, '历史批次存在重号，请先在证书管理核对', 409)
    return info['name']


def _read(conn, session, project=''):
    project_name = _scope(conn, session, project) if project else ''
    sessions = _sessions(conn)
    if not session and sessions:
        session = sessions[0]['id']
    certs = list(_certs(conn, session)) if session else []
    history = data_store.deliveries.for_session(session) if session else []
    extra = {}
    if project:
        certs = [c for c in certs if c.get('projectId') == project]
        _check(certs, '指定批次不再包含该项目的证书，请返回项目待办刷新', 409)
        numbers = {c['certNumber'] for c in certs}
        visible, mixed = [], 0
        for order in history:
            flags = [c['certNumber'] in numbers for c in order['manifest']]
            if flags and all(flags):
                visible.append(order)
            elif any(flags):
                mixed += 1
        history = visible
        sessions = [{**s, 'count': len(certs), 'pending': sum(r['status'] == 'sent' for r in history)}
                    for s in sessions if s['id'] == session]
        extra = {'projectName': project_name, 'mixedOrders': mixed}
    current = {c['certNumber']: c for c in certs}
    for record in history:
        if record['status'] == 'cancelled':
            continue
        for item in record['manifest']:
            row = current.get(item['certNumber'])
            _compare(item, row, record['receivingOrg'])
    return {'sessions': sessions, 'sessionId': session, 'certificates': certs, 'deliveries': history, **extra}


def _pack(conn, session, data, now):
    number = data.get('certNumber')
    _check(isinstance(number, str) and number.strip() and type(data.get('packed')) is bool, '请检查证书号和打包状态')
    reviews = issued_reviews(conn, session, {number})
    matches = list(_certs(conn, session, number, reviews=reviews))
    _check(len(matches) == 1, '当前批次没有唯一匹配的证书，请刷新核对', 409)
    row = matches[0]
    _check(not data.get('projectId') or row.get('projectId') == data['projectId'], '证书所属项目已变化', 409)
    _check(not row['deliveryId'], '该证书已有交付记录', 409)
    _check(not row['withdrawn'], '退赛证书不能打包', 409)
    _check(row['receivingOrg'] and row['receivingOrg'] == data.get('receivingOrg'), '收件机构不匹配，请核对', 409)
    _check(row['version'] == data.get('version') and row['packed'] != data['packed'], '打包状态或证书有变化，请刷新', 409)
    if data['packed']:
        _check_results(data, matches)
    conn.execute("""UPDATE certificates SET packed=?, updated_at=?
                    WHERE cert_number=? AND session_id IN (?,?)""",
                 ('已打包' if data['packed'] else '未打包', now, number, session, '' if session == LEGACY else session))
    return {'certificate': next(_certs(conn, session, number, reviews=reviews))}


def _dispatch(conn, session, data, actor, now):
    org = _field(data, 'receivingOrg', 500)
    method = data.get('method')
    _check(method in ('courier', 'pickup'), '请选择快递或自取')
    courier = method == 'courier'
    contact = _field(data, 'contact', 80, required=not courier)
    carrier = _field(data, 'carrier', 60) if courier else ''
    tracking = _field(data, 'tracking', 100) if courier else ''
    note = _field(data, 'note', 300, required=False)
    rows = [r for r in _certs(conn, session) if (not data.get('projectId') or r.get('projectId') == data['projectId'])
            and r['receivingOrg'] == org and not r['deliveryId']
            and r['packed'] and not r['withdrawn']]
    versions = {r['certNumber']: r['version'] for r in rows}
    _check(rows and len(versions) == len(rows) and data.get('versions') == versions,
           '已打包清单发生变化或已交付，请刷新后重新核对', 409)
    reviewed = _check_results(data, rows)
    manifest = []
    for row in rows:
        item = {key: row[key] for key in FIELDS}
        if row['certNumber'] in reviewed:
            item['reviewedResult'] = reviewed[row['certNumber']]
        manifest.append(item)
    record = {
        'id': uuid4().hex, 'sessionId': session, 'sessionName': _name(data_store._load_cert_settings(), session),
        'receivingOrg': org, 'method': method, 'contact': contact, 'carrier': carrier, 'tracking': tracking,
        'note': note, 'status': 'sent' if courier else 'received', 'actor': actor,
        'manifest': manifest, 'sentAt': now, 'receivedAt': '' if courier else now, 'revision': uuid4().hex,
    }
    data_store._save_deliveries([record], conn)
    return {'id': record['id'], 'count': len(rows)}


def _update(conn, session, data, now):
    key = _field(data, 'id')
    row = conn.execute('SELECT status,revision FROM deliveries WHERE id=? AND session_id=?', (key, session)).fetchone()
    _check(row and row['revision'] == data.get('revision') and row['status'] != 'cancelled',
           '交付单已变化，请刷新后核对', 409)
    if data['action'] == 'receive':
        _check(row['status'] == 'sent', '仅寄出中的快递可登记签收', 409)
        conn.execute("UPDATE deliveries SET status='received',received_at=?,revision=? WHERE id=?",
                     (now, uuid4().hex, key))
    else:
        conn.execute("UPDATE deliveries SET status='cancelled',cancelled_at=?,revision=? WHERE id=?",
                     (now, uuid4().hex, key))
        conn.execute('DELETE FROM delivery_claims WHERE delivery_id=?', (key,))
    return {'id': key}


def delivery(ctx):
    user = ctx['user']
    role = user.get('role', 'viewer')
    editable = has_permission(role, 'projects', 'edit')
    try:
        _check(has_permission(role, 'projects', 'view'), '无权查看证书', 403)
        if ctx['method'] == 'GET':
            with data_store.db.transaction() as conn:
                return _ok({'success': True, 'editable': editable, **_read(conn, _qp(ctx, 'sessionId'), _qp(ctx, 'projectId'))})
        _check(editable, '无权操作证书交付', 403)
        data = _json_body(ctx)
        _check(isinstance(data, dict) and data.get('action') in ('pack', 'dispatch', 'receive', 'cancel'),
               '交付操作无效')
        action = data['action']
        session = _field(data, 'sessionId', 500)
        project = _field(data, 'projectId', 500) if 'projectId' in data else ''
        _check(project == data.get('projectId', ''), '请核对项目编号')
        actor = user['username']
        with data_store.db.transaction(immediate=True) as conn:
            now = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
            if project:
                _scope(conn, session, project)
                if action in ('receive', 'cancel'):
                    visible = _read(conn, session, project)['deliveries']
                    _check(any(o['id'] == data.get('id') for o in visible), '请到完整批次核对交付单', 409)
            if action == 'pack':
                result = _pack(conn, session, data, now)
                detail = '打包' if data['packed'] else '撤回打包'
            elif action == 'dispatch':
                result = _dispatch(conn, session, data, actor, now)
                detail = f"登记交付 {result['count']} 份"
            else:
                result = _update(conn, session, data, now)
                detail = '登记签收' if action == 'receive' else '作废交付单'
            if (action == 'dispatch' or (action == 'pack' and data['packed'])) and data.get('reviewedResults'):
                detail += f" · 已核对制证后变化 {len(data['reviewedResults'])} 份"
            conn.execute("""INSERT INTO audit_logs
                (id,user_id,username,action,resource_type,resource_id,details,ip_address,created_at)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                         (uuid4().hex, user.get('user_id') or user.get('id'), actor,
                          'delivery_' + action, 'delivery', result.get('id') or data['certNumber'],
                          f'{detail} · 批次 {session}', ctx.get('client_address', ('',))[0], now))
        data_store._daily_backup()
        return _ok({'success': True, **result})
    except DeliveryError as exc:
        return _ok({'success': False, 'message': str(exc)}, exc.status)

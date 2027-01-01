"""Read-only certificate handoff. Layout and output belong to PrintPress."""
import logging

from server.database.store import data_store
from server.database.certificate_fields import PRINT_COLUMNS, legacy_snapshots, print_values
from server.resources.access import authenticate, authorize
from server.resources.http import _ok, _json_body
from server.resources.issued_review import issued_reviews

logger = logging.getLogger(__name__)
MAX_PRINT_RECORDS = 10000


class PrintRequestError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class PrintRouter:
    def handle_request(self, request_context):
        if denied := authenticate(request_context):
            return denied
        if (request_context.get('path', '').split('?')[0] != '/api/print/handoff'
                or request_context.get('method') != 'POST'):
            return _ok({'success': False, 'message': '工作台已停用内置排版与打印。请使用批印坊。'}, 410)
        if denied := authorize(request_context, 'projects', 'view'):
            return denied
        try:
            return self.handoff(request_context)
        except PrintRequestError as exc:
            return _ok({'success': False, 'message': str(exc)}, exc.status)
        except Exception:
            logger.exception('批印坊名单核对失败')
            return _ok({'success': False, 'message': '名单核对失败，请刷新后重试'}, 500)

    @staticmethod
    def _check_external_scope(conn, sid, numbers, guard):
        from server.resources.external_tools import review_scope, valid_request
        if not isinstance(guard, dict) or guard.get('sessionId') != sid:
            raise PrintRequestError('交接批次不匹配，请重新检查')
        conditions = {key: value for key, value in guard.items() if key != 'revision'}
        if ('action' in conditions or not valid_request({'action': 'prepare_review', **conditions})
                or not isinstance(guard.get('revision'), str)):
            raise PrintRequestError('请重新核对交接条件')
        scope = review_scope(conn, guard['projectId'], sid, award=guard.get('award'),
                             cert_round=guard.get('round'), prepare=True)
        if scope['revision'] != guard['revision'] or scope.get('certNumbers') != numbers:
            raise PrintRequestError('范围或内容已变更，请关闭窗口并让外部工具重新检查', 409)

    def handoff(self, request_context):
        """Resolve one explicit batch against the current ledger. Never trust client print values."""
        packet = _json_body(request_context)
        if not isinstance(packet, dict):
            raise PrintRequestError('无效的交接请求')
        sid = packet.get('sessionId')
        numbers = packet.get('certNumbers')
        if not isinstance(sid, str) or not sid.strip():
            raise PrintRequestError('请选择证书批次')
        if not isinstance(numbers, list) or not 1 <= len(numbers) <= MAX_PRINT_RECORDS:
            raise PrintRequestError(f'每次请选择 1 至 {MAX_PRINT_RECORDS} 份证书')
        if any(not isinstance(n, str) or not n.strip() for n in numbers) or len(set(numbers)) != len(numbers):
            raise PrintRequestError('证书编号为空或重复，请核对')
        # The legacy alias can identify both an old empty session and a named session.
        # Treat any ambiguity, deletion or withdrawal as a review item, never a silent substitution.
        requested = set(numbers)
        found = {}
        review_groups = set()
        event_numbers = set()
        with data_store.db.transaction() as conn:
            if 'guard' in packet:
                self._check_external_scope(conn, sid, numbers, packet['guard'])
            sessions = (sid, '' if sid == 'legacy-import' else sid)
            legacy = legacy_snapshots(conn, sessions=sessions)
            for row in conn.execute(f"""
                SELECT {', '.join(PRINT_COLUMNS)}, session_id, is_withdrawn, import_id
                FROM certificates WHERE session_id IN (?,?)
            """, sessions):
                number = row['cert_number']
                if number not in requested:
                    continue
                if number in found:
                    raise PrintRequestError('历史批次存在重号，请先在证书管理中核对', 409)
                if row['is_withdrawn'] not in (None, 0, '0', '') or '退赛' in (row['award'] or ''):
                    found[number] = None
                else:
                    found[number], review_group = print_values(row, legacy)
                    if (row['import_id'] or '').startswith('event:'):
                        event_numbers.add(number)
                    if review_group:
                        review_groups.add(number)
            results = issued_reviews(conn, sid, event_numbers)
        if len(found) != len(numbers):
            raise PrintRequestError('本次名单中有证书已删除或换批，请刷新证书管理后重试', 409)
        response = {'success': True, 'columns': list(PRINT_COLUMNS.values()),
                    'rows': [found[n] for n in numbers if found[n] is not None],
                    'withdrawn': [n for n in numbers if found[n] is None]}
        if review_groups:
            response['reviewGroups'] = [n for n in numbers if n in review_groups]
        if results:
            response['reviewResults'] = [{'certNumber': n, 'version': results[n]} for n in numbers if n in results]
        return _ok(response, headers={'Cache-Control': 'no-store'})

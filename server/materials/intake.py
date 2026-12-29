"""Confirmed batches are copied one file at a time. Originals never leave the client."""
import os
import uuid

from server.archive.taxonomy import PLAYER_INDEX, resolve_subdir_for_type
from server.database.store import data_store
from server.materials.metadata import store_material_file, undo_intake
from server.resources.file_names import _compose_filename, _parse_multipart, _safe_under, valid_entity_name
from server.resources.http import _json_body, _ok
from server.resources.access import authorize as _perm
from server.resources.locations import get_archives_dir

TOP = PLAYER_INDEX.partition('/')[0]
EXTENSIONS = set('pdf doc docx xls xlsx txt csv jpg jpeg png gif webp heic bmp tif tiff '
                 'mp3 wav m4a flac aac ogg mp4 mov avi mkv webm wmv m4v'.split())


def player_directory(root, player_id):
    if not isinstance(player_id, str) or not player_id or len(player_id.encode()) > 100:
        return None
    return _safe_under(root, *PLAYER_INDEX.split('/'), 'id-' + player_id.encode().hex())


def _error(message, status=400):
    return _ok({'success': False, 'message': message}, status)


def intake(ctx, undo=False):
    for module, action in [('players', 'edit'), ('resources', 'delete' if undo else 'edit')]:
        if (error := _perm(ctx, module, action)):
            return error
    user = ctx['user']
    actor = user.get('user_id') or user.get('id') or user['username']
    if undo:
        fields = _json_body(ctx)
        if not isinstance(fields, dict):
            return _error('撤销参数无效')
    else:
        headers = {k.lower(): v for k, v in ctx.get('headers', {}).items()}
        fields, filename, content = _parse_multipart(ctx.get('body', b''), headers.get('content-type', ''))
        if not filename or not content or os.path.splitext(filename)[1].lower()[1:] not in EXTENSIONS:
            return _error('请选择非空的文档、图片、音频或视频')
    pid = fields.get('playerId')
    base = player_directory(get_archives_dir(), pid)
    material = fields.get('materialType')
    if not base or not valid_entity_name(material) or len(material) > 80:
        return _error('请确认选手和资料类型')
    directory = _safe_under(base, resolve_subdir_for_type(TOP, material))
    if not directory:
        return _error('资料目录无效')
    if undo:
        name = fields.get('fileName')
        if not valid_entity_name(name):
            return _error('文件名无效')
        if not undo_intake(os.path.join(directory, name), actor, fields.get('receipt')):
            return _error('文件已变更、已撤销或不属于本次整理，未移动', 409)
        return _ok({'success': True})

    row = data_store.db.fetchone('SELECT name,stage,org_id,project_id FROM players WHERE id=?', (pid,))
    if not row or any((row[k] or '') != fields.get(field, '') for k, field in (
            ('name', 'playerName'), ('stage', 'stage'), ('org_id', 'orgId'), ('project_id', 'projectId'))):
        return _error('选手信息或赛段已变动，请刷新后重新匹配', 409)
    stage = row['stage'] or ''
    if not valid_entity_name(row['name']) or (stage and not valid_entity_name(stage)):
        return _error('请先修正姓名或赛段中的特殊字符')
    final = _compose_filename(filename, material, row['name'], stage)
    if not valid_entity_name(final) or len(final) > 180:
        return _error('整理后的文件名无效或过长')
    receipt = uuid.uuid4().hex
    saved = store_material_file(directory, final, content, material, stage,
                                intake={'actor': actor, 'receipt': receipt})
    if not saved:
        return _ok({'success': True, 'duplicate': True})
    return _ok({'success': True, 'fileName': saved, 'receipt': receipt})

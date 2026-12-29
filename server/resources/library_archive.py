"""Create a readable, immutable archive copy from one saved business record."""
import hashlib
import json
import os
import re
import sqlite3
import stat
import tempfile
import threading
import unicodedata

from server.archive.scan import InvalidPath, resolve, valid_name
from server.database import libraries
from server.database.store import data_store
from server.resources.access import authorize
from server.resources.http import _json_body, _ok
from server.resources.locations import get_archives_dir
from server.utils.permissions import has_permission


_ACCESS = (('knowledge', 'view'), ('knowledge', 'edit'), ('resources', 'edit'))
_KEYS = {'id', 'libraryId', 'updatedAt'}
_TOP = '05_知识资源'
_WRITE = threading.Lock()
_OLD_LABELS = {
    'goal': '目标', 'prerequisites': '前置条件', 'steps': '步骤', 'verification': '验证',
    'phenomenon': '现象', 'rootCause': '根因', 'solution': '对策', 'prevention': '预防',
    'background': '背景', 'process': '过程', 'result': '结果', 'retrospect': '复盘',
    'point': '要点', 'note': '说明', 'source': '来源', 'summary': '摘要', 'url': '链接', 'body': '正文',
}
_LOCAL_PATH = re.compile(
    r'(?:file:/{1,3}|(?<![a-z0-9])(?:[a-z]:[\\/]|\\\\|~[\\/]|/(?:home|users|root|private|mnt|volumes|tmp)/))'
    r'[^\r\n，。；]*', re.I)


def _text(value):
    if not isinstance(value, (str, int, float)):
        return ''
    return _LOCAL_PATH.sub('〔本地路径已省略〕', str(value).replace('\0', ''))


def _name(value, fallback):
    name = unicodedata.normalize('NFKC', _text(value))
    name = re.sub(r'[/\\:<>"|?*%\x00-\x1f\u202a-\u202e\u2066-\u2069]+|\.{2,}', '_', name)
    name = name[:48].strip(' .\t')
    reserved = re.match(r'^(?:CONIN\$|CONOUT\$|CON|PRN|AUX|NUL|COM\d|LPT\d)\s*(\.|$)', name, re.I)
    return name if valid_name(name) and not reserved else fallback


def _document(row, library, legacy):
    # Allowlist the visible text only. Do not resolve links, copy free-form
    # metadata, or reveal fields retired from a user-defined library.
    tags = row.get('tags')
    if isinstance(tags, list):
        tags = '、'.join(_text(tag) for tag in tags if isinstance(tag, str))
    headers = [('标题', row.get('title')), ('资料库', library['name']), ('作者', row.get('author')),
               ('标签', tags), ('创建时间', row.get('createdAt') or row.get('date')),
               ('更新时间', row.get('updatedAt'))]
    lines = [label + '　' + (_text(value) or '—') for label, value in headers]
    fields = row.get('fields') or {}
    if legacy and isinstance(fields, str):
        fields = {'body': fields}
    if not isinstance(fields, dict):
        raise ValueError('资料字段无效')
    labels = {item['key']: item['label'] for item in library['fields']}
    if legacy:
        for key in fields:
            if re.fullmatch('[a-zA-Z][a-zA-Z0-9_]{0,63}', key):
                labels.setdefault(key, _OLD_LABELS.get(key, key))
    for key, label in labels.items():
        lines.extend(('', '【' + _text(label) + '】', _text(fields.get(key)) or '—'))
    lines.extend(('', '【备注】', _text(row.get('description')) or '—', ''))
    return '\n'.join(lines).encode('utf-8')


def _same_copy(path, content):
    info = os.lstat(path)
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size != len(content):
        return False
    with open(path, 'rb') as stream:
        return os.path.samestat(info, os.fstat(stream.fileno())) and stream.read(len(content) + 1) == content


def _publish(root, relative, content):
    # Resolve every component, including junctions, before creating folders
    # and again before publishing. Never truncate an existing destination.
    folder = relative.rpartition('/')[0]
    directory = resolve(root, folder)
    os.makedirs(directory, exist_ok=True)
    target = resolve(root, relative)
    if os.path.lexists(target):
        if _same_copy(target, content):
            return True
        raise FileExistsError
    temporary = tempfile.NamedTemporaryFile(dir=directory, prefix='.archive-', delete=False)
    pending = folder + '/' + os.path.basename(temporary.name)
    identity = os.fstat(temporary.fileno())
    try:
        with temporary as stream:
            stream.write(content)
        target = resolve(root, relative)
        source = resolve(root, pending)
        if not os.path.samestat(identity, os.lstat(source)):
            raise InvalidPath('暂存文件已变更')
        # Windows rename fails if the target already exists. POSIX rename
        # overwrites it, so publish the completed file by exclusive link.
        if os.name == 'nt':
            os.rename(source, target)
        else:
            os.link(source, target)
        return False
    except FileExistsError:
        if _same_copy(resolve(root, relative), content):
            return True
        raise
    finally:
        try:
            source = resolve(root, pending)
            if os.path.samestat(identity, os.lstat(source)):
                os.unlink(source)
        except FileNotFoundError:
            pass


def _error(status, message):
    return _ok({'success': False, 'message': message}, status)


def archive_record(ctx):
    for module, action in _ACCESS:
        if denied := authorize(ctx, module, action, has_permission):
            return denied
    request = _json_body(ctx)
    if (ctx.get('query_params') or not isinstance(request, dict) or request.keys() != _KEYS
            or not all(isinstance(v, str) and '\0' not in v for v in request.values())
            or not request['id'].strip() or not re.fullmatch('lib_[a-z0-9_]{1,60}', request['libraryId'])):
        return _error(400, '请提供资料编号、所属资料库编号和原更新时间。')
    try:
        with data_store.db.transaction() as conn:
            row = data_store.knowledge.get_by_id(request['id'])
            if not row:
                return _error(404, '资料已不存在，请刷新资料库。')
            legacy = row['type'] in libraries.LEGACY_BUCKETS
            kind = 'lib_history' if legacy else row['type']
            if request['libraryId'] != kind or request['updatedAt'] != (row.get('updatedAt') or ''):
                return _error(409, '资料已经更改或移动，请刷新并核对后再归档。')
            library = next((item for item in libraries.definitions(conn) or [] if item['id'] == kind), None)
            if not library and legacy:
                library = {'name': '历史资料', 'fields': []}
            if not library:
                return _error(409, '所属资料库已变更，请刷新后重试。')

        content = _document(row, library, legacy)
        identity = json.dumps([kind, request['id']]).encode('utf-8')
        suffix = hashlib.sha256(identity + b'\0' + content).hexdigest()[:16]
        folder = '03_经验总结' if kind == 'lib_reviews' else '04_业务资料/' + _name(library['name'], '资料库')
        relative = f"{_TOP}/{folder}/{_name(row['title'], '资料')}-{suffix}.txt"
        with _WRITE:
            reused = _publish(get_archives_dir(), relative, content)
        return _ok({'success': True, 'relativePath': relative, 'reused': reused})
    except InvalidPath:
        return _error(409, '归档位置无效或包含链接，请检查归档目录。')
    except (FileExistsError, NotADirectoryError, IsADirectoryError):
        return _error(409, '归档位置已被其他内容占用，未覆盖原文件。请检查后重试。')
    except (ValueError, TypeError, KeyError):
        return _error(400, '资料内容或字段格式无效，请检查后重试。')
    except (OSError, sqlite3.Error):
        return _error(500, '无法生成归档副本，请检查归档目录、写入权限和可用空间。')

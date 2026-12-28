"""One short-lived metadata index for the local resource library. No file contents."""
from collections import Counter
from operator import itemgetter
import os
import stat
import threading
import time

from server.resources.file_names import _safe_rel
from server.resources.http import _qp

_DEFAULTS = (('image', 'images'), ('video', 'videos'), ('document', 'documents'), ('audio', 'audios'))
_EXTENSIONS = {
    ext: kind for kind, suffixes in (
        ('image', 'jpg jpeg png gif bmp svg webp'),
        ('video', 'mp4 avi mov wmv flv mkv'),
        ('document', 'pdf doc docx xls xlsx ppt pptx txt csv'),
        ('audio', 'mp3 wav flac aac ogg'),
    ) for ext in suffixes.split()
}
_SORTS = {
    'date-desc': (itemgetter('modifiedTime'), True),
    'date-asc': (itemgetter('modifiedTime'), False),
    'name': (lambda row: row['name'].casefold(), False),
    'size': (itemgetter('size'), True),
}


def categories(config):
    items = config.get('resourceCategories')
    if not isinstance(items, list) or not items:
        return _DEFAULTS
    result = []
    for item in items:
        if not isinstance(item, dict):
            continue
        key, folder = item.get('id'), item.get('folder')
        if not isinstance(key, str) or key in ('project', 'player', 'organization', 'all'):
            continue
        folder = folder.strip('/') if isinstance(folder, str) else ''
        result.append((key, 'audios' if key == 'audio' and folder == 'audio' else folder))
    return tuple(result)


def _link(info):
    return (stat.S_ISLNK(info.st_mode)
            or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def library_path(root, rel):
    """Require a literal relative path. Never follow an intermediate link or junction."""
    if not isinstance(rel, str) or not rel or rel.startswith(('/', '\\')):
        return None
    target = root
    for part in rel.replace('\\', '/').split('/'):
        if (not part or part != part.strip().rstrip('.') or ':' in part
                or any(ord(c) < 32 for c in part)):
            return None
        target = os.path.join(target, part)
        try:
            if _link(os.lstat(target)):
                return None
        except FileNotFoundError:
            continue
        except OSError:
            return None
    return target


def scan(root, folder=''):
    """Preserve the legacy walk order and one-level folder mode. Stat each entry once."""
    base = library_path(root, folder) if folder else root
    if not base:
        raise ValueError('非法路径')
    rows, skipped = [], 0
    stack = [(base, folder)]
    while stack:
        directory, prefix = stack.pop()
        try:
            with os.scandir(directory) as entries:
                entries = sorted(entries, key=lambda entry: entry.name)
        except FileNotFoundError:
            if directory != base:
                skipped += 1
            continue
        except OSError:
            if directory == base:
                raise
            skipped += 1
            continue
        children = []
        for entry in entries:
            try:
                info = entry.stat(follow_symlinks=False)
            except OSError:
                skipped += 1
                continue
            is_dir = stat.S_ISDIR(info.st_mode)
            if _link(info) or not (is_dir or stat.S_ISREG(info.st_mode)):
                skipped += 1
                continue
            rel = f'{prefix}/{entry.name}' if prefix else entry.name
            if is_dir and not folder:
                children.append((entry.path, rel))
                continue
            rows.append({'name': entry.name, 'path': rel, 'size': 0 if is_dir else info.st_size,
                         'modifiedTime': int(info.st_mtime * 1000), 'type': 'folder' if is_dir else 'file'})
        stack.extend(reversed(children))
    return rows, skipped


class _Snapshot:
    def __init__(self, root, groups):
        self.key = (root, groups)
        self.rows, self.skipped = scan(root)
        self.counts = Counter()
        self.size = 0
        self.order = None
        self.ordered = []
        self.members = {}
        # Classify a directory once, including nested custom folders. Unfiled items use the extension.
        folders = {}
        ids = {key for key, _ in groups}
        for row in self.rows:
            folder = row['path'].rpartition('/')[0]
            if folder not in folders:
                folders[folder] = tuple(key for key, name in groups
                                        if name and f'/{name}/' in f'/{folder}/')
            matches = folders[folder]
            if not matches:
                kind = _EXTENSIONS.get(row['name'].rsplit('.', 1)[-1].lower(), 'other')
                matches = (kind,) if kind in ids else ()
            self.members[row['path']] = matches
            self.counts.update(matches)
            self.size += row['size']
        self.created = time.monotonic()

    def ordered_by(self, sort):
        if self.order != sort:
            key, reverse = _SORTS[sort]
            self.ordered = sorted(self.rows, key=key, reverse=reverse)
            self.order = sort
        return self.ordered


class ResourceCatalog:
    """Reuse a single bounded index across requests. No polling, per-search cache or worker."""
    def __init__(self, ttl=30, limit=50000):
        self.ttl = ttl
        self.limit = limit
        self.lock = threading.Lock()
        self.snapshot = None

    def invalidate(self):
        with self.lock:
            self.snapshot = None

    def expire(self):
        # Called by the existing HTTP server loop. Never wait behind a directory scan.
        view = self.snapshot
        if view and time.monotonic() - view.created >= self.ttl and self.lock.acquire(blocking=False):
            try:
                if self.snapshot is view:
                    self.snapshot = None
            finally:
                self.lock.release()

    def page(self, root, groups, ctx):
        try:
            number = int(_qp(ctx, 'page', '1'))
            size = int(_qp(ctx, 'pageSize', '20'))
        except (ValueError, TypeError):
            raise ValueError('分页参数无效') from None
        sort = _qp(ctx, 'sort', 'date-desc')
        query = _qp(ctx, 'q').strip().casefold()
        category = _qp(ctx, 'category', 'all')
        if number < 1 or not 1 <= size <= 100 or sort not in _SORTS or len(query) > 256:
            raise ValueError('分页、排序或搜索参数无效')
        if category != 'all' and not any(key == category for key, _ in groups):
            raise ValueError('资源分类已变化，请刷新分类')
        previous = self.snapshot
        with self.lock:
            view = self.snapshot
            if (not view or view.key != (root, groups) or time.monotonic() - view.created >= self.ttl
                    or (_qp(ctx, 'refresh') == '1' and view is previous)):
                view = _Snapshot(root, groups)
                self.snapshot = view if len(view.rows) <= self.limit else None
            rows = view.ordered_by(sort)
        if category != 'all':
            rows = [row for row in rows if category in view.members[row['path']]]
        if query:
            rows = [row for row in rows if query in row['path'].casefold()]
        total = len(rows)
        number = min(number, max(1, (total + size - 1) // size))
        offset = (number - 1) * size
        return {'success': True, 'page': number, 'pageSize': size, 'total': total,
                'files': rows[offset:offset + size], 'counts': dict(view.counts),
                'fileCount': len(view.rows), 'totalBytes': view.size, 'skipped': view.skipped}


catalog = ResourceCatalog()


def list_library(root, ctx, config):
    folder = _safe_rel(_qp(ctx, 'folder'))
    if folder is None:
        raise ValueError('非法路径')
    if 'page' in ctx.get('query_params', {}) or 'pageSize' in ctx.get('query_params', {}):
        if folder:
            raise ValueError('分页仅支持整个素材库')
        return catalog.page(root, categories(config()), ctx)
    # Existing folder integrations expect a full, current list.
    return {'success': True, 'files': scan(root, folder)[0]}

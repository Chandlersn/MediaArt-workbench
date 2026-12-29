"""归档浏览、搜索与统计共用一次解码后的相对路径及同一遍历规则。"""

import heapq
import os
import re
import stat

from server.archive.taxonomy import ARCHIVE_TOP_DIRS, PLAYER_INDEX, PRINT_ARCHIVE_DIR
from server.archive.owners import matching_names


class InvalidPath(ValueError):
    pass


def valid_name(name):
    return (isinstance(name, str) and bool(name) and name == name.strip().rstrip('.')
            and not re.search(r'[/\\:<>"|?*\x00-\x1f]', name)
            and not re.match(r'^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', name, re.I))


def _link(info):
    # Windows 目录联接点不一定被识别为符号链接。
    return (stat.S_ISLNK(info.st_mode)
            or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def _reject_link(path):
    try:
        if _link(os.lstat(path)):
            raise InvalidPath('归档目录不支持链接或联接点')
    except FileNotFoundError:
        pass


def resolve(root, relative):
    """query 已由 HTTP 层解码。按字面量检查每层目录，也允许准备新建的路径。"""
    if not isinstance(relative, str):
        raise InvalidPath('归档路径必须是相对路径')
    target = root
    _reject_link(target)
    if relative:
        for part in relative.replace('\\', '/').split('/'):
            if not valid_name(part):
                raise InvalidPath('归档路径无效')
            target = os.path.join(target, part)
            _reject_link(target)
    return target


def protected(root, path):
    # realpath 也会展开 Windows 上已有目录的短文件名。
    relative = os.path.relpath(os.path.realpath(path), os.path.realpath(root))
    if relative == '.' or relative in ARCHIVE_TOP_DIRS:
        return True
    canonical = relative.replace(os.sep, '/')
    if canonical == PLAYER_INDEX or (canonical.rpartition('/')[0] == PLAYER_INDEX
                                     and os.path.isdir(path)):
        return True
    if not relative.startswith(PRINT_ARCHIVE_DIR + os.sep):
        return False
    # 只在修改打印归档时查留痕，保护实际打印件及其父目录，允许管理同目录的其他文件。
    from server.database.store import data_store
    key = os.path.normcase(relative)
    for row in data_store.db.fetchall("SELECT snapshot_path FROM print_logs WHERE snapshot_path <> ''"):
        stored = row['snapshot_path'].replace('\\', '/').removeprefix('MediaArt_Archives/')
        target = os.path.normcase(os.path.normpath(stored))
        if target == key or target.startswith(key + os.sep):
            return True
    return False


def _item(path, info, *, with_parent=False):
    parent, _, name = path.rpartition('/')
    row = {'name': name, 'path': path, 'type': 'folder'}
    if stat.S_ISREG(info.st_mode):
        row.update(type='file', size=info.st_size, modified=info.st_mtime)
    if with_parent:
        row['parent'] = parent
    return row


def _counts():
    return {'fileCount': 0, 'folderCount': 0, 'size': 0}


class ArchiveScan:
    """单次请求固定根目录。大目录只保留待扫描的目录和实际需要的结果。"""

    def __init__(self, root, folder):
        self.base = resolve(root, folder)
        self.prefix = folder.replace('\\', '/')
        self.partial = False

    def _entries(self, *, recursive, hidden=True):
        # 每项携带它所属的直接子目录。根层文件和根层目录本身不计入子目录小计。
        stack = [(self.base, self.prefix, None)]
        while stack:
            directory, prefix, child = stack.pop()
            try:
                if _link(os.lstat(directory)):
                    self.partial = True
                    continue
                with os.scandir(directory) as entries:
                    for entry in entries:
                        if (not hidden and entry.name.startswith('.')
                                and f'{prefix}/{entry.name}' != PLAYER_INDEX):
                            continue
                        try:
                            info = entry.stat(follow_symlinks=False)
                        except OSError:
                            self.partial = True
                            continue
                        is_dir = stat.S_ISDIR(info.st_mode)
                        if _link(info) or not (is_dir or stat.S_ISREG(info.st_mode)):
                            self.partial = True
                            continue
                        path = f'{prefix}/{entry.name}' if prefix else entry.name
                        if recursive and is_dir:
                            stack.append((entry.path, path, child or path))
                        yield path, info, child
            except OSError:
                self.partial = True

    def listing(self):
        rows = [_item(path, info) for path, info, _ in self._entries(recursive=False)]
        return sorted(rows, key=lambda item: item['name'])

    def count(self, recursive):
        # 兼容 count-files 的旧口径，recursive 只影响文件计数。
        folders = files = 0
        for _, info, child in self._entries(recursive=recursive):
            if stat.S_ISREG(info.st_mode):
                files += 1
            elif child is None:
                folders += 1
        return {'folders': folders, 'files': files}

    def search(self, query, limit=300, *, by_player=False):
        needle = query.strip().casefold()
        results = []
        truncated = False
        player_keys = None
        if needle:
            for path, info, _ in self._entries(recursive=True, hidden=False):
                parent, _, name = path.rpartition('/')
                if by_player and parent == PLAYER_INDEX and player_keys is None:
                    player_keys = matching_names(query.strip())
                if needle not in name.casefold() and not (
                        player_keys and parent == PLAYER_INDEX and name in player_keys):
                    continue
                if len(results) == limit:
                    truncated = True
                    break
                results.append(_item(path, info, with_parent=True))
        results.sort(key=lambda row: (row['type'] != 'folder', row['path']))
        return {'results': results, 'count': len(results), 'truncated': truncated}

    def summary(self):
        total = _counts()
        children = {}
        recent = []
        for path, info, child in self._entries(recursive=True):
            is_dir = stat.S_ISDIR(info.st_mode)
            if is_dir and child is None:
                children[path] = {'path': path, **_counts()}
            counts = (total, children[child]) if child else (total,)
            for values in counts:
                if is_dir:
                    values['folderCount'] += 1
                else:
                    values['fileCount'] += 1
                    values['size'] += info.st_size
            if not is_dir:
                # 最多保留八个结果，无需为整棵目录树分配记录或排序。
                key = (info.st_mtime, path, info)
                if len(recent) < 8:
                    heapq.heappush(recent, key)
                elif key > recent[0]:
                    heapq.heapreplace(recent, key)
        return {
            **total, 'partial': self.partial,
            'children': [children[path] for path in sorted(children)],
            'recent': [_item(path, info, with_parent=True)
                       for _, path, info in sorted(recent, reverse=True)],
        }

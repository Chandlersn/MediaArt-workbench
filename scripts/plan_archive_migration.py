"""Generate a read-only ownership report from an exported snapshot and a copied archive."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sys
import unicodedata

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.archive.taxonomy import ENTITY_LEVEL_DIRS


def folder_key(name):
    return unicodedata.normalize('NFC', name).rstrip(' .').casefold()


def legacy_name(name):
    # Old upload paths may have silently used only the last component.
    leaf = name.replace('\\', '/').split('/')[-1]
    return re.sub(r'[<>:"|?*\x00-\x1f]', '_', leaf).replace('..', '').strip().strip('.')


def linked(path):
    return path.is_symlink() or getattr(path, 'is_junction', lambda: False)()


def plan(snapshot, root):
    """Only propose a destination after exact single-owner and directory matches."""
    if not root.is_dir() or linked(root):
        raise ValueError('请指定普通归档目录的副本')
    for section, category in zip(('projects', 'players', 'organizations'), ENTITY_LEVEL_DIRS):
        rows = snapshot.get(section)
        if not isinstance(rows, list):
            raise ValueError(f'缺少完整的 {section} 名单')
        owners, folders = defaultdict(list), defaultdict(list)
        ids = set()
        for row in rows:
            key, name = row.get('id'), row.get('name')
            if key is None or not str(key) or str(key) in ids or not isinstance(name, str):
                raise ValueError(f'{section} 记录缺少有效 ID、名称或存在重复 ID')
            ids.add(str(key))
            owners[folder_key(legacy_name(name))].append({'id': str(key), 'name': name})
        directory = root / category
        if linked(directory):
            raise ValueError(f'请先核对链接目录 {category}')
        if directory.exists():
            for entry in directory.iterdir():
                if linked(entry) or entry.is_dir():
                    folders[folder_key(entry.name)].append(entry)
        for key in sorted(owners.keys() | folders.keys()):
            people, sources = owners[key], folders[key]
            target = None
            if not people:
                status = '无对应记录'
            elif not sources:
                status = '无对应目录'
            elif len(people) != 1 or len(sources) != 1 or linked(sources[0]):
                status = '需人工核对'
            elif sources[0].name != people[0]['name']:
                status = '名称有变化'
            else:
                # Use a new root, never a child of the live name-based directories.
                encoded = people[0]['id'].encode('utf-8').hex()
                if len(encoded) > 240:
                    status = 'ID 过长'
                else:
                    status = '待确认'
                    target = f'{category}/id-{encoded}'
            yield {'section': section, 'owners': people,
                   'sources': sorted(f'{category}/{item.name}' for item in sources),
                   'status': status, 'proposedRelativePath': target}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshot', type=Path, required=True)
    parser.add_argument('--archive', type=Path, required=True)
    args = parser.parse_args()
    snapshot = json.loads(args.snapshot.read_text(encoding='utf-8-sig'))
    report = list(plan(snapshot, args.archive))
    print(json.dumps(report, ensure_ascii=False, indent=2))

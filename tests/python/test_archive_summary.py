"""Exercise the archive HTTP contract on temporary directories with the real router."""
from collections import Counter
from importlib import import_module
import os
from pathlib import Path
import platform

import pytest

from test_business_workflow import workflow_api
from test_material_file_lifecycle import directory_link


def archive_root():
    return Path(import_module('server.archive.routes').ARCHIVE_DIR)


def read(api, endpoint, **query):
    reply = api.response('/api/' + endpoint, query=query)
    assert reply['status'] == 200, reply['body']
    return reply['body']


def test_summary_scans_each_directory_once_and_reports_descendant_totals(workflow_api, monkeypatch):
    api = workflow_api
    root = archive_root()
    base = root / '资料'
    nested = base / '甲' / '现场'
    empty = base / '乙'
    nested.mkdir(parents=True)
    empty.mkdir()
    paths = [base / '首份.txt', base / '甲' / '记录.txt'] + [nested / f'记录{i}.txt' for i in range(9)]
    for index, path in enumerate(paths):
        path.write_bytes(b'X' * (index + 1))
        stamp = 1600000000 + index
        os.utime(path, (stamp, stamp))
    visited = Counter()
    scandir = os.scandir

    def instrument(directory):
        visited[Path(directory)] += 1
        return scandir(directory)

    with monkeypatch.context() as patch:
        patch.setattr(os, 'scandir', instrument)
        listed = read(api, 'list-archives', folder='资料')
        assert visited == {base: 1}
        visited.clear()
        result = read(api, 'archive-summary', folder='资料')
        assert visited == {base: 1, base / '甲': 1, empty: 1, nested: 1}
    assert len(listed) == 3
    assert result['fileCount'] == 11 and result['size'] == 66
    assert result['folderCount'] == 3 and result['partial'] is False
    assert sorted(result['children'], key=lambda row: row['fileCount']) == [
        dict(path='资料/乙', fileCount=0, folderCount=0, size=0),
        dict(path='资料/甲', fileCount=10, folderCount=1, size=65),
    ]
    assert [row['name'] for row in result['recent']] == [path.name for path in reversed(paths[-8:])]
    assert result['recent'][0] == dict(name='记录8.txt', type='file', size=11, modified=1600000010,
                                        path='资料/甲/现场/记录8.txt', parent='资料/甲/现场')
    assert read(api, 'count-files', folder='资料') == {'folders': 2, 'files': 1}
    assert read(api, 'count-files', folder='资料', recursive='true') == {'folders': 2, 'files': 11}
    assert read(api, 'archive-summary', folder='资料/乙') == dict(
        fileCount=0, folderCount=0, size=0, partial=False, children=[], recent=[])


def test_archive_permissions_and_top_level_labels(workflow_api, monkeypatch):
    api = workflow_api
    assert api.response('/api/archive-summary', authenticated=False)['status'] == 401
    auth = import_module('server.utils.auth_middleware')
    monkeypatch.setattr(auth, 'has_permission', lambda role, module, action: (module, action) != ('resources', 'view'))
    assert api.response('/api/archive-summary')['status'] == 403
    taxonomy = read(api, 'archive-taxonomy')
    assert set(taxonomy['labels']) == set(taxonomy['topDirs'])
    assert taxonomy['labels']['05_知识资源'] == '业务资料文件'
    assert '业务资料库' in taxonomy['descriptions']['05_知识资源']
    assert '手工' in taxonomy['descriptions']['06_系统备份']
    assert (archive_root() / '05_知识资源').is_dir()


def test_archive_player_index_is_visible_searchable_and_protected(workflow_api, monkeypatch):
    api = workflow_api
    owners = import_module('server.archive.owners')
    index = '02_选手档案/.by-id'
    rows = [dict(id='学生1', name='同名甲'), dict(id='player-b', name='同名甲')]
    api.save(players=rows)
    for row in rows:
        path = archive_root() / index / ('id-' + row['id'].encode().hex()) / '照片'
        path.mkdir(parents=True)
        (path / '合影.jpg').write_bytes(b'jpg')
    listed = read(api, 'list-archives', folder=index)
    assert {item['playerId'] for item in listed} == {'学生1', 'player-b'}
    assert {item['playerName'] for item in listed} == {'同名甲'}
    assert read(api, 'search-archives', q='同名')['count'] == 2
    assert read(api, 'search-archives', q='合影')['count'] == 2
    detail = read(api, 'archive-summary', folder=listed[0]['path'])
    assert detail['playerId'] == detail['recent'][0]['playerId'] == listed[0]['playerId']
    for path in [index, listed[0]['path']]:
        api.json('/api/rename-folder', 'PUT', {'oldPath': path, 'newPath': '改名'}, status=403)
        api.json('/api/delete-folder', 'DELETE', query={'path': path}, status=403)
    monkeypatch.setattr(owners, 'has_permission', lambda *args: False)
    assert read(api, 'search-archives', q='同名')['count'] == 0
    assert all('playerName' not in item and 'playerId' not in item
               for item in read(api, 'archive-summary')['recent'] + read(api, 'list-archives', folder=index))


def test_literal_percent_names_and_live_root_switch(workflow_api, monkeypatch):
    api = workflow_api
    first = archive_root()
    literal = '会场%2F+ A'
    folder = first / literal
    folder.mkdir()
    (folder / '合同%20版本.txt').write_bytes(b'first')
    row, = read(api, 'list-archives', folder=literal)
    assert row['path'] == literal + '/合同%20版本.txt'
    assert read(api, 'archive-summary', folder=literal)['recent'] == [dict(row, parent=literal)]
    assert read(api, 'search-archives', folder=literal, q='%20')['results'] == [dict(row, parent=literal)]
    assert read(api, 'count-files', folder=literal)['files'] == 1
    api.json('/api/rename-file', 'PUT', {'path': row['path'], 'newName': '%41.txt'})
    assert (folder / '%41.txt').read_bytes() == b'first'
    second = api.root / '外部归档'
    second.mkdir()
    (second / '留存.txt').write_bytes(b'second')
    api.json('/api/config/archive-path', 'POST', {'path': str(second)})
    assert archive_root() == second
    assert [item['name'] for item in read(api, 'list-archives')] == ['留存.txt']
    assert read(api, 'archive-summary')['recent'][0]['parent'] == ''
    assert read(api, 'search-archives', q='留存')['count'] == 1
    assert read(api, 'search-archives', q='%41')['count'] == 0
    assert read(api, 'count-files', recursive='true') == {'files': 1, 'folders': 0}
    api.json('/api/rename-file', 'PUT', {'path': '留存.txt', 'newName': '现有.txt'})
    assert (second / '现有.txt').read_bytes() == b'second'
    assert (first / literal / '%41.txt').read_bytes() == b'first'
    opened = []
    monkeypatch.setattr(platform, 'system', lambda: 'Windows')
    monkeypatch.setattr(os, 'startfile', opened.append, raising=False)
    api.json('/api/open-archive', 'POST', {'path': ''})
    assert opened == [str(second)]


def test_directory_junctions_and_read_failures_do_not_escape_or_abort_scan(workflow_api, monkeypatch):
    api = workflow_api
    root = archive_root()
    base = root / '分组'
    blocked = base / '不可读'
    blocked.mkdir(parents=True)
    outside = api.root / '其他位置'
    outside.mkdir()
    (base / '保留.txt').write_bytes(b'keep')
    (blocked / '隐藏内容.txt').write_bytes(b'unreadable')
    (outside / '隐藏文件.txt').write_bytes(b'outside')
    link = base / '外部链接'
    directory_link(link, outside, api.root)
    try:
        scandir = os.scandir

        def restricted(directory):
            if Path(directory) == blocked:
                raise PermissionError('Denied')
            assert Path(directory) != link
            return scandir(directory)

        with monkeypatch.context() as patch:
            patch.setattr(os, 'scandir', restricted)
            summary = read(api, 'archive-summary', folder='分组')
            assert summary['partial'] is True
            assert summary['fileCount'] == 1 and summary['folderCount'] == 1 and summary['size'] == 4
            assert [r['name'] for r in summary['recent']] == ['保留.txt']
            assert read(api, 'search-archives', q='隐藏')['count'] == 0
            assert len(read(api, 'list-archives', folder='分组')) == 2
            assert read(api, 'count-files', folder='分组', recursive='true') == {'files': 1, 'folders': 1}
            for endpoint in ('archive-summary', 'list-archives', 'count-files', 'search-archives'):
                reply = api.response('/api/' + endpoint, query={'folder': '分组/外部链接', 'q': '隐藏'})
                assert reply['status'] == 400
    finally:
        if link.is_symlink():
            link.unlink()
        else:
            link.rmdir()


def test_protect_reserved_folders_and_undo_user_folder_deletion(workflow_api):
    api = workflow_api
    root = archive_root()
    for target in ['', *read(api, 'archive-taxonomy')['topDirs']]:
        assert api.response('/api/delete-folder', 'DELETE', query={'path': target})['status'] == 403
        reply = api.response('/api/rename-folder', 'PUT', {'oldPath': target, 'newPath': '其他'})
        assert reply['status'] == 403
        assert (root / target).is_dir()
    for invalid in ('../outside', r'..\outside', '/etc', r'C:\outside', 'nested/../07_打印归档', 'NUL'):
        assert api.response('/api/archive-summary', query={'folder': invalid})['status'] == 400
    custom = root / '留存%2F'
    custom.mkdir()
    (custom / '合同.txt').write_bytes(b'keep')
    removed = api.json('/api/delete-folder', 'DELETE', query={'path': custom.name})
    assert removed['trash_id'] and not custom.exists()
    api.json('/api/trash/restore', 'POST', {'id': removed['trash_id']})
    assert (custom / '合同.txt').read_bytes() == b'keep'


@pytest.mark.parametrize('legacy', [False, True])
def test_protect_print_snapshot_and_ancestors_but_allow_other_files(workflow_api, legacy):
    api = workflow_api
    root = archive_root()
    printed = api.json('/api/print/archive', 'POST', {'title': '临时打印', 'html': '<p>测试</p>'})
    relative = printed['snapshotPath']
    path = root / relative
    assert path.is_file()
    if legacy:
        store = import_module('server.database.store').data_store
        with store.db.transaction() as conn:
            conn.execute('UPDATE print_logs SET snapshot_path = ?', ('MediaArt_Archives/' + relative,))
    assert api.response('/api/rename-file', 'PUT', {'path': relative, 'newName': '改名.html'})['status'] == 403
    for folder in [path.parent, path.parent.parent]:
        rel = folder.relative_to(root).as_posix()
        assert api.response('/api/delete-folder', 'DELETE', query={'path': rel})['status'] == 403
        assert api.response('/api/rename-folder', 'PUT', {'oldPath': rel, 'newPath': '改名'})['status'] == 403
    other = path.with_name('其他.html')
    other.write_bytes(b'other')
    api.json('/api/rename-file', 'PUT', {'path': other.relative_to(root).as_posix(), 'newName': '用户资料.html'})
    assert other.with_name('用户资料.html').is_file() and path.is_file()

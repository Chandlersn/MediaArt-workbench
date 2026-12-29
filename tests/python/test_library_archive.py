"""Isolated HTTP and filesystem checks for business record archive copies."""
import os
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module

from test_business_workflow import workflow_api


URL = '/api/data/archive-record'
LIB = dict(id='lib_reviews', name='项目复盘', group='项目', desc='', icon='folder', color='#123abc',
           position=0, fields=[
               dict(key='how', label='经验', kind='textarea', required=False),
               dict(key='what', label='结果', kind='text', required=False),
           ])
ROW = dict(id='record/../ 1?', title='冬季展演', author='示例甲', tags=['复盘', '交付'],
           createdAt='2026-12-20', updatedAt='2026-12-21T09:22:56.123Z', description='本次备注',
           links=[dict(type='project', id='abc', name='未授权的关联对象')],
           fields={'what': '正常交付', 'how': '分组\n复核', 'retired': '已删除字段'})
REQUEST = dict(id=ROW['id'], libraryId=LIB['id'], updatedAt=ROW['updatedAt'])


def _save(api, library=LIB, row=ROW):
    api.save(knowledge={'libraries': [library], library['id']: [row]})


def _archive(api, payload=REQUEST, **kwargs):
    return api.json(URL, 'POST', payload, **kwargs)


def test_review_copy_uses_saved_text_in_schema_order_is_idempotent_and_preserves_versions(workflow_api):
    api = workflow_api
    _save(api)
    old = api.snapshot()['knowledge']
    result = _archive(api)
    assert set(result) == {'success', 'relativePath', 'reused'} and not result['reused']
    assert result['relativePath'].startswith('05_知识资源/03_经验总结/冬季展演-')
    path = api.root / 'MediaArt_Archives' / result['relativePath']
    assert path.suffix == '.txt'
    text = path.read_text(encoding='utf-8')
    assert all(s in text for s in ['冬季展演', '示例甲', '复盘、交付', '分组\n复核', '正常交付',
                                   ROW['createdAt'], ROW['updatedAt'], '本次备注'])
    assert text.index('经验') < text.index('结果') < text.index('本次备注')
    assert all(s not in text for s in ['未授权的关联对象', '已删除字段', ROW['id'], str(api.root)])
    modified = path.stat().st_mtime_ns
    assert _archive(api) == dict(result, reused=True)
    assert path.stat().st_mtime_ns == modified
    assert api.snapshot()['knowledge'] == old
    _save(api, row=dict(ROW, updatedAt='2026-12-22', description='第二版'))
    _archive(api, status=409)
    new = _archive(api, dict(REQUEST, updatedAt='2026-12-22'))
    assert new['relativePath'] != result['relativePath'] and not new['reused']
    assert path.read_text(encoding='utf-8') == text
    assert '第二版' in (api.root / 'MediaArt_Archives' / new['relativePath']).read_text(encoding='utf-8')


def test_custom_library_uses_current_root_and_sanitizes_paths_and_names(workflow_api):
    api = workflow_api
    lib = dict(LIB, id='lib_venue', name='../NUL\\报告:场地? ')
    _save(api, lib, dict(ROW, title='../../CON:a*?/\\7', description=(
        '保留网址 https://example.org/work\n本地 C:\\Users\\private\\notes.txt\n'
        '/home/private/notes.txt\n\\\\private\\share\\notes.txt\n末行')))
    root = api.root / '备用归档'
    api.json('/api/config/archive-path', 'POST', {'path': str(root)})
    path = _archive(api, dict(REQUEST, libraryId=lib['id']))['relativePath']
    parts = path.split('/')
    assert len(parts) == 4 and parts[:2] == ['05_知识资源', '04_业务资料']
    assert '场地' in parts[2] and all(char not in path for char in ['..', '*', '?', '\\', ':'])
    assert (root / path).resolve().is_relative_to(root.resolve())
    text = (root / path).read_text(encoding='utf-8')
    assert 'private' not in text and '末行' in text and 'https://example.org/work' in text
    assert not (api.root / 'MediaArt_Archives' / path).exists()


def test_archive_rejects_untrusted_input_and_checks_all_permissions_before_lookup(workflow_api, monkeypatch):
    api = workflow_api
    _save(api)
    _archive(api, authenticated=False, status=401)
    for bad in [[], {}, dict(REQUEST, path='chosen.txt'), dict(REQUEST, content='foreign'),
                dict(REQUEST, id=1), dict(REQUEST, updatedAt=None), dict(REQUEST, libraryId='../folder')]:
        _archive(api, bad, status=400)
    _archive(api, query={'path': 'other.txt'}, status=400)
    _archive(api, dict(REQUEST, id='absent'), status=404)
    _archive(api, dict(REQUEST, libraryId='lib_other'), status=409)
    _archive(api, dict(REQUEST, updatedAt=''), status=409)
    module = import_module('server.resources.library_archive')
    for required in [('knowledge', 'view'), ('knowledge', 'edit'), ('resources', 'edit')]:
        monkeypatch.setattr(module, 'has_permission', lambda role, key, action: (key, action) != required)
        _archive(api, dict(REQUEST, id='absent'), status=403)
    assert not list((api.root / 'MediaArt_Archives').rglob('*.txt'))


def test_copy_refuses_occupied_target_and_does_not_change_saved_row_on_disk_error(workflow_api, monkeypatch):
    api = workflow_api
    _save(api)
    saved = api.snapshot()['knowledge']
    path = api.root / 'MediaArt_Archives' / _archive(api)['relativePath']
    path.write_text('手工修改，请勿覆盖', encoding='utf-8')
    _archive(api, status=409)
    assert path.read_text(encoding='utf-8') == '手工修改，请勿覆盖'
    assert list(path.parent.iterdir()) == [path]
    path.rename(path.with_suffix('.old'))
    module = import_module('server.resources.library_archive')

    def fail(*args, **kwargs):
        raise PermissionError('private: ' + str(api.root))

    monkeypatch.setattr(module.os, 'rename' if os.name == 'nt' else 'link', fail)
    message = _archive(api, status=500)['message']
    assert '无法生成' in message and 'private:' not in message and str(api.root) not in message
    assert [p.suffix for p in path.parent.iterdir()] == ['.old']
    assert api.snapshot()['knowledge'] == saved


def test_archive_rejects_redirected_directory_even_when_windows_symlinks_are_unavailable(workflow_api, monkeypatch):
    api = workflow_api
    _save(api)
    target = api.root / 'MediaArt_Archives' / '05_知识资源'
    scanner = import_module('server.archive.scan')
    check = scanner._link
    info = target.stat()
    monkeypatch.setattr(scanner, '_link', lambda entry: os.path.samestat(info, entry) or check(entry))
    _archive(api, status=409)
    assert not list(target.rglob('*.txt'))


def test_legacy_record_with_no_timestamp_accepts_only_history_library(workflow_api):
    api = workflow_api
    api.save(knowledge={'guide': [dict(id='old', title='往期资料', updatedAt='', fields={'goal': '检查到账'})]})
    request = dict(id='old', updatedAt='', libraryId='lib_history')
    _archive(api, dict(request, libraryId='lib_reviews'), status=409)
    result = _archive(api, request)
    assert result['relativePath'].startswith('05_知识资源/04_业务资料/历史资料/')
    text = (api.root / 'MediaArt_Archives' / result['relativePath']).read_text(encoding='utf-8')
    assert '【目标】\n检查到账' in text


def test_concurrent_publication_creates_one_complete_copy(workflow_api):
    api = workflow_api
    module = import_module('server.resources.library_archive')
    data = '模拟复盘\n' * 1200
    _save(api, row=dict(ROW, description=data))

    def publish(_):
        try:
            return _archive(api)
        finally:
            module.data_store.db.close_connection()

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(publish, range(6)))
    assert sum(not item['reused'] for item in results) == 1
    assert len({item['relativePath'] for item in results}) == 1
    path = api.root / 'MediaArt_Archives' / results[0]['relativePath']
    assert data in path.read_text(encoding='utf-8')
    assert list(path.parent.iterdir()) == [path]

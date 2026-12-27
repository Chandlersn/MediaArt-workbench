"""Batch player scans through the authenticated router and temporary archive."""

import importlib
from pathlib import Path
from unittest.mock import patch

from test_business_workflow import workflow_api  # noqa: F401


SCAN = '/api/scan-player-files'
EMPTY = {'success': True, 'materials': []}


def scan(api, names):
    return api.json(SCAN, 'POST', {'names': names})['results']


def test_batch_matches_single_scans_in_request_order_with_one_metadata_read(workflow_api):
    api = workflow_api
    metadata = importlib.import_module('server.materials.metadata')
    for name, stage, kind in [('甲', '初赛', '报名表'), ('乙', '决赛', '作品集')]:
        api.upload('/api/upload', {
            'playerName': name, 'stage': stage, 'materialType': kind,
        }, 'scan.pdf', b'example')
    first = api.json(SCAN, query={'name': '甲'})
    second = api.json(SCAN, query={'name': '乙'})
    assert first['materials'][0]['type'] == '报名表'
    assert second['materials'][0]['stage'] == '决赛'
    assert scan(api, ['甲']) == [first]
    with patch.object(metadata, 'load_metadata', wraps=metadata.load_metadata) as read:
        assert scan(api, ['乙', '缺资料', '甲', '乙']) == [second, EMPTY, first, second]
        read.assert_called_once()


def test_batch_distinguishes_absent_directories_from_invalid_names(workflow_api):
    metadata = importlib.import_module('server.materials.metadata')
    invalid = ['', '  ', '..', '甲/乙', None, 3, {}]
    with patch.object(metadata, 'load_metadata', wraps=metadata.load_metadata) as read:
        results = scan(workflow_api, ['无资料', *invalid])
        read.assert_not_called()
    assert results[0] == EMPTY
    assert len(results) == 1 + len(invalid)
    for result in results[1:]:
        assert result['success'] is False
        assert result['message']
        assert 'materials' not in result


def test_batch_isolates_archive_read_failures(workflow_api, monkeypatch):
    api = workflow_api
    routes = importlib.import_module('server.materials.routes')
    api.upload('/api/upload', {
        'playerName': '可读取', 'materialType': '报名表', 'stage': '初赛',
    }, 'form.pdf', b'example')
    expected = api.json(SCAN, query={'name': '可读取'})
    original = routes._entries

    def entries(directory):
        if Path(directory).name == '不可读取':
            raise PermissionError('test-only failure')
        return original(directory)

    monkeypatch.setattr(routes, '_entries', entries)
    before, failed, after = scan(api, ['缺资料', '不可读取', '可读取'])
    assert before == EMPTY
    assert failed['success'] is False and failed['message']
    assert 'materials' not in failed
    assert after == expected


def test_batch_requires_login_and_enforces_request_limits(workflow_api):
    api = workflow_api
    denied = api.json(SCAN, 'POST', {'names': ['甲']}, authenticated=False, status=401)
    assert 'results' not in denied
    for payload in ({}, [], {'names': '甲'}, {'names': []}, {'names': ['甲'] * 501}):
        rejected = api.json(SCAN, 'POST', payload, status=400)
        assert rejected['success'] is False
    assert api.json(SCAN, 'POST', body=b'{', status=400)['success'] is False
    assert scan(api, ['无资料'] * 500) == [EMPTY] * 500


def test_nonrepresentable_owner_never_aliases_an_existing_folder(workflow_api):
    api = workflow_api
    api.upload('/api/upload', {'playerName': '夏季', 'materialType': '报名表'}, 'valid.pdf', b'valid')
    before = scan(api, ['夏季'])[0]
    routes = importlib.import_module('server.materials.routes')
    submit = importlib.import_module('server.submit.routes')
    for name in ('春季/夏季', '夏季.', '夏..季', '夏:季'):
        api.upload('/api/upload', {'playerName': name, 'materialType': '报名表'},
                   'wrong.pdf', b'wrong', status=400)
        assert not scan(api, [name])[0]['success']
        assert routes.MaterialsRouter().locate('player', name, before['materials'][0]['name']) is None
        assert submit._target_dir('player', name, '报名表') is None
    assert scan(api, ['夏季'])[0] == before


def test_read_only_archive_plan_flags_aliases_and_duplicate_owners(tmp_path):
    from scripts.plan_archive_migration import plan
    archive = tmp_path / '副本'
    for path in ('01_项目资料/夏季', '02_选手档案/同名', '02_选手档案/历史', '03_合作机构/合作方'):
        folder = archive / path
        folder.mkdir(parents=True)
        (folder / 'fixture').write_bytes(b'untouched')
    snapshot = {
        'projects': [{'id': '1', 'name': '夏季'}, {'id': '2', 'name': '春季/夏季'}],
        'players': [{'id': 'p1', 'name': '同名'}, {'id': 'p2', 'name': '同名'}],
        'organizations': [{'id': '../o', 'name': '合作方'}],
    }
    before = list(archive.rglob('*'))
    report = list(plan(snapshot, archive))
    assert [row['status'] for row in report].count('需人工核对') == 2
    assert [row['status'] for row in report].count('无对应记录') == 1
    assert [row['proposedRelativePath'] for row in report if row['proposedRelativePath']] == [
        '03_合作机构/id-2e2e2f6f']
    assert list(archive.rglob('*')) == before
    assert all(f.read_bytes() == b'untouched' for f in before if f.is_file())

"""Keep explicit archive file operations independent of the material library."""

import importlib
import os
from pathlib import Path

from test_business_workflow import workflow_api  # noqa: F401
from test_material_file_lifecycle import directory_link


def test_custom_archive_scope_and_same_library_path(workflow_api, monkeypatch):
    api = workflow_api
    folder = '08_自定义/签约%20材料'
    api.json('/api/create-folder', 'POST', {'path': folder}, status=201)
    archive = api.root / 'MediaArt_Archives' / folder
    library = api.root / 'resources' / folder
    fields = {'scope': 'archive', 'targetPath': folder, 'title': '合同'}
    saved = api.upload('/api/upload', fields, 'source.txt', b'original')
    relative = folder + '/合同.txt'
    assert saved['path'] == '合同.txt' and saved['relativePath'] == relative and not saved['renamed']
    assert (archive / '合同.txt').read_bytes() == b'original'
    assert not library.exists()
    copy = api.upload('/api/upload', fields, 'other.txt', b'revision')
    assert copy['path'] == '合同_2.txt' and copy['renamed']
    assert (archive / '合同_2.txt').read_bytes() == b'revision'

    api.upload('/api/upload', {**fields, 'scope': 'library'}, 'copy.txt', b'library')
    assert (library / '合同.txt').read_bytes() == b'library'
    routes = importlib.import_module('server.resources.routes')
    opened = []
    monkeypatch.setattr(routes, '_open_in_os', lambda path: opened.append(Path(path)) or True)
    for scope, expected in [('archive', b'original'), ('library', b'library')]:
        query = {'path': relative, 'scope': scope}
        response = api.response('/api/get-file', query=query)
        assert response['status'] == 200
        with response['body'].stream as handle:
            assert handle.read() == expected
        preview = api.json('/api/preview-text', query={**query, 'source': 'file'})
        assert preview['text'] == expected.decode()
        api.json('/api/open-resource', 'POST', {'path': relative}, query={'scope': scope})
    assert opened == [archive / '合同.txt', library / '合同.txt']
    api.json('/api/open-folder', 'POST', {'path': folder, 'scope': 'archive'})
    assert opened[-1] == archive

    query = {'path': relative, 'scope': 'archive'}
    removed = api.json('/api/delete-file', 'DELETE', query=query)
    api.json('/api/delete-file', 'DELETE', query=query, status=404)
    api.json('/api/get-file', query=query, status=404)
    api.json('/api/preview-text', query={**query, 'source': 'file'}, status=404)
    api.json('/api/open-resource', 'POST', query, status=404)
    assert len(opened) == 3 and (library / '合同.txt').read_bytes() == b'library'
    api.json('/api/trash/restore', 'POST', {'id': removed['trash_id']})
    assert (archive / '合同.txt').read_bytes() == b'original'


def test_archive_upload_rejects_missing_invalid_and_unavailable_locations(workflow_api):
    api = workflow_api
    fields = {'scope': 'archive', 'targetPath': '08_已移除'}
    api.upload('/api/upload', fields, 'a.txt', b'x', status=404)
    api.json('/api/open-folder', 'POST', {'scope': 'archive', 'path': fields['targetPath']}, status=404)
    api.upload('/api/upload', fields, 'a.txt', b'x', query={'scope': 'library'}, status=400)
    for bad in ('', '../outside', '/other', 'D:/other', '08_已移除/..', 'nul'):
        api.upload('/api/upload', {**fields, 'targetPath': bad}, 'a.txt', b'x', status=400)
    api.upload('/api/upload', {**fields, 'playerName': '张三'}, 'a.txt', b'x', status=400)
    api.upload('/api/upload', {**fields, 'scope': 'unknown'}, 'a.txt', b'x', status=400)
    assert not (api.root / 'resources' / '08_已移除').exists()
    assert not (api.root / 'MediaArt_Archives' / '08_已移除').exists()


def test_archive_links_cannot_be_used_to_upload_or_preview(workflow_api):
    api = workflow_api
    other = api.root / 'outside'
    other.mkdir()
    sentinel = other / 'keep.txt'
    sentinel.write_bytes(b'keep')
    link = api.root / 'MediaArt_Archives' / 'linked'
    try:
        directory_link(link, other, api.root)
        api.upload('/api/upload', {'scope': 'archive', 'targetPath': 'linked'}, 'keep.txt', b'x', status=400)
        query = {'path': 'linked/keep.txt', 'scope': 'archive'}
        api.json('/api/get-file', query=query, status=404)
        api.json('/api/preview-text', query={**query, 'source': 'file'}, status=404)
        api.json('/api/delete-file', 'DELETE', query=query, status=404)
        assert list(other.iterdir()) == [sentinel] and sentinel.read_bytes() == b'keep'
    finally:
        if link.exists():
            os.rmdir(link)


def test_archive_file_operations_keep_resource_permissions(workflow_api, monkeypatch):
    api = workflow_api
    fields = {'scope': 'archive', 'targetPath': '01_项目资料'}
    api.upload('/api/upload', fields, 'a.txt', b'x', status=401, authenticated=False)
    routes = importlib.import_module('server.resources.routes')
    rights = importlib.import_module('server.utils.permissions')
    monkeypatch.setattr(routes, 'has_permission', lambda *args: False)
    monkeypatch.setattr(rights, 'has_permission', lambda *args: False)
    query = {'path': '01_项目资料/a.txt', 'scope': 'archive'}
    api.upload('/api/upload', fields, 'a.txt', b'x', status=403)
    api.json('/api/get-file', query=query, status=403)
    api.json('/api/preview-text', query={**query, 'source': 'file'}, status=403)
    api.json('/api/delete-file', 'DELETE', query=query, status=403)
    api.json('/api/open-resource', 'POST', query, status=403)


def test_archive_keeps_existing_and_missing_print_snapshots_reserved(workflow_api):
    api = workflow_api
    result = api.json('/api/print/archive', 'POST', {'title': '证书', 'html': '<p>original</p>'})
    rel = result['snapshotPath']
    snapshot = api.root / 'MediaArt_Archives' / rel
    assert snapshot.read_text(encoding='utf-8') == '<p>original</p>'
    for scope in ('archive', ''):
        api.json('/api/delete-file', 'DELETE', query={'path': rel, 'scope': scope}, status=403)
    # A missing file still has a print-log reference and must not be replaced by an unrelated upload.
    snapshot.rename(snapshot.with_suffix('.saved'))
    fields = {'scope': 'archive', 'targetPath': rel.rpartition('/')[0]}
    saved = api.upload('/api/upload', fields, snapshot.name, b'other')
    assert saved['renamed'] and not snapshot.exists()
    assert (snapshot.parent / saved['path']).read_bytes() == b'other'

"""Measure actual API handlers in an isolated, synthetic workbench (directly or over loopback HTTP)."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import statistics
import sys
import tempfile
from time import perf_counter


@contextmanager
def local_http(token, db):
    import http.client
    from http.server import ThreadingHTTPServer
    from threading import Thread
    from server.main import WorkbenchHTTPRequestHandler

    class Handler(WorkbenchHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def finish(self):
            try:
                super().finish()
            finally:
                db.close_connection()

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as httpd:
        httpd.request_database = db

        def read(path, body=None):
            conn = http.client.HTTPConnection('127.0.0.1', httpd.server_port, timeout=15)
            try:
                headers = {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}
                conn.request('GET' if body is None else 'POST', path, body=body, headers=headers)
                response = conn.getresponse()
                assert response.status == 200, (response.status, response.read()[:240])
                return response.read()
            finally:
                conn.close()

        httpd.daemon_threads = False
        thread = Thread(target=httpd.serve_forever)
        thread.start()
        try:
            yield read
        finally:
            httpd.shutdown()
            thread.join()
            if hasattr(db, 'requests'):
                db.requests.close()


def benchmark_edits(store, router, token, args):
    """Compare the same note change through both save protocols, excluding encoding."""
    from math import ceil
    from server.search.index import search

    for mode in ('snapshot', 'single'):
        players = [{'id': str(i), 'name': f'选手{i}', 'note': '测试'} for i in range(args.rows)]
        assert store.save_all_data({'players': players})
        assert len(search(store.db, ['players'], '选手')) == 50
        data = store.load_all_data({'players'})
        data['_snapshot'] = True
        original = data['players'][0]
        conn = store.db.get_connection()
        samples = []
        for i in range(args.runs + 1):
            note = f'修订{i}'
            if mode == 'snapshot':
                data['players'][0]['note'] = note
                payload = data
            else:
                payload = {'_playerEdit': {'before': original, 'changes': {'note': note}}}
            body = json.dumps(payload, ensure_ascii=False).encode()
            ctx = {'path': '/api/data/save', 'method': 'POST', 'body': body,
                   'headers': {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}}
            baseline = conn.total_changes
            start = perf_counter()
            result = router.route_request(ctx)
            saved = perf_counter()
            changes = conn.total_changes - baseline
            assert result['status'] == 200 and result['body']['success'], result
            if mode == 'snapshot':
                data['_revisions'] = result['body']['_revisions']
            else:
                original = result['body']['player']
                assert original['note'] == note
            before_search = perf_counter()
            first = search(store.db, ['players'], '选手')
            second = perf_counter()
            warm = search(store.db, ['players'], '选手')
            end = perf_counter()
            assert len(first) == 50 and first == warm
            assert store.players.get_by_id(original['id'])['note'] == note
            if i:
                samples.append((len(body), changes, (saved - start) * 1000,
                                (second - before_search) * 1000, (end - second) * 1000))
        print(f'{mode}  median / p95', flush=True)
        for label, values in zip(('bytes', 'total_changes', 'save ms', 'first query ms',
                                  'warm query ms'), zip(*samples)):
            print(f'  {label:16} {statistics.median(values):12.3f} / '
                  f'{sorted(values)[ceil(0.95 * len(values)) - 1]:12.3f}', flush=True)
        assert search(store.db, ['players'], note)[0]['doc_id'] == original['id']


def benchmark_packing(store, router, token, args):
    """Toggle the same certificate through the ledger and delivery APIs."""
    from math import ceil

    headers = {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}
    conn = store.db.get_connection()
    for mode in ('snapshot', 'pack'):
        rows = [{'sessionId': 'batch', 'certNumber': f'ZS-{i:05}', 'playerName': f'选手{i}',
                 'orgName': '青禾艺术', 'award': '金奖', 'packed': '未打包'} for i in range(args.rows)]
        assert store.save_all_data({'certificates': rows})
        path = '/api/data/save' if mode == 'snapshot' else '/api/data/delivery'
        if mode == 'snapshot':
            payload = store.load_all_data({'certificates'})
            payload['_snapshot'] = True
        else:
            state = router.route_request({'method': 'GET', 'path': path, 'headers': headers})
            assert state['status'] == 200 and len(state['body']['certificates']) == args.rows
            version = state['body']['certificates'][0]['version']
        samples = []
        for i in range(args.runs + 1):
            packed = i % 2 == 0
            label = '已打包' if packed else '未打包'
            if mode == 'snapshot':
                payload['certificates'][0]['packed'] = label
            else:
                payload = {'action': 'pack', 'sessionId': 'batch', 'certNumber': 'ZS-00000',
                           'receivingOrg': '青禾艺术', 'packed': packed, 'version': version}
            body = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode()
            ctx = {'path': path, 'method': 'POST', 'body': body, 'headers': headers}
            baseline = conn.total_changes
            start = perf_counter()
            result = router.route_request(ctx)
            elapsed = (perf_counter() - start) * 1000
            assert result['status'] == 200 and result['body']['success'], result
            if mode == 'snapshot':
                payload['_revisions'] = result['body']['_revisions']
            else:
                version = result['body']['certificate']['version']
            assert store.db.fetchval("SELECT packed FROM certificates WHERE cert_number='ZS-00000'") == label
            if i:
                samples.append((len(body), conn.total_changes - baseline, elapsed))
        assert store.db.fetchval('SELECT COUNT(*) FROM certificates') == args.rows
        print(f'{mode}  median / p95', flush=True)
        for label, values in zip(('bytes', 'total_changes', 'save ms'), zip(*samples)):
            print(f'  {label:16} {statistics.median(values):12.3f} / '
                  f'{sorted(values)[ceil(0.95 * len(values)) - 1]:12.3f}', flush=True)


def benchmark_preflight(store, token, args):
    template = {'id': 'bench', 'name': '预检测试', 'docType': 'certificate', 'pageSize': 'A4_L',
                'background': 'mock.png', 'fields': [{'column': 'playerName', 'x': 50, 'y': 50}]}
    records = [{'certNumber': f'C{i:05d}', 'playerName': f'选手{i}', 'sessionId': 'winter'}
               for i in range(args.rows)]
    assert store.save_all_data({'certificates': records, 'printTemplates': [template]})
    with local_http(token, store.db) as read:
        for count in (1, 50):
            body = json.dumps({'templateId': 'bench', 'sessionId': 'winter',
                               'certNumbers': [r['certNumber'] for r in records[-count:]]}).encode()
            samples = []
            for i in range(args.runs + 1):
                start = perf_counter()
                result = json.loads(read('/api/print/validate', body))
                elapsed = (perf_counter() - start) * 1000
                assert result['success'] and result['itemCount'] == count and result['canGenerate']
                if i:
                    assert result['validationToken'] == checked
                    samples.append(elapsed)
                else:
                    checked = result['validationToken']
            print(f'{count} selected: {statistics.median(samples):.3f} ms', flush=True)


def benchmark_roster(store, token, args):
    players = [{'id': f'p{i}', 'name': f'选手{i}', 'stage': '初赛', 'projectId': 'show',
                'note': '仅供详情显示', 'customFields': {'来源': '合成样例'}} for i in range(args.rows)]
    assert store.save_all_data({'players': players, 'projects': [{'id': 'show', 'name': '演练'}]})
    path = '/api/data/load?sections=config,materialTypes,organizations,players,projects'
    with local_http(token, store.db) as read:
        for mode, url in [('snapshot', path), ('roster', path + '&view=roster'),
                          ('playerChoices', '/api/data/load?sections=organizations,projects&view=playerChoices')]:
            samples = []
            for i in range(args.runs + 1):
                start = perf_counter()
                raw = read(url)
                result = json.loads(raw)
                elapsed = (perf_counter() - start) * 1000
                assert result['success'] and result.get('view', 'snapshot') == mode
                data = result['data']
                assert data['projects'][0]['name'] == '演练'
                if mode == 'playerChoices':
                    assert set(data) == {'projects', 'organizations'}
                else:
                    assert len(data['players']) == args.rows
                    if mode == 'roster':
                        assert all('note' not in p and 'customFields' not in p and p['rowVersion']
                                   for p in data['players'])
                if i:
                    samples.append(elapsed)
            print(f'{mode:16} {len(raw):10} bytes  {statistics.median(samples):9.3f} ms', flush=True)


def benchmark(root, args):
    sys.path.insert(0, str(root))
    os.environ['WORKBENCH_HOME'] = str(root)
    os.environ['WORKBENCH_DATA_DIR'] = str(root / 'data')
    os.environ['WORKBENCH_JWT_SECRET'] = 'synthetic-local-workbench-benchmark-only'
    from server.database.store import data_store as store
    from server.api.router import APIRouter
    from server.utils.jwt_handler import jwt_handler
    from server.materials import metadata

    assert Path(store.db.db_path).resolve().parent == root / 'data'
    router = APIRouter()
    token = jwt_handler.generate_token('bench', 'bench', 'admin')

    def request(path, payload=None, **query):
        res = router.route_request({
            'path': path, 'method': 'POST' if payload else 'GET',
            'headers': {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
            'query_params': {k: [v] for k, v in query.items()},
            'body': json.dumps(payload).encode() if payload else b'',
        })
        assert res['status'] == 200 and res['body']['success'], res
        return res['body']

    def measure(label, fn):
        result = fn()  # warm up caches, including the initial FTS build
        samples = []
        for _ in range(args.runs):
            start = perf_counter()
            result = fn()
            samples.append((perf_counter() - start) * 1000)
        print(f'{label:30} {statistics.median(samples):10.3f} ms', flush=True)
        return result

    try:
        if args.preflight:
            return benchmark_preflight(store, token, args)
        if args.roster:
            return benchmark_roster(store, token, args)
        if args.packing:
            return benchmark_packing(store, router, token, args)
        if args.edits:
            return benchmark_edits(store, router, token, args)
        n = args.rows
        players = [{'id': f'p{i}', 'name': f'选手{i}', 'projectId': f'e{i}',
                    'stageHistory': [{'stage': '初赛', 'materials': []}]} for i in range(n)]
        assert store.save_all_data({
            'projects': [{'id': f'e{i}', 'name': f'艺术节{i}'} for i in range(n)],
            'players': players, 'config': {'stages': ['初赛']},
        })
        if args.http:
            print('Local HTTP including response transfer')
            with local_http(token, store.db) as read:
                status = measure('status', lambda: read('/api/status'))
                assert json.loads(status)['counts']['players'] == n
                page = measure('projects/list', lambda: read('/api/projects/list?page=2'))
                assert len(json.loads(page)['data']) == 10 and json.loads(page)['total'] == n
                data = measure('load config', lambda: read('/api/data/load?sections=config'))
                assert json.loads(data)['data']['config']['stages'] == ['初赛']
                print('load config response bytes:', len(data))
            return

        status = measure('status', lambda: request('/api/status'))
        assert status['counts']['players'] == n and status['counts']['projects'] == n
        page = measure('projects/list', lambda: request('/api/projects/list', page='2'))
        assert len(page['data']) == 10 and page['total'] == n
        data = measure('load config', lambda: request('/api/data/load', sections='config'))
        assert data['data']['config']['stages'] == ['初赛']
        print('load config response bytes:', len(json.dumps(data, ensure_ascii=False).encode()))
        measure('save players', lambda: request('/api/data/save', {
            'players': players, '_revisions': store.load_all_data({'players'})['_revisions'],
        }))

        def search():
            return request('/api/search', q='选手', modules='players')

        def after_settings():
            assert store.save_all_data({'projectChecklists': {'e1': {'done': True}}})
            return search()

        hits = measure('search common term', search)
        assert len(hits['results']['players']) == 50
        assert measure('save checklist + search', after_settings) == hits

        def import_players():
            return request('/api/import-players', {'players': [{'name': f'导入{i}'} for i in range(500)]})

        assert measure('import 500 players', import_players)['imported'] == 500

        # Model an archive with n metadata records and a batch of physical files.
        entries = {}
        names = [f'选手{i}' for i in range(args.scans)]
        for i in range(n):
            rel = f'02_选手档案/选手{i}/01_材料/表格.pdf'
            record = {'type': '报名表', 'stage': '初赛', 'size': 3, 'mtime_ns': 0}
            if i < len(names):
                path = root / 'MediaArt_Archives' / rel
                path.parent.mkdir(parents=True)
                path.write_bytes(b'abc')
                record['mtime_ns'] = path.stat().st_mtime_ns
            entries[f'archive/{rel}'] = record
        metadata._write_index(entries)
        endpoint = '/api/scan-player-files'

        def scan():
            if hasattr(router.routes[endpoint], 'scan_players'):
                return request(endpoint, {'names': names})['results']
            return [request(endpoint, name=name) for name in names]

        scanned = measure('scan player materials', scan)
        assert len(scanned) == len(names)
        assert all(r['materials'][0]['type'] == '报名表' for r in scanned)
    finally:
        store.db.close_connection()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--preflight', action='store_true', help='Read selected certificate batches over HTTP')
    mode.add_argument('--roster', action='store_true', help='Compare list and form payloads over HTTP')
    mode.add_argument('--packing', action='store_true', help='Compare snapshot vs individual certificate packing')
    mode.add_argument('--edits', action='store_true', help='Compare snapshot vs single player edit')
    mode.add_argument('--http', action='store_true', help='Compare read requests over HTTP on 127.0.0.1')
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--rows', type=int, default=10000)
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--scans', type=int, default=200)
    options = parser.parse_args()
    uses_scans = not any((options.roster, options.preflight, options.edits, options.packing, options.http))
    if options.runs < 1 or options.rows < 50 or (uses_scans and not 1 <= options.scans <= min(options.rows, 500)):
        parser.error('Use rows >= 50, runs >= 1, and 1 <= scans <= min(rows, 500)')
    scans = '' if options.http else f'{options.scans} scans, '
    if options.preflight:
        print(f'{options.rows} certificates, median HTTP preflight over {options.runs} runs')
    elif options.roster:
        print(f'{options.rows} players, one project, median HTTP read + decode over {options.runs} runs')
    elif options.packing:
        print(f'{options.rows} certificates, {options.runs} changes after one warm-up per mode')
    elif options.edits:
        print(f'{options.rows} players, {options.runs} edits after one warm-up per mode')
    else:
        print(f'{options.rows} projects and players each, {scans}median of {options.runs}')
    with tempfile.TemporaryDirectory(prefix='workbench-benchmark-') as directory:
        target = Path(directory).resolve()
        shutil.copytree(options.root / 'server', target / 'server',
                        ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        benchmark(target, options)

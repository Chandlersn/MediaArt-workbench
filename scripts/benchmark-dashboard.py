"""Compare the two authenticated dashboard read paths, including JSON encoding.

Run with python scripts/benchmark-dashboard.py. Also measure local HTTP round trips
with --http. Both paths use the same SQLite database and role.
"""
import argparse
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import shutil
import statistics
import sys
import tempfile
import time

from benchmark_workbench import local_http


def seed(db):
    with db.transaction() as conn:
        conn.executemany(
            'INSERT INTO projects (id, name, status, updated_at) VALUES (?, ?, ?, ?)',
            ((f'p{i}', f'项目 {i}', '筹备中' if i % 5 == 0 else '进行中',
              (datetime(2026, 1, 1) + timedelta(days=i)).isoformat() + 'Z') for i in range(100)),
        )
        conn.executemany('INSERT INTO organizations (id, name) VALUES (?, ?)',
                         ((f'o{i}', f'机构 {i}') for i in range(200)))
        conn.executemany(
            'INSERT INTO players (id, name, project_id, org_id) VALUES (?, ?, ?, ?)',
            ((f'pl{i}', f'选手 {i}', f'p{i % 100}', f'o{i % 200}') for i in range(10_000)),
        )


def measure(read):
    full, summary = '/api/data/load', '/api/data/dashboard'
    records = json.loads(read(full))['data']
    recent = sorted(records['projects'], key=lambda p: p['updatedAt'], reverse=True)[:5]
    assert json.loads(read(summary))['data'] == {
        'projectCount': len(records['projects']),
        'preparingCount': sum(p['status'] == '筹备中' for p in records['projects']),
        'organizationCount': len(records['organizations']),
        'playerCount': len(records['players']),
        'knowledgeCount': sum(map(len, records['knowledge'].values())),
        'recentProjects': [{k: p[k] for k in ('id', 'name', 'type', 'status')} for p in recent],
    }
    timings = {full: [], summary: []}
    sizes = {}
    for i in range(9):
        for path in ([full, summary] if i % 2 else [summary, full]):
            start = time.perf_counter()
            sizes[path] = len(read(path))
            timings[path].append((time.perf_counter() - start) * 1000)
    median = {path: statistics.median(samples) for path, samples in timings.items()}
    for path in (full, summary):
        print(f'{path}: {median[path]:.3f} ms median, {sizes[path]:,} bytes')
    print(f'Speedup {median[full] / median[summary]:.1f}x, '
          f'response size ratio {sizes[full] / sizes[summary]:.1f}x')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--http', action='store_true')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='mediaart-dashboard-') as tmp:
        # Use the isolated server copy so even singleton initialization stays inside tmp.
        shutil.copytree(Path(__file__).resolve().parents[1] / 'server', Path(tmp) / 'server',
                        ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        sys.path.insert(0, tmp)
        os.environ['WORKBENCH_HOME'] = str(tmp)
        os.environ['WORKBENCH_JWT_SECRET'] = 'temporary-dashboard-benchmark-only-key'
        from server.database.store import data_store
        from server.resources.routes import ResourcesRouter
        from server.utils.jwt_handler import jwt_handler
        try:
            assert Path(data_store.db.db_path).resolve() == (Path(tmp) / 'data/workbench.db').resolve()
            seed(data_store.db)
            token = jwt_handler.generate_token('fixture', 'fixture', 'admin')
            router = ResourcesRouter()

            def read(path):
                result = router.handle_request({
                    'method': 'GET', 'path': path, 'headers': {'Authorization': f'Bearer {token}'}
                })
                assert result['status'] == 200 and result['body']['success']
                return json.dumps(result['body'], ensure_ascii=False).encode('utf-8')

            print('Handler including JSON encoding')
            measure(read)
            if args.http:
                print('Local HTTP including response transfer')
                with local_http(token, data_store.db) as read_http:
                    measure(read_http)
        finally:
            data_store.db.close_connection()


if __name__ == '__main__':
    main()

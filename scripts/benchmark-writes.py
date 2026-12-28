"""Compare production HTTP saves against v2.11 in isolated, disposable databases."""
import argparse
import io
import json
from math import ceil
import os
from pathlib import Path
import shutil
from statistics import median
import subprocess
import sys
import tempfile
from time import perf_counter
import zipfile

from benchmark_workbench import local_http

ROOT = Path(__file__).resolve().parents[1]


def run(root, rows, runs, incremental):
    os.environ.update(WORKBENCH_HOME=str(root), WORKBENCH_DATA_DIR=str(root / 'data'),
                      WORKBENCH_JWT_SECRET='only-for-local-synthetic-benchmark')
    sys.path.insert(0, str(root))
    from server.database.store import data_store as store
    from server.search.index import search
    from server.utils.jwt_handler import jwt_handler
    assert Path(store.db.db_path).resolve().parent == root / 'data'
    token = jwt_handler.generate_token('bench', 'bench', 'admin')
    assert store.save_all_data({
        'players': [{'id': str(i), 'name': f'选手{i}', 'stage': '初赛'} for i in range(rows)],
        'certificates': [{'certNumber': str(i), 'sessionId': 'winter', 'playerName': f'选手{i}',
                          'workName': '待修订', 'award': '金奖', 'orgName': '示例机构'} for i in range(rows)]
    })
    try:
        with local_http(token, store.db) as request:
            for section in ('players', 'certificates'):
                adding = section == 'players'
                assert search(store.db, [section], '选手')
                data = json.loads(request('/api/data/load?sections=' + section))['data']
                data['_snapshot'] = True
                original = data[section][-1]
                times, sizes = [], []
                for i in range(runs + 1):
                    value = ('补报' if adding else '修订') + str(100000 + i)
                    if adding:
                        player = {'name': value, 'stage': '初赛', 'gender': '男'}
                        if incremental:
                            payload = {'_playerCreate': player}
                        else:
                            data[section].append({'id': 'pl' + str(i), **player})
                            payload = data
                    elif incremental:
                        payload = {'_certificateEdit': {'before': original, 'changes': {'workName': value}}}
                    else:
                        original['workName'] = value
                        payload = data
                    start = perf_counter()
                    body = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode()
                    response = json.loads(request('/api/data/save', body))
                    elapsed = (perf_counter() - start) * 1000
                    assert response['success']
                    if not incremental:
                        data['_revisions'] = response['_revisions']
                    elif not adding:
                        original = response['certificate']
                        assert original['workName'] == value
                    else:
                        assert response['player']['name'] == value
                    # Outside the timed interval, verify the committed result and warm the index.
                    assert len(search(store.db, [section], value)) == 1
                    if i:
                        sizes.append(len(body))
                        times.append(elapsed)
                if adding:
                    assert store.players.count() == rows + runs + 1
                else:
                    assert store.certificates.count() == rows
                    assert store.certificates.find_one('cert_number=? AND session_id=?',
                                                       (str(rows - 1), 'winter'))['workName'] == value
                print(section, 'row' if incremental else 'snapshot', 'n', len(times),
                      'median_ms', round(median(times), 3), 'p95_ms', round(sorted(times)[ceil(.95*runs)-1], 3),
                      'body_bytes', median(sizes), flush=True)
    finally:
        store.db.close_connection()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rows', type=int, default=10000)
    parser.add_argument('--runs', type=int, default=15)
    parser.add_argument('--mode', choices=('baseline', 'current', 'both'), default='both')
    options = parser.parse_args()
    if min(options.rows, options.runs) < 1:
        parser.error('rows and runs must be positive')
    if options.mode == 'both':
        for mode in ('baseline', 'current'):
            subprocess.run([sys.executable, __file__, '--rows', str(options.rows), '--runs', str(options.runs),
                            '--mode', mode], check=True)
    else:
        with tempfile.TemporaryDirectory(prefix='mediaart-row-benchmark-') as tmp:
            target = Path(tmp).resolve()
            if options.mode == 'baseline':
                raw = subprocess.check_output(['git', 'archive', '--format=zip', '9011ec4', 'server'], cwd=ROOT)
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    archive.extractall(target)
            else:
                shutil.copytree(ROOT / 'server', target / 'server', ignore=shutil.ignore_patterns('__pycache__'))
            run(target, options.rows, options.runs, options.mode == 'current')

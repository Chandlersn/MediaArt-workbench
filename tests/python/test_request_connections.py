from concurrent.futures import ThreadPoolExecutor
import sqlite3
from threading import Barrier

import pytest


def test_request_connection_reuse_is_exclusive_and_bounded(tmp_path):
    from server.database.db import Database
    db = Database(tmp_path / 'pool.db')
    db.close_connection()
    barrier = Barrier(8)
    def worker(i):
        with db.request_scope():
            conn = db.get_connection()
            with db.request_scope():
                assert conn is db.get_connection()
            barrier.wait(timeout=8)
            with db.transaction(immediate=True):
                conn.execute('INSERT INTO projects(id,name) VALUES (?,?)', (str(i), 'sample'))
            return conn
    try:
        with ThreadPoolExecutor(max_workers=8) as pool:
            connections = list(pool.map(worker, range(8)))
        assert len(set(connections)) == 8
        reusable = []
        for conn in connections:
            try:
                assert conn.execute('SELECT COUNT(*) FROM projects').fetchone()[0] == 8
                reusable.append(conn)
            except sqlite3.ProgrammingError:
                pass  # idle capacity exceeded
        assert len(reusable) == 4
        with db.request_scope():
            assert db.get_connection() in reusable
    finally:
        db.requests.close()
    for conn in connections:
        with pytest.raises(sqlite3.ProgrammingError):
            conn.execute('SELECT 1')


def test_request_drops_unfinished_writes_and_disabled_constraints(tmp_path):
    from server.database.db import Database
    db = Database(tmp_path / 'dirty.db')
    db.close_connection()
    with db.request_scope():
        db.execute("INSERT INTO projects(id,name) VALUES ('p','uncommitted')")
    with db.request_scope():
        assert db.fetchval('SELECT COUNT(*) FROM projects') == 0
        db.execute('PRAGMA foreign_keys=OFF')
    with db.request_scope():
        assert db.fetchval('PRAGMA foreign_keys') == 1
        conn = db.get_connection()
        db.requests.close()
    with pytest.raises(sqlite3.ProgrammingError):
        conn.execute('SELECT 1')

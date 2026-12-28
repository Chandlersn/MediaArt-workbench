"""Reuse idle SQLite connections between short-lived HTTP threads, never concurrently."""
from contextlib import contextmanager
import sqlite3
from threading import Lock


class RequestConnections:
    def __init__(self, limit=4):
        self._limit = limit
        self._idle = []
        self._lock = Lock()
        self._closed = False

    def close(self):
        with self._lock:
            self._closed = True
            connections, self._idle = self._idle, []
        for conn in connections:
            conn.close()

    def _release(self, conn, clean):
        # Never pass an unfinished transaction or disabled FK checks to another request.
        try:
            if clean and not conn.in_transaction and conn.execute('PRAGMA foreign_keys').fetchone()[0]:
                with self._lock:
                    if not self._closed and len(self._idle) < self._limit:
                        self._idle.append(conn)
                        return
        except sqlite3.Error:
            pass
        conn.close()

    @contextmanager
    def bind(self, local, key):
        connections = local.connections = getattr(local, 'connections', {})
        if key in connections:  # A nested call must not release its caller's transaction.
            yield
            return
        with self._lock:
            if self._idle:
                connections[key] = self._idle.pop()
        # On a miss get_connection() still opens lazily, outside the lock.
        clean = False
        try:
            yield
            clean = True
        finally:
            conn = connections.pop(key, None)
            if conn is not None:
                self._release(conn, clean)

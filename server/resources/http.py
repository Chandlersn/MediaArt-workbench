"""HTTP helpers shared by feature handlers. No database or routing imports."""
import json
import os
from typing import Any, Dict, Optional

JSON_HEADERS = {'Content-Type': 'application/json'}


def _ok(body: Any, status: int = 200, headers: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    h = dict(JSON_HEADERS)
    if headers:
        h.update(headers)
    return {'status': status, 'body': body, 'headers': h}


def _qp(request_context: Dict[str, Any], key: str, default: str = '') -> str:
    qp = request_context.get('query_params', {}) or {}
    val = qp.get(key, default)
    if isinstance(val, list):
        return val[0] if val else default
    return val if val is not None else default


def _json_body(request_context: Dict[str, Any]) -> Any:
    """解析 JSON 请求体；无法解析返回 None（调用方据此返回 400）。"""
    body = request_context.get('body', b'') or b''
    if isinstance(body, (bytes, bytearray)):
        if not body:
            return {}
        try:
            return json.loads(body.decode('utf-8'))
        except Exception:
            return None
    if isinstance(body, (dict, list)):
        return body
    return None


class FileBody:
    """Keep the authorized file open until its HTTP response finishes or disconnects."""
    def __init__(self, path):
        self.stream = open(path, 'rb')
        try:
            self.size = os.fstat(self.stream.fileno()).st_size
        except OSError:
            self.stream.close()
            raise

    def send(self, handler, status, headers):
        with self.stream as stream:
            handler.send_response(status)
            for key, value in headers.items():
                handler.send_header(key, value)
            handler.send_header('Content-Length', str(self.size))
            handler.end_headers()
            remaining = self.size
            while remaining:
                chunk = stream.read(min(remaining, 256 * 1024))
                if not chunk:
                    handler.close_connection = True
                    break
                handler.wfile.write(chunk)
                remaining -= len(chunk)

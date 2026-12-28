"""Exercise the actual isolated connector process against a disposable loopback peer."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import socketserver
import subprocess
import sys
import threading


SECRET = 'ba' * 32
FLAGS = ['-I', '-B', '-X', 'utf8']


def connector(tmp_path, packaged=False):
    root = tmp_path / '展演 Tools' / 'resources'
    scripts = root / 'scripts'
    scripts.mkdir(parents=True)
    for name in ('connect.py', 'mediaart_mcp.py'):
        shutil.copyfile(Path(__file__).resolve().parents[2] / 'scripts' / name, scripts / name)
    if packaged:
        (root / 'runtime').mkdir()
        (root / 'runtime' / 'python.exe').touch()  # Only the presence of this file selects desktop.json.
    script = (scripts / 'connect.py').resolve()
    env = dict(os.environ, LOCALAPPDATA=str(tmp_path), HOME=str(tmp_path), USERPROFILE=str(tmp_path))
    base = tmp_path if os.name == 'nt' else tmp_path / '.local' / 'state'
    endpoint = base / 'MediaArt-workbench' / 'connect' / ('desktop.json' if packaged else 'dev.json')
    endpoint.parent.mkdir(parents=True)

    def run(*args, packets=(), expected=0):
        data = ''.join(json.dumps(p, ensure_ascii=False) + '\n' for p in packets)
        process = subprocess.run([sys.executable, *FLAGS, str(script), *args], cwd=tmp_path, env=env,
                                 input=data, capture_output=True, encoding='utf-8', timeout=12)
        assert process.returncode == expected, process.stderr
        assert not process.stderr
        assert SECRET not in process.stdout
        return process.stdout

    return script, endpoint, run


@contextmanager
def desktop(endpoint, replies):
    sessions = []
    errors = []

    class Peer(socketserver.StreamRequestHandler):
        timeout = 5

        def handle(self):
            requests = []
            sessions.append(requests)
            for line in self.rfile:
                requests.append(json.loads(line))
                response = next(messages)
                if response is None:
                    return  # Simulate a disconnect after receiving a review request.
                self.wfile.write(json.dumps(response, ensure_ascii=False).encode('utf-8') + b'\n')

    class Server(socketserver.TCPServer):
        def handle_error(self, request, client_address):
            errors.append(sys.exc_info()[1])

    messages = iter(replies)
    with Server(('127.0.0.1', 0), Peer) as server:
        descriptor = {'port': server.server_address[1], 'secret': SECRET}
        endpoint.write_text(json.dumps(descriptor), encoding='utf-8')
        thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        try:
            yield sessions
        finally:
            server.shutdown()
            thread.join(timeout=5)
    assert not errors


def test_configuration_preserves_windows_paths_and_spaces_without_shell_quoting(tmp_path):
    script, endpoint, run = connector(tmp_path, packaged=True)
    lines = run('--config', 'codex').splitlines()
    assert lines[0] == '[mcp_servers.mediaart]'
    # The generated TOML uses JSON-compatible basic strings and arrays, including on Python 3.10.
    codex = {key: json.loads(value) for key, value in (line.split(' = ', 1) for line in lines[1:])}
    assert codex.pop('tool_timeout_sec') == 65
    assert codex == {'command': sys.executable, 'args': [*FLAGS, str(script)]}
    assert json.loads(run('--config', 'workbuddy')) == {'mcpServers': {'mediaart': codex}}
    assert not endpoint.exists()


def test_check_is_a_single_local_ping_and_fails_closed_without_descriptor(tmp_path):
    _, endpoint, run = connector(tmp_path, packaged=True)
    assert json.loads(run('--check', expected=1))['code'] == 'DESKTOP_UNAVAILABLE'
    with desktop(endpoint, [{'success': True, 'protocol': 1}]) as sessions:
        assert json.loads(run('--check')) == {'success': True, 'protocol': 1}
    assert sessions == [[{'secret': SECRET, 'name': '_ping', 'args': {}}]]
    endpoint.write_text('{"port":true,"secret":"invalid"}', encoding='utf-8')
    assert json.loads(run('--check', expected=1))['success'] is False


def test_stdio_session_reuses_connection_but_never_replays_uncertain_review(tmp_path):
    _, endpoint, run = connector(tmp_path)
    project = {'projectId': '项目 001'}
    scope = {**project, 'sessionId': 'winter', 'award': '金奖'}
    calls = [('mediaart_list_projects', {'query': '冬季'}), ('mediaart_list_batches', project),
             ('mediaart_check_certificates', scope), ('mediaart_open_review', scope),
             ('mediaart_check_certificates', scope)]
    packets = [
        {'jsonrpc': '2.0', 'id': 0, 'method': 'initialize', 'params': {
            'protocolVersion': '2025-11-25', 'clientInfo': {'name': 'mock', 'version': '1'}, 'capabilities': {}}},
        {'jsonrpc': '2.0', 'method': 'notifications/initialized'},
        {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list'},
        *[{'jsonrpc': '2.0', 'id': i, 'method': 'tools/call', 'params': {'name': name, 'arguments': args}}
          for i, (name, args) in enumerate(calls, 2)],
    ]
    replies = [{'success': True, 'projects': [{**project, 'name': '冬季展演'}]},
               {'success': True, 'batches': [{'sessionId': 'winter'}]},
               {'success': True, 'canReview': True}, None, {'success': True, 'canReview': False}]
    with desktop(endpoint, replies) as sessions:
        responses = [json.loads(line) for line in run(packets=packets).splitlines()]
    expected = [{'name': name, 'args': args, 'secret': SECRET} for name, args in calls]
    assert sessions == [expected[:4], expected[4:]]
    assert [item['id'] for item in responses] == list(range(7))
    results = [item['result'] for item in responses[2:]]
    assert [item['isError'] for item in results] == [False, False, False, True, False]
    assert [item['structuredContent'] for item in results[:3]] == replies[:3]
    assert results[3]['structuredContent']['code'] == 'DESKTOP_UNAVAILABLE'
    assert results[4]['structuredContent'] == replies[4]

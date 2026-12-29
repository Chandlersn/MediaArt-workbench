"""Local stdio connector. Run with -I -B. No account, model or API key is configured here."""
import argparse
import json
import os
from pathlib import Path
import socket
import sys

SCRIPT = Path(__file__).resolve()
PACKAGED = (SCRIPT.parents[1] / 'runtime' / 'python.exe').is_file()
MAX_REPLY = 1024 * 1024


def descriptor():
    local = os.environ.get('LOCALAPPDATA') if os.name == 'nt' else None
    base = Path(local) if local else Path.home() / '.local' / 'state'
    return base / 'MediaArt-workbench' / 'connect' / ('desktop.json' if PACKAGED else 'dev.json')


def configuration(client):
    # Keep the interpreter path (including a virtual environment) and absolute script path.
    command = sys.executable
    args = ['-I', '-B', '-X', 'utf8', str(SCRIPT)]
    if client == 'codex':
        return ('[mcp_servers.mediaart]\ncommand = ' + json.dumps(command, ensure_ascii=False) +
                '\nargs = ' + json.dumps(args, ensure_ascii=False) + '\ntool_timeout_sec = 65')
    return json.dumps({'mcpServers': {'mediaart': {'command': command, 'args': args}}},
                      ensure_ascii=False, indent=2)


class Desktop:
    def __init__(self):
        self.connection = None
        self.stream = None
        self.secret = None

    def close(self):
        if self.stream:
            self.stream.close()
        if self.connection:
            self.connection.close()
        self.connection = self.stream = self.secret = None

    def connect(self):
        entry = json.loads(descriptor().read_text(encoding='utf-8'))
        port, secret = entry['port'], entry['secret']
        if type(port) != int or not 1024 <= port <= 65535 or not isinstance(secret, str) or len(secret) != 64:
            raise ValueError('Invalid desktop endpoint')
        self.connection = socket.create_connection(('127.0.0.1', port), timeout=3)
        self.connection.settimeout(58)
        self.stream = self.connection.makefile('rb')
        self.secret = secret

    def invoke(self, name, args):
        try:
            if self.connection is None:
                self.connect()
            request = {'secret': self.secret, 'name': name, 'args': args}
            self.connection.sendall(json.dumps(request, ensure_ascii=False, separators=(',', ':'),
                                               allow_nan=False).encode('utf-8') + b'\n')
            line = self.stream.readline(MAX_REPLY + 2)
            if len(line) > MAX_REPLY + 1 or not line.endswith(b'\n'):
                raise ValueError('Invalid reply')
            result = json.loads(line)
            if not isinstance(result, dict) or type(result.get('success')) != bool:
                raise ValueError('Invalid result')
            return result
        except (OSError, ValueError, KeyError, TypeError, RecursionError):
            self.close()
            # Never replay a review or proposal after an ambiguous timeout.
            if name == 'mediaart_prepare_entries':
                return {'success': False, 'code': 'DESKTOP_UNAVAILABLE',
                        'message': '连接中断，提案结果未知。请先在工作台核对，不要自动重新提交。'}
            return {'success': False, 'code': 'DESKTOP_UNAVAILABLE',
                    'message': '请打开对应版本的桌面工作台并登录。若连接中断，请先查看工作台当前核对页，再重新检查。'}


def main():
    parser = argparse.ArgumentParser(description='MediaArt MCP · 默认使用 stdio，供 Codex、WorkBuddy 等客户端启动。')
    options = parser.add_mutually_exclusive_group()
    options.add_argument('--config', choices=['codex', 'workbuddy'], help='显示客户端配置片段，不修改配置文件')
    options.add_argument('--check', action='store_true', help='仅确认桌面连接，不读取业务数据')
    args = parser.parse_args()
    if args.config:
        print(configuration(args.config))
        return 0
    desktop = Desktop()
    try:
        if args.check:
            result = desktop.invoke('_ping', {})
            print(json.dumps(result, ensure_ascii=False))
            return 0 if result['success'] else 1
        # -I and the embedded Python ._pth deliberately omit the script directory.
        sys.path.insert(0, str(SCRIPT.parent))
        from mediaart_mcp import serve
        serve(desktop.invoke)
        return 0
    finally:
        desktop.close()


if __name__ == '__main__':
    raise SystemExit(main())

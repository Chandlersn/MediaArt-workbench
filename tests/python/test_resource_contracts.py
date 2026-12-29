"""Boundary checks for features registered in the HTTP layer."""
import ast
import importlib
import re
from pathlib import Path

from test_business_workflow import workflow_api


def test_feature_handlers_and_shared_helpers_do_not_import_router():
    server = Path(__file__).resolve().parents[2] / 'server'
    forbidden = []
    for path in server.rglob('*.py'):
        if path == server / 'api/router.py':
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding='utf-8-sig'))):
            if isinstance(node, ast.ImportFrom) and node.module == 'server.resources.routes':
                forbidden.append((str(path.relative_to(server)), node.lineno))
    assert not forbidden, 'Import the feature contract or shared helper directly: ' + str(forbidden)


def test_registered_feature_paths_require_login_before_dispatch(workflow_api):
    operations = importlib.import_module('server.resources.operations').OPERATIONS
    for (method, path), spec in operations.items():
        assert callable(getattr(importlib.import_module(spec.module), spec.handler))
        result = workflow_api.response(path, method, authenticated=False)
        assert result['status'] == 401, path
        assert result['headers']['Cache-Control'] == 'no-store'


def test_documented_methods_reach_a_handler_before_authentication(workflow_api):
    """A retired path or a stale verb must not silently remain in the public guide."""
    source = (Path(__file__).resolve().parents[2] / 'server/swagger/openapi.yaml').read_text(encoding='utf8')
    operations = []
    for group in re.split(r'(?=^  /api/)', source, flags=re.MULTILINE)[1:]:
        path = group.split(':', 1)[0].strip()
        for method in re.findall(r'^    (get|post|put|delete|patch):', group, re.MULTILINE):
            if '{module}' in path:
                modules = re.search(r'enum: \[([^\]]+)\]', group)
                assert modules, path
                values = [entry.strip() for entry in modules[1].split(',')]
                assert set(values) == {'players', 'organizations', 'projects'}
                operations.extend((method.upper(), path.format(module=key)) for key in values)
            else:
                operations.append((method.upper(), path))
    assert ('GET', '/api/data/load') in operations and ('POST', '/api/print/handoff') in operations
    for method, path in operations:
        result = workflow_api.response(path, method, authenticated=False)
        expected = {'/api/auth/login': 400, '/api/auth/refresh': 400, '/api/auth/logout': 200}.get(path, 401)
        assert result['status'] == expected, (method, path, result['status'])

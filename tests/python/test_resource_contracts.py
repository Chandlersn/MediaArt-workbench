"""Boundary checks for features registered in the HTTP layer."""
import ast
import importlib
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

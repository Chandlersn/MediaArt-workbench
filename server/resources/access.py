"""Common login and module permission gates for HTTP features."""
from typing import Any, Dict, Optional

from server.resources.http import _ok
from server.utils.auth_middleware import extract_user_from_request
from server.utils.permissions import has_permission


def authenticate(request_context: Dict[str, Any], extract=extract_user_from_request) -> Optional[Dict[str, Any]]:
    user = extract(request_context)
    if not user:
        return _ok({'success': False, 'message': '认证失败，Token 无效或缺失',
                    'error': 'UNAUTHORIZED'}, 401)
    request_context['user'] = user
    return None


def authorize(request_context: Dict[str, Any], module: str, action: str, check=has_permission) -> Optional[Dict[str, Any]]:
    user = request_context.get('user', {}) or {}
    if not check(user.get('role', 'viewer'), module, action):
        return _ok({'success': False, 'message': f'权限不足，需要 {module}:{action} 权限',
                    'error': 'FORBIDDEN'}, 403)
    return None

"""Resolve configured directories without constructing the router or opening SQLite."""
import json
import logging
import os
from typing import Any, Dict, Optional

from server.archive.taxonomy import ARCHIVE_TOP_DIRS
from server.archive.scan import InvalidPath, resolve as archive_path
from server.resources.file_names import _safe_rel
from server.resources.catalog import library_path

logger = logging.getLogger(__name__)


def _load_config_json() -> Dict[str, Any]:
    """读取 BASE/data/config.json（与 system 路由共用同一份配置）。"""
    try:
        from server.config import BASE_DIR
        config_file = os.path.join(BASE_DIR, 'data', 'config.json')
        if os.path.exists(config_file):
            with open(config_file, 'r', encoding='utf-8') as f:
                return json.load(f) or {}
    except Exception as e:
        logger.warning(f"读取 config.json 失败: {e}")
    return {}


def _configured_dir(key: str, default: str) -> str:
    """取配置里的目录；为空则退回默认值。相对路径按仓库根解析。"""
    from server.config import BASE_DIR
    value = (_load_config_json().get(key) or '').strip()
    if not value:
        return os.path.join(BASE_DIR, default)
    if not os.path.isabs(value):
        value = os.path.join(BASE_DIR, value)
    return os.path.normpath(value)


def get_resources_dir() -> str:
    """素材库根目录：config.json 的 resourcesPath，否则 BASE/resources。"""
    return _configured_dir('resourcesPath', 'resources')


def get_archives_dir() -> str:
    """归档根目录：config.json 的 archivePath，否则 BASE/MediaArt_Archives。"""
    return _configured_dir('archivePath', 'MediaArt_Archives')


def _resolve_material_path(rel: str, *, scope='', archive_root=None) -> Optional[str]:
    """指定来源时严格限制在对应根目录，文件不存在也不回退到另一处。

    旧客户端未指定来源时的判定顺序：
      1. 以归档一级分类名开头（01_项目资料/…）→ 直接落在归档目录下
      2. 在归档目录下确实存在 → 归档
      3. 否则 → 素材库目录下（templates/… 等尚未存在的路径也走这里）
    """
    if scope == 'library':
        return library_path(get_resources_dir(), rel)
    if scope not in ('', 'archive') or not isinstance(rel, str):
        return None
    # Explicit paths have already been decoded by the HTTP layer. A literal
    # "%20" in an archive name must not be changed to a space here.
    norm = rel if scope == 'archive' else _safe_rel(rel)
    if norm is None:
        return None
    if not norm:
        return None if scope else get_resources_dir()
    try:
        cand_arch = archive_path(archive_root or get_archives_dir(), norm)
    except (InvalidPath, OSError):
        return None
    if scope == 'archive' or norm.split('/', 1)[0] in ARCHIVE_TOP_DIRS or os.path.exists(cand_arch):
        return cand_arch
    return library_path(get_resources_dir(), norm)

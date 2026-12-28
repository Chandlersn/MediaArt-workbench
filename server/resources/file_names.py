"""Shared upload parsing, path checks and download filenames with no business state."""
import os
import re
from typing import Dict, List, Optional, Tuple
from urllib.parse import quote, unquote
import uuid


# ==================== 路径与文件名工具（对外导出） ====================

def _sanitize_filename(name: str) -> str:
    """清洗单个文件 / 目录名：去路径分隔、非法字符与穿越片段。

    只保留最后一段，因此对 ``../../etc/passwd`` 这类输入返回 ``passwd``。
    """
    name = unquote(name or '')
    name = name.replace('\\', '/').split('/')[-1]
    name = re.sub(r'[<>:"|?*\x00-\x1f]', '_', name)
    name = name.replace('..', '').strip().strip('.')
    return name


def valid_entity_name(name):
    """实体名必须原样对应一个目录，不能截取最后一段或静默删除字符。"""
    return (isinstance(name, str) and bool(name) and name == name.strip()
            and name.casefold() != '.by-id'
            and not name.endswith('.') and '..' not in name
            and not re.search(r'[<>:"/\\|?*\x00-\x1f]', name)
            and not re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)', name, re.I))


def _safe_component(value: str) -> str:
    """清洗单层路径名，杜绝穿越（与 materials 路由同口径）。"""
    value = (value or '').replace('\\', '/').strip().strip('/')
    value = value.split('/')[-1]
    return value.replace('..', '').strip()


def _safe_rel(rel: str) -> Optional[str]:
    """把相对路径归一化为 '/' 分隔且不含穿越的字符串；非法返回 None。"""
    rel = unquote(rel or '').replace('\\', '/').strip().strip('/')
    if not rel:
        return ''
    parts: List[str] = []
    for seg in rel.split('/'):
        seg = seg.strip()
        if not seg or seg == '.':
            continue
        if seg == '..' or ':' in seg or any(ord(char) < 32 for char in seg):
            return None
        parts.append(seg)
    return '/'.join(parts)


def _safe_under(base: str, *parts: str) -> Optional[str]:
    """在 ``base`` 下安全拼接若干层目录，越界返回 None。"""
    base = os.path.abspath(base)
    comps = [_safe_component(p) for p in parts if p]
    target = os.path.abspath(os.path.join(base, *comps))
    if target != base and not target.startswith(base + os.sep):
        return None
    return target


def _content_disposition(disposition: str, filename: str) -> str:
    """构造带 UTF-8 文件名的 Content-Disposition（RFC 5987）。

    ``send_header`` 以 latin-1 编码发送，中文名会抛 UnicodeEncodeError 并打成 500，
    因此 ASCII 回退名 + ``filename*=UTF-8''`` 双写。
    """
    filename = filename or 'download'
    ascii_name = filename.encode('ascii', 'ignore').decode('ascii').strip() or 'download'
    ascii_name = ascii_name.replace('"', '').replace('\\', '')
    # 纯中文文件名去掉非 ASCII 后可能只剩扩展名（"测试.pdf" → ".pdf"），
    # 此时补一个可读的主干，避免出现 filename=".pdf" 这种畸形回退名。
    if ascii_name.startswith('.'):
        ascii_name = 'download' + ascii_name
    return f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}"


def _parse_multipart(body: bytes, content_type: str) -> Tuple[Dict[str, str], Optional[str], Optional[bytes]]:
    """极简 multipart/form-data 解析（纯标准库，零依赖）。

    返回 ``(文本字段字典, 文件名, 文件内容)``；非 multipart 或解析失败返回空。
    """
    if 'multipart/form-data' not in (content_type or ''):
        return {}, None, None

    boundary = None
    for part in content_type.split(';'):
        part = part.strip()
        if part.startswith('boundary='):
            boundary = part[len('boundary='):].strip().strip('"')
            break
    if not boundary:
        return {}, None, None

    delim = b'--' + boundary.encode('utf-8')
    fields: Dict[str, str] = {}
    filename: Optional[str] = None
    content: Optional[bytes] = None

    for chunk in body.split(delim):
        if not chunk or chunk.strip() in (b'', b'--'):
            continue
        if b'\r\n\r\n' not in chunk:
            continue
        raw_headers, payload = chunk.split(b'\r\n\r\n', 1)
        if payload.endswith(b'\r\n'):
            payload = payload[:-2]
        header_str = raw_headers.decode('utf-8', errors='replace')
        name_match = re.search(r'name="([^"]*)"', header_str)
        if not name_match:
            continue
        field = name_match.group(1)
        file_match = re.search(r'filename="([^"]*)"', header_str)
        if file_match is not None:
            # 浏览器即使未选文件也会带 filename=""，此时视为无文件
            filename = unquote(file_match.group(1))
            content = payload
        else:
            fields[field] = payload.decode('utf-8', errors='replace')

    return fields, filename, content


def _compose_filename(original: str, title: str = '', subject: str = '', stage: str = '') -> str:
    """按约定拼出落盘文件名。

    选手资料约定为 ``{主体}_{赛段}__{标题}.ext``——materials 的 scan() 依赖
    ``__`` 之前那段来还原赛段，用于详情页「按赛段分组」。
    """
    safe_original = _sanitize_filename(original) or f"upload_{uuid.uuid4().hex[:8]}"
    base, ext = os.path.splitext(safe_original)
    base = _sanitize_filename(title) or base
    subject = _sanitize_filename(subject)
    stage = _sanitize_filename(stage)
    if subject and stage:
        return f"{subject}_{stage}__{base}{ext}"
    if subject:
        return f"{subject}__{base}{ext}"
    return f"{base}{ext}"

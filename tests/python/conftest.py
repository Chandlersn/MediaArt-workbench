# -*- coding: utf-8 -*-
"""
pytest 配置文件
提供测试 fixtures 和公共配置
"""
import os
import sys
import json
import pytest
import tempfile
import shutil

# 添加项目根目录到 Python 路径
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

# 模块导入即可能构造单例。收集阶段也只允许测试进程使用独立的业务根。
_test_root = tempfile.TemporaryDirectory(prefix='mediaart-pytest-')
os.environ['WORKBENCH_HOME'] = _test_root.name
os.environ['WORKBENCH_DATA_DIR'] = os.path.join(_test_root.name, 'data')


def pytest_sessionfinish(session, exitstatus):
    database = sys.modules.get('server.database.db')
    if database:
        for connection in getattr(database._local, 'connections', {}).values():
            connection.close()
    _test_root.cleanup()


# JWT 在测试收集时就会初始化；测试进程始终使用假密钥，不读取或生成业务密钥文件。
os.environ['WORKBENCH_JWT_SECRET'] = 'mediaart-unit-tests-only-key-not-for-production-use'


@pytest.fixture
def temp_data_dir():
    """临时数据目录 fixture"""
    temp_dir = tempfile.mkdtemp()
    yield temp_dir
    shutil.rmtree(temp_dir)


@pytest.fixture
def sample_user_data():
    """示例用户数据"""
    return {
        'id': 'u123456',
        'username': 'testuser',
        'role': 'editor',
        'createdAt': '2024-01-01 10:00:00'
    }


@pytest.fixture
def sample_project_data():
    """示例项目数据"""
    return {
        'id': 'p001',
        'name': '测试项目',
        'status': 'planning',
        'startDate': '2024-01-01',
        'endDate': '2024-12-31'
    }


@pytest.fixture
def mock_data_file(temp_data_dir):
    """模拟数据文件"""
    data_file = os.path.join(temp_data_dir, 'workbench_data.json')
    sample_data = {
        'projects': [],
        'organizations': [],
        'players': [],
        'finances': [],
        'users': [{
            'id': 'u001',
            'username': 'admin',
            'password': '$2b$12$test_hashed_password',
            'passwordHashed': True,
            'role': 'admin'
        }],
        'auditLogs': []
    }
    with open(data_file, 'w', encoding='utf-8') as f:
        json.dump(sample_data, f)
    return data_file


@pytest.fixture
def mock_env(monkeypatch, temp_data_dir):
    """模拟环境变量"""
    monkeypatch.setenv('DATA_DIR', temp_data_dir)
    return temp_data_dir

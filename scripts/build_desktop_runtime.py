"""Assemble a relocatable Windows backend from the build environment, without its PATH or site customizations."""
import argparse
import importlib.metadata as metadata
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile


def copy_dependency(dest, distribution, package):
    dist = metadata.distribution(distribution)
    for item in dist.files or ():
        source = Path(dist.locate_file(item))
        if item.parts[0] == package and item.suffix in ('.py', '.pyd', '.dll'):
            target = dest / 'packages' / item
        elif item.parts[0].endswith('.dist-info') and item.name.startswith(('LICENSE', 'AUTHORS', 'NOTICE')):
            target = dest / 'licenses' / distribution / item.name
        else:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)


def assemble(dest):
    if sys.platform != 'win32' or platform.machine().upper() != 'AMD64' or sys.maxsize <= 2**32:
        raise RuntimeError('Use 64-bit Windows CPython to build the Windows x64 backend')
    if sys.version_info < (3, 10):
        raise RuntimeError('Python 3.10+ required')
    base = Path(sys.base_prefix)
    tag = f'python{sys.version_info.major}{sys.version_info.minor}'
    dest.mkdir()
    for file in ('python.exe', 'python3.dll', tag + '.dll', 'vcruntime140.dll', 'LICENSE.txt'):
        shutil.copyfile(base / file, dest / file)
    if (base / 'vcruntime140_1.dll').is_file():
        shutil.copyfile(base / 'vcruntime140_1.dll', dest / 'vcruntime140_1.dll')

    # Bootstrapping encodings must work before native extensions can be loaded.
    lib = base / 'Lib'
    skip = {'ensurepip', 'idlelib', 'test', 'tkinter', 'turtledemo', 'venv', 'site-packages'}
    with ZipFile(dest / (tag + '.zip'), 'w') as archive:
        for module in sorted(sys.stdlib_module_names - skip):
            source = lib / module
            if source.is_dir():
                for file in sorted(source.rglob('*.py')):
                    if not {'test', 'tests'}.intersection(file.relative_to(lib).parts):
                        archive.write(file, file.relative_to(lib))
            elif source.with_suffix('.py').is_file():
                archive.write(source.with_suffix('.py'), module + '.py')
    dlls = dest / 'DLLs'
    dlls.mkdir()
    for file in (base / 'DLLs').iterdir():
        extension = file.suffix == '.pyd' and file.stem in sys.stdlib_module_names and file.stem != '_tkinter'
        library = file.suffix == '.dll' and file.name.startswith(('sqlite3', 'libcrypto-', 'libssl-', 'libffi-', 'zlib1'))
        if extension or library:
            shutil.copyfile(file, dlls / file.name)
    copy_dependency(dest, 'bcrypt', 'bcrypt')
    copy_dependency(dest, 'PyJWT', 'jwt')
    # Windows resolves these relative to the DLL. No registry, user site or machine Python needed.
    (dest / (tag + '._pth')).write_text(f'{tag}.zip\nDLLs\npackages\n.\n', encoding='ascii')


def verify(runtime, resources):
    with tempfile.TemporaryDirectory(prefix='workbench-runtime-check-') as temp:
        env = {k: v for k, v in os.environ.items()
               if not k.upper().startswith(('WORKBENCH_', 'PYTHON', 'ACCIO_'))}
        env.update(WORKBENCH_HOME=str(Path(temp) / 'data-home'), PATH=os.environ['SystemRoot'] + r'\System32')
        python = [runtime / 'python.exe', '-I', '-B', '-X', 'utf8']
        probe = """import sys, pathlib, sqlite3, bcrypt, jwt
root = pathlib.Path(sys.executable).parent
assert all(pathlib.Path(p).is_relative_to(root) for p in sys.path), sys.path
sqlite3.connect(':memory:').execute('CREATE VIRTUAL TABLE probe USING fts5(value)')
sys.path.insert(0, sys.argv[1])
from server import main
"""
        # Import the actual packaged server only after directing all state into temp.
        subprocess.run([*python, '-c', probe, resources], env=env, cwd=temp, check=True, timeout=30)
        subprocess.run([*python, resources / 'scripts/desktop.py', '--prepare-only'],
                       env=env, cwd=temp, check=True, timeout=30)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('resources', type=Path)
    resources = parser.parse_args().resources.resolve(strict=True)
    target = resources / 'runtime'
    if target.exists():
        raise FileExistsError(target)
    with tempfile.TemporaryDirectory(dir=resources, prefix='.assembling-') as scratch:
        stage = Path(scratch) / 'runtime'
        assemble(stage)
        verify(stage, resources)
        stage.rename(target)
    print('Windows backend ready:', target)

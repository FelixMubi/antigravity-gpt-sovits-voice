"""Local model-library paths, atomic files and process-independent locking."""
import contextlib
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
from platform_runtime import lock_file, unlock_file


class ManagerError(Exception):
    pass


class Cancelled(ManagerError):
    pass


def read_json(path, fallback=None):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8'))
    except FileNotFoundError:
        return fallback


def atomic_bytes(path, data, mode=0o600):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + f'.{os.getpid()}.tmp')
    try:
        with temporary.open('wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.chmod(mode)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def atomic_json(path, data):
    atomic_bytes(path, (json.dumps(data, ensure_ascii=False, indent=2) + '\n').encode())


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def file_info(path, relative):
    return {'path': relative, 'bytes': Path(path).stat().st_size, 'sha256': sha256(path)}


def safe_path(root, relative):
    root = Path(root).resolve()
    rel = PurePosixPath(str(relative).replace('\\', '/'))
    if rel.is_absolute() or not rel.parts or any(p in ('..', '.', '') for p in rel.parts):
        raise ManagerError('文件路径无效')
    current = root
    for part in rel.parts:
        current /= part
        if current.is_symlink():
            raise ManagerError('模型目录包含符号链接，已停止文件操作')
    if not current.resolve().is_relative_to(root):
        raise ManagerError('文件超出模型目录')
    return current


def role_id(game, name):
    return 'role_' + hashlib.sha256((game + '\0' + name).encode()).hexdigest()[:20]


class Paths:
    def __init__(self, project):
        self.project = Path(project).expanduser().resolve()
        self.config_file = self.project / 'configs/voices.json'
        config = read_json(self.config_file)
        if not isinstance(config, dict) or not isinstance(config.get('voices'), dict):
            raise ManagerError('找不到本地声线配置')
        self.models = Path(config['gpt_sovits_root']).expanduser().resolve()
        self.runtime = Path(config['gpt_sovits_runtime']).expanduser().resolve()
        self.state = self.project / '.runtime/model-manager'
        self.state.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.state.chmod(0o700)
        self.database = self.state / 'state.json'
        self.manifest = self.models / 'assets/voice-companion-models.json'
        self.library = self.project / 'configs/model-library.json'
        catalog = config.get('model_catalog', 'assets/character-catalog-20261125/catalog-with-evidence.json')
        self.catalog = safe_path(self.models, catalog)

    @contextlib.contextmanager
    def locked(self):
        with (self.state / 'state.lock').open('a+b') as handle:
            lock_file(handle)
            try:
                yield
            finally:
                unlock_file(handle)

    def load(self):
        return read_json(self.database, {'jobs': [], 'leases': {}})

    def save(self, value):
        atomic_json(self.database, value)

    def config(self):
        return read_json(self.config_file)

    def installed(self):
        return read_json(self.manifest, {'models': []})

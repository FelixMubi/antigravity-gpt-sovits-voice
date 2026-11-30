"""Verified public downloads and extraction without writing archive paths."""
import io
import ipaddress
import json
import os
import socket
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from common import Cancelled, ManagerError, sha256
from platform_runtime import child_options, executable

SUFFIXES = ('huggingface.co', 'hf.co', 'xethub.hf.co', 'hfusercontent.com',
            'modelscope.cn', 'aliyuncs.com', 'github.com', 'githubusercontent.com', 'patchwiki.biligame.com')


def approved_url(url):
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or '').lower()
    if (parsed.scheme != 'https' or parsed.username or parsed.password or
            parsed.port not in (None, 443) or not any(host == s or host.endswith('.' + s) for s in SUFFIXES)):
        raise ManagerError('该下载地址不在已核验的公开来源中')
    if host.endswith('baidu.com'):
        raise ManagerError('百度网盘来源已排除')
    try:
        addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        if any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
            raise ManagerError('下载地址指向非公开网络，已停止')
    except socket.gaierror:
        raise ManagerError('无法连接资源网站，请检查网络后重试') from None
    return url


class Redirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        approved_url(url)
        return super().redirect_request(req, fp, code, msg, headers, url)


class Transfer:
    def __init__(self, cache, update, cancelled):
        self.cache = Path(cache)
        self.cache.mkdir(parents=True, exist_ok=True)
        self.update = update
        self.cancelled = cancelled
        self.opener = urllib.request.build_opener(Redirects())
        self.transferred = 0
        self.verified = []
        self.last_report = 0

    def check(self):
        if self.cancelled():
            raise Cancelled('已取消，可重新下载继续未完成的文件')

    def report(self, **extra):
        now = time.monotonic()
        if extra or now - self.last_report >= .4:
            self.update(downloaded_bytes=self.transferred, **extra)
            self.last_report = now

    def open(self, url, headers=None):
        self.check()
        req = urllib.request.Request(approved_url(url), headers={'User-Agent': 'VoiceCompanion-ModelManager/1.0', 'Accept-Encoding': 'identity', **(headers or {})})
        try:
            return self.opener.open(req, timeout=25)
        except urllib.error.HTTPError as error:
            raise ManagerError(f'资源下载失败（HTTP {error.code}），请检查网络后重试') from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise ManagerError('下载连接中断，请重试；已下载的部分会保留') from None

    def small_json(self, url, limit=2_000_000):
        with self.open(url) as response:
            data = response.read(limit + 1)
        self.check()
        if len(data) > limit:
            raise ManagerError('资源目录超过读取限制')
        return json.loads(data)

    def fetch(self, descriptor):
        expected = descriptor.get('sha256')
        total = descriptor.get('bytes')
        if not isinstance(total, int) or not 0 < total <= 2_000_000_000 or not expected or len(expected) != 64:
            raise ManagerError('资源缺少可靠的大小或校验值')
        target = self.cache / expected
        if target.exists() and target.stat().st_size == total and sha256(target) == expected:
            return target
        partial = target.with_suffix('.part')
        offset = partial.stat().st_size if partial.exists() else 0
        if offset > total:
            partial.unlink(); offset = 0
        if offset == total:
            if sha256(partial) == expected:
                os.replace(partial, target)
                self.verified.append(target)
                return target
            partial.unlink(); offset = 0
        self.report(phase='downloading', total_bytes=self.transferred + total, message='正在下载并校验文件')
        self.transferred += offset
        for attempt in range(3):
            self.check()
            try:
                with self.open(descriptor['url'], {'Range': f'bytes={offset}-'} if offset else {}) as response:
                    if offset and response.status == 200:
                        self.transferred -= offset; offset = 0
                    if response.status == 206 and not response.headers.get('Content-Range', '').startswith(f'bytes {offset}-'):
                        raise ManagerError('下载续传位置无效，请清理缓存后重试')
                    with partial.open('ab' if offset else 'wb') as stream:
                        while True:
                            self.check()
                            block = response.read(512 * 1024)
                            if not block:
                                break
                            stream.write(block); offset += len(block); self.transferred += len(block)
                            if offset > total:
                                raise ManagerError('资源大小与目录不一致')
                            self.report()
                break
            except Cancelled:
                raise
            except (ManagerError, TimeoutError, OSError) as error:
                if attempt == 2:
                    raise ManagerError('下载失败，请重试；已下载的部分会保留') from error
                time.sleep(.3)
        self.check()
        if partial.stat().st_size != total or sha256(partial) != expected:
            partial.unlink(missing_ok=True)
            raise ManagerError('文件校验未通过，资源可能损坏；请重试或更换资源版本')
        os.replace(partial, target)
        self.verified.append(target)
        self.report(phase='checking', message='下载完成，正在检查资源')
        return target

    def cleanup(self):
        for p in self.verified:
            p.unlink(missing_ok=True)


def archive_name(name):
    path = PurePosixPath(name.replace('\\', '/'))
    if path.is_absolute() or '..' in path.parts or any('\x00' in x for x in path.parts):
        raise ManagerError('压缩包包含不安全路径')
    return str(path)


def zip_names(archive):
    result = {}
    for info in archive.infolist():
        name = info.filename
        if not info.flag_bits & 0x800:
            try:
                name = name.encode('cp437').decode('gb18030')
            except (UnicodeError, LookupError):
                pass
        archive_name(name)
        if (info.external_attr >> 16) & 0o170000 == 0o120000:
            raise ManagerError('压缩包包含符号链接，无法安装')
        if info.file_size > 2_000_000_000:
            raise ManagerError('压缩包文件超过大小限制')
        result[name] = info
    return result


def extract(path, member, output, expected_size=None):
    output = Path(output); output.parent.mkdir(parents=True, exist_ok=True)
    archive_name(member)
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            entries = zip_names(archive)
            if member not in entries:
                raise ManagerError('压缩包缺少目录中声明的文件')
            with archive.open(entries[member]) as source, output.open('wb') as dest:
                total = 0
                while True:
                    data = source.read(1024 * 1024)
                    if not data:
                        break
                    total += len(data)
                    if total > 2_000_000_000 or (expected_size is not None and total > expected_size):
                        raise ManagerError('解压文件大小异常')
                    dest.write(data)
    else:
        tar = str(executable(Path(__file__).parent, 'tar'))
        listed = subprocess.run([tar, '-tf', str(path)], capture_output=True, text=True, encoding='utf-8', **child_options())
        if listed.returncode:
            raise ManagerError('本机无法读取这个 7z 资源包')
        names = [archive_name(s) for s in listed.stdout.splitlines()]
        if member not in names:
            raise ManagerError('压缩包缺少指定文件')
        with output.open('wb') as stream:
            result = subprocess.run([tar, '-xOf', str(path), '--', member], stdout=stream, stderr=subprocess.PIPE, **child_options())
        if result.returncode:
            raise ManagerError('无法解压资源文件')
    if expected_size is not None and output.stat().st_size != expected_size:
        raise ManagerError('解压文件大小与目录不一致')
    return output


class RangeFile(io.RawIOBase):
    """Read only the requested preset from a shared reference ZIP."""
    def __init__(self, transfer, url, size):
        self.transfer, self.url, self.size = transfer, url, size
        self.position = 0; self.blocks = {}; self.fetched = 0

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.position

    def seek(self, offset, whence=0):
        self.position = offset if whence == 0 else self.position + offset if whence == 1 else self.size + offset
        if self.position < 0: raise ManagerError('资源读取位置无效')
        return self.position

    def read(self, n=-1):
        if n < 0: n = self.size - self.position
        n = min(n, self.size - self.position)
        if not 0 <= n <= 4_000_000: raise ManagerError('参考音频超过读取限制')
        output = bytearray()
        while n:
            self.transfer.check()
            start = self.position // 32768 * 32768; end = min(self.size, start + 32768) - 1
            if start not in self.blocks:
                if self.fetched + end - start + 1 > 8_000_000:
                    raise ManagerError('参考资源超过读取限制')
                with self.transfer.open(self.url, {'Range': f'bytes={start}-{end}'}) as response:
                    if response.status != 206 or response.headers.get('Content-Range') != f'bytes {start}-{end}/{self.size}':
                        raise ManagerError('资源网站不支持按需读取参考音频，请重试')
                    block = response.read(end - start + 2)
                if len(block) != end - start + 1: raise ManagerError('参考音频读取不完整')
                self.blocks[start] = block; self.fetched += len(block)
                self.transfer.transferred += len(block); self.transfer.report()
            part = self.blocks[start][self.position - start:self.position - start + n]
            output.extend(part); self.position += len(part); n -= len(part)
        return bytes(output)

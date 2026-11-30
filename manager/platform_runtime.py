"""Windows file locks, runtime programs and child process handling."""
import ctypes
import errno
import msvcrt
import os
from pathlib import Path
import shutil
import subprocess
import time


def lock_file(handle, blocking=True):
    handle.seek(0, os.SEEK_END)
    if handle.tell() == 0:
        handle.write(b'\0')
        handle.flush()
    while True:
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            return
        except OSError as error:
            if error.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                raise
            if not blocking:
                raise BlockingIOError('File is locked') from error
            time.sleep(.05)


def unlock_file(handle):
    handle.seek(0)
    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)


def executable(runtime, name):
    root = Path(runtime)
    filename = name + '.exe'
    directories = [root, root/'Scripts', root/'Library/bin', root/'bin']
    for directory in directories:
        if (directory/filename).is_file():
            return directory/filename
    found = shutil.which(filename)
    if found:
        return Path(found)
    raise FileNotFoundError(f'Cannot find {filename} in {root} or PATH')


def child_options():
    return {'creationflags': subprocess.CREATE_NO_WINDOW}


def alive(pid):
    try:
        pid = int(pid)
        if pid <= 0:
            return False
        # os.kill(pid, 0) uses TerminateProcess on Windows. Query a handle instead.
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.restype = ctypes.c_void_p
        kernel.CloseHandle.argtypes = [ctypes.c_void_p]
        kernel.GetExitCodeProcess.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong)]
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return ctypes.get_last_error() == 5
        try:
            code = ctypes.c_ulong()
            return bool(kernel.GetExitCodeProcess(handle, ctypes.byref(code))) and code.value == 259
        finally:
            kernel.CloseHandle(handle)
    except (ValueError, TypeError, ProcessLookupError):
        return False
    except PermissionError:
        return True


def process_command(pid):
    if not isinstance(pid, int) or pid <= 1:
        return ''
    script = f"[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); (Get-CimInstance Win32_Process -Filter 'ProcessId = {pid}').CommandLine"
    result = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script], capture_output=True,
                            encoding='utf-8', errors='replace', timeout=10, **child_options())
    return result.stdout.strip()


def terminate_tree(pid):
    if pid <= 1 or pid == os.getpid():
        raise ValueError('Invalid child process')
    subprocess.run(['taskkill.exe', '/PID', str(pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   timeout=10, **child_options())

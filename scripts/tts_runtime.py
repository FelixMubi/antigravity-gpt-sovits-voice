#!/usr/bin/env python3
"""Launch the installed GPT-SoVITS API on Windows."""
import json
import os
from pathlib import Path
import runpy
import sys
import threading

import yaml


def watch_windows_parent():
    parent = os.environ.get('VOICE_COMPANION_PARENT_PID')
    if not parent:
        return
    import ctypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.OpenProcess(0x100000, False, int(parent))
    if not handle:
        raise RuntimeError('无法监视 Sidecar 父进程')

    def wait():
        try:
            if kernel.WaitForSingleObject(handle, 0xFFFFFFFF) == 0:
                os._exit(0)
        finally:
            kernel.CloseHandle(handle)
    threading.Thread(target=wait, daemon=True).start()


def main():
    root = Path.cwd()
    # Official Windows bundles use an isolated python._pth and ignore PYTHONPATH.
    sys.path.insert(0, str(root))
    sys.path.insert(0, str(root/'GPT_SoVITS'))
    watch_windows_parent()
    api = root/'api_v2.py'
    if not api.is_file():
        raise RuntimeError('GPT-SoVITS API 入口不存在')
    args = sys.argv[1:]
    config_path = Path(args[args.index('-c') + 1]) if '-c' in args else root/'GPT_SoVITS/configs/tts_infer.yaml'
    data = yaml.safe_load(config_path.read_text(encoding='utf-8')) or {}
    project = Path(__file__).resolve().parent.parent
    settings = json.loads((project/'configs/voices.json').read_text(encoding='utf-8'))
    device = settings.get('inference_device', 'cpu')
    data['custom'].update(device=device, is_half=device == 'cuda')
    data.pop('voice_companion', None)
    config_path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding='utf-8')
    sys.argv = [str(api), *args]
    runpy.run_path(str(api), run_name='__main__')


if __name__ == '__main__':
    main()

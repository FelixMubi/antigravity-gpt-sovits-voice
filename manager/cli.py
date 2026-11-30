#!/usr/bin/env python3
"""Private JSON-over-stdin bridge. The host owns HTTP authentication."""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import ManagerError, Paths
from engine import Manager


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', required=True)
    parser.add_argument('operation', choices=['list', 'download', 'cancel', 'retry', 'clone', 'delete-preview', 'delete', 'clean-cache', 'sample', 'use', 'release', 'resume', 'worker'])
    args = parser.parse_args()
    try:
        manager = Manager(Paths(args.project))
        if args.operation == 'worker': manager.worker(); return
        text = sys.stdin.read(65537)
        if len(text) > 65536: raise ManagerError('请求内容过长')
        data = json.loads(text or '{}')
        op = args.operation
        if op == 'list': result = manager.listing(data)
        elif op == 'download': result = manager.enqueue(data)
        elif op == 'cancel': result = manager.cancel(data.get('id'))
        elif op == 'retry':result=manager.retry(data.get('id'))
        elif op == 'clone':
            from cloning import enqueue_clone
            result=enqueue_clone(manager,data)
        elif op == 'delete-preview': result = manager.preview_delete(data.get('id'))
        elif op == 'delete': result = manager.remove(data)
        elif op == 'clean-cache': result = manager.clean_cache()
        elif op == 'sample': result = manager.sample(data.get('id'))
        elif op == 'use': result = manager.use(data)
        elif op == 'release': result = manager.use(data, release=True)
        else: manager.start_worker(); result = {'ok': True}
        print(json.dumps(result, ensure_ascii=False))
    except ManagerError as error:
        print(json.dumps({'error': str(error)}, ensure_ascii=False)); sys.exit(1)
    except Exception:
        print(json.dumps({'error': '模型管理暂时不可用，请检查本地配置后重试'}, ensure_ascii=False)); sys.exit(1)


if __name__ == '__main__': main()

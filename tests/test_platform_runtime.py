import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent/'manager'))
from platform_runtime import alive, child_options, lock_file, unlock_file


class PlatformRuntimeTests(unittest.TestCase):
    def test_alive_does_not_terminate_the_process(self):
        child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(10)'], **child_options())
        try:
            self.assertTrue(alive(child.pid))
            self.assertTrue(alive(child.pid))
            self.assertIsNone(child.poll())
        finally:
            child.terminate()
            child.wait(timeout=5)
        self.assertFalse(alive(child.pid))
        self.assertFalse(alive(-1))

    def test_file_lock_blocks_other_processes_and_releases(self):
        program = '''
import sys
sys.path.insert(0, sys.argv[1])
from platform_runtime import lock_file, unlock_file
with open(sys.argv[2], 'a+b') as handle:
    try:
        lock_file(handle, blocking=False)
    except BlockingIOError:
        print('blocked')
    else:
        print('acquired')
        unlock_file(handle)
'''
        with tempfile.TemporaryDirectory(prefix='voice lock ') as directory:
            file = Path(directory)/'state.lock'
            command = [sys.executable, '-B', '-c', program, str(Path(__file__).resolve().parent.parent/'manager'), str(file)]
            with file.open('a+b') as handle:
                lock_file(handle)
                try:
                    result = subprocess.run(command, capture_output=True, text=True, timeout=5, **child_options())
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(result.stdout.strip(), 'blocked')
                finally:
                    unlock_file(handle)
            result = subprocess.run(command, capture_output=True, text=True, timeout=5, **child_options())
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), 'acquired')


if __name__ == '__main__':
    unittest.main()

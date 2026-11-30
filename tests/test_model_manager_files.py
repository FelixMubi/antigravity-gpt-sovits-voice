from pathlib import Path
from types import SimpleNamespace
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent/'manager'))
from common import ManagerError
from engine import Manager


class ModelManagerFileTests(unittest.TestCase):
    def test_equivalent_yaml_with_windows_line_endings_keeps_existing_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            target = root/'configs/voice.yaml'
            target.parent.mkdir()
            target.write_bytes(b'custom:\n  device: cpu\n  is_half: false\n')
            source = root/'staged.yaml'
            source.write_bytes(b'custom:\r\n  device: cpu\r\n  is_half: false\r\n')
            manager = Manager.__new__(Manager)
            manager.paths = SimpleNamespace(project=root)
            journal = {'created': []}
            manager.put_file(source, 'project', 'configs/voice.yaml', journal)
            self.assertEqual(target.read_bytes(), b'custom:\n  device: cpu\n  is_half: false\n')
            self.assertEqual(journal['created'], [])
            source.write_bytes(b'custom:\n  device: cuda\n  is_half: true\n')
            with self.assertRaises(ManagerError):
                manager.put_file(source, 'project', 'configs/voice.yaml', journal)


if __name__ == '__main__':
    unittest.main()

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
function python(program) {
  const result = spawnSync(process.env.VOICE_TEST_PYTHON || 'python', ['-B', '-c', program, root], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

test('bundled portraits cover the catalog index and retain resource attribution', () => {
  python(String.raw`
import json, sys
from pathlib import Path
from types import SimpleNamespace
from PIL import Image
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'manager'))
from portraits import check_url
from catalog import Catalog
folder = root / 'assets/character-portraits'
roles = json.loads((folder / 'index.json').read_text(encoding='utf-8'))['roles']
paths = SimpleNamespace(catalog=root / 'assets/model-catalog.json', library=root / 'configs/model-library.json', installed=lambda: {'models': []})
assert set(roles) == set(Catalog(paths).rows)
cached = set()
games = set()
for file in folder.glob('*.webp'):
    role = roles[file.stem]
    assert role['sourcePage'].startswith('https://')
    assert role['rights']
    check_url(role['source'])
    with Image.open(file) as image:
        image.load()
        assert image.format == 'WEBP' and image.size == (96, 96)
    assert file.stat().st_size <= 8192
    cached.add(file.stem)
    games.add(role['game'])
assert len(cached) >= 2000
assert games == {role['game'] for role in roles.values()}
report = json.loads((folder / 'coverage.json').read_text(encoding='utf-8'))
assert report['roles'] == len(roles)
assert report['cached'] == len(cached)
assert {role['id'] for role in report['missing']} == set(roles) - cached
`);
});

test('bundled portraits display offline without starting a downloader', () => {
  python(String.raw`
import json, shutil, sys, tempfile
from pathlib import Path
from unittest.mock import patch
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'manager'))
from portraits import Portraits
source = root / 'assets/character-portraits'
roles = json.loads((source / 'index.json').read_text(encoding='utf-8'))['roles']
files = list(source.glob('*.webp'))[:24]
with tempfile.TemporaryDirectory() as tmp:
    project = Path(tmp)
    target = project / 'assets/character-portraits'
    target.mkdir(parents=True)
    (target / 'index.json').write_text(json.dumps({'roles': {file.stem: roles[file.stem] for file in files}}), encoding='utf-8')
    for file in files:
        shutil.copyfile(file, target / file.name)
    portraits = Portraits(project)
    with patch('portraits.subprocess.Popen', side_effect=AssertionError('network worker started')):
        result = portraits.get([file.stem for file in files])
    assert len(result['assets']) == len(files)
    assert result['pending'] == [] and result['missing'] == []
    assert all(value.startswith('data:image/webp;base64,') for value in result['assets'].values())
`);
});

test('portrait rebuild repairs corrupt files and reports unavailable sources', () => {
  python(String.raw`
import io, json, sys, tempfile
from pathlib import Path
from unittest.mock import patch
from PIL import Image
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'manager'))
from portraits import Portraits, check_url, small_portrait
image = io.BytesIO()
Image.new('RGB', (160, 240), '#9e87d9').save(image, format='PNG')
regions = Image.new('RGB', (200, 100), 'red')
regions.paste('blue', (100, 0, 200, 100))
input_image = io.BytesIO()
regions.save(input_image, format='PNG')
with Image.open(io.BytesIO(small_portrait(input_image.getvalue(), crop=(.5, 0, 1, 1)))) as cropped:
    red, green, blue = cropped.convert('RGB').getpixel((48, 48))
    assert blue > 240 and red < 15 and green < 15
with tempfile.TemporaryDirectory() as tmp:
    project = Path(tmp)
    target = project / 'assets/character-portraits'
    target.mkdir(parents=True)
    roles = {'test_portrait': {'name': 'Fixture', 'game': 'Fixture', 'provider': 'bwiki', 'source': 'https://patchwiki.biligame.com/test.png'},
             'missing_portrait': {'name': 'Missing', 'game': 'Fixture', 'provider': 'unavailable'}}
    (target / 'index.json').write_text(json.dumps({'roles': roles}), encoding='utf-8')
    (target / 'test_portrait.webp').write_bytes(b'broken')
    portraits = Portraits(project)
    with patch('portraits.download', return_value=image.getvalue()) as download:
        report = portraits.bundle()
        assert report['cached'] == 1
        assert report['missing'][0]['id'] == 'missing_portrait'
        assert report['missing'][0]['reason'] == 'source-unavailable'
        assert portraits.bundle()['cached'] == 1
        assert download.call_count == 1
    with Image.open(target / 'test_portrait.webp') as repaired:
        repaired.load()
        assert repaired.size == (96, 96)
for url in ['http://prts.wiki/test.png', 'https://untrusted.invalid/image.png', 'https://user@prts.wiki/image.png']:
    try:
        check_url(url)
    except ValueError:
        pass
    else:
        raise AssertionError('Unexpected image URL accepted')
`);
});

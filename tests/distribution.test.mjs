import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { argumentsFor, preflight } from '../scripts/setup.mjs';
import { isWindows, windowsHelper } from '../scripts/platform.mjs';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const json = name => JSON.parse(readFileSync(join(ROOT, name), 'utf8'));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'voice-dist-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gptRoot = join(dir, 'engine'), runtime = join(dir, 'python');
  mkdirSync(join(runtime, 'bin'), { recursive: true }); mkdirSync(gptRoot);
  writeFileSync(join(gptRoot, 'api_v2.py'), '# fixture, never executed');
  writeFileSync(join(runtime, 'python.exe'), '# fixture, never executed');
  return { dir, gptRoot, runtime, projectDir: join(dir, 'project'), pluginDir: join(dir, 'config/plugins/voice-companion') };
}
test('发行默认没有已安装声线或作者机器路径', () => {
  const config = json('configs/voices.json');
  assert.deepEqual(config.voices, {}); assert.equal(config.default_voice, '');
  assert.equal(config.gpt_sovits_root, ''); assert.equal(config.gpt_sovits_runtime, '');
  assert.ok(json('assets/model-catalog.json').candidates.length >= 2000);
  assert.ok(json('assets/model-catalog.json').candidates.every(row => !('state' in row)));
});
test('全部预设角色的文件来自下载引用，不依赖包内音频', () => {
  const recipes = Object.values(json('configs/model-library.json').legacy);
  assert.ok(recipes.length >= 8);
  for (const recipe of recipes) for (const file of recipe.files) {
    assert.notEqual(file.source.type, 'builtin');
    const url = file.source.url || file.source.archive?.url;
    assert.match(url, /^https:\/\//); assert.doesNotMatch(url, /baidu\.com/);
  }
});
test('实际底层安装器预览通过且不创建目标目录', t => {
  const f = fixture(t);
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/install.mjs'), '--project-dir', f.projectDir, '--plugin-dir', f.pluginDir, '--dry-run'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).dryRun, true);
  assert.equal(existsSync(f.projectDir), false); assert.equal(existsSync(f.pluginDir), false);
});
test('路径参数逐项传递，含空格或符号不会当作 shell 执行', () => {
  const target = join(tmpdir(), 'project with spaces $(not-a-command)');
  const options = argumentsFor(['--project-dir', target, '--dry-run']);
  assert.equal(options.projectDir, resolve(target)); assert.equal(options.dryRun, true);
  assert.throws(() => argumentsFor(['--unknown']), /未知参数/);
});
test('安装前拒绝覆盖源目录和外部引擎目录', t => {
  const f = fixture(t);
  assert.throws(() => preflight({ ...f, projectDir: join(ROOT, 'nested') }), /覆盖/);
  assert.throws(() => preflight({ ...f, projectDir: join(f.gptRoot, 'nested') }), /覆盖/);
  assert.equal(readFileSync(join(f.gptRoot, 'api_v2.py'), 'utf8'), '# fixture, never executed');
});
test('启用中的旧插件阻止覆盖，不改原文件', t => {
  const f = fixture(t); mkdirSync(f.pluginDir, { recursive: true });
  const old = '{"name":"voice-companion","version":"old"}'; writeFileSync(join(f.pluginDir, 'plugin.json'), old);
  writeFileSync(join(f.dir, 'config/config.json'), '{"plugins":{"voice-companion":{"enabled":true}}}');
  assert.throws(() => preflight(f), /Disable/); assert.equal(readFileSync(join(f.pluginDir, 'plugin.json'), 'utf8'), old);
});
test('包内没有权重、音频、环境、运行数据或个人绝对路径', () => {
  const visit = directory => {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, item.name);
      if (item.isDirectory()) {
        // Local builds and installed runtime data are excluded by .gitignore.
        if (['.git', '.runtime', '.backups', 'bin', '__pycache__', 'node_modules'].includes(item.name)) continue;
        assert.ok(!['downloads', 'GPT_SoVITS'].includes(item.name)); visit(file);
      }
      else {
        assert.doesNotMatch(item.name, /\.(?:ckpt|pth|pt|onnx|safetensors|bin|wav|mp3|flac|m4a|ogg|pyc|exe|dll)$/i);
        assert.doesNotMatch(readFileSync(file, 'utf8'), /\/Users\/[A-Za-z0-9_-]+\//);
        assert.doesNotMatch(readFileSync(file, 'utf8'), /[A-Z]:[\\/]+Users[\\/]+16126[\\/]+/i);
      }
    }
  }; visit(ROOT);
});
test('公开Wiki下载引用可通过来源校验，未知站点仍拒绝', () => {
  const program = 'import sys,socket;from unittest.mock import patch;sys.path.insert(0,sys.argv[1]);from transfer import approved_url;from common import ManagerError\nwith patch("socket.getaddrinfo",return_value=[(2,1,6,"",("93.184.216.34",443))]):\n assert approved_url("https://patchwiki.biligame.com/images/test.mp3")\n try: approved_url("https://untrusted.invalid/test.mp3")\n except ManagerError: pass\n else: raise AssertionError("untrusted source accepted")';
  const result = spawnSync(process.env.VOICE_TEST_PYTHON || 'python', ['-B', '-c', program, join(ROOT, 'manager')], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
});
test('README列明MIT范围，保留项目署名和上游原始版权声明', () => {
  const read = name => readFileSync(join(ROOT, name), 'utf8');
  assert.match(read('README.md'), /Antigravity GPT-SoVITS Voice/);
  assert.match(read('README.md'), /第三方内容遵循其原有许可证/);
  assert.match(read('README.md'), /非商业学习/);
  assert.match(read('README.md'), /严禁商用/);
  assert.match(read('LICENSE'), /Copyright \(c\) 2026 Antigravity GPT-SoVITS Voice contributors/);
  assert.match(read('LICENSES/GPT-SoVITS-MIT.txt'), /Copyright \(c\) 2024 RVC-Boss/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /Copyright \(c\) 2024 RVC-Boss/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /CC BY-NC 4\.0/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /待核验/);
});
test('实际安装器复制发布文件、保留播放助手并清理旧版语音输入组件', t => {
  const f = fixture(t), helper = windowsHelper(f.projectDir);
  if (isWindows) {
    mkdirSync(join(helper, '..'), { recursive: true });
    writeFileSync(helper, 'existing-helper-fixture');
  }
  const oldBundle = join(f.projectDir, 'bin/VoicePTTHelper.app');
  mkdirSync(join(oldBundle, 'Contents'), { recursive: true });
  writeFileSync(join(oldBundle, 'Contents/Info.plist'), 'old input helper');
  mkdirSync(join(f.projectDir, 'assets'));
  writeFileSync(join(f.projectDir, 'assets/logo.svg'), '<svg>old icon</svg>');
  mkdirSync(join(f.projectDir, 'src'));
  writeFileSync(join(f.projectDir, 'src/macos_ptt_helper.swift'), 'old input source');
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/install.mjs'), '--project-dir', f.projectDir, '--plugin-dir', f.pluginDir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).buildHelper, false);
  const portrait = readdirSync(join(ROOT, 'assets/character-portraits')).find(name => name.endsWith('.webp'));
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'LICENSES/GPT-SoVITS-MIT.txt', 'README.md', 'INSTALL.md', 'VALIDATION.md', 'release-info.json', 'release-verification.json', 'assets/logo.png', 'assets/screenshots/model-library.png', 'assets/screenshots/voice-settings.png', 'assets/screenshots/voice-cloning.png', 'assets/character-portraits/index.json', 'assets/character-portraits/coverage.json', 'assets/character-portraits/' + portrait]) {
    for (const target of [f.projectDir, f.pluginDir]) assert.deepEqual(readFileSync(join(target, name)), readFileSync(join(ROOT, name)));
  }
  if (isWindows) assert.equal(readFileSync(helper, 'utf8'), 'existing-helper-fixture');
  assert.equal(JSON.parse(readFileSync(join(f.pluginDir, 'plugin.json'), 'utf8')).logo, 'assets/logo.png');
  assert.match(readFileSync(join(f.pluginDir, 'README.md'), 'utf8'), /src="assets\/logo\.png"/);
  assert.equal(existsSync(join(f.projectDir, 'assets/logo.svg')), false);
  assert.equal(existsSync(oldBundle), false);
  assert.equal(existsSync(join(f.projectDir, 'src/macos_ptt_helper.swift')), false);
  const backup = JSON.parse(result.stdout).backupDir;
  assert.equal(readFileSync(join(backup, 'project/assets/logo.svg'), 'utf8'), '<svg>old icon</svg>');
  assert.equal(readFileSync(join(backup, 'project/bin/VoicePTTHelper.app/Contents/Info.plist'), 'utf8'), 'old input helper');
  assert.equal(existsSync(join(f.pluginDir, 'rules/AGENTS.md')), false);
});

test('Windows 更新保留宿主监听中的插件目录', { skip: !isWindows }, async t => {
  const f = fixture(t), helper = windowsHelper(f.projectDir);
  mkdirSync(join(helper, '..'), { recursive: true });
  writeFileSync(helper, 'existing-helper-fixture');
  mkdirSync(f.pluginDir, { recursive: true });
  writeFileSync(join(f.pluginDir, 'plugin.json'), '{"name":"voice-companion","version":"old"}');
  writeFileSync(join(f.pluginDir, 'obsolete.txt'), 'old distribution file');
  const child = spawn(process.execPath, ['-e', 'process.stdout.write("ready"); setTimeout(() => process.exit(0), 2500)'], {
    cwd: f.pluginDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  const exited = once(child, 'exit');
  await once(child.stdout, 'data');
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/install.mjs'), '--project-dir', f.projectDir, '--plugin-dir', f.pluginDir], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).ok, true);
  assert.equal(JSON.parse(readFileSync(join(f.pluginDir, 'plugin.json'), 'utf8')).version, json('plugin.json').version);
  assert.equal(existsSync(join(f.pluginDir, 'obsolete.txt')), false);
  await exited;
});

test('Windows 文件覆盖失败恢复原插件和运行文件', { skip: !isWindows }, t => {
  const f = fixture(t), helper = windowsHelper(f.projectDir);
  mkdirSync(join(helper, '..'), { recursive: true });
  writeFileSync(helper, 'existing-helper-fixture');
  mkdirSync(join(f.pluginDir, 'README.md'), { recursive: true });
  const previous = '{"name":"voice-companion","version":"old"}';
  writeFileSync(join(f.pluginDir, 'plugin.json'), previous);
  writeFileSync(join(f.pluginDir, 'README.md', 'keep.txt'), 'original content');
  writeFileSync(join(f.pluginDir, 'obsolete.txt'), 'original distribution file');
  const oldBundle = join(f.projectDir, 'bin/VoicePTTHelper.app/Contents');
  mkdirSync(oldBundle, { recursive: true });
  writeFileSync(join(oldBundle, 'Info.plist'), 'old input helper');
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/install.mjs'), '--project-dir', f.projectDir, '--plugin-dir', f.pluginDir], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /已回滚/);
  assert.equal(readFileSync(join(f.pluginDir, 'plugin.json'), 'utf8'), previous);
  assert.equal(readFileSync(join(f.pluginDir, 'README.md', 'keep.txt'), 'utf8'), 'original content');
  assert.equal(readFileSync(join(f.pluginDir, 'obsolete.txt'), 'utf8'), 'original distribution file');
  assert.equal(existsSync(join(f.pluginDir, 'INSTALL.md')), false);
  assert.equal(existsSync(join(f.projectDir, 'manager')), false);
  assert.equal(readFileSync(helper, 'utf8'), 'existing-helper-fixture');
  assert.equal(readFileSync(join(oldBundle, 'Info.plist'), 'utf8'), 'old input helper');
});

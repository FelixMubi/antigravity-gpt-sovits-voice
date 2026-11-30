import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { isWindows, powershell, runtimeExecutable, ttsLaunchSpec } from '../scripts/platform.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('空模型库首次启动时等待用户选择声线', () => {
  const source = readFileSync(join(root, 'sidecars', 'voice_panel', 'main.mjs'), 'utf8');
  const functionSource = source.slice(source.indexOf('function loadPersistedState()'), source.indexOf('\nconst state ='));
  const load = runInNewContext(`(${functionSource})`, {
    voicesConfig: { default_voice: '', voices: {} },
    STATE_FILE: 'new-settings.json', existsSync: () => false,
    DEFAULT_VOICE_PROMPT: '默认提示词',
  });
  const settings = load();
  assert.equal(settings.voice, '');
  assert.equal(settings.enabled, false);
  assert.equal(settings.outputLanguage, 'zh');
  assert.equal(settings.boundConversations.length, 0);
});

test('升级旧版设置时保留声线和播报会话', () => {
  const source = readFileSync(join(root, 'sidecars', 'voice_panel', 'main.mjs'), 'utf8');
  const functionSource = source.slice(source.indexOf('function loadPersistedState()'), source.indexOf('\nconst state ='));
  const conversationId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const previous = {
    enabled: true, voice: 'sparkle', speed: 1.1, outputLanguage: 'zh',
    boundConversations: [conversationId, 'invalid'], voicePrompt: '请简短回答。',
    keycode: 163, pttMode: 'fixed', pttTargetConvId: conversationId,
  };
  const load = runInNewContext(`(${functionSource})`, {
    voicesConfig: { default_voice: 'sparkle', voices: { sparkle: { speed_factor: .88 } } },
    STATE_FILE: 'previous-settings.json', existsSync: () => true, readFileSync: () => JSON.stringify(previous),
    DEFAULT_VOICE_PROMPT: '默认提示词', VOICE_PROMPT_LIMIT: 500,
    PLAYBACK_MODES: ['adaptive', 'realtime', 'buffered'], OUTPUT_LANGUAGES: ['auto', 'zh', 'ja'],
    ID_RE: /^[0-9a-f-]{8,}$/i,
  });
  const settings = load();
  assert.equal(settings.voice, 'sparkle');
  assert.equal(settings.speed, 1.1);
  assert.equal(settings.outputLanguage, 'zh');
  assert.equal(settings.voicePrompt, '请简短回答。');
  assert.deepEqual(Array.from(settings.boundConversations), [conversationId]);
  for (const key of ['keycode', 'pttMode', 'pttTargetConvId']) assert.equal(Object.hasOwn(settings, key), false);
});

test('Windows 安装引导只检查时保留目标目录为空', { skip: !isWindows }, t => {
  const directory = mkdtempSync(join(tmpdir(), 'voice bootstrap '));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const target = join(directory, 'not installed');
  const result = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'Install.ps1'),
    '-CheckOnly', '-GptRoot', join(directory, 'engine'), '-ProjectDirectory', target, '-NodePath', process.execPath], {
    encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const plan = JSON.parse(result.stdout.replace(/^\uFEFF/, ''));
  assert.equal(plan.nodeAvailable, true);
  assert.equal(plan.engineAvailable, false);
  assert.equal(plan.project, target);
  assert.equal(plan.modelDownloads, 0);
  assert.equal(plan.engineDownloadBytes, 8835144925);
  assert.equal(readdirSync(directory).length, 0);
});

test('从嵌入式、venv 或 Conda 环境查找可执行文件', t => {
  const runtime = mkdtempSync(join(tmpdir(), 'voice runtime '));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const directory = join(runtime, 'Scripts');
  mkdirSync(directory);
  const python = join(directory, 'python.exe');
  writeFileSync(python, 'fixture');
  assert.equal(runtimeExecutable(runtime, 'python'), python);
  assert.throws(() => runtimeExecutable(join(runtime, 'missing'), 'python'), /python/);
});

test('Windows TTS 直接启动 Python 并传递含空格的路径', { skip: !isWindows }, t => {
  const project = mkdtempSync(join(tmpdir(), 'voice project '));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  mkdirSync(join(project, 'configs'));
  mkdirSync(join(project, 'python runtime'));
  writeFileSync(join(project, 'python runtime', 'python.exe'), 'fixture');
  writeFileSync(join(project, 'configs', 'test_tts_infer.yaml'), 'custom:\n  device: cpu\n');
  const config = { gpt_sovits_root: join(project, 'GPT engine'), gpt_sovits_runtime: join(project, 'python runtime'), api_port: 12345 };
  const launch = ttsLaunchSpec(project, config, 'test', join(project, 'runtime data'));
  assert.equal(launch.command, join(config.gpt_sovits_runtime, 'python.exe'));
  assert.ok(launch.args.includes(join(project, 'scripts', 'tts_runtime.py')));
  assert.equal(launch.options.cwd, config.gpt_sovits_root);
  assert.equal(launch.options.env.PYTHONPATH, [join(config.gpt_sovits_root, 'GPT_SoVITS'), config.gpt_sovits_root].join(delimiter));
  assert.equal(launch.options.env.API_PORT, '12345');
  assert.equal(readFileSync(launch.args.at(-1), 'utf8'), 'custom:\n  device: cpu\n');
  assert.throws(() => ttsLaunchSpec(project, config, '../bad', project), /无效/);
});

test('Python 锁与进程存活回归', () => {
  const result = spawnSync(process.env.VOICE_TEST_PYTHON || 'python', ['-B', join(root, 'tests', 'test_platform_runtime.py')], {
    windowsHide: true, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('Windows 换行符的 YAML 安装回归', () => {
  const result = spawnSync(process.env.VOICE_TEST_PYTHON || 'python', ['-B', join(root, 'tests', 'test_model_manager_files.py')], {
    windowsHide: true, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('停止自有 TTS 后等待 Windows 释放监听端口', async () => {
  const source = readFileSync(join(root, 'sidecars', 'voice_panel', 'main.mjs'), 'utf8');
  const functionSource = source.slice(source.indexOf('async function stopOwnedTtsProcess()'), source.indexOf('\nfunction cancelTtsStart()'));
  const probes = [true, true, false];
  const runtime = { ttsProc: null, ttsArch: 'test' };
  let terminated = 0;
  const stop = runInNewContext(`(${functionSource})`, {
    runtime, ownedTtsRecord: () => ({ pid: 123, pgid: 123 }), discoverOrphanTts: () => null,
    terminateProcessTree: pid => { assert.equal(pid, 123); terminated += 1; },
    processAlive: () => false, checkPortOpen: async () => probes.shift(), delay: async () => {},
    API_HOST: '127.0.0.1', API_PORT: 9880, TTS_PROCESS_FILE: 'test', rmSync: () => {},
  });
  await stop();
  assert.equal(terminated, 1);
  assert.equal(probes.length, 0);
  assert.equal(runtime.ttsStatus, 'stopped');
});

test('未知 TTS 监听者保持原样并报告冲突', async () => {
  const source = readFileSync(join(root, 'sidecars', 'voice_panel', 'main.mjs'), 'utf8');
  const functionSource = source.slice(source.indexOf('async function stopOwnedTtsProcess()'), source.indexOf('\nfunction cancelTtsStart()'));
  let terminated = false;
  const stop = runInNewContext(`(${functionSource})`, {
    runtime: { ttsProc: null }, ownedTtsRecord: () => null, discoverOrphanTts: () => null,
    terminateProcessTree: () => { terminated = true; }, checkPortOpen: async () => true,
    API_HOST: '127.0.0.1', API_PORT: 9880,
  });
  await assert.rejects(stop(), /9880/);
  assert.equal(terminated, false);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { isWindows, pauseAudio, playAudio, stopAudio, windowsHelper } from '../scripts/platform.mjs';
import { testWav } from './audio-fixture.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));
const helper = windowsHelper(project);
const skip = !isWindows || !existsSync(helper);

test('Windows 原生组件诊断识别器和输入设备', { skip }, () => {
  const result = JSON.parse(execFileSync(helper, ['diagnose'], { encoding: 'utf8', windowsHide: true }));
  assert.equal(result.platform, 'win32');
  assert.ok(Array.isArray(result.recognizers));
  assert.ok(Number.isInteger(result.microphones));
});

test('Windows 长路径 WAV 播放、暂停与继续使用同一个进程', { skip, timeout: 10000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'voice playback '));
  const audioDirectory = join(directory, '语音伴侣 Antigravity playback regression', 'sidecar_data', 'voice-companion', 'voice_panel', 'audio_chunks');
  mkdirSync(audioDirectory, { recursive: true });
  const wav = join(audioDirectory, 'silent test.wav');
  assert.ok(wav.length > 128);
  writeFileSync(wav, testWav(1.2));
  const player = playAudio(project, wav);
  t.after(() => { player.kill(); rmSync(directory, { recursive: true, force: true }); });
  const exit = new Promise((resolve, reject) => { player.once('error', reject); player.once('exit', resolve); });
  await delay(350);
  assert.equal(player.exitCode, null);
  pauseAudio(player, true);
  await delay(1400);
  assert.equal(player.exitCode, null);
  pauseAudio(player, false);
  assert.equal(await exit, 0);
  const interrupted = playAudio(project, wav);
  const stopped = new Promise((resolve, reject) => { interrupted.once('error', reject); interrupted.once('exit', resolve); });
  await delay(250);
  stopAudio(interrupted);
  assert.equal(await stopped, 0);
});

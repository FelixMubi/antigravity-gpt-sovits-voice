import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { bufferDecision, createPerformanceStore, profileSignature, remainingSeconds, wavSeconds } from '../sidecars/voice_panel/performance.mjs';

import { testWav } from './audio-fixture.mjs';

const waiting = { mode: 'adaptive', rtf: null, complete: false, primed: false, forced: false, seconds: 1, bytes: 16000, chunks: 1 };

test('读取真实 WAV 时长，拒绝截断或未知格式而不伪造零时长', () => {
  assert.equal(wavSeconds(testWav(2.5)), 2.5);
  assert.equal(wavSeconds(testWav(1).subarray(0, 100)), null);
  assert.equal(wavSeconds(Buffer.from('not wav')), null);
});
test('WAV 的附加奇数长度块不影响真实时长', () => {
  const wav = testWav(2), junk = Buffer.from([74, 85, 78, 75, 1, 0, 0, 0, 7, 0]);
  const result = Buffer.concat([wav.subarray(0, 36), junk, wav.subarray(36)]);
  result.writeUInt32LE(result.length - 8, 4); assert.equal(wavSeconds(result), 2);
});
test('同一声线按音频总时长计算速度，记录可重启读取且不包含文本', t => {
  const dir = mkdtempSync(join(tmpdir(), 'performance-test-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'stats.json'), store = createPerformanceStore(file);
  store.record('one', 'sig', 1, { synthMs: 1000, audioSeconds: 1, chars: 4, text: '不能存下这段文字' });
  store.record('one', 'sig', 1, { synthMs: 3000, audioSeconds: 9, chars: 20 });
  store.record('two', 'sig2', 1, { synthMs: 5000, audioSeconds: 1, chars: 5 });
  store.loaded('one', 'sig', 12500);
  assert.equal(createPerformanceStore(file).snapshot('one', 'sig', 1).rtf, .4);
  assert.equal(store.snapshot('two', 'sig2', 1).rtf, 5);
  assert.equal(store.snapshot('one', 'sig', 1).loadMs, 12500);
  assert.equal(readFileSync(file, 'utf8').includes('不能存下'), false);
});
test('采样或加速配置改变后旧记录不再冒充当前性能，语速变化明确标记', t => {
  const dir = mkdtempSync(join(tmpdir(), 'performance-signature-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const yaml = join(dir, 'model.yaml'); writeFileSync(yaml, 'device: cpu');
  const profile = { config_yaml: yaml, sample_steps: 16 }, first = profileSignature(profile);
  const store = createPerformanceStore(join(dir, 'stats.json')); store.record('v', first, 1, { synthMs: 2000, audioSeconds: 1, chars: 4 });
  assert.equal(store.snapshot('v', first, 1.2).matchesSpeed, false);
  writeFileSync(yaml, 'device: cuda');
  assert.equal(store.snapshot('v', profileSignature(profile), 1).measured, false);
  const relative = profileSignature({ config_yaml: 'model.yaml', sample_steps: 16 }, dir);
  writeFileSync(yaml, 'device: cpu');
  assert.notEqual(profileSignature({ config_yaml: 'model.yaml', sample_steps: 16 }, dir), relative);
  assert.notEqual(first, profileSignature({ ...profile, sample_steps: 32 }));
});
test('只保留最近24段，失败记录不改变有效速度，错误保存可见且仍可读', t => {
  const dir = mkdtempSync(join(tmpdir(), 'performance-limits-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = createPerformanceStore(join(dir, 'stats.json'));
  for (let i = 0; i < 30; i++) store.record('v', 's', 1, { synthMs: (i < 6 ? 100000 : 1000), audioSeconds: 1, chars: 2 });
  store.fail('v', 's', 1); const stats = store.snapshot('v', 's', 1);
  assert.equal(stats.rtf, 1); assert.equal(stats.count, 30); assert.equal(stats.failures, 1);
  let error = ''; const failed = createPerformanceStore(join(dir, 'missing', 'stats.json'), message => { error = message; });
  failed.record('v', 's', 1, { synthMs: 1000, audioSeconds: 2, chars: 3 });
  assert.ok(error.includes('未能保存')); assert.equal(failed.snapshot('v', 's', 1).rtf, .5);
});
test('尽快播放立即放行，整段缓冲等待同一条回复，完成后小段也放行', () => {
  assert.equal(bufferDecision({ ...waiting, mode: 'realtime' }).ready, true);
  assert.equal(bufferDecision({ ...waiting, mode: 'buffered', seconds: 20 }).ready, false);
  assert.equal(bufferDecision({ ...waiting, mode: 'buffered', complete: true }).ready, true);
});
test('自适应按实测快慢选不同缓冲，未测声线不冒充快模型', () => {
  assert.equal(bufferDecision(waiting).targetSeconds, 3);
  assert.equal(bufferDecision({ ...waiting, rtf: .5 }).targetSeconds, 1.5);
  assert.equal(bufferDecision({ ...waiting, rtf: 1 }).targetSeconds, 6);
  assert.equal(bufferDecision({ ...waiting, rtf: 2, seconds: 20 }).ready, false);
  assert.equal(bufferDecision({ ...waiting, rtf: 2, complete: true }).ready, true);
  assert.equal(bufferDecision({ ...waiting, rtf: 1, underruns: 2 }).targetSeconds, 10);
});
test('长回复达到时长、字节或段数限制即放行，不会因旧三段队列锁死', () => {
  for (const cap of [{ seconds: 60 }, { bytes: 16 * 1024 * 1024 }, { chunks: 64 }]) {
    const result = bufferDecision({ ...waiting, mode: 'buffered', ...cap });
    assert.equal(result.ready, true); assert.equal(result.capped, true);
  }
  assert.equal(bufferDecision({ ...waiting, forced: true }).ready, true);
  assert.equal(bufferDecision({ ...waiting, primed: true }).ready, true);
  assert.equal(bufferDecision({ ...waiting, chunks: 0, complete: true }).ready, false);
});
test('暂停期间的播放剩余时长冻结，继续后只扣除实际播放时间', () => {
  assert.equal(remainingSeconds({ seconds: 10, elapsedMs: 2000, startedAt: 1000 }, 4000, false), 5);
  assert.equal(remainingSeconds({ seconds: 10, elapsedMs: 2000, startedAt: null }, 9000, true), 8);
  assert.equal(remainingSeconds({ seconds: 10, elapsedMs: 2000, startedAt: 10000 }, 11000, false), 7);
  assert.equal(remainingSeconds({ seconds: 1, elapsedMs: 2000, startedAt: null }, 9000, false), 0);
});

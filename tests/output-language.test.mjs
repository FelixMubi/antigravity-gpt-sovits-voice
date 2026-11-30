import assert from 'node:assert/strict';
import test from 'node:test';
import { performanceKey, sampleText } from '../sidecars/voice_panel/output-language.mjs';
import { profileSignature } from '../sidecars/voice_panel/performance.mjs';

test('试听示例跟随手动输出语言，自动模式参考音频语言独立选择示例', () => {
  assert.match(sampleText('ja', 'zh'), /こんにちは/);
  assert.match(sampleText('zh', 'ja'), /你好/);
  assert.match(sampleText('auto', 'ja'), /こんにちは/);
  assert.match(sampleText('auto', 'zh'), /你好/);
});
test('同一声线在不同输出语言下的性能摘要不相同', () => {
  assert.notEqual(performanceKey('voice', 'ja'), performanceKey('voice', 'zh'));
  assert.notEqual(profileSignature({}, '.', 'ja'), profileSignature({}, '.', 'auto'));
});

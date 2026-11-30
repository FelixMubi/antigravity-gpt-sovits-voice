import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { prepareSpeechText, synthesisLanguage } from '../sidecars/voice_panel/chinese-narration.mjs';
import { finishSentence, packSentences, splitSentences } from '../sidecars/voice_panel/sentences.mjs';

const source = readFileSync(new URL('../sidecars/voice_panel/main.mjs', import.meta.url), 'utf8');

function narration(outputLanguage = 'zh') {
  const cleaner = source.slice(source.indexOf('function cleanLineForTts('), source.indexOf('function conversationPrompt('));
  const reply = source.slice(source.indexOf('function spokenReply('), source.indexOf('// Concurrent TTS'));
  return runInNewContext(`${cleaner}\n${reply}\n({ extractSpeakableSentences, spokenReply })`, {
    state: { outputLanguage, replyMode: 'full' }, basename, finishSentence, splitSentences, prepareSpeechText,
  });
}

test('会话朗读清理代码、表格、链接、公式和英文，连续保留中文正文', () => {
  const content = [
    '你好，CPU 已就绪。',
    '```js',
    'console.log("中文代码也跳过");',
    '```',
    '| 列名 | 数据 |',
    '| --- | --- |',
    '| 不朗读 | 内容 |',
    '调用 `runTask(123)` 后继续。',
    '阅读[文档](https://example.org/docs)。',
    '$$',
    'x^2 + y^2 = z^2',
    '$$',
    '完成23.5%，稍后再聊。',
  ].join('\n');
  const spoken = narration().spokenReply(content).join('');
  assert.equal(spoken.replace(/\s/g, ''), '你好，已就绪。调用后继续。阅读文档。完成百分之二十三点五，稍后再聊。');
  assert.doesNotMatch(spoken, /[A-Za-z0-9]|不懂|巴拉|代码已经|中文代码|列名|不朗读/);
  assert.match(content, /console\.log|x\^2|CPU/);
});

test('没有正文的回复静默跳过，未闭合代码或数学块也不生成说明', () => {
  const cleaner = narration();
  for (const content of [
    'Hello, world!', 'こんにちは！', '√2。', '$$\nx^2+y^2=z^2\n$$',
    '```python\nprint("你好")\n```', '```python\nprint("你好")',
    '$$\nx^2+y^2=z^2', 'https://example.org/docs', '`中文行内代码`',
    '| 列名 | 数据 |\n| --- | --- |',
  ]) {
    assert.deepEqual(Array.from(cleaner.spokenReply(content)), [], content);
  }
  assert.equal(cleaner.spokenReply('前面的说明。\n$$\nx^2').join(''), '前面的说明。');
});

test('自动和日语朗读继续支持外语，纯代码回复均静默跳过', () => {
  for (const language of ['auto', 'ja']) {
    const cleaner = narration(language);
    assert.equal(cleaner.spokenReply('こんにちは。Hello!').join(''), 'こんにちは。Hello!');
    assert.deepEqual(Array.from(cleaner.spokenReply('```js\nconst value = 1;\n```')), []);
  }
});

test('空语音副本不进入合成队列，也不打断正在播放的内容', () => {
  const effects = { interrupts: 0, pumps: 0 };
  const bindings = {
    state: { voice: 'test', speed: 1, outputLanguage: 'zh' }, playEpoch: 0, replySequence: 0,
    replyGroups: new Map(), synthQueue: [], prepareSpeechText, packSentences,
    interruptPlayback() { effects.interrupts++; }, pumpSynth() { effects.pumps++; },
  };
  const enqueueSource = source.slice(source.indexOf('function enqueueSentences('), source.indexOf('function ttsPayload('));
  const enqueue = runInNewContext(`(${enqueueSource})`, bindings);
  enqueue(['Hello!', '√2。', '🙂']);
  assert.equal(bindings.synthQueue.length, 0);
  assert.equal(bindings.replyGroups.size, 0);
  assert.deepEqual(effects, { interrupts: 0, pumps: 0 });

  enqueue(['Hello!', '第一句，继续说话。', '√2。', '第二句，顺畅接上。']);
  assert.equal(bindings.synthQueue.length, 1);
  assert.equal(bindings.synthQueue[0].text, '第一句，继续说话。第二句，顺畅接上。');
  assert.equal(bindings.replyGroups.get(1).pending, 1);
  assert.deepEqual(effects, { interrupts: 1, pumps: 1 });
});

test('最终合成载荷只清理目标文字，参考音频原文保持匹配', () => {
  const payloadSource = source.slice(source.indexOf('function ttsPayload('), source.indexOf('async function requestAudio('));
  const payload = runInNewContext(`(${payloadSource})`, {
    prepareSpeechText, synthesisLanguage,
    voicesConfig: { voices: { test: { ref_audio_path: 'reference.wav', prompt_text: 'Hello，参考原文。', prompt_lang: 'auto' } } },
  });
  const result = payload({ voice: 'test', outputLanguage: 'zh', text: '你好 CPU，公式√2。继续说话。', speed: 1 });
  assert.equal(result.text, '你好，公式。继续说话。');
  assert.equal(result.text_lang, 'all_zh');
  assert.equal(result.prompt_text, 'Hello，参考原文。');
  assert.equal(result.prompt_lang, 'auto');
});

test('试听接口在启动引擎前跳过空语音，正常正文使用相同的清理入口', async () => {
  const cleaner = narration();
  const calls = { starts: 0, queued: [] };
  let handler;
  const route = source.slice(source.indexOf("app.api('/api/test-voice',"), source.indexOf('// API: Stop current audio'));
  runInNewContext(route, {
    app: { api(path, callback) { handler = callback; } },
    referenceRecording: false, state: { enabled: true, outputLanguage: 'zh', voice: 'test' },
    voicesConfig: { voices: { test: { prompt_lang: 'zh' } } }, playEpoch: 0,
    extractSpeakableSentences: cleaner.extractSpeakableSentences,
    async ensureTtsServerForVoice() { calls.starts++; return true; },
    enqueueSentences(sentences) { calls.queued.push(Array.from(sentences)); },
  });
  const skipped = await handler({ text: 'Hello! √2。' });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);
  assert.equal(calls.starts, 0);
  assert.equal(calls.queued.length, 0);

  const spoken = await handler({ text: '你好 CPU，继续。' });
  assert.equal(spoken.ok, true);
  assert.equal(calls.starts, 1);
  assert.deepEqual(calls.queued, [['你好，继续。']]);
});

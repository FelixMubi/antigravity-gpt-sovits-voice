import assert from 'node:assert/strict';
import test from 'node:test';
import { packSentences, splitSentences, synthesisTimeoutMs } from '../sidecars/voice_panel/sentences.mjs';

test('中英文句末划分保持小数、版本号、问号和右引号', () => {
  assert.deepEqual(splitSentences('她说：“版本1.5.1已经好了！”现在可以试试吗？Sure, try version 1.5.1. It works!'), [
    '她说：“版本1.5.1已经好了！”', '现在可以试试吗？', 'Sure, try version 1.5.1.', 'It works!',
  ]);
});
test('句内逗号、分号、冒号及省略号保留，连续句末标点属于同一句', () => {
  assert.deepEqual(splitSentences('我想……先检查一下：带上水、点心，确认天气；然后出门吧！？”好，我们一起走。'), [
    '我想……先检查一下：带上水、点心，确认天气；然后出门吧！？”', '好，我们一起走。',
  ]);
});
test('默认把多个完整句合成同一语段，保留标点和全部正文', () => {
  assert.deepEqual(packSentences(['今天的天气很好，我们一起去公园走走。下午再去市场买一些水果。']), [
    '今天的天气很好，我们一起去公园走走。下午再去市场买一些水果。',
  ]);
});
test('短句合并保留整句，达到目标后下一句独立且永不凑字截断', () => {
  const long = '这是超过旧字数目标的完整一句话，'.repeat(5) + '在这里结束。';
  assert.deepEqual(packSentences(['好的。', long, '这是后面的另一句完整说明，我们稍后再讨论。'], { targetChars: 64 }), [
    '好的。' + long, '这是后面的另一句完整说明，我们稍后再讨论。',
  ]);
});

test('普通九句话合并成长语段，短尾句不会单独打开播放器', () => {
  const values=[18,37,39,34,25,32,33,28,34].map(length=>'这'.repeat(length-1)+'。');
  const parts=packSentences(values);
  assert.deepEqual(parts.map(value=>value.length),[128,152]);
  assert.equal(parts.join(''),values.join(''));
});
test('更长请求有足够等待时间且保持有限上限，短请求不延长基础等待', () => {
  assert.equal(synthesisTimeoutMs(25),90000);
  assert.ok(synthesisTimeoutMs(140)>180000);
  assert.equal(synthesisTimeoutMs(1000),300000);
});

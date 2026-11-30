import assert from 'node:assert/strict';
import test from 'node:test';
import { joinPcmWaves, pcmWave } from '../sidecars/voice_panel/audio-buffer.mjs';
import { testWav } from './audio-fixture.mjs';

test('拼接逐字节保留每段PCM和所有句首，保护静音只加在整段最前面', () => {
  const waves = [testWav(.1),testWav(.2),testWav(.3)];
  waves.forEach((wave,i) => { wave.writeInt16LE(2000+i,44); wave.writeInt16LE(-1000-i,wave.length-2); });
  const result = joinPcmWaves(waves), decoded = pcmWave(result.audio);
  const lead = 8000 * .12 * 2;
  assert.equal(result.sourceCount,3); assert.equal(result.leadInSeconds,.12);
  assert.ok(decoded.data.subarray(0,lead).every(value=>value===0));
  assert.deepEqual(decoded.data.subarray(lead),Buffer.concat(waves.map(wave=>pcmWave(wave).data)));
  assert.equal(decoded.seconds,.72);
});
test('不匹配的采样率、损坏及不支持格式不做拼接，不改写原始音频', () => {
  const first=testWav(.2), other=Buffer.from(first); other.writeUInt32LE(16000,24);other.writeUInt32LE(32000,28);
  assert.equal(joinPcmWaves([first,other]),null);
  assert.equal(joinPcmWaves([first.subarray(0,100)]),null);
  const compressed=Buffer.from(first);compressed.writeUInt16LE(6,20);
  assert.equal(joinPcmWaves([compressed]),null);
  assert.equal(joinPcmWaves([]),null);
});
test('8位PCM的保护静音使用中点128，避免引入直流跳变', () => {
  const wave=Buffer.alloc(48);wave.write('RIFF');wave.writeUInt32LE(40,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);
  wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(8000,24);wave.writeUInt32LE(8000,28);wave.writeUInt16LE(1,32);wave.writeUInt16LE(8,34);
  wave.write('data',36);wave.writeUInt32LE(4,40);wave.set([130,132,134,136],44);
  const output=pcmWave(joinPcmWaves([wave]).audio);
  assert.ok(output.data.subarray(0,960).every(value=>value===128));assert.deepEqual(output.data.subarray(960),Buffer.from([130,132,134,136]));
});

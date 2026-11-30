// Lossless playback assembly: retain every original PCM byte. Never trim or
// cross-fade speech in an attempt to make a boundary quieter.
export function pcmWave(input) {
  const wav = Buffer.from(input);
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null;
  const end = wav.readUInt32LE(4) + 8;
  if (end > wav.length || end < 44) return null;
  let format = null;
  const chunks = [];
  for (let offset = 12; offset + 8 <= end;) {
    const size = wav.readUInt32LE(offset + 4), start = offset + 8;
    if (start + size > end) return null;
    const type = wav.toString('ascii', offset, offset + 4);
    if (type === 'fmt ') format = wav.subarray(start, start + size);
    if (type === 'data') chunks.push(wav.subarray(start, start + size));
    offset = start + size + size % 2;
  }
  if (!format || format.length < 16 || !chunks.length) return null;
  const encoding = format.readUInt16LE(0), channels = format.readUInt16LE(2), rate = format.readUInt32LE(4);
  const byteRate = format.readUInt32LE(8), align = format.readUInt16LE(12), bits = format.readUInt16LE(14);
  if (encoding !== 1 || !channels || !rate || !align || bits % 8 || !bits || align !== channels * bits / 8 || byteRate !== rate * align) return null;
  const data = Buffer.concat(chunks);
  if (!data.length || data.length % align) return null;
  return { format, encoding, channels, rate, byteRate, align, bits, data, seconds: data.length / byteRate };
}

export function joinPcmWaves(inputs, { leadInMs = 120 } = {}) {
  if (!inputs.length || !Number.isFinite(leadInMs) || leadInMs < 0 || leadInMs > 1000) return null;
  const waves = inputs.map(pcmWave);
  const first = waves[0];
  if (!first || waves.some(wave => !wave || !wave.format.equals(first.format))) return null;
  const leadFrames = Math.round(first.rate * leadInMs / 1000);
  const lead = Buffer.alloc(leadFrames * first.align, first.encoding === 1 && first.bits === 8 ? 128 : 0);
  const data = Buffer.concat([lead, ...waves.map(wave => wave.data)]);
  const fmtPadding = first.format.length % 2, dataPadding = data.length % 2;
  const result = Buffer.alloc(12 + 8 + first.format.length + fmtPadding + 8 + data.length + dataPadding);
  result.write('RIFF'); result.writeUInt32LE(result.length - 8, 4); result.write('WAVEfmt ', 8);
  result.writeUInt32LE(first.format.length, 16); first.format.copy(result, 20);
  const header = 20 + first.format.length + fmtPadding;
  result.write('data', header); result.writeUInt32LE(data.length, header + 4); data.copy(result, header + 8);
  return { audio: result, seconds: data.length / first.byteRate, leadInSeconds: leadFrames / first.rate, sourceCount: waves.length };
}

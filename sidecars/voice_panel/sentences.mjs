const END = /[。！？!?]/u;
const CLOSER = /[”’"'」』）)】》〉]/u;
const HAS_WORD = /[\p{L}\p{N}]/u;

export function finishSentence(text) {
  const value = String(text || '').trim();
  return value && !/[。！？!?.…][”’"'」』）)】》〉]*$/u.test(value) ? value + '。' : value;
}

// Commas, semicolons and colons belong inside the sentence. Keep closing
// quotes with their sentence and keep decimal/version dots inside numbers.
export function splitSentences(text) {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  const result = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    const period = char === '.' && !( /\d/u.test(source[i - 1] || '') && /\d/u.test(next || '') ) && (!next || /\s/u.test(next) || CLOSER.test(next));
    if (!END.test(char) && !period) continue;
    let end = i + 1;
    while (end < source.length && (END.test(source[end]) || CLOSER.test(source[end]) || source[end] === '.')) end++;
    const sentence = source.slice(start, end).trim();
    if (HAS_WORD.test(sentence)) result.push(sentence);
    start = end; i = end - 1;
  }
  const tail = source.slice(start).trim();
  if (HAS_WORD.test(tail)) result.push(finishSentence(tail));
  return result;
}

// Generate several complete sentences together so the model keeps context.
// The target is soft: neither commas nor words are ever cut to fill a block.
export function packSentences(values, { targetChars = 140 } = {}) {
  const sentences = values.flatMap(splitSentences);
  const target = Number.isInteger(targetChars) && targetChars > 0 ? Math.min(targetChars, 240) : 140;
  const packed = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && current.length >= 12 && current.length + sentence.length > target) {
      packed.push(current); current = '';
    }
    current += sentence;
  }
  if (current) packed.push(current);
  // Avoid a short final sentence reopening the player on its own when it can
  // safely fit with the preceding complete block.
  if (packed.length > 1 && packed.at(-1).length < target * .35 && packed.at(-2).length + packed.at(-1).length <= target * 1.3) {
    const tail = packed.pop(); packed[packed.length - 1] += tail;
  }
  return packed;
}

export function synthesisTimeoutMs(characters) {
  return Math.min(300000, Math.max(90000, 30000 + characters * 1800));
}

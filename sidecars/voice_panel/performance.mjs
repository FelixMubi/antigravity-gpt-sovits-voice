import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

export const PLAYBACK_MODES = ['adaptive', 'realtime', 'buffered'];
export const BUFFER_LIMITS = Object.freeze({ seconds: 60, bytes: 16 * 1024 * 1024, chunks: 64 });

// Only accept complete RIFF PCM/float data. Never turn an unknown duration into 0s.
export function wavSeconds(input) {
  const wav = Buffer.from(input);
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null;
  const end = wav.readUInt32LE(4) + 8;
  if (end > wav.length || end < 44) return null;
  let byteRate = 0, blockAlign = 0, bytes = 0;
  for (let offset = 12; offset + 8 <= end;) {
    const size = wav.readUInt32LE(offset + 4), start = offset + 8;
    if (start + size > end) return null;
    const type = wav.toString('ascii', offset, offset + 4);
    if (type === 'fmt ' && size >= 16) {
      if (![1, 3, 65534].includes(wav.readUInt16LE(start))) return null;
      byteRate = wav.readUInt32LE(start + 8);
      blockAlign = wav.readUInt16LE(start + 12);
    }
    if (type === 'data') bytes += size;
    offset = start + size + (size % 2);
  }
  return byteRate > 0 && blockAlign > 0 && bytes > 0 && bytes % blockAlign === 0 ? bytes / byteRate : null;
}

export function profileSignature(profile, projectDir = '.', outputLanguage = 'auto') {
  let yaml = '';
  try { yaml = readFileSync(resolve(projectDir, profile.config_yaml), 'utf8'); } catch {}
  const narration = 'paragraph-140-cut0-no-tail-padding' + (outputLanguage === 'zh' ? '-pure-chinese-v2-math-fallback' : '');
  return createHash('sha256').update(JSON.stringify({ schema: 4, narration, outputLanguage, profile, yaml })).digest('hex').slice(0, 24);
}

export function createPerformanceStore(file, onError = () => {}) {
  let entries = {}, loads = {};
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (saved.version === 1) { entries = saved.entries || {}; loads = saved.loads || {}; }
  } catch {}
  function persist() {
    try {
      writeFileSync(file + '.tmp', JSON.stringify({ version: 1, entries, loads }), { encoding: 'utf8', mode: 0o600 });
      renameSync(file + '.tmp', file);
    } catch { onError('性能记录未能保存，当前数据仍可查看；请检查本地目录是否可写。'); }
  }
  function valid(voice, signature) {
    const value = entries[voice];
    return value?.signature === signature && Array.isArray(value.samples) ? value : null;
  }
  return {
    record(voice, signature, speed, sample) {
      if (!(sample.synthMs > 0) || !(sample.audioSeconds > 0) || !Number.isFinite(sample.synthMs + sample.audioSeconds)) return false;
      const previous = valid(voice, signature);
      const value = previous?.speed === speed ? previous : { signature, speed, count: 0, failures: 0, samples: [] };
      // Deliberately persist timing metadata only, never the spoken text or audio.
      value.samples.push({ synthMs: sample.synthMs, audioSeconds: sample.audioSeconds, chars: sample.chars, at: Date.now() });
      value.samples = value.samples.slice(-24); value.count += 1;
      entries[voice] = value; persist(); return true;
    },
    fail(voice, signature, speed) {
      const previous = valid(voice, signature);
      const value = previous?.speed === speed ? previous : { signature, speed, count: 0, failures: 0, samples: [] };
      value.failures += 1; entries[voice] = value; persist();
    },
    loaded(voice, signature, loadMs) {
      if (Number.isFinite(loadMs) && loadMs >= 0) { loads[voice] = { signature, loadMs, at: Date.now() }; persist(); }
    },
    snapshot(voice, signature, speed) {
      const value = valid(voice, signature);
      const samples = value?.samples || [];
      const audioSeconds = samples.reduce((sum, item) => sum + item.audioSeconds, 0);
      const synthMs = samples.reduce((sum, item) => sum + item.synthMs, 0);
      const recent = samples.slice(-4), recentSeconds = recent.reduce((sum, item) => sum + item.audioSeconds, 0);
      const last = samples.at(-1);
      return {
        measured: audioSeconds > 0, count: value?.count || 0, failures: value?.failures || 0,
        speed: value?.speed ?? null, matchesSpeed: value?.speed === speed,
        rtf: audioSeconds > 0 ? synthMs / 1000 / audioSeconds : null,
        // React promptly if a backend falls back to CPU or the machine slows
        // down, instead of trusting an old fast average for another 24 turns.
        adaptiveRtf: recentSeconds > 0 ? Math.max(last.synthMs / 1000 / last.audioSeconds, recent.reduce((sum, item) => sum + item.synthMs, 0) / 1000 / recentSeconds) : null,
        last: last || null,
        loadMs: loads[voice]?.signature === signature ? loads[voice].loadMs : null,
      };
    },
  };
}

// A reply is a group: "whole reply" must never wait for later conversations.
// Long replies release a bounded batch to avoid a memory/queue deadlock.
export function bufferDecision({ mode, rtf, complete, primed, forced, seconds, bytes, chunks, underruns = 0 }) {
  const capped = seconds >= BUFFER_LIMITS.seconds || bytes >= BUFFER_LIMITS.bytes || chunks >= BUFFER_LIMITS.chunks;
  const whole = mode === 'buffered' || (mode === 'adaptive' && rtf !== null && rtf > 1.15);
  const targetSeconds = whole ? BUFFER_LIMITS.seconds : mode === 'realtime' ? 0 : rtf === null ? 3 : rtf < .85 ? 1.5 : Math.min(14, 6 + underruns * 2);
  const reason = mode === 'realtime' ? '生成一段即播放' : whole ? '等待本条回复完成；长回复最多缓冲 60 秒后分批播放' : rtf === null ? '暂无实测，先积累 3 秒声音' : rtf < .85 ? '生成快于播放，使用较短缓冲' : '生成接近播放速度，增加缓冲余量';
  return {
    ready: chunks > 0 && (forced || primed || complete || capped || (!whole && (seconds >= targetSeconds || seconds === 0))),
    targetSeconds, whole, capped, reason,
  };
}

export function remainingSeconds(clock, now, paused) {
  if (!clock || !Number.isFinite(clock.seconds)) return 0;
  const elapsed = clock.elapsedMs + (paused || clock.startedAt === null ? 0 : Math.max(0, now - clock.startedAt));
  return Math.max(0, clock.seconds - elapsed / 1000);
}

import { spawn, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  openSync,
  readSync,
  closeSync,
} from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import { loadModelManager, loadPortraitLibrary, loadVoiceClones } from './model-manager.mjs';
import { PLAYBACK_MODES, bufferDecision, createPerformanceStore, profileSignature, remainingSeconds, wavSeconds } from './performance.mjs';
import { finishSentence, packSentences, splitSentences, synthesisTimeoutMs } from './sentences.mjs';
import { pcmWave, joinPcmWaves } from './audio-buffer.mjs';
import { OUTPUT_LANGUAGES, performanceKey, sampleText } from './output-language.mjs';
import { prepareSpeechText, synthesisLanguage } from './chinese-narration.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
process.env.PATH = `${dirname(process.execPath)}${delimiter}${process.env.PATH || ''}`;
function resolveCompanionProject() {
  if (process.env.VOICE_COMPANION_PROJECT) return process.env.VOICE_COMPANION_PROJECT;
  try {
    const { projectDir } = JSON.parse(readFileSync(join(__dirname, 'companion-path.json'), 'utf8'));
    if (typeof projectDir === 'string' && isAbsolute(projectDir)) return projectDir;
  } catch {}
  return join(homedir(), '.gemini', 'antigravity', 'scratch', 'agy-voice-companion');
}
const COMPANION_PROJECT = resolveCompanionProject();
const { playAudio, pauseAudio, stopAudio, processIdentity,
  listenerPids, terminateProcessTree, ttsLaunchSpec } = await import(pathToFileURL(join(COMPANION_PROJECT, 'scripts', 'platform.mjs')).href);
const VOICES_JSON_PATH = join(COMPANION_PROJECT, 'configs', 'voices.json');

const DEFAULT_VOICE_PROMPT = '本轮请用自然口语简短回答，默认1–3句、60字内，先说重点，不用标题或列表；我要求详细时再展开。';
const VOICE_PROMPT_LIMIT = 500;
const VOICE_PROMPT_EXAMPLE = '你好，今天有什么安排？';

const ID_RE = /^[0-9a-f-]{8,}$/i;

// Locate Antigravity appData & persistent sidecar state directory
function resolvePaths() {
  const execData = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR;
  if (execData) {
    let appData = join(homedir(), '.gemini', 'antigravity');
    for (let d = execData; d !== dirname(d); d = dirname(d)) {
      if (basename(d) === 'sidecar_data') {
        appData = dirname(d);
        break;
      }
    }
    mkdirSync(execData, { recursive: true });
    return { appData, dataDir: execData };
  }
  const appData = join(homedir(), '.gemini', 'antigravity');
  const dataDir = join(COMPANION_PROJECT, '.runtime', 'sidecar_state');
  mkdirSync(dataDir, { recursive: true });
  return { appData, dataDir };
}

const { appData: APP_DATA_DIR, dataDir: STATE_DIR } = resolvePaths();
const BRAIN_DIR = join(APP_DATA_DIR, 'brain');
const STATE_FILE = join(STATE_DIR, 'voice_panel_state.json');
const TTS_PROCESS_FILE = join(STATE_DIR, 'tts_api.json');
const AUDIO_TMP_DIR = join(STATE_DIR, 'audio_chunks');
mkdirSync(AUDIO_TMP_DIR, { recursive: true });
for (const name of readdirSync(AUDIO_TMP_DIR)) {
  if (name.endsWith('.wav')) rmSync(join(AUDIO_TMP_DIR, name), { force: true });
}

function loadVoicesConfig() {
  try {
    return JSON.parse(readFileSync(VOICES_JSON_PATH, 'utf-8'));
  } catch {
    return {
      default_voice: '',
      api_host: '127.0.0.1',
      api_port: 9880,
      voices: {},
    };
  }
}

const voicesConfig = loadVoicesConfig();
const modelManager = await loadModelManager(COMPANION_PROJECT);
const portraitLibrary = await loadPortraitLibrary(COMPANION_PROJECT);
void modelManager.resume().catch((err) => console.error('模型任务恢复失败', err.message));
let voicesMtime = existsSync(VOICES_JSON_PATH) ? statSync(VOICES_JSON_PATH).mtimeMs : 0;
function refreshVoices() {
  const mtime = statSync(VOICES_JSON_PATH).mtimeMs;
  if (mtime === voicesMtime) return;
  const next = loadVoicesConfig();
  if (!next || typeof next.voices !== 'object') return;
  voicesConfig.voices = next.voices;
  voicesConfig.default_voice = next.default_voice;
  voicesMtime = mtime;
  if (!next.voices[state.voice]) {
    state.voice = next.default_voice || Object.keys(next.voices)[0] || '';
    saveState();
  }
}
const API_HOST = voicesConfig.api_host || '127.0.0.1';
const API_PORT = Number(voicesConfig.api_port || 9880);
const TTS_BASE_URL = `http://${API_HOST}:${API_PORT}`;

function voiceArch(voiceKey) {
  const configYaml = voicesConfig.voices[voiceKey]?.config_yaml;
  if (configYaml) return basename(configYaml, '_tts_infer.yaml');
  return voiceKey === 'furina' ? 'furina' : 'cyrene';
}

// Stay paused until plugin startup cleanup finishes, then enable the saved voice.
function loadPersistedState() {
  const defaultVoice = voicesConfig.voices[voicesConfig.default_voice]
    ? voicesConfig.default_voice : Object.keys(voicesConfig.voices)[0] || '';
  const defaults = {
    enabled: false,
    voice: defaultVoice,
    speed: voicesConfig.voices[defaultVoice]?.speed_factor || 0.88,
    replyMode: 'full',
    playbackMode: 'adaptive',
    outputLanguage: 'zh',
    voicePromptEnabled: true,
    voicePrompt: DEFAULT_VOICE_PROMPT,
    boundConversations: [],
  };
  try {
    if (!existsSync(STATE_FILE)) return defaults;
    const raw = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
    return {
      enabled: false,
      voice: typeof raw.voice === 'string' && voicesConfig.voices[raw.voice] ? raw.voice : defaults.voice,
      speed: Number.isFinite(raw.speed) ? Math.min(1.4, Math.max(0.65, raw.speed)) : defaults.speed,
      replyMode: raw.replyMode === 'conversation' ? 'conversation' : 'full',
      playbackMode: PLAYBACK_MODES.includes(raw.playbackMode) ? raw.playbackMode : 'adaptive',
      outputLanguage: OUTPUT_LANGUAGES.includes(raw.outputLanguage) ? raw.outputLanguage : defaults.outputLanguage,
      voicePromptEnabled: typeof raw.voicePromptEnabled === 'boolean' ? raw.voicePromptEnabled : true,
      voicePrompt: typeof raw.voicePrompt === 'string' && raw.voicePrompt.trim().length <= VOICE_PROMPT_LIMIT && (raw.voicePrompt.trim() || raw.voicePromptEnabled === false) ? raw.voicePrompt.trim() : DEFAULT_VOICE_PROMPT,
      boundConversations: Array.isArray(raw.boundConversations)
        ? raw.boundConversations.filter((id) => typeof id === 'string' && ID_RE.test(id))
        : [],
    };
  } catch {
    return defaults;
  }
}

const state = loadPersistedState();
function saveState() {
  try {
    writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(state, null, 2), 'utf-8');
    renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
    if (runtime.lastNotice.startsWith('保存设置失败:')) runtime.lastNotice = '';
    return true;
  } catch (err) { runtime.lastNotice = `保存设置失败: ${err.message}`; return false; }
}

// Live runtime status
const runtime = {
  ttsStatus: 'stopped', // 'stopped' | 'starting' | 'ready' | 'error'
  ttsError: '',
  ttsArch: null,
  ttsProc: null,
  phase: 'idle',          // 'idle' | 'speaking'
  speakingText: '',
  lastNotice: '',
};

const performanceStore = createPerformanceStore(join(STATE_DIR, 'voice_performance.json'), message => { runtime.lastNotice = message; });
function signatureForVoice(voice, outputLanguage = state.outputLanguage) { return profileSignature(voicesConfig.voices[voice] || {}, COMPANION_PROJECT, outputLanguage); }
function voicePerformance(voice, speed = state.speed, outputLanguage = state.outputLanguage) {
  return performanceStore.snapshot(performanceKey(voice, outputLanguage), signatureForVoice(voice, outputLanguage), speed);
}

// ---------------------------------------------------------------------------
// Markdown -> Speakable Sentences Cleaner (skips code blocks, tables, URLs)
// ---------------------------------------------------------------------------
function cleanLineForTts(line) {
  let s = String(line || '').trim();
  if (!s) return '';
  if (/^[-=*_]{3,}$/.test(s)) return '';
  if (s.startsWith('|') && s.endsWith('|')) return '';
  s = s.replace(/^>\s*\[![A-Z]+\]\s*/, '').replace(/^>\s*/, '');
  s = s.replace(/^#{1,6}\s+/, '').replace(/^(?:[-*+]|\d+\.)\s+/, '');
  s = s.replace(/(`+).*?\1/g, ' ');
  if (state.outputLanguage !== 'zh') s = s.replace(/\\?\$\s*(\d+(?:\.\d+)?)/g, '$1美元');
  s = s.replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, '');
  s = s.replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1');
  s = s.replace(/(?:https?|file|sidecar|customization):\/\/\S+/g, '');
  s = s.replace(state.outputLanguage === 'zh' ? /<\/?[A-Za-z][^>]*>/g : /<[^>]+>/g, '');
  s = s.replace(/(?:~|\/Users\/[\w.-]+)(?:\/[\w.@+-]+)+/g, (m) => basename(m.replace(/\/+$/, '')) || '');
  s = s.replace(/\*\*|__|`/g, '');
  s = s.replace(/[✦🐾✨🎨💡⚠️🛡️🐱🎉🚀👉📌]|[\u{1F300}-\u{1FAFF}]/gu, '');
  s = s.replace(/\s+/g, ' ').trim();
  return prepareSpeechText(s, state.outputLanguage);
}

function extractSpeakableSentences(markdownText, maxSentences = 20) {
  if (!markdownText || !markdownText.trim()) return [];
  const embedRe = /<(agent-embed|plugin-card)\b[^>]*>[\s\S]*?<\/\1>/gi;
  let fence = null;
  let mathBlock = null;
  const lines = [];
  const finishParagraph = () => {
    const last = lines.length - 1;
    if (last >= 0 && !/[，,；;：:]$/.test(lines[last])) lines[last] = finishSentence(lines[last]);
  };
  for (const line of markdownText.replace(embedRe, '').split(/\r?\n/)) {
    if (mathBlock) {
      mathBlock.lines.push(line);
      if (line.trim() === mathBlock.end) {
        const cleaned = cleanLineForTts(mathBlock.lines.join('\n'));
        if (cleaned) lines.push(finishSentence(cleaned));
        mathBlock = null;
      }
      continue;
    }
    if (!line.trim()) { finishParagraph(); continue; }
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (marker) { finishParagraph(); fence = marker; continue; }
    if (state.outputLanguage === 'zh' && ['$$', '\\['].includes(line.trim())) {
      finishParagraph(); mathBlock = { end: line.trim() === '$$' ? '$$' : '\\]', lines: [line] }; continue;
    }
    const cleaned = cleanLineForTts(line);
    if (cleaned) {
      const standalone = /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)/.test(line);
      if (standalone) finishParagraph();
      lines.push(standalone && !/[，,；;：:]$/.test(cleaned) ? finishSentence(cleaned) : cleaned);
    }
  }
  const rawParts = splitSentences(lines.join(' '));

  const sentences = [];
  let buf = '';
  for (const part of rawParts) {
    let seg = part.trim();
    if (!seg || !/[\p{L}\p{N}]/u.test(seg)) continue;
    if (buf.length + seg.length < 12) {
      buf += seg;
      continue;
    }
    if (buf) {
      seg = buf + seg;
      buf = '';
    }
    sentences.push(seg);
  }
  if (buf && /[\p{L}\p{N}]/u.test(buf)) {
    if (sentences.length) sentences[sentences.length - 1] += buf;
    else sentences.push(buf);
  }
  return sentences.slice(0, maxSentences);
}

function conversationPrompt(text, settings = state) {
  return settings.voicePromptEnabled ? `【语音对话】${settings.voicePrompt}\n\n用户说：${text}` : text;
}

function resolveVoicePrompt(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: '提示词设置格式无效' };
  const enabled = data.voicePromptEnabled === undefined ? state.voicePromptEnabled : data.voicePromptEnabled;
  const prompt = data.voicePrompt === undefined ? state.voicePrompt : data.voicePrompt;
  if (typeof enabled !== 'boolean' || typeof prompt !== 'string') return { ok: false, error: '提示词和开关格式无效' };
  if (prompt.trim().length > VOICE_PROMPT_LIMIT) return { ok: false, error: `提示词最多 ${VOICE_PROMPT_LIMIT} 字` };
  if (enabled && !prompt.trim()) return { ok: false, error: '请填写提示词，或关闭附加提示词' };
  return { ok: true, voicePromptEnabled: enabled, voicePrompt: prompt.trim() };
}

function spokenReply(content) {
  const sentences = extractSpeakableSentences(content, state.replyMode === 'full' ? Infinity : 20);
  if (state.replyMode === 'full' || (sentences.length <= 3 && sentences.join('').length <= 120)) return sentences;
  let budget = 120;
  const selected = [];
  for (const sentence of sentences.slice(0, 3)) {
    if (selected.length && sentence.length > budget) break;
    selected.push(sentence); budget -= sentence.length;
    if (budget <= 0) break;
  }
  return selected;
}

// ---------------------------------------------------------------------------
// Concurrent TTS prefetch and interruptible native playback queue.
// ---------------------------------------------------------------------------
let playEpoch = 0;
let synthQueue = [];
let playQueue = [];
let currentPlayback = null;
let synthBusy = false;
let playBusy = false;
let synthAbort = null;
let capacityWake = null;
let playbackPaused = false;
let referenceRecording = false;
const pendingReplies = new Set();
const replyGroups = new Map();
let replySequence = 0;
let playingClock = null;
let activeSynthesis = null;
let benchmarkJob = null;
let lastBenchmark = null;

function queueSummary(groupId) {
  const items = playQueue.filter(item => item.groupId === groupId);
  return { seconds: items.reduce((sum, item) => sum + (item.seconds || 0), 0), bytes: items.reduce((sum, item) => sum + item.bytes, 0), chunks: items.length };
}
function decisionFor(groupId) {
  const group = replyGroups.get(groupId);
  if (!group) return { ready: true, targetSeconds: 0, whole: false, reason: '' };
  const stats = voicePerformance(group.voice, group.speed, group.outputLanguage);
  return bufferDecision({ mode: state.playbackMode, rtf: stats.matchesSpeed ? stats.adaptiveRtf : null, complete: group.pending === 0, ...group, ...queueSummary(groupId) });
}
function performanceSnapshot() {
  const firstGroup = playingClock?.groupId ?? playQueue[0]?.groupId ?? activeSynthesis?.groupId ?? synthQueue[0]?.groupId;
  const group = replyGroups.get(firstGroup);
  const decision = decisionFor(firstGroup);
  const queued = playQueue.reduce((sum, item) => sum + (item.seconds || 0), 0);
  return {
    current: voicePerformance(state.voice),
    voices: Object.keys(voicesConfig.voices).map(voice => ({ voice, ...voicePerformance(voice, voicesConfig.voices[voice].speed_factor || .88) })),
    synthesis: activeSynthesis ? { elapsedMs: Date.now() - activeSynthesis.startedAt, voice: activeSynthesis.voice, outputLanguage: activeSynthesis.outputLanguage } : null,
    benchmark: benchmarkJob ? { status: benchmarkJob.cancelled ? 'cancelled' : 'running', elapsedMs: Date.now() - benchmarkJob.startedAt } : lastBenchmark,
    buffer: {
      mode: state.playbackMode, waiting: Boolean(playQueue.length && !currentPlayback && !decision.ready),
      seconds: queued + remainingSeconds(playingClock, Date.now(), isPlaybackPaused()),
      readyChunks: playQueue.length, pendingChunks: synthQueue.length + Number(Boolean(activeSynthesis)),
      generated: group ? group.total - group.pending : 0, total: group?.total || 0,
      underruns: group?.underruns || 0, targetSeconds: decision.targetSeconds, whole: decision.whole,
      reason: decision.reason, canPlayNow: playQueue.length > 0 && !currentPlayback && !isPlaybackPaused(),
    },
  };
}

function isPlaybackPaused() { return playbackPaused || referenceRecording; }
function playbackStatus() {
  if (isPlaybackPaused()) return 'paused';
  if (currentPlayback) return 'playing';
  if (benchmarkJob || synthBusy || playBusy || synthQueue.length || playQueue.length || pendingReplies.size) return 'buffering';
  return 'idle';
}
function applyPlaybackPause(wasPaused) {
  const paused = isPlaybackPaused();
  if (paused !== wasPaused && playingClock) {
    if (paused && playingClock.startedAt !== null) playingClock.elapsedMs += Date.now() - playingClock.startedAt;
    playingClock.startedAt = paused ? null : Date.now();
  }
  if (paused !== wasPaused && currentPlayback) {
    try { pauseAudio(currentPlayback, paused); }
    catch (err) { runtime.lastNotice = `暂停播放失败: ${err.message}`; }
  }
  wakeSynth();
  if (!paused) { pumpSynth(); pumpPlay(); }
}
function setPlaybackPaused(paused) {
  const before = isPlaybackPaused(); playbackPaused = paused; applyPlaybackPause(before);
}
function setReferenceRecording(suspended) {
  if (suspended) cancelBenchmark();
  const before = isPlaybackPaused(); referenceRecording = suspended; applyPlaybackPause(before);
}
const voiceClones = await loadVoiceClones(COMPANION_PROJECT, modelManager, { onRecording: setReferenceRecording });

function wakeSynth() {
  capacityWake?.();
  capacityWake = null;
}

function interruptPlayback() {
  playEpoch += 1;
  cancelBenchmark();
  replyGroups.clear();
  playingClock = null;
  pendingReplies.clear();
  synthAbort?.abort();
  wakeSynth();
  synthQueue = [];
  for (const item of playQueue) {
    try { rmSync(item.wavPath, { force: true }); } catch {}
  }
  playQueue = [];
  if (currentPlayback) {
    if (isPlaybackPaused()) { try { pauseAudio(currentPlayback, false); } catch {} }
    try { stopAudio(currentPlayback); } catch {}
    currentPlayback = null;
  }
  playbackPaused = false;
  if (runtime.phase === 'speaking') {
    runtime.phase = 'idle';
    runtime.speakingText = '';
  }
}

function enqueueSentences(sentences, interruptPrev = true) {
  const outputLanguage = state.outputLanguage;
  const prepared = sentences.map(value => prepareSpeechText(value, outputLanguage));
  const packed = packSentences(prepared);
  if (!packed.length) return;
  if (interruptPrev) interruptPlayback();
  const epoch = playEpoch;
  const groupId = ++replySequence;
  const group = { voice: state.voice, speed: state.speed, outputLanguage, total: 0, pending: 0, primed: false, forced: false, underruns: 0 };
  replyGroups.set(groupId, group);
  for (const text of packed) {
    synthQueue.push({ epoch, groupId, text, voice: state.voice, speed: state.speed, outputLanguage });
    group.total += 1; group.pending += 1;
  }
  pumpSynth();
}

function ttsPayload(item) {
  const vCfg = voicesConfig.voices[item.voice];
  return {
    text: prepareSpeechText(item.text, item.outputLanguage), text_lang: synthesisLanguage(item.outputLanguage), ref_audio_path: vCfg.ref_audio_path,
    prompt_text: vCfg.prompt_text || '', prompt_lang: vCfg.prompt_lang || 'zh',
    top_k: vCfg.top_k ?? 15, top_p: vCfg.top_p ?? 1.0, temperature: vCfg.temperature ?? .7,
    text_split_method: 'cut0', batch_size: 1,
    speed_factor: item.speed || vCfg.speed_factor || .88, fragment_interval: 0,
    media_type: 'wav', streaming_mode: false, parallel_infer: vCfg.parallel_infer !== false,
    sample_steps: vCfg.sample_steps ?? 32,
  };
}

async function requestAudio(item, controller) {
  const startedAt = Date.now();
  const signature = signatureForVoice(item.voice, item.outputLanguage);
  const res = await fetch(`${TTS_BASE_URL}/tts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ttsPayload(item)),
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(synthesisTimeoutMs(item.text.length))]),
  });
  if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
  const ab = await res.arrayBuffer();
  if (item.epoch !== playEpoch || controller.signal.aborted) return null;
  if (!ab.byteLength) throw new Error('模型没有返回音频');
  const seconds = wavSeconds(ab);
  if (seconds !== null) performanceStore.record(performanceKey(item.voice, item.outputLanguage), signature, item.speed, { synthMs: Math.max(1, Date.now() - startedAt), audioSeconds: seconds, chars: item.text.length });
  return { audio: Buffer.from(ab), seconds };
}

async function pumpSynth() {
  if (synthBusy) return;
  synthBusy = true;
  try {
    while (synthQueue.length > 0) {
      const ready = playQueue[0] && decisionFor(playQueue[0].groupId).ready;
      const seconds = playQueue.reduce((sum, item) => sum + (item.seconds || 0), 0);
      const bytes = playQueue.reduce((sum, item) => sum + item.bytes, 0);
      // Waiting for a whole reply must be able to pass the old three-chunk cap.
      // Once playback can proceed, bound lookahead while the player consumes it.
      if (benchmarkJob || isPlaybackPaused() || (ready && (seconds >= 20 || bytes >= 16 * 1024 * 1024 || playQueue.length >= 64))) {
        await new Promise(resolve => { capacityWake = resolve; });
        continue;
      }
      const item = synthQueue.shift();
      if (!item || item.epoch !== playEpoch) continue;
      const controller = new AbortController();
      synthAbort = controller;
      activeSynthesis = { voice: item.voice, groupId: item.groupId, outputLanguage: item.outputLanguage, startedAt: Date.now() };
      try {
        if (!voicesConfig.voices[item.voice]) throw new Error('声线已被移除');
        const result = await requestAudio(item, controller);
        if (!result || item.epoch !== playEpoch) continue;
        const wavPath = join(AUDIO_TMP_DIR, `tts_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.wav`);
        writeFileSync(wavPath, result.audio);
        playQueue.push({ epoch: item.epoch, groupId: item.groupId, wavPath, text: item.text, seconds: result.seconds, bytes: result.audio.byteLength });
      } catch (err) {
        if (item.epoch === playEpoch && !controller.signal.aborted) {
          performanceStore.fail(performanceKey(item.voice, item.outputLanguage), signatureForVoice(item.voice, item.outputLanguage), item.speed);
          runtime.lastNotice = `配音请求失败: ${err.message}`;
        }
      } finally {
        synthAbort = null;
        activeSynthesis = null;
        const group = replyGroups.get(item.groupId);
        if (group) {
          group.pending -= 1;
          if (!group.pending && !playQueue.some(queued => queued.groupId === item.groupId) && playingClock?.groupId !== item.groupId) replyGroups.delete(item.groupId);
        }
        pumpPlay();
      }
    }
  } finally {
    synthBusy = false;
  }
}

function preparePlayback() {
  const first = playQueue[0];
  const originals = [];
  const inputs = [];
  let format = null, seconds = 0, bytes = 0;
  try {
    for (const item of playQueue) {
      if (item.epoch !== first.epoch || item.groupId !== first.groupId) break;
      const input = readFileSync(item.wavPath), wave = pcmWave(input);
      if (!wave || (format && !wave.format.equals(format))) break;
      if (originals.length && (seconds + wave.seconds > 60 || bytes + input.length > 16 * 1024 * 1024)) break;
      format = wave.format; originals.push(item); inputs.push(input);
      seconds += wave.seconds; bytes += input.length;
    }
    const joined = joinPcmWaves(inputs);
    if (joined) {
      const wavPath = join(AUDIO_TMP_DIR, `play_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.wav`);
      writeFileSync(wavPath, joined.audio);
      playQueue.splice(0, originals.length);
      return { ...first, wavPath, seconds: joined.seconds, text: originals.map(item => item.text).join(''), sourcePaths: originals.map(item => item.wavPath) };
    }
  } catch (error) { runtime.lastNotice = `连续播放缓冲失败，使用原始音频: ${error.message}`; }
  return { ...playQueue.shift(), sourcePaths: [] };
}

async function pumpPlay() {
  if (playBusy || isPlaybackPaused()) return;
  playBusy = true;
  try {
    while (playQueue.length > 0) {
      if (isPlaybackPaused()) break;
      const candidate = playQueue[0];
      if (!decisionFor(candidate.groupId).ready) break;
      if (candidate.epoch !== playEpoch) {
        playQueue.shift();
        try { rmSync(candidate.wavPath, { force: true }); } catch {}
        continue;
      }
      const item = preparePlayback();
      wakeSynth();
      const group = replyGroups.get(item.groupId);
      if (group) group.primed = true;
      runtime.phase = 'speaking';
      runtime.speakingText = item.text;
      const clock = playingClock = { groupId: item.groupId, seconds: item.seconds, elapsedMs: 0, startedAt: Date.now() };
      await new Promise(resolve => {
        const proc = playAudio(COMPANION_PROJECT, item.wavPath);
        currentPlayback = proc;
        const done = () => { if (currentPlayback === proc) currentPlayback = null; resolve(); };
        proc.on('close', (code, signal) => {
          if (code !== 0 && !signal && item.epoch === playEpoch) runtime.lastNotice = '音频播放失败，请检查默认输出设备';
          done();
        });
        proc.on('error', error => { runtime.lastNotice = `音频播放失败: ${error.message}`; done(); });
      });
      if (playingClock === clock) playingClock = null;
      for (const path of [item.wavPath, ...item.sourcePaths]) { try { rmSync(path, { force: true }); } catch {} }
      if (item.epoch === playEpoch && group) {
        if (!playQueue.some(queued => queued.groupId === item.groupId)) {
          if (group.pending) { group.primed = false; group.underruns += 1; }
          else replyGroups.delete(item.groupId);
        }
      }
      wakeSynth(); pumpSynth();
    }
  } finally {
    playBusy = false;
    if (runtime.phase === 'speaking' && !currentPlayback) {
      runtime.phase = 'idle'; runtime.speakingText = '';
    }
  }
}

function cancelBenchmark() {
  if (!benchmarkJob) return;
  benchmarkJob.cancelled = true;
  benchmarkJob.controller.abort();
  lastBenchmark = { status: 'cancelled', message: '测速已取消' };
}
function startBenchmark() {
  if (!state.enabled) return { ok: false, error: '请先开启服务再测量' };
  if (benchmarkJob || synthBusy || playBusy || synthQueue.length || playQueue.length || pendingReplies.size || referenceRecording) return { ok: false, error: '请在没有录音和播报时测量' };
  const job = { voice: state.voice, epoch: playEpoch, speed: state.speed, outputLanguage: state.outputLanguage, startedAt: Date.now(), controller: new AbortController(), cancelled: false };
  benchmarkJob = job; lastBenchmark = null;
  void (async () => {
    try {
      if (!await ensureTtsServerForVoice(job.voice)) throw new Error(runtime.ttsError || '配音服务启动失败');
      if (job.cancelled || job.epoch !== playEpoch || job.voice !== state.voice || !state.enabled) return;
      // Fixed neutral text. No recording, chat message, audio file or player.
      const result = await requestAudio({ ...job, text: sampleText(job.outputLanguage, voicesConfig.voices[job.voice].prompt_lang, true) }, job.controller);
      if (!result || job.cancelled) return;
      if (result.seconds === null) throw new Error('模型返回的音频时长无法读取');
      lastBenchmark = { status: 'done', message: '测量完成，没有播放声音', voice: job.voice };
    } catch (error) {
      if (!job.cancelled && job.epoch === playEpoch) {
        performanceStore.fail(performanceKey(job.voice, job.outputLanguage), signatureForVoice(job.voice, job.outputLanguage), job.speed);
        lastBenchmark = { status: 'error', message: `测量失败：${error.message}` };
      }
    } finally {
      if (benchmarkJob === job) benchmarkJob = null;
      wakeSynth(); pumpSynth(); pumpPlay();
    }
  })();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// GPT-SoVITS (:9880) Process Lifecycle Management
// ---------------------------------------------------------------------------
function checkPortOpen(host, port) {
  return new Promise((resolve) => {
    const sock = createConnection({ host, port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(450);
    sock.on('connect', () => finish(true));
    sock.on('timeout', () => finish(false));
    sock.on('error', () => finish(false));
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let ttsLifecycle = Promise.resolve();
let ttsGeneration = 0;

// All start/switch/stop operations share one queue; a stop invalidates pending starts.
function serializeTts(operation) {
  const task = ttsLifecycle.then(operation);
  ttsLifecycle = task.catch(() => {});
  return task;
}

function processAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (err) {
    if (err.code === 'ESRCH') return false;
    throw err;
  }
}

function commandArch(command) {
  const arches = new Set(['cyrene', 'furina', ...Object.keys(voicesConfig.voices).map(voiceArch)]);
  for (const arch of arches) {
    const names = new Set([
      arch,
      ...Object.keys(voicesConfig.voices).filter((key) => voiceArch(key) === arch),
      ...(arch === 'cyrene' ? ['cyrene_gentle', 'cyrene_reassuring'] : []),
    ]);
    for (const name of names) {
      const yaml = `active_${name}_tts_infer.yaml`;
      if ((command.includes('api_v2.py') || command.includes(join(COMPANION_PROJECT, 'scripts', 'tts_runtime.py'))) && [
        join(STATE_DIR, 'tts', yaml), join(COMPANION_PROJECT, '.runtime', yaml),
      ].some((p) => command.includes(p))) return arch;
    }
  }
  return null;
}

function writeTtsRecord(record) {
  writeFileSync(`${TTS_PROCESS_FILE}.tmp`, JSON.stringify(record, null, 2), 'utf8');
  renameSync(`${TTS_PROCESS_FILE}.tmp`, TTS_PROCESS_FILE);
}

function ownedTtsRecord() {
  try {
    const record = JSON.parse(readFileSync(TTS_PROCESS_FILE, 'utf8'));
    if (!Number.isSafeInteger(record.pid) || record.pid <= 1 || record.pgid !== record.pid) return null;
    const identity = processIdentity(record.pid);
    if (identity && identity.startedAt === record.startedAt && identity.pgid === record.pid
      && commandArch(identity.command) === record.arch) return { ...record, confirmed: true };
  } catch {}
  return null;
}

// Recover only this project's daemon. An unrelated listener is never killed/adopted.
function discoverOrphanTts() {
  try {
    for (const pid of listenerPids(API_PORT)) {
      if (!Number.isSafeInteger(pid) || pid <= 1) continue;
      const identity = processIdentity(pid);
      const arch = identity && commandArch(identity.command);
      if (arch && identity.pgid === pid) {
        const record = { pid, pgid: pid, startedAt: identity.startedAt, arch };
        writeTtsRecord(record);
        return { ...record, confirmed: false };
      }
    }
  } catch {}
  return null;
}

async function stopOwnedTtsProcess() {
  const child = runtime.ttsProc;
  const record = ownedTtsRecord() || discoverOrphanTts();
  // A live ChildProcess handle is also proof of ownership before persistence succeeds.
  const pid = record?.pid || (child && child.exitCode === null && child.signalCode === null ? child.pid : null);
  if (pid) {
    try { terminateProcessTree(pid); }
    catch (err) { if (err.code !== 'ESRCH' && processAlive(pid)) throw err; }
    let deadline = Date.now() + 2500;
    while (processAlive(pid) && Date.now() < deadline) await delay(80);
    if (processAlive(pid)) {
      const identity = processIdentity(pid);
      if (record && (!identity || identity.startedAt !== record.startedAt || identity.pgid !== pid)) {
        throw new Error('TTS 进程身份已变化，停止操作已中止');
      }
      terminateProcessTree(pid);
      deadline = Date.now() + 1000;
      while (processAlive(pid) && Date.now() < deadline) await delay(80);
      if (processAlive(pid)) throw new Error('TTS 进程未退出，请检查 tts_api.log');
    }
  }
  runtime.ttsProc = null;
  runtime.ttsArch = null;
  // Windows can release the listening socket just after the process exits.
  // Wait for that release only when we actually stopped our own process.
  const portDeadline = Date.now() + (pid ? 2500 : 0);
  let portOpen = await checkPortOpen(API_HOST, API_PORT);
  while (portOpen && Date.now() < portDeadline) {
    await delay(80);
    portOpen = await checkPortOpen(API_HOST, API_PORT);
  }
  if (portOpen) {
    throw new Error(`${API_PORT} 端口被无法确认归属的服务占用，请先手动停止该服务`);
  }
  rmSync(TTS_PROCESS_FILE, { force: true });
  runtime.ttsStatus = 'stopped';
}

function cancelTtsStart() { ttsGeneration += 1; }

function stopTtsServer() {
  cancelTtsStart();
  interruptPlayback();
  return serializeTts(async () => {
    try {
      await stopOwnedTtsProcess();
      runtime.ttsError = '';
      return true;
    } catch (err) {
      runtime.ttsStatus = 'error';
      runtime.ttsError = err.message;
      return false;
    }
  });
}

function ensureTtsServerForVoice(voiceKey) {
  const neededArch = voiceArch(voiceKey);
  const generation = ttsGeneration;
  return serializeTts(async () => {
    if (generation !== ttsGeneration) return false;
    try {
      if (!voicesConfig.voices?.[voiceKey]) throw new Error(`找不到声线配置: ${voiceKey}，请检查 configs/voices.json`);
      const record = ownedTtsRecord() || discoverOrphanTts();
      const alreadyOpen = await checkPortOpen(API_HOST, API_PORT);
      if (generation !== ttsGeneration) return false;
      if (record?.confirmed && record.arch === neededArch && alreadyOpen) {
        runtime.ttsStatus = 'ready';
        runtime.ttsArch = neededArch;
        runtime.ttsError = '';
        return true;
      }
      await stopOwnedTtsProcess();
      if (generation !== ttsGeneration) return false;

      runtime.ttsStatus = 'starting';
      runtime.ttsError = '';
      const loadStartedAt = Date.now();
      const logFd = openSync(join(STATE_DIR, 'tts_api.log'), 'a');
      let proc;
      try {
        const launch = ttsLaunchSpec(COMPANION_PROJECT, voicesConfig, neededArch, join(STATE_DIR, 'tts'));
        proc = spawn(launch.command, launch.args, { ...launch.options, stdio: ['ignore', logFd, logFd] });
      } finally { closeSync(logFd); }
      runtime.ttsProc = proc;
      proc.on('exit', () => {
        if (runtime.ttsProc === proc) {
          runtime.ttsProc = null;
          runtime.ttsArch = null;
          runtime.ttsStatus = 'error';
          runtime.ttsError = 'GPT-SoVITS 服务进程已退出，请检查 tts_api.log';
        }
      });
      await new Promise((resolve, reject) => { proc.once('spawn', resolve); proc.once('error', reject); });
      const identity = processIdentity(proc.pid);
      if (!identity || identity.pgid !== proc.pid || commandArch(identity.command) !== neededArch) {
        throw new Error('无法校验 TTS 进程身份，请检查本机进程查询权限');
      }
      writeTtsRecord({ pid: proc.pid, pgid: identity.pgid, startedAt: identity.startedAt, arch: neededArch });

      const deadline = Date.now() + 65000;
      while (Date.now() < deadline) {
        if (generation !== ttsGeneration) return false;
        if (proc.exitCode !== null || proc.signalCode !== null) throw new Error('GPT-SoVITS 服务进程意外退出，请检查 tts_api.log');
        if (await checkPortOpen(API_HOST, API_PORT)) {
          if (generation !== ttsGeneration) return false;
          // Confirm the listener belongs to the recorded process, rather than just an open port.
          const listener = discoverOrphanTts();
          if (listener?.pid !== proc.pid) throw new Error('TTS 监听端口与启动的进程不一致');
          runtime.ttsStatus = 'ready';
          runtime.ttsArch = neededArch;
          performanceStore.loaded(performanceKey(voiceKey, state.outputLanguage), signatureForVoice(voiceKey), Date.now() - loadStartedAt);
          return true;
        }
        await delay(200);
      }
      throw new Error(`等待 GPT-SoVITS ${API_PORT} 端口就绪超时`);
    } catch (err) {
      try { await stopOwnedTtsProcess(); } catch {}
      runtime.ttsStatus = 'error';
      runtime.ttsError = err.message;
      return false;
    }
  });
}

// ---------------------------------------------------------------------------
// Conversation Discovery & Bound-Only Transcript Watcher
// ---------------------------------------------------------------------------
function extractFirstUserTitle(transcriptPath) {
  try {
    const fd = openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(16384);
    const bytesRead = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    const chunk = buf.subarray(0, bytesRead).toString('utf-8');
    for (const line of chunk.split('\n')) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.source === 'USER_EXPLICIT' && typeof obj.content === 'string') {
          const m = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(obj.content);
          const content = m ? m[1] : obj.content;
          const voiceText = /^【语音对话】[\s\S]*?\n\n用户说：([\s\S]*)$/.exec(content)?.[1];
          const raw = (voiceText ?? content).replace(/\s+/g, ' ').trim();
          if (raw) return raw.slice(0, 38) + (raw.length > 38 ? '…' : '');
        }
      } catch {}
    }
  } catch {}
  return '';
}

function listRecentConversations(limit = 15) {
  if (!existsSync(BRAIN_DIR)) return [];
  const entries = [];
  for (const name of readdirSync(BRAIN_DIR)) {
    if (!ID_RE.test(name)) continue;
    const convDir = join(BRAIN_DIR, name);
    const fullLog = join(convDir, '.system_generated', 'logs', 'transcript_full.jsonl');
    const compactLog = join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
    const logPath = existsSync(fullLog) ? fullLog : existsSync(compactLog) ? compactLog : null;
    if (!logPath) continue;
    try {
      const st = statSync(logPath);
      entries.push({ id: name, logPath, mtimeMs: st.mtimeMs });
    } catch {}
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries.slice(0, limit).map((e) => ({
    id: e.id,
    title: extractFirstUserTitle(e.logPath) || `会话 ${e.id.slice(0, 8)}`,
    updatedAt: Math.round(e.mtimeMs),
    bound: state.boundConversations.includes(e.id),
  }));
}

const watchedOffsets = new Map(); // convId -> { path, offset }
const spokenSteps = new Set();    // `${convId}:${stepIdx}`

function primeConversationOffset(convId) {
  const convDir = join(BRAIN_DIR, convId);
  const fullLog = join(convDir, '.system_generated', 'logs', 'transcript_full.jsonl');
  const compactLog = join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
  const logPath = existsSync(fullLog) ? fullLog : existsSync(compactLog) ? compactLog : null;
  if (!logPath) {
    watchedOffsets.set(convId, { path: '', offset: 0 });
    return;
  }
  try {
    watchedOffsets.set(convId, { path: logPath, offset: statSync(logPath).size });
  } catch {}
}

// Prime any persisted bound conversations on startup so old history is never spoken
for (const cid of state.boundConversations) {
  primeConversationOffset(cid);
}

setInterval(() => {
  if (!state.enabled || state.boundConversations.length === 0) return;

  for (const convId of state.boundConversations) {
    const convDir = join(BRAIN_DIR, convId);
    const fullLog = join(convDir, '.system_generated', 'logs', 'transcript_full.jsonl');
    const compactLog = join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
    const logPath = existsSync(fullLog) ? fullLog : existsSync(compactLog) ? compactLog : null;
    if (!logPath) continue;

    let size = 0;
    try { size = statSync(logPath).size; } catch { continue; }

    let rec = watchedOffsets.get(convId);
    if (!rec || rec.path !== logPath) {
      rec = { path: logPath, offset: rec ? 0 : size };
      watchedOffsets.set(convId, rec);
    }
    if (size < rec.offset) {
      rec.offset = 0;
      for (const key of spokenSteps) if (key.startsWith(`${convId}:`)) spokenSteps.delete(key);
    }
    if (size === rec.offset) continue;

    try {
      const fd = openSync(logPath, 'r');
      const len = size - rec.offset;
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, rec.offset);
      closeSync(fd);

      const text = buf.toString('utf-8');
      const lastNewline = text.lastIndexOf('\n');
      if (lastNewline === -1) continue; // Wait for complete line

      const completeChunk = text.slice(0, lastNewline + 1);
      rec.offset += Buffer.byteLength(completeChunk, 'utf-8');

      for (const line of completeChunk.split('\n')) {
        if (!line.trim()) continue;
        let item;
        try { item = JSON.parse(line); } catch { continue; }
        if (item.source !== 'MODEL' || item.type !== 'PLANNER_RESPONSE') continue;
        if (Array.isArray(item.tool_calls) && item.tool_calls.length > 0) continue;
        const content = String(item.content || '').trim();
        if (!content) continue;

        const key = `${convId}:${item.step_index ?? content}`;
        if (spokenSteps.has(key)) continue;
        spokenSteps.add(key);
        if (spokenSteps.size > 1000) spokenSteps.delete(spokenSteps.values().next().value);

        const sentences = spokenReply(content);
        if (sentences.length > 0) {
          const voice = state.voice;
          const epoch = playEpoch;
          const pending = { epoch };
          pendingReplies.add(pending);
          ensureTtsServerForVoice(voice).then((ok) => {
            if (ok && epoch === playEpoch && voice === state.voice && state.enabled && state.boundConversations.includes(convId)) {
              enqueueSentences(sentences, false);
            }
          }).finally(() => pendingReplies.delete(pending));
        }
      }
    } catch {}
  }
}, 280);

// SidecarApp
// ---------------------------------------------------------------------------
const app = new SidecarApp();

// Static UI Assets
app.page('/', () => readFileSync(join(__dirname, 'index.html'), 'utf-8'));
app.page('/settings', () => readFileSync(join(__dirname, 'index.html'), 'utf-8'));
app.api('/styles.css', () => new Response(readFileSync(join(__dirname, 'styles.css'), 'utf-8'), { contentType: 'text/css' }), 'GET');
app.api('/app.js', () => new Response(readFileSync(join(__dirname, 'app.js'), 'utf-8'), { contentType: 'application/javascript' }), 'GET');
for (const [asset, type] of [['models.js', 'application/javascript'], ['portraits.js', 'application/javascript'], ['clones.js', 'application/javascript'], ['models.css', 'text/css']]) {
  app.api(`/${asset}`, () => new Response(readFileSync(join(COMPANION_PROJECT, 'manager/ui', asset), 'utf8'), { contentType: type }), 'GET');
}
for (const operation of ['list', 'download', 'cancel', 'retry', 'delete-preview', 'delete', 'clean-cache', 'sample']) {
  app.api(`/api/models-${operation}`, async (data) => {
    try { const result = await modelManager.call(operation, data); refreshVoices(); return result; }
    catch (error) { return { ok: false, error: error.message }; }
  }, 'POST');
}
app.api('/api/portraits', async (data) => {
  try { return await portraitLibrary.assets(data.ids); }
  catch (error) { return { ok: false, error: error.message }; }
}, 'POST');
for (const operation of ['record', 'record-stop', 'upload-begin', 'upload-chunk', 'status', 'save', 'play', 'discard']) {
  app.api(`/api/clones-${operation}`, async (data) => {
    try { const result = await voiceClones.call(operation, data); refreshVoices(); return result; }
    catch (error) { return { ok: false, error: error.message }; }
  }, 'POST');
}

// API: Poll full UI state
app.api('/api/state', (data) => {
  refreshVoices();
  const currentConv = typeof data.currentConv === 'string' && ID_RE.test(data.currentConv) ? data.currentConv : '';

  const voicesList = Object.entries(voicesConfig.voices || {}).map(([key, v]) => ({
    key,
    label: v.label || key,
    arch: voiceArch(key),
    version: v.version || '',
    defaultSpeed: v.speed_factor || 0.88,
    referenceLanguage: v.prompt_lang || 'zh',
    ...portraitLibrary.voiceInfo(key),
  }));

  return {
    enabled: state.enabled,
    voice: state.voice,
    speed: state.speed,
    platform: process.platform,
    replyMode: state.replyMode,
    playbackMode: state.playbackMode,
    outputLanguage: state.outputLanguage,
    voicePromptEnabled: state.voicePromptEnabled,
    voicePrompt: state.voicePrompt,
    defaultVoicePrompt: DEFAULT_VOICE_PROMPT,
    voicePromptLimit: VOICE_PROMPT_LIMIT,
    voicePromptExample: VOICE_PROMPT_EXAMPLE,
    voicePromptPreview: conversationPrompt(VOICE_PROMPT_EXAMPLE),
    boundConversations: state.boundConversations,
    currentConvId: currentConv,
    currentConvBound: Boolean(currentConv && state.boundConversations.includes(currentConv)),
    voices: voicesList,
    conversations: listRecentConversations(15),
    runtime: {
      ttsStatus: runtime.ttsStatus,
      ttsError: runtime.ttsError,
      phase: runtime.phase,
      speakingText: runtime.speakingText,
      lastNotice: runtime.lastNotice,
      playbackStatus: playbackStatus(),
      playbackPaused,
      referenceRecording,
      performance: performanceSnapshot(),
    },
  };
}, 'GET');

let serviceRevision = 0;
let serviceChanges = Promise.resolve();
function serializeService(work) {
  const next = serviceChanges.catch(() => {}).then(work);
  serviceChanges = next;
  return next;
}

function setServiceEnabled(enable) {
  return serializeService(() => performServiceChange(enable));
}
async function performServiceChange(enable) {
  serviceRevision += 1;
  refreshVoices();
  if (enable) {
    if (!voicesConfig.voices[state.voice]) return { ok: false, error: '请先到模型管理下载一个角色' };
    try { await modelManager.reserve(state.voice); }
    catch (error) { return { ok: false, error: error.message }; }
  }
  if (enable && !state.enabled) {
    for (const convId of state.boundConversations) primeConversationOffset(convId);
  }
  state.enabled = enable;
  saveState();

  if (enable) {
    ensureTtsServerForVoice(state.voice); // Async warm-up
  } else {
    const stopped = await stopTtsServer();
    await modelManager.release().catch(() => {});
    runtime.phase = 'idle';
    if (!stopped) return { ok: false, enabled: false, error: runtime.ttsError };
  }
  return { ok: true, enabled: state.enabled };
}

// API: Toggle companion service ON / OFF
app.api('/api/toggle-service', async (data) => {
  if (typeof data.enabled !== 'boolean') return { ok: false, error: 'enabled 必须是布尔值' };
  return setServiceEnabled(data.enabled);
}, 'POST');

// Preview the prompt used when creating a narrated conversation.
app.api('/api/voice-prompt-preview', (data) => {
  const prompt = resolveVoicePrompt(data);
  return prompt.ok ? { ok: true, preview: conversationPrompt(VOICE_PROMPT_EXAMPLE, prompt) } : prompt;
}, 'POST');

// API: Update voice, speed and narration settings
app.api('/api/update-settings', (data) => serializeService(async () => {
  const prompt = resolveVoicePrompt(data);
  if (!prompt.ok) return prompt;
  if (data.playbackMode !== undefined && !PLAYBACK_MODES.includes(data.playbackMode)) return { ok: false, error: '无效的播放缓冲方式' };
  if (data.outputLanguage !== undefined && !OUTPUT_LANGUAGES.includes(data.outputLanguage)) return { ok: false, error: '无效的朗读语言，请选择自动、纯中文或日语' };
  if (data.replyMode !== undefined && !['conversation', 'full'].includes(data.replyMode)) return { ok: false, error: '无效的播报内容模式' };
  refreshVoices();
  if (typeof data.voice === 'string' && voicesConfig.voices[data.voice]) {
    if (state.enabled) {
      try { await modelManager.reserve(data.voice); }
      catch (error) { return { ok: false, error: error.message }; }
    }
    const prevArch = voiceArch(state.voice);
    if (state.voice !== data.voice) interruptPlayback();
    state.voice = data.voice;
    if (typeof data.speed !== 'number') {
      state.speed = voicesConfig.voices[data.voice].speed_factor || 0.88;
    }
    if (state.enabled && voiceArch(state.voice) !== prevArch) {
      cancelTtsStart();
      ensureTtsServerForVoice(state.voice);
    }
  }
  if (Number.isFinite(data.speed)) {
    state.speed = Math.round(Math.min(1.4, Math.max(0.65, data.speed)) * 100) / 100;
  }
  const previousPrompt = { voicePromptEnabled: state.voicePromptEnabled, voicePrompt: state.voicePrompt, playbackMode: state.playbackMode, outputLanguage: state.outputLanguage, replyMode: state.replyMode };
  state.voicePromptEnabled = prompt.voicePromptEnabled;
  state.voicePrompt = prompt.voicePrompt;
  if (data.playbackMode !== undefined) state.playbackMode = data.playbackMode;
  if (data.outputLanguage !== undefined) state.outputLanguage = data.outputLanguage;
  if (data.replyMode !== undefined) state.replyMode = data.replyMode;
  if (!saveState()) { Object.assign(state, previousPrompt); return { ok: false, error: runtime.lastNotice }; }
  if (state.outputLanguage !== previousPrompt.outputLanguage) cancelBenchmark();
  if (state.playbackMode !== previousPrompt.playbackMode) {
    for (const group of replyGroups.values()) { group.primed = false; group.forced = false; }
    wakeSynth(); pumpSynth(); pumpPlay();
  }
  return { ok: true, voice: state.voice, speed: state.speed, outputLanguage: state.outputLanguage, replyMode: state.replyMode };
}), 'POST');

// API: Bind or unbind a conversation for narration
app.api('/api/bind-conversation', (data) => {
  const convId = String(data.conversationId || '').trim();
  if (!ID_RE.test(convId)) return { ok: false, error: '无效的会话 ID' };

  const bind = Boolean(data.bind);
  const set = new Set(state.boundConversations);
  if (bind) {
    set.add(convId);
    primeConversationOffset(convId);
  } else {
    set.delete(convId);
    watchedOffsets.delete(convId);
    interruptPlayback();
  }
  state.boundConversations = [...set];
  saveState();
  return { ok: true, boundConversations: state.boundConversations };
}, 'POST');

// API: Test voice synthesis immediately
app.api('/api/test-voice', async (data) => {
  if (referenceRecording) return { ok: false, error: '正在录制或试听参考音频，请稍后再试听角色' };
  if (!state.enabled) return { ok: false, error: '请先开启服务再试听' };
  const outputLanguage = state.outputLanguage;
  const sample = String(data.text || '').trim() || sampleText(outputLanguage, voicesConfig.voices[state.voice]?.prompt_lang);
  const sentences = extractSpeakableSentences(sample, Infinity);
  if (!sentences.length) return { ok: true, skipped: true };
  const voice = state.voice;
  const epoch = playEpoch;
  const ok = await ensureTtsServerForVoice(voice);
  if (!ok) return { ok: false, error: runtime.ttsError || '配音服务启动失败' };
  if (!state.enabled || state.voice !== voice || playEpoch !== epoch || state.outputLanguage !== outputLanguage) return { ok: false, error: '试听已取消' };
  enqueueSentences(sentences, true);
  return { ok: true };
}, 'POST');

// API: Stop current audio playback immediately
app.api('/api/interrupt', () => {
  interruptPlayback();
  return { ok: true };
}, 'POST');

app.api('/api/benchmark-voice', startBenchmark, 'POST');
app.api('/api/play-buffer-now', () => {
  if (isPlaybackPaused()) return { ok: false, error: '请先继续播报，再播放已缓冲的声音' };
  const group = replyGroups.get(playQueue[0]?.groupId);
  if (!group) return { ok: false, error: '还没有生成可以播放的声音' };
  group.forced = true; wakeSynth(); pumpPlay();
  return { ok: true };
}, 'POST');

app.api('/api/pause-playback', (data) => {
  if (typeof data.paused !== 'boolean') return { ok: false, error: 'paused 必须是布尔值' };
  setPlaybackPaused(data.paused);
  return { ok: true, playbackStatus: playbackStatus() };
}, 'POST');

// API: Create a brand-new dedicated voice conversation and auto-bind it
app.api('/api/new-voice-session', async (data) => {
  refreshVoices();
  if (!voicesConfig.voices[state.voice]) return { ok: false, error: '请先到模型管理下载一个角色' };
  const prompt = String(data.prompt || '').trim() || '你好，这是我们专门开启的语音交流会话，请简短打个招呼吧。';
  const res = await app.startConversation(conversationPrompt(prompt), { model: 'pro' });
  const newId = res?.conversationId || res?.conversation_id || res?.id || '';
  if (typeof newId !== 'string' || !ID_RE.test(newId)) {
    return { ok: false, error: '创建会话未返回有效 ID，请检查 agentapi 的返回结果' };
  }
  if (!state.enabled) {
    await setServiceEnabled(true);
  }
  if (newId && ID_RE.test(newId)) {
    if (!state.boundConversations.includes(newId)) {
      state.boundConversations.push(newId);
    }
    // Start at offset 0 so the greeting reply in this brand-new session IS spoken!
    watchedOffsets.set(newId, { path: '', offset: 0 });
    saveState();
  }
  return { ok: Boolean(newId), conversationId: newId };
}, 'POST');

let shuttingDown = false;
async function shutdownAll() {
  if (shuttingDown) return;
  shuttingDown = true;
  voiceClones.close();
  await setServiceEnabled(false);
  await app.close();
  process.exit(0);
}
process.on('SIGINT', shutdownAll);
process.on('SIGTERM', shutdownAll);

// Enabling the plugin starts the service after the HTTP server and cleanup are ready.
const startupCleanup = stopTtsServer();
const startup = Promise.resolve(app.run()).then(async () => {
  await startupCleanup;
  if (shuttingDown || serviceRevision > 0) return;
  return setServiceEnabled(true);
});
startup.catch((err) => {
  runtime.ttsStatus = 'error';
  runtime.ttsError = err.message;
  console.error('语音伴侣自动启动失败', err);
});

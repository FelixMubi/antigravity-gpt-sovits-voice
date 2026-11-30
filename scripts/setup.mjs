#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { isWindows, powershell, runtimeExecutable } from './platform.mjs';

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (file, fallback) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback;
const expand = text => resolve(text.startsWith('~/') ? join(homedir(), text.slice(2)) : text);
const within = (parent, child) => { const part = relative(parent, child); return !part || (!part.startsWith('..') && !isAbsolute(part)); };
function destination(text) {
  let parent = expand(text); const parts = [];
  while (!existsSync(parent)) { parts.unshift(basename(parent)); parent = dirname(parent); }
  return join(realpathSync(parent), ...parts);
}
function atomic(file, content) { mkdirSync(dirname(file), { recursive: true }); const temp = file + '.setup-tmp'; writeFileSync(temp, content, { mode: 0o600 }); renameSync(temp, file); }
const json = value => JSON.stringify(value, null, 2) + '\n';

export function argumentsFor(argv) {
  const options = { projectDir: join(homedir(), '.gemini/antigravity/scratch/agy-voice-companion'), pluginDir: join(homedir(), '.gemini/config/plugins/voice-companion') };
  const flags = { '--gpt-root': 'gptRoot', '--runtime': 'runtime', '--project-dir': 'projectDir', '--plugin-dir': 'pluginDir' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--dry-run') options.dryRun = true;
    else if (key === '--help') options.help = true;
    else if (flags[key] && argv[i + 1] && !argv[i + 1].startsWith('--')) options[flags[key]] = expand(argv[++i]);
    else throw new Error('未知参数或缺少路径：' + key);
  }
  return options;
}

export function preflight(options) {
  if (!isWindows) throw new Error('请在 Windows 10/11 x64 上安装语音伴侣。');
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('请先安装 Node.js 22 或更高版本。');
  const projectDir = destination(options.projectDir), pluginDir = destination(options.pluginDir);
  const gptRoot = realpathSync(expand(options.gptRoot)), runtime = realpathSync(expand(options.runtime));
  if (!existsSync(join(gptRoot, 'api_v2.py'))) throw new Error('GPT-SoVITS 目录内找不到 api_v2.py，请先按官方说明安装。');
  for (const path of [projectDir, pluginDir]) {
    if (path === dirname(path) || within(path, SOURCE) || within(SOURCE, path) || within(path, gptRoot) || within(gptRoot, path) || within(path, runtime) || within(runtime, path)) throw new Error('插件、运行项目及外部环境目录不能相互覆盖。');
  }
  if (within(projectDir, pluginDir) || within(pluginDir, projectDir)) throw new Error('插件目录和运行项目目录不能相互包含。');
  const configFile = join(projectDir, 'configs/voices.json'), config = readJson(configFile, null);
  if (existsSync(projectDir) && readdirSync(projectDir).length && (!config || typeof config.voices !== 'object')) throw new Error('运行目录已有其他文件，请选择空目录或已有的语音伴侣工程。');
  const existingPlugin = readJson(join(pluginDir, 'plugin.json'), null);
  if (existsSync(pluginDir) && readdirSync(pluginDir).length && existingPlugin?.name !== 'voice-companion') throw new Error('插件目标目录已有其他内容，已停止安装。');
  const host = readJson(join(dirname(dirname(pluginDir)), 'config.json'), {});
  if (existingPlugin && host.plugins?.['voice-companion']?.enabled) throw new Error('请先在 Antigravity 中 Disable 语音伴侣，再运行安装。');
  if (!config && readJson(join(gptRoot, 'assets/voice-companion-models.json'), { models: [] }).models.length) throw new Error('这个 GPT-SoVITS 目录已有语音伴侣模型记录，请选用原来的运行项目目录。');
  const python = runtimeExecutable(runtime, 'python');
  const health = JSON.parse(execFileSync(python, ['-c', 'import importlib.util,json,sys;names=["yaml","numpy","PIL","torch","fastapi","uvicorn","soundfile","transformers","librosa"];missing=[n for n in names if importlib.util.find_spec(n) is None];cuda=False\nif not missing:\n import torch\n cuda=torch.cuda.is_available()\nprint(json.dumps({"version":list(sys.version_info[:2]),"missing":missing,"cuda":cuda}))'], { encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } }));
  if (health.version[0] !== 3 || health.version[1] < 9) throw new Error('GPT-SoVITS 运行环境需要 Python 3.9 或更高版本。');
  if (health.missing.length) throw new Error('请先补齐 GPT-SoVITS 的 Python 环境。缺少：' + health.missing.join('、'));
  const ffmpeg = runtimeExecutable(runtime, 'ffmpeg'), ffprobe = runtimeExecutable(runtime, 'ffprobe');
  execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName System.Speech; Add-Type -AssemblyName System.Web.Extensions'], { stdio: 'pipe', timeout: 15000, windowsHide: true });
  execFileSync(process.execPath, [join(SOURCE, 'scripts/install.mjs'), '--project-dir', projectDir, '--plugin-dir', pluginDir, '--dry-run'], { stdio: 'pipe', windowsHide: true });
  return { projectDir, pluginDir, gptRoot, runtime, configFile, config, ffmpeg, ffprobe, device: health.cuda ? 'cuda' : 'cpu' };
}

export function install(options) {
  const plan = preflight(options);
  if (options.dryRun) return { ok: true, dryRun: true, projectDir: plan.projectDir, pluginDir: plan.pluginDir, gptRoot: plan.gptRoot, runtime: plan.runtime, modelDownloads: 0 };
  const catalog = join(plan.gptRoot, 'assets/voice-companion-catalog.json');
  const oldCatalog = existsSync(catalog) ? readFileSync(catalog) : null;
  const oldConfig = existsSync(plan.configFile) ? readFileSync(plan.configFile) : null;
  const config = { ...(plan.config || readJson(join(SOURCE, 'configs/voices.json'))), gpt_sovits_root: plan.gptRoot, gpt_sovits_runtime: plan.runtime, model_catalog: 'assets/voice-companion-catalog.json' };
  config.inference_device = plan.config?.inference_device || plan.device;
  try {
    atomic(catalog, readFileSync(join(SOURCE, 'assets/model-catalog.json')));
    atomic(plan.configFile, json(config));
    console.error('正在安装语音组件，首次可能需要数分钟。');
    const result = JSON.parse(execFileSync(process.execPath, [join(SOURCE, 'scripts/install.mjs'), '--project-dir', plan.projectDir, '--plugin-dir', plan.pluginDir], { encoding: 'utf8', timeout: 600000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] }));
    return { ok: result.ok, projectDir: plan.projectDir, pluginDir: plan.pluginDir, installedVoices: Object.keys(config.voices).length, modelDownloads: 0, nextStep: '重新打开 Antigravity，在 Customizations 启用语音伴侣；打开设置 → 模型管理，按需下载角色。' };
  } catch (error) {
    if (oldCatalog) atomic(catalog, oldCatalog); else rmSync(catalog, { force: true });
    if (oldConfig) atomic(plan.configFile, oldConfig); else rmSync(plan.configFile, { force: true });
    throw error;
  }
}

async function main() {
  const options = argumentsFor(process.argv.slice(2));
  if (options.help) { console.log('安装：node scripts/setup.mjs [--gpt-root GPT目录] [--runtime Python环境目录] [--project-dir 运行目录] [--plugin-dir 插件目录] [--dry-run]\n本安装器不下载 GPT-SoVITS 或任何模型。'); return; }
  const prior = readJson(join(options.projectDir, 'configs/voices.json'), {});
  const prompt = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  try {
    const choose = async (label, value, fallback) => value || (prompt ? (await prompt.question(`${label} [${fallback}]：`)).trim().replace(/^['"]|['"]$/g, '') || fallback : fallback);
    const defaultRoot = join(homedir(), 'Apps', 'GPT-SoVITS');
    options.gptRoot = await choose('GPT-SoVITS 工程目录', options.gptRoot, prior.gpt_sovits_root || defaultRoot);
    options.runtime = await choose('Python 环境根目录（包含 python.exe 或 Scripts/python.exe）', options.runtime, prior.gpt_sovits_runtime || join(options.gptRoot, 'runtime'));
  } finally { prompt?.close(); }
  console.log(JSON.stringify(install(options), null, 2));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('安装未完成：' + error.message + '\n请查看 INSTALL.md 中的 Windows 安装说明。'); process.exitCode = 1; });
}

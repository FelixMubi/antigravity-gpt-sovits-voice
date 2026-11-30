#!/usr/bin/env node
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWindowsHelper, isWindows, windowsHelper } from './platform.mjs';

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NOTICE_FILES = ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'LICENSES', 'release-info.json', 'release-verification.json'];
const ASSETS = ['plugin.json', 'README.md', 'INSTALL.md', 'VALIDATION.md', ...NOTICE_FILES, 'assets', 'sidecars'];
const PROJECT_FILES = [
  'README.md', 'INSTALL.md', 'VALIDATION.md', ...NOTICE_FILES, 'configs/voices.json',
  ...readdirSync(join(SOURCE, 'configs')).filter((name) => name.endsWith('.yaml')).map((name) => 'configs/' + name),
  'scripts/tts_runtime.py',
  'scripts/model-manager-client.mjs', 'manager', 'configs/model-library.json',
  'scripts/character-portraits.mjs', 'scripts/voice-clones.mjs', 'configs/voice-clone-base.json',
  'assets/character-portraits', 'assets/logo.png', 'assets/screenshots',
  'src/windows_voice_helper.cs', 'scripts/build_windows_helper.ps1', 'scripts/platform.mjs',
];
const OBSOLETE = [
  'assets/logo.svg',
  'Info.plist', 'src/macos_ptt_helper.swift', 'src/macos_audio_capture.h', 'src/macos_audio_capture.m',
  'scripts/build_ptt_helper.sh', 'scripts/test_audio_capture.sh', 'bin/VoicePTTHelper.app',
  'src/companion.py', 'src/tts_player.py', 'src/text_cleaner.py', 'bin/macos_ptt_helper',
  '启动语音伴侣(昔涟).command', '启动语音伴侣(芙宁娜).command',
  'scripts/start_tts_api.sh', 'scripts/tts_acceleration.py', 'scripts/build_reference_recorder.sh',
  'src/macos_reference_recorder.swift', 'bin/VoiceReferenceRecorder.app',
];

function contains(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function filesIn(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(directory, join(entry.parentPath, entry.name)));
}

function options(argv) {
  const result = {
    pluginDir: join(homedir(), '.gemini', 'config', 'plugins', 'voice-companion'),
    projectDir: SOURCE,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') result.dryRun = true;
    else if (arg === '--help') {
      console.log('用法: node scripts/install.mjs [--dry-run] [--plugin-dir 路径] [--project-dir 路径]\n安装前请在 Antigravity 禁用语音伴侣插件，安装后重新启用。');
      return null;
    } else if (['--plugin-dir', '--project-dir'].includes(arg) && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      result[arg === '--plugin-dir' ? 'pluginDir' : 'projectDir'] = resolve(argv[++i]);
    } else throw new Error(`未知参数或缺少参数值: ${arg}`);
  }
  for (const [kind, target] of [['plugin', result.pluginDir], ['project', result.projectDir]]) {
    const sourceProject = kind === 'project' && target === SOURCE;
    if (target === dirname(target) || (!sourceProject && (contains(target, SOURCE) || contains(SOURCE, target)))) {
      throw new Error(`安装目标不能覆盖源码目录或根目录: ${target}`);
    }
    if (existsSync(target) && (lstatSync(target).isSymbolicLink() || !lstatSync(target).isDirectory())) {
      throw new Error(`安装目标必须是普通目录: ${target}`);
    }
  }
  if (contains(result.pluginDir, result.projectDir) || contains(result.projectDir, result.pluginDir)) {
    throw new Error('插件目录和运行项目目录不能互相包含');
  }
  return result;
}

function install(config) {
  if (!isWindows) throw new Error('请在 Windows 10/11 x64 上安装语音伴侣。');
  const { pluginDir, projectDir, dryRun } = config;
  const inPlace = projectDir === SOURCE;
  for (const name of ASSETS) if (!existsSync(join(SOURCE, name))) throw new Error(`发布包缺少文件: ${name}`);
  for (const name of PROJECT_FILES) if (!existsSync(join(SOURCE, name))) throw new Error(`运行组件缺少文件: ${name}`);
  const projectChanges = inPlace ? [] : PROJECT_FILES.filter((name) => !((name === 'configs/voices.json' || name.endsWith('.yaml')) && existsSync(join(projectDir, name))));
  const obsolete = OBSOLETE.filter((name) => existsSync(join(projectDir, name)));
  const helperExecutable = windowsHelper(projectDir);
  const buildHelper = !existsSync(helperExecutable) || statSync(join(SOURCE, 'src/windows_voice_helper.cs')).mtimeMs > statSync(helperExecutable).mtimeMs;
  const plan = {
    pluginDir, projectDir, inPlace, replacePlugin: ASSETS,
    updateProject: projectChanges,
    preserveConfigs: PROJECT_FILES.filter((name) => name.startsWith('configs/') && !projectChanges.includes(name)),
    removeObsolete: obsolete, buildHelper,
  };
  if (dryRun) return { dryRun: true, ...plan };

  mkdirSync(projectDir, { recursive: true });
  mkdirSync(dirname(pluginDir), { recursive: true });
  const tag = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
  const backupDir = join(projectDir, '.backups', `install-${tag}`);
  mkdirSync(backupDir, { recursive: true });
  const pluginExisted = existsSync(pluginDir);
  if (pluginExisted) cpSync(pluginDir, join(backupDir, 'plugin'), { recursive: true });
  if (buildHelper && existsSync(helperExecutable)) cpSync(helperExecutable, join(backupDir, 'helper.exe'));
  const existed = new Set([...projectChanges, ...obsolete].filter((name) => existsSync(join(projectDir, name))));
  for (const name of existed) {
    mkdirSync(dirname(join(backupDir, 'project', name)), { recursive: true });
    cpSync(join(projectDir, name), join(backupDir, 'project', name), { recursive: true });
  }
  writeFileSync(join(backupDir, 'manifest.json'), JSON.stringify({ ...plan, pluginExisted, existed: [...existed] }, null, 2));
  // Keep incomplete plugins outside the watched plugins directory.
  const stage = mkdtempSync(join(dirname(dirname(pluginDir)), '.voice-companion-stage-'));
  let swapped = false;
  let overlaid = false;
  let addedPluginFiles = [];
  try {
    for (const name of ASSETS) cpSync(join(SOURCE, name), join(stage, name), { recursive: true });
    writeFileSync(join(stage, 'sidecars', 'voice_panel', 'companion-path.json'), JSON.stringify({ projectDir }, null, 2));
    const sidecarFile = join(stage, 'sidecars', 'voice_panel', 'sidecar.json');
    writeFileSync(sidecarFile, JSON.stringify({ ...JSON.parse(readFileSync(sidecarFile, 'utf8')), command: process.execPath }, null, 2));
    for (const name of projectChanges) {
      mkdirSync(dirname(join(projectDir, name)), { recursive: true });
      cpSync(join(SOURCE, name), join(projectDir, name), { recursive: true });
    }
    if (buildHelper) buildWindowsHelper(projectDir);
    for (const name of obsolete) rmSync(join(projectDir, name), { recursive: true, force: true });
    if (pluginExisted) {
      // The host's directory watcher holds the plugin directory open on Windows.
      // Keep that directory and restore individual files from the backup on failure.
      const priorFiles = filesIn(pluginDir);
      const stagedFiles = filesIn(stage);
      const stagedNames = new Set(stagedFiles);
      addedPluginFiles = stagedFiles.filter(name => !existsSync(join(pluginDir, name)));
      overlaid = true;
      for (const name of priorFiles) if (!stagedNames.has(name)) rmSync(join(pluginDir, name));
      cpSync(stage, pluginDir, { recursive: true });
    } else {
      renameSync(stage, pluginDir);
      swapped = true;
    }
    return { ok: true, ...plan, backupDir, nextStep: '在 Antigravity 重新启用语音伴侣插件，打开侧边栏验收。' };
  } catch (error) {
    if (overlaid) {
      for (const name of addedPluginFiles) rmSync(join(pluginDir, name), { force: true });
      cpSync(join(backupDir, 'plugin'), pluginDir, { recursive: true });
    }
    if (swapped) rmSync(pluginDir, { recursive: true, force: true });
    for (const name of [...projectChanges, ...obsolete]) {
      if (existed.has(name)) { rmSync(join(projectDir, name), { recursive: true, force: true }); cpSync(join(backupDir, 'project', name), join(projectDir, name), { recursive: true }); }
      else rmSync(join(projectDir, name), { recursive: true, force: true });
    }
    if (buildHelper) {
      rmSync(helperExecutable, { force: true });
      if (existsSync(join(backupDir, 'helper.exe'))) cpSync(join(backupDir, 'helper.exe'), helperExecutable);
    }
    throw new Error(`安装失败，已回滚本次文件修改。备份: ${backupDir}。原因: ${error.message}`);
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

try {
  const config = options(process.argv.slice(2));
  if (config) console.log(JSON.stringify(install(config), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

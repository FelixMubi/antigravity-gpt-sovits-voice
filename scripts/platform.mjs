import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';

export const isWindows = process.platform === 'win32';
export const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

export function runtimeExecutable(runtime, name) {
  const filename = `${name}.exe`;
  const directories = [runtime, join(runtime, 'Scripts'), join(runtime, 'Library', 'bin'), join(runtime, 'bin')];
  if (name !== 'python') directories.push(...(process.env.PATH || '').split(delimiter));
  const found = directories.map(directory => join(directory, filename)).find(file => existsSync(file));
  if (!found) throw new Error(`找不到 ${filename}，请检查 Python 环境和 PATH`);
  return found;
}

export function windowsHelper(project) {
  return join(project, 'bin', 'windows_voice_helper.exe');
}

export function buildWindowsHelper(project) {
  execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(project, 'scripts', 'build_windows_helper.ps1')], {
    windowsHide: true, timeout: 60000, stdio: ['ignore', 2, 2],
  });
}

export function playAudio(project, file) {
  const child = spawn(windowsHelper(project), ['play', '--file', file, '--parent-pid', String(process.pid)], {
    windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'],
  });
  child.stdin.on('error', () => {});
  // Drain errors so a failed audio device cannot block the child process.
  child.stderr.on('data', data => console.error(data.toString('utf8').trim()));
  return child;
}

export function pauseAudio(child, paused) {
  child.stdin.write(paused ? 'pause\n' : 'resume\n');
}

export function stopAudio(child) {
  child?.stdin.end('stop\n');
}

function runPowerShell(script, ...args) {
  return execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); ' + script, ...args], {
    windowsHide: true, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
  }).replace(/^\uFEFF/, '').trim();
}

export function processIdentity(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return null;
  try {
    const output = runPowerShell(`$p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if ($p) { @{ startedAt = $p.CreationDate.ToUniversalTime().ToString('o'); pgid = ${pid}; command = $p.CommandLine } | ConvertTo-Json -Compress }`);
    return output ? JSON.parse(output) : null;
  } catch { return null; }
}

export function listenerPids(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return [];
  try {
    const output = runPowerShell(`Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`);
    return output.trim().split(/\s+/).map(Number).filter(pid => Number.isSafeInteger(pid) && pid > 1);
  } catch { return []; }
}

// Call only after checking a persisted identity or retaining the live child handle.
export function terminateProcessTree(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) throw new Error('进程编号无效');
  execFileSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], {
    windowsHide: true, timeout: 10000, stdio: 'ignore',
  });
}

export function ttsLaunchSpec(project, config, arch, runtimeDir) {
  const env = { ...process.env, API_HOST: config.api_host || '127.0.0.1', API_PORT: String(config.api_port || 9880) };
  if (!/^[a-zA-Z0-9_-]+$/.test(arch)) throw new Error('声线架构无效');
  mkdirSync(runtimeDir, { recursive: true });
  const activeConfig = join(runtimeDir, `active_${arch}_tts_infer.yaml`);
  copyFileSync(join(project, 'configs', `${arch}_tts_infer.yaml`), activeConfig);
  const root = config.gpt_sovits_root;
  const runtime = config.gpt_sovits_runtime;
  Object.assign(env, {
    PATH: [runtime, join(runtime, 'Scripts'), join(runtime, 'Library', 'bin'), env.PATH].join(delimiter),
    PYTHONPATH: [join(root, 'GPT_SoVITS'), root].join(delimiter), PYTHONUTF8: '1',
    NLTK_DATA: join(root, 'nltk_data'), HF_HOME: env.HF_HOME || join(runtimeDir, 'huggingface'),
    HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', TOKENIZERS_PARALLELISM: 'false',
    OMP_NUM_THREADS: '4', MKL_NUM_THREADS: '4', NUMBA_NUM_THREADS: '4',
    VOICE_COMPANION_PARENT_PID: String(process.pid),
  });
  return { command: runtimeExecutable(runtime, 'python'), args: ['-u', join(project, 'scripts', 'tts_runtime.py'), '-a', env.API_HOST, '-p', env.API_PORT, '-c', activeConfig],
    options: { cwd: root, env, windowsHide: true } };
}

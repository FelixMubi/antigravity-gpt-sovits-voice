import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runtimeExecutable } from './platform.mjs';

const OPERATIONS = new Set(['list', 'download', 'cancel', 'retry', 'clone', 'delete-preview', 'delete', 'clean-cache', 'sample', 'use', 'release', 'resume']);

export function createModelManager(project, consumer) {
  const config = JSON.parse(readFileSync(join(project, 'configs/voices.json'), 'utf8'));
  const python = runtimeExecutable(config.gpt_sovits_runtime, 'python');
  const owner = `${consumer}-${process.pid}-${randomUUID()}`;
  let voice = ''; let timer;
  function call(operation, input = {}) {
    if (!OPERATIONS.has(operation)) return Promise.reject(new Error('未知的模型操作'));
    return new Promise((resolve, reject) => {
      const child = execFile(python, [join(project, 'manager/cli.py'), '--project', project, operation],
        { timeout: 20000, maxBuffer: 7 * 1024 * 1024, encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } }, (error, stdout) => {
          let result;
          try { result = JSON.parse(stdout); } catch { return reject(new Error('模型管理没有响应，请稍后重试')); }
          if (error || result.error) reject(new Error(result.error || '模型操作失败'));
          else resolve(result);
        });
      child.stdin.end(JSON.stringify(input));
    });
  }
  async function reserve(nextVoice) {
    await call('use', { owner, consumer, pid: process.pid, voice: nextVoice });
    voice = nextVoice;
    timer ||= setInterval(() => { if (voice) void call('use', { owner, consumer, pid: process.pid, voice }).catch(() => {}); }, 10000);
    timer.unref();
  }
  async function release() {
    voice = ''; clearInterval(timer); timer = undefined;
    await call('release', { owner });
  }
  return { call, reserve, release, resume: () => call('resume') };
}

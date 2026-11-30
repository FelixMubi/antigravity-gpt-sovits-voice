"""Serialized model jobs, shared-file ownership and recoverable library changes."""
import base64
import copy
import hashlib
import io
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import uuid
import wave
import zipfile
from pathlib import Path
import urllib.request

import yaml

from catalog import Catalog, usable_text
from common import Cancelled, ManagerError, atomic_bytes, atomic_json, file_info, read_json, safe_path, sha256
from transfer import RangeFile, Transfer, extract, zip_names
from platform_runtime import alive, child_options, executable, lock_file, process_command, terminate_tree, unlock_file

ACTIVE = ('queued', 'running')


def profile_keys(config, record):
    explicit = record.get('voiceKeys')
    return [k for k in config['voices'] if k in explicit] if explicit else [k for k in config['voices'] if k == record['key'] or k.startswith(record['key'] + '_')]


def model_files(config, record):
    paths = {f['path'] for f in record.get('files', {}).values()}
    paths.update(record.get('extraFiles', []))
    paths.update(config['voices'][k]['ref_audio_path'] for k in profile_keys(config, record))
    return paths


class Manager:
    def __init__(self, paths):
        self.paths = paths
        self.catalog = Catalog(paths)

    def public_jobs(self, state):
        fields = ('id', 'roleId', 'name', 'kind', 'status', 'phase', 'message', 'downloaded_bytes', 'total_bytes', 'createdAt', 'updatedAt', 'sampleReady', 'language')
        return [{k: j[k] for k in fields if k in j} for j in reversed(state['jobs'][-40:])]

    def usages(self, state):
        now = time.time()
        state['leases'] = {k: v for k, v in state.get('leases', {}).items() if v.get('consumer') == 'Antigravity' and now-v['at'] < 35 and alive(v['pid'])}
        result = list(state['leases'].values())
        # Keep active Antigravity copies protected during an upgrade.
        if not self.paths.config().get('manager_isolated'):
            path = Path.home()/'.gemini/antigravity/sidecar_data/voice-companion/voice_panel/data/voice_panel_state.json'
            data = read_json(path, {})
            owner = read_json(path.with_name('tts_api.json'), {})
            if data.get('enabled') and alive(owner.get('pid')) and not any(x['consumer'] == 'Antigravity' for x in result):
                result.append({'voice': data.get('voice'), 'consumer': 'Antigravity'})
        return result

    def use(self, data, release=False):
        owner = str(data.get('owner', ''))
        if not owner or len(owner) > 120: raise ManagerError('声线占用标识无效')
        with self.paths.locked():
            state = self.paths.load()
            if release:
                state['leases'].pop(owner, None)
            else:
                voice = data.get('voice')
                if voice not in self.paths.config()['voices']: raise ManagerError('这个声线已删除，请选择其他角色')
                state.setdefault('leases', {})[owner] = {'voice': voice, 'consumer': 'Antigravity', 'pid': int(data['pid']), 'at': time.time()}
            self.paths.save(state)
        return {'ok': True}

    def listing(self, request):
        with self.paths.locked():
            state = self.paths.load(); installed = self.paths.installed(); config = self.paths.config()
            uses = self.usages(state); self.paths.save(state)
            result = self.catalog.cards(installed, state['jobs'], request)
            owned = set()
            for record in installed['models']: owned.update(model_files(config, record))
            size = sum(safe_path(self.paths.models, p).stat().st_size for p in owned if safe_path(self.paths.models, p).is_file())
            result.update(jobs=self.public_jobs(state), installedCount=len(installed['models']), voiceCount=len(config['voices']), installedBytes=size,
                          cacheBytes=sum(p.stat().st_size for p in (self.paths.state/'cache').glob('*') if p.is_file()), usages=uses)
            resume = any(j['status'] in ACTIVE for j in state['jobs']) and not alive(read_json(self.paths.state/'worker-process.json', {}).get('pid'))
        if resume: self.start_worker()
        return result

    def enqueue(self, data):
        ids = data.get('ids') or [data.get('id')]
        if not isinstance(ids, list) or not 1 <= len(ids) <= 24: raise ManagerError('每次请选择 1–24 个角色')
        recipes = [self.catalog.recipe(id_, data.get('language')) for id_ in dict.fromkeys(ids)]
        with self.paths.locked():
            state = self.paths.load(); records = self.paths.installed()['models']
            if sum(j['status'] in ACTIVE for j in state['jobs']) + len(recipes) > 40: raise ManagerError('下载任务较多，请等待完成后再添加')
            added = []
            for recipe in recipes:
                if any(r['key'] == recipe['key'] for r in records): continue
                if any(j['roleId'] == recipe['id'] and j['status'] in ACTIVE for j in state['jobs']): continue
                job = {'id': uuid.uuid4().hex, 'roleId': recipe['id'], 'language': data.get('language'), 'name': recipe['name'], 'status': 'queued',
                       'phase': 'queued', 'message': '等待下载', 'downloaded_bytes': 0, 'createdAt': time.time(), 'updatedAt': time.time()}
                state['jobs'].append(job); added.append(job['id'])
            state['jobs'] = [j for j in state['jobs'] if j['status'] in ACTIVE] + [j for j in state['jobs'] if j['status'] not in ACTIVE][-60:]
            state['jobs'].sort(key=lambda j: j['createdAt']); self.paths.save(state)
            keep = {j['id'] for j in state['jobs']}
            for sample in (self.paths.state/'samples').glob('*.wav'):
                if sample.stem not in keep: sample.unlink(missing_ok=True)
        self.start_worker()
        return {'ok': True, 'jobs': added}

    def start_worker(self):
        python = executable(self.paths.runtime, 'python')
        subprocess.Popen([str(python), str(Path(__file__).with_name('cli.py')), '--project', str(self.paths.project), 'worker'],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, **child_options())

    def cancel(self, id_):
        with self.paths.locked():
            state = self.paths.load()
            job = next((j for j in state['jobs'] if j['id'] == id_), None)
            if not job: raise ManagerError('找不到这个下载任务')
            if job['status'] == 'queued': job.update(status='cancelled', phase='cancelled', message='已取消')
            elif job['status'] == 'running': job.update(cancel=True, message='正在取消…')
            job['updatedAt'] = time.time(); self.paths.save(state)
        return {'ok': True}

    def retry(self, id_):
        with self.paths.locked():
            job=next((j for j in self.paths.load()['jobs'] if j['id']==id_),None)
        if not job:raise ManagerError('找不到这个任务')
        if job.get('kind')=='clone':
            from cloning import recipe_for_session,enqueue_clone
            recipe=recipe_for_session(self.paths,job['cloneSession']);profile=next(iter(recipe['profiles'].values()))
            return enqueue_clone(self,{'sessionId':job['cloneSession'],'name':recipe['name'],'prompt':profile['prompt_text'],'language':profile['prompt_lang']})
        return self.enqueue({'id':job['roleId'],'language':job.get('language')})

    def deletion_plan(self, id_, state, allow_in_use=False):
        row = self.catalog.row(id_); config = self.paths.config(); manifest = self.paths.installed()
        recipe = self.catalog.legacy.get(id_, {})
        record = next((r for r in manifest['models'] if r.get('managerId') == id_ or recipe.get('key') == r['key']), None)
        if not record: raise ManagerError('这个角色尚未安装')
        keys = profile_keys(config, record)
        users = sorted(set(u['consumer'] for u in self.usages(state) if u['voice'] in keys))
        if users and not allow_in_use: raise ManagerError('请先暂停 ' + '、'.join(users) + ' 中的语音服务，再删除这个角色')
        if any(j['roleId'] == id_ and j['status'] in ACTIVE for j in state['jobs']): raise ManagerError('请先取消这个角色的下载任务')
        remaining = [r for r in manifest['models'] if r is not record]
        used = set()
        for r in remaining: used.update(model_files(config, r))
        other_keys = set(config['voices'])-set(keys)
        used.update(config['voices'][k]['ref_audio_path'] for k in other_keys)
        candidates = model_files(config, record)
        files = []; retained = []
        for path in sorted(candidates):
            full = safe_path(self.paths.models, path)
            if not full.is_file(): continue
            item = {'path': path, 'bytes': full.stat().st_size}
            (retained if path in used or path.startswith('GPT_SoVITS/pretrained_models/') else files).append(item)
        yaml_paths = {config['voices'][k]['config_yaml'] for k in keys}
        used_yaml = {config['voices'][k]['config_yaml'] for k in other_keys}
        remove_yaml = [p for p in yaml_paths-used_yaml if safe_path(self.paths.project, p).is_file()]
        if record.get('customVoice') and record.get('previewJobId'):
            preview='.runtime/model-manager/samples/'+record['previewJobId']+'.wav'
            if safe_path(self.paths.project,preview).is_file():remove_yaml.append(preview)
        fingerprint = hashlib.sha256(json.dumps({'config': config, 'manifest': manifest, 'files': files, 'retained': retained}, sort_keys=True).encode()).hexdigest()
        return {'id': id_, 'name': row['character'], 'voiceKeys': keys, 'inUseBy': users, 'files': files, 'retained': retained, 'yaml': remove_yaml,
                'freedBytes': sum(f['bytes'] for f in files), 'retainedBytes': sum(f['bytes'] for f in retained), 'confirmation': fingerprint}, record

    def preview_delete(self, id_):
        with self.paths.locked():
            state = self.paths.load(); plan, _ = self.deletion_plan(id_, state, allow_in_use=True); self.paths.save(state)
            return plan

    def remove(self, data):
        with self.paths.locked():
            state = self.paths.load(); plan, record = self.deletion_plan(data.get('id'), state)
            if plan['confirmation'] != data.get('confirmation'): raise ManagerError('模型列表发生了变化，请重新查看删除确认')
            if (self.paths.state/'transaction.json').exists(): raise ManagerError('模型正在安装，请稍后再删除')
            journal = self.begin_transaction()
            try:
                for scope, paths in (('models', [f['path'] for f in plan['files']]), ('project', plan['yaml'])):
                    for relative in paths:
                        source = safe_path(getattr(self.paths, scope), relative)
                        trash = self.paths.state/'trash'/uuid.uuid4().hex
                        journal['moved'].append({'scope': scope, 'path': relative, 'trash': str(trash)})
                        self.save_journal(journal); trash.parent.mkdir(exist_ok=True); os.replace(source, trash)
                config = self.paths.config()
                for key in plan['voiceKeys']: config['voices'].pop(key, None)
                if config.get('default_voice') not in config['voices']: config['default_voice'] = next(iter(config['voices']), '')
                manifest = self.paths.installed(); manifest['models'] = [r for r in manifest['models'] if r['key'] != record['key']]
                atomic_json(self.paths.config_file, config); atomic_json(self.paths.manifest, manifest)
                self.commit(journal)
            except BaseException:
                self.rollback(journal); raise
            return {'ok': True, 'freedBytes': plan['freedBytes']}

    def begin_transaction(self):
        journal = {'config': self.paths.config(), 'manifest': self.paths.installed(), 'created': [], 'moved': [], 'committed': False}
        self.save_journal(journal); return journal

    def save_journal(self, journal):
        atomic_json(self.paths.state/'transaction.json', journal)

    def commit(self, journal):
        journal['committed'] = True; self.save_journal(journal)
        for moved in journal['moved']: Path(moved['trash']).unlink(missing_ok=True)
        (self.paths.state/'transaction.json').unlink(missing_ok=True)

    def rollback(self, journal):
        if journal.get('committed'):
            self.commit(journal); return
        atomic_json(self.paths.config_file, journal['config']); atomic_json(self.paths.manifest, journal['manifest'])
        for item in reversed(journal['created']): safe_path(getattr(self.paths, item['scope']), item['path']).unlink(missing_ok=True)
        for item in reversed(journal['moved']):
            dest = safe_path(getattr(self.paths, item['scope']), item['path']); dest.parent.mkdir(parents=True, exist_ok=True)
            if Path(item['trash']).exists(): os.replace(item['trash'], dest)
        (self.paths.state/'transaction.json').unlink(missing_ok=True)

    def put_file(self, source, scope, relative, journal):
        dest = safe_path(getattr(self.paths, scope), relative)
        if dest.exists():
            same = sha256(source) == sha256(dest)
            if not same and scope == 'project' and dest.suffix == '.yaml':
                same = yaml.safe_load(Path(source).read_text(encoding='utf-8')) == yaml.safe_load(dest.read_text(encoding='utf-8'))
            if not same: raise ManagerError(f'目标位置已有不同文件（{relative}），已保留原文件并停止安装')
            return
        journal['created'].append({'scope': scope, 'path': relative}); self.save_journal(journal)
        dest.parent.mkdir(parents=True, exist_ok=True)
        temp = dest.with_name(dest.name + '.installing')
        try:
            shutil.copyfile(source, temp); temp.chmod(0o600); os.replace(temp, dest)
        finally: temp.unlink(missing_ok=True)

    def clean_cache(self):
        with self.paths.locked():
            if any(j['status'] in ACTIVE for j in self.paths.load()['jobs']): raise ManagerError('请等下载结束或取消任务后再清理缓存')
            shutil.rmtree(self.paths.state/'cache', ignore_errors=True)
        return {'ok': True}

    def update_job(self, id_, **fields):
        with self.paths.locked():
            state = self.paths.load(); job = next(j for j in state['jobs'] if j['id'] == id_)
            job.update(fields, updatedAt=time.time()); self.paths.save(state)

    def cancelled(self, id_):
        with self.paths.locked():
            return next(j for j in self.paths.load()['jobs'] if j['id'] == id_).get('cancel', False)

    def worker(self):
        with (self.paths.state/'worker.lock').open('a+b') as handle:
            try: lock_file(handle, blocking=False)
            except BlockingIOError: return
            with self.paths.locked():
                atomic_json(self.paths.state/'worker-process.json', {'pid': os.getpid()})
                journal = read_json(self.paths.state/'transaction.json')
                if journal: self.rollback(journal)
                self.cleanup_validation()
                state = self.paths.load()
                for job in state['jobs']:
                    if job['status'] == 'running': job.update(status='queued', message='恢复中断的任务')
                self.paths.save(state)
            while True:
                with self.paths.locked():
                    state = self.paths.load(); job = next((j for j in state['jobs'] if j['status'] == 'queued'), None)
                    if not job:
                        # Release while still holding the state lock: enqueue cannot miss our exit.
                        (self.paths.state/'worker-process.json').unlink(missing_ok=True)
                        unlock_file(handle); return
                    job.update(status='running', phase='checking', message='准备模型资源', updatedAt=time.time()); self.paths.save(state)
                try:
                    self.install(job)
                    self.update_job(job['id'], status='succeeded', phase='done', message='已安装，可以在声线中选择', sampleReady=True)
                except Cancelled as error:
                    self.update_job(job['id'], status='cancelled', phase='cancelled', message=str(error))
                except Exception as error:
                    message = str(error) if isinstance(error, ManagerError) else '安装未完成，请重试；原有声线已保留'
                    self.update_job(job['id'], status='failed', phase='failed', message=message)
                finally:
                    shutil.rmtree(self.paths.state/'staging'/job['id'], ignore_errors=True)
                    if job.get('cloneSession'):
                        from cloning import session_path
                        draft=session_path(self.paths,job['cloneSession'])
                        final=next(j for j in self.paths.load()['jobs'] if j['id']==job['id'])
                        if final['status']=='succeeded' or (draft/'discard.flag').is_file():shutil.rmtree(draft,ignore_errors=True)
                        if final['status']!='succeeded':(self.paths.state/'samples'/f"{job['id']}.wav").unlink(missing_ok=True)

    def materialize(self, descriptor, target, transfer):
        kind = descriptor['type']
        if kind == 'builtin':
            source = safe_path(self.paths.project, descriptor['path'])
            if sha256(source) != descriptor['sha256']: raise ManagerError('内置参考音频校验失败')
            shutil.copyfile(source, target)
        elif kind == 'url': shutil.copyfile(transfer.fetch(descriptor), target)
        elif kind == 'small_audio':
            with transfer.open(descriptor['url']) as response: data = response.read(descriptor['max_bytes']+1)
            if len(data) > descriptor['max_bytes']: raise ManagerError('参考音频大小异常')
            target.write_bytes(data)
        elif kind == 'archive':
            if descriptor.get('ranged'):
                a = descriptor['archive']
                with zipfile.ZipFile(RangeFile(transfer, a['url'], a['bytes'])) as archive:
                    entries = zip_names(archive)
                    info = entries.get(descriptor['member'])
                    if not info or info.file_size > 4_000_000: raise ManagerError('参考音频文件无效')
                    data = archive.read(info)
                    target.write_bytes(data)
            else:
                source = transfer.fetch(descriptor['archive'])
                extract(source, descriptor['member'], target, descriptor.get('bytes'))
        else: raise ManagerError('不支持这个资源类型')
        transfer.check()

    def normalize(self, source, target, transfer, max_seconds=None):
        ffmpeg = executable(self.paths.runtime, 'ffmpeg')
        process = subprocess.Popen([str(ffmpeg), '-v', 'error', '-y', '-i', str(source), *(['-t',str(max_seconds)] if max_seconds else []), '-ac', '1', '-ar', '32000', '-c:a', 'pcm_s16le', str(target)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **child_options())
        try:
            deadline = time.monotonic()+30
            while process.poll() is None:
                transfer.check()
                if time.monotonic() > deadline: raise ManagerError('参考音频转换超时')
                time.sleep(.1)
            if process.returncode: raise ManagerError('参考音频无法解码，请更换资源')
        finally:
            if process.poll() is None: process.kill(); process.wait()

    def install(self, job):
        if job.get('kind')=='clone':
            # Publishing may have completed just before a worker restart.
            if any(r['key']==job['roleId'] for r in self.paths.installed()['models']):return
            from cloning import recipe_for_session
            recipe=recipe_for_session(self.paths,job['cloneSession'])
        else:recipe = self.catalog.recipe(job['roleId'], job.get('language'))
        if any(record['key'] == recipe['key'] for record in self.paths.installed()['models']): return
        work = self.paths.state/'staging'/job['id']; work.mkdir(parents=True, exist_ok=True)
        transfer = Transfer(self.paths.state/'cache', lambda **fields: self.update_job(job['id'], **fields), lambda: self.cancelled(job['id']))
        required = sum(f['source'].get('archive', f['source']).get('bytes', 0) for f in recipe['files']) + 500_000_000
        if min(shutil.disk_usage(self.paths.models).free, shutil.disk_usage(work).free) < required:
            raise ManagerError('可用磁盘空间不足，请先删除不用的模型或清理下载缓存')
        staged = {}; known = {}
        for record in self.paths.installed()['models']:
            for info in record.get('files', {}).values(): known[info['path']] = info
        for index, item in enumerate(recipe['files']):
            transfer.check(); relative = item['target']; existing = safe_path(self.paths.models, relative)
            expected = known.get(relative)
            if not expected and item['source'].get('type')=='url' and relative.startswith('GPT_SoVITS/pretrained_models/'):
                expected=item['source']
            if existing.is_file() and expected and existing.stat().st_size == expected['bytes'] and sha256(existing) == expected['sha256']:
                staged[relative] = existing; continue
            if existing.exists(): raise ManagerError('模型目标已有未登记的文件，已保留并停止安装')
            raw = work/f'{index}.raw'; target = work/f'{index}{Path(relative).suffix}'
            self.materialize(item['source'], raw, transfer)
            if item['source'].get('normalize'): self.normalize(raw, target, transfer, max_seconds=11 if recipe.get('customVoice') else None); raw.unlink()
            else: os.replace(raw, target)
            if item['kind'] != 'reference' and target.stat().st_size < 1_000_000: raise ManagerError('模型权重大小异常')
            staged[relative] = target
        # General base models are retained independently of character installation.
        for dependency in recipe.get('dependencies', []):
            relative = dependency['path']; existing = safe_path(self.paths.models, relative)
            if existing.is_file() and existing.stat().st_size == dependency['bytes'] and sha256(existing) == dependency['sha256']: continue
            source = transfer.fetch({**dependency, 'url': dependency.get('url') or dependency['source']})
            with self.paths.locked():
                if existing.exists(): raise ManagerError('基础模型校验失败，已保留文件，请检查后重试')
                existing.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(source, existing)
        for key, profile in recipe['profiles'].items():
            if not usable_text(profile['prompt_text']): raise ManagerError('缺少参考音频对应台词')
            ref = staged[profile['ref_audio_path']]
            decoded = work/f'{key}.check.wav'; self.normalize(ref, decoded, transfer)
            with wave.open(str(decoded)) as stream:
                duration = stream.getnframes()/stream.getframerate()
                if recipe.get('customVoice'):
                    import audioop
                    frames=stream.readframes(stream.getnframes())
                    if audioop.rms(frames,stream.getsampwidth())<50:raise ManagerError('参考音频几乎没有声音，请重新录制清晰的人声')
            if not 3 <= duration <= 10:
                valid = False
                for alternative in recipe.get('referenceAlternatives', []):
                    candidate = work/'alternative.raw'; normalized = work/'alternative.wav'
                    self.materialize(alternative['source'], candidate, transfer); self.normalize(candidate, normalized, transfer)
                    with wave.open(str(normalized)) as stream: length = stream.getnframes()/stream.getframerate()
                    if 3 <= length <= 10:
                        staged[profile['ref_audio_path']] = normalized; profile['prompt_text'] = alternative['prompt_text']; valid = True; break
                if not valid: raise ManagerError(f'参考音频长度为 {duration:.1f} 秒，需要 3–10 秒；请更换资源')
            decoded.unlink()
        transfer.report(phase='validating', message='正在生成测试声音；首次加载可能需要几分钟')
        self.validate(recipe, staged, work, transfer, job['id'])
        transfer.check()
        with self.paths.locked():
            config = self.paths.config(); manifest = self.paths.installed()
            if any(r['key'] == recipe['key'] for r in manifest['models']): raise ManagerError('这个角色已被另一端安装，请刷新列表')
            if any(k in config['voices'] for k in recipe['profiles']): raise ManagerError('声线标识已存在，已停止安装')
            journal = self.begin_transaction()
            try:
                for relative, source in staged.items(): self.put_file(source, 'models', relative, journal)
                for relative, content in recipe['yaml'].items():
                    temp = work/'publish.yaml'; temp.write_text(content, encoding='utf-8'); self.put_file(temp, 'project', relative, journal)
                config['voices'].update(recipe['profiles'])
                if not config.get('default_voice'): config['default_voice'] = next(iter(recipe['profiles']))
                record = {'managerId': recipe['id'], 'key': recipe['key'], 'character': recipe['name'], 'game': recipe['game'], 'version': recipe['version'],
                          'voiceKeys': list(recipe['profiles']), 'modelSource': recipe['source'], 'installedAt': time.time(), 'files': {}}
                if recipe.get('customVoice'):
                    record.update(customVoice=True,previewJobId=job['id'],referenceLanguage=next(iter(recipe['profiles'].values()))['prompt_lang'])
                for i, item in enumerate(recipe['files']): record['files'][item['kind'] if item['kind'] not in record['files'] else f"{item['kind']}_{i}"] = file_info(safe_path(self.paths.models, item['target']), item['target'])
                manifest['models'].append(record)
                atomic_json(self.paths.config_file, config); atomic_json(self.paths.manifest, manifest)
                self.commit(journal)
            except BaseException:
                self.rollback(journal); raise
        transfer.cleanup()
        if job.get('kind')=='clone':
            from cloning import session_path
            shutil.rmtree(session_path(self.paths,job['cloneSession']),ignore_errors=True)

    def cleanup_validation(self):
        record = read_json(self.paths.state/'validation-process.json')
        if not record: return
        pid = record.get('pid')
        if alive(pid):
            command = process_command(pid)
            if str(self.paths.models/'api_v2.py') in command and record['config'] in command:
                terminate_tree(pid)
        (self.paths.state/'validation-process.json').unlink(missing_ok=True)

    def validate(self, recipe, staged, work, transfer, job_id):
        first = next(iter(recipe['profiles'].values()))
        config = yaml.safe_load(recipe['yaml'][first['config_yaml']])
        custom = config['custom']
        device = self.paths.config().get('inference_device', 'cpu')
        custom.update(device=device, is_half=device == 'cuda')
        config.pop('voice_companion', None)
        custom['t2s_weights_path'] = str(staged[custom['t2s_weights_path']]); custom['vits_weights_path'] = str(staged[custom['vits_weights_path']])
        config_file = work/'validation.yaml'; config_file.write_text(yaml.safe_dump(config), encoding='utf-8')
        with socket.socket() as sock: sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
        env = {**os.environ, 'OMP_NUM_THREADS': '4', 'MKL_NUM_THREADS': '4', 'OPENBLAS_NUM_THREADS': '4', 'NUMEXPR_NUM_THREADS': '4', 'HF_HUB_OFFLINE': '1', 'TRANSFORMERS_OFFLINE': '1', 'TOKENIZERS_PARALLELISM': 'false', 'PYTHONUTF8': '1',
               'PYTHONPATH': os.pathsep.join([str(self.paths.models/'GPT_SoVITS'), str(self.paths.models)]),
               'PATH': os.pathsep.join([str(self.paths.runtime), str(self.paths.runtime/'bin'), str(self.paths.runtime/'Library/bin'), os.environ.get('PATH', '')])}
        log_path = work/'validation.log'
        with log_path.open('wb') as log:
            process = subprocess.Popen([str(executable(self.paths.runtime, 'python')), str(self.paths.models/'api_v2.py'), '-a', '127.0.0.1', '-p', str(port), '-c', str(config_file)],
                                       cwd=self.paths.models, env=env, stdout=log, stderr=log, **child_options())
            atomic_json(self.paths.state/'validation-process.json', {'pid': process.pid, 'config': str(config_file)})
            try:
                deadline = time.monotonic()+240
                while True:
                    transfer.check()
                    if process.poll() is not None: raise ManagerError('模型加载失败；权重版本或运行依赖不兼容，未加入声线列表')
                    try:
                        with urllib.request.urlopen(f'http://127.0.0.1:{port}/openapi.json', timeout=1) as response:
                            if response.status == 200: break
                    except (OSError, TimeoutError): pass
                    if time.monotonic() > deadline: raise ManagerError('模型加载超时，请稍后重试')
                    time.sleep(.3)
                payload = {**first, 'ref_audio_path': str(staged[first['ref_audio_path']]), 'text': '你好，我已经准备好了。', 'text_lang': 'zh', 'media_type': 'wav', 'streaming_mode': False}
                req = urllib.request.Request(f'http://127.0.0.1:{port}/tts', data=json.dumps(payload).encode(), headers={'Content-Type': 'application/json'})
                # A thread lets cancellation terminate inference immediately.
                import concurrent.futures
                executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
                future = executor.submit(self.read_sample, req)
                try:
                    deadline = time.monotonic()+150
                    while not future.done():
                        transfer.check()
                        if time.monotonic() > deadline: raise ManagerError('测试声音生成超时，请稍后重试')
                        time.sleep(.2)
                    data = future.result()
                finally: executor.shutdown(wait=False, cancel_futures=True)
                try:
                    with wave.open(io.BytesIO(data)) as stream:
                        frames = stream.readframes(stream.getnframes())
                        if stream.getnframes() < 1000 or not any(frames): raise ValueError()
                except (wave.Error, ValueError, EOFError): raise ManagerError('测试声音未生成有效音频，未加入声线列表') from None
                atomic_bytes(self.paths.state/'samples'/f'{job_id}.wav', data)
            finally:
                if process.poll() is None:
                    terminate_tree(process.pid)
                    try: process.wait(timeout=5)
                    except subprocess.TimeoutExpired: terminate_tree(process.pid); process.wait()
                (self.paths.state/'validation-process.json').unlink(missing_ok=True)

    @staticmethod
    def read_sample(request):
        try:
            with urllib.request.urlopen(request, timeout=150) as response:
                data = response.read(4_000_001)
                if len(data) > 4_000_000: raise ManagerError('测试音频超过大小限制')
                return data
        except (OSError, TimeoutError): raise ManagerError('模型试音失败，未加入声线列表；可以重试或更换资源') from None

    def sample(self, id_):
        if not isinstance(id_, str) or len(id_) != 32 or any(c not in '0123456789abcdef' for c in id_): raise ManagerError('音频标识无效')
        file = self.paths.state/'samples'/f'{id_}.wav'
        if not file.is_file(): raise ManagerError('测试声音已清理，请使用声线区试听')
        return {'audio': base64.b64encode(file.read_bytes()).decode(), 'type': 'audio/wav'}

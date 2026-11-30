"""Curated, pinned model recipes. No user-supplied download URLs are accepted."""
import copy
import re
from pathlib import PurePosixPath

from common import ManagerError, read_json, role_id

LANGS = {'中文': 'zh', '日语': 'ja', '英语': 'en', '韩语': 'ko', '粤语': 'yue'}
AUDIO = ('.wav', '.flac', '.mp3', '.ogg', '.m4a')


def transcript(name):
    value = PurePosixPath(name).stem
    value = re.sub(r'^(?:【[^】]*】|\[[^\]]*\]|\([^)]*\))\s*', '', value)
    value = re.sub(r'^(?:Kasumi|Arisa|Saaya|Rimi|Tae)', '', value)
    return value.strip()


def usable_text(value):
    return len(re.findall(r'[A-Za-z\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]', value)) >= 3


class Catalog:
    def __init__(self, paths):
        self.paths = paths
        self.library = read_json(paths.library, {})
        self.legacy = self.library.get('legacy', {})
        self.rows = {}
        for row in read_json(paths.catalog, {}).get('candidates', []):
            item = copy.deepcopy(row)
            item['id'] = role_id(item['game'], item['character'])
            self.rows[item['id']] = item
        for id_, recipe in self.legacy.items():
            self.rows.setdefault(id_, {'id': id_, 'game': recipe['game'], 'character': recipe['name'], 'sources': [], 'languages': [], 'versions': [recipe['version']]})
            self.rows[id_]['languages'] = sorted(set(self.rows[id_]['languages'] + [next((k for k, v in LANGS.items() if v == next(iter(recipe['profiles'].values()))['prompt_lang']), '中文')]))
        for record in paths.installed()['models']:
            if record.get('customVoice'):
                self.rows[record['managerId']]={'id':record['managerId'],'game':'我的声音','character':record['character'],'sources':[],'languages':[next((k for k,v in LANGS.items() if v==record.get('referenceLanguage')),'中文')],'versions':[record['version']],'customVoice':True}

    def row(self, id_):
        if id_ not in self.rows:
            raise ManagerError('这个角色不在本地资源目录中')
        return self.rows[id_]

    def recipe(self, id_, language=None):
        row = self.row(id_)
        if row.get('customVoice'):raise ManagerError('个人声线可通过“我的声音”重新录制或导入')
        if id_ in self.legacy:
            return copy.deepcopy(self.legacy[id_])
        source_list = row['sources']
        if language:
            source_list = [s for s in source_list if s['language'] == language]
        source_list = sorted(source_list, key=lambda s: (s['language'] != '中文', s['language'] != '日语'))
        errors = []
        for source in source_list:
            try:
                return self.from_source(row, source)
            except ManagerError as error:
                errors.append(str(error))
        raise ManagerError(errors[0] if errors else '暂时没有可自动接入的完整资源')

    def from_source(self, row, source):
        id_ = row['id']; key = id_.replace('role_', 'voice_')
        alternatives = []
        version = source['version']; language = LANGS.get(source['language'])
        if not language:
            raise ManagerError('这个参考音频的语言暂未接入')
        if 'Moear/AzurLane' in source['sourceUrl']:
            shared = self.library['azurlane']
            files = []
            for kind, descriptor in shared['files'].items():
                target = 'GPT_weights_v2ProPlus/azurlane-all-zh-e14.ckpt' if kind == 'gpt' else 'SoVITS_weights_v2ProPlus/azurlane-all-e8.pth'
                files.append({'kind': kind, 'target': target, 'source': {'type': 'url', **descriptor}})
            files.append({'kind': 'reference', 'target': f'assets/model-library/{key}/reference.wav', 'source': {
                'type': 'archive', 'archive': shared['archive'], 'member': source['referencePresetPath'], 'ranged': True, 'normalize': True}})
            text = source['referenceText']
            yaml_path = 'configs/unicorn_tts_infer.yaml'
        elif 'aihobbyist/GPT-SoVITS_Model_Collection' in source['sourceUrl']:
            if version not in ('v2', 'v2Pro', 'v2ProPlus', 'v4'):
                raise ManagerError('这个权重版本尚未接入本机推理服务')
            entries = source['entries']
            gpt = next((e for e in entries if e['name'].endswith('.ckpt')), None)
            sovits = next((e for e in entries if e['name'].endswith('.pth')), None)
            audios = [e for e in entries if e['name'].lower().endswith(AUDIO) and usable_text(transcript(e['name']))]
            audios.sort(key=lambda e: ('【默认】' not in e['name'] and '【中立】' not in e['name'], not 200000 <= e['bytes'] <= 700000, e['bytes']))
            if not gpt or not sovits or not audios:
                raise ManagerError('缺少可核对台词的参考音频，暂不能自动安装')
            ref = audios[0]; text = transcript(ref['name'])
            archive = {'url': source['sourceUrl'].replace('/resolve/master/', '/resolve/' + self.library['modelscopeRevision'] + '/'), 'bytes': source['Size'], 'sha256': source['Sha256']}
            alternatives = [{'source': {'type': 'archive', 'archive': archive, 'member': e['name'], 'bytes': e['bytes'], 'normalize': True}, 'prompt_text': transcript(e['name'])} for e in audios[1:8]]
            files = [{'kind': kind, 'target': target, 'source': {'type': 'archive', 'archive': archive, 'member': entry['name'], 'bytes': entry['bytes'], 'normalize': kind == 'reference'}} for kind, entry, target in (
                ('gpt', gpt, f'GPT_weights_{version}/{key}.ckpt'), ('sovits', sovits, f'SoVITS_weights_{version}/{key}.pth'), ('reference', ref, f'assets/model-library/{key}/reference.wav'))]
            yaml_path = f'configs/{key}_tts_infer.yaml'
        elif row['id'] in self.library.get('extra', {}):
            return copy.deepcopy(self.library['extra'][row['id']])
        else:
            raise ManagerError('资源已列出，尚缺自动安装所需的固定版本或台词资料')
        if not usable_text(text):
            raise ManagerError('参考音频没有可核对的台词')
        profile = {'label': f"{row['character']} · {source['language']}", 'version': version, 'config_yaml': yaml_path,
                   'ref_audio_path': files[-1]['target'], 'prompt_text': text, 'prompt_lang': language, 'text_lang': 'zh',
                   'speed_factor': 1, 'fragment_interval': .3, 'top_k': 15, 'top_p': 1, 'temperature': .7, 'text_split_method': 'cut5'}
        if version == 'v4':
            profile.update(sample_steps=16, max_chars_per_request=24)
        yaml = {'custom': {'bert_base_path': 'GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large',
                           'cnhuhbert_base_path': 'GPT_SoVITS/pretrained_models/chinese-hubert-base', 'device': 'cpu', 'is_half': False,
                           't2s_weights_path': files[0]['target'], 'vits_weights_path': files[1]['target'], 'version': version}}
        import yaml as yaml_module
        yaml_text = yaml_module.safe_dump(yaml, allow_unicode=True)
        if 'Moear/AzurLane' in source['sourceUrl']:
            yaml_text = next(r for r in self.legacy.values() if r['key'] == 'unicorn')['yaml'][yaml_path]
        return {'id': id_, 'key': key, 'game': row['game'], 'name': row['character'], 'source': source['sourceUrl'], 'version': version,
                'files': files, 'profiles': {key: profile}, 'yaml': {yaml_path: yaml_text},
                'dependencies': self.library.get('dependencies', {}).get(version, []), 'referenceAlternatives': alternatives}

    def cards(self, installed, jobs, request):
        records = {r.get('managerId') or next((i for i, recipe in self.legacy.items() if recipe['key'] == r['key']), ''): r for r in installed['models']}
        active = {j['roleId']: j for j in jobs if j['status'] in ('queued', 'running')}
        games = sorted(set(r['game'] for r in self.rows.values()))
        languages = sorted(set(l for r in self.rows.values() for l in r['languages']))
        result = []
        query = str(request.get('query', '')).strip().casefold()[:100]
        for id_, row in self.rows.items():
            if query and query not in (row['game'] + row['character']).casefold(): continue
            if request.get('game') and request['game'] != row['game']: continue
            if request.get('language') and request['language'] not in row['languages']: continue
            present = id_ in records
            if request.get('filter') == 'installed' and not present: continue
            if request.get('filter') == 'available' and present: continue
            result.append((not present, row['game'], row['character'], id_, row))
        result.sort(key=lambda v: v[:3])
        total = len(result); page = max(1, min(int(request.get('page', 1)), max(1, (total + 23) // 24)))
        cards = []
        for _, _, _, id_, row in result[(page-1)*24:page*24]:
            unavailable = ''; size = 0; version = ''
            sources = [s['sourceUrl'] for s in row.get('sources', [])]
            if id_ in self.legacy:
                sources.append(self.legacy[id_]['source'])
            try:
                recipe = self.recipe(id_, request.get('language'))
                version = recipe['version']
                unique = {}
                for f in recipe['files']:
                    src = f['source']; descriptor = src.get('archive', src)
                    known = next((info for record in installed['models'] for info in record.get('files', {}).values() if info['path'] == f['target']), None)
                    existing = self.paths.models/f['target']
                    if known and existing.is_file() and existing.stat().st_size == known['bytes']: continue
                    if src['type'] == 'builtin': continue
                    if src.get('ranged'): unique[f['target']] = src.get('bytes', 1_000_000)
                    else: unique[descriptor.get('sha256', f['target'])] = descriptor.get('bytes', src.get('max_bytes', 0))
                for dep in recipe.get('dependencies', []):
                    target = self.paths.models/dep['path']
                    if not target.is_file() or target.stat().st_size != dep['bytes']: unique[dep['sha256']] = dep['bytes']
                size = sum(unique.values())
            except ManagerError as error:
                unavailable = '' if row.get('customVoice') else str(error)
            cards.append({'id': id_, 'name': row['character'], 'game': row['game'], 'languages': row['languages'], 'versions': row['versions'],
                          'version': version, 'installed': id_ in records, 'voiceKey': records.get(id_, {}).get('key'), 'downloadBytes': size,
                          'unavailable': unavailable, 'jobId': active.get(id_, {}).get('id'), 'sources': list(dict.fromkeys(sources))})
        return {'items': cards, 'page': page, 'pages': max(1, (total+23)//24), 'total': total, 'catalogTotal': len(self.rows), 'games': games, 'languages': languages}

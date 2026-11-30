"""Zero-shot voices use shared official base weights and a local reference."""
import json
import re
import time
import uuid
from pathlib import Path
import yaml

from common import ManagerError,atomic_json,read_json,safe_path,sha256


def session_path(paths,id_):
    if not isinstance(id_,str) or not re.fullmatch(r'[0-9a-f]{32}',id_):raise ManagerError('克隆会话无效')
    return safe_path(paths.project,'.runtime/voice-clones/'+id_)


def recipe_for_session(paths,id_):
    folder=session_path(paths,id_)
    recipe=read_json(folder/'recipe.json')
    if not recipe:raise ManagerError('参考音频已清理，请重新录制或导入')
    return recipe


def enqueue_clone(manager,data):
    paths=manager.paths;id_=data.get('sessionId');folder=session_path(paths,id_)
    session=read_json(folder/'session.json',{})
    if session.get('status') not in ('uploaded','ready','failed'):raise ManagerError('请先完成参考音频录制或导入')
    name=str(data.get('name','我的声音')).strip()
    text=str(data.get('prompt','')).strip();language=data.get('language','zh')
    if not 1<=len(name)<=32 or len(text)<2 or len(text)>500:raise ManagerError('请填写声音名称和音频里实际说出的文字')
    if language not in ('zh','en','ja','ko','yue'):raise ManagerError('参考语言无效')
    filename=session.get('audioFile')
    if filename not in ('input.bin','reference.caf','reference.wav'):raise ManagerError('参考音频文件无效')
    reference=safe_path(folder,filename)
    if not reference.is_file() or reference.stat().st_size>12_000_000:raise ManagerError('参考音频文件不可用或过大')
    existing=read_json(folder/'recipe.json',{})
    key=existing.get('key') or 'custom_'+uuid.uuid4().hex[:20]
    role_id=key;ref_target=f'assets/custom-voices/{key}/reference.wav'
    base=read_json(paths.project/'configs/voice-clone-base.json')
    files=[{'kind':kind,'target':f['path'],'source':{'type':'url',**f}} for kind,f in zip(('gpt','sovits'),base['files'])]
    files.append({'kind':'reference','target':ref_target,'source':{'type':'builtin','path':str(reference.relative_to(paths.project)),'sha256':sha256(reference),'bytes':reference.stat().st_size,'normalize':True}})
    config_path=f'configs/{key}_tts_infer.yaml'
    config={'custom':{'bert_base_path':'GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large','cnhuhbert_base_path':'GPT_SoVITS/pretrained_models/chinese-hubert-base','device':'cpu','is_half':False,'t2s_weights_path':files[0]['target'],'vits_weights_path':files[1]['target'],'version':base['version']}}
    profile={'label':name+' · 快速克隆','config_yaml':config_path,'ref_audio_path':ref_target,'prompt_text':text,'prompt_lang':language,'text_lang':'zh','version':base['version'],'speed_factor':1,'fragment_interval':.25,'top_k':15,'top_p':1,'temperature':.7,'text_split_method':'cut5','max_chars_per_request':36}
    recipe={'id':role_id,'key':key,'name':name,'game':'我的声音','version':base['version'],'source':'本地参考音频 · 零样本克隆','customVoice':True,'files':files,'profiles':{key:profile},'yaml':{config_path:yaml.safe_dump(config)},'dependencies':[]}
    with paths.locked():
        state=paths.load()
        if any(j.get('cloneSession')==id_ and j['status'] in ('queued','running') for j in state['jobs']):raise ManagerError('这段参考音频正在处理，请等待当前任务完成')
        if any(r['key']==key for r in paths.installed()['models']):raise ManagerError('这段声音已经保存，请直接在声线中选择')
        atomic_json(folder/'recipe.json',recipe)
        job={'id':uuid.uuid4().hex,'roleId':role_id,'name':name,'kind':'clone','cloneSession':id_,'status':'queued','phase':'queued','message':'等待检查参考音频','downloaded_bytes':0,'createdAt':time.time(),'updatedAt':time.time()}
        state['jobs'].append(job);paths.save(state)
    manager.start_worker()
    return {'ok':True,'jobId':job['id'],'roleId':role_id}

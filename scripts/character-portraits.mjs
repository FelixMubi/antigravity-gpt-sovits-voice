import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { runtimeExecutable } from './platform.mjs';

export function createPortraitLibrary(project) {
  const config=JSON.parse(readFileSync(join(project,'configs/voices.json'),'utf8'));
  const recipes=JSON.parse(readFileSync(join(project,'configs/model-library.json'),'utf8')).legacy;
  const manifest=join(config.gpt_sovits_root,'assets/voice-companion-models.json');
  let stamp=-1,models=[];
  function voiceInfo(key) {
    try {const next=statSync(manifest).mtimeMs;if(next!==stamp){models=JSON.parse(readFileSync(manifest,'utf8')).models;stamp=next;}}catch{}
    const record=models.find(r=>r.voiceKeys?.includes(key)||r.key===key||key.startsWith(r.key+'_'));
    if(!record)return {character:config.voices[key]?.label||key,game:'',avatarId:'',modelId:''};
    const legacy=Object.values(recipes).find(r=>r.key===record.key);
    const game=record.game||legacy?.game||'我的声音';
    const modelId=record.managerId||legacy?.id||'role_'+createHash('sha256').update(game+'\0'+record.character).digest('hex').slice(0,20);
    return {character:record.character,game,avatarId:modelId,modelId};
  }
  function assets(ids) {
    return new Promise((resolve,reject)=>{
      const child=execFile(runtimeExecutable(config.gpt_sovits_runtime,'python'),[join(project,'manager/portraits.py'),'--project',project,'get'],{timeout:20000,maxBuffer:512000,encoding:'utf8',windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}},(error,stdout)=>{
        let result;try{result=JSON.parse(stdout);}catch{return reject(new Error('头像暂时不可用'));}
        if(error||result.error)reject(new Error(result.error||'头像读取失败'));else resolve(result);
      });child.stdin.end(JSON.stringify({ids}));
    });
  }
  return {voiceInfo,assets};
}

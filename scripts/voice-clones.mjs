import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync, rmSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { buildWindowsHelper, playAudio, runtimeExecutable, stopAudio, windowsHelper } from './platform.mjs';

export function createVoiceClones(project, manager, { onRecording = () => {} } = {}) {
  const config=JSON.parse(readFileSync(join(project,'configs/voices.json'),'utf8'));
  const root=join(project,'.runtime/voice-clones');mkdirSync(root,{recursive:true,mode:0o700});
  const read=(file,fallback={})=>{try{return JSON.parse(readFileSync(file,'utf8'));}catch{return fallback;}};
  const write=(file,data)=>{const tmp=file+'.'+process.pid+'.tmp';writeFileSync(tmp,JSON.stringify(data),{mode:0o600});renameSync(tmp,file);};
  let activeRecording='',timer,player,recordStarting=false,recorder;
  const path=id=>{if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw new Error('参考音频会话无效');return join(root,id);};
  const meta=id=>read(join(path(id),'session.json'));
  function jobs(){return read(join(project,'.runtime/model-manager/state.json'),{jobs:[]}).jobs;}
  function create(input={}){
    const id=randomUUID().replaceAll('-','');const folder=path(id);mkdirSync(folder,{mode:0o700});
    write(join(folder,'session.json'),{createdAt:Date.now(),status:'new',language:input.language||'zh',name:'我的声音'});return {id,folder};
  }
  function syncCapture(id){
    const folder=path(id),session=meta(id),capture=read(join(folder,'capture.json'));
    if(capture.status==='ready'){
      Object.assign(session,{status:'ready',audioFile:'reference.wav',transcript:capture.transcript||'',duration:capture.duration});write(join(folder,'session.json'),session);
    }else if(capture.status==='error'){
      Object.assign(session,{status:'failed',error:capture.message||'录音未完成，请重试'});write(join(folder,'session.json'),session);
    }
    if(activeRecording===id&&['ready','failed'].includes(session.status)){
      activeRecording='';clearInterval(timer);timer=null;onRecording(false);
      if(existsSync(join(folder,'cancel.flag')))rmSync(folder,{recursive:true,force:true});
    }
    return {...session,captureStatus:capture.status||session.status};
  }
  async function run(file,args,timeout=30000){
    return new Promise((resolve,reject)=>execFile(file,args,{timeout,maxBuffer:64000,windowsHide:true},(error)=>error?reject(new Error('本地音频组件未能完成操作，请重试或导入音频文件')):resolve()));
  }
  async function record(input){
    if(activeRecording||recordStarting||player)throw new Error('请先完成当前参考音频录制或试听');
    recordStarting=true;
    try {
    if (!existsSync(windowsHelper(project))) buildWindowsHelper(project);
    const {id,folder}=create(input);let session=meta(id);session.status='permissions';write(join(folder,'session.json'),session);
    activeRecording=id;onRecording(true);
    try {
      const args = ['--output-dir', folder, '--parent-pid', String(process.pid), '--locale', input.language === 'en' ? 'en-US' : input.language === 'ja' ? 'ja-JP' : 'zh-CN'];
      recorder = spawn(windowsHelper(project), ['record', ...args], { windowsHide: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => { recorder.once('spawn', resolve); recorder.once('error', reject); });
      recorder.once('close', () => {
        recorder = null;
        const capture = read(join(folder, 'capture.json'));
        if (!['ready', 'error'].includes(capture.status) && existsSync(folder)) {
          write(join(folder, 'capture.json'), { status: 'error', message: '录音组件已退出，请检查 Windows 麦克风权限' });
        }
        if (activeRecording === id) syncCapture(id);
      });
    }
    catch(error){activeRecording='';onRecording(false);throw error;}
    timer=setInterval(()=>{if(activeRecording)syncCapture(activeRecording);},300);timer.unref();
    return {ok:true,sessionId:id,status:'permissions'};
    } finally {recordStarting=false;}
  }
  function uploadBegin(input){
    if(!Number.isInteger(input.bytes)||input.bytes<44||input.bytes>12_000_000)throw new Error('请选择不超过 12 MB 的参考音频文件');
    const {id,folder}=create(input);const session={...meta(id),status:'uploading',expected:input.bytes,received:0,next:0,originalName:basename(String(input.filename||'audio')).slice(0,100),audioFile:'input.bin'};
    writeFileSync(join(folder,'input.bin'),Buffer.alloc(0),{mode:0o600});write(join(folder,'session.json'),session);
    return {ok:true,sessionId:id};
  }
  function uploadChunk(input){
    const folder=path(input.sessionId),session=meta(input.sessionId);
    if(session.status!=='uploading'||input.index!==session.next||typeof input.data!=='string'||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.data))throw new Error('音频上传顺序无效，请重新选择文件');
    const data=Buffer.from(input.data,'base64');
    if(!data.length||data.length>32768||session.received+data.length>session.expected)throw new Error('音频上传大小无效');
    appendFileSync(join(folder,'input.bin'),data);session.received+=data.length;session.next++;
    if(session.received===session.expected)session.status='uploaded';write(join(folder,'session.json'),session);
    return {ok:true,received:session.received,status:session.status};
  }
  function status(input){
    const id=input.sessionId;path(id);const job=jobs().filter(j=>j.cloneSession===id).at(-1);
    if(!existsSync(join(path(id),'session.json'))){if(job)return {ok:true,status:job.status,job,voiceKey:job.roleId};throw new Error('参考音频已清理，请重新录制或导入');}
    const session=syncCapture(id);return {ok:true,...session,job,voiceKey:job?.roleId};
  }
  async function play(input){
    if(activeRecording||recordStarting||player)throw new Error('请先完成当前参考音频录制或试听');
    const folder=path(input.sessionId);let file;
    if(input.generated){
      const job=jobs().filter(j=>j.cloneSession===input.sessionId&&j.status==='succeeded').at(-1);
      if(!job)throw new Error('测试声音尚未生成');file=join(project,'.runtime/model-manager/samples',job.id+'.wav');
    }else{
      const session=syncCapture(input.sessionId);if(!['uploaded','ready','failed'].includes(session.status))throw new Error('参考音频尚未准备好');
      file=join(folder,'preview.wav');await run(runtimeExecutable(config.gpt_sovits_runtime,'ffmpeg'),['-v','error','-y','-i',join(folder,session.audioFile),'-t','10','-ac','1','-ar','32000',file]);
    }
    try{stopAudio(player);}catch{}
    onRecording(true);
    try {
      await new Promise((resolve, reject) => {
        const current = playAudio(project, file);
        player = current;
        current.once('error', reject);
        current.once('close', code => {
          if (player === current) player = null;
          if (code === 0) resolve();
          else reject(new Error('音频播放失败，请检查 Windows 默认输出设备'));
        });
      });
    }
    finally{onRecording(false);}
    return {ok:true};
  }
  async function discard(input){
    const folder=path(input.sessionId);const job=jobs().filter(j=>j.cloneSession===input.sessionId&&['queued','running'].includes(j.status)).at(-1);
    if(job)await manager.call('cancel',{id:job.id});
    if(activeRecording===input.sessionId){writeFileSync(join(folder,'cancel.flag'),'cancel');return {ok:true,cancelling:true};}
    const current=job&&jobs().find(j=>j.id===job.id);
    if(!current||!['queued','running'].includes(current.status))rmSync(folder,{recursive:true,force:true});else writeFileSync(join(folder,'discard.flag'),'discard');
    return {ok:true};
  }
  async function call(operation,input={}){
    switch(operation){
      case 'record':return record(input);
      case 'record-stop':writeFileSync(join(path(input.sessionId),'stop.flag'),'stop');return {ok:true};
      case 'upload-begin':return uploadBegin(input);
      case 'upload-chunk':return uploadChunk(input);
      case 'status':return status(input);
      case 'save':syncCapture(input.sessionId);return manager.call('clone',input);
      case 'play':return play(input);
      case 'discard':return discard(input);
      default:throw new Error('未知的声音克隆操作');
    }
  }
  function close(){clearInterval(timer);if(activeRecording)writeFileSync(join(path(activeRecording),'cancel.flag'),'cancel');try{stopAudio(player);}catch{}onRecording(false);}
  // Abandoned drafts are local-only; discard them after a day.
  for(const id of readdirSync(root)){if(/^[0-9a-f]{32}$/.test(id)){const item=meta(id);if(item.createdAt&&Date.now()-item.createdAt>86400000&&!jobs().some(j=>j.cloneSession===id&&['queued','running'].includes(j.status)))rmSync(path(id),{recursive:true,force:true});}}
  return {call,close};
}

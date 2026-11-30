(() => {
  window.VoiceClonesPanel = { mount({ panel, api, selectVoice, changed = () => {} }) {
    panel.innerHTML = `<div class="vm-heading"><div><h2>我的声音</h2><p>录一小段自己的声音，保存后即可用于朗读。</p></div></div>
      <p class="vm-note">使用本机 GPT-SoVITS 快速克隆，音频保存在本地。准备 3–10 秒清晰、单人、无背景音乐的录音；效果取决于录音质量。</p>
      <div class="vc-source"><div><h3>录制参考音频</h3><p>可以自然地读：你好，这是我自己的声音。我想让语音伴侣以后用这个声音说话。</p><button type="button" id="vc-record" class="vm-primary">录制 8 秒</button><button type="button" id="vc-stop" hidden>结束录音</button></div>
        <div><h3>或导入现有音频</h3><label for="vc-file">WAV、MP3、M4A 等，不超过 12 MB</label><input id="vc-file" type="file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aac,.caf"></div></div>
      <div class="vc-status" id="vc-status" role="status" aria-live="polite">尚未录制或导入参考音频。</div><button type="button" id="vc-discard" hidden>丢弃这段录音／取消任务</button><div class="vm-error" id="vc-error" role="alert" hidden></div>
      <form id="vc-form" class="vc-form" hidden><label>声音名称<input id="vc-name" value="我的声音" maxlength="32" required></label><label>录音语言<select id="vc-language"><option value="zh">中文</option><option value="en">英语</option><option value="ja">日语</option><option value="ko">韩语</option><option value="yue">粤语</option></select></label>
        <label class="vc-transcript">录音里实际说出的文字<textarea id="vc-prompt" rows="3" maxlength="500" required placeholder="请逐字核对，填写这段音频中实际说出的内容"></textarea><span class="vm-note">录制时，设备支持的离线识别会帮助填写；请听原音并核对文字。</span></label>
        <div class="vc-actions"><button type="button" id="vc-reference">听参考音频</button><button type="submit" id="vc-save" class="vm-primary">验证并保存声线</button></div></form>
      <div class="vc-result" id="vc-result" hidden><p id="vc-result-text"></p><div class="vc-actions"><button type="button" id="vc-sample">听克隆效果</button><button type="button" id="vc-use" class="vm-primary">使用这个声音</button><button type="button" id="vc-another">再创建一个声音</button></div></div>
      <p class="vm-note">首次使用需要加载共用基础模型，会稍等一会儿。已保存的声音可在“模型管理 → 我的声音”中删除。</p>`;
    const $ = id => panel.querySelector('#vc-' + id);
    let sessionId = '', timer, working = false, processing = false, recording = false, lastTranscript = '', voiceKey = '';
    const error = e => { $('error').textContent = e.message || String(e); $('error').hidden = false; };
    function controls() { $('record').disabled = working || processing || !!sessionId; $('file').disabled = working || processing || !!sessionId; $('save').disabled = working || processing; $('reference').disabled = working || processing; $('stop').disabled = working; $('discard').hidden = !sessionId || !!voiceKey; $('discard').disabled = working; }
    async function action(work) { if (working) return; working = true; $('error').hidden = true; controls(); try { await work(); } catch (e) { error(e); } finally { working = false; controls(); } }
    function reset() { sessionId = ''; processing = recording = false; voiceKey = ''; lastTranscript = ''; clearTimeout(timer); $('form').hidden = $('result').hidden = true; $('stop').hidden = true; $('prompt').value = ''; $('file').value = ''; $('status').textContent = '尚未录制或导入参考音频。'; controls(); }
    function pollSoon() { clearTimeout(timer); timer = setTimeout(() => void poll(), 1000); }
    async function poll() {
      if (!sessionId) return;
      try {
        const s = await api('status', { sessionId }); const job = s.job;
        recording = ['permissions','recording'].includes(s.captureStatus); $('stop').hidden = !recording;
        if (s.transcript && s.transcript !== lastTranscript && !$('prompt').value) { $('prompt').value = s.transcript; lastTranscript = s.transcript; }
        if (job) {
          processing = ['queued','running'].includes(job.status);
          $('status').textContent = processing ? job.message : job.status === 'succeeded' ? '声音已保存，声线列表会自动更新。' : job.message;
          if (job.status === 'succeeded') {
            voiceKey = s.voiceKey; $('form').hidden = true; $('result').hidden = false; $('result-text').textContent = `“${$('name').value}”已就绪，先听听克隆效果吧。`; changed();
          } else if (!processing) { $('form').hidden = false; $('save').textContent = '重新验证并保存'; }
        } else if (s.status === 'ready' || s.status === 'uploaded') {
          $('form').hidden = false; $('status').textContent = s.duration ? `参考音频已录好 · ${Number(s.duration).toFixed(1)} 秒` : '参考音频已导入，请填写对应文字。';
        } else if (s.status === 'failed') { $('form').hidden = false; $('status').textContent = s.error || '录音未完成，请丢弃后重新录制。'; }
        else $('status').textContent = s.captureStatus === 'recording' ? '正在录制…8 秒后自动结束。' : '等待麦克风授权，请查看系统提示。';
        controls(); if (recording || processing) pollSoon();
      } catch (e) { error(e); if (recording || processing) pollSoon(); }
    }
    $('record').onclick = () => action(async () => { const s = await api('record', { language: $('language').value }); sessionId = s.sessionId; recording = true; $('status').textContent = '正在准备录音，请查看系统授权提示。'; $('stop').hidden = false; pollSoon(); });
    $('stop').onclick = () => action(async () => { await api('record-stop', { sessionId }); $('status').textContent = '正在保存录音…'; pollSoon(); });
    $('file').onchange = () => action(async () => {
      const file = $('file').files[0]; if (!file) return;
      if (file.size < 44 || file.size > 12_000_000) throw new Error('请选择不超过 12 MB 的音频文件');
      const s = await api('upload-begin', { bytes: file.size, filename: file.name }); sessionId = s.sessionId;
      const data = new Uint8Array(await file.arrayBuffer());
      for (let start = 0, index = 0; start < data.length; start += 32768, index++) {
        const chunk = data.subarray(start, start + 32768); let raw = ''; for (const value of chunk) raw += String.fromCharCode(value);
        await api('upload-chunk', { sessionId, index, data: btoa(raw) }); $('status').textContent = `正在导入音频 ${Math.min(100, Math.round((start + chunk.length) / data.length * 100))}%`;
      }
      await poll();
    });
    $('form').onsubmit = event => { event.preventDefault(); void action(async () => {
      const prompt = $('prompt').value.trim(); if (prompt.length < 2) throw new Error('请填写这段音频里实际说出的文字');
      await api('save', { sessionId, name: $('name').value.trim(), prompt, language: $('language').value }); processing = true; $('status').textContent = '已加入任务，正在检查参考音频并生成测试声音…'; pollSoon();
    }); };
    $('reference').onclick = () => action(() => api('play', { sessionId }));
    $('discard').onclick = () => action(async () => { await api('discard', { sessionId }); reset(); });
    $('sample').onclick = () => action(() => api('play', { sessionId, generated: true }));
    $('use').onclick = () => action(() => selectVoice(voiceKey));
    $('another').onclick = reset;
    window.addEventListener('pagehide', () => { clearTimeout(timer); if (recording && sessionId) void api('discard', { sessionId }).catch(() => {}); });
    return { refresh: () => { if (sessionId) void poll(); } };
  } };
})();

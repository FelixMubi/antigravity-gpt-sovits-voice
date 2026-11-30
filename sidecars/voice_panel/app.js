(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  function getCurrentConvId() {
    return window.sidecar?.conversationId || params.get('conversationId') || '';
  }

  async function apiGet(path) {
    const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await f(path, { method: 'GET' });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
    return result;
  }

  async function apiPost(path, body = {}) {
    const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await f(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    if (!res.ok || result?.ok === false) throw new Error(result.error || `HTTP ${res.status}`);
    return result;
  }

  let latestState = null;
  let draggingSpeed = false;
  let pollPromise = null;
  let actionError = '';
  let voiceSignature = '';
  let modelsPanel;
  let promptDirty = false;
  let promptSaving = false;
  let promptLoaded = false;
  let promptPreviewSequence = 0;
  let promptPreviewTimer;
  let performanceRowsSignature = '';
  let playbackModeSaving = false;
  let benchmarkStarting = false;
  let outputLanguageSaving = false;
  let replyModeSaving = false;
  const languageName = code => ({ auto: '自动识别', zh: '中文', ja: '日语', en: '英语', ko: '韩语', yue: '粤语', all_ja: '日语', all_zh: '中文' })[code] || '未标注';

  const secondsLabel = value => Number.isFinite(value) ? `${value.toFixed(2)} 秒` : '—';
  function renderPerformance(st) {
    const perf = st.runtime?.performance || {};
    const current = perf.current || {};
    const buffer = perf.buffer || {};
    const benchmark = perf.benchmark || {};
    const mode = st.playbackMode || 'adaptive';
    if (!playbackModeSaving) $('playbackModeSelect').value = mode;
    $('playbackModeHint').textContent = ({
      adaptive: '按实测速度调整：快模型少等一会儿，慢模型先备好本条回复。长回复分批缓冲。',
      realtime: '生成一段就播一段，开口更快；生成赶不上播放时仍会停顿。',
      buffered: '本条短回复生成完整后再播放。长回复最多缓冲约 60 秒后分批播放，开始前需要多等一会儿。',
    })[mode];
    $('perfSynth').textContent = secondsLabel(current.last ? current.last.synthMs / 1000 : null);
    $('perfAudio').textContent = secondsLabel(current.last?.audioSeconds);
    $('perfRatio').textContent = secondsLabel(current.rtf);
    $('perfLoad').textContent = secondsLabel(current.loadMs === null || current.loadMs === undefined ? null : current.loadMs / 1000);
    const badge = $('performanceBadge');
    badge.textContent = !current.measured ? '暂无实测' : !current.matchesSpeed ? `上次语速 ${current.speed}×` : current.rtf < .85 ? '生成快于播放' : current.rtf <= 1.15 ? '接近播放速度' : '生成慢于播放';
    badge.className = `badge ${current.measured && current.matchesSpeed && current.rtf < .85 ? 'active' : 'muted'}`;
    $('bufferStatus').textContent = buffer.total ? `${st.runtime.playbackPaused ? '已暂停 · ' : buffer.waiting ? '正在缓冲 · ' : ''}已备好 ${secondsLabel(buffer.seconds || 0)}声音` : '当前没有待播声音';
    $('bufferCount').textContent = buffer.total ? `已处理 ${buffer.generated || 0}/${buffer.total} 段${buffer.underruns ? ` · 补充缓冲 ${buffer.underruns} 次` : ''}` : '';
    const progress = $('bufferProgress');
    progress.max = buffer.whole ? Math.max(1, buffer.total || 0) : Math.max(1, buffer.targetSeconds || 1);
    progress.value = buffer.whole ? buffer.generated || 0 : buffer.total ? Math.min(progress.max, buffer.seconds || 0) : 0;
    progress.setAttribute('aria-valuetext', buffer.whole ? $('bufferCount').textContent || '没有待播声音' : `${secondsLabel(buffer.seconds || 0)}声音，缓冲目标 ${secondsLabel(buffer.targetSeconds || 0)}`);
    const measuring = benchmark.status === 'running';
    $('performanceActivity').textContent = measuring ? `正在静音测量 · 已等待 ${secondsLabel((benchmark.elapsedMs || 0) / 1000)}；可按“停止本段”或 Esc 取消。`
      : perf.synthesis ? `正在合成 · 已用 ${secondsLabel(perf.synthesis.elapsedMs / 1000)}。${buffer.reason || ''}`
      : benchmark.status === 'error' ? benchmark.message
      : buffer.total ? buffer.reason || '正在准备声音'
      : current.measured ? `已记录 ${current.count} 段 · 最近 24 段平均，不包含模型加载和 AI 生成文字的等待。${benchmark.status === 'done' ? '刚才的测量没有播放声音。' : ''}`
      : '尚未测量。试听、正常播报或静音测量后自动记录，不包含 AI 文字生成时间。';
    $('benchmarkVoiceBtn').disabled = benchmarkStarting || !st.enabled || measuring || st.runtime.referenceRecording || Boolean(buffer.total) || Boolean(perf.synthesis) || st.runtime.ttsStatus === 'starting';
    $('benchmarkVoiceBtn').textContent = measuring ? '正在测量…' : '测量当前声线（不播放）';
    $('playBufferNowBtn').classList.toggle('hidden', !buffer.canPlayNow);
    const rows = (perf.voices || st.voices.map(v => ({ voice: v.key, measured: false }))).map(value => ({ ...value, info: st.voices.find(v => v.key === value.voice) })).filter(value => value.info);
    rows.sort((a, b) => (a.rtf ?? Infinity) - (b.rtf ?? Infinity) || a.info.label.localeCompare(b.info.label, 'zh-CN'));
    const signature = JSON.stringify([st.voice, rows]);
    if (performanceRowsSignature === signature) return;
    performanceRowsSignature = signature;
    const body = $('performanceRows'); body.replaceChildren();
    for (const row of rows) {
      const tr = document.createElement('tr');
      const voice = document.createElement('td'); voice.textContent = row.info.character || row.info.label;
      const speed = document.createElement('small'); speed.textContent = row.measured ? `${row.speed}× 语速 · ${row.count} 段` : '尚未测量'; voice.append(speed);
      const ratio = document.createElement('td'); ratio.textContent = secondsLabel(row.rtf);
      const recent = document.createElement('td'); recent.textContent = row.last ? secondsLabel(row.last.synthMs / 1000) : '—';
      const duration = document.createElement('small'); duration.textContent = row.last ? `音频 ${secondsLabel(row.last.audioSeconds)}` : ''; recent.append(duration);
      const action = document.createElement('td'); const button = document.createElement('button'); button.type = 'button'; button.className = 'ghost-btn sm';
      button.textContent = row.voice === st.voice ? '当前' : '选用'; button.disabled = row.voice === st.voice;
      button.dataset.voice = row.voice; button.setAttribute('aria-label', `选用${row.info.character || row.info.label}`);
      action.append(button); tr.append(voice, ratio, recent, action); body.append(tr);
    }
  }

  function promptDraft() {
    return { voicePromptEnabled: $('voicePromptEnabled').checked, voicePrompt: $('voicePromptInput').value };
  }
  function updatePromptControls() {
    $('voicePromptCount').textContent = `${$('voicePromptInput').value.length} / ${latestState?.voicePromptLimit || 500} 字`;
    $('saveVoicePromptBtn').disabled = !promptLoaded || !promptDirty || promptSaving;
    for (const id of ['voicePromptEnabled', 'voicePromptInput', 'resetVoicePromptBtn']) $(id).disabled = !promptLoaded || promptSaving;
  }
  function renderPrompt(st) {
    if (!promptDirty && !promptSaving) {
      $('voicePromptEnabled').checked = st.voicePromptEnabled;
      $('voicePromptInput').value = st.voicePrompt;
      $('voicePromptInput').maxLength = st.voicePromptLimit;
      $('voicePromptPreview').textContent = st.voicePromptPreview;
      $('voicePromptStatus').textContent = st.voicePromptEnabled ? '已保存 · 新建会话时附加以上提示词' : '已保存 · 新建会话时使用原始开场文字';
      promptLoaded = true;
    }
    updatePromptControls();
  }
  function changePrompt() {
    promptDirty = true;
    $('voicePromptStatus').textContent = '尚未保存 · 新建会话仍使用已保存的设置';
    updatePromptControls();
    clearTimeout(promptPreviewTimer);
    const sequence = ++promptPreviewSequence;
    const draft = promptDraft();
    $('voicePromptPreview').textContent = '正在更新草稿预览…';
    promptPreviewTimer = setTimeout(async () => {
      try {
        const result = await apiPost('/api/voice-prompt-preview', draft);
        if (sequence === promptPreviewSequence && promptDirty) $('voicePromptPreview').textContent = result.preview;
      } catch (error) {
        if (sequence === promptPreviewSequence && promptDirty) $('voicePromptPreview').textContent = error.message;
      }
    }, 150);
  }
  const portraits = window.VoicePortraits?.connect({ load: ids => apiPost('/api/portraits', { ids }) });

  function showError(err) {
    actionError = err.message || String(err);
    $('noticeBox').textContent = actionError;
    $('noticeBox').classList.remove('hidden');
  }

  function onAction(element, event, handler) {
    element.addEventListener(event, async (e) => {
      actionError = '';
      try { await handler(e); } catch (err) { showError(err); }
    });
  }

  function render(st) {
    latestState = st;
    const rt = st.runtime || {};
    const currentVoice = st.voices.find(v => v.key === st.voice);
    portraits?.update($('currentCharacterAvatar'), currentVoice);
    $('currentCharacterName').textContent = currentVoice ? `当前声线 · ${currentVoice.character || currentVoice.label}` : '请选择声线';

    const toggleBtn = $('toggleServiceBtn');
    toggleBtn.disabled = !st.voices.length;
    if (st.enabled) {
      toggleBtn.textContent = '停止服务';
      toggleBtn.className = 'primary-btn danger';
    } else {
      toggleBtn.textContent = '开启服务';
      toggleBtn.className = 'primary-btn';
    }

    const statusSub = $('statusSub');
    if (rt.ttsStatus === 'error') {
      statusSub.textContent = `模型启动异常: ${rt.ttsError || '请检查配置'}`;
    } else if (!st.enabled) {
      statusSub.textContent = '后台待机中，不占用配音模型内存';
    } else if (rt.ttsStatus === 'starting') {
      statusSub.textContent = '正在后台加载并预热 GPT-SoVITS 模型…';
    } else if (rt.ttsStatus === 'ready') {
      statusSub.textContent = `模型已就绪 · 已绑定 ${st.boundConversations.length} 个会话`;
    } else {
      statusSub.textContent = '配音服务正在准备中…';
    }

    const banner = $('liveBanner');
    const liveText = $('liveText');
    const interruptBtn = $('interruptBtn');
    const playback = rt.playbackStatus || (rt.phase === 'speaking' ? 'playing' : 'idle');

    if (!st.enabled) {
      banner.className = 'live-banner idle';
      liveText.textContent = '服务未开启 · 所有会话保持安静纯文字对话';
      interruptBtn.classList.add('hidden');
    } else if (rt.referenceRecording) {
      banner.className = 'live-banner starting';
      liveText.textContent = '正在录制或试听参考音频 · 播报暂时暂停';
    } else if (playback === 'paused') {
      banner.className = 'live-banner idle';
      liveText.textContent = '播报已暂停 · AI 仍在输出文字，点击“继续播报”恢复';
    } else if (playback === 'buffering' && rt.ttsStatus !== 'starting') {
      banner.className = 'live-banner starting';
      liveText.textContent = rt.performance?.benchmark?.status === 'running' ? '正在静音测量声线速度，不会播放或发送消息' : rt.performance?.buffer?.waiting ? '正在积累语音缓冲…准备好后自动播放' : '正在生成下一段语音…可以暂停或停止本段';
    } else if (playback === 'playing') {
      banner.className = 'live-banner speaking';
      liveText.textContent = `正在播报：${rt.speakingText || '…'}`;
      interruptBtn.classList.remove('hidden');
    } else if (rt.ttsStatus === 'starting') {
      banner.className = 'live-banner starting';
      liveText.textContent = '正在唤醒本地 GPT-SoVITS 声线模型…';
      interruptBtn.classList.add('hidden');
    } else {
      banner.className = 'live-banner ready';
      liveText.textContent = st.boundConversations.length ? '就绪 · 已绑定会话的新回复将自动朗读' : '就绪 · 请在下方勾选要朗读回复的会话';
      interruptBtn.classList.add('hidden');
    }
    interruptBtn.classList.remove('hidden');
    interruptBtn.disabled = !st.enabled || playback === 'idle';
    $('pausePlaybackBtn').disabled = !st.enabled || rt.referenceRecording;
    $('pausePlaybackBtn').textContent = rt.playbackPaused ? '继续播报' : '暂停播报';

    const noticeBox = $('noticeBox');
    const notices = [];
    if (rt.ttsStatus === 'error' && rt.ttsError) notices.push(rt.ttsError);
    if (actionError) notices.push(actionError);
    if (rt.lastNotice) notices.push(rt.lastNotice);
    if (notices.length > 0) {
      noticeBox.textContent = notices.join(' ');
      noticeBox.classList.remove('hidden');
    } else {
      noticeBox.classList.add('hidden');
    }

    const curBox = $('currentConvBox');
    const curBadge = $('currentConvBadge');
    const curHint = $('currentConvHint');
    const bindCurBtn = $('bindCurrentBtn');

    if (!st.currentConvId) {
      curBox.className = 'current-conv-box';
      curBadge.className = 'badge muted';
      curBadge.textContent = '未检测到关联会话';
      curHint.textContent = '可在下方列表中勾选要朗读回复的会话';
      bindCurBtn.disabled = true;
      bindCurBtn.textContent = '绑定当前会话';
    } else if (st.currentConvBound) {
      curBox.className = 'current-conv-box is-bound';
      curBadge.className = 'badge active';
      curBadge.textContent = '✦ 当前会话已开启语音陪伴';
      curHint.textContent = '此会话的新回复将自动播报';
      bindCurBtn.disabled = false;
      bindCurBtn.textContent = '解除绑定';
    } else {
      curBox.className = 'current-conv-box';
      curBadge.className = 'badge';
      curBadge.textContent = '当前会话：纯文字安静模式';
      curHint.textContent = '点击绑定后，自动朗读此会话的新回复';
      bindCurBtn.disabled = false;
      bindCurBtn.textContent = '绑定当前会话';
    }

    $('boundCountLabel').textContent = `已绑定 ${st.boundConversations.length} 个`;

    const convList = $('convList');
    convList.innerHTML = '';
    for (const c of st.conversations || []) {
      const row = document.createElement('div');
      row.className = `conv-item${c.bound ? ' bound' : ''}`;

      const left = document.createElement('label');
      left.className = 'conv-left';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(c.bound);
      onAction(cb, 'change', async () => {
        await apiPost('/api/bind-conversation', { conversationId: c.id, bind: cb.checked });
        poll();
      });

      const title = document.createElement('span');
      title.className = 'conv-title';
      title.textContent = c.title;
      title.title = c.title;
      title.addEventListener('click', (e) => {
        if (window.sidecar?.ui?.toggleConversation) {
          e.preventDefault();
          window.sidecar.ui.toggleConversation(c.id);
        }
      });

      left.appendChild(cb);
      left.appendChild(title);
      row.appendChild(left);

      if (c.id === st.currentConvId) {
        const tag = document.createElement('span');
        tag.className = 'conv-tag';
        tag.textContent = '当前窗口';
        row.appendChild(tag);
      }

      convList.appendChild(row);
    }

    const voiceGrid = $('voiceGrid');
    const nextVoiceSignature = JSON.stringify([st.voice, st.voices]);
    if (nextVoiceSignature !== voiceSignature) {
    voiceSignature = nextVoiceSignature;
    voiceGrid.innerHTML = '';
    if (!st.voices.length) voiceGrid.textContent = '还没有角色，请到模型管理下载。';
    for (const v of st.voices || []) {
      const row = document.createElement('div'); row.className = 'vp-voice-row';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `voice-card${v.key === st.voice ? ' selected' : ''}`;
      const [shortTitle, shortDesc] = [v.label, v.version || v.arch];

      const nameEl = document.createElement('span');
      nameEl.className = 'voice-name';
      nameEl.textContent = shortTitle;

      const metaEl = document.createElement('span');
      metaEl.className = 'voice-meta';
      metaEl.textContent = `${shortDesc} · 参考${languageName(v.referenceLanguage || 'zh')}`;

      if (portraits) btn.appendChild(portraits.node(v));
      const words = document.createElement('span'); words.className = 'vp-voice-words'; words.append(nameEl, metaEl); btn.appendChild(words);
      onAction(btn, 'click', async () => {
        await apiPost('/api/update-settings', { voice: v.key });
        poll();
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'vp-remove-voice'; remove.textContent = '移除模型';
      remove.setAttribute('aria-label', `移除${v.character || v.label}模型`); remove.disabled = !v.modelId;
      onAction(remove, 'click', () => modelsPanel?.removeVoice(v));
      row.append(btn, remove); voiceGrid.appendChild(row);
    }
    }

    if (!draggingSpeed) {
      $('speedRange').value = String(st.speed || 0.88);
      $('speedVal').textContent = `${Number(st.speed || 0.88).toFixed(2)}x`;
    }
    if (!replyModeSaving) $('replyModeSelect').value = st.replyMode || 'full';
    $('replyModeHint').textContent = st.replyMode === 'conversation'
      ? '只播前 3 句、约 120 字，保留完整句子；结束时不追加固定提示。'
      : '完整播报全部可朗读正文，长回复也会读完；代码块、表格和网址继续跳过。';
    if (!outputLanguageSaving) $('outputLanguageSelect').value = st.outputLanguage || 'zh';
    const outputLanguage = st.outputLanguage || 'zh';
    const outputHint = outputLanguage === 'zh'
      ? '只朗读中文，英文、其他外语与复杂公式静默跳过。23.5%仍读作“百分之二十三点五”，常见数字和单位保留自然读法。'
      : outputLanguage === 'auto' ? '纯汉字的日文请手动选“日语”，避免识别成中文。参考日语时试听使用日语示例。' : '试听示例会跟随所选的朗读语言。';
    $('outputLanguageHint').textContent = `参考音频：${languageName(currentVoice?.referenceLanguage || 'zh')}；朗读语言：${outputLanguage === 'zh' ? '纯中文' : languageName(outputLanguage)}。${outputHint}`;
    renderPrompt(st);
    renderPerformance(st);
    if ($('testVoiceBtn').textContent !== '准备音频…') {
      $('testVoiceBtn').disabled = !st.enabled || rt.ttsStatus === 'starting';
    }
  }

  onAction($('toggleServiceBtn'), 'click', async () => {
    if (!latestState) return;
    $('toggleServiceBtn').disabled = true;
    try {
      await apiPost('/api/toggle-service', { enabled: !latestState.enabled });
      await poll();
    } finally {
      $('toggleServiceBtn').disabled = !latestState?.voices?.length;
    }
  });
  onAction($('playbackModeSelect'), 'change', async e => {
    playbackModeSaving = true; e.target.disabled = true;
    try { await apiPost('/api/update-settings', { playbackMode: e.target.value }); }
    finally { playbackModeSaving = false; e.target.disabled = false; await poll(); }
  });
  onAction($('outputLanguageSelect'), 'change', async e => {
    outputLanguageSaving = true; e.target.disabled = true;
    try { await apiPost('/api/update-settings', { outputLanguage: e.target.value }); }
    finally { outputLanguageSaving = false; e.target.disabled = false; await poll(); }
  });
  onAction($('benchmarkVoiceBtn'), 'click', async () => {
    benchmarkStarting = true; $('benchmarkVoiceBtn').disabled = true;
    try { await apiPost('/api/benchmark-voice'); }
    finally { benchmarkStarting = false; await poll(); }
  });
  onAction($('playBufferNowBtn'), 'click', async () => { await apiPost('/api/play-buffer-now'); await poll(); });
  onAction($('performanceRows'), 'click', async e => {
    const button = e.target.closest('button[data-voice]');
    if (!button || button.disabled) return;
    await apiPost('/api/update-settings', { voice: button.dataset.voice }); await poll();
  });

  onAction($('interruptBtn'), 'click', async () => {
    await apiPost('/api/interrupt', {});
    poll();
  });
  onAction($('pausePlaybackBtn'), 'click', async () => {
    await apiPost('/api/pause-playback', { paused: !latestState?.runtime?.playbackPaused });
    await poll();
  });
  $('voicePromptInput').addEventListener('input', changePrompt);
  $('voicePromptEnabled').addEventListener('change', changePrompt);
  onAction($('resetVoicePromptBtn'), 'click', () => {
    $('voicePromptInput').value = latestState.defaultVoicePrompt;
    $('voicePromptEnabled').checked = true;
    changePrompt();
  });
  onAction($('saveVoicePromptBtn'), 'click', async () => {
    const draft = promptDraft();
    promptSaving = true; updatePromptControls();
    $('voicePromptStatus').textContent = '正在保存…';
    try {
      await apiPost('/api/update-settings', draft);
      // Drain a poll started before the save while the editor is still locked.
      await pollPromise?.catch(() => {});
      promptDirty = false;
      ++promptPreviewSequence; clearTimeout(promptPreviewTimer);
    } catch (error) {
      $('voicePromptStatus').textContent = '保存失败 · 草稿已保留，请重试';
      throw error;
    } finally {
      promptSaving = false; updatePromptControls();
    }
    await poll();
  });
  onAction($('replyModeSelect'), 'change', async (event) => {
    replyModeSaving = true; event.target.disabled = true;
    try { await apiPost('/api/update-settings', { replyMode: event.target.value }); }
    finally { replyModeSaving = false; event.target.disabled = false; await poll(); }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || document.querySelector('dialog[open]') || !latestState?.enabled || latestState?.runtime?.playbackStatus === 'idle') return;
    event.preventDefault();
    apiPost('/api/interrupt').then(poll).catch(showError);
  });

  onAction($('bindCurrentBtn'), 'click', async () => {
    const curId = getCurrentConvId();
    if (!curId || !latestState) return;
    await apiPost('/api/bind-conversation', {
      conversationId: curId,
      bind: !latestState.currentConvBound,
    });
    poll();
  });

  onAction($('newVoiceSessionBtn'), 'click', async () => {
    const btn = $('newVoiceSessionBtn');
    btn.disabled = true;
    btn.textContent = '正在创建…';
    try {
      const res = await apiPost('/api/new-voice-session', {});
      await poll();
      if (res?.conversationId && window.sidecar?.ui?.toggleConversation) {
        window.sidecar.ui.toggleConversation(res.conversationId);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '✦ 新建专属语音会话';
    }
  });

  onAction($('testVoiceBtn'), 'click', async () => {
    const btn = $('testVoiceBtn');
    btn.disabled = true;
    btn.textContent = '准备音频…';
    try {
      await apiPost('/api/test-voice', {});
      await poll();
    } finally {
      btn.disabled = !latestState?.enabled || latestState?.runtime?.ttsStatus === 'starting';
      btn.textContent = '试听当前声线';
    }
  });

  $('speedRange').addEventListener('input', (e) => {
    draggingSpeed = true;
    $('speedVal').textContent = `${Number(e.target.value).toFixed(2)}x`;
  });

  onAction($('speedRange'), 'change', async (e) => {
    draggingSpeed = false;
    await apiPost('/api/update-settings', { speed: Number(e.target.value) });
    poll();
  });

  async function poll() {
    if (pollPromise) return pollPromise;
    pollPromise = (async () => {
      try {
        const cur = encodeURIComponent(getCurrentConvId());
        const st = await apiGet(`/api/state?currentConv=${cur}`);
        render(st);
      } catch (err) {
        $('statusSub').textContent = `面板连接失败: ${err.message}`;
      }
    })();
    try { await pollPromise; } finally { pollPromise = null; }
  }

  poll();
  setInterval(poll, 700);
  modelsPanel = window.VoiceModelsPanel?.mount({
    container: document.querySelector('.container'), settings: $('voice-settings-content'),
    api: (name, input) => apiPost(`/api/models-${name}`, input),
    portraits,
    clonesApi: (name, input) => apiPost(`/api/clones-${name}`, input),
    selectVoice: async voice => { await apiPost('/api/update-settings', { voice }); await poll(); },
    consumer: 'Antigravity', onError: showError, onChanged: poll,
    suspendService: async () => {
      await poll(); const wasEnabled = latestState.enabled;
      const paused = latestState.runtime.playbackPaused;
      if (wasEnabled) { await apiPost('/api/toggle-service', { enabled: false }); await poll(); }
      return async () => { if (wasEnabled) { await apiPost('/api/toggle-service', { enabled: true }); if (paused) await apiPost('/api/pause-playback', { paused: true }); await poll(); } };
    },
  });
})();

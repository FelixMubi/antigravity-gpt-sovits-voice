/* Host-authenticated local model library for Antigravity. */
(() => {
  const el = (tag, text, className) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; };
  const bytes = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1000)} KB`;
  const button = (text, handler, className = '') => { const b = el('button', text, className); b.type = 'button'; b.onclick = handler; return b; };
  const busyJob = job => ['queued', 'running'].includes(job.status);
  const statuses = { queued: '等待下载', running: '进行中', succeeded: '已完成', failed: '未完成', cancelled: '已取消' };

  class ModelPages {
    constructor(fetch, changed, loading = () => {}) { Object.assign(this, { fetch, changed, loading }); this.pages = new Map(); this.filters = {}; this.generation = 0; this.busy = false; this.info = null; }
    range() { return [...this.pages.keys()].sort((a, b) => a - b); }
    async run(kind, numbers, generation = this.generation) {
      this.busy = true; this.loading(true);
      try {
        const results = await Promise.all(numbers.map(page => this.fetch({ ...this.filters, page })));
        if (generation !== this.generation) return;
        if (kind === 'jump' || kind === 'refresh') this.pages.clear();
        for (const result of results) { this.info = result; this.pages.set(result.page, result); }
        while (this.pages.size > 3) this.pages.delete(kind === 'prepend' ? this.range().at(-1) : this.range()[0]);
        this.changed({ kind, pages: this.range().map(n => this.pages.get(n)), info: this.info });
      } catch (error) { if (generation === this.generation) throw error; }
      finally { if (generation === this.generation) { this.busy = false; this.loading(false); } }
    }
    jump(page = 1, filters = this.filters) { this.filters = { ...filters }; return this.run('jump', [page], ++this.generation); }
    more(direction = 'next') {
      if (this.busy || !this.info) return Promise.resolve();
      const range = this.range(), page = direction === 'next' ? range.at(-1) + 1 : range[0] - 1;
      if (page < 1 || page > this.info.pages) return Promise.resolve();
      return this.run(direction === 'next' ? 'append' : 'prepend', [page]);
    }
    refresh() { return this.busy || !this.info ? Promise.resolve() : this.run('refresh', this.range()); }
    close() { this.generation++; }
  }
  window.VoiceModelPages = ModelPages;

  window.VoiceModelsPanel = { mount({ container, settings, api, selectVoice, portraits, clonesApi, consumer, suspendService, onChanged, onError, ready = Promise.resolve() }) {
    const nav = el('nav', null, 'vm-tabs'); nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', '语音伴侣功能');
    const voiceTab = button('语音设置', () => show(false)); const modelsTab = button('模型管理', () => show(true));
    const clonesTab = button('我的声音', () => show('clones')); clonesTab.id = 'vm-clones-tab';
    const clonesPanel = el('section', null, 'vm-panel vc-panel'); clonesPanel.id = 'vm-clones-panel'; clonesPanel.hidden = true;
    clonesPanel.setAttribute('role', 'tabpanel'); clonesPanel.setAttribute('aria-labelledby', clonesTab.id);
    voiceTab.id = 'vm-voice-tab'; modelsTab.id = 'vm-model-tab';
    const panel = el('section', null, 'vm-panel'); panel.id = 'vm-panel'; panel.hidden = true;
    panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', modelsTab.id);
    settings.id ||= 'vm-voice-panel'; settings.setAttribute('role', 'tabpanel'); settings.setAttribute('aria-labelledby', voiceTab.id);
    for (const [tab, id] of [[voiceTab, settings.id], [modelsTab, panel.id], ...(clonesApi ? [[clonesTab, clonesPanel.id]] : [])]) { tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', id); nav.append(tab); }
    container.insertBefore(nav, settings); settings.after(panel);
    if (clonesApi) panel.after(clonesPanel);
    panel.innerHTML = `<div class="vm-heading"><div><h2>我的声音库</h2><p>选择喜欢的角色，下载后即可使用。</p></div><button type="button" id="vm-refresh">刷新</button></div>
      <div class="vm-summary" id="vm-summary">正在读取模型目录…</div>
      <div class="vm-error" id="vm-error" role="alert" hidden></div>
      <div id="vm-announcement" class="vm-sr" role="status" aria-live="polite"></div>
      <div class="vm-toolbar"><label class="vm-search">搜索角色或游戏<input id="vm-search" type="search" placeholder="输入角色名或游戏名" autocomplete="off"></label>
        <label>游戏<select id="vm-game"><option value="">全部游戏</option><option selected>崩坏：星穹铁道</option></select></label>
        <label>参考语言<select id="vm-language"><option value="">优先中文</option></select></label>
        <label>安装状态<select id="vm-filter"><option value="">全部角色</option><option value="installed">已安装</option><option value="available">未安装</option></select></label></div>
      <p class="vm-note">头像随插件缓存，声音模型由你选择下载。第三方模型、参考音频与头像仅供非商业学习交流，严禁商用。使用与转载须遵守原作者许可并注明来源。</p>
      <div id="vm-selection" class="vm-selection" hidden><span id="vm-selection-count"></span><div><button type="button" id="vm-clear">清空选择</button><button type="button" class="vm-primary" id="vm-download-selected">下载所选</button></div></div>
      <div id="vm-jobs" class="vm-jobs" aria-label="下载任务"></div>
      <div class="vm-results-head"><span id="vm-result-count"></span><span class="vm-muted">安装前先试音，失败保留原有配置</span></div>
      <div id="vm-jump-anchor" class="vm-sentinel" aria-hidden="true"></div><nav class="vm-pagination" id="vm-pagination" aria-label="模型列表分页"><div><button type="button" id="vm-first">首页</button><button type="button" id="vm-prev">上一页</button><span id="vm-page" aria-live="polite"></span><button type="button" id="vm-next">下一页</button><button type="button" id="vm-last">末页</button></div><label><input type="checkbox" id="vm-auto" checked>滚动加载</label></nav>
      <div id="vm-before" class="vm-sentinel" aria-hidden="true"></div><div id="vm-grid" class="vm-grid" aria-label="角色模型"></div><div id="vm-after" class="vm-sentinel" aria-hidden="true"></div>
      <div class="vm-load-row"><span id="vm-load-status" role="status"></span><button type="button" id="vm-load-more">加载更多</button></div>
      <div class="vm-cache"><span id="vm-cache-size"></span><button type="button" id="vm-clean">清理下载缓存</button></div>
      <p class="vm-note">模型保存在本机。删除正在使用的角色前，请先暂停语音服务；通用基础模型和内置参考素材会保留，方便重新下载。</p>`;
    const $ = id => panel.querySelector(`#vm-${id}`);
    let visible = false, currentTab = false, data = null, pending = false, timer, gridSignature = '', jobsSignature = '', lastAnnouncement = '';
    let scrollAfterJump = false, autoFailed = false, direction = 'down', lastY = window.scrollY, scrollFrame;
    const selected = new Set(); let soundUrl = ''; let audio; let dialog;
    function fail(error) { $('error').textContent = error.message || String(error); $('error').hidden = false; if (!visible) onError?.(error); }
    function announce(text) { if (text !== lastAnnouncement) { $('announcement').textContent = text; lastAnnouncement = text; } }
    function show(models) {
      currentTab = models; visible = models === true; settings.hidden = models !== false; panel.hidden = !visible; clonesPanel.hidden = models !== 'clones';
      for (const [tab, active] of [[voiceTab, models === false], [modelsTab, visible], [clonesTab, models === 'clones']]) { tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1; }
      if (visible) void ready.then(() => data ? load() : jump(1)).catch(fail);
    }
    nav.addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const values = clonesApi ? [false, true, 'clones'] : [false, true]; const index = event.key === 'Home' ? 0 : event.key === 'End' ? values.length - 1 : (values.indexOf(currentTab) + (event.key === 'ArrowRight' ? 1 : values.length - 1)) % values.length; show(values[index]); nav.children[index].focus(); });
    function request() { return { query: $('search').value, game: $('game').value, language: $('language').value, filter: $('filter').value }; }
    function options(select, values, first) {
      if (JSON.stringify([...select.options].slice(1).map(o => o.value)) === JSON.stringify(values)) return;
      const previous = select.value; const initial = el('option', first); initial.value = '';
      select.replaceChildren(initial, ...values.map(value => { const option = el('option', value); option.value = value; return option; }));
      select.value = values.includes(previous) ? previous : '';
    }
    function preserveFocus(root, render) {
      const active = root.contains(document.activeElement) ? document.activeElement.dataset.focus : '';
      render(); if (active) root.querySelector(`[data-focus="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
    }
    const pages = new ModelPages(input => api('list', input), ({ kind, pages: loaded, info }) => {
      data = info;
      options($('game'), info.games, '全部游戏'); options($('language'), info.languages, '优先中文');
      $('summary').textContent = `${info.installedCount} 个角色 · ${info.voiceCount} 种声线 · 已用 ${bytes(info.installedBytes)}`;
      $('result-count').textContent = `找到 ${info.total} 个角色`;
      $('cache-size').textContent = `下载缓存 ${bytes(info.cacheBytes)}，重试时可继续使用`;
      $('clean').disabled = info.jobs.some(busyJob) || !info.cacheBytes;
      for (const page of loaded) for (const item of page.items) if (item.installed) selected.delete(item.id);
      renderSelection(); renderGrid(kind); renderJobs(); updatePager();
      if (kind === 'jump' && scrollAfterJump) { $('jump-anchor').scrollIntoView({ block: 'start' }); lastY = window.scrollY; scrollAfterJump = false; }
    }, busy => { $('grid').setAttribute('aria-busy', String(busy)); updatePager(); });
    function updatePager() {
      const range = pages.range(), first = range[0] || 1, last = range.at(-1) || 1;
      const locked = pages.busy || pending;
      $('page').textContent = data ? `${first === last ? first : first + '–' + last} / ${data.pages} 页` : '正在读取…';
      $('first').disabled = $('last').disabled = locked || !data?.total;
      $('prev').disabled = locked || first <= 1; $('next').disabled = locked || !data || last >= data.pages;
      $('load-more').disabled = locked || !data || last >= data.pages;
      $('load-more').textContent = pages.busy ? '正在加载…' : autoFailed ? '重试加载' : '加载更多';
      $('load-status').textContent = pages.busy ? '正在读取本地模型目录…' : autoFailed ? '加载未完成，可点击重试' : !data ? '' : last >= data.pages ? '已到最后一页' : '继续向下滚动，自动加载下一页';
    }
    async function load() { try { await pages.refresh(); } catch (error) { fail(error); } }
    async function jump(page = 1, scroll = false) {
      scrollAfterJump = scroll; autoFailed = false; direction = 'down'; $('error').hidden = true;
      try { await pages.jump(page, request()); } catch (error) { fail(error); }
    }
    async function more(way = 'next') {
      autoFailed = false;
      try { await pages.more(way); }
      catch (error) { autoFailed = true; fail(error); updatePager(); }
    }
    function maybeAuto() {
      if (!visible || document.hidden || !data || pages.busy || pending || dialog?.open || autoFailed || !$('auto').checked) return;
      const range = pages.range();
      const marker = $(direction === 'up' ? 'before' : 'after').getBoundingClientRect();
      if (marker.bottom >= -400 && marker.top <= window.innerHeight + 400) {
        if (direction === 'up' && range[0] > 1) void more('previous');
        else if (direction === 'down' && range.at(-1) < data.pages) void more();
      }
    }
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(maybeAuto, { rootMargin: '400px' }) : null;
    observer?.observe($('before')); observer?.observe($('after'));
    const onScroll = () => {
      const nextY = window.scrollY; if (nextY !== lastY) direction = nextY < lastY ? 'up' : 'down'; lastY = nextY;
      if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = null; maybeAuto(); });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    async function action(work) {
      if (pending) return; pending = true; $('error').hidden = true;
      try { await work(); gridSignature = ''; await load(); }
      catch (error) { fail(error); }
      finally { pending = false; renderSelection(); updatePager(); }
    }
    function renderSelection() {
      $('selection').hidden = !selected.size; $('selection-count').textContent = `已选 ${selected.size} 个角色`;
      $('download-selected').disabled = pending || !selected.size;
    }
    function renderCard(item) {
          const card = el('article', null, 'vm-card'); card.dataset.modelId = item.id; const top = el('div', null, 'vm-card-top');
          const title = el('h3', item.name); const head = el('div', null, 'vm-character'); const words = el('div'); words.append(title, el('p', item.game, 'vm-game')); if (portraits) head.append(portraits.node(item)); head.append(words); top.append(head);
          if (!item.installed && !item.unavailable && !item.jobId) {
            const label = el('label', null, 'vm-check'); const check = el('input'); check.type = 'checkbox'; check.checked = selected.has(item.id); check.dataset.focus = `check-${item.id}`; check.setAttribute('aria-label', `选择${item.name}`);
            check.onchange = () => { if (check.checked) { if (selected.size >= 24) { check.checked = false; fail(new Error('每批最多选择 24 个角色')); return; } selected.add(item.id); } else selected.delete(item.id); renderSelection(); };
            label.append(check); top.append(label);
          } else top.append(el('span', item.installed ? '已安装' : item.jobId ? '任务中' : '待接入', `vm-badge${item.installed ? ' installed' : ''}`));
          const badges = el('div', null, 'vm-meta'); badges.append(el('span', item.version || item.versions.join(' / ')), el('span', item.languages.join(' / ')));
          const note = el('p', item.unavailable || (item.installed ? '已加入角色声线列表' : `预计下载 ${bytes(item.downloadBytes)} · 共用文件自动复用`), 'vm-card-note');
          const actions = el('div', null, 'vm-card-actions');
          const sourcePages = new Set((item.sources || []).map(source => {
            try {
              const url = new URL(source);
              if (url.protocol !== 'https:') return '';
              const parts = url.pathname.split('/');
              if (url.hostname === 'huggingface.co') url.pathname = parts.slice(0, 3).join('/');
              if (url.hostname === 'modelscope.cn') url.pathname = parts.slice(0, 4).join('/');
              return url.href;
            } catch { return ''; }
          }).filter(Boolean));
          for (const source of sourcePages) {
            const link = el('a', '模型来源'); link.href = source; link.target = '_blank'; link.rel = 'noopener noreferrer';
            link.title = source; actions.append(link);
          }
          if (item.installed) {
            const use = button('使用声线', () => action(async () => { await selectVoice(item.voiceKey); show(false); })); use.dataset.focus = `use-${item.id}`;
            const remove = button('删除', () => action(() => confirmDelete(item)), 'vm-danger-text'); remove.dataset.focus = `delete-${item.id}`; actions.append(use, remove);
          } else {
            const download = button(item.jobId ? '已加入任务' : '下载', () => action(async () => { await api('download', { id: item.id, language: $('language').value || undefined }); announce(`${item.name}已加入下载任务`); }), 'vm-primary');
            download.dataset.focus = `download-${item.id}`; download.disabled = !!item.unavailable || !!item.jobId; actions.append(download);
          }
          card.append(top, badges, note, actions); return card;
    }
    function renderGrid(kind) {
      const loaded = pages.range().map(n => pages.pages.get(n));
      const signature = JSON.stringify(loaded.map(p => [p.page, p.items]));
      if (signature === gridSignature) return;
      const force = !gridSignature || kind === 'jump'; gridSignature = signature;
      const grid = $('grid');
      const anchor = [...grid.querySelectorAll('.vm-card')].find(n => { const box = n.getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight; });
      const anchorId = anchor?.dataset.modelId, anchorTop = anchor?.getBoundingClientRect().top;
      preserveFocus(grid, () => {
        for (const child of [...grid.children]) if (!child.dataset.page || !loaded.some(p => String(p.page) === child.dataset.page)) child.remove();
        loaded.forEach((page, index) => {
          let group = [...grid.children].find(n => n.dataset.page === String(page.page));
          if (!group) { group = el('div', null, 'vm-page-group'); group.dataset.page = String(page.page); group.setAttribute('aria-label', `第 ${page.page} 页模型`); }
          const key = JSON.stringify(page.items);
          if (force || group._items !== key) { group.replaceChildren(...page.items.map(renderCard)); group._items = key; }
          if (grid.children[index] !== group) grid.insertBefore(group, grid.children[index] || null);
        });
        if (!loaded.some(p => p.items.length)) grid.append(el('p', '没有找到匹配的角色，请调整搜索或筛选条件。', 'vm-empty'));
      });
      if (anchorId && kind !== 'jump') {
        const next = grid.querySelector(`[data-model-id="${CSS.escape(anchorId)}"]`);
        if (next) { const delta = next.getBoundingClientRect().top - anchorTop; if (Math.abs(delta) > 1) { window.scrollBy(0, delta); lastY = window.scrollY; } }
      }
    }
    function renderJobs() {
      const active = data.jobs.filter(busyJob); const recent = data.jobs.filter(j => !busyJob(j)).slice(0, 3); const jobs = [...active, ...recent];
      const signature = JSON.stringify(jobs); if (signature === jobsSignature) return; jobsSignature = signature;
      preserveFocus($('jobs'), () => {
        $('jobs').replaceChildren(); if (!jobs.length) return;
        $('jobs').append(el('h3', active.length ? `下载任务 · ${active.length} 个待完成` : '最近任务'));
        for (const job of jobs) {
          const row = el('div', null, 'vm-job'); const info = el('div', null, 'vm-job-info');
          info.append(el('strong', job.name), el('span', `${statuses[job.status]} · ${job.message}`, 'vm-job-message'));
          if (job.status === 'running') {
            const progress = el('progress'); progress.setAttribute('aria-label', `${job.name}下载进度`);
            if (job.total_bytes && job.phase === 'downloading') { progress.max = job.total_bytes; progress.value = job.downloaded_bytes; }
            info.append(progress); if (job.downloaded_bytes) info.append(el('span', `已读取 ${bytes(job.downloaded_bytes)}`, 'vm-muted'));
          }
          const actions = el('div', null, 'vm-job-actions');
          const control = busyJob(job) ? button('取消', () => action(() => api('cancel', { id: job.id }))) : job.status === 'succeeded' && job.sampleReady ? button('听测试声音', () => action(async () => {
            const sample = await api('sample', { id: job.id }); audio?.pause(); if (soundUrl) URL.revokeObjectURL(soundUrl);
            const raw = Uint8Array.from(atob(sample.audio), c => c.charCodeAt(0)); soundUrl = URL.createObjectURL(new Blob([raw], { type: sample.type }));
            audio = new Audio(soundUrl); await audio.play();
          })) : button('重试', () => action(() => api('retry', { id: job.id })));
          control.dataset.focus = `job-${job.id}`; actions.append(control); row.append(info, actions); $('jobs').append(row);
        }
      });
      announce(active.length ? `${active.length} 个模型任务正在处理` : recent[0] ? `${recent[0].name}：${recent[0].message}` : '');
    }
    async function confirmDelete(item) {
      await ready;
      if (!item.id) throw new Error('这个声线未登记模型文件，请在模型管理中检查');
      const plan = await api('delete-preview', { id: item.id });
      dialog?.remove(); dialog = el('dialog', null, 'vm-dialog'); dialog.setAttribute('aria-labelledby', 'vm-delete-title');
      const ownUse = plan.inUseBy?.includes(consumer); const otherUsers = (plan.inUseBy || []).filter(name => name !== consumer);
      const heading = el('h2', `移除${plan.name}模型？`); heading.id = 'vm-delete-title';
      const description = el('p', `将移除 ${plan.voiceKeys.length} 种声线，释放约 ${bytes(plan.freedBytes)}。${item.game === '我的声音' ? '个人参考音频和测试声音会一并删除。' : '之后可以重新下载。'}`);
      const shared = el('p', plan.retained.length ? `保留 ${bytes(plan.retainedBytes)} 共用文件，其他角色仍然可以使用。` : '通用基础模型和内置参考素材会保留。', 'vm-note');
      const usage = el('p', otherUsers.length ? `请先停止 ${otherUsers.join('、')} 的语音服务，再点击重新检查。` : ownUse ? '确认后会先停止本应用的语音服务，再移除模型。完成后可选择其他角色重新开启。' : '', 'vm-note');
      const details = el('details'); details.append(el('summary', '查看将删除的文件')); const files = el('ul'); for (const file of plan.files) files.append(el('li', file.path)); details.append(files);
      const issue = el('p', '', 'vm-error'); issue.hidden = true; issue.setAttribute('role', 'alert');
      const controls = el('div', null, 'vm-dialog-actions'); const cancel = button('保留模型', () => dialog.close()); cancel.autofocus = true;
      const recheck = button('重新检查', async () => { try { await confirmDelete(item); } catch (error) { issue.textContent = error.message; issue.hidden = false; } });
      const remove = button(ownUse ? '停止语音并移除' : '确认移除', async () => {
        remove.disabled = cancel.disabled = recheck.disabled = true; issue.hidden = true;
        let restore;
        try {
          const latest = await api('delete-preview', { id: item.id });
          if (latest.confirmation !== plan.confirmation) throw new Error('模型列表已变化，请重新检查后确认');
          const other = (latest.inUseBy || []).filter(name => name !== consumer);
          if (other.length) throw new Error(`请先停止 ${other.join('、')} 的语音服务`);
          if (latest.inUseBy?.includes(consumer)) {
            if (!suspendService) throw new Error('请先停止本应用的语音服务');
            restore = await suspendService();
          }
          await api('delete', { id: item.id, confirmation: plan.confirmation }); restore = null;
          dialog.close(); announce(`${plan.name}模型已移除`); gridSignature = ''; await onChanged?.();
          if (data) await jump(pages.range()[0] || 1);
        } catch (error) {
          if (restore) { try { await restore(); } catch { error = new Error(error.message + '；语音服务未能恢复，请手动开启'); } }
          issue.textContent = error.message; issue.hidden = false;
        } finally { remove.disabled = otherUsers.length > 0; cancel.disabled = recheck.disabled = false; }
      }, 'vm-danger');
      remove.disabled = otherUsers.length > 0;
      controls.append(cancel, recheck, remove); dialog.append(heading, description, shared, usage, details, issue, controls); document.body.append(dialog); dialog.showModal();
    }
    async function removeVoice(voice) {
      try { await confirmDelete({ id: voice.modelId, name: voice.character || voice.label, game: voice.game }); }
      catch (error) { fail(error); }
    }
    $('refresh').onclick = () => { $('error').hidden = true; void (data ? load() : jump(1)); };
    let debounce;
    $('search').oninput = () => { clearTimeout(debounce); debounce = setTimeout(() => { void jump(1); }, 250); };
    for (const id of ['game', 'language', 'filter']) $(id).onchange = () => { if (id === 'language') { selected.clear(); gridSignature = ''; } void jump(1); };
    $('first').onclick = () => void jump(1, true); $('last').onclick = () => void jump(data.pages, true);
    $('prev').onclick = () => void jump(pages.range()[0] - 1, true); $('next').onclick = () => void jump(pages.range().at(-1) + 1, true);
    $('load-more').onclick = () => void more(); $('auto').onchange = () => { autoFailed = false; maybeAuto(); };
    $('clear').onclick = () => { selected.clear(); gridSignature = ''; renderGrid(); renderSelection(); };
    $('download-selected').onclick = () => action(async () => { await api('download', { ids: [...selected], language: $('language').value || undefined }); selected.clear(); announce('所选角色已加入下载任务'); });
    $('clean').onclick = () => action(() => api('clean-cache'));
    timer = setInterval(() => { if (visible && !document.hidden && !pending && !pages.busy && !dialog?.open) void load(); }, 2500);
    window.addEventListener('pagehide', () => { clearInterval(timer); clearTimeout(debounce); pages.close(); observer?.disconnect(); window.removeEventListener('scroll', onScroll); cancelAnimationFrame(scrollFrame); audio?.pause(); if (soundUrl) URL.revokeObjectURL(soundUrl); });
    if (clonesApi) window.VoiceClonesPanel?.mount({ panel: clonesPanel, api: (name, input) => ready.then(() => clonesApi(name, input)), changed: () => { gridSignature = ''; }, selectVoice: async key => { await selectVoice(key); show(false); } });
    const initial = new URLSearchParams(location.search).get('tab'); show(initial === 'models' ? true : initial === 'clones' && clonesApi ? 'clones' : false);
    return { open: () => show(true), refresh: load, removeVoice };
  } };
})();

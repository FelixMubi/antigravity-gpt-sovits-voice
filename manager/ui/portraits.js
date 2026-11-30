/* A shared local thumbnail cache. No remote image URLs enter the page. */
(() => {
  window.VoicePortraits = { connect({ load }) {
    const cache = new Map(), waiting = new Set(), missing = new Set(), watched = new Map();
    let scheduled, running = false, closed = false;
    const allowed = value => typeof value === 'string' && value.length < 12000 && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(value);
    function paint(node, id) {
      if (node.dataset.portrait !== id) return;
      const source = cache.get(id);
      if (!source || node.querySelector('img')) return;
      const img = document.createElement('img'); img.width = img.height = 96; img.alt = node.dataset.name + '头像';
      img.decoding = 'async'; img.loading = 'lazy';
      img.onload = () => { if (node.dataset.portrait === id) node.classList.add('has-image'); };
      img.onerror = () => { img.remove(); node.classList.remove('has-image'); };
      img.src = source; node.append(img);
    }
    function queue(id, node) {
      if (!id || missing.has(id)) return;
      if (cache.has(id)) { paint(node, id); return; }
      if (!watched.has(id)) watched.set(id, new Set()); watched.get(id).add(node);
      waiting.add(id); schedule(20);
    }
    function schedule(delay) { if (!scheduled && !closed) scheduled = setTimeout(() => { scheduled = null; void flush(); }, delay); }
    async function flush() {
      if (running || closed || !waiting.size) return;
      running = true; const ids = [...waiting].slice(0, 6); for (const id of ids) waiting.delete(id);
      try {
        const result = await load(ids);
        for (const [id, source] of Object.entries(result.assets || {})) if (ids.includes(id) && allowed(source)) {
          cache.set(id, source);
          for (const node of watched.get(id) || []) if (node.isConnected) paint(node, id);
          watched.delete(id);
        }
        for (const id of result.missing || []) { missing.add(id); watched.delete(id); }
        for (const id of result.pending || []) if (ids.includes(id)) waiting.add(id);
      } catch { for (const id of ids) waiting.add(id); }
      finally {
        running = false;
        for (const [id, nodes] of watched) { for (const node of nodes) if (!node.isConnected) nodes.delete(node); if (!nodes.size) { watched.delete(id); waiting.delete(id); } }
        if (waiting.size) schedule(1500);
      }
    }
    function update(node, meta = {}) {
      const name = meta.character || meta.name || meta.label || '语音'; const id = meta.avatarId || meta.id || '';
      if (node.dataset.portrait === id && node.dataset.name === name) return node;
      node.classList.add('vp-portrait'); node.classList.remove('has-image'); node.dataset.portrait = id; node.dataset.name = name;
      node.setAttribute('aria-label', name + '头像');
      const fallback = document.createElement('span'); fallback.textContent = name.slice(0, 1); fallback.setAttribute('aria-hidden', 'true');
      node.replaceChildren(fallback); queue(id, node); return node;
    }
    window.addEventListener('pagehide', () => { closed = true; clearTimeout(scheduled); watched.clear(); waiting.clear(); });
    return { node: meta => update(document.createElement('span'), meta), update };
  } };
})();

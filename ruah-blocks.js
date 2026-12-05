/**
 * RUAH 區塊式講義：共用模組（student.html 與 teacher.html 共用）
 * 區塊類型：text 文字段落、image 圖片、video YouTube 影片、links 連結按鈕區、callout 重點提示框
 * 舊版單元（formula / content / resources 欄位）會自動轉換成區塊顯示，資料不會遺失。
 */
(function () {
  'use strict';

  const BLOCK_TYPES = {
    text:    { label: '文字段落',     icon: 'type',      desc: '標題、粗體、條列' },
    image:   { label: '圖片',         icon: 'image',     desc: '貼上圖片網址' },
    video:   { label: 'YouTube 影片', icon: 'video',     desc: '貼網址自動嵌入' },
    links:   { label: '連結按鈕區',   icon: 'link',      desc: 'GitHub、PhET 等' },
    callout: { label: '重點提示框',   icon: 'lightbulb', desc: '注意、公式、技巧' }
  };

  const CALLOUT_STYLES = {
    note:    { label: '重點說明', icon: 'info',           box: 'bg-sky-500/10 border-sky-500/40',         title: 'text-sky-600 dark:text-sky-300',         body: 'text-slate-700 dark:text-slate-200 text-base leading-relaxed' },
    warning: { label: '注意',     icon: 'alert-triangle', box: 'bg-amber-500/10 border-amber-500/50',     title: 'text-amber-600 dark:text-amber-300',     body: 'text-slate-700 dark:text-slate-200 text-base leading-relaxed' },
    tip:     { label: '小技巧',   icon: 'lightbulb',      box: 'bg-emerald-500/10 border-emerald-500/40', title: 'text-emerald-600 dark:text-emerald-300', body: 'text-slate-700 dark:text-slate-200 text-base leading-relaxed' },
    formula: { label: '核心公式', icon: 'sigma',          box: 'bg-slate-900 border-slate-700',           title: 'text-slate-400',                         body: 'text-cyan-300 formula-box text-base sm:text-lg font-bold overflow-x-auto' }
  };

  const IMAGE_SIZES = {
    full:   { label: '滿版',     cls: 'w-full' },
    large:  { label: '大',       cls: 'w-full max-w-3xl' },
    medium: { label: '中',       cls: 'w-full max-w-xl' },
    small:  { label: '小',       cls: 'w-full max-w-sm' }
  };

  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function newId() {
    return 'b-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function newBlock(type) {
    const id = newId();
    switch (type) {
      case 'text':    return { id, type, html: '' };
      case 'image':   return { id, type, url: '', caption: '', size: 'large' };
      case 'video':   return { id, type, url: '', caption: '' };
      case 'links':   return { id, type, title: '延伸連結', layout: 'grid', links: [{ label: '', url: '', note: '' }] };
      case 'callout': return { id, type, style: 'note', title: '', text: '' };
      default:        return { id, type: 'text', html: '' };
    }
  }

  /* ---------- 舊版資料相容 ---------- */
  function legacyToBlocks(u) {
    const blocks = [];
    if (u.formula) blocks.push({ id: newId(), type: 'callout', style: 'formula', title: '核心公式與定律速覽', text: u.formula });
    if (u.content) blocks.push({ id: newId(), type: 'text', html: u.content });
    if (u.resources && u.resources.length) {
      blocks.push({
        id: newId(), type: 'links', title: '互動實驗與延伸資源', layout: 'grid',
        links: u.resources.map(r => ({ label: r.label || '', url: r.url || '', note: '' }))
      });
    }
    return blocks;
  }
  function getBlocks(u) {
    if (!u) return [];
    return Array.isArray(u.blocks) ? u.blocks : legacyToBlocks(u);
  }

  /* ---------- 網址處理 ---------- */
  function normalizeUrl(url) {
    url = String(url || '').trim();
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    if (/^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(url)) return 'https://' + url;
    return url;
  }
  function isSafeUrl(url) {
    return /^https?:\/\/[^\s<>"']+$/i.test(String(url || ''));
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
  }

  // 依網址自動判斷圖示與標籤
  function linkMeta(url) {
    const host = hostOf(normalizeUrl(url));
    if (/(^|\.)github\.com$/.test(host))       return { icon: 'folder-git-2',  tag: 'GitHub',        chip: 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900' };
    if (/\.github\.io$/.test(host))             return { icon: 'globe',         tag: 'GitHub Pages',  chip: 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900' };
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return { icon: 'video',   tag: 'YouTube',       chip: 'bg-rose-600 text-white' };
    if (/(^|\.)phet\.colorado\.edu$/.test(host)) return { icon: 'flask-conical', tag: 'PhET 模擬實驗', chip: 'bg-amber-500 text-slate-950' };
    if (/^(docs|drive|sites|forms)\.google\.com$/.test(host)) return { icon: 'file-text', tag: 'Google 雲端', chip: 'bg-sky-600 text-white' };
    if (/(^|\.)(hackmd\.io|notion\.so|notion\.site)$/.test(host)) return { icon: 'notebook-pen', tag: '線上筆記', chip: 'bg-violet-600 text-white' };
    return { icon: 'external-link', tag: host || '外部連結', chip: 'bg-indigo-600 text-white' };
  }

  // 圖片網址：自動轉換 Google 雲端硬碟分享連結與 GitHub 檔案頁連結
  function imageSrc(url) {
    url = normalizeUrl(url);
    if (!isSafeUrl(url)) return '';
    let m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || url.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([\w-]+)/);
    if (m) return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1600';
    m = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) return 'https://raw.githubusercontent.com/' + m[1] + '/' + m[2] + '/' + m[3];
    return url;
  }

  function youtubeId(url) {
    try {
      const u = new URL(normalizeUrl(url));
      const h = u.hostname.replace(/^(www|m|music)\./, '');
      let id = '';
      if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
      else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
        id = u.searchParams.get('v') || '';
        if (!id) {
          const m = u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]+)/);
          if (m) id = m[2];
        }
      }
      return /^[\w-]{6,20}$/.test(id) ? id : '';
    } catch (e) { return ''; }
  }
  function youtubeStart(url) {
    try {
      const u = new URL(normalizeUrl(url));
      const v = u.searchParams.get('t') || u.searchParams.get('start') || '';
      if (!v) return 0;
      if (/^\d+$/.test(v)) return parseInt(v, 10);
      const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
      return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0;
    } catch (e) { return 0; }
  }

  /* ---------- HTML 清理（防止插入惡意程式碼，並清除 Word 貼上的多餘格式） ---------- */
  const ALLOWED_TAGS = { H2: 1, H3: 1, H4: 1, P: 1, BR: 1, STRONG: 1, B: 1, EM: 1, I: 1, U: 1, UL: 1, OL: 1, LI: 1, SUB: 1, SUP: 1, A: 1, SPAN: 1, DIV: 1, BLOCKQUOTE: 1, CODE: 1, MARK: 1 };
  const DROP_TAGS = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, LINK: 1, META: 1, TITLE: 1, HEAD: 1, FORM: 1, INPUT: 1, BUTTON: 1, TEXTAREA: 1, SELECT: 1, SVG: 1, MATH: 1, TEMPLATE: 1 };

  function cleanNode(node) {
    Array.from(node.childNodes).forEach(ch => {
      if (ch.nodeType === 1) {
        const tag = ch.tagName.toUpperCase();
        if (DROP_TAGS[tag]) { ch.remove(); return; }
        cleanNode(ch);
        if (!ALLOWED_TAGS[tag]) {
          while (ch.firstChild) node.insertBefore(ch.firstChild, ch);
          ch.remove();
          return;
        }
        Array.from(ch.attributes).forEach(a => {
          if (tag === 'A' && a.name.toLowerCase() === 'href') {
            const href = normalizeUrl(a.value);
            if (isSafeUrl(href) || /^mailto:/i.test(a.value.trim())) ch.setAttribute('href', isSafeUrl(href) ? href : a.value.trim());
            else ch.removeAttribute('href');
          } else {
            ch.removeAttribute(a.name);
          }
        });
        if (tag === 'A') { ch.setAttribute('target', '_blank'); ch.setAttribute('rel', 'noopener noreferrer'); }
      } else if (ch.nodeType !== 3) {
        ch.remove();
      }
    });
  }
  function sanitizeHTML(html) {
    if (!html) return '';
    const doc = new DOMParser().parseFromString('<div id="rb-root">' + html + '</div>', 'text/html');
    const root = doc.getElementById('rb-root');
    if (!root) return '';
    cleanNode(root);
    return root.innerHTML;
  }

  /* ---------- 學生端渲染 ---------- */
  function renderBlock(b, opts) {
    opts = opts || {};
    const isEarth = opts.subject === 'earth';
    if (!b || !b.type) return '';

    if (b.type === 'text') {
      const html = sanitizeHTML(b.html || '');
      if (!html.replace(/<[^>]*>|&nbsp;|\s/g, '')) return '';
      return `<div class="lecture-content ${isEarth ? 'earth-lecture' : ''} text-base">${html}</div>`;
    }

    if (b.type === 'image') {
      const src = imageSrc(b.url);
      if (!src) return '';
      const size = (IMAGE_SIZES[b.size] || IMAGE_SIZES.large).cls;
      return `
        <figure class="${size} mx-auto">
          <a href="${escapeHTML(src)}" target="_blank" rel="noopener noreferrer" title="點擊開啟原圖">
            <img src="${escapeHTML(src)}" alt="${escapeHTML(b.caption || '講義圖片')}" loading="lazy" referrerpolicy="no-referrer"
              class="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white"
              onerror="this.closest('figure').classList.add('rb-img-error')" />
          </a>
          ${b.caption ? `<figcaption class="text-center text-sm text-slate-500 dark:text-slate-400 mt-2">${escapeHTML(b.caption)}</figcaption>` : ''}
        </figure>`;
    }

    if (b.type === 'video') {
      const id = youtubeId(b.url);
      if (!id) return '';
      const start = youtubeStart(b.url);
      return `
        <figure class="w-full max-w-4xl mx-auto">
          <div class="relative w-full aspect-video rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black shadow">
            <iframe class="absolute inset-0 w-full h-full" src="https://www.youtube-nocookie.com/embed/${id}?rel=0${start ? '&start=' + start : ''}"
              title="${escapeHTML(b.caption || 'YouTube 影片')}" loading="lazy" frameborder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
          </div>
          <figcaption class="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500 dark:text-slate-400 mt-2">
            <span>${escapeHTML(b.caption || '')}</span>
            <a href="https://www.youtube.com/watch?v=${id}${start ? '&t=' + start + 's' : ''}" target="_blank" rel="noopener noreferrer" class="text-xs font-bold hover:text-rose-500">在 YouTube 開啟 ↗</a>
          </figcaption>
        </figure>`;
    }

    if (b.type === 'links') {
      const links = (b.links || [])
        .map(l => ({ label: (l.label || '').trim(), url: normalizeUrl(l.url), note: (l.note || '').trim() }))
        .filter(l => isSafeUrl(l.url));
      if (!links.length) return '';
      const gridCls = b.layout === 'list' ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3';
      return `
        <section>
          ${b.title ? `<h3 class="text-lg font-extrabold mb-3 flex items-center gap-2 text-slate-900 dark:text-white"><i data-lucide="link" class="w-5 h-5 text-physics-500"></i>${escapeHTML(b.title)}</h3>` : ''}
          <div class="${gridCls}">
            ${links.map(l => {
              const meta = linkMeta(l.url);
              return `
                <a href="${escapeHTML(l.url)}" target="_blank" rel="noopener noreferrer"
                  class="group flex items-center gap-4 p-4 rounded-2xl bg-white dark:bg-space-950 border-2 border-slate-200 dark:border-slate-800 hover:border-physics-500 hover:shadow-lg hover:-translate-y-0.5 transition min-h-[76px]">
                  <span class="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 shadow ${meta.chip}"><i data-lucide="${meta.icon}" class="w-6 h-6"></i></span>
                  <span class="flex-grow min-w-0">
                    <span class="block font-bold text-base text-slate-900 dark:text-white group-hover:text-physics-500 break-words">${escapeHTML(l.label || meta.tag)}</span>
                    ${l.note ? `<span class="block text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">${escapeHTML(l.note)}</span>` : ''}
                    <span class="block text-[11px] text-slate-400 mt-0.5">${escapeHTML(meta.tag)} · 開新分頁</span>
                  </span>
                  <i data-lucide="arrow-up-right" class="w-5 h-5 text-slate-400 group-hover:text-physics-500 shrink-0"></i>
                </a>`;
            }).join('')}
          </div>
        </section>`;
    }

    if (b.type === 'callout') {
      const st = CALLOUT_STYLES[b.style] || CALLOUT_STYLES.note;
      if (!(b.text || '').trim() && !(b.title || '').trim()) return '';
      return `
        <div class="p-5 rounded-2xl border-l-4 border ${st.box}">
          <div class="flex items-center gap-2 text-sm font-extrabold mb-1.5 ${st.title}"><i data-lucide="${st.icon}" class="w-4 h-4"></i>${escapeHTML(b.title || st.label)}</div>
          ${(b.text || '').trim() ? `<div class="${st.body} whitespace-pre-wrap">${escapeHTML(b.text)}</div>` : ''}
        </div>`;
    }
    return '';
  }

  function renderBlocks(blocks, opts) {
    return (blocks || []).map(b => renderBlock(b, opts)).filter(Boolean).map(h => `<div class="rb-block">${h}</div>`).join('');
  }

  // 單元主體：學習目標 + 所有區塊
  function renderUnitBody(unit, subject) {
    const goals = (unit.goals || []).filter(g => String(g).trim());
    const blocksHtml = renderBlocks(getBlocks(unit), { subject });
    return `
      <div class="space-y-8">
        ${goals.length ? `
          <div class="p-5 rounded-2xl bg-physics-500/5 border border-physics-500/20">
            <h2 class="text-base font-extrabold mb-3">本單元學習目標</h2>
            <ul class="space-y-2 text-sm">${goals.map(g => `<li>✓ ${escapeHTML(g)}</li>`).join('')}</ul>
          </div>` : ''}
        ${blocksHtml || '<p class="text-center text-sm text-slate-500 py-6">本單元內容準備中。</p>'}
      </div>`;
  }

  // 供搜尋用的純文字
  function blocksToText(blocks) {
    return (blocks || []).map(b => {
      if (b.type === 'text') return String(b.html || '').replace(/<[^>]*>/g, ' ');
      if (b.type === 'image' || b.type === 'video') return b.caption || '';
      if (b.type === 'links') return [b.title || ''].concat((b.links || []).map(l => (l.label || '') + ' ' + (l.note || ''))).join(' ');
      if (b.type === 'callout') return (b.title || '') + ' ' + (b.text || '');
      return '';
    }).join(' ');
  }

  /* ---------- 共用樣式 ---------- */
  function injectStyles() {
    if (document.getElementById('ruah-blocks-style')) return;
    const css = `
      .lecture-content h2 { font-size: 1.4rem; font-weight: 800; margin-top: 1.75rem; margin-bottom: 0.75rem; }
      .lecture-content h3 { font-size: 1.25rem; font-weight: 800; margin-top: 1.75rem; margin-bottom: 0.75rem; padding-left: 0.85rem; border-left: 4px solid #3b82f6; }
      .lecture-content h3:first-child, .lecture-content h2:first-child { margin-top: 0; }
      .earth-lecture h3 { border-left-color: #10b981; }
      .lecture-content h4 { font-size: 1.05rem; font-weight: 800; margin-top: 1.25rem; margin-bottom: 0.5rem; }
      .lecture-content p { margin-bottom: 1rem; line-height: 1.85; }
      .lecture-content ul { list-style-type: disc; padding-left: 1.5rem; margin-bottom: 1.15rem; }
      .lecture-content ol { list-style-type: decimal; padding-left: 1.5rem; margin-bottom: 1.15rem; }
      .lecture-content li { margin-bottom: 0.5rem; line-height: 1.75; }
      .lecture-content a { color: #3b82f6; text-decoration: underline; text-underline-offset: 3px; }
      .lecture-content blockquote { border-left: 3px solid #94a3b8; padding-left: 1rem; color: #64748b; margin-bottom: 1rem; }
      .formula-box { font-family: 'Courier New', 'Inter', monospace; letter-spacing: 0.03em; }
      .rb-img-error a { display: none; }
      .rb-img-error::before { content: '⚠ 圖片無法載入：請確認網址正確，或雲端檔案已設為「知道連結的任何人可檢視」'; display: block; padding: 1rem; border-radius: 1rem; border: 1px dashed #f43f5e; color: #f43f5e; font-size: 0.85rem; font-weight: 700; text-align: center; }
      .rb-editable:empty::before { content: attr(data-placeholder); color: #94a3b8; pointer-events: none; }
      .rb-drag-over { outline: 3px dashed #3b82f6; outline-offset: 4px; }
    `;
    const style = document.createElement('style');
    style.id = 'ruah-blocks-style';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  injectStyles();

  window.RuahBlocks = {
    BLOCK_TYPES, CALLOUT_STYLES, IMAGE_SIZES,
    escapeHTML, newId, newBlock, legacyToBlocks, getBlocks,
    normalizeUrl, isSafeUrl, linkMeta, imageSrc, youtubeId,
    sanitizeHTML, renderBlock, renderBlocks, renderUnitBody, blocksToText
  };
})();

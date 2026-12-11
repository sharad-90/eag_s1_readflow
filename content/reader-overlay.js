(() => {
  if (window.__readflowOverlayLoaded) return;
  window.__readflowOverlayLoaded = true;

  const DEFAULT_SETTINGS = {
    theme: 'sepia',
    fontFamily: 'serif',
    fontSize: 19,
    lineHeight: 1.75,
    maxWidth: 700,
    align: 'left',
    bionic: false,
    focusMode: false,
    wpm: 320
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  let overlayHost = null;
  let shadow = null;
  let articleData = null;
  let activeFocusIndex = 0;

  // RSVP state
  let rsvpWords = [];
  let rsvpSentenceStarts = [0];
  let rsvpIndex = 0;
  let rsvpPlaying = false;
  let rsvpTimer = null;

  // --- Extraction helpers ---
  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function findMainContainer() {
    const preferred = document.querySelector('article, [role="main"], main, .post-content, .article-content, .entry-content');
    if (preferred && preferred.innerText.trim().length > 250) {
      return preferred;
    }

    let bestEl = document.body;
    let bestScore = 0;
    const candidates = document.querySelectorAll('div, section, main, article');
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      if (el.closest('nav, header, footer, aside, [role="navigation"]')) continue;
      const paragraphs = el.querySelectorAll(':scope > p');
      let score = 0;
      for (const p of paragraphs) {
        const len = p.innerText.trim().length;
        if (len > 40) score += len;
      }
      if (score > bestScore) {
        bestScore = score;
        bestEl = el;
      }
    }
    return bestEl || document.body;
  }

  function extractArticle() {
    const selection = (window.getSelection()?.toString() || '').trim();
    const root = findMainContainer();
    const titleEl =
      document.querySelector('article h1, main h1, h1') ||
      document.querySelector('meta[property="og:title"]');
    const title = (
      titleEl?.getAttribute?.('content') ||
      titleEl?.innerText ||
      document.title ||
      'Untitled Page'
    ).trim();

    const bylineEl = document.querySelector(
      'meta[name="author"], [rel="author"], .author, .byline, [itemprop="author"]'
    );
    const byline = (
      bylineEl?.getAttribute?.('content') ||
      bylineEl?.innerText ||
      ''
    ).trim().slice(0, 100);

    const blocks = [];
    const seen = new Set();
    const selector = 'h1, h2, h3, h4, p, blockquote, li, pre';
    const nodes = root.querySelectorAll(selector);

    for (const node of nodes) {
      if (!isVisible(node)) continue;
      if (node.closest('nav, footer, aside, form, script, style, noscript, #readflow-host')) continue;
      if (node.tagName === 'LI' && node.querySelector('p')) continue;
      const text = (node.innerText || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (node.tagName === 'P' && text.length < 20) continue;
      if (node.tagName === 'LI' && text.length < 15) continue;
      if (text === title && blocks.length === 0) continue;
      if (seen.has(text)) continue;
      seen.add(text);

      blocks.push({
        type: node.tagName.toLowerCase(),
        text
      });
    }

    // Fallback if page has unusual structure
    if (blocks.length === 0) {
      const rawText = (document.body?.innerText || '').trim();
      for (const para of rawText.split(/\n{2,}/)) {
        const clean = para.replace(/\s+/g, ' ').trim();
        if (clean.length >= 30) {
          blocks.push({ type: 'p', text: clean });
        }
      }
    }

    const plainText = blocks.map((b) => b.text).join('\n\n');
    const wordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;

    return {
      title,
      byline,
      url: location.href,
      blocks,
      plainText,
      wordCount,
      readingMinutes: wordCount ? Math.max(1, Math.ceil(wordCount / 230)) : 0,
      selection
    };
  }

  // --- Text formatting helpers ---
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toBionicHtml(text) {
    return String(text).replace(/(\p{L}+)/gu, (word) => {
      const len = word.length;
      const n = len <= 3 ? 1 : len <= 5 ? 2 : len <= 8 ? 3 : len <= 11 ? 4 : Math.ceil(len * 0.42);
      return `<strong class="rf-bionic">${escapeHtml(word.slice(0, n))}</strong>${escapeHtml(word.slice(n))}`;
    });
  }

  function getOrpIndex(word) {
    const cleanLen = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').length || word.length;
    if (cleanLen <= 1) return 0;
    if (cleanLen <= 5) return 1;
    if (cleanLen <= 9) return 2;
    if (cleanLen <= 13) return 3;
    return 4;
  }

  function splitWordForOrp(word) {
    if (!word) return { before: '', focus: '', after: '' };
    const lead = word.match(/^[^\p{L}\p{N}]+/u);
    const offset = lead ? lead[0].length : 0;
    const idx = Math.min(offset + getOrpIndex(word), Math.max(0, word.length - 1));
    return {
      before: word.slice(0, idx),
      focus: word.charAt(idx),
      after: word.slice(idx + 1)
    };
  }

  function getWordDelayMs(word, wpm) {
    const base = 60000 / Math.max(100, Math.min(1000, wpm || 320));
    if (/[.!?]["'”’)\]]*$/.test(word)) return Math.round(base * 2.1);
    if (/[,;:]["'”’)\]]*$/.test(word)) return Math.round(base * 1.45);
    if (word.length >= 11) return Math.round(base * 1.3);
    if (word.length >= 8) return Math.round(base * 1.15);
    return Math.round(base);
  }

  // --- Toast ---
  function showToast(message) {
    const existing = document.getElementById('readflow-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'readflow-toast';
    toast.textContent = message;
    Object.assign(toast.style, {
      position: 'fixed',
      bottom: '22px',
      right: '22px',
      zIndex: '2147483647',
      background: '#1e1b4b',
      color: '#f8fafc',
      padding: '10px 16px',
      borderRadius: '10px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: '13px',
      fontWeight: '500',
      boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
      transition: 'opacity 0.25s ease'
    });
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 260);
    }, 2200);
  }

  // --- Overlay UI ---
  const OVERLAY_CSS = `
    :host {
      all: initial;
    }
    .rf-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483646;
      display: flex;
      flex-direction: column;
      background: var(--rf-bg);
      color: var(--rf-fg);
      font-family: var(--rf-font);
      transition: background 0.2s ease, color 0.2s ease;
    }
    .rf-backdrop[data-theme="light"] {
      --rf-bg: #ffffff;
      --rf-surface: #f8fafc;
      --rf-border: #e2e8f0;
      --rf-fg: #1e293b;
      --rf-muted: #64748b;
      --rf-accent: #4f46e5;
      --rf-orp: #dc2626;
    }
    .rf-backdrop[data-theme="sepia"] {
      --rf-bg: #f8f2e4;
      --rf-surface: #efe7d3;
      --rf-border: #ddd1b6;
      --rf-fg: #3b2f1e;
      --rf-muted: #78664d;
      --rf-accent: #9a3412;
      --rf-orp: #dc2626;
    }
    .rf-backdrop[data-theme="dark"] {
      --rf-bg: #111827;
      --rf-surface: #1f2937;
      --rf-border: #374151;
      --rf-fg: #e5e7eb;
      --rf-muted: #9ca3af;
      --rf-accent: #818cf8;
      --rf-orp: #f87171;
    }
    .rf-backdrop[data-theme="contrast"] {
      --rf-bg: #000000;
      --rf-surface: #121212;
      --rf-border: #404040;
      --rf-fg: #ffffff;
      --rf-muted: #d4d4d4;
      --rf-accent: #facc15;
      --rf-orp: #ff5252;
    }
    .rf-topbar {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 20px;
      background: var(--rf-surface);
      border-bottom: 1px solid var(--rf-border);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      flex-shrink: 0;
    }
    .rf-progress-track {
      position: absolute;
      left: 0;
      right: 0;
      bottom: -2px;
      height: 3px;
      background: transparent;
    }
    .rf-progress-fill {
      height: 100%;
      width: 0%;
      background: var(--rf-accent);
      transition: width 0.1s linear;
    }
    .rf-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .rf-logo {
      font-weight: 700;
      color: var(--rf-accent);
      letter-spacing: -0.02em;
    }
    .rf-meta {
      color: var(--rf-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .rf-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .rf-btn {
      border: 1px solid var(--rf-border);
      background: var(--rf-bg);
      color: var(--rf-fg);
      padding: 5px 10px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .rf-btn:hover {
      border-color: var(--rf-accent);
    }
    .rf-btn.active {
      background: var(--rf-accent);
      color: #ffffff;
      border-color: var(--rf-accent);
    }
    .rf-backdrop[data-theme="contrast"] .rf-btn.active {
      color: #000000;
    }
    .rf-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 40px 24px 120px;
    }
    .rf-article {
      max-width: var(--rf-max-width, 700px);
      margin: 0 auto;
      font-size: var(--rf-font-size, 19px);
      line-height: var(--rf-line-height, 1.75);
      text-align: var(--rf-align, left);
      letter-spacing: var(--rf-letter-spacing, 0);
      word-spacing: var(--rf-word-spacing, 0);
    }
    .rf-title {
      font-size: 1.85em;
      line-height: 1.2;
      margin: 0 0 12px;
      font-weight: 700;
    }
    .rf-byline {
      font-size: 0.82em;
      color: var(--rf-muted);
      margin: 0 0 28px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--rf-border);
    }
    .rf-block {
      margin: 0 0 1.15em;
      padding: 4px 8px;
      border-radius: 6px;
      transition: opacity 0.18s ease, background 0.18s ease;
    }
    .rf-block.rf-h2 { font-size: 1.35em; font-weight: 700; margin-top: 1.6em; }
    .rf-block.rf-h3, .rf-block.rf-h4 { font-size: 1.15em; font-weight: 700; margin-top: 1.3em; }
    .rf-block.rf-blockquote {
      border-left: 3px solid var(--rf-accent);
      padding-left: 16px;
      color: var(--rf-muted);
      font-style: italic;
    }
    .rf-block.rf-pre {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.82em;
      background: var(--rf-surface);
      padding: 12px 14px;
      overflow-x: auto;
      white-space: pre-wrap;
    }
    .rf-block.rf-li {
      padding-left: 20px;
      position: relative;
    }
    .rf-block.rf-li::before {
      content: "•";
      position: absolute;
      left: 6px;
      color: var(--rf-accent);
    }
    .rf-bionic {
      font-weight: 700;
    }
    .rf-article.focus-active .rf-block {
      opacity: 0.2;
      cursor: pointer;
    }
    .rf-article.focus-active .rf-block.rf-focused {
      opacity: 1;
      background: color-mix(in srgb, var(--rf-accent) 10%, transparent);
    }

    /* RSVP Modal */
    .rf-rsvp-stage {
      display: none;
      flex: 1;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      gap: 28px;
    }
    .rf-rsvp-stage.open {
      display: flex;
    }
    .rf-rsvp-box {
      width: min(640px, 92vw);
      padding: 44px 24px;
      border-top: 2px solid var(--rf-border);
      border-bottom: 2px solid var(--rf-border);
      background: var(--rf-surface);
      border-radius: 14px;
      position: relative;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      font-size: 46px;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    .rf-rsvp-box::before,
    .rf-rsvp-box::after {
      content: "";
      position: absolute;
      left: 50%;
      width: 2px;
      height: 14px;
      background: var(--rf-orp);
      transform: translateX(-50%);
    }
    .rf-rsvp-box::before { top: 8px; }
    .rf-rsvp-box::after { bottom: 8px; }
    .rf-rsvp-before { text-align: right; }
    .rf-rsvp-focus { color: var(--rf-orp); }
    .rf-rsvp-after { text-align: left; }
    .rf-rsvp-controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .rf-rsvp-meta {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      color: var(--rf-muted);
    }
  `;

  function fontStack(family) {
    if (family === 'serif') return 'Georgia, "Iowan Old Style", Cambria, serif';
    if (family === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    if (family === 'dyslexic') return 'Verdana, "Trebuchet MS", Arial, sans-serif';
    return '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif';
  }

  function applySettingsToDom() {
    if (!shadow) return;
    const backdrop = shadow.querySelector('.rf-backdrop');
    const article = shadow.querySelector('.rf-article');
    if (!backdrop || !article) return;

    backdrop.dataset.theme = currentSettings.theme;
    backdrop.style.setProperty('--rf-font', fontStack(currentSettings.fontFamily));
    article.style.setProperty('--rf-font-size', `${currentSettings.fontSize}px`);
    article.style.setProperty('--rf-line-height', String(currentSettings.lineHeight));
    article.style.setProperty('--rf-max-width', `${currentSettings.maxWidth}px`);
    article.style.setProperty('--rf-align', currentSettings.align);
    article.style.setProperty(
      '--rf-letter-spacing',
      currentSettings.fontFamily === 'dyslexic' ? '0.06em' : '0'
    );
    article.style.setProperty(
      '--rf-word-spacing',
      currentSettings.fontFamily === 'dyslexic' ? '0.18em' : '0'
    );

    article.classList.toggle('focus-active', Boolean(currentSettings.focusMode));

    const bionicBtn = shadow.querySelector('[data-action="bionic"]');
    const focusBtn = shadow.querySelector('[data-action="focus"]');
    if (bionicBtn) bionicBtn.classList.toggle('active', Boolean(currentSettings.bionic));
    if (focusBtn) focusBtn.classList.toggle('active', Boolean(currentSettings.focusMode));

    const wpmInput = shadow.querySelector('#rf-wpm');
    const wpmLabel = shadow.querySelector('#rf-wpm-val');
    if (wpmInput) wpmInput.value = String(currentSettings.wpm);
    if (wpmLabel) wpmLabel.textContent = `${currentSettings.wpm} WPM`;

    renderArticleBlocks();
    updateFocusHighlight();
  }

  function renderArticleBlocks() {
    if (!shadow || !articleData) return;
    const body = shadow.querySelector('#rf-body');
    if (!body) return;
    body.innerHTML = '';

    articleData.blocks.forEach((block, idx) => {
      const el = document.createElement('div');
      el.className = `rf-block rf-${block.type}`;
      el.dataset.idx = String(idx);
      if (currentSettings.bionic && block.type !== 'pre') {
        el.innerHTML = toBionicHtml(block.text);
      } else {
        el.textContent = block.text;
      }
      el.addEventListener('click', () => {
        if (currentSettings.focusMode) {
          activeFocusIndex = idx;
          updateFocusHighlight();
        }
      });
      body.appendChild(el);
    });
  }

  function updateFocusHighlight() {
    if (!shadow) return;
    const blocks = shadow.querySelectorAll('.rf-block');
    blocks.forEach((el, idx) => {
      el.classList.toggle('rf-focused', idx === activeFocusIndex);
    });
    if (currentSettings.focusMode && blocks[activeFocusIndex]) {
      blocks[activeFocusIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  // --- RSVP engine in overlay ---
  function prepareRsvp(text) {
    const clean = String(text || '').trim();
    rsvpWords = clean ? clean.split(/\s+/).filter(Boolean) : [];
    rsvpSentenceStarts = [0];
    for (let i = 0; i < rsvpWords.length - 1; i++) {
      if (/[.!?]["'”’)\]]*$/.test(rsvpWords[i])) {
        rsvpSentenceStarts.push(i + 1);
      }
    }
    rsvpIndex = 0;
    renderRsvpWord();
  }

  function renderRsvpWord() {
    if (!shadow) return;
    const word = rsvpWords[rsvpIndex] || '';
    const { before, focus, after } = splitWordForOrp(word);
    shadow.querySelector('.rf-rsvp-before').textContent = before;
    shadow.querySelector('.rf-rsvp-focus').textContent = focus;
    shadow.querySelector('.rf-rsvp-after').textContent = after;
    const pct = rsvpWords.length ? Math.round(((rsvpIndex + 1) / rsvpWords.length) * 100) : 0;
    shadow.querySelector('.rf-rsvp-meta').textContent =
      `Word ${Math.min(rsvpIndex + 1, rsvpWords.length)} / ${rsvpWords.length} (${pct}%)`;
    shadow.querySelector('.rf-progress-fill').style.width = `${pct}%`;
  }

  function stopRsvp() {
    rsvpPlaying = false;
    if (rsvpTimer) clearTimeout(rsvpTimer);
    rsvpTimer = null;
    const playBtn = shadow?.querySelector('[data-rsvp="play"]');
    if (playBtn) playBtn.textContent = 'Play';
  }

  function tickRsvp() {
    if (!rsvpPlaying) return;
    renderRsvpWord();
    if (rsvpIndex >= rsvpWords.length - 1) {
      stopRsvp();
      return;
    }
    const delay = getWordDelayMs(rsvpWords[rsvpIndex], currentSettings.wpm);
    rsvpIndex++;
    rsvpTimer = setTimeout(tickRsvp, delay);
  }

  function toggleRsvpPlay() {
    if (rsvpPlaying) {
      stopRsvp();
    } else {
      if (rsvpIndex >= rsvpWords.length - 1) rsvpIndex = 0;
      rsvpPlaying = true;
      const playBtn = shadow?.querySelector('[data-rsvp="play"]');
      if (playBtn) playBtn.textContent = 'Pause';
      tickRsvp();
    }
  }

  function setRsvpView(open) {
    if (!shadow) return;
    const stage = shadow.querySelector('.rf-rsvp-stage');
    const scroll = shadow.querySelector('.rf-scroll');
    const rsvpBtn = shadow.querySelector('[data-action="rsvp"]');
    if (!open) stopRsvp();
    stage.classList.toggle('open', open);
    scroll.style.display = open ? 'none' : 'block';
    rsvpBtn.classList.toggle('active', open);
  }

  function handleKeyDown(e) {
    if (!overlayHost) return;
    if (e.key === 'Escape') {
      closeOverlay();
      return;
    }
    const rsvpOpen = shadow?.querySelector('.rf-rsvp-stage')?.classList.contains('open');
    if (rsvpOpen) {
      if (e.code === 'Space') {
        e.preventDefault();
        toggleRsvpPlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        rsvpIndex = Math.max(0, rsvpIndex - 10);
        renderRsvpWord();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        rsvpIndex = Math.min(rsvpWords.length - 1, rsvpIndex + 10);
        renderRsvpWord();
      }
      return;
    }
    if (currentSettings.focusMode) {
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        activeFocusIndex = Math.min((articleData?.blocks.length || 1) - 1, activeFocusIndex + 1);
        updateFocusHighlight();
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        activeFocusIndex = Math.max(0, activeFocusIndex - 1);
        updateFocusHighlight();
      }
    }
  }

  function openOverlay({ mode = 'reader', textOverride = null, settings = null } = {}) {
    if (settings) currentSettings = { ...currentSettings, ...settings };
    articleData = extractArticle();
    if (textOverride) {
      articleData = {
        ...articleData,
        title: 'Selected Passage',
        blocks: textOverride.split(/\n+/).filter(Boolean).map((t) => ({ type: 'p', text: t.trim() })),
        plainText: textOverride,
        wordCount: textOverride.split(/\s+/).filter(Boolean).length,
        readingMinutes: Math.max(1, Math.ceil(textOverride.split(/\s+/).filter(Boolean).length / 230))
      };
    }

    if (overlayHost) {
      closeOverlay();
    }

    overlayHost = document.createElement('div');
    overlayHost.id = 'readflow-host';
    shadow = overlayHost.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>${OVERLAY_CSS}</style>
      <div class="rf-backdrop" data-theme="${currentSettings.theme}">
        <div class="rf-topbar">
          <div class="rf-brand">
            <span class="rf-logo">ReadFlow</span>
            <span class="rf-meta">${escapeHtml(articleData.wordCount + ' words · ~' + articleData.readingMinutes + ' min read')}</span>
          </div>
          <div class="rf-controls">
            <button class="rf-btn" data-action="bionic">Bionic</button>
            <button class="rf-btn" data-action="focus">Focus Line</button>
            <button class="rf-btn" data-action="rsvp">Speed Read</button>
            <button class="rf-btn" data-theme-cycle="1">Theme</button>
            <button class="rf-btn" data-action="close">Close (Esc)</button>
          </div>
          <div class="rf-progress-track"><div class="rf-progress-fill"></div></div>
        </div>

        <div class="rf-scroll">
          <article class="rf-article">
            <h1 class="rf-title">${escapeHtml(articleData.title)}</h1>
            <div class="rf-byline">${escapeHtml(articleData.byline || location.hostname)} · ${articleData.readingMinutes} min read</div>
            <div id="rf-body"></div>
          </article>
        </div>

        <div class="rf-rsvp-stage">
          <div class="rf-rsvp-box">
            <span class="rf-rsvp-before"></span>
            <span class="rf-rsvp-focus"></span>
            <span class="rf-rsvp-after"></span>
          </div>
          <div class="rf-rsvp-controls">
            <button class="rf-btn" data-rsvp="prev">« Prev Sentence</button>
            <button class="rf-btn active" data-rsvp="play">Play</button>
            <button class="rf-btn" data-rsvp="next">Next Sentence »</button>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;">
              <input id="rf-wpm" type="range" min="150" max="900" step="10" value="${currentSettings.wpm}" />
              <span id="rf-wpm-val">${currentSettings.wpm} WPM</span>
            </label>
          </div>
          <div class="rf-rsvp-meta"></div>
        </div>
      </div>
    `;

    document.documentElement.appendChild(overlayHost);
    document.body.style.overflow = 'hidden';

    activeFocusIndex = 0;
    prepareRsvp(articleData.plainText);
    applySettingsToDom();

    // Scroll progress tracking
    const scrollEl = shadow.querySelector('.rf-scroll');
    scrollEl.addEventListener('scroll', () => {
      const max = scrollEl.scrollHeight - scrollEl.clientHeight;
      const pct = max > 0 ? Math.min(100, Math.round((scrollEl.scrollTop / max) * 100)) : 100;
      shadow.querySelector('.rf-progress-fill').style.width = `${pct}%`;
      chrome.runtime.sendMessage({
        type: 'READFLOW_PROGRESS',
        url: location.href,
        title: articleData.title,
        progress: pct,
        wordCount: articleData.wordCount
      }).catch(() => {});
    });

    // Topbar actions
    shadow.querySelector('[data-action="close"]').addEventListener('click', closeOverlay);
    shadow.querySelector('[data-action="bionic"]').addEventListener('click', () => {
      currentSettings.bionic = !currentSettings.bionic;
      applySettingsToDom();
      chrome.storage.local.set({ readflowSettings: currentSettings }).catch(() => {});
    });
    shadow.querySelector('[data-action="focus"]').addEventListener('click', () => {
      currentSettings.focusMode = !currentSettings.focusMode;
      applySettingsToDom();
      chrome.storage.local.set({ readflowSettings: currentSettings }).catch(() => {});
    });
    shadow.querySelector('[data-action="rsvp"]').addEventListener('click', () => {
      const isOpen = shadow.querySelector('.rf-rsvp-stage').classList.contains('open');
      setRsvpView(!isOpen);
    });
    shadow.querySelector('[data-theme-cycle="1"]').addEventListener('click', () => {
      const themes = ['light', 'sepia', 'dark', 'contrast'];
      const next = themes[(themes.indexOf(currentSettings.theme) + 1) % themes.length];
      currentSettings.theme = next;
      applySettingsToDom();
      chrome.storage.local.set({ readflowSettings: currentSettings }).catch(() => {});
    });

    // RSVP controls
    shadow.querySelector('[data-rsvp="play"]').addEventListener('click', toggleRsvpPlay);
    shadow.querySelector('[data-rsvp="prev"]').addEventListener('click', () => {
      let target = 0;
      for (const idx of rsvpSentenceStarts) {
        if (idx < rsvpIndex - 1) target = idx;
        else break;
      }
      rsvpIndex = target;
      renderRsvpWord();
    });
    shadow.querySelector('[data-rsvp="next"]').addEventListener('click', () => {
      const next = rsvpSentenceStarts.find((idx) => idx > rsvpIndex);
      rsvpIndex = next !== undefined ? next : Math.max(0, rsvpWords.length - 1);
      renderRsvpWord();
    });
    shadow.querySelector('#rf-wpm').addEventListener('input', (e) => {
      currentSettings.wpm = Number(e.target.value);
      shadow.querySelector('#rf-wpm-val').textContent = `${currentSettings.wpm} WPM`;
      chrome.storage.local.set({ readflowSettings: currentSettings }).catch(() => {});
    });

    if (mode === 'focus') {
      currentSettings.focusMode = true;
      applySettingsToDom();
    } else if (mode === 'rsvp') {
      setRsvpView(true);
    }

    window.addEventListener('keydown', handleKeyDown, true);
  }

  function closeOverlay() {
    stopRsvp();
    window.removeEventListener('keydown', handleKeyDown, true);
    if (overlayHost) {
      overlayHost.remove();
      overlayHost = null;
      shadow = null;
    }
    document.body.style.overflow = '';
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'READFLOW_EXTRACT') {
      sendResponse({ ok: true, article: extractArticle() });
      return false;
    }
    if (msg.type === 'READFLOW_TOGGLE') {
      if (overlayHost && !msg.forceOpen) {
        closeOverlay();
        sendResponse({ ok: true, open: false });
      } else {
        openOverlay({
          mode: msg.mode || 'reader',
          textOverride: msg.textOverride || null,
          settings: msg.settings || null
        });
        sendResponse({ ok: true, open: true });
      }
      return false;
    }
    if (msg.type === 'READFLOW_UPDATE_SETTINGS') {
      currentSettings = { ...currentSettings, ...(msg.settings || {}) };
      if (overlayHost) applySettingsToDom();
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === 'READFLOW_TOAST') {
      showToast(msg.message || 'Done');
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();

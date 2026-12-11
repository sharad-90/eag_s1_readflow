import { tokenizeForRsvp, splitWordForOrp, getWordDelayMs, jumpSentence } from '../lib/rsvp.js';
import { generateComprehensionQuiz } from '../lib/quiz.js';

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

let settings = { ...DEFAULT_SETTINGS };
let currentArticle = null;

// Side panel RSVP state
let spWords = [];
let spSentenceStarts = [0];
let spIdx = 0;
let spPlaying = false;
let spTimer = null;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function showStatus(msg) {
  const bar = $('#status-bar');
  bar.textContent = msg;
  bar.classList.remove('hidden');
  setTimeout(() => bar.classList.add('hidden'), 2600);
}

// --- Tabs ---
$$('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab.dataset.tab}`));
    if (tab.dataset.tab === 'library') renderLibrary();
  });
});

// --- Settings sync ---
function syncControlsFromSettings() {
  $$('.theme-chip').forEach((el) => el.classList.toggle('active', el.dataset.theme === settings.theme));
  $('#opt-font').value = settings.fontFamily;
  $('#opt-font-size').value = String(settings.fontSize);
  $('#val-font-size').textContent = `${settings.fontSize}px`;
  $('#opt-line-height').value = String(settings.lineHeight);
  $('#val-line-height').textContent = Number(settings.lineHeight).toFixed(2);
  $('#opt-max-width').value = String(settings.maxWidth);
  $('#val-max-width').textContent = `${settings.maxWidth}px`;
  $('#opt-wpm').value = String(settings.wpm);
  $('#val-wpm').textContent = `${settings.wpm} WPM`;
  $$('.seg-btn').forEach((el) => el.classList.toggle('active', el.dataset.align === settings.align));
  $('#btn-mode-bionic').classList.toggle('active', Boolean(settings.bionic));
  $('#btn-mode-focus').classList.toggle('active', Boolean(settings.focusMode));
}

async function saveAndPushSettings() {
  syncControlsFromSettings();
  await chrome.runtime.sendMessage({ type: 'READFLOW_PUSH_SETTINGS', settings });
}

// --- Active Article Extraction ---
async function refreshActiveArticle() {
  const res = await chrome.runtime.sendMessage({ type: 'READFLOW_EXTRACT_ACTIVE' });
  if (res?.ok && res.article) {
    currentArticle = res.article;
    $('#page-title').textContent = currentArticle.title || 'Active Page';
    $('#page-meta').textContent = `${currentArticle.wordCount.toLocaleString()} words · ~${currentArticle.readingMinutes} min read`;
    loadRsvpText(currentArticle.plainText);
  } else {
    currentArticle = null;
    $('#page-title').textContent = 'No readable article on this tab';
    $('#page-meta').textContent = res?.error || 'Navigate to an article or blog post';
  }
}

// --- Side Panel RSVP Player ---
function loadRsvpText(text) {
  stopSpRsvp();
  const tokenized = tokenizeForRsvp(text);
  spWords = tokenized.words;
  spSentenceStarts = tokenized.sentenceStarts;
  spIdx = 0;
  renderSpWord();
}

function renderSpWord() {
  if (spWords.length === 0) {
    $('#sp-before').textContent = '';
    $('#sp-focus').textContent = 'R';
    $('#sp-after').textContent = 'eady';
    $('#sp-counter').textContent = 'Load an article to start speed reading';
    $('#sp-progress').style.width = '0%';
    return;
  }
  const { before, focus, after } = splitWordForOrp(spWords[spIdx]);
  $('#sp-before').textContent = before;
  $('#sp-focus').textContent = focus;
  $('#sp-after').textContent = after;
  const pct = Math.round(((spIdx + 1) / spWords.length) * 100);
  $('#sp-progress').style.width = `${pct}%`;
  $('#sp-counter').textContent = `Word ${spIdx + 1} / ${spWords.length} (${pct}%)`;
}

function stopSpRsvp() {
  spPlaying = false;
  if (spTimer) clearTimeout(spTimer);
  spTimer = null;
  $('#sp-play').textContent = 'Play';
}

function tickSpRsvp() {
  if (!spPlaying) return;
  renderSpWord();
  if (spIdx >= spWords.length - 1) {
    stopSpRsvp();
    return;
  }
  const delay = getWordDelayMs(spWords[spIdx], settings.wpm);
  spIdx++;
  spTimer = setTimeout(tickSpRsvp, delay);
}

// --- Quiz ---
function renderQuiz() {
  const list = $('#quiz-list');
  const scoreBox = $('#quiz-score');
  list.innerHTML = '';
  scoreBox.classList.add('hidden');

  if (!currentArticle || currentArticle.wordCount < 40) {
    list.innerHTML = '<div class="muted">Open an article with at least 40 words, then click Generate Quiz.</div>';
    return;
  }

  const questions = generateComprehensionQuiz(currentArticle.plainText, 4);
  if (questions.length === 0) {
    list.innerHTML = '<div class="muted">Could not extract enough distinct concepts from this page.</div>';
    return;
  }

  let answered = 0;
  let correct = 0;

  questions.forEach((q, idx) => {
    const item = document.createElement('div');
    item.className = 'quiz-item';
    const prompt = document.createElement('div');
    prompt.className = 'quiz-prompt';
    prompt.textContent = `${idx + 1}. ${q.prompt}`;
    item.appendChild(prompt);

    const opts = document.createElement('div');
    opts.className = 'quiz-opts';

    q.options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.className = 'quiz-opt';
      btn.textContent = opt;
      btn.addEventListener('click', () => {
        if (item.dataset.done) return;
        item.dataset.done = '1';
        answered++;
        if (opt === q.answer) {
          correct++;
          btn.classList.add('correct');
        } else {
          btn.classList.add('wrong');
          [...opts.children].forEach((b) => {
            if (b.textContent === q.answer) b.classList.add('correct');
          });
        }
        scoreBox.textContent = `Score: ${correct} / ${questions.length} answered (${answered}/${questions.length})`;
        scoreBox.classList.remove('hidden');
      });
      opts.appendChild(btn);
    });

    item.appendChild(opts);
    list.appendChild(item);
  });
}

// --- Library ---
async function renderLibrary() {
  const { readflowHistory = [], readflowQueue = [] } = await chrome.storage.local.get([
    'readflowHistory',
    'readflowQueue'
  ]);
  const combined = [...readflowHistory];
  for (const q of readflowQueue) {
    if (!combined.some((h) => h.url === q.url)) combined.push(q);
  }

  const totalWords = combined.reduce((sum, item) => sum + (item.wordCount || 0), 0);
  $('#stat-articles').textContent = String(combined.length);
  $('#stat-words').textContent = totalWords.toLocaleString();

  const list = $('#history-list');
  list.innerHTML = '';
  if (combined.length === 0) {
    list.innerHTML = '<div class="muted">No articles tracked yet. Launch Reader View on any page!</div>';
    return;
  }

  combined.slice(0, 20).forEach((item) => {
    const row = document.createElement('div');
    row.className = 'hist-item';
    const link = document.createElement('a');
    link.className = 'hist-link';
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = item.title || item.url;

    const meta = document.createElement('div');
    meta.className = 'hist-meta';
    meta.innerHTML = `<span>${item.progress || 0}% read</span><span>${(item.wordCount || 0).toLocaleString()} words</span>`;

    row.appendChild(link);
    row.appendChild(meta);
    list.appendChild(row);
  });
}

// --- Event Listeners ---
$('#btn-launch-reader').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'READFLOW_LAUNCH_ACTIVE', mode: 'reader' });
  if (!res?.ok) showStatus(res?.error || 'Could not launch overlay');
});

$('#btn-mode-reader').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({
    type: 'READFLOW_LAUNCH_ACTIVE',
    mode: 'reader',
    forceOpen: true
  });
  if (!res?.ok) showStatus(res?.error || 'Could not launch overlay');
});

$('#btn-mode-focus').addEventListener('click', async () => {
  settings.focusMode = !settings.focusMode;
  await saveAndPushSettings();
  await chrome.runtime.sendMessage({
    type: 'READFLOW_LAUNCH_ACTIVE',
    mode: 'focus',
    forceOpen: true
  });
});

$('#btn-mode-bionic').addEventListener('click', async () => {
  settings.bionic = !settings.bionic;
  await saveAndPushSettings();
});

$('#btn-mode-rsvp').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({
    type: 'READFLOW_LAUNCH_ACTIVE',
    mode: 'rsvp',
    forceOpen: true
  });
  if (!res?.ok) showStatus(res?.error || 'Could not launch RSVP mode');
});

$$('.theme-chip').forEach((el) => {
  el.addEventListener('click', async () => {
    settings.theme = el.dataset.theme;
    await saveAndPushSettings();
  });
});

$('#opt-font').addEventListener('change', async (e) => {
  settings.fontFamily = e.target.value;
  await saveAndPushSettings();
});

$('#opt-font-size').addEventListener('input', async (e) => {
  settings.fontSize = Number(e.target.value);
  await saveAndPushSettings();
});

$('#opt-line-height').addEventListener('input', async (e) => {
  settings.lineHeight = Number(e.target.value);
  await saveAndPushSettings();
});

$('#opt-max-width').addEventListener('input', async (e) => {
  settings.maxWidth = Number(e.target.value);
  await saveAndPushSettings();
});

$$('.seg-btn').forEach((el) => {
  el.addEventListener('click', async () => {
    settings.align = el.dataset.align;
    await saveAndPushSettings();
  });
});

$('#opt-wpm').addEventListener('input', async (e) => {
  settings.wpm = Number(e.target.value);
  await saveAndPushSettings();
});

$('#sp-play').addEventListener('click', () => {
  if (spWords.length === 0) return;
  if (spPlaying) {
    stopSpRsvp();
  } else {
    if (spIdx >= spWords.length - 1) spIdx = 0;
    spPlaying = true;
    $('#sp-play').textContent = 'Pause';
    tickSpRsvp();
  }
});

$('#sp-prev').addEventListener('click', () => {
  spIdx = jumpSentence(spSentenceStarts, spIdx, 'prev');
  renderSpWord();
});

$('#sp-next').addEventListener('click', () => {
  spIdx = jumpSentence(spSentenceStarts, spIdx, 'next');
  renderSpWord();
});

$('#sp-load-page').addEventListener('click', refreshActiveArticle);
$('#sp-open-overlay').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'READFLOW_LAUNCH_ACTIVE', mode: 'rsvp', forceOpen: true });
});

$('#btn-gen-quiz').addEventListener('click', async () => {
  await refreshActiveArticle();
  renderQuiz();
});

$('#btn-save-current').addEventListener('click', async () => {
  await refreshActiveArticle();
  if (!currentArticle) {
    showStatus('No active article to save');
    return;
  }
  const { readflowQueue = [] } = await chrome.storage.local.get('readflowQueue');
  const filtered = readflowQueue.filter((item) => item.url !== currentArticle.url);
  filtered.unshift({
    url: currentArticle.url,
    title: currentArticle.title,
    wordCount: currentArticle.wordCount,
    progress: 0,
    savedAt: Date.now()
  });
  await chrome.storage.local.set({ readflowQueue: filtered.slice(0, 50) });
  showStatus('Saved to Reading Queue');
  renderLibrary();
});

// --- Init ---
(async function init() {
  const { readflowSettings } = await chrome.storage.local.get('readflowSettings');
  settings = { ...DEFAULT_SETTINGS, ...(readflowSettings || {}) };
  syncControlsFromSettings();
  await refreshActiveArticle();
  await renderLibrary();
})();

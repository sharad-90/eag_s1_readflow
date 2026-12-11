// ReadFlow MV3 Service Worker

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

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  const { readflowSettings } = await chrome.storage.local.get('readflowSettings');
  if (!readflowSettings) {
    await chrome.storage.local.set({ readflowSettings: DEFAULT_SETTINGS });
  }

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'readflow-open-reader',
      title: 'ReadFlow: Open Distraction-Free Reader',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'readflow-speed-selection',
      title: 'ReadFlow: Speed Read Selection',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: 'readflow-save-article',
      title: 'ReadFlow: Save to Reading Queue',
      contexts: ['page']
    });
  });
});

async function ensureOverlayInjected(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/reader-overlay.js']
  });
}

async function getSettings() {
  const { readflowSettings } = await chrome.storage.local.get('readflowSettings');
  return { ...DEFAULT_SETTINGS, ...(readflowSettings || {}) };
}

async function toggleOverlayOnTab(tabId, { mode = 'reader', forceOpen = false, textOverride = null } = {}) {
  await ensureOverlayInjected(tabId);
  const settings = await getSettings();
  return chrome.tabs.sendMessage(tabId, {
    type: 'READFLOW_TOGGLE',
    mode,
    forceOpen,
    textOverride,
    settings
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  try {
    if (info.menuItemId === 'readflow-open-reader') {
      await toggleOverlayOnTab(tab.id, { mode: 'reader', forceOpen: true });
    } else if (info.menuItemId === 'readflow-speed-selection') {
      await toggleOverlayOnTab(tab.id, {
        mode: 'rsvp',
        forceOpen: true,
        textOverride: info.selectionText || ''
      });
    } else if (info.menuItemId === 'readflow-save-article') {
      await ensureOverlayInjected(tab.id);
      const { readflowQueue = [] } = await chrome.storage.local.get('readflowQueue');
      const filtered = readflowQueue.filter((item) => item.url !== tab.url);
      filtered.unshift({
        url: tab.url,
        title: tab.title || tab.url,
        savedAt: Date.now(),
        progress: 0,
        wordCount: 0
      });
      await chrome.storage.local.set({ readflowQueue: filtered.slice(0, 50) });
      await chrome.tabs.sendMessage(tab.id, {
        type: 'READFLOW_TOAST',
        message: 'Saved to ReadFlow Reading Queue'
      });
    }
  } catch (err) {
    console.warn('ReadFlow context menu action failed:', err);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-reader-overlay') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    await toggleOverlayOnTab(tab.id, { mode: 'reader' });
  } catch (err) {
    console.warn('ReadFlow shortcut failed:', err);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === 'READFLOW_PROGRESS') {
        const { readflowHistory = [] } = await chrome.storage.local.get('readflowHistory');
        const idx = readflowHistory.findIndex((item) => item.url === message.url);
        const entry = {
          url: message.url,
          title: message.title || message.url,
          progress: Math.max(message.progress || 0, idx >= 0 ? readflowHistory[idx].progress : 0),
          wordCount: message.wordCount || (idx >= 0 ? readflowHistory[idx].wordCount : 0),
          updatedAt: Date.now()
        };
        if (idx >= 0) readflowHistory.splice(idx, 1);
        readflowHistory.unshift(entry);
        await chrome.storage.local.set({ readflowHistory: readflowHistory.slice(0, 40) });
        sendResponse({ ok: true });
        return;
      }

      if (message.type === 'READFLOW_EXTRACT_ACTIVE') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) {
          sendResponse({ ok: false, error: 'Open an HTTP/HTTPS article tab to use ReadFlow.' });
          return;
        }
        await ensureOverlayInjected(tab.id);
        const res = await chrome.tabs.sendMessage(tab.id, { type: 'READFLOW_EXTRACT' });
        sendResponse(res);
        return;
      }

      if (message.type === 'READFLOW_LAUNCH_ACTIVE') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) {
          sendResponse({ ok: false, error: 'Open an HTTP/HTTPS article tab first.' });
          return;
        }
        const res = await toggleOverlayOnTab(tab.id, {
          mode: message.mode || 'reader',
          forceOpen: Boolean(message.forceOpen)
        });
        sendResponse(res);
        return;
      }

      if (message.type === 'READFLOW_PUSH_SETTINGS') {
        await chrome.storage.local.set({ readflowSettings: message.settings });
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id && /^https?:\/\//i.test(tab.url || '')) {
          try {
            await chrome.tabs.sendMessage(tab.id, {
              type: 'READFLOW_UPDATE_SETTINGS',
              settings: message.settings
            });
          } catch {
            // Overlay not currently injected on this tab; settings are still saved
          }
        }
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: 'Unknown message type' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});

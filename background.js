import { getData, quickSaveTab, restoreGroup, restoreSession, saveSession } from './lib.js';

function flash(text, color = '#188038') {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 1500);
}

async function run(fn) {
  try {
    await fn();
    flash('✓');
  } catch (e) {
    console.warn(e);
    flash('!', '#d93025');
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'quick-save-tab', title: 'Quick-save this tab', contexts: ['page', 'action'] });
    chrome.contextMenus.create({ id: 'save-window', title: 'Save all tabs in this window', contexts: ['page', 'action'] });
    chrome.contextMenus.create({ id: 'open-manager', title: 'Open Tab Stash manager', contexts: ['action'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'quick-save-tab') run(() => quickSaveTab(tab));
  if (info.menuItemId === 'save-window') run(() => saveSession({ windowId: tab?.windowId }));
  if (info.menuItemId === 'open-manager') chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') });
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'quick-save-tab') run(() => quickSaveTab(tab));
  if (command === 'save-window') run(() => saveSession({ windowId: tab?.windowId }));
});

// Restores run here, not in the popup: opening a window closes the popup and would cut a restore short.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'restore') return;
  (async () => {
    const { sessions } = await getData();
    const session = sessions.find((s) => s.id === msg.sessionId);
    if (!session) throw new Error('Session not found');
    if (msg.groupKey != null) {
      await restoreGroup(session.windows[msg.winIdx], msg.groupKey, { newWindow: !!msg.newWindow });
    } else {
      await restoreSession(session, { newWindow: msg.newWindow !== false });
    }
  })().then(
    () => sendResponse({ ok: true }),
    (e) => sendResponse({ ok: false, error: e.message })
  );
  return true;
});

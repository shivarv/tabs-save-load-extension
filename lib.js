// Shared storage + tab logic used by the popup, manager page and background worker.
//
// Storage layout (chrome.storage.local):
//   sessions: [{ id, name, createdAt, windows: [{ tabs: [{url,title,pinned,group}], groups: {key: {title,color,collapsed}} }] }]
//   quick:    [{ id, url, title, savedAt }]

export const GROUP_COLORS = {
  grey: '#5f6368', blue: '#1a73e8', red: '#d93025', yellow: '#f9ab00', green: '#188038',
  pink: '#d01884', purple: '#a142f4', cyan: '#007b83', orange: '#fa903e',
};

const uid = () => crypto.randomUUID();
const OWN_PREFIX = `chrome-extension://${chrome.runtime.id}/`;

export function faviconUrl(pageUrl) {
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', '32');
  return u.toString();
}

export function defaultName(date = new Date()) {
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function tabCount(session) {
  return session.windows.reduce((n, w) => n + w.tabs.length, 0);
}

// ---------- storage ----------

export async function getData() {
  const { sessions = [], quick = [] } = await chrome.storage.local.get(['sessions', 'quick']);
  return { sessions, quick };
}

async function updateSessions(fn) {
  const { sessions } = await getData();
  const next = fn(sessions) ?? sessions;
  await chrome.storage.local.set({ sessions: next });
  return next;
}

async function updateQuick(fn) {
  const { quick } = await getData();
  const next = fn(quick) ?? quick;
  await chrome.storage.local.set({ quick: next });
  return next;
}

// ---------- capture ----------

async function captureWindow(windowId) {
  const tabs = await chrome.tabs.query({ windowId });
  const groups = {};
  const out = [];
  for (const t of tabs) {
    const url = t.url || t.pendingUrl;
    if (!url || url.startsWith(OWN_PREFIX)) continue;
    let group = null;
    if (t.groupId != null && t.groupId !== -1) {
      group = String(t.groupId);
      if (!groups[group]) {
        try {
          const g = await chrome.tabGroups.get(t.groupId);
          groups[group] = { title: g.title || '', color: g.color, collapsed: g.collapsed };
        } catch {
          group = null;
        }
      }
    }
    out.push({ url, title: t.title || url, pinned: !!t.pinned, group });
  }
  return { tabs: out, groups };
}

/** Save the current window (or all windows) as a named session. Returns the session. */
export async function saveSession({ name, allWindows = false, windowId, closeAfter = false } = {}) {
  let wins;
  if (allWindows) {
    wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
  } else if (windowId != null) {
    wins = [{ id: windowId }];
  } else {
    wins = [await chrome.windows.getLastFocused({ windowTypes: ['normal'] })];
  }

  const windows = [];
  for (const w of wins) {
    const captured = await captureWindow(w.id);
    if (captured.tabs.length) windows.push(captured);
  }
  if (!windows.length) throw new Error('No tabs to save');

  const session = { id: uid(), name: (name || '').trim() || defaultName(), createdAt: Date.now(), windows };
  await updateSessions((s) => [session, ...s]);

  if (closeAfter) {
    for (const w of wins) await chrome.windows.remove(w.id).catch(() => {});
  }
  return session;
}

/** One-click save of a single tab into the Quick saves list. */
export async function quickSaveTab(tab) {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const url = tab?.url || tab?.pendingUrl;
  if (!url || url.startsWith(OWN_PREFIX)) throw new Error('This tab cannot be saved');
  const item = { id: uid(), url, title: tab.title || url, savedAt: Date.now() };
  await updateQuick((q) => [item, ...q.filter((x) => x.url !== url)]);
  return item;
}

// ---------- restore ----------

async function targetWindow(newWindow) {
  if (newWindow) {
    const w = await chrome.windows.create({ focused: true });
    return { windowId: w.id, placeholderTabId: w.tabs?.[0]?.id ?? null };
  }
  const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  return { windowId: w.id, placeholderTabId: null };
}

/** Open a list of tabs (with group info) into a window, recreating tab groups. */
async function openTabs(tabs, groups, { newWindow }) {
  if (!tabs.length) return;
  const { windowId, placeholderTabId } = await targetWindow(newWindow);
  const grouped = {};
  let first = true;
  for (const t of tabs) {
    let created;
    try {
      created = await chrome.tabs.create({ windowId, url: t.url, pinned: !!t.pinned, active: first });
      first = false;
    } catch (e) {
      console.warn('Could not open', t.url, e);
      continue;
    }
    if (t.group && !t.pinned) (grouped[t.group] ||= []).push(created.id);
  }
  if (placeholderTabId != null) await chrome.tabs.remove(placeholderTabId).catch(() => {});

  for (const [key, tabIds] of Object.entries(grouped)) {
    const info = groups?.[key] || {};
    try {
      const gid = await chrome.tabs.group({ tabIds, createProperties: { windowId } });
      await chrome.tabGroups.update(gid, {
        title: info.title || '',
        color: info.color || 'grey',
        collapsed: !!info.collapsed,
      });
    } catch (e) {
      console.warn('Could not recreate group', info, e);
    }
  }
}

/** Restore a whole session. Each saved window opens in its own window (the first may reuse the current one). */
export async function restoreSession(session, { newWindow = true } = {}) {
  for (const [i, win] of session.windows.entries()) {
    await openTabs(win.tabs, win.groups, { newWindow: newWindow || i > 0 });
  }
}

/** Restore just one tab group from a saved window. */
export async function restoreGroup(win, groupKey, { newWindow = false } = {}) {
  const tabs = win.tabs.filter((t) => t.group === groupKey);
  await openTabs(tabs, win.groups, { newWindow });
}

export async function openUrls(urls, { newWindow = false } = {}) {
  await openTabs(urls.map((url) => ({ url })), {}, { newWindow });
}

// ---------- edit ----------

export const renameSession = (id, name) =>
  updateSessions((s) => s.map((x) => (x.id === id ? { ...x, name: name.trim() || x.name } : x)));

export const deleteSession = (id) => updateSessions((s) => s.filter((x) => x.id !== id));

export const removeTabFromSession = (id, winIdx, tabIdx) =>
  updateSessions((s) =>
    s
      .map((x) => {
        if (x.id !== id) return x;
        const windows = x.windows
          .map((w, i) => (i === winIdx ? { ...w, tabs: w.tabs.filter((_, j) => j !== tabIdx) } : w))
          .filter((w) => w.tabs.length);
        return { ...x, windows };
      })
      .filter((x) => x.windows.length)
  );

export const deleteQuick = (id) => updateQuick((q) => q.filter((x) => x.id !== id));
export const clearQuick = () => updateQuick(() => []);

/** Turn the quick-saves list into a regular session. */
export async function quickToSession(name) {
  const { quick } = await getData();
  if (!quick.length) return null;
  const session = {
    id: uid(),
    name: name || `Quick saves – ${defaultName()}`,
    createdAt: Date.now(),
    windows: [{ tabs: quick.map((q) => ({ url: q.url, title: q.title, pinned: false, group: null })), groups: {} }],
  };
  await updateSessions((s) => [session, ...s]);
  return session;
}

// ---------- import / export ----------

export async function exportJson(sessionIds) {
  const { sessions, quick } = await getData();
  const data = sessionIds
    ? { sessions: sessions.filter((s) => sessionIds.includes(s.id)) }
    : { sessions, quick };
  return JSON.stringify({ app: 'tab-stash', version: 1, exportedAt: new Date().toISOString(), ...data }, null, 2);
}

function validTab(t) {
  return t && typeof t.url === 'string';
}

/** Merge an exported JSON file into storage. Returns counts of what was added. */
export async function importJson(text) {
  const parsed = JSON.parse(text);
  const inSessions = Array.isArray(parsed) ? parsed : parsed.sessions || [];
  const inQuick = Array.isArray(parsed) ? [] : parsed.quick || [];

  const sessions = inSessions
    .filter((s) => s && Array.isArray(s.windows))
    .map((s) => ({
      id: uid(),
      name: String(s.name || 'Imported session'),
      createdAt: Number(s.createdAt) || Date.now(),
      windows: s.windows
        .map((w) => ({
          tabs: (w.tabs || []).filter(validTab).map((t) => ({
            url: t.url,
            title: String(t.title || t.url),
            pinned: !!t.pinned,
            group: t.group != null ? String(t.group) : null,
          })),
          groups: w.groups && typeof w.groups === 'object' ? w.groups : {},
        }))
        .filter((w) => w.tabs.length),
    }))
    .filter((s) => s.windows.length);

  const quick = inQuick.filter(validTab).map((q) => ({
    id: uid(),
    url: q.url,
    title: String(q.title || q.url),
    savedAt: Number(q.savedAt) || Date.now(),
  }));

  await updateSessions((s) => [...sessions, ...s].sort((a, b) => b.createdAt - a.createdAt));
  if (quick.length) {
    await updateQuick((q) => {
      const seen = new Set(q.map((x) => x.url));
      return [...q, ...quick.filter((x) => !seen.has(x.url))];
    });
  }
  return { sessions: sessions.length, quick: quick.length };
}

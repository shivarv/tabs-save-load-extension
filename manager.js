import {
  GROUP_COLORS, getData, saveSession, tabCount, faviconUrl, openUrls,
  renameSession, deleteSession, removeTabFromSession, deleteQuick, clearQuick, quickToSession,
  exportJson, importJson,
} from './lib.js';
import { h, toast, timeAgo, hostOf } from './ui.js';

const $ = (id) => document.getElementById(id);
const expanded = new Set(); // session ids the user has opened
let query = '';

const restore = (msg) =>
  chrome.runtime.sendMessage({ type: 'restore', ...msg }).then((r) => r?.ok === false && toast(r.error, true));

function matches(t) {
  return !query || t.title?.toLowerCase().includes(query) || t.url.toLowerCase().includes(query);
}

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  h('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

// ---------- rows ----------

function tabRow(t, onRemove) {
  return h('div', { class: 'tab row' },
    h('img', { class: 'fav', src: faviconUrl(t.url), alt: '' }),
    t.pinned && h('span', { class: 'pin', title: 'Pinned' }, '📌'),
    h('a', { class: 'grow ellipsis', href: t.url, target: '_blank', title: t.url }, t.title || t.url),
    h('span', { class: 'host ellipsis' }, hostOf(t.url)),
    h('button', { class: 'ghost x', title: 'Remove', onclick: onRemove }, '✕'));
}

function renderQuick(quick) {
  const box = $('quick');
  box.replaceChildren();
  $('quick-count').textContent = quick.length ? `(${quick.length})` : '';
  if (!quick.length) {
    box.append(h('div', { class: 'card empty' }, 'Use “★ Quick-save current tab” in the popup, the right-click menu, or Alt+Shift+S.'));
    return;
  }
  const visible = quick.filter(matches);
  box.append(
    h('div', { class: 'card' },
      h('div', { class: 'card-head row' },
        h('div', { class: 'grow muted' }, `${visible.length} of ${quick.length} shown`),
        h('button', { onclick: () => openUrls(visible.map((q) => q.url)) }, 'Open all'),
        h('button', { onclick: async () => { const s = await quickToSession(); s && toast(`Created session “${s.name}”`); } }, 'Make session'),
        h('button', { class: 'danger', onclick: () => confirm('Clear all quick saves?') && clearQuick() }, 'Clear')),
      h('div', { class: 'card-body' },
        visible.map((q) =>
          h('div', { class: 'tab row' },
            h('img', { class: 'fav', src: faviconUrl(q.url), alt: '' }),
            h('a', { class: 'grow ellipsis', href: q.url, target: '_blank', title: q.url }, q.title),
            h('span', { class: 'host ellipsis' }, `${hostOf(q.url)} · ${timeAgo(q.savedAt)}`),
            h('button', { class: 'ghost x', title: 'Remove', onclick: () => deleteQuick(q.id) }, '✕'))))));
}

function renderWindow(session, win, winIdx) {
  const nodes = [];
  if (session.windows.length > 1) nodes.push(h('div', { class: 'win-title' }, `Window ${winIdx + 1} · ${win.tabs.length} tabs`));

  // Walk tabs in order; consecutive tabs of the same group are drawn inside one group box.
  let current = null;
  win.tabs.forEach((t, tabIdx) => {
    if (!matches(t)) return;
    const row = tabRow(t, () => removeTabFromSession(session.id, winIdx, tabIdx));
    if (!t.group) {
      current = null;
      nodes.push(row);
      return;
    }
    if (!current || current.key !== t.group) {
      const info = win.groups?.[t.group] || {};
      const color = GROUP_COLORS[info.color] || GROUP_COLORS.grey;
      const box = h('div', { class: 'group', style: { borderColor: color } },
        h('div', { class: 'group-head row' },
          h('span', { class: 'chip', style: { background: color } }, info.title || 'Untitled group'),
          h('span', { class: 'muted grow' }, `${win.tabs.filter((x) => x.group === t.group).length} tabs`),
          h('button', { class: 'ghost', onclick: () => restore({ sessionId: session.id, winIdx, groupKey: t.group, newWindow: false }) }, 'Open group here'),
          h('button', { class: 'ghost', onclick: () => restore({ sessionId: session.id, winIdx, groupKey: t.group, newWindow: true }) }, 'New window')));
      current = { key: t.group, box };
      nodes.push(box);
    }
    current.box.append(row);
  });
  return nodes;
}

function renderSession(s) {
  const hits = query ? s.windows.reduce((n, w) => n + w.tabs.filter(matches).length, 0) : null;
  if (query && !hits && !s.name.toLowerCase().includes(query)) return null;
  const open = expanded.has(s.id) || !!query;
  const groupCount = s.windows.reduce((n, w) => n + Object.keys(w.groups || {}).length, 0);

  const name = h('div', { class: 'name ellipsis', title: 'Double-click to rename' }, s.name);
  name.ondblclick = () => {
    name.contentEditable = 'true';
    name.focus();
    document.getSelection().selectAllChildren(name);
  };
  name.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); name.blur(); }
    if (e.key === 'Escape') { name.textContent = s.name; name.blur(); }
  };
  name.onblur = () => {
    if (name.contentEditable !== 'true') return;
    name.contentEditable = 'false';
    if (name.textContent.trim() && name.textContent !== s.name) renameSession(s.id, name.textContent);
  };

  const meta = [
    `${tabCount(s)} tabs`,
    s.windows.length > 1 && `${s.windows.length} windows`,
    groupCount && `${groupCount} groups`,
    new Date(s.createdAt).toLocaleString(),
    hits != null && `${hits} match${hits === 1 ? '' : 'es'}`,
  ].filter(Boolean).join(' · ');

  const card = h('div', { class: `card${open ? '' : ' collapsed'}` });
  const toggle = h('button', { class: 'ghost toggle', title: 'Show tabs' }, open ? '▾' : '▸');
  toggle.onclick = () => {
    expanded.has(s.id) ? expanded.delete(s.id) : expanded.add(s.id);
    render();
  };

  card.append(
    h('div', { class: 'card-head row' },
      toggle,
      h('div', { class: 'grow' }, name, h('div', { class: 'muted' }, meta)),
      h('button', { class: 'primary', onclick: () => restore({ sessionId: s.id, newWindow: true }) }, 'Restore'),
      h('button', { title: 'Open the tabs in the current window', onclick: () => restore({ sessionId: s.id, newWindow: false }) }, 'Open here'),
      h('button', { class: 'ghost', title: 'Export this session', onclick: async () => download(`tab-stash-${s.name.replace(/\W+/g, '-')}.json`, await exportJson([s.id])) }, '⤓'),
      h('button', { class: 'ghost danger', title: 'Delete', onclick: () => confirm(`Delete “${s.name}”?`) && deleteSession(s.id) }, '🗑')),
    open && h('div', { class: 'card-body' }, s.windows.flatMap((w, i) => renderWindow(s, w, i))));
  return card;
}

async function render() {
  const { sessions, quick } = await getData();
  renderQuick(quick);
  $('session-count').textContent = sessions.length ? `(${sessions.length})` : '';
  const box = $('sessions');
  box.replaceChildren();
  const cards = sessions.map(renderSession).filter(Boolean);
  if (!cards.length) {
    box.append(h('div', { class: 'card empty' }, query ? 'No matches.' : 'No saved sessions yet. Click “Save current window” to start.'));
  } else {
    box.append(...cards);
  }
}

// ---------- header actions ----------

$('search').addEventListener('input', (e) => {
  query = e.target.value.trim().toLowerCase();
  render();
});

async function save(allWindows) {
  try {
    const s = await saveSession({ allWindows });
    toast(`Saved “${s.name}” (${tabCount(s)} tabs)`);
  } catch (e) {
    toast(e.message, true);
  }
}
$('save-window').onclick = () => save(false);
$('save-all').onclick = () => save(true);
$('export').onclick = async () => download(`tab-stash-${stamp()}.json`, await exportJson());
$('import').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const r = await importJson(await file.text());
    toast(`Imported ${r.sessions} session(s), ${r.quick} quick save(s)`);
  } catch (err) {
    toast(`Import failed: ${err.message}`, true);
  }
};

// Re-render whenever anything (popup, shortcut, context menu) changes storage.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.sessions || changes.quick)) render();
});

render();

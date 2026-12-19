import { getData, saveSession, quickSaveTab, tabCount } from './lib.js';
import { h, toast, timeAgo } from './ui.js';

const $ = (id) => document.getElementById(id);

async function renderRecent() {
  const { sessions, quick } = await getData();
  const list = $('recent');
  list.replaceChildren();
  if (!sessions.length) {
    list.append(h('div', { class: 'empty' }, 'Nothing saved yet.'));
  }
  for (const s of sessions.slice(0, 5)) {
    list.append(
      h('div', { class: 'session row' },
        h('div', { class: 'grow' },
          h('div', { class: 'name ellipsis', title: s.name }, s.name),
          h('div', { class: 'muted' }, `${tabCount(s)} tabs · ${timeAgo(s.createdAt)}`)),
        h('button', { title: 'Open in a new window', onclick: () => chrome.runtime.sendMessage({ type: 'restore', sessionId: s.id, newWindow: true }) }, 'Restore'))
    );
  }
  if (quick.length) {
    list.append(h('div', { class: 'muted', style: { marginTop: '4px' } }, `★ ${quick.length} quick-saved tab(s) — see manager`));
  }
}

async function doSave(allWindows) {
  try {
    const session = await saveSession({
      name: $('name').value,
      allWindows,
      closeAfter: $('close-after').checked,
    });
    $('name').value = '';
    toast(`Saved “${session.name}” (${tabCount(session)} tabs)`);
    renderRecent();
  } catch (e) {
    toast(e.message, true);
  }
}

$('save-window').onclick = () => doSave(false);
$('save-all').onclick = () => doSave(true);
$('quick-save').onclick = async () => {
  try {
    const item = await quickSaveTab();
    toast(`★ Saved “${item.title}”`);
    renderRecent();
  } catch (e) {
    toast(e.message, true);
  }
};
$('open-manager').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') });
$('name').addEventListener('keydown', (e) => e.key === 'Enter' && doSave(false));

renderRecent();

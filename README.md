# Tab Stash: save and restore Chrome tabs

A Chrome extension (Manifest V3) that saves your open tabs, including tab groups, as named sessions and reopens them whenever you want.

## Features

- **Save this window** or **Save all windows** as a named session. Saves URLs, titles, pinned state and **tab groups** (name, color, collapsed).
- **Optionally close the tabs** once they're saved, to clear your browser.
- **★ One-click quick-save** of the current tab into a "Quick saves" list:
  - the popup button
  - the right-click menu → *Quick-save this tab*
  - the keyboard shortcut **Alt+Shift+S**
- **Restore** a session in a new window or into the current window. Tab groups are rebuilt. A session that spanned several windows reopens as several windows.
- **Manager page** (popup → *Open manager*):
  - every session, which you can expand to see its tabs laid out by **tab group** with group colors
  - open a single group, or click any single tab
  - search across all titles and URLs
  - double-click a session name to rename it, and remove single tabs or whole sessions
  - Quick saves: *Open all*, *Make session*, *Clear*
- **Export / Import JSON**: back up everything, or export one session (⤓), then import it on another machine.
- **Alt+Shift+W** saves the current window as a session.

## Install (developer mode)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder.
4. Pin the extension from the puzzle-piece menu.

To change keyboard shortcuts, go to `chrome://extensions/shortcuts`.

## Data

Everything is stored locally in `chrome.storage.local`. Nothing is synced or sent anywhere. The export format looks like this:

```json
{
  "app": "tab-stash",
  "version": 1,
  "sessions": [
    {
      "id": "…", "name": "Research", "createdAt": 1734567890000,
      "windows": [{
        "tabs": [{ "url": "https://…", "title": "…", "pinned": false, "group": "12" }],
        "groups": { "12": { "title": "Papers", "color": "blue", "collapsed": false } }
      }]
    }
  ],
  "quick": [{ "id": "…", "url": "https://…", "title": "…", "savedAt": 1734567890000 }]
}
```

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension config, permissions and shortcuts |
| `lib.js` | Storage, capture, restore and import/export logic |
| `background.js` | Context menus, keyboard shortcuts, runs restores |
| `popup.html/js` | Toolbar popup |
| `manager.html/js` | Full view of all saved items |
| `ui.js`, `styles.css` | Shared UI helpers and styles (light and dark) |

// MAXI Plateforme — application de bureau (processus principal)
'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const ICON = path.join(__dirname, 'renderer', 'icon.png');
let win = null, tray = null, quitting = false;

// Une seule instance de l'application
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => showWindow());
app.setAppUserModelId('dz.maxi.plateforme'); // nécessaire pour les notifications Windows

// Configuration Supabase : config.json livré avec l'application, remplaçable dans %APPDATA%\MAXI Plateforme\config.json
function loadConfig() {
  const user = path.join(app.getPath('userData'), 'config.json');
  const bundled = path.join(__dirname, 'config.json');
  for (const p of [user, bundled]) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch {} }
  return {};
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600, show: false,
    title: 'MAXI Plateforme', icon: ICON, autoHideMenuBar: true, backgroundColor: '#0b3d91',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  // Fermer la fenêtre = réduire dans la zone de notification (les notifications continuent)
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  // Liens externes ouverts dans le navigateur
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:|^mailto:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.webContents.on('context-menu', (e, p) => {
    const items = [];
    if (p.misspelledWord) { p.dictionarySuggestions.slice(0, 5).forEach(s => items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) })); if (items.length) items.push({ type: 'separator' }); }
    if (p.isEditable) items.push({ role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' });
    else if (p.selectionText) items.push({ role: 'copy', label: 'Copier' });
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
}
function showWindow() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('MAXI Plateforme');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir MAXI Plateforme', click: showWindow },
    { label: 'Nouveau message', click: () => { showWindow(); win.webContents.send('maxi:compose'); } },
    { type: 'separator' },
    { label: 'Démarrer avec Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
      click: i => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }) },
    { type: 'separator' },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

app.whenReady().then(() => {
  createWindow(); createTray();
  // Au premier lancement : démarrage automatique avec Windows (pour recevoir les notifications)
  const flag = path.join(app.getPath('userData'), '.first-run');
  if (!fs.existsSync(flag)) { try { app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); fs.writeFileSync(flag, '1'); } catch {} }
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', e => e.preventDefault());

// ---------- IPC ----------
ipcMain.handle('maxi:config', () => loadConfig());
ipcMain.handle('maxi:version', () => app.getVersion());

ipcMain.on('maxi:notify', (e, n) => {
  if (!Notification.isSupported()) return;
  const notif = new Notification({ title: n.title, body: n.body, icon: ICON, urgency: n.priority === 2 ? 'critical' : 'normal', timeoutType: n.priority === 2 ? 'never' : 'default' });
  notif.on('click', () => { showWindow(); win.webContents.send('maxi:open-message', n.messageId); });
  notif.show();
  if (n.priority > 0 && win && !win.isFocused()) win.flashFrame(true);
});
ipcMain.on('maxi:badge', (e, count) => {
  if (!win) return;
  tray && tray.setToolTip(count ? `MAXI Plateforme — ${count} non lu(s)` : 'MAXI Plateforme');
  if (process.platform === 'win32') {
    win.setOverlayIcon(count ? badgeIcon(count) : null, count ? `${count} non lus` : '');
  } else app.setBadgeCount(count);
});
function badgeIcon(n) {
  // petite pastille rouge dessinée en SVG
  const t = n > 99 ? '99+' : String(n);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#dc2626"/><text x="16" y="21" font-family="Segoe UI,Arial" font-size="${t.length > 2 ? 11 : 15}" font-weight="700" fill="#fff" text-anchor="middle">${t}</text></svg>`;
  return nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
}

// Archivage : écrit les mails et pièces jointes dans Documents\nom.prenom
const safe = s => String(s).replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'sans_titre';
ipcMain.handle('maxi:archive', async (e, job) => {
  const root = path.join(app.getPath('documents'), safe(job.folder));
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const base = path.join(root, `Archive_${stamp}`);
  fs.mkdirSync(base, { recursive: true });
  let done = 0;
  for (const m of job.messages) {
    const dir = path.join(base, safe(m.folderLabel), safe(`${m.date}_${m.id}_${m.subject}`));
    fs.mkdirSync(dir, { recursive: true });
    for (const a of m.attachments) {
      const res = await fetch(a.url);
      if (!res.ok) throw new Error(`Téléchargement impossible : ${a.filename}`);
      fs.writeFileSync(path.join(dir, safe(a.filename)), Buffer.from(await res.arrayBuffer()));
    }
    fs.writeFileSync(path.join(dir, 'message.html'), m.html, 'utf8');
    done++;
    e.sender.send('maxi:archive-progress', { done, total: job.messages.length });
  }
  fs.writeFileSync(path.join(base, 'index.html'), job.index, 'utf8');
  return { path: base, count: done };
});
ipcMain.handle('maxi:open-path', (e, p) => shell.openPath(p));

// Enregistrer une pièce jointe (boîte "Enregistrer sous")
ipcMain.handle('maxi:save-file', async (e, { url, filename }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), safe(filename)) });
  if (r.canceled || !r.filePath) return null;
  const res = await fetch(url); if (!res.ok) throw new Error('Téléchargement impossible');
  fs.writeFileSync(r.filePath, Buffer.from(await res.arrayBuffer()));
  return r.filePath;
});
// Ouvrir directement une pièce jointe (Word, Excel…) avec le logiciel installé
ipcMain.handle('maxi:open-file', async (e, { url, filename }) => {
  const dir = path.join(app.getPath('temp'), 'maxi-plateforme'); fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, `${Date.now()}_${safe(filename)}`);
  const res = await fetch(url); if (!res.ok) throw new Error('Téléchargement impossible');
  fs.writeFileSync(p, Buffer.from(await res.arrayBuffer()));
  return shell.openPath(p);
});

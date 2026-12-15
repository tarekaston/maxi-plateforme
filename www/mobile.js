/* MAXI Plateforme — pont mobile (Android / iPhone)
 * Dans l'application Android/iOS (Capacitor) : notifications du téléphone, archivage dans Documents, ouverture des fichiers.
 * Dans le navigateur (iPhone « Ajouter à l'écran d'accueil ») : notifications web, archivage en fichier ZIP.
 */
(function () {
  'use strict';
  const Cap = window.Capacitor;
  const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const P = native ? Cap.Plugins : {};
  const listeners = { progress: [], open: [], compose: [] };
  const safe = s => String(s).replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'sans_titre';
  const b64 = async blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  let notifId = 1;

  async function askPermission() {
    try {
      if (native && P.LocalNotifications) {
        const p = await P.LocalNotifications.checkPermissions();
        if (p.display !== 'granted') await P.LocalNotifications.requestPermissions();
        await P.LocalNotifications.createChannel?.({ id: 'mails', name: 'Nouveaux mails', importance: 4, sound: 'default', vibration: true });
        await P.LocalNotifications.createChannel?.({ id: 'urgent', name: 'Mails très urgents', importance: 5, sound: 'default', vibration: true });
        P.LocalNotifications.addListener('localNotificationActionPerformed', a => {
          const id = a.notification?.extra?.messageId; if (id) listeners.open.forEach(cb => cb(id));
        });
      } else if ('Notification' in window && Notification.permission === 'default') {
        // sur iPhone, la permission doit être demandée après un geste de l'utilisateur
        document.addEventListener('click', function once() { Notification.requestPermission(); document.removeEventListener('click', once); });
      }
    } catch {}
  }

  window.maxi = {
    platform: native ? Cap.getPlatform() : 'web',
    config: async () => window.MAXI_CONFIG || {},
    version: async () => { try { if (native && P.App) return (await P.App.getInfo()).version; } catch {} return '1.1.0'; },

    notify(n) {
      try {
        if (native && P.LocalNotifications) {
          P.LocalNotifications.schedule({ notifications: [{ id: notifId++, title: n.title, body: n.body, channelId: n.priority === 2 ? 'urgent' : 'mails', extra: { messageId: n.messageId } }] });
        } else if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
          const opts = { body: n.body, icon: 'icon-192.png', tag: 'maxi-' + (n.messageId || Date.now()) };
          if (navigator.serviceWorker?.controller) navigator.serviceWorker.ready.then(r => r.showNotification(n.title, opts));
          else new Notification(n.title, opts);
        }
        if (navigator.vibrate) navigator.vibrate(n.priority === 2 ? [300, 150, 300, 150, 300] : [200]);
      } catch {}
    },
    badge(count) { try { if (navigator.setAppBadge) count ? navigator.setAppBadge(count) : navigator.clearAppBadge(); } catch {} },

    // Archivage : sur téléphone dans Documents/nom.prenom ; dans le navigateur, un fichier ZIP
    async archive(job) {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const base = `${safe(job.folder)}/Archive_${stamp}`;
      let done = 0;
      if (native && P.Filesystem) {
        const write = (path, data, text) => P.Filesystem.writeFile({ path, data, directory: 'DOCUMENTS', recursive: true, ...(text ? { encoding: 'utf8' } : {}) });
        for (const m of job.messages) {
          const dir = `${base}/${safe(m.folderLabel)}/${safe(`${m.date}_${m.id}_${m.subject}`)}`;
          for (const a of m.attachments) {
            const r = await fetch(a.url); if (!r.ok) throw new Error('Téléchargement impossible : ' + a.filename);
            await write(`${dir}/${safe(a.filename)}`, await b64(await r.blob()));
          }
          await write(`${dir}/message.html`, m.html, true);
          done++; listeners.progress.forEach(cb => cb({ done, total: job.messages.length }));
        }
        await write(`${base}/index.html`, job.index, true);
        return { path: `Documents/${base}`, count: done };
      }
      if (!window.JSZip) throw new Error('Archivage indisponible.');
      const zip = new JSZip();
      for (const m of job.messages) {
        const dir = `${base}/${safe(m.folderLabel)}/${safe(`${m.date}_${m.id}_${m.subject}`)}`;
        for (const a of m.attachments) {
          const r = await fetch(a.url); if (!r.ok) throw new Error('Téléchargement impossible : ' + a.filename);
          zip.file(`${dir}/${safe(a.filename)}`, await r.blob());
        }
        zip.file(`${dir}/message.html`, m.html);
        done++; listeners.progress.forEach(cb => cb({ done, total: job.messages.length }));
      }
      zip.file(`${base}/index.html`, job.index);
      const blob = await zip.generateAsync({ type: 'blob' });
      const name = `${safe(job.folder)}_archive_${stamp}.zip`;
      const file = new File([blob], name, { type: 'application/zip' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name }); // iPhone : « Enregistrer dans Fichiers »
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      }
      return { path: name, count: done };
    },
    async openPath() {},

    // Pièces jointes : enregistrer / ouvrir avec une autre application du téléphone
    async saveFile({ url, filename }) {
      if (native && P.Filesystem) {
        const r = await fetch(url); if (!r.ok) throw new Error('Téléchargement impossible');
        const path = `MAXI/${safe(filename)}`;
        await P.Filesystem.writeFile({ path, data: await b64(await r.blob()), directory: 'DOCUMENTS', recursive: true });
        return 'Documents/' + path;
      }
      window.open(url, '_blank'); return null;
    },
    async openFile({ url, filename }) {
      if (native && P.Filesystem && P.Share) {
        const r = await fetch(url); if (!r.ok) throw new Error('Téléchargement impossible');
        const res = await P.Filesystem.writeFile({ path: `maxi/${Date.now()}_${safe(filename)}`, data: await b64(await r.blob()), directory: 'CACHE', recursive: true });
        await P.Share.share({ title: filename, files: [res.uri], dialogTitle: 'Ouvrir avec…' });
        return '';
      }
      window.open(url, '_blank'); return '';
    },

    onArchiveProgress: cb => listeners.progress.push(cb),
    onOpenMessage: cb => listeners.open.push(cb),
    onCompose: cb => listeners.compose.push(cb),
  };

  askPermission();
  if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Au retour au premier plan, l'application se met à jour
  if (native && P.App) P.App.addListener('appStateChange', s => { if (s.isActive) window.dispatchEvent(new Event('online')); });
})();

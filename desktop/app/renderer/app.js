/* MAXI Plateforme — application PC (Supabase) */
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const S = { me: null, users: [], folder: 'inbox', view: 'mail', list: [], selected: new Set(), current: null, counts: {}, channel: null, domain: 'maxi.com' };
const FOLDERS = { inbox: 'Boîte de réception', unread: 'Non lus', urgent: 'Urgents', sent: 'Envoyés', trash: 'Corbeille' };
const PRIO = ['', 'Urgent', 'Très urgent'];
const PURIFY = { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed'], FORBID_ATTR: ['srcset'] };
let sb = null;

// ---------- utilitaires ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = b => b < 1024 ? b + ' o' : b < 1048576 ? (b / 1024).toFixed(0) + ' Ko' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' Mo' : (b / 1073741824).toFixed(2) + ' Go';
function fmtDate(s, long) {
  const d = new Date(s), now = new Date();
  if (long) return d.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}
const initials = u => ((u.prenom || '?')[0] + (u.nom || '?')[0]).toUpperCase();
const fileKind = n => { const e = n.split('.').pop().toLowerCase();
  if (/^docx?$/.test(e)) return ['w', 'WORD']; if (/^(xlsx?|xlsm|csv)$/.test(e)) return ['x', 'EXCEL']; if (/^pptx?$/.test(e)) return ['p', 'PPT'];
  if (/^(png|jpe?g|gif|bmp|webp)$/.test(e)) return ['i', 'IMG']; if (e === 'pdf') return ['f', 'PDF']; return ['o', e.toUpperCase().slice(0, 4)]; };
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const storageName = n => { const i = n.lastIndexOf('.'); const b = slug(i > 0 ? n.slice(0, i) : n).slice(0, 60) || 'fichier'; const x = i > 0 ? n.slice(i + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : ''; return x ? `${b}.${x}` : b; };
function frError(m) {
  if (/Invalid login credentials/i.test(m)) return 'Adresse ou mot de passe incorrect.';
  if (/banned/i.test(m)) return 'Compte désactivé. Contactez l\'administrateur.';
  if (/Failed to fetch|NetworkError|fetch failed/i.test(m)) return 'Pas de connexion Internet. Vérifiez votre réseau puis réessayez.';
  if (/JWT|session/i.test(m)) return 'Session expirée, reconnectez-vous.';
  return m;
}
async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { if (/JWT expired|not authenticated/i.test(error.message)) await sb.auth.refreshSession(); throw new Error(frError(error.message)); }
  return data;
}
async function signedUrl(path, secs = 600) {
  const { data, error } = await sb.storage.from('attachments').createSignedUrl(path, secs);
  if (error) throw new Error('Fichier inaccessible : ' + error.message); return data.signedUrl;
}
async function removeFiles(paths) { if (paths && paths.length) await sb.storage.from('attachments').remove(paths); }
function toast(html, cls = '', onclick, ms) {
  const t = document.createElement('div'); t.className = 'toast ' + cls; t.innerHTML = html;
  t.onclick = () => { onclick && onclick(); t.remove(); };
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), ms || (cls === 'p2' ? 15000 : 6000));
}
const showM = id => $(id).classList.remove('hidden'), hideM = id => $(id).classList.add('hidden');
document.addEventListener('click', e => { const c = e.target.closest('[data-close]'); if (c) c.closest('.modal').classList.add('hidden'); });

// ---------- démarrage & connexion ----------
async function boot() {
  const cfg = window.maxi ? await window.maxi.config() : (window.MAXI_CONFIG || {});
  if (window.maxi) $('#appVersion').textContent = 'Version ' + await window.maxi.version();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) { showM('#login'); $('#lErr').textContent = 'Configuration manquante (config.json).'; return; }
  S.domain = '';
  sb = supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'maxi-auth' } });
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { S.me = null; hideM('#app'); hideM('#setup'); $('#lEmail').value = localStorage.getItem('maxi_last_login') || ''; showM('#login'); } });
  const { data } = await sb.auth.getSession();
  if (data.session) return start();
  await showLoginOrSetup();
}
// Écran de connexion, ou création d'une société au tout premier lancement sur ce PC
async function showLoginOrSetup() {
  hideM('#app');
  if (localStorage.getItem('maxi_last_login')) { hideM('#setup'); showM('#login'); }
  else { hideM('#login'); showM('#setup'); }
}
$('#toSetup').onclick = e => { e.preventDefault(); hideM('#login'); showM('#setup'); };
$('#toLogin').onclick = e => { e.preventDefault(); hideM('#setup'); showM('#login'); };
const sf = $('#setupForm'); let domainTouched = false;
sf.domain.addEventListener('input', () => domainTouched = true);
sf.oninput = () => {
  if (!domainTouched && sf.company.value) sf.domain.value = slug(sf.company.value).replace(/-/g, '') + '.com';
  $('#setupMail').textContent = `${slug(sf.nom.value) || 'nom'}.${slug(sf.prenom.value) || 'prenom'}@${sf.domain.value.trim().toLowerCase() || 'domaine'}`;
};
sf.onsubmit = async e => {
  e.preventDefault(); $('#sErr').textContent = '';
  if (sf.password.value !== sf.confirm.value) return $('#sErr').textContent = 'Les deux mots de passe ne correspondent pas.';
  const btn = sf.querySelector('button'); btn.disabled = true; btn.textContent = 'Création…';
  try {
    const { data: u, error } = await sb.rpc('register_company', { p_company: sf.company.value, p_domain: sf.domain.value, p_nom: sf.nom.value, p_prenom: sf.prenom.value, p_service: sf.service.value, p_password: sf.password.value });
    if (error) throw error;
    const r = await sb.auth.signInWithPassword({ email: u.email, password: sf.password.value }); if (r.error) throw r.error;
    localStorage.setItem('maxi_last_login', u.email);
    hideM('#setup'); toast(`✅ Espace « ${esc(u.company)} » créé<small>Votre identifiant : ${esc(u.email)} — retenez-le.</small>`, '', null, 20000);
    await start(); showView('admin');
  } catch (err) { $('#sErr').textContent = frError(err.message); }
  finally { btn.disabled = false; btn.textContent = 'Créer l\'espace de la société'; }
};
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#lErr').textContent = '';
  let email = $('#lEmail').value.trim().toLowerCase();
  if (email && !email.includes('@')) { const last = localStorage.getItem('maxi_last_login') || ''; if (!last.includes('@')) { $('#lErr').textContent = 'Saisissez votre identifiant complet : nom.prenom@domaine-de-votre-societe'; return; } email += '@' + last.split('@')[1]; }
  const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Connexion…';
  try {
    const { error } = await sb.auth.signInWithPassword({ email, password: $('#lPwd').value });
    if (error) throw error;
    $('#lPwd').value = ''; localStorage.setItem('maxi_last_login', email); await start();
  } catch (err) { $('#lErr').textContent = frError(err.message); }
  finally { btn.disabled = false; btn.textContent = 'Se connecter'; }
};
async function logout() {
  try { S.channel && sb.removeChannel(S.channel); } catch {}
  await sb.auth.signOut(); window.maxi && window.maxi.badge(0);
}
async function start() {
  try {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return showM('#login');
    const { data: me, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (!me || !me.active) { await sb.auth.signOut(); hideM('#setup'); $('#lErr').textContent = 'Compte désactivé ou inexistant. Contactez l\'administrateur.'; return showM('#login'); }
    S.me = me;
    const { data: co } = await sb.from('companies').select('id,name,domain').eq('id', me.company_id).maybeSingle();
    S.company = co || { name: '', domain: me.email.split('@')[1] }; S.domain = S.company.domain;
    $('#coName').textContent = S.company.name || 'MAXI'; $('#coLogo').textContent = (S.company.name || 'M').trim()[0].toUpperCase();
    document.title = (S.company.name ? S.company.name + ' — ' : '') + 'MAXI Plateforme';
    hideM('#login'); hideM('#setup'); showM('#app');
    $('#meName').textContent = `${me.prenom} ${me.nom}`; $('#meMail').textContent = me.email;
    $('#avatarBtn').textContent = initials(me);
    $$('.admin-only').forEach(x => x.classList.toggle('hidden', me.role !== 'admin'));
    await loadUsers();
    if (me.must_change) pwdDialog(true);
    connectRealtime(); await refreshCounts(); await loadList();
  } catch (err) { toast(esc(frError(err.message)), 'p2'); showM('#login'); }
}
async function loadUsers() {
  const { data, error } = await sb.from('profiles').select('id,nom,prenom,email,service,fonction,role,active').eq('active', true).order('nom').order('prenom');
  if (error) throw error; S.users = data;
}

// ---------- navigation ----------
$('#folders').onclick = e => {
  const a = e.target.closest('a'); if (!a) return;
  $('#sidebar').classList.remove('open');
  if (a.dataset.folder) { S.folder = a.dataset.folder; showView('mail'); S.selected.clear(); loadList(); closeReader(); }
  else showView(a.dataset.view);
};
function showView(v) {
  S.view = v;
  $('#mailView').classList.toggle('hidden', v !== 'mail'); $('#annuaireView').classList.toggle('hidden', v !== 'annuaire'); $('#adminView').classList.toggle('hidden', v !== 'admin');
  $$('#folders a').forEach(a => a.classList.toggle('active', v === 'mail' ? a.dataset.folder === S.folder : a.dataset.view === v));
  if (v === 'annuaire') loadUsers().then(renderAnnuaire); if (v === 'admin') renderAdmin();
}
$('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
$('#avatarBtn').onclick = e => { e.stopPropagation(); $('#userDrop').classList.toggle('hidden'); };
document.addEventListener('click', () => $('#userDrop').classList.add('hidden'));
$('#userDrop').onclick = e => {
  const a = e.target.dataset.act; if (!a) return;
  if (a === 'logout') logout(); if (a === 'pwd') pwdDialog(false); if (a === 'archive') archiveDialog(false);
  if (a === 'refresh') { loadUsers(); refreshCounts(); loadList(); }
};
$('#quotaBox').onclick = () => archiveDialog(false);
let searchT; $('#search').oninput = () => { clearTimeout(searchT); searchT = setTimeout(() => { if (S.view !== 'mail') showView('mail'); loadList(); }, 300); };

// ---------- compteurs & quota ----------
async function refreshCounts() {
  const c = await rpc('mail_counts'); S.counts = c;
  $('#cInbox').textContent = c.unread || ''; $('#cUrgent').textContent = c.urgent || ''; $('#cTrash').textContent = c.trash || '';
  document.title = (c.unread ? `(${c.unread}) ` : '') + (S.company?.name ? S.company.name + ' — ' : '') + 'MAXI Plateforme';
  $('#bellDot').classList.toggle('hidden', !c.unread);
  window.maxi && window.maxi.badge(c.unread || 0);
  renderQuota(c.quota);
}
let archivePrompted = false;
function renderQuota(q) {
  const pct = Number(q.percent) || 0;
  $('#quotaBar').style.width = Math.min(100, pct) + '%';
  $('#quotaTxt').textContent = `${fmtSize(q.used)} utilisés sur ${fmtSize(q.quota)} (${pct} %)`;
  $('#quotaBox').classList.toggle('warn', pct >= 80 && !q.full); $('#quotaBox').classList.toggle('full', q.full);
  if (q.full && !archivePrompted) { archivePrompted = true; archiveDialog(true); }
}

// ---------- liste des messages ----------
async function loadList() {
  $('#folderTitle').textContent = FOLDERS[S.folder];
  $$('#folders a').forEach(a => a.classList.toggle('active', a.dataset.folder === S.folder));
  const q = $('#search').value.trim();
  S.list = await rpc('mail_list', { p_folder: S.folder, p_q: q || null });
  renderList(); renderBulk();
}
function renderList() {
  const ul = $('#mailList');
  if (!S.list.length) { ul.innerHTML = `<div class="empty">${S.folder === 'trash' ? 'La corbeille est vide' : 'Aucun message'}</div>`; return; }
  ul.innerHTML = S.list.map(m => {
    const who = S.folder === 'sent' ? 'À : ' + (m.to_names || '') : `${m.s_prenom} ${m.s_nom}`;
    return `<li data-id="${m.box_id}" class="${m.is_read ? '' : 'unread'} p${m.priority} ${S.current === m.box_id ? 'sel' : ''}">
      <input type="checkbox" ${S.selected.has(m.box_id) ? 'checked' : ''}>
      <div class="body"><div class="top"><span class="from">${esc(who)}</span><span class="date">${m.n_att ? '📎 ' : ''}${fmtDate(m.created_at)}</span></div>
      <div class="subj">${m.priority ? `<span class="badge p${m.priority}">${PRIO[m.priority]}</span>` : ''}${esc(m.subject)}</div>
      <div class="snip">${esc((m.snippet || '').trim())}</div></div></li>`;
  }).join('');
}
$('#mailList').onclick = e => {
  const li = e.target.closest('li'); if (!li) return; const id = +li.dataset.id;
  if (e.target.type === 'checkbox') { e.target.checked ? S.selected.add(id) : S.selected.delete(id); renderBulk(); return; }
  openMessage(id).catch(err => toast(esc(err.message), 'p2'));
};
$('#selAll').onchange = e => { S.selected = new Set(e.target.checked ? S.list.map(m => m.box_id) : []); renderList(); renderBulk(); };
function renderBulk() {
  const n = S.selected.size, b = $('#bulk'); $('#selAll').checked = !!n && n === S.list.length;
  let h = '';
  if (n) h = S.folder === 'trash'
    ? `<button class="btn sm" data-a="restore">↺ Récupérer (${n})</button><button class="btn sm danger" data-a="delete">Supprimer définitivement</button>`
    : `<button class="btn sm" data-a="read">Lu</button><button class="btn sm" data-a="unread">Non lu</button><button class="btn sm danger" data-a="trash">🗑 Supprimer (${n})</button>`;
  if (S.folder === 'trash' && S.list.length) h += `<button class="btn sm danger" data-a="empty">Vider la corbeille</button>`;
  b.innerHTML = h;
}
$('#bulk').onclick = e => { const a = e.target.dataset.a; if (a) doAction(a, [...S.selected]); };
async function doAction(a, ids) {
  try {
    if (a === 'empty' && !confirm('Vider la corbeille ? Les messages seront supprimés définitivement.')) return;
    if (a === 'delete' && !confirm(`Supprimer définitivement ${ids.length} message(s) ? Cette action est irréversible.`)) return;
    const paths = await rpc('mail_action', { p_ids: ids, p_action: a });
    await removeFiles(paths);
    if (a === 'trash') toast(`${ids.length} message(s) déplacé(s) dans la corbeille`); if (a === 'restore') toast(`${ids.length} message(s) récupéré(s)`);
    if (a === 'empty') toast('Corbeille vidée'); if (a === 'delete') toast('Supprimé définitivement');
    if (['trash', 'restore', 'delete', 'empty'].includes(a) && (a === 'empty' || ids.includes(S.current))) closeReader();
    S.selected.clear(); await loadList(); refreshCounts();
  } catch (err) { toast(esc(err.message), 'p2'); }
}

// ---------- lecture ----------
function closeReader() { S.current = null; $('#reader').innerHTML = '<div class="empty">Sélectionnez un message pour le lire</div>'; $('#mailView').classList.remove('reading'); }
async function openMessage(boxId) {
  const m = await rpc('mail_get', { p_box: boxId }); S.current = boxId; S.msg = m;
  const names = arr => arr.map(u => `${esc(u.prenom)} ${esc(u.nom)} <span class="muted">&lt;${esc(u.email)}&gt;</span>`).join(', ');
  const trash = m.folder === 'trash';
  $('#reader').innerHTML = `<div class="reader-inner">
    <div class="r-actions">
      <button class="btn back-btn" data-r="back">← Retour</button>
      ${trash ? `<button class="btn" data-r="restore">↺ Récupérer</button><button class="btn danger" data-r="delete">Supprimer définitivement</button>`
      : `<button class="btn" data-r="reply">↩ Répondre</button><button class="btn" data-r="replyAll">↩↩ Répondre à tous</button><button class="btn" data-r="forward">➦ Transférer</button><button class="btn danger" data-r="trash">🗑 Supprimer</button>`}
    </div>
    <h1>${m.priority ? `<span class="badge p${m.priority}">${PRIO[m.priority]}</span>` : ''}${esc(m.subject)}</h1>
    <div class="meta"><span class="avatar">${initials({ prenom: m.s_prenom, nom: m.s_nom })}</span><div class="lines">
      <b>${esc(m.s_prenom)} ${esc(m.s_nom)}</b> <span class="muted">&lt;${esc(m.s_email)}&gt;</span><br>
      À : ${names(m.to)}<br>${m.cc.length ? 'CC : ' + names(m.cc) + '<br>' : ''}<span class="muted">${fmtDate(m.created_at, true)}</span></div></div>
    <div class="mail-body">${DOMPurify.sanitize(m.body, PURIFY)}</div>
    ${m.attachments.length ? `<div class="atts">${m.attachments.map((a, i) => { const [k, l] = fileKind(a.filename);
      return `<div class="att" data-att="${i}"><span class="ic ${k}">${l}</span><span><span class="nm">${esc(a.filename)}</span><small>${fmtSize(a.size)}</small>
        <span class="acts"><button data-open="${i}">Ouvrir</button><button data-save="${i}">Enregistrer</button></span>${k === 'i' ? `<img class="att-img" data-prev="${i}" alt="">` : ''}</span></div>`; }).join('')}</div>` : ''}
  </div>`;
  // aperçu des images
  $$('#reader [data-prev]').forEach(async img => { try { img.src = await signedUrl(m.attachments[+img.dataset.prev].path); } catch {} });
  $('#mailView').classList.add('reading');
  const it = S.list.find(x => x.box_id === boxId); if (it && !it.is_read) { it.is_read = true; refreshCounts(); }
  renderList();
}
$('#reader').onclick = async e => {
  const t = e.target;
  if (t.dataset.open !== undefined || t.dataset.save !== undefined) {
    const a = S.msg.attachments[+(t.dataset.open ?? t.dataset.save)];
    try {
      const url = await signedUrl(a.path);
      if (!window.maxi) { window.open(url); return; }
      if (t.dataset.open !== undefined) { toast('Ouverture de ' + esc(a.filename) + '…'); const r = await window.maxi.openFile({ url, filename: a.filename }); if (r) toast(esc(r), 'p1'); }
      else { const p = await window.maxi.saveFile({ url, filename: a.filename }); if (p) toast('✅ Enregistré : ' + esc(p)); }
    } catch (err) { toast(esc(err.message), 'p2'); }
    return;
  }
  const r = t.closest('[data-r]')?.dataset.r; if (!r) return; const m = S.msg;
  if (r === 'back') return closeReader();
  if (['trash', 'restore', 'delete'].includes(r)) return doAction(r, [S.current]);
  const quote = `<p><br></p><blockquote><p><b>De :</b> ${esc(m.s_prenom)} ${esc(m.s_nom)} &lt;${esc(m.s_email)}&gt;<br><b>Date :</b> ${fmtDate(m.created_at, true)}<br><b>Objet :</b> ${esc(m.subject)}</p>${DOMPurify.sanitize(m.body, PURIFY)}</blockquote>`;
  const strip = s => s.replace(/^((RE|TR|FW)\s*:\s*)+/i, '');
  if (r === 'reply') compose({ to: [m.sender_id], subject: 'RE : ' + strip(m.subject), body: quote, reply_to: m.id });
  if (r === 'replyAll') compose({ to: [m.sender_id, ...m.to.map(u => u.id)].filter(id => id !== S.me.id), cc: m.cc.map(u => u.id).filter(id => id !== S.me.id), subject: 'RE : ' + strip(m.subject), body: quote, reply_to: m.id });
  if (r === 'forward') compose({ subject: 'TR : ' + strip(m.subject), body: quote, forward_from: m.id, fwdAtts: m.attachments });
};

// ---------- sélecteur de destinataires ----------
function makePicker(el) {
  const sel = []; el.innerHTML = '<input placeholder="Tapez un nom ou un service…">';
  const input = el.querySelector('input'); let box = null, idx = 0, matches = [];
  const render = () => { el.querySelectorAll('.chip').forEach(c => c.remove());
    sel.forEach(id => { const u = S.users.find(x => x.id === id); if (!u) return; const c = document.createElement('span'); c.className = 'chip';
      c.innerHTML = `${esc(u.prenom)} ${esc(u.nom)}<button type="button" title="Retirer">✕</button>`; c.querySelector('button').onclick = () => { sel.splice(sel.indexOf(id), 1); render(); };
      el.insertBefore(c, input); }); };
  const hide = () => { box && box.remove(); box = null; };
  const show = () => {
    const q = input.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    matches = S.users.filter(u => !sel.includes(u.id) && `${u.prenom} ${u.nom} ${u.email} ${u.service}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q)).slice(0, 30);
    hide(); if (!matches.length) return; idx = 0;
    box = document.createElement('div'); box.className = 'suggest';
    box.innerHTML = matches.map((u, i) => `<div data-i="${i}" class="${i ? '' : 'on'}">${esc(u.prenom)} ${esc(u.nom)}<small>${esc(u.email)}${u.service ? ' · ' + esc(u.service) : ''}</small></div>`).join('');
    box.onmousedown = e => { const d = e.target.closest('[data-i]'); if (d) { e.preventDefault(); add(matches[+d.dataset.i].id); } };
    el.appendChild(box);
  };
  const add = id => { if (!sel.includes(id)) sel.push(id); input.value = ''; render(); hide(); input.focus(); };
  input.onfocus = show; input.oninput = show; input.onblur = () => setTimeout(hide, 150);
  input.onkeydown = e => {
    if (!box) return; const items = box.querySelectorAll('[data-i]');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[idx].classList.remove('on'); idx = (idx + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; items[idx].classList.add('on'); items[idx].scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { e.preventDefault(); add(matches[idx].id); }
    if (e.key === 'Backspace' && !input.value && sel.length) { sel.pop(); render(); }
  };
  el.onclick = e => { if (e.target === el) input.focus(); };
  return { get: () => [...sel], set: ids => { sel.length = 0; ids.forEach(i => S.users.some(u => u.id === i) && !sel.includes(i) && sel.push(i)); render(); } };
}
const pickTo = makePicker($('#pickTo')), pickCc = makePicker($('#pickCc'));

// ---------- rédaction ----------
let files = [], ctx = {};
const MAXF = 25 * 1024 * 1024, ALLOWED = /\.(docx?|xlsx?|xlsm|csv|pptx?|pdf|png|jpe?g|gif|bmp|webp|txt|zip)$/i;
function compose(o = {}) {
  ctx = o; files = [];
  pickTo.set(o.to || []); pickCc.set(o.cc || []);
  $('#cSubject').value = o.subject || ''; $('#editor').innerHTML = o.body || '<p><br></p>';
  $$('input[name=prio]').forEach(r => r.checked = r.value === '0');
  $('#composeTitle').textContent = o.reply_to ? 'Répondre' : o.forward_from ? 'Transférer' : 'Nouveau message';
  $('#cErr').textContent = ''; renderFiles(); showM('#composeModal');
  setTimeout(() => (o.to?.length ? $('#editor') : $('#pickTo input')).focus(), 50);
}
$('#composeBtn').onclick = () => { $('#sidebar').classList.remove('open'); compose(); };
function addFiles(list) {
  for (const f of list) {
    if (!ALLOWED.test(f.name)) { toast(`Type non autorisé : ${esc(f.name)}`, 'p1'); continue; }
    if (f.size > MAXF) { toast(`${esc(f.name)} dépasse 25 Mo`, 'p1'); continue; }
    files.push(f);
  }
  renderFiles();
}
function renderFiles() {
  const fw = (ctx.fwdAtts || []).map(a => { const [k, l] = fileKind(a.filename); return `<span class="att"><span class="ic ${k}">${l}</span><span class="nm">${esc(a.filename)}</span><small>(transféré)</small></span>`; });
  $('#attList').innerHTML = fw.join('') + files.map((f, i) => { const [k, l] = fileKind(f.name);
    return `<span class="att"><span class="ic ${k}">${l}</span><span class="nm">${esc(f.name)}</span><small>${fmtSize(f.size)}</small><button type="button" data-rm="${i}" title="Retirer">✕</button></span>`; }).join('');
}
$('#fileInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('#attList').onclick = e => { const i = e.target.dataset.rm; if (i !== undefined) { files.splice(+i, 1); renderFiles(); } };
const cm = $('#composeModal .compose');
cm.addEventListener('dragover', e => { e.preventDefault(); $('#attZone').classList.add('drag'); });
cm.addEventListener('dragleave', () => $('#attZone').classList.remove('drag'));
cm.addEventListener('drop', e => { e.preventDefault(); $('#attZone').classList.remove('drag'); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
$('#editor').addEventListener('paste', e => { const imgs = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (imgs.length) { e.preventDefault(); addFiles(imgs.map((f, i) => new File([f], `image_collee_${Date.now()}_${i}.png`, { type: f.type }))); toast('Image ajoutée en pièce jointe'); } });

$('#sendBtn').onclick = async () => {
  const to = pickTo.get(), cc = pickCc.get(), subject = $('#cSubject').value.trim();
  $('#cErr').textContent = '';
  if (!to.length) return $('#cErr').textContent = 'Choisissez au moins un destinataire.';
  if (!subject) return $('#cErr').textContent = 'L\'objet est obligatoire.';
  $('#sendBtn').disabled = true; $('#sendBtn').textContent = 'Envoi…';
  const uploaded = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      $('#sendBtn').textContent = `Envoi des fichiers ${i + 1}/${files.length}…`;
      const path = `${S.me.id}/${crypto.randomUUID()}_${storageName(f.name)}`;
      const { error } = await sb.storage.from('attachments').upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
      if (error) throw new Error(`Échec de l'envoi de « ${f.name} » : ${error.message}`);
      uploaded.push({ path, filename: f.name, mime: f.type || 'application/octet-stream', size: f.size });
    }
    $('#sendBtn').textContent = 'Envoi…';
    const body = DOMPurify.sanitize($('#editor').innerHTML, PURIFY);
    await rpc('send_message', { p_to: to, p_cc: cc, p_subject: subject, p_body: body, p_priority: +$('input[name=prio]:checked').value,
      p_attachments: uploaded, p_reply_to: ctx.reply_to || null, p_forward_from: ctx.forward_from || null });
    hideM('#composeModal'); toast('✅ Message envoyé'); if (S.folder === 'sent') loadList(); refreshCounts();
  } catch (err) {
    if (uploaded.length) sb.storage.from('attachments').remove(uploaded.map(u => u.path));
    if (/QUOTA_FULL/.test(err.message)) { $('#cErr').textContent = 'Votre boîte (1 Go) est pleine : archivez-la avant d\'envoyer.'; archiveDialog(true); }
    else $('#cErr').textContent = err.message;
  } finally { $('#sendBtn').disabled = false; $('#sendBtn').textContent = 'Envoyer ➤'; }
};

// ---------- éditeur : barre d'outils & tableaux ----------
const ed = $('#editor'); let savedRange = null;
const saveSel = () => { const s = getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange(); };
const restoreSel = () => { ed.focus(); if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); } };
document.addEventListener('selectionchange', () => { saveSel(); const cell = currentCell(); $('#tblOps').classList.toggle('hidden', !cell); });
document.execCommand('styleWithCSS', false, true);
$('#toolbar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
$('#toolbar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const c = b.dataset.cmd;
  restoreSel();
  if (c === 'link') { const u = prompt('Adresse du lien (https://…)'); if (u) document.execCommand('createLink', false, /^https?:|^mailto:/.test(u) ? u : 'https://' + u); }
  else if (c === 'table') { showM('#tableModal'); }
  else if (['rowAdd', 'colAdd', 'rowDel', 'colDel'].includes(c)) tableOp(c);
  else document.execCommand(c, false, null);
});
$('#toolbar').addEventListener('change', e => { const c = e.target.dataset.cmd; if (!c) return; restoreSel(); document.execCommand(c, false, e.target.value); });
$('#toolbar').addEventListener('input', e => { if (e.target.type === 'color') { restoreSel(); document.execCommand(e.target.dataset.cmd, false, e.target.value); } });
$('#tableForm').onsubmit = e => {
  e.preventDefault(); const f = new FormData(e.target), r = +f.get('r'), c = +f.get('c'), h = f.get('h');
  let html = '<table style="border-collapse:collapse;width:100%">';
  for (let i = 0; i < r; i++) { html += '<tr>'; for (let j = 0; j < c; j++) html += (h && !i) ? `<th style="border:1px solid #94a3b8;padding:5px 9px;background-color:#e8f0fe">Titre ${j + 1}</th>` : '<td style="border:1px solid #94a3b8;padding:5px 9px"><br></td>'; html += '</tr>'; }
  html += '</table><p><br></p>';
  hideM('#tableModal'); restoreSel(); document.execCommand('insertHTML', false, html);
};
function currentCell() { const s = getSelection(); if (!s.rangeCount) return null; let n = s.anchorNode; while (n && n !== ed) { if (n.nodeName === 'TD' || n.nodeName === 'TH') return n; n = n.parentNode; } return null; }
function tableOp(op) {
  const cell = currentCell(); if (!cell) return; const tr = cell.parentNode, table = tr.closest('table'), ci = cell.cellIndex;
  const newCell = (tag = 'td') => { const x = document.createElement(tag); x.style.cssText = 'border:1px solid #94a3b8;padding:5px 9px'; x.innerHTML = '<br>'; return x; };
  if (op === 'rowAdd') { const n = document.createElement('tr'); [...tr.cells].forEach(() => n.appendChild(newCell())); tr.after(n); }
  if (op === 'rowDel') { tr.remove(); if (!table.rows.length) table.remove(); }
  if (op === 'colAdd') [...table.rows].forEach(r => { const ref = r.cells[ci]; const n = newCell(ref?.nodeName === 'TH' ? 'th' : 'td'); if (ref?.nodeName === 'TH') n.style.backgroundColor = '#e8f0fe'; ref ? ref.after(n) : r.appendChild(n); });
  if (op === 'colDel') { [...table.rows].forEach(r => r.cells[ci] && r.cells[ci].remove()); if (!table.rows[0]?.cells.length) table.remove(); }
}

// ---------- liste des utilisateurs ----------
function renderAnnuaire() {
  const q = $('#annSearch').value.toLowerCase();
  const rows = S.users.filter(u => `${u.nom} ${u.prenom} ${u.email} ${u.service} ${u.fonction}`.toLowerCase().includes(q));
  $('#annTable').innerHTML = `<tr><th>Nom</th><th>Prénom</th><th>Adresse</th><th>Service</th><th>Fonction</th><th></th></tr>` +
    rows.map(u => `<tr><td><b>${esc(u.nom)}</b></td><td>${esc(u.prenom)}</td><td>${esc(u.email)}</td><td>${esc(u.service)}</td><td>${esc(u.fonction)}</td>
      <td>${u.id !== S.me.id ? `<button class="btn sm" data-write="${u.id}">✎ Écrire</button>` : '<span class="muted small">vous</span>'}</td></tr>`).join('');
}
$('#annSearch').oninput = renderAnnuaire;
$('#annTable').onclick = e => { const id = e.target.dataset.write; if (id) compose({ to: [id] }); };

// ---------- administration (création des comptes dans le logiciel) ----------
let adminUsers = [];
async function renderAdmin() {
  try { adminUsers = await rpc('admin_users'); } catch (err) { return toast(esc(err.message), 'p2'); }
  $('#adminTable').innerHTML = `<tr><th>Utilisateur</th><th>Adresse</th><th>Service</th><th>Rôle</th><th>Statut</th><th>Espace</th><th>Créé le</th><th></th></tr>` +
    adminUsers.map(u => `<tr><td><b>${esc(u.nom)}</b> ${esc(u.prenom)}</td><td>${esc(u.email)}</td><td>${esc(u.service)}</td>
      <td><span class="pill ${u.role === 'admin' ? 'adm' : ''}">${u.role === 'admin' ? 'Admin' : 'Utilisateur'}</span></td>
      <td><span class="pill ${u.active ? 'ok' : 'off'}">${u.active ? 'Actif' : 'Désactivé'}</span></td>
      <td>${fmtSize(u.usage)} <span class="muted small">/ 1 Go</span></td><td>${new Date(u.created_at).toLocaleDateString('fr-FR')}</td>
      <td><button class="btn sm" data-edit="${u.id}">Modifier</button></td></tr>`).join('');
}
const nf = $('#newUserForm');
nf.oninput = () => $('#mailPreview').textContent = `${slug(nf.nom.value) || 'nom'}.${slug(nf.prenom.value) || 'prenom'}@${S.domain}`;
$('#genPwd').onclick = () => { const c = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'; let p = ''; crypto.getRandomValues(new Uint32Array(10)).forEach(x => p += c[x % c.length]); nf.password.value = p + '@1'; };
nf.onsubmit = async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(nf)); const btn = nf.querySelector('button.primary'); btn.disabled = true;
  try {
    const u = await rpc('admin_create_user', { p_nom: f.nom, p_prenom: f.prenom, p_service: f.service, p_fonction: f.fonction, p_password: f.password, p_role: f.role });
    const cb = $('#createdBox'); cb.innerHTML = `✅ <b>Compte créé pour ${esc(u.prenom)} ${esc(u.nom)}</b><br>Identifiant : <code>${esc(u.email)}</code> &nbsp; Mot de passe provisoire : <code>${esc(f.password)}</code><br><span class="muted small">À communiquer à l'utilisateur : il choisira son propre mot de passe à la première connexion.</span>`; showM('#createdBox');
    toast('✅ Compte créé : ' + esc(u.email));
    nf.reset(); nf.oninput(); await loadUsers(); renderAdmin();
  } catch (err) { toast(esc(err.message), 'p2'); }
  finally { btn.disabled = false; }
};
let editing = null;
$('#adminTable').onclick = e => {
  const id = e.target.dataset.edit; if (!id) return; editing = adminUsers.find(u => u.id === id); const f = $('#editForm');
  $('#editTitle').textContent = `${editing.prenom} ${editing.nom} — ${editing.email}`;
  f.service.value = editing.service; f.fonction.value = editing.fonction; f.role.value = editing.role; f.active.checked = editing.active; f.password.value = ''; $('#eErr').textContent = '';
  showM('#editModal');
};
$('#editForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target;
  try {
    await rpc('admin_update_user', { p_id: editing.id, p_service: f.service.value, p_fonction: f.fonction.value, p_role: f.role.value, p_active: f.active.checked, p_password: f.password.value || null });
    hideM('#editModal'); toast('Modifications enregistrées'); await loadUsers(); renderAdmin();
  } catch (err) { $('#eErr').textContent = err.message; }
};

// ---------- mot de passe ----------
let pwdForced = false;
function pwdDialog(forced) {
  pwdForced = forced; $('#pwdForm').reset(); $('#pErr').textContent = '';
  $('#pwdHint').textContent = forced ? 'Première connexion : choisissez votre mot de passe personnel.' : '';
  $('#pwdCancel').classList.toggle('hidden', forced); showM('#pwdModal');
}
$('#pwdForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target; $('#pErr').textContent = '';
  if (f.next.value !== f.confirm.value) return $('#pErr').textContent = 'Les deux mots de passe ne correspondent pas.';
  if (f.next.value.length < 8) return $('#pErr').textContent = '8 caractères minimum.';
  if (f.next.value === f.current.value) return $('#pErr').textContent = 'Choisissez un mot de passe différent de l\'actuel.';
  try {
    const chk = await sb.auth.signInWithPassword({ email: S.me.email, password: f.current.value });
    if (chk.error) throw new Error('Mot de passe actuel incorrect.');
    const { error } = await sb.auth.updateUser({ password: f.next.value }); if (error) throw new Error(frError(error.message));
    await rpc('password_changed'); S.me.must_change = false;
    hideM('#pwdModal'); toast('Mot de passe modifié');
  } catch (err) { $('#pErr').textContent = err.message; }
};

// ---------- archivage dans Documents\nom.prenom ----------
let archiving = false;
const FOLDER_LABEL = { inbox: 'Boite de reception', sent: 'Envoyes', trash: 'Corbeille' };
async function archiveDialog(full) {
  if (archiving) return showM('#archModal');
  let q = S.counts.quota; try { q = (await rpc('mail_counts')).quota; } catch {}
  $('#archMsg').innerHTML = full
    ? `<b style="color:var(--red)">Votre boîte a atteint 1 Go.</b> Pour continuer à recevoir et envoyer des mails, archivez vos messages sur ce PC.`
    : `Espace utilisé : <b>${fmtSize(q?.used || 0)}</b> sur 1 Go. Vous pouvez archiver vos mails à tout moment.`;
  $('#archFolder').textContent = `${slug(S.me.nom)}.${slug(S.me.prenom)}`;
  $('#aErr').textContent = ''; hideM('#archProg'); $('#archGo').disabled = false; $('#archGo').textContent = '📦 Archiver maintenant';
  if (!window.maxi) { $('#aErr').textContent = 'L\'archivage sur le PC n\'est disponible que dans l\'application MAXI Plateforme.'; $('#archGo').disabled = true; }
  showM('#archModal');
}
window.maxi && window.maxi.onArchiveProgress(d => { $('#archBar').style.width = Math.round(d.done / d.total * 100) + '%'; $('#archTxt').textContent = `${d.done} / ${d.total} message(s) copiés…`; });
$('#archGo').onclick = async () => {
  if (archiving) return;
  if (!confirm('Copier tous vos mails sur ce PC puis les retirer de la plateforme ?')) return;
  archiving = true; $('#archGo').disabled = true; $('#archCancel').disabled = true; $('#aErr').textContent = '';
  showM('#archProg'); $('#archBar').style.width = '0'; $('#archTxt').textContent = 'Préparation…';
  try {
    const msgs = await rpc('archive_export');
    if (!msgs.length) throw new Error('Votre boîte est déjà vide.');
    const allPaths = [...new Set(msgs.flatMap(m => m.attachments.map(a => a.path)))];
    const urls = {};
    for (let i = 0; i < allPaths.length; i += 100) {
      const { data, error } = await sb.storage.from('attachments').createSignedUrls(allPaths.slice(i, i + 100), 3600);
      if (error) throw new Error(error.message); data.forEach(d => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
    }
    const prio = ['Normal', 'Urgent', 'Très urgent'];
    const job = { folder: `${slug(S.me.nom)}.${slug(S.me.prenom)}`, messages: [], index: '' };
    const rows = [];
    for (const m of msgs) {
      const date = m.created_at.slice(0, 10);
      const att = m.attachments.map(a => ({ filename: a.filename, url: urls[a.path] })).filter(a => a.url);
      const html = `<!doctype html><meta charset="utf-8"><title>${esc(m.subject)}</title>
<style>body{font-family:Segoe UI,Arial;max-width:900px;margin:24px auto;color:#1f2937}table{border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:4px 8px}.h{background:#f1f5f9;padding:12px 16px;border-radius:8px;margin-bottom:16px}</style>
<div class="h"><h2>${esc(m.subject)}</h2><b>De :</b> ${esc(m.s_prenom)} ${esc(m.s_nom)} &lt;${esc(m.s_email)}&gt;<br><b>À :</b> ${esc(m.to.join(', '))}<br>${m.cc.length ? `<b>CC :</b> ${esc(m.cc.join(', '))}<br>` : ''}<b>Date :</b> ${esc(new Date(m.created_at).toLocaleString('fr-FR'))}<br><b>Priorité :</b> ${prio[m.priority]}<br>${att.length ? `<b>Pièces jointes :</b> ${att.map(a => esc(a.filename)).join(', ')} (dans ce dossier)` : ''}</div>${DOMPurify.sanitize(m.body, PURIFY)}`;
      job.messages.push({ id: m.id, date, subject: m.subject, folderLabel: FOLDER_LABEL[m.folder] || m.folder, html, attachments: att });
      rows.push(`<tr><td>${esc(new Date(m.created_at).toLocaleString('fr-FR'))}</td><td>${FOLDER_LABEL[m.folder]}</td><td>${esc(m.s_prenom)} ${esc(m.s_nom)}</td><td>${esc(m.subject)}</td><td>${prio[m.priority]}</td></tr>`);
    }
    job.index = `<!doctype html><meta charset="utf-8"><title>Archive ${esc(job.folder)}</title><style>body{font-family:Segoe UI,Arial;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#0b3d91;color:#fff}</style>
<h1>Archive MAXI — ${esc(S.me.prenom)} ${esc(S.me.nom)}</h1><p>${msgs.length} message(s) — archivés le ${new Date().toLocaleString('fr-FR')}. Chaque message est dans le dossier de sa boîte (réception, envoyés, corbeille).</p><table><tr><th>Date</th><th>Dossier</th><th>Expéditeur</th><th>Objet</th><th>Priorité</th></tr>${rows.join('')}</table>`;
    const res = await window.maxi.archive(job);
    $('#archTxt').textContent = 'Copie terminée, libération de l\'espace…';
    const paths = await rpc('archive_finish', { p_ids: msgs.map(m => m.box_id) });
    await removeFiles(paths);
    hideM('#archModal'); archivePrompted = false;
    toast(`📦 ${res.count} message(s) archivé(s) dans ${esc(res.path)}<small>Cliquez pour ouvrir le dossier</small>`, '', () => window.maxi.openPath(res.path), 20000);
    closeReader(); loadList(); refreshCounts();
  } catch (err) { $('#aErr').textContent = 'Archivage interrompu : ' + err.message + ' (aucun mail n\'a été supprimé).'; }
  finally { archiving = false; $('#archGo').disabled = false; $('#archCancel').disabled = false; }
};

// ---------- notifications en temps réel ----------
function beep(times) {
  try { const ac = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = times > 1 ? 880 : 660; o.connect(g); g.connect(ac.destination);
      const t = ac.currentTime + i * 0.25; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.start(t); o.stop(t + 0.21); } } catch {}
}
async function openByMessageId(mid) {
  S.folder = 'inbox'; showView('mail'); await loadList();
  const it = S.list.find(x => x.message_id === mid); if (it) openMessage(it.box_id);
}
async function onNewMail(row) {
  if (row.folder !== 'inbox') return;
  let m; try { m = await rpc('mail_brief', { p_message: row.message_id }); } catch { return; } if (!m) return;
  beep(m.priority === 2 ? 3 : m.priority ? 2 : 1);
  const label = m.priority ? `<span class="badge p${m.priority}" style="background:#fff">${PRIO[m.priority]}</span>` : '';
  toast(`${label}<b>${esc(m.from)}</b><small>${esc(m.subject)}</small>`, m.priority ? 'p' + m.priority : '', () => openByMessageId(m.id));
  if (m.priority === 2) { const b = $('#urgentBanner'); b.innerHTML = `🚨 MAIL TRÈS URGENT de ${esc(m.from)} : ${esc(m.subject)} — cliquez pour l'ouvrir`; showM('#urgentBanner'); b.onclick = () => { hideM('#urgentBanner'); openByMessageId(m.id); }; }
  window.maxi && window.maxi.notify({ title: `${m.priority ? '[' + PRIO[m.priority].toUpperCase() + '] ' : ''}${m.from}`, body: m.subject, priority: m.priority, messageId: m.id });
  if (['inbox', 'unread', 'urgent'].includes(S.folder) && S.view === 'mail') loadList();
  refreshCounts();
}
function connectRealtime() {
  if (S.channel) sb.removeChannel(S.channel);
  S.channel = sb.channel('mailbox-' + S.me.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mailbox', filter: `user_id=eq.${S.me.id}` }, p => onNewMail(p.new))
    .subscribe();
}
window.maxi && window.maxi.onOpenMessage(id => openByMessageId(id));
window.maxi && window.maxi.onCompose(() => S.me && compose());
// Filet de sécurité si la connexion temps réel a été coupée (Wi-Fi, 4G, veille du PC)
setInterval(async () => {
  if (!S.me) return; const before = S.counts.unread || 0;
  try { await refreshCounts(); if ((S.counts.unread || 0) > before) { beep(1);
    window.maxi && window.maxi.notify({ title: 'MAXI Plateforme', body: `${S.counts.unread - before} nouveau(x) message(s)`, priority: 0 });
    if (S.view === 'mail' && !['sent', 'trash'].includes(S.folder)) loadList(); } } catch {}
}, 45000);
window.addEventListener('online', () => { if (S.me) { connectRealtime(); refreshCounts(); loadList(); } });
$('#bellBtn').onclick = () => { S.folder = 'unread'; showView('mail'); loadList(); };
$('#lEmail').value = localStorage.getItem('maxi_last_login') || '';

boot();

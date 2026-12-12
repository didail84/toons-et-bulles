'use strict';
/*
 * Application de bureau (Windows / macOS) autour de la page HTML de l'appli.
 * La page vit dans le dossier « app/ » et s'ouvre à l'adresse app://<nom>/index.html :
 * une adresse fixe, pour que la collection enregistrée (localStorage, IndexedDB)
 * soit retrouvée à chaque lancement.
 */
const {app, BrowserWindow, protocol, net, shell, ipcMain, dialog, session, systemPreferences, Menu} = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');

const PKG = require('./package.json');
const CFG = PKG.desktop || {};
const SCHEME = 'app';
const HOST = CFG.host || 'local';
const APP_DIR = path.join(__dirname, 'app');
const START_URL = `${SCHEME}://${HOST}/index.html`;

/* Banc d'essai (npm test) : fenêtre cachée, données dans un dossier temporaire vide */
const BANC = process.argv.includes('--banc-essai');
if (BANC) app.setPath('userData', path.join(require('node:os').tmpdir(), `${PKG.name}-banc-essai-${process.pid}`));

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true}
}]);

if (!BANC && !app.requestSingleInstanceLock()) app.quit();

let win = null;

/* ---------- Fichiers de l'appli ---------- */
function serveApp() {
  protocol.handle(SCHEME, async (req) => {
    const u = new URL(req.url);
    if (u.host !== HOST) return new Response('Introuvable', {status: 404});
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!file.startsWith(APP_DIR + path.sep)) return new Response('Interdit', {status: 403});
    try {
      await fs.access(file);
      return net.fetch(pathToFileURL(file).toString());
    } catch (e) {
      return new Response('Introuvable', {status: 404});
    }
  });
}

/* ---------- Liens externes : dans le navigateur habituel ---------- */
const isAppUrl = (url) => url.startsWith(`${SCHEME}://${HOST}/`);
function openOutside(url) {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
}
const isYoutube = (url) => /^https:\/\/(www\.)?youtube\.com\/(watch|embed)/i.test(url);
function guardWindow(w) {
  w.webContents.setWindowOpenHandler(({url, frameName}) => {
    /* Bande-annonce : fenêtre de l'appli dédiée à YouTube */
    if (frameName === 'toons-video' && isYoutube(url)) {
      return {action: 'allow', overrideBrowserWindowOptions: {width: 1100, height: 680, title: 'Bande-annonce', backgroundColor: '#000000', autoHideMenuBar: true,
        webPreferences: {contextIsolation: true, sandbox: true}}};
    }
    openOutside(url); return {action: 'deny'};
  });
  w.webContents.on('will-navigate', (ev, url) => { if (!isAppUrl(url)) { ev.preventDefault(); openOutside(url); } });
}

/* ---------- Caméra (scan des codes-barres) : seulement pour l'appli ---------- */
function setupPermissions() {
  const ses = session.defaultSession;
  const allowed = new Set(['media', 'clipboard-sanitized-write', 'fullscreen']);
  ses.setPermissionRequestHandler(async (wc, permission, cb, details) => {
    const fromApp = isAppUrl(details.requestingUrl || wc.getURL());
    if (!fromApp || !allowed.has(permission)) return cb(false);
    if (permission === 'media' && process.platform === 'darwin') {
      try { return cb(await systemPreferences.askForMediaAccess('camera')); } catch (e) { return cb(false); }
    }
    cb(true);
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && String(origin).startsWith(`${SCHEME}://${HOST}`));

  /* Les vidéos YouTube intégrées refusent de démarrer sans page d'origine reconnue */
  ses.webRequest.onBeforeSendHeaders({urls: ['https://*.youtube-nocookie.com/*', 'https://*.youtube.com/*', 'https://*.googlevideo.com/*']}, (d, cb) => {
    const headers = d.requestHeaders;
    if (!headers.Referer && !headers.referer) headers.Referer = `https://${HOST}.app/`;
    cb({requestHeaders: headers});
  });
}

/* ---------- Fonctions réservées à l'appli installée (window.<api>) ---------- */
function setupIpc() {
  const syncName = CFG.syncFile || '';
  const checkSyncPath = (p) => {
    if (typeof p !== 'string' || !syncName || path.basename(p) !== syncName) throw new Error('Fichier non autorisé');
    return p;
  };

  ipcMain.handle('desk:fetchJson', async (ev, url) => {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new Error('Adresse non autorisée');
    const r = await net.fetch(url, {headers: {'Accept': 'application/json', 'User-Agent': `${PKG.name}/${app.getVersion()}`}});
    if (!r.ok) throw new Error('Le site a répondu ' + r.status);
    return r.json();
  });

  ipcMain.handle('desk:readFile', async (ev, p) => {
    try { return await fs.readFile(checkSyncPath(p), 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
  });

  ipcMain.handle('desk:writeFile', async (ev, p, data) => {
    const file = checkSyncPath(p);
    const tmp = file + '.tmp-' + process.pid;
    await fs.writeFile(tmp, String(data), 'utf8');
    await fs.rename(tmp, file);
    return true;
  });

  ipcMain.handle('desk:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(win, {title: 'Dossier de synchronisation', properties: ['openDirectory', 'createDirectory']});
    return r.canceled || !r.filePaths[0] ? '' : r.filePaths[0];
  });

  ipcMain.handle('desk:pageShow', async (ev, url) => {
    if (!isClaudeUrl(url)) {
      dialog.showMessageBox(win, {type: 'info', message: 'Colle d\'abord l\'adresse de ta page Claude dans Réglages › Synchronisation.'});
      return false;
    }
    const w = await claudeWindow(url);
    w.show(); w.focus();
    return true;
  });

  ipcMain.handle('desk:pageEval', async (ev, url, code) => pageEval(url, code));
}

/* ---------- Échange avec la page Claude (fenêtre cachée, connexion gardée) ---------- */
const isClaudeUrl = (u) => typeof u === 'string' && /^https:\/\/claude\.ai\//.test(u);
let claudeWin = null;
async function claudeWindow(url) {
  if (!claudeWin || claudeWin.isDestroyed()) {
    claudeWin = new BrowserWindow({
      width: 1200, height: 860, show: false, title: 'Page Claude',
      webPreferences: {partition: 'persist:claude', contextIsolation: true, sandbox: true}
    });
    claudeWin.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); claudeWin.hide(); } });
    claudeWin.webContents.setWindowOpenHandler(({url: u}) => (isClaudeUrl(u) || /accounts\.google\.com/.test(u) ? {action: 'allow'} : (openOutside(u), {action: 'deny'})));
  }
  if (claudeWin.webContents.getURL() !== url && !claudeWin.webContents.getURL().startsWith(url)) {
    await claudeWin.loadURL(url).catch(() => {});
  }
  return claudeWin;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function findSyncFrame(w, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const cur = w.webContents.getURL();
    if (/\/login|\/signin|\/magic-link/.test(cur)) return {reason: 'login'};
    for (const f of w.webContents.mainFrame.framesInSubtree) {
      try { if (await f.executeJavaScript('!!(window.CW_SYNC && window.CW_SYNC.ready)')) return {frame: f}; } catch (e) { /* cadre pas prêt */ }
    }
    await sleep(800);
  }
  return {reason: 'notfound'};
}
let evalQueue = Promise.resolve();
function pageEval(url, code) {
  const job = evalQueue.then(async () => {
    if (!isClaudeUrl(url)) return {ok: false, reason: 'notfound', message: 'adresse invalide'};
    try {
      const w = await claudeWindow(url);
      const found = await findSyncFrame(w, 45000);
      if (!found.frame) return {ok: false, reason: found.reason};
      const result = await found.frame.executeJavaScript(String(code), true);
      return {ok: true, result};
    } catch (e) {
      return {ok: false, reason: 'error', message: e && e.message ? e.message : String(e)};
    }
  });
  evalQueue = job.catch(() => {});
  return job;
}

/* ---------- Nouvelle version sur GitHub ? ---------- */
const newer = (a, b) => {
  const pa = String(a).replace(/^v/i, '').split('.').map(Number), pb = String(b).replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
};
async function checkUpdate() {
  if (!CFG.repo) return;
  try {
    const r = await net.fetch(`https://api.github.com/repos/${CFG.repo}/releases/latest`, {headers: {'Accept': 'application/vnd.github+json', 'User-Agent': PKG.name}});
    if (!r.ok) return;
    const rel = await r.json();
    if (!rel.tag_name || !newer(rel.tag_name, app.getVersion())) return;
    const {response} = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Télécharger', 'Plus tard'], defaultId: 0, cancelId: 1,
      message: `Une nouvelle version de ${PKG.productName} est disponible (${rel.tag_name.replace(/^v/i, '')}).`,
      detail: `Tu as la version ${app.getVersion()}. Ta collection est conservée lors de la mise à jour.`
    });
    if (response === 0) shell.openExternal(rel.html_url);
  } catch (e) { /* hors ligne : on réessaiera au prochain lancement */ }
}

/* ---------- Fenêtre principale ---------- */
/* ---------- Didail (socle 3.3, version légère) : contacts communs, sauvegarde automatique, impression, PDF, envoi ---------- */
function setupDidail() {
  const fsp = require('node:fs/promises');
  const os = require('node:os');
  const MENTION = '© DIDIER BELTRAN — Toute reproduction et modification du logiciel est interdite.';
  const racine = () => BANC ? path.join(os.tmpdir(), 'didail-banc-' + process.pid) : path.join(app.getPath('documents'), 'Didail');
  const nomSur = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(0, 80) || 'logiciel';
  const LOG = nomSur(PKG.productName || PKG.name);
  const sous = (p) => { const r = path.resolve(racine()); const x = path.resolve(String(p || '')); return x.startsWith(r + path.sep); };
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  async function ecrire(p, data) { await fsp.mkdir(path.dirname(p), {recursive: true}); const t = p + '.tmp'; await fsp.writeFile(t, data); await fsp.rename(t, p); }
  async function libre(p) { const e = path.extname(p), b = p.slice(0, p.length - e.length); for (let i = 1; i < 500; i++) { const c = i === 1 ? p : `${b} (${i})${e}`; try { await fsp.access(c); } catch (x) { return c; } } return b + Date.now() + e; }
  ipcMain.handle('didail:contacts', async () => fsp.readFile(path.join(racine(), 'contacts.json'), 'utf8').catch(() => '[]'));
  ipcMain.handle('didail:contactsEcrire', async (ev, t) => { JSON.parse(t); await ecrire(path.join(racine(), 'contacts.json'), String(t)); return true; });
  ipcMain.handle('didail:sauvegardeAuto', async (ev, texte) => {
    JSON.parse(texte);
    const d = path.join(racine(), 'Sauvegardes', LOG);
    await fsp.mkdir(d, {recursive: true});
    const l = (await fsp.readdir(d)).filter((n) => /^auto-.*\.json$/.test(n)).sort().reverse();
    if (l.length) { const st = await fsp.stat(path.join(d, l[0])); if (Date.now() - st.mtimeMs < 20 * 3600e3) return ''; }
    const p = path.join(d, 'auto-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json');
    await ecrire(p, String(texte));
    for (const n of l.slice(13)) await fsp.rm(path.join(d, n), {force: true});
    return p;
  });
  const enTete = (o) => '<div style="font:8px Helvetica,Arial,sans-serif;width:100%;padding:0 12mm;display:flex;justify-content:space-between;color:#555"><span>' + esc(o.logiciel) + '</span><span>' + esc(o.titre) + '</span><span>' + new Date().toLocaleDateString('fr-FR') + '</span></div>';
  const pied = '<div style="font:7.5px Helvetica,Arial,sans-serif;width:100%;padding:0 12mm;display:flex;justify-content:space-between;color:#555"><span></span><span style="font-weight:bold">' + esc(MENTION) + '</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>';
  ipcMain.handle('didail:imprimer', async (ev, o) => new Promise((ok) => { try { ev.sender.print({silent: false, printBackground: true, header: String((o && o.titre) || ''), footer: ((o && o.logiciel) ? o.logiciel + ' — ' : '') + MENTION}, (r, raison) => ok({ok: !!r, raison: raison || ''})); } catch (e) { ok({ok: false, raison: e.message}); } }));
  ipcMain.handle('didail:pdf', async (ev, o) => {
    o = o || {};
    const data = await ev.sender.printToPDF({printBackground: true, pageSize: 'A4', displayHeaderFooter: true, headerTemplate: enTete(o), footerTemplate: pied, margins: {top: 0.55, bottom: 0.55, left: 0.4, right: 0.4}});
    const nom = String(o.titre || 'Document').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim().slice(0, 80) || 'Document';
    const p = await libre(path.join(racine(), 'Envois', LOG, new Date().toISOString().slice(0, 10), nom + '.pdf'));
    await ecrire(p, Buffer.from(data));
    return p;
  });
  ipcMain.handle('didail:montrer', async (ev, p) => { if (sous(p)) shell.showItemInFolder(path.resolve(p)); return true; });
  ipcMain.handle('didail:mailAvecPJ', async (ev, m) => {
    const x = m || {}, front = 'didail-' + Date.now().toString(36), b64 = (t) => Buffer.from(String(t), 'utf8').toString('base64');
    if (!sous(x.chemin)) return '';
    const n = path.basename(x.chemin), d = await fsp.readFile(x.chemin);
    const eml = 'X-Unsent: 1\r\nTo: ' + String(x.a || '').replace(/[\r\n]/g, '') + '\r\nSubject: =?UTF-8?B?' + b64(x.sujet || '') + '?=\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="' + front + '"\r\n\r\n' +
      '--' + front + '\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64(x.corps || '').replace(/.{1,76}/g, '$&\r\n') +
      '--' + front + '\r\nContent-Type: application/octet-stream; name="=?UTF-8?B?' + b64(n) + '?="\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="=?UTF-8?B?' + b64(n) + '?="\r\n\r\n' + d.toString('base64').replace(/.{1,76}/g, '$&\r\n') + '--' + front + '--\r\n';
    const p = await libre(path.join(path.dirname(x.chemin), 'Brouillon mail.eml'));
    await ecrire(p, eml);
    return shell.openPath(p);
  });
}

function createWindow() {
  const args = [];
  if (CFG.api) args.push('--desk-api=' + CFG.api);
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 380, minHeight: 500,
    title: PKG.productName, backgroundColor: CFG.background || '#111111', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, additionalArguments: args, spellcheck: true}
  });
  guardWindow(win);
  if (!BANC) win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', (e) => e.preventDefault());
  if (BANC) require('./tests/banc-essai.js')(win, PKG);
  win.loadURL(START_URL);
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { app.isQuitting = true; });
app.whenReady().then(() => {
  app.setName(PKG.productName);
  /* Un accent dans le nom (« Ciné ») ne doit pas finir dans l'en-tête User-Agent : il bloquerait le chargement des fichiers */
  app.userAgentFallback = app.userAgentFallback.normalize('NFD').replace(/[^\x20-\x7E]/g, '');
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  serveApp();
  setupPermissions();
  setupIpc();
  setupDidail();
  createWindow();
  if (!BANC) setTimeout(checkUpdate, 8000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else if (win) win.show(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

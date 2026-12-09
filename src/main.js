'use strict';
// MAD68 Pro - app de desktop (Electron). Embrulha o serviço (server.js): bandeja, janela do painel,
// iniciar com o Windows, instância única e atualização automática pelo GitHub Releases.
const { app, BrowserWindow, Tray, Menu, nativeImage, dialog, shell, session, desktopCapturer } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), util = require('util');

const DATA = path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'MAD68');
fs.mkdirSync(DATA, { recursive: true });
process.env.MAD68_DIR = DATA;

// ---------- log em arquivo (%APPDATA%\MAD68\app.log)
const LOGF = path.join(DATA, 'app.log');
try { if (fs.statSync(LOGF).size > 1e6) fs.renameSync(LOGF, LOGF + '.old'); } catch {}
const origLog = console.log.bind(console);
console.log = (...a) => {
  const s = a.map(x => typeof x === 'string' ? x : util.inspect(x)).join(' ');
  try { fs.appendFileSync(LOGF, new Date().toISOString() + ' ' + s + '\n'); } catch {}
  origLog(...a);
};
process.on('uncaughtException', e => console.log('erro não tratado:', e && e.stack || e));

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let srv = null, win = null, tray = null, quitting = false, autoUpdater = null, manualCheck = false;
const startHidden = process.argv.includes('--hidden');

const lock = app.requestSingleInstanceLock();
if (!lock) { app.quit(); } else {
  app.on('second-instance', () => showWin());
  app.whenReady().then(boot).catch(e => { dialog.showErrorBox('MAD68 Pro', String(e && e.stack || e)); app.exit(1); });
  app.on('window-all-closed', () => {});   // continua na bandeja
  app.on('before-quit', () => { quitting = true; try { srv && srv.saveNow(); } catch {} });
}

// ---------- utilidades
const readCfg = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8')); } catch { return {}; } };
const appCfgF = path.join(DATA, 'app.json');
const readApp = () => { try { return JSON.parse(fs.readFileSync(appCfgF, 'utf8')); } catch { return {}; } };
const writeApp = o => { try { fs.writeFileSync(appCfgF, JSON.stringify(o, null, 1)); } catch {} };
const portNum = () => { const p = +(process.env.MAD68_PORT || readCfg().port); return p >= 1024 && p <= 65535 ? p : 38680; };
const baseUrl = () => `http://127.0.0.1:${srv ? srv.PORT : portNum()}`;

function httpReq(method, port, p, ms) {
  return new Promise(res => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, timeout: ms, headers: { Host: `127.0.0.1:${port}` } }, x => { x.resume(); res(x.statusCode); });
    r.on('error', () => res(0)); r.on('timeout', () => { r.destroy(); res(0); }); r.end();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Se o serviço antigo (.bat / node) ainda estiver rodando, pede para ele sair e assume a porta.
async function takeOverPort(port) {
  if (await httpReq('GET', port, '/api/state', 800) !== 200) return true;
  console.log('serviço antigo detectado na porta', port, '- encerrando');
  await httpReq('POST', port, '/api/quit', 1500);
  for (let i = 0; i < 20; i++) { await sleep(250); if (await httpReq('GET', port, '/api/state', 500) !== 200) return true; }
  return false;
}

// Remove o atalho de inicialização do serviço antigo, para não competir com o app.
function removeOldStartup() {
  try {
    const f = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'MAD68-Servico.lnk');
    if (fs.existsSync(f)) { fs.unlinkSync(f); console.log('atalho antigo de inicialização removido'); }
  } catch (e) { console.log('não removi o atalho antigo:', e.message); }
}

// ---------- janela
function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 900, minHeight: 640, show: false, autoHideMenuBar: true,
    backgroundColor: '#0b0b10', title: 'MAD68 Pro', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.loadURL(baseUrl());
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !url.startsWith(baseUrl())) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-fail-load', () => setTimeout(() => { try { win && win.loadURL(baseUrl()); } catch {} }, 1500));
}
function showWin() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

// ---------- áudio do sistema para os efeitos de áudio (sem diálogo de compartilhamento)
function setupMedia() {
  const ses = session.defaultSession;
  ses.setDisplayMediaRequestHandler((request, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then(src => cb({ video: src[0], audio: 'loopback' })).catch(() => cb({}));
  });
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'display-capture', 'audioCapture'].includes(perm) && wc.getURL().startsWith(baseUrl())));
}

// ---------- bandeja
let lastState = { hid: { ok: false, msg: 'Iniciando...', released: false } };
function buildMenu() {
  const st = lastState.hid || {};
  const login = app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
  return Menu.buildFromTemplate([
    { label: 'Abrir painel', click: showWin },
    { label: (st.ok ? '● ' : '○ ') + (st.msg || ''), enabled: false },
    { type: 'separator' },
    st.released ? { label: 'Reconectar teclado', click: () => srv && srv.reconnect() }
                : { label: 'Liberar teclado (para o SignalRGB)', click: () => srv && srv.release() },
    { label: 'Instalar plugin do SignalRGB...', click: installPlugin },
    { type: 'separator' },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: login, enabled: app.isPackaged, click: m => setAutostart(m.checked) },
    { label: 'Verificar atualizações', enabled: app.isPackaged, click: () => checkUpdates(true) },
    { label: 'Abrir pasta de dados e log', click: () => shell.openPath(DATA) },
    { label: 'Versão ' + app.getVersion(), enabled: false },
    { type: 'separator' },
    { label: 'Sair', click: quitApp }
  ]);
}
function refreshTray() {
  if (!tray) return;
  const st = lastState.hid || {};
  tray.setToolTip('MAD68 Pro - ' + (st.msg || ''));
  tray.setContextMenu(buildMenu());
}
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 32, height: 32 });
  tray = new Tray(img);
  tray.on('click', showWin);
  refreshTray();
}
function setAutostart(on) {
  app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
  refreshTray();
}
function quitApp() {
  quitting = true;
  if (srv) srv.shutdown(); else app.exit(0);
}

// ---------- plugin do SignalRGB
async function installPlugin() {
  const known = app.getPath('documents'), prof = path.join(os.homedir(), 'Documents');
  const base = [known, prof].find(d => fs.existsSync(path.join(d, 'WhirlwindFX'))) || known;
  const dir = path.join(base, 'WhirlwindFX', 'Plugins');
  try {
    const f = srv.pluginTo(dir);
    await dialog.showMessageBox({
      type: 'info', title: 'Plugin do SignalRGB', message: 'Plugin gerado com o mapa de teclas atual.',
      detail: f + '\n\nPróximos passos:\n1. Menu da bandeja > Liberar teclado.\n2. Feche o driver da MadLions, se estiver aberto.\n3. Reinicie o SignalRGB. O MAD68 Pro deve aparecer em Devices.\n4. Para voltar ao painel: feche o SignalRGB e use Reconectar teclado.',
      buttons: ['OK']
    });
  } catch (e) { dialog.showErrorBox('Plugin do SignalRGB', 'Não consegui gravar o plugin: ' + e.message); }
}

// ---------- atualização automática (GitHub Releases)
function initUpdater() {
  if (!app.isPackaged) return;
  try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { console.log('updater indisponível:', e.message); return; }
  autoUpdater.logger = console;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', i => { console.log('atualização disponível', i.version); if (manualCheck) dialog.showMessageBox({ type: 'info', title: 'Atualização', message: 'Baixando a versão ' + i.version + '...', buttons: ['OK'] }); });
  autoUpdater.on('update-not-available', () => { if (manualCheck) dialog.showMessageBox({ type: 'info', title: 'Atualização', message: 'Você já está na versão mais recente (' + app.getVersion() + ').', buttons: ['OK'] }); manualCheck = false; });
  autoUpdater.on('error', e => { console.log('erro na atualização:', e && e.message); if (manualCheck) dialog.showErrorBox('Atualização', 'Não consegui verificar: ' + (e && e.message)); manualCheck = false; });
  autoUpdater.on('update-downloaded', async i => {
    manualCheck = false;
    const r = await dialog.showMessageBox({ type: 'question', title: 'Atualização pronta', message: 'MAD68 Pro ' + i.version + ' foi baixado.', detail: 'Reiniciar agora para instalar? Se escolher Depois, instala quando você fechar o app.', buttons: ['Reiniciar agora', 'Depois'], defaultId: 0, cancelId: 1 });
    if (r.response === 0) { quitting = true; try { srv && srv.saveNow(); } catch {} autoUpdater.quitAndInstall(true, true); }
  });
  setTimeout(() => checkUpdates(false), 20000);
  setInterval(() => checkUpdates(false), 6 * 3600 * 1000);
}
function checkUpdates(manual) {
  if (!autoUpdater) return;
  manualCheck = !!manual;
  autoUpdater.checkForUpdates().catch(e => { console.log('checkForUpdates:', e && e.message); if (manual) dialog.showErrorBox('Atualização', 'Não consegui verificar: ' + (e && e.message)); });
}

// ---------- inicialização
async function boot() {
  console.log('MAD68 Pro', app.getVersion(), 'iniciando', startHidden ? '(oculto)' : '');
  removeOldStartup();
  const port = portNum();
  if (!await takeOverPort(port)) {
    dialog.showErrorBox('MAD68 Pro', `A porta ${port} está ocupada por outro programa. Feche o serviço antigo (Parar-Servico.bat) e abra o app de novo.`);
    return app.exit(1);
  }
  setupMedia();
  srv = require('./server.js');
  srv.hooks.exit = code => app.exit(code || 0);
  srv.hooks.onState = s => { lastState = s; refreshTray(); };
  srv.hooks.onError = e => {
    console.log('erro do servidor:', e && e.message);
    dialog.showErrorBox('MAD68 Pro', e && e.code === 'EADDRINUSE' ? `A porta ${srv.PORT} já está em uso.` : 'Erro no servidor: ' + (e && e.message));
    app.exit(1);
  };
  srv.start(() => { createWindow(); createTray(); });
  // primeira execução: iniciar com o Windows já ligado
  if (app.isPackaged) {
    const a = readApp();
    if (!a.autostartSet) { setAutostart(true); writeApp(Object.assign(a, { autostartSet: true })); }
  }
  initUpdater();
}

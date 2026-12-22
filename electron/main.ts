import { app, BrowserWindow, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, protocol, shell, Tray } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isApiUrl, isWebUrl, SHOTS } from '../src/core/api.ts';
import { isPageUrl, trim } from '../src/core/pages.ts';
import { Service, type Ports } from '../src/core/service.ts';
import type { Alert } from '../src/core/types.ts';

const APP_ID = 'io.github.soulvoid0.aivmonitor';
const ORIGIN = 'app://aiv';
const UI = path.join(__dirname, '..', 'dist');
const hiddenStart = process.argv.includes('--hidden');
let win: BrowserWindow | null = null, tray: Tray | null = null, quitting = false, pendingAlert: string | null = null;
const shown = new Set<Notification>(); // keeps notifications alive so clicks still work

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
if (process.env.AIV_DATA_DIR) app.setPath('userData', process.env.AIV_DATA_DIR);
if (!app.requestSingleInstanceLock()) app.exit(0);

const file = (key: string) => path.join(app.getPath('userData'), 'data', key.replace(/[^\w.]/g, '_') + '.json');
const asset = (name: string) => path.join(__dirname, '..', 'build', name);

const ports: Ports = {
  async fetchJson(url) {
    const page = isPageUrl(url);
    if (!page && !isApiUrl(url)) throw new Error('Blocked address');
    let r: Response;
    try { r = await net.fetch(url, { signal: AbortSignal.timeout(60e3), credentials: 'omit' }); }
    catch { throw new Error('Could not reach the village. Check your internet connection.'); }
    if (!r.ok) throw new Error(`The village answered with error ${r.status}.`);
    return trim(url, await (page ? r.text() : r.json()));
  },
  load: (key) => fs.promises.readFile(file(key), 'utf8').catch(() => null),
  async save(key, value) {
    const f = file(key), tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.promises.mkdir(path.dirname(f), { recursive: true });
    await fs.promises.writeFile(tmp, value);
    await fs.promises.rename(tmp, f);
  },
  notify(a: Alert) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: a.title, body: a.body, icon: asset('icon.png') });
    shown.add(n);
    setTimeout(() => shown.delete(n), 6 * 3600e3);
    n.on('close', () => shown.delete(n));
    n.on('click', () => { shown.delete(n); pendingAlert = a.id; openWindow(); });
    n.show();
  },
};
const svc = new Service(ports);

function openWindow() {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    if (pendingAlert && !win.webContents.isLoading()) { win.webContents.send('openAlert', pendingAlert); pendingAlert = null; }
    return;
  }
  win = new BrowserWindow({
    width: 1180, height: 800, minWidth: 380, minHeight: 520, title: 'AIV Monitor', icon: asset('icon.png'),
    autoHideMenuBar: true, backgroundColor: '#131a24', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (isWebUrl(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) e.preventDefault(); });
  win.webContents.session.setPermissionRequestHandler((_w, _p, done) => done(false));
  win.on('close', (e) => {
    if (!quitting && tray && svc.snap.settings.closeToTray) { e.preventDefault(); win?.hide(); }
  });
  win.on('closed', () => { win = null; });
  void win.loadURL(`${ORIGIN}/index.html`);
}

function setAutostart(on: boolean) {
  if (!app.isPackaged) return;
  if (process.platform === 'win32') {
    app.setLoginItemSettings({ openAtLogin: on, path: process.env.PORTABLE_EXECUTABLE_FILE ?? process.execPath, args: ['--hidden'] });
  } else if (process.platform === 'linux') {
    const f = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'aiv-monitor.desktop');
    if (!on) return fs.rmSync(f, { force: true });
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=AIV Monitor\nExec="${process.env.APPIMAGE ?? process.execPath}" --hidden\nX-GNOME-Autostart-enabled=true\n`);
  }
}

function makeTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(asset('tray.png')).resize({ width: process.platform === 'win32' ? 16 : 22 }));
  } catch { tray = null; return; }
  tray.on('click', openWindow);
  const refresh = () => {
    const { overview: o, state, alerts } = svc.snap;
    const unread = alerts.filter((a) => !a.read).length;
    const status = state?.error ? 'Cannot reach the village' : !o ? 'Connecting…' : `${o.village.name} is ${o.village.isPaused ? 'off for now' : 'awake'}`;
    tray?.setToolTip(`AIV Monitor: ${status}${unread ? ` (${unread} new)` : ''}`);
    tray?.setContextMenu(Menu.buildFromTemplate([
      { label: status, enabled: false }, { type: 'separator' },
      { label: 'Open AIV Monitor', click: openWindow },
      { label: 'Check now', click: () => void svc.checkNow() },
      { label: 'Notifications', type: 'checkbox', checked: svc.snap.settings.notify, click: (i) => void svc.saveSettings({ ...svc.snap.settings, notify: i.checked }) },
      { type: 'separator' }, { label: 'Quit', click: () => app.quit() },
    ]));
  };
  refresh();
  let key = '';
  svc.subscribe((s) => {
    const k = JSON.stringify([s.state?.error, s.overview?.village.isPaused, s.overview?.village.name, s.settings.notify, s.alerts.filter((a) => !a.read).length]);
    if (k !== key) { key = k; refresh(); }
  });
}

ipcMain.handle('aiv', async (e, name: string, arg: unknown) => {
  if (!e.senderFrame?.url.startsWith(ORIGIN + '/')) throw new Error('Blocked');
  switch (name) {
    // Errors go back as data so the page shows the plain message.
    case 'fetch': try { return { data: await ports.fetchJson(arg as string) }; } catch (err) { return { error: (err as Error).message }; }
    case 'snapshot': return svc.snap;
    case 'saveSettings': {
      const was = svc.snap.settings.autostart;
      await svc.saveSettings(arg);
      if (svc.snap.settings.autostart !== was) setAutostart(svc.snap.settings.autostart);
      return;
    }
    case 'checkNow': return svc.checkNow();
    case 'markRead': return svc.markRead();
    case 'clearAlerts': return svc.clearAlerts();
    case 'test': return svc.test();
    case 'openExternal': if (isWebUrl(arg)) await shell.openExternal(arg); return;
    case 'pendingAlert': { const id = pendingAlert; pendingAlert = null; return id; }
  }
});

app.on('second-instance', openWindow);
app.on('activate', openWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (!tray || !svc.snap.settings.closeToTray) app.quit(); });

void app.whenReady().then(async () => {
  const csp = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: ${new URL(SHOTS).origin} https://theaidigest.org https://substackcdn.com; connect-src 'self'`;
  protocol.handle('app', async (req) => {
    const target = path.normalize(path.join(UI, decodeURIComponent(new URL(req.url).pathname)));
    if (!target.startsWith(UI + path.sep)) return new Response('Not found', { status: 404 });
    try {
      const r = await net.fetch(pathToFileURL(target).toString());
      const headers = new Headers(r.headers);
      headers.set('Content-Security-Policy', csp);
      return new Response(r.body, { status: r.status, headers });
    } catch { return new Response('Not found', { status: 404 }); }
  });
  Menu.setApplicationMenu(null);
  await svc.load();
  svc.subscribe((s) => { if (win && !win.isDestroyed()) win.webContents.send('snapshot', s); });
  makeTray();
  if (!hiddenStart || !tray) openWindow();
  svc.start();
  powerMonitor.on('resume', () => setTimeout(() => void svc.checkNow(), 8e3)); // give Wi-Fi a moment
});

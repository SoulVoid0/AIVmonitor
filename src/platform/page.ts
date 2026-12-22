// Host for Android (Capacitor) and for the browser during development: the monitor runs in the page itself.
import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp, registerPlugin, SystemBars, SystemBarsStyle, type PluginListenerHandle } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { isApiUrl, isWebUrl } from '../core/api.ts';
import { Service, type Ports } from '../core/service.ts';
import type { Alert } from '../core/types.ts';
import type { Host } from './host.ts';

type Perm = 'granted' | 'denied' | 'prompt';
interface VillagePlugin {
  notify(a: { id: string; kind: string; title: string; body: string }): Promise<void>;
  launchAlert(): Promise<{ id?: string }>;
  permission(): Promise<{ state: Perm }>;
  askPermission(): Promise<{ state: Perm }>;
  addListener(e: 'alertOpened', cb: (d: { id: string }) => void): Promise<PluginListenerHandle>;
}
const Village = registerPlugin<VillagePlugin>('Village');

const androidPorts: Ports = {
  async fetchJson(url) {
    if (!isApiUrl(url)) throw new Error('Blocked address');
    const r = await CapacitorHttp.get({ url, connectTimeout: 20e3, readTimeout: 60e3, responseType: 'json' });
    if (r.status !== 200) throw new Error(`The village answered with error ${r.status}.`);
    return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  },
  load: async (key) => (await Preferences.get({ key })).value,
  save: (key, value) => Preferences.set({ key, value }),
  notify: (a: Alert) => Village.notify({ id: a.id, kind: a.kind, title: a.title, body: a.body }),
};
let opened: (id: string) => void = () => {};
const webPorts: Ports = {
  async fetchJson(url) {
    if (!isApiUrl(url)) throw new Error('Blocked address');
    const r = await fetch(url.replace('https://theaidigest.org', '')); // proxied by the Vite dev server
    if (!r.ok) throw new Error(`The village answered with error ${r.status}.`);
    return r.json();
  },
  load: async (k) => localStorage.getItem(k),
  save: async (k, v) => localStorage.setItem(k, v),
  notify: (a) => { if (window.Notification?.permission === 'granted') new Notification(a.title, { body: a.body, tag: a.id }).onclick = () => opened(a.id); },
};

export async function pageHost(): Promise<Host> {
  const android = Capacitor.getPlatform() === 'android';
  const ports = android ? androidPorts : webPorts;
  const svc = new Service(ports);
  await svc.load();
  svc.start();
  if (android) {
    // While hidden, the background job takes over; on return, pick up whatever it recorded.
    void App.addListener('pause', () => svc.stop());
    void App.addListener('resume', async () => { await svc.load(); svc.start(); });
  }
  const webPerm = (p?: NotificationPermission): Perm => (!p ? 'denied' : p === 'default' ? 'prompt' : p);
  return {
    kind: android ? 'android' : 'web',
    fetchJson: ports.fetchJson,
    subscribe: (cb) => { cb(svc.snap); svc.subscribe(cb); },
    saveSettings: (s) => svc.saveSettings(s), checkNow: () => svc.checkNow(),
    markRead: () => svc.markRead(), clearAlerts: () => svc.clearAlerts(), test: () => svc.test(),
    openExternal: (url) => { if (isWebUrl(url)) window.open(url, '_blank', 'noopener'); },
    onOpenAlert: (cb) => {
      opened = cb;
      if (!android) return;
      void Village.addListener('alertOpened', (d) => cb(d.id));
      void Village.launchAlert().then((d) => d.id && cb(d.id));
    },
    permission: async () => (android ? (await Village.permission()).state : webPerm(window.Notification?.permission)),
    askPermission: async () => (android ? (await Village.askPermission()).state : webPerm(await window.Notification?.requestPermission())),
    setDark: android ? (dark) => void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }) : undefined,
    onBack: android ? (cb) => void App.addListener('backButton', () => { if (!cb()) void App.minimizeApp(); }) : undefined,
  };
}

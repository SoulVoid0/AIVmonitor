import { contextBridge, ipcRenderer } from 'electron';
import type { Snapshot } from '../src/core/service.ts';
import type { Settings } from '../src/core/types.ts';

const call = (name: string, arg?: unknown) => ipcRenderer.invoke('aiv', name, arg);
contextBridge.exposeInMainWorld('aiv', {
  kind: 'desktop', os: process.platform,
  fetchJson: async (url: string) => {
    const r = await call('fetch', url);
    if (r.error) throw new Error(r.error);
    return r.data;
  },
  subscribe: (cb: (s: Snapshot) => void) => { ipcRenderer.on('snapshot', (_e, s) => cb(s)); void call('snapshot').then(cb); },
  saveSettings: (s: Settings) => call('saveSettings', s), checkNow: () => call('checkNow'),
  markRead: () => call('markRead'), clearAlerts: () => call('clearAlerts'), test: () => call('test'),
  openExternal: (url: string) => void call('openExternal', url),
  onOpenAlert: (cb: (id: string) => void) => { ipcRenderer.on('openAlert', (_e, id) => cb(id)); void call('pendingAlert').then((id) => id && cb(id)); },
  permission: async () => 'granted', askPermission: async () => 'granted',
});

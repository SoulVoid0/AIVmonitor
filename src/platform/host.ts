import type { Settings } from '../core/types.ts';
import type { Snapshot } from '../core/service.ts';

/** What the interface needs from whichever platform it is running on. */
export interface Host {
  kind: 'desktop' | 'android' | 'web';
  os?: string;
  /** GET a documented village API address and return its JSON. */
  fetchJson(url: string): Promise<any>;
  subscribe(cb: (s: Snapshot) => void): void;
  saveSettings(s: Settings): Promise<void>;
  checkNow(): Promise<void>;
  markRead(): Promise<void>;
  clearAlerts(): Promise<void>;
  test(): Promise<void>;
  openExternal(url: string): void;
  /** Called with an alert id when the user taps a notification. */
  onOpenAlert(cb: (id: string) => void): void;
  permission(): Promise<'granted' | 'denied' | 'prompt'>;
  askPermission(): Promise<'granted' | 'denied' | 'prompt'>;
  /** Tells the phone whether its status bar icons sit on a dark page. */
  setDark?(dark: boolean): void;
  /** Android hardware back: return true when the app handled it. */
  onBack?(cb: () => boolean): void;
}
declare global { interface Window { aiv?: Host } }

export async function getHost(): Promise<Host> {
  if (window.aiv) return window.aiv;
  const { pageHost } = await import('./page.ts');
  return pageHost();
}

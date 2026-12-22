import type { Alert, MonitorState, Overview, Settings, VEvent } from './types.ts';
import { toEvents, urls } from './api.ts';
import { cleanSettings, evaluate } from './rules.ts';
import { inQuietHours } from './time.ts';

/** What each platform has to provide. */
export interface Ports {
  fetchJson(url: string): Promise<any>;
  load(key: string): Promise<string | null>;
  save(key: string, value: string): Promise<void>;
  notify(alert: Alert): void | Promise<void>;
  now?: () => number;
}
export interface Snapshot {
  settings: Settings; state: MonitorState | null; overview: Overview | null; alerts: Alert[];
  /** The latest batch of new events, oldest first, and the event index it continues from. */
  live: VEvent[]; liveFrom: number; checking: boolean;
}
export const KEYS = { settings: 'aiv.settings', state: 'aiv.state', alerts: 'aiv.alerts', overview: 'aiv.overview', due: 'aiv.nextDue' } as const;

/** Polls one village and turns changes into alerts. Runs in Electron's main process, in the Android app and in its background job. */
export class Service {
  snap: Snapshot = { settings: cleanSettings(null), state: null, overview: null, alerts: [], live: [], liveFrom: 0, checking: false };
  private subs = new Set<(s: Snapshot) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private inflight: Promise<void> | null = null;
  private generation = 0;

  constructor(private ports: Ports) {}
  private now() { return this.ports.now?.() ?? Date.now(); }
  private emit() { for (const f of this.subs) f(this.snap); }
  private patch(p: Partial<Snapshot>) { this.snap = { ...this.snap, ...p }; this.emit(); }
  subscribe(f: (s: Snapshot) => void) { this.subs.add(f); return () => void this.subs.delete(f); }

  private async read(key: string): Promise<any> {
    try { const v = await this.ports.load(key); return v ? JSON.parse(v) : null; } catch { return null; }
  }
  private put(key: string, v: unknown) { return this.ports.save(key, JSON.stringify(v)); }

  /** Read saved data. Also used on Android when the app returns, to pick up what the background job did. */
  async load() {
    const [settings, state, alerts, overview] = await Promise.all([this.read(KEYS.settings), this.read(KEYS.state), this.read(KEYS.alerts), this.read(KEYS.overview)]);
    const s = cleanSettings(settings);
    this.patch({
      settings: s, state: state?.slug === s.village ? state : null, alerts: Array.isArray(alerts) ? alerts : [],
      overview: overview?.village?.slug === s.village ? overview : this.snap.overview?.village.slug === s.village ? this.snap.overview : null,
    });
  }
  start() { this.running = true; void this.checkNow(); }
  stop() { this.running = false; clearTimeout(this.timer); }
  private schedule() {
    clearTimeout(this.timer);
    if (!this.running) return;
    const wait = Math.max(5e3, (this.snap.state?.nextDue ?? this.now() + 60e3) - this.now());
    // Re-check at least each half hour, so a laptop that slept does not trust a stale timer.
    this.timer = setTimeout(() => void this.checkNow(), Math.min(wait, 30 * 60e3));
  }

  checkNow(): Promise<void> {
    return (this.inflight ??= this.check().finally(() => { this.inflight = null; this.schedule(); }));
  }
  private async check() {
    const gen = this.generation, { settings } = this.snap;
    const prev = this.snap.state;
    this.patch({ checking: true });
    try {
      const o: Overview = await this.ports.fetchJson(urls.overview(settings.village));
      if (!o?.village?.id || !Array.isArray(o.agents)) throw new Error('The village sent a reply this app does not understand.');
      let fresh: VEvent[] = [];
      if (prev?.slug === o.village.slug && o.latestEventIndex > prev.cursor) fresh = toEvents(await this.ports.fetchJson(urls.since(o.village.id, prev.cursor)));
      if (gen !== this.generation) return; // the village was switched while we were asking
      const { state, alerts } = evaluate(prev, o, fresh, this.snap.settings, this.now());
      this.patch({ overview: o, state, ...(fresh.length ? { live: fresh.sort((a, b) => a.i - b.i), liveFrom: prev!.cursor } : {}) });
      await Promise.all([this.put(KEYS.state, state), this.put(KEYS.overview, o), this.ports.save(KEYS.due, String(state.nextDue))]);
      await this.deliver(alerts);
    } catch (err) {
      if (gen !== this.generation) return;
      const failures = (prev?.failures ?? 0) + 1;
      const error = err instanceof Error ? err.message : String(err);
      const base: MonitorState = prev ?? { slug: '', cursor: 0, paused: true, goalKey: '', summaryDate: '', agentIds: [], checkedAt: 0, nextDue: 0, failures: 0 };
      const state = { ...base, failures, error, nextDue: this.now() + Math.min(30, 2 ** (failures - 1)) * 60e3 };
      this.patch({ state });
      // Without a baseline there is nothing worth remembering between runs.
      if (prev?.slug) await Promise.all([this.put(KEYS.state, state), this.ports.save(KEYS.due, String(state.nextDue))]);
    } finally { this.patch({ checking: false }); }
  }
  private async deliver(alerts: Alert[]) {
    const { settings } = this.snap;
    const known = new Set(this.snap.alerts.map((a) => a.id));
    const fresh = alerts.filter((a) => !known.has(a.id));
    if (!fresh.length) return;
    const silent = !settings.notify || inQuietHours(settings.quiet, new Date(this.now()));
    const marked = fresh.map((a) => (silent ? { ...a, silent } : a));
    await this.setAlerts([...marked.reverse(), ...this.snap.alerts].slice(0, 200));
    if (!silent) for (const a of fresh) await this.ports.notify(a);
  }
  private async setAlerts(alerts: Alert[]) { this.patch({ alerts }); await this.put(KEYS.alerts, alerts); }
  markRead() { return this.snap.alerts.some((a) => !a.read) ? this.setAlerts(this.snap.alerts.map((a) => ({ ...a, read: true }))) : Promise.resolve(); }
  clearAlerts() { return this.setAlerts([]); }
  async test() {
    await this.ports.notify({ id: `test:${this.now()}`, kind: 'test', title: 'Notifications are working', body: 'This is what an alert from the village looks like.', at: this.now() });
  }
  async saveSettings(raw: unknown) {
    const next = cleanSettings(raw), old = this.snap.settings;
    const moved = next.village !== old.village;
    if (moved) { this.generation++; this.patch({ settings: next, state: null, overview: null, live: [] }); }
    else {
      const o = this.snap.overview, st = this.snap.state;
      const due = o && st && !st.error && next.pollMinutes !== old.pollMinutes && !o.village.isPaused ? { ...st, nextDue: st.checkedAt + next.pollMinutes * 60e3 } : st;
      this.patch({ settings: next, state: due });
    }
    await this.put(KEYS.settings, next);
    if (moved) { await this.inflight; await this.checkNow(); } else this.schedule();
  }
}

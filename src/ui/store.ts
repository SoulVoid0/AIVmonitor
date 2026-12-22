import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { MAIN_VILLAGE, roomNames, toEvents, urls } from '../core/api.ts';
import { mergeWall, type Wall } from '../core/live.ts';
import type { VillageInfo } from '../core/pages.ts';
import type { Snapshot } from '../core/service.ts';
import type { Agent, VEvent } from '../core/types.ts';
import type { Host } from '../platform/host.ts';

export interface Day { date: string; events: VEvent[]; last: number; loading: boolean; error?: string; rooms: Record<string, string> }
const VIEWS = ['now', 'chat', 'agents', 'explore', 'alerts', 'settings'] as const;
export type View = (typeof VIEWS)[number];
export interface Route { view: View; date?: string; at?: number; agent?: string; session?: string; kind?: string; tab?: string; goal?: string }

export const go = (r: Route) => {
  const { view, ...rest } = r;
  const p = new URLSearchParams(Object.entries(rest).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
  location.hash = `/${view}${p.size ? '?' + p : ''}`;
};
export function parseRoute(hash: string): Route {
  const [path, query] = hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(query), get = (k: string) => p.get(k) ?? undefined;
  return { view: VIEWS.includes(path as View) ? (path as View) : 'now', tab: get('tab'), goal: get('goal'), date: get('date'), at: Number(get('at')) || undefined, agent: get('agent'), session: get('session'), kind: get('kind') };
}
export function useRoute(): Route {
  const [r, set] = useState(() => parseRoute(location.hash));
  useEffect(() => { const f = () => set(parseRoute(location.hash)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}

/** Holds one village's days in memory and keeps the newest one current as the monitor finds events. */
export class Days {
  private map = new Map<string, Day>();
  private subs = new Set<() => void>();
  private village = '';
  private catching = false;
  constructor(private host: Host) {}
  subscribe(f: () => void) { this.subs.add(f); return () => void this.subs.delete(f); }
  private set(d: Day) {
    this.map.delete(d.date); this.map.set(d.date, d);
    while (this.map.size > 4) this.map.delete(this.map.keys().next().value!); // a day can be several MB
    for (const f of this.subs) f();
  }
  get(date: string | undefined): Day | undefined { return date ? this.map.get(date) : undefined; }

  onSnapshot(s: Snapshot) {
    const v = s.overview?.village;
    if (!v) return;
    if (v.id !== this.village) { this.village = v.id; this.map.clear(); for (const f of this.subs) f(); return; }
    const day = this.map.get(v.latestDay);
    if (!day || day.loading || day.error || !s.state || s.state.cursor <= day.last) return;
    if (s.live.length && s.liveFrom <= day.last) this.merge(day, s.live, s.state.cursor);
    else void this.catchUp(day); // the phone was asleep and the background job moved on without us
  }
  private merge(day: Day, more: VEvent[], last = 0) {
    const seen = new Set(day.events.map((e) => e.i));
    const add = more.filter((e) => !seen.has(e.i));
    const events = add.length ? [...add, ...day.events].sort((a, b) => b.i - a.i) : day.events;
    this.set({ ...day, events, last: Math.max(day.last, last, events[0]?.i ?? 0), rooms: roomNames(add, { ...day.rooms }) });
  }
  private async catchUp(day: Day) {
    if (this.catching) return;
    this.catching = true;
    try {
      const body = await this.host.fetchJson(urls.since(this.village, day.last));
      if (this.map.get(day.date) === day) this.merge(day, toEvents(body), body.lastEventIndex);
    } catch { /* the next check tries again */ } finally { this.catching = false; }
  }
  async load(date: string, force = false) {
    const have = this.map.get(date), village = this.village;
    if (!village || (have && !force && !have.error)) return;
    this.set({ date, events: have?.events ?? [], last: 0, loading: true, rooms: have?.rooms ?? {} });
    try {
      const events: VEvent[] = [];
      let last = 0;
      for (let page = 1; page <= 6; page++) {
        const body = await this.host.fetchJson(urls.day(village, date, page));
        events.push(...toEvents(body));
        last = Math.max(last, body.lastEventIndex ?? 0);
        if (!body.hasMore) break;
      }
      if (this.village !== village) return;
      events.sort((a, b) => b.i - a.i);
      this.set({ date, events, last: Math.max(last, events[0]?.i ?? 0), loading: false, rooms: roomNames(events) });
    } catch (e) {
      if (this.village === village) this.set({ date, events: [], last: 0, loading: false, rooms: {}, error: (e as Error).message });
    }
  }
}

export interface Ctx { host: Host; snap: Snapshot; days: Days; agents: Map<string, Agent>; route: Route }
export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

/** The requested village day, loading it if needed. */
export function useDay(date: string | undefined): Day | undefined {
  const { days, snap } = useApp();
  const [, tick] = useState(0);
  const village = snap.overview?.village.id;
  useEffect(() => days.subscribe(() => tick((n) => n + 1)), [days]);
  useEffect(() => { if (date && village) void days.load(date); }, [days, date, village]);
  return days.get(date);
}

const cache = new Map<string, any>();
/** Fetch something once and keep it. `changing` shows the kept copy and then asks again. */
export function useFetch(url: string | null, changing = false): { data?: any; error?: string; retry: () => void } {
  const { host } = useApp();
  const [st, set] = useState<{ url: string | null; data?: any; error?: string }>({ url: null });
  const [n, again] = useState(0);
  useEffect(() => {
    if (!url) return;
    const have = cache.get(url);
    set({ url, data: have });
    if (have && !changing && !n) return;
    let live = true;
    host.fetchJson(url).then((data) => { cache.set(url, data); if (cache.size > 60) cache.delete(cache.keys().next().value!); if (live) set({ url, data }); }, (e: Error) => live && !have && set({ url, error: e.message }));
    return () => { live = false; };
  }, [url, n, changing]);
  return { ...(st.url === url ? { data: st.data, error: st.error } : {}), retry: () => again((x) => x + 1) };
}
// Kept between runs, so the last known screens show at once.
const WALL = 'aiv.wall.1';
let wall: { village: string; data: Wall; got: number } | null = (() => { try { return JSON.parse(localStorage.getItem(WALL) ?? 'null'); } catch { return null; } })();
/** Everybody's screens. One large request, then a small one each minute while the agents work and the page is on show. */
export function useWall(): { data?: Wall; error?: string; loading: boolean; retry: () => void } {
  const { host, snap } = useApp();
  const v = snap.overview?.village, id = v?.id, awake = !!v && !v.isPaused;
  const [st, set] = useState<{ id?: string; data?: Wall; error?: string }>({ id: wall?.village, data: wall?.data });
  const [n, again] = useState(0), [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!id) return;
    let on = true, busy = false, timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      clearTimeout(timer);
      if (busy || document.hidden) return;
      const have = wall?.village === id ? wall : null, age = have ? Date.now() - have.got : Infinity;
      if (age >= 55e3 && (awake || age > 30 * 60e3)) {
        busy = true;
        setLoading(true);
        try {
          let next: Wall = await host.fetchJson(urls.live(id, age < 10 * 60e3 ? have!.data.fetchedAt : undefined));
          if (have && age < 10 * 60e3) next = next.date === have.data.date ? mergeWall(have.data, next) : await host.fetchJson(urls.live(id));
          wall = { village: id, data: next, got: Date.now() };
          try { localStorage.setItem(WALL, JSON.stringify(wall)); } catch { /* no room: it is only a head start */ }
          if (on) set({ id, data: next });
        } catch (e) { if (on) set((s) => ({ ...s, id, error: (e as Error).message })); } finally { busy = false; if (on) setLoading(false); }
      } else if (have) set({ id, data: have.data });
      if (on && awake) timer = setTimeout(load, 60e3);
    };
    void load();
    document.addEventListener('visibilitychange', load);
    return () => { on = false; clearTimeout(timer); document.removeEventListener('visibilitychange', load); };
  }, [id, awake, n, host]);
  return { ...(st.id === id ? { data: st.data, error: st.error } : {}), loading, retry: () => again((x) => x + 1) };
}
/** Names of all rooms, and ids of past goals. */
export function useInfo(): VillageInfo | undefined { const { snap } = useApp(); return useFetch(snap.overview ? urls.village(snap.overview.village.id) : null).data; }
export function useNow(ms = 30e3): number {
  const [n, set] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}
export const isMain = (s: Snapshot) => s.settings.village === MAIN_VILLAGE;

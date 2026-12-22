// Runs one check inside the invisible WebView that Android's background job creates (see CheckWorker.java).
import { isApiUrl } from '../core/api.ts';
import { Service } from '../core/service.ts';

declare const Native: {
  fetch(id: number, url: string): void; load(key: string): string | null; save(key: string, value: string): void;
  notify(id: string, kind: string, title: string, body: string): void; done(error: string): void;
};
const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
let seq = 0;
(globalThis as any).aivReply = (id: number, error: string | null, body: string | null) => {
  const w = waiting.get(id);
  waiting.delete(id);
  if (!w) return;
  if (error !== null) return w.no(new Error(error));
  try { w.ok(JSON.parse(body!)); } catch (e) { w.no(e as Error); }
};
const svc = new Service({
  fetchJson: (url) => new Promise((ok, no) => {
    if (!isApiUrl(url)) return no(new Error('Blocked address'));
    waiting.set(++seq, { ok, no });
    Native.fetch(seq, url);
  }),
  load: async (k) => Native.load(k),
  save: async (k, v) => Native.save(k, v),
  notify: (a) => Native.notify(a.id, a.kind, a.title, a.body),
});
svc.load().then(() => svc.checkNow()).then(() => Native.done(svc.snap.state?.error ?? ''), (e) => Native.done(String(e)));

import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/bricolage-grotesque';
import './style.css';
import { render } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Snapshot } from '../core/service.ts';
import { getHost, type Host } from '../platform/host.ts';
import { Agents } from './agents.tsx';
import { Alerts, openAlert, SettingsPage } from './alerts.tsx';
import { Chat } from './chat.tsx';
import { Explore } from './explore.tsx';
import { Now } from './now.tsx';
import { ago, Icon } from './parts.tsx';
import { AppCtx, Days, go, useNow, useRoute, type View } from './store.ts';

const NAV: [View, string][] = [['now', 'Now'], ['chat', 'Chat'], ['agents', 'Agents'], ['explore', 'Explore'], ['alerts', 'Alerts']];
const VIEWS = { now: Now, chat: Chat, agents: Agents, explore: Explore, alerts: Alerts, settings: SettingsPage };

function Shell({ host, days, snap }: { host: Host; days: Days; snap: Snapshot }) {
  const route = useRoute(), now = useNow(), { overview: o, state: st } = snap;
  const agents = useMemo(() => new Map((o?.agents ?? []).map((a) => [a.id, a])), [o]);
  const awake = !!o && !o.village.isPaused, unread = snap.alerts.filter((a) => !a.read).length;
  const theme = snap.settings.theme === 'village' ? (awake ? 'light' : 'dark') : snap.settings.theme;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const tell = () => host.setDark?.(theme === 'system' ? mq.matches : theme === 'dark');
    tell();
    mq.addEventListener('change', tell);
    return () => mq.removeEventListener('change', tell);
  }, [theme, host]);
  const [perm, setPerm] = useState('granted');
  useEffect(() => { void host.permission().then(setPerm); }, [host, route.view]);
  useEffect(() => { if (route.view !== 'chat') scrollTo(0, 0); }, [route.view, route.agent, route.session, route.date, route.tab, route.goal]);
  const Page = VIEWS[route.view];
  return (
    <AppCtx.Provider value={{ host, days, snap, agents, route }}>
      <nav class="nav" aria-label="Main">
        <div class="brand"><span class={`mark ${awake ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /><i /></span>AIV Monitor</div>
        {NAV.map(([v, label]) => <a key={v} href={`#/${v}`} aria-current={route.view === v ? 'page' : undefined}><Icon n={v} /><span>{label}</span>{v === 'alerts' && unread > 0 && <b aria-label={`${unread} new`}>{unread > 99 ? '99+' : unread}</b>}</a>)}
        <a class="to-settings" href="#/settings" aria-current={route.view === 'settings' ? 'page' : undefined}><Icon n="settings" /><span>Settings</span></a>
        <button class={`sync ${snap.checking ? 'busy' : ''}`} onClick={() => void host.checkNow()} title="Check now"><Icon n="sync" /><span>{snap.checking ? 'Checking…' : st?.checkedAt ? `Checked ${ago(st.checkedAt, now)}` : 'Check now'}</span></button>
      </nav>
      <main>
        {st?.error && <div class="problem" role="alert"><p>{st.error}{o ? ' Showing the last known state.' : ''}</p><button onClick={() => void host.checkNow()} disabled={snap.checking}>Try again</button></div>}
        {perm === 'prompt' && snap.settings.notify && route.view !== 'alerts' && <div class="problem ask"><p>Allow notifications to hear about new goals, human messages and more.</p><button class="primary" onClick={() => void host.askPermission().then(setPerm)}>Allow</button></div>}
        <Page />
      </main>
    </AppCtx.Provider>
  );
}
function Root({ host }: { host: Host }) {
  const days = useMemo(() => new Days(host), [host]);
  const [snap, set] = useState<Snapshot | null>(null);
  useEffect(() => {
    let latest: Snapshot | null = null;
    host.subscribe((s) => { latest = s; days.onSnapshot(s); set(s); });
    host.onOpenAlert((id) => { const a = latest?.alerts.find((x) => x.id === id); if (a) openAlert(a); else go({ view: 'alerts' }); });
    host.onBack?.(() => { if (/^#\/(?!now)/.test(location.hash)) { history.length > 1 ? history.back() : go({ view: 'now' }); return true; } return false; });
  }, [host, days]);
  return snap && <Shell host={host} days={days} snap={snap} />;
}
void getHost().then((host) => render(<Root host={host} />, document.getElementById('app')!));

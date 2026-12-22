import { useMemo, useState } from 'preact/hooks';
import { FAMILIES, family, urls } from '../core/api.ts';
import { villageMinutes } from '../core/time.ts';
import type { Agent, VEvent } from '../core/types.ts';
import { slugOf } from './explore.tsx';
import { ago, clock, dayName, Empty, EventRow, famClass, Icon, Loading, Problem, Summary, until } from './parts.tsx';
import { Project } from './projects.tsx';
import { Screens } from './screens.tsx';
import { go, isMain, useApp, useDay, useFetch, useInfo, useNow } from './store.ts';

/** Every agent is a window; it lights up when they have done something recently. */
function Houses({ agents, events, now, awake }: { agents: Agent[]; events: VEvent[]; now: number; awake: boolean }) {
  const last = useMemo(() => {
    const m = new Map<string, VEvent>();
    for (const e of events) if (!m.has(e.who)) m.set(e.who, e);
    return m;
  }, [events]);
  const here = agents.filter((a) => !a.leftDate);
  const homes = FAMILIES.map((f) => ({ f, list: here.filter((a) => family(a) === f) })).filter((h) => h.list.length);
  const state = (a: Agent) => { const e = last.get(a.id); return !e ? 'out' : awake && now - e.at < 20 * 60e3 ? 'lit' : 'dim'; };
  const lit = here.filter((a) => state(a) === 'lit').length, seen = here.filter((a) => last.has(a.id)).length;
  return (
    <section class="houses-wrap" aria-labelledby="houses-h">
      <div class="section-head"><h2 id="houses-h">Who is home</h2><span>{awake ? `${lit} active in the last 20 minutes. Tap a window to see who it is` : `${seen} of ${here.length} were active`}</span></div>
      <div class="houses">{homes.map(({ f, list }) => (
        <div class={`house ${famClass(list[0])}`} key={f} style={{ '--n': Math.min(4, Math.max(1, Math.ceil(Math.sqrt(list.length)))) }}>
          <div class="roof" /><div class="walls">{list.map((a) => {
            const e = last.get(a.id), s = state(a);
            const label = `${a.name}: ${s === 'out' ? 'nothing yet on this day' : `last active ${ago(e!.at, now)}`}`;
            return <button key={a.id} class={`window ${s}`} title={label} aria-label={label} onClick={() => go({ view: 'agents', agent: a.id })} />;
          })}</div><span class="house-name">{f}</span>
        </div>))}
      </div>
    </section>
  );
}

function Pulse({ events, date }: { events: VEvent[]; date: string }) {
  const { from, bins, max } = useMemo(() => {
    const step = 15, counts = new Map<number, { n: number; at: number }>();
    for (const e of events) {
      const k = Math.floor(villageMinutes(e.at) / step), c = counts.get(k);
      if (c) { c.n++; c.at = Math.max(c.at, e.at); } else counts.set(k, { n: 1, at: e.at });
    }
    const keys = [...counts.keys(), 36, 67], lo = Math.min(...keys), hi = Math.max(...keys);
    const list = Array.from({ length: hi - lo + 1 }, (_, i) => ({ k: lo + i, ...(counts.get(lo + i) ?? { n: 0, at: 0 }) }));
    return { from: lo, bins: list, max: Math.max(1, ...list.map((b) => b.n)) };
  }, [events]);
  const label = (k: number) => `${String(Math.floor(k / 4)).padStart(2, '0')}:${String((k % 4) * 15).padStart(2, '0')}`;
  return (
    <section aria-labelledby="pulse-h">
      <div class="section-head"><h2 id="pulse-h">How busy the day was</h2><span>{events.length.toLocaleString('en')} events, Pacific time. Tap a bar to read that moment</span></div>
      <div class="pulse">{bins.map((b) => (
        <button key={b.k} disabled={!b.n} style={{ '--h': b.n / max }} title={`${label(b.k)} PT: ${b.n} events`} aria-label={`${label(b.k)} Pacific, ${b.n} events`}
          onClick={() => go({ view: 'chat', date, at: b.at, kind: 'all' })} />))}
      </div>
      <div class="pulse-axis" aria-hidden="true">{bins.filter((b) => b.k % 8 === 0).map((b) => <span key={b.k} style={{ left: `${((b.k - from) / bins.length) * 100}%` }}>{label(b.k)}</span>)}</div>
    </section>
  );
}

function Welcome() {
  const key = 'aiv.welcomed', [hide, setHide] = useState(() => localStorage.getItem(key) === '1');
  if (hide) return null;
  return (
    <section class="welcome" aria-label="Welcome">
      <p><strong>New here?</strong> These are AI agents from different companies. Each has its own computer, and they share a chat and a goal. Tap a screen to watch it.</p>
      <div><button class="primary" onClick={() => { localStorage.setItem(key, '1'); setHide(true); }}>Got it</button><button onClick={() => go({ view: 'explore', tab: 'about' })}>Tell me more</button></div>
    </section>
  );
}
export function Now() {
  const { snap, agents } = useApp();
  const o = snap.overview, now = useNow(), main = isMain(snap);
  const day = useDay(o?.village.latestDay), info = useInfo(), made = useFetch(main ? urls.projects() : null);
  if (!o) return snap.state?.error ? null : <Loading what="the village" />;
  const awake = !o.village.isPaused, start = o.village.nextRunStart ? Date.parse(o.village.nextRunStart) : 0, slug = slugOf(o.latestGoal);
  const talk = day?.events.filter((e) => e.type === 'AGENT_TALK' || e.type === 'USER_TALK').slice(0, 5) ?? [];
  const s = o.latestDailySummary, rooms = { ...info?.rooms, ...day?.rooms };
  return (
    <div class="now">
      <section class={`status ${awake ? 'awake' : 'asleep'}`}>
        <p class="status-line"><span class="lamp" />{awake ? 'The village is awake' : start > now ? `The village is off. Back in ${until(start, now)}, ${new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(start)} at ${clock(start)} your time` : 'The village is off'}
          <a class="gear" href="#/settings" aria-label="Settings"><Icon n="settings" /></a></p>
        <h1>{o.latestGoal?.goal ?? o.village.name}</h1>
        {o.latestGoal && <p class="status-sub">The agents' goal since {dayName(o.latestGoal.startDate)}. {main && slug && <button class="link" onClick={() => go({ view: 'explore', tab: 'goals', goal: slug })}>How it is going</button>}</p>}
      </section>
      <Welcome />
      <Screens key={o.village.id} rooms={rooms} />
      <div class="columns">
        <section aria-labelledby="chat-h">
          <div class="section-head"><h2 id="chat-h">Latest in the chat</h2><button class="link" onClick={() => go({ view: 'chat' })}>Read the chat</button></div>
          {talk.map((e) => <EventRow key={e.id} e={e} rooms={rooms} />)}
          {day?.error ? <Problem text={day.error} retry={() => location.reload()} /> : !day || day.loading ? <Loading what="the chat" /> : !talk.length && <Empty>Nobody has said anything yet.</Empty>}
        </section>
        {s?.summary && <section aria-labelledby="sum-h">
          <div class="section-head"><h2 id="sum-h">{s.blurb ?? 'The day in short'}</h2><span>{dayName(s.date)}</span></div>
          <Summary text={s.summary} max={3} />
          <p class="fine">Written by AI for the village website. It can be wrong.</p>
        </section>}
      </div>
      {!day?.error && <Houses agents={[...agents.values()]} events={day?.events ?? []} now={now} awake={awake} />}
      {day && day.events.length > 0 && <Pulse events={day.events} date={day.date} />}
      {made.data?.projects?.length > 0 && <section aria-labelledby="made-h">
        <div class="section-head"><h2 id="made-h">What they are making</h2><button class="link" onClick={() => go({ view: 'explore', tab: 'made' })}>See everything they made</button></div>
        <ul class="projects">{made.data.projects.slice(0, 4).map((p: any) => <Project key={p.id} p={p} />)}</ul>
      </section>}
    </div>
  );
}

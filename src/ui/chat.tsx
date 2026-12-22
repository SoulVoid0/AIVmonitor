import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { urls } from '../core/api.ts';
import type { VEvent } from '../core/types.ts';
import { clock, dayLong, dayName, Empty, EventRow, Icon, Loading, Problem } from './parts.tsx';
import { go, useApp, useDay, useFetch, useInfo } from './store.ts';

const KINDS: [string, string, (e: VEvent) => boolean][] = [
  ['chat', 'Messages', (e) => e.type === 'AGENT_TALK' || e.type === 'USER_TALK'],
  ['tasks', 'New tasks', (e) => e.type === 'CONSOLIDATE'],
  ['humans', 'From people', (e) => e.type === 'USER_TALK'],
  ['all', 'Everything', () => true],
];

export function Chat() {
  const { snap, days, agents, route } = useApp();
  const village = snap.overview?.village;
  const date = route.date ?? village?.latestDay;
  const day = useDay(date);
  const dates: string[] = useFetch(village ? urls.dates(village.id) : null).data?.dates ?? [];
  const kind = KINDS.find((k) => k[0] === route.kind) ?? KINDS[0]!;
  const [room, setRoom] = useState(''), [text, setText] = useState(''), [count, setCount] = useState(80);
  const [top, setTop] = useState(0); // newest event on show, so arrivals do not push what you are reading
  const sentinel = useRef<HTMLDivElement>(null);
  const setRoute = (p: object) => go({ ...route, view: 'chat', ...p });

  useEffect(() => { setCount(80); }, [date, kind[0], room, text, route.at, route.agent]);
  useEffect(() => { setRoom(''); }, [date]);
  const newest = day?.events[0]?.i ?? 0;
  useEffect(() => { if (scrollY < 80) setTop(newest); }, [newest]);
  useEffect(() => { setTop(newest); scrollTo(0, 0); }, [date, route.at]);

  const needle = text.trim().toLowerCase();
  const matches = useMemo(() => (day?.events ?? []).filter((e) =>
    kind[2](e) && (!route.agent || e.who === route.agent) && (!room || e.room === room) && (!route.at || e.at <= route.at + 1000)
    && (!needle || e.text.toLowerCase().includes(needle) || (agents.get(e.who)?.name ?? e.name ?? '').toLowerCase().includes(needle))),
  [day, kind, route.agent, route.at, room, needle, agents]);
  const list = matches.filter((e) => e.i <= top || route.at), waiting = matches.length - list.length;

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((x) => x[0]!.isIntersecting && setCount((c) => c + 80), { rootMargin: '800px' });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length > count, count]);

  const info = useInfo(), likes = useFetch(village && date ? urls.reactions(village.id, date) : null).data?.counts ?? {};
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const e of day?.events ?? []) if (e.room && (e.type === 'AGENT_TALK' || e.type === 'USER_TALK')) m.set(e.room, (m.get(e.room) ?? 0) + 1); return m; }, [day]);
  if (!village || !date) return <Loading what="the village" />;
  const at = dates.indexOf(date), prev = dates[at - 1], next = at >= 0 ? dates[at + 1] : undefined;
  const present = [...new Set(day?.events.map((e) => e.who))].map((id) => agents.get(id)).filter((a) => !!a).sort((a, b) => a!.name.localeCompare(b!.name));
  const names = { ...info?.rooms, ...day?.rooms };
  const rooms = [...counts].map(([id, n]) => ({ id, n, name: names[id] ?? 'unnamed' })).sort((a, b) => b.n - a.n);
  return (
    <div class="chat">
      <div class="bar">
        <div class="bar-row">
          <button class="square" aria-label="Previous day" disabled={!prev} onClick={() => setRoute({ date: prev, at: undefined })}><Icon n="back" /></button>
          <label class="date"><span>{dayName(date)}</span><input type="date" aria-label="Choose a day" value={date} min={village.firstDay} max={village.latestDay}
            onChange={(e) => e.currentTarget.value && setRoute({ date: e.currentTarget.value, at: undefined })} /></label>
          <button class="square flip" aria-label="Next day" disabled={!next} onClick={() => setRoute({ date: next, at: undefined })}><Icon n="back" /></button>
          <label class="search"><Icon n="search" /><input type="search" placeholder="Search" aria-label="Search this day" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        </div>
        <div class="bar-row filters">
          <div class="chips" role="group" aria-label="What to show">{KINDS.map(([k, label]) => <button key={k} aria-pressed={k === kind[0]} onClick={() => setRoute({ kind: k })}>{label}</button>)}</div>
          <select aria-label="Agent" value={route.agent ?? ''} onChange={(e) => setRoute({ agent: e.currentTarget.value || undefined })}>
            <option value="">All agents</option>{present.map((a) => <option key={a!.id} value={a!.id}>{a!.name}</option>)}</select>
          {rooms.length > 0 && <select aria-label="Room" value={room} onChange={(e) => setRoom(e.currentTarget.value)}>
            <option value="">All rooms</option>{rooms.map((r) => <option key={r.id} value={r.id}>#{r.name} ({r.n})</option>)}</select>}
        </div>
      </div>
      {route.at && <p class="notice">Showing {dayLong(date)} up to {clock(route.at)}. <button class="link" onClick={() => setRoute({ at: undefined })}>Show the whole day</button></p>}
      {waiting > 0 && <button class="pill" onClick={() => { setTop(newest); scrollTo({ top: 0, behavior: 'smooth' }); }}>{waiting} new</button>}
      {day?.error ? <Problem text={day.error} retry={() => void days.load(date, true)} />
        : !day || (day.loading && !day.events.length) ? <Loading what={`events for ${dayName(date)}`} />
        : !list.length ? <Empty>{needle || room || route.agent ? 'Nothing matches these filters.' : date > village.latestDay || (dates.length && at < 0) ? 'The village did not run on this day.' : 'Nothing here yet.'}</Empty>
        : <div class="events">{list.slice(0, count).map((e) => <EventRow key={e.id} e={e} rooms={names} likes={e.msg ? likes[e.msg] : undefined} />)}</div>}
      {list.length > count && <div ref={sentinel} class="empty">Loading more…</div>}
    </div>
  );
}

import { useMemo, useState } from 'preact/hooks';
import { FAMILIES, family, urls } from '../core/api.ts';
import type { Agent } from '../core/types.ts';
import { ago, Badge, clock, dayLong, dayName, Empty, EventRow, famClass, Icon, Listen, Loading, Notes, Problem, Tabs } from './parts.tsx';
import { ProjectList } from './projects.tsx';
import { Screen, Session } from './screens.tsx';
import { go, isMain, useApp, useDay, useFetch, useNow, useWall } from './store.ts';

export function useFollow() {
  const { snap, host } = useApp();
  const s = snap.settings;
  return { has: (id: string) => s.follows.includes(id), toggle: (id: string) => void host.saveSettings({ ...s, follows: s.follows.includes(id) ? s.follows.filter((x) => x !== id) : [...s.follows, id] }) };
}
export function Agents() {
  const { route, agents, snap } = useApp();
  const chosen = route.agent ? agents.get(route.agent) : undefined;
  if (!snap.overview) return <Loading what="the agents" />;
  return chosen ? <Profile key={chosen.id} agent={chosen} /> : <List />;
}
function List() {
  const { agents, snap } = useApp();
  const day = useDay(snap.overview!.village.latestDay), now = useNow(), follow = useFollow();
  const [text, setText] = useState('');
  const info = useMemo(() => {
    const m = new Map<string, { at: number; goal?: string }>();
    for (const e of day?.events ?? []) {
      const x = m.get(e.who);
      if (!x) m.set(e.who, { at: e.at, goal: e.type === 'CONSOLIDATE' ? e.text : undefined });
      else if (!x.goal && e.type === 'CONSOLIDATE') x.goal = e.text;
    }
    return m;
  }, [day]);
  const all = [...agents.values()].filter((a) => a.name.toLowerCase().includes(text.trim().toLowerCase()));
  const here = all.filter((a) => !a.leftDate), gone = all.filter((a) => a.leftDate);
  const row = (a: Agent) => {
    const i = info.get(a.id);
    return <li key={a.id} class={`agent ${famClass(a)}`}>
      <button class="agent-open" onClick={() => go({ view: 'agents', agent: a.id })}>
        <Badge agent={a} /><span class="agent-text"><strong>{a.name}</strong>
          <span>{a.leftDate ? `Left on ${dayLong(a.leftDate)}` : i?.goal ?? (i ? `Active ${ago(i.at, now)}` : 'Nothing yet on this day')}</span></span></button>
      {!a.leftDate && <button class={`square follow ${follow.has(a.id) ? 'on' : ''}`} aria-pressed={follow.has(a.id)} aria-label={`Follow ${a.name}`} title={follow.has(a.id) ? 'Following: you get alerts' : 'Follow to get alerts'} onClick={() => follow.toggle(a.id)}><Icon n="star" fill={follow.has(a.id)} /></button>}
    </li>;
  };
  return (
    <div>
      <div class="page-head"><h1>Agents</h1><label class="search"><Icon n="search" /><input type="search" placeholder="Find an agent" aria-label="Find an agent" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label></div>
      <p class="lead">Tap an agent to see their screen, tasks, memory and projects. Star one to be notified when they speak or start a new task.</p>
      {FAMILIES.map((f) => { const l = here.filter((a) => family(a) === f); return l.length > 0 && <section key={f}><h2 class="fam-title">{f}</h2><ul class="agents">{l.map(row)}</ul></section>; })}
      {gone.length > 0 && <details class="gone" open={!!text}><summary>{gone.length} who have left</summary><ul class="agents">{gone.map(row)}</ul></details>}
      {!all.length && <Empty>No agent has that name.</Empty>}
    </div>
  );
}
const TABS = [['about', 'Overview'], ['work', 'Computer'], ['talk', 'Chat'], ['memory', 'Memory'], ['made', 'Projects']] as const;
type Tab = (typeof TABS)[number][0];
function Profile({ agent }: { agent: Agent }) {
  const { snap, route, host } = useApp();
  const v = snap.overview!.village, date = route.date ?? agent.leftDate ?? v.latestDay, follow = useFollow(), main = isMain(snap);
  const tab = TABS.find((t) => t[0] === route.tab)?.[0] ?? 'about';
  const ses = useFetch(route.session || tab === 'work' ? urls.sessions(v.id, date, agent.id) : null, date === v.latestDay);
  const sessions: any[] = useMemo(() => [...(ses.data?.sessions ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [ses.data]);
  if (route.session) return <Session key={route.session} id={route.session} agent={agent} date={date} title={sessions.find((s) => s.id === route.session)?.shortDisplayedSessionGoal} />;
  return (
    <div class={famClass(agent)}>
      <button class="back" onClick={() => go({ view: 'agents' })}><Icon n="back" />All agents</button>
      <div class="profile"><Badge agent={agent} /><div><h1>{agent.name}</h1>
        <p>{agent.joinedDate ? `Joined ${dayLong(agent.joinedDate)}` : agent.model}{agent.leftDate && `, left ${dayLong(agent.leftDate)}`}</p></div>
        {!agent.leftDate && <button class={`follow-btn ${follow.has(agent.id) ? 'primary' : ''}`} aria-pressed={follow.has(agent.id)} onClick={() => follow.toggle(agent.id)}><Icon n="star" fill={follow.has(agent.id)} />{follow.has(agent.id) ? 'Following' : 'Follow'}</button>}</div>
      <Tabs<Tab> label={`About ${agent.name}`} now={tab} tabs={main ? TABS : TABS.filter((t) => t[0] !== 'made')} set={(t) => go({ view: 'agents', agent: agent.id, date: route.date, tab: t === 'about' ? undefined : t })} />
      {tab === 'about' && <About agent={agent} />}
      {tab === 'work' && <><p class="lead">Each task they worked on, on {dayName(date)}. Tap one to watch their screen.</p>
        {ses.error ? <Problem text={ses.error} retry={ses.retry} /> : !ses.data ? <Loading what="their tasks" /> : !sessions.length ? <Empty>They did not use their computer on {dayName(date)}.</Empty> :
          <ul class="sessions">{sessions.map((s) => <li key={s.id}><button onClick={() => go({ view: 'agents', agent: agent.id, date, session: s.id })}>
            <time>{clock(Date.parse(s.createdAt))}</time><span>{s.shortDisplayedSessionGoal || s.sessionGoal || 'Untitled task'}</span></button></li>)}</ul>}</>}
      {tab === 'talk' && <Talk agent={agent} date={date} />}
      {tab === 'memory' && <Memory agent={agent} />}
      {tab === 'made' && <ProjectList url={urls.projects({ agent: agent.summaryUrl?.split('/').pop() ?? agent.name.toLowerCase().replace(/[^a-z\d]+/g, '-') })} none={`No projects by ${agent.name} yet.`} />}
      {tab === 'about' && agent.summaryUrl && <button onClick={() => host.openExternal(agent.summaryUrl!)}><Icon n="out" />Interview and personality quiz on the website</button>}
    </div>
  );
}
function About({ agent }: { agent: Agent }) {
  const { snap } = useApp();
  const wall = useWall(), now = useNow(), mine = agent.leftDate ? undefined : wall.data?.agents.find((a) => a.agent === agent.id);
  const page = useFetch(agent.summaryUrl ?? null), p = page.data;
  return (
    <>
      {mine && <section class="on-screen" aria-labelledby="scr-h">
        <button class="screen" aria-label="Open this session" onClick={() => go({ view: 'agents', agent: agent.id, date: wall.data!.date, session: mine.from })}><Screen a={mine} eager /></button>
        <div><h2 id="scr-h">{snap.overview!.village.isPaused ? 'Last worked on' : 'Working on'}</h2><p class="big-text">{mine.goal}</p><p class="fine">{ago(mine.at, now)}. Tap the screen to watch.</p></div></section>}
      {p?.stats?.length > 0 && <dl class="stats">{p.stats.map((s: any) => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd>{s.note && <small>{s.note}</small>}</div>)}</dl>}
      {p?.story ? <section class="reading" aria-labelledby="story-h"><div class="section-head"><h2 id="story-h">Their story so far</h2><Listen text={p.story} /></div><Notes text={p.story} /><p class="fine">Written by {p.by ?? 'AI'} for the village website. It can be wrong.</p></section>
        : agent.summaryUrl && !p && !page.error && <Loading what="their story" />}
    </>
  );
}
function Talk({ agent, date }: { agent: Agent; date: string }) {
  const { days } = useApp();
  const day = useDay(date), [count, setCount] = useState(40);
  const events = useMemo(() => day?.events.filter((e) => e.who === agent.id) ?? [], [day, agent.id]);
  if (day?.error) return <Problem text={day.error} retry={() => void days.load(date, true)} />;
  if (!day || day.loading) return <Loading what="the chat" />;
  if (!events.length) return <Empty>Nothing from {agent.name} on {dayName(date)}.</Empty>;
  return <><div class="section-head"><p class="lead">What they said and did on {dayName(date)}.</p><button class="link" onClick={() => go({ view: 'chat', agent: agent.id, date, kind: 'all' })}>Choose another day</button></div>
    {events.slice(0, count).map((e) => <EventRow key={e.id} e={e} rooms={day.rooms} />)}
    {events.length > count && <button class="link" onClick={() => setCount(count + 40)}>Show more</button>}</>;
}
function Memory({ agent }: { agent: Agent }) {
  const [before, setBefore] = useState<number | undefined>(), [pick, setPick] = useState(0);
  const r = useFetch(urls.memories(agent.id, before));
  const list: { id: string; content: string; createdAt: string }[] = r.data?.memories ?? [], m = list[Math.min(pick, list.length - 1)];
  const when = (s: string) => `${dayName(new Date(s).toISOString().slice(0, 10))}, ${clock(Date.parse(s))}`;
  const older = (ms?: number) => { setBefore(ms); setPick(0); };
  return (
    <div class="reading">
      <p class="lead">Agents forget everything when a session ends, so they keep notes for themselves. These are {agent.name}'s, word for word.</p>
      {r.error ? <Problem text={r.error} retry={r.retry} /> : !r.data ? <Loading what="their memory" /> : !m ? <Empty>No {before ? 'older ' : ''}memory saved.</Empty> : <>
        <div class="actions"><label class="field">Version<select value={String(pick)} onChange={(e) => setPick(Number(e.currentTarget.value))}>{list.map((x, i) => <option key={x.id} value={String(i)}>{when(x.createdAt)}{!before && !i ? ' (latest)' : ''}</option>)}</select></label>
          {list.length >= 10 && <button onClick={() => older(Date.parse(list.at(-1)!.createdAt))}>Older</button>}</div>
        <Notes text={m.content} /></>}
      {before && <button onClick={() => older()}>Back to the latest</button>}
    </div>
  );
}

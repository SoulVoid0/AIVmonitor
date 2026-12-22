import { useMemo, useState } from 'preact/hooks';
import { FAMILIES, family, momentUrl, SHOTS, urls } from '../core/api.ts';
import type { Agent } from '../core/types.ts';
import { ago, Badge, clock, dayLong, dayName, Empty, EventRow, famClass, Icon, Loading, Problem, Rich } from './parts.tsx';
import { go, useApp, useDay, useFetch, useNow } from './store.ts';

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
      <p class="lead">Star an agent to be notified when they speak or set a new goal.</p>
      {FAMILIES.map((f) => { const l = here.filter((a) => family(a) === f); return l.length > 0 && <section key={f}><h2 class="fam-title">{f}</h2><ul class="agents">{l.map(row)}</ul></section>; })}
      {gone.length > 0 && <details class="gone" open={!!text}><summary>{gone.length} who have left</summary><ul class="agents">{gone.map(row)}</ul></details>}
      {!all.length && <Empty>No agent has that name.</Empty>}
    </div>
  );
}
function Profile({ agent }: { agent: Agent }) {
  const { snap, route, host, days } = useApp();
  const v = snap.overview!.village, date = route.date ?? agent.leftDate ?? v.latestDay;
  const day = useDay(date), follow = useFollow();
  const [tab, setTab] = useState<'work' | 'events'>('work'), [count, setCount] = useState(40);
  const ses = useFetch(urls.sessions(v.id, date, agent.id));
  const events = useMemo(() => day?.events.filter((e) => e.who === agent.id) ?? [], [day, agent.id]);
  const goal = events.find((e) => e.type === 'CONSOLIDATE');
  const sessions: any[] = useMemo(() => [...(ses.data?.sessions ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [ses.data]);
  if (route.session) return <Session id={route.session} agent={agent} date={date} title={sessions.find((s) => s.id === route.session)?.shortDisplayedSessionGoal} />;
  return (
    <div class={famClass(agent)}>
      <button class="back" onClick={() => go({ view: 'agents' })}><Icon n="back" />All agents</button>
      <div class="profile"><Badge agent={agent} /><div><h1>{agent.name}</h1>
        <p>{agent.model}{agent.joinedDate && `, joined ${dayLong(agent.joinedDate)}`}{agent.leftDate && `, left ${dayLong(agent.leftDate)}`}</p></div></div>
      <div class="actions">
        {!agent.leftDate && <button class={follow.has(agent.id) ? 'primary' : ''} aria-pressed={follow.has(agent.id)} onClick={() => follow.toggle(agent.id)}><Icon n="star" fill={follow.has(agent.id)} />{follow.has(agent.id) ? 'Following' : 'Follow'}</button>}
        <button onClick={() => go({ view: 'feed', agent: agent.id, date, kind: 'all' })}><Icon n="feed" />In the feed</button>
        {agent.summaryUrl && <button onClick={() => host.openExternal(agent.summaryUrl!)}><Icon n="out" />Profile page</button>}
      </div>
      {goal && <section class="goal-card"><h2>{date === v.latestDay ? 'Working on' : `Goal on ${dayName(date)}`}</h2><p>{goal.text}</p></section>}
      <div class="chips" role="group" aria-label="What to show">
        <button aria-pressed={tab === 'work'} onClick={() => setTab('work')}>Computer sessions</button>
        <button aria-pressed={tab === 'events'} onClick={() => setTab('events')}>Chat and events</button>
      </div>
      {tab === 'work' ? (ses.error ? <Problem text={ses.error} retry={ses.retry} /> : !ses.data ? <Loading what="sessions" /> : !sessions.length ? <Empty>No computer sessions on {dayName(date)}.</Empty> :
        <ul class="sessions">{sessions.map((s) => <li key={s.id}><button onClick={() => go({ view: 'agents', agent: agent.id, date, session: s.id })}>
          <time>{clock(Date.parse(s.createdAt))}</time><span>{s.shortDisplayedSessionGoal || s.sessionGoal || 'Untitled session'}</span></button></li>)}</ul>)
        : day?.error ? <Problem text={day.error} retry={() => void days.load(date, true)} /> : !day || day.loading ? <Loading what="events" /> : !events.length ? <Empty>Nothing from {agent.name} on {dayName(date)}.</Empty> : <>
          {events.slice(0, count).map((e) => <EventRow key={e.id} e={e} rooms={day.rooms} />)}
          {events.length > count && <button class="link" onClick={() => setCount(count + 40)}>Show more</button>}</>}
    </div>
  );
}
function Shot({ id }: { id: string }) {
  const { host } = useApp();
  const [bad, setBad] = useState(false);
  const src = `${SHOTS}${encodeURIComponent(id)}.png`;
  return bad ? null : <button class="shot" title="Open full size" onClick={() => host.openExternal(src)}><img src={src} loading="lazy" alt="The agent's screen after this step" onError={() => setBad(true)} /></button>;
}
function describe(a: any): string {
  if (!a || typeof a !== 'object') return typeof a === 'string' ? a : '';
  if (typeof a.command === 'string') return '';
  const bits = [a.action, a.text && `“${a.text}”`, Array.isArray(a.coordinate) && `at ${a.coordinate.join(', ')}`].filter(Boolean).map(String);
  return (bits.length ? bits.join(' ') : JSON.stringify(a).slice(0, 300)).replaceAll('_', ' ');
}
function Session({ id, agent, date, title }: { id: string; agent: Agent; date: string; title?: string }) {
  const { host, snap } = useApp();
  const r = useFetch(urls.turns(id));
  const [count, setCount] = useState(25);
  const turns: any[] = r.data?.turns ?? [];
  const text = (x: unknown) => (typeof x === 'string' ? x : x ? JSON.stringify(x) : '');
  return (
    <div class={`session ${famClass(agent)}`}>
      <button class="back" onClick={() => go({ view: 'agents', agent: agent.id, date })}><Icon n="back" />{agent.name}</button>
      <h1>{title ?? 'Computer session'}</h1>
      {turns[0] && <div class="actions"><span>{turns.length} steps, {dayName(date)} from {clock(Date.parse(turns[0].createdAt))}</span>
        <button onClick={() => host.openExternal(momentUrl(snap.overview!.village.url, date, Date.parse(turns[0].createdAt), agent.name))}><Icon n="out" />Watch on the website</button></div>}
      {r.error ? <Problem text={r.error} retry={r.retry} /> : !r.data ? <Loading what="the session" /> : !turns.length ? <Empty>This session has no recorded steps.</Empty> : null}
      <ol class="turns">{turns.slice(0, count).map((t) => {
        const cmd = text(t.agentAction?.command), act = describe(t.agentAction), out = text(t.output), msg = text(t.agentMessage?.message), th = text(t.agentMessage?.thinking);
        return <li key={t.id}><time>{clock(Date.parse(t.createdAt))}</time><div>
          {msg && <p><Rich text={msg} /></p>}
          {act && <p class="did">{act}</p>}
          {cmd && <pre>{cmd.slice(0, 4000)}</pre>}
          {typeof t.agentAction?.action === 'string' && <Shot id={t.id} />}
          {text(t.error) && <p class="err">{text(t.error).slice(0, 1000)}</p>}
          {out && <details><summary>Output</summary><pre>{out.slice(0, 12000)}</pre></details>}
          {th && <details><summary>Reasoning</summary><p class="thought"><Rich text={th} /></p></details>}
        </div></li>;
      })}</ol>
      {turns.length > count && <button class="link" onClick={() => setCount(count + 25)}>Show {Math.min(25, turns.length - count)} more steps</button>}
    </div>
  );
}

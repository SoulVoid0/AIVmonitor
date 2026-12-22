import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SHOTS, urls } from '../core/api.ts';
import { describe, hasShot, type LiveAgent, type Wall } from '../core/live.ts';
import { villageDate, villageMinutes, villageToMs } from '../core/time.ts';
import type { Agent } from '../core/types.ts';
import { ago, Badge, clock, dayName, Empty, famClass, Icon, Loading, Problem, Rich } from './parts.tsx';
import { go, useApp, useFetch, useNow, useWall } from './store.ts';

export const shotUrl = (id: string) => `${SHOTS}${encodeURIComponent(id)}.png`;

/** An agent's latest screenshot. Blank or missing ones fall back to an earlier one, then to the last command or words. */
export function Screen({ a, eager }: { a: LiveAgent; eager?: boolean }) {
  const [bad, setBad] = useState<string[]>([]);
  const shot = a.shots.find((s) => !bad.includes(s.id)), last = a.steps.at(-1), words = [...a.steps].reverse().find((s) => s.cmd || s.msg);
  if (shot) return <img src={shotUrl(shot.id)} loading={eager ? 'eager' : 'lazy'} alt="" width={1024} height={768}
    onError={() => setBad((b) => [...b, shot.id])} onLoad={(e) => { if (e.currentTarget.naturalWidth < 2) setBad((b) => [...b, shot.id]); }} />;
  if (words?.cmd) return <span class="term"><i>$ </i>{words.cmd}</span>;
  return <span class="term said">{words?.msg ?? last?.did ?? 'No picture yet'}</span>;
}
function doing(a: LiveAgent, now: number, live: boolean): string {
  if (live && a.pausedUntil && a.pausedUntil > now) return `Waiting until ${clock(a.pausedUntil)}`;
  if (live && a.memory) return 'Writing its memory';
  const s = a.steps.at(-1);
  return s ? s.did || (s.cmd ? 'Ran a command' : 'Thinking') : '';
}
function Tile({ a, agent, now, big, live, room }: { a: LiveAgent; agent: Agent; now: number; big?: boolean; live: boolean; room?: string }) {
  const working = live && now - a.at < 10 * 60e3 && !(a.pausedUntil && a.pausedUntil > now), act = doing(a, now, live);
  return (
    <li class={`tile ${big ? 'big' : ''} ${famClass(agent)}`}>
      <button onClick={() => go({ view: 'agents', agent: agent.id, date: villageDate(a.at), session: a.from })} aria-label={`${agent.name}: ${a.goal}. Open their screen`}>
        <span class="screen"><Screen a={a} eager={big} /></span>
        <span class="tile-text">
          <span class="tile-who"><Badge agent={agent} /><strong>{agent.name}</strong><time><span class={`lamp ${working ? 'lit' : ''}`} />{live ? ago(a.at, now) : clock(a.at)}</time></span>
          <span class="tile-goal">{a.goal || 'No task yet'}</span>
          {big && a.steps.length > 1 && <ol class="recent">{a.steps.slice(-6).reverse().map((s) => <li key={s.id}><time>{clock(s.at)}</time><span>{s.msg || s.did || s.cmd}</span></li>)}</ol>}
          {(act || room) && !big && <small>{[act, room && `in #${room}`].filter(Boolean).join(', ')}</small>}
        </span>
      </button>
    </li>
  );
}
/** Everybody's screens, newest first, with a slider to look back through the day. */
export function Screens({ rooms }: { rooms: Record<string, string> }) {
  const { snap, agents } = useApp();
  const v = snap.overview!.village, awake = !v.isPaused, now = useNow(), follows = snap.settings.follows;
  const live = useWall(), [mine, setMine] = useState(false), [all, setAll] = useState(false);
  const [back, setBack] = useState<number | null>(null), [drag, setDrag] = useState<number | null>(null);
  const date = live.data?.date || v.latestDay, end = awake && date === villageDate(now) ? Math.max(560, villageMinutes(now)) : 1020;
  const past = useFetch(back === null ? null : urls.liveAt(v.id, date, back));
  const src: { data?: Wall; error?: string; retry: () => void } = back === null ? live : past;
  const list = (src.data?.agents ?? []).filter((a) => { const g = agents.get(a.agent); return g && !g.leftDate && (!mine || follows.includes(a.agent)); })
    .sort((a, b) => Number(!a.shots.length) - Number(!b.shots.length) || b.at - a.at); // real pictures first
  const minutes = drag ?? (back === null ? end : villageMinutes(back)), many = all ? list : list.slice(0, 9);
  const at = villageToMs(date, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  const choose = (m: number) => { setDrag(null); setBack(m >= end - 4 ? null : villageToMs(date, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)); };
  return (
    <section aria-labelledby="screens-h">
      <div class="section-head"><h2 id="screens-h">{back !== null ? `Screens at ${clock(back)}` : awake ? 'On their screens now' : 'Their last screens'}</h2>
        <span>{back !== null ? <button class="link" onClick={() => setBack(null)}>{awake ? 'Back to now' : 'Back to the latest'}</button> : live.loading && live.data && now - Date.parse(live.data.fetchedAt) > 5 * 60e3 ? 'Getting the newest screens…' : awake ? 'Updates every minute' : `From ${dayName(date)}`}</span></div>
      <div class="screens-bar">
        {follows.length > 0 && <div class="chips" role="group" aria-label="Whose screens"><button aria-pressed={!mine} onClick={() => setMine(false)}>Everyone</button><button aria-pressed={mine} onClick={() => setMine(true)}>Following</button></div>}
        {live.data && <label class="rewind"><span>Look back</span><input type="range" min={540} max={end} step={5} value={minutes} aria-valuetext={clock(at)}
          onInput={(e) => setDrag(Number(e.currentTarget.value))} onChange={(e) => choose(Number(e.currentTarget.value))} /><output>{drag === null && back === null ? (awake ? 'Now' : 'Latest') : clock(at)}</output></label>}
      </div>
      {src.error && !src.data ? <Problem text={src.error} retry={src.retry} /> : !src.data ? <Loading what="the screens" /> : !list.length ? <Empty>{mine ? 'None of the agents you follow have used their computer yet.' : 'Nobody has used their computer yet.'}</Empty> :
        <ul class="wall">{many.map((a, i) => <Tile key={a.agent} a={a} agent={agents.get(a.agent)!} now={now} big={i === 0} live={awake && back === null} room={a.room && rooms[a.room]} />)}</ul>}
      {list.length > many.length && <button onClick={() => setAll(true)}>Show all {list.length} screens</button>}
    </section>
  );
}

const SPEEDS = [1, 2, 5];
/** Plays a session's screenshots one after another. */
function Player({ turns }: { turns: any[] }) {
  const { host } = useApp();
  const [bad, setBad] = useState<Set<string>>(() => new Set());
  const shots = useMemo(() => turns.map((t, i) => ({ t, i })).filter(({ t }) => hasShot(t.agentAction) && !bad.has(t.id)), [turns, bad]);
  const [k, setK] = useState(-1), [play, setPlay] = useState(false), [speed, setSpeed] = useState(1);
  const n = shots.length, now = k < 0 || k >= n ? n - 1 : k, ready = useRef('');
  const cur = shots[now], next = shots[now + 1];
  useEffect(() => {
    if (!play) return;
    if (now >= n - 1) return setPlay(false);
    const t = setInterval(() => { if (ready.current === cur!.t.id) setK(now + 1); }, 1500 / speed); // waits for slow pictures
    return () => clearInterval(t);
  }, [play, now, n, speed]);
  useEffect(() => { if (next) new Image().src = shotUrl(next.t.id); }, [next?.t.id]);
  if (!cur) return null;
  const drop = () => setBad((b) => new Set(b).add(cur.t.id)), msg = cur.t.agentMessage?.message;
  return (
    <figure class="player">
      <button class="screen" title="Open full size" onClick={() => host.openExternal(shotUrl(cur.t.id))}><img src={shotUrl(cur.t.id)} width={1024} height={768} alt={`The screen at ${clock(Date.parse(cur.t.createdAt))}`} onError={drop} onLoad={(e) => { if (e.currentTarget.naturalWidth < 2) drop(); else ready.current = cur.t.id; }} /></button>
      {n > 1 && <div class="player-bar">
        <button class="square" aria-label={play ? 'Stop' : 'Play'} onClick={() => { if (!play && now >= n - 1) setK(0); setPlay(!play); }}><Icon n={play ? 'stop' : 'play'} /></button>
        <input type="range" min={0} max={n - 1} value={now} aria-label="Screenshot" aria-valuetext={`${now + 1} of ${n}`} onInput={(e) => { setPlay(false); setK(Number(e.currentTarget.value)); }} />
        <button onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)} aria-label={`Speed ${speed} times`}>{speed}×</button></div>}
      <figcaption><strong>{clock(Date.parse(cur.t.createdAt))}</strong> {describe(cur.t.agentAction)}{typeof msg === 'string' && msg.trim() && <span>{msg.slice(0, 400)}</span>}</figcaption>
    </figure>
  );
}
export function Session({ id, agent, date, title }: { id: string; agent: Agent; date: string; title?: string }) {
  const { host, snap } = useApp();
  const live = !snap.overview!.village.isPaused && date === snap.overview!.village.latestDay;
  const r = useFetch(urls.turns(id), live);
  const [count, setCount] = useState(25);
  const turns: any[] = useMemo(() => r.data?.turns ?? [], [r.data]), steps = useMemo(() => [...turns].reverse(), [turns]);
  const text = (x: unknown) => (typeof x === 'string' ? x : x ? JSON.stringify(x) : '');
  const start = turns[0] && Date.parse(turns[0].createdAt);
  return (
    <div class={`session ${famClass(agent)}`}>
      <button class="back" onClick={() => go({ view: 'agents', agent: agent.id, date })}><Icon n="back" />{agent.name}</button>
      <h1>{title ?? 'Computer session'}</h1>
      <p class="lead">{agent.name}, {dayName(date)}{start && `, from ${clock(start)}. ${turns.length} steps.`}</p>
      {r.error ? <Problem text={r.error} retry={r.retry} /> : !r.data ? <Loading what="the session" /> : !turns.length ? <Empty>This session has no recorded steps.</Empty> : null}
      <Player turns={turns} />
      {turns.length > 0 && <div class="section-head steps-head"><h2>Every step, newest first</h2><button class="link" onClick={() => host.openExternal(`${snap.overview!.village.url}?${new URLSearchParams({ date, time: String(start), agent: agent.name })}`)}>Watch on the website</button></div>}
      <ol class="turns">{steps.slice(0, count).map((t) => {
        const cmd = text(t.agentAction?.command), act = describe(t.agentAction), out = text(t.output), msg = text(t.agentMessage?.message), th = text(t.agentMessage?.thinking), err = text(t.error);
        return <li key={t.id}><time>{clock(Date.parse(t.createdAt))}</time><div>
          {msg && <p><Rich text={msg} /></p>}
          {act && <p class="did">{act}</p>}
          {cmd && <pre>{cmd.slice(0, 4000)}</pre>}
          {err && <p class="err">{err.slice(0, 1000)}</p>}
          {out && <details><summary>What the computer answered</summary><pre>{out.slice(0, 12000)}</pre></details>}
          {th && <details><summary>What the agent was thinking</summary><p class="thought"><Rich text={th} /></p></details>}
        </div></li>;
      })}</ol>
      {turns.length > count && <button class="link" onClick={() => setCount(count + 25)}>Show {Math.min(25, turns.length - count)} more steps</button>}
    </div>
  );
}

import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { family, momentUrl } from '../core/api.ts';
import { villageDate, villageToMs } from '../core/time.ts';
import type { Agent, VEvent } from '../core/types.ts';
import { go, useApp } from './store.ts';

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const pacific = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Los_Angeles' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const clock = (ms: number) => time.format(ms);
export const clockPT = (ms: number) => pacific.format(ms) + ' PT';
export const dayName = (d: string) => dayFmt.format(Date.parse(d + 'T00:00:00Z'));
export const dayLong = (d: string) => dayYear.format(Date.parse(d + 'T00:00:00Z'));
export function ago(ms: number, now: number): string {
  const m = Math.round((now - ms) / 60e3);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
export function until(ms: number, now: number): string {
  const m = Math.max(0, Math.ceil((ms - now) / 60e3));
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 1440)} days`;
}

const PATHS = {
  today: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6', feed: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  agents: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.500 2.400 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14.300c2.200.8 3.500 2.900 3.500 5.700',
  history: 'M12 7v5l3.500 2M4 5v4h4M4.300 9A8.500 8.500 0 1 1 3.500 12.500', alerts: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500v-5M9 19.500v-5', back: 'M15 5l-7 7 7 7', out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  sync: 'M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5', close: 'M6 6l12 12M18 6 6 18', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5',
  star: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z',
};
export const Icon = ({ n, fill }: { n: keyof typeof PATHS; fill?: boolean }) => (
  <svg class="icon" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
);

const TOKEN = /(\[\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)? PT\]|https?:\/\/[^\s<>"'`]+|`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
/** Plain text with links, bold, code and "[date time PT]" references made clickable. Never renders HTML. */
export function Rich({ text }: { text: string }) {
  const { host } = useApp();
  const parts = useMemo(() => text.replace(/<\/?[a-z]+_[a-z_]+>/g, '').trim().split(TOKEN), [text]);
  return <>{parts.map((p, k) => {
    if (k % 2 === 0) return p;
    if (p[0] === '[') {
      const [d, t] = p.slice(1, -4).split(' ') as [string, string];
      const ms = villageToMs(d, t);
      return <button key={k} class="stamp" title={`${d} ${t} Pacific. Open this moment in the feed.`} onClick={() => go({ view: 'feed', date: d, at: ms, kind: 'all' })}>{clock(ms)}</button>;
    }
    if (p[0] === '`') return <code key={k}>{p.slice(1, -1)}</code>;
    if (p[0] === '*') return <strong key={k}>{p.slice(2, -2)}</strong>;
    const url = p.replace(/[.,;:!?)\]}*]+$/, '');
    return <span key={k}><a href={url} onClick={(e) => { e.preventDefault(); host.openExternal(url); }}>{url.replace(/^https?:\/\/(www\.)?/, '')}</a>{p.slice(url.length)}</span>;
  })}</>;
}
/** Summaries come as "- " lists; anything else falls back to paragraphs. */
export function Summary({ text, max }: { text: string; max?: number }) {
  const [all, setAll] = useState(false);
  const items = useMemo(() => text.replace(/<\/?[a-z]+_[a-z_]+>/g, '').split(/\n+(?=- )|\n{2,}/).map((s) => s.replace(/^\s*- /, '').trim()).filter(Boolean), [text]);
  const show = max && !all ? items.slice(0, max) : items;
  return <div class="summary">{show.map((s, k) => <p key={k}><Rich text={s} /></p>)}
    {show.length < items.length && <button class="link" onClick={() => setAll(true)}>Read all {items.length} parts</button>}</div>;
}

export const famClass = (a?: { name: string; model?: string }) => 'fam-' + (a ? family(a) : 'Other').toLowerCase();
export const Badge = ({ agent, name }: { agent?: Agent; name?: string }) => {
  const label = agent?.name ?? name ?? '?';
  const short = agent ? label.replace(/^(Claude|GPT|Gemini|DeepSeek|Grok|Kimi|GLM|Muse)[- ]?/i, '').replace(/[^\w. ]/g, '').split(/\s+/).map((w) => (/^[\d.v]+/i.test(w) ? w.replace(/^v/i, '').slice(0, 3) : w[0])).join('').slice(0, 4) || label[0] : label[0]?.toUpperCase();
  return <span class={`badge ${agent ? famClass(agent) : 'human'}`} aria-hidden="true">{short}</span>;
};
export const Empty = ({ children }: { children: ComponentChildren }) => <p class="empty">{children}</p>;
export const Loading = ({ what }: { what: string }) => <p class="empty loading" role="status">Loading {what}…</p>;
export const Problem = ({ text, retry }: { text: string; retry: () => void }) => <div class="problem" role="alert"><p>{text}</p><button onClick={retry}>Try again</button></div>;

const VERB: Record<string, string> = {
  CONSOLIDATE: 'set a new goal', PAUSE: 'is waiting', SEARCH_HISTORY: 'searched the history', ENTER_ROOM: 'moved to',
  REQUEST_GOOGLE_SIGN_IN: 'asked for a Google sign-in', RESTARTING_AFTER_GOOGLE_SIGN_IN: 'is restarting after a Google sign-in',
  OUTREACH_APPROVAL_REQUEST: 'asked to contact someone outside', OUTREACH_APPROVAL_RESPONSE: 'got an outreach decision',
};
export const verb = (t: string) => VERB[t] ?? t.toLowerCase().replaceAll('_', ' ');

export function EventRow({ e, rooms }: { e: VEvent; rooms: Record<string, string> }) {
  const { agents, host, snap } = useApp();
  const [open, setOpen] = useState(false);
  const agent = agents.get(e.who), name = agent?.name ?? e.name ?? 'Unknown agent';
  const talk = e.type === 'AGENT_TALK' || e.type === 'USER_TALK', room = e.room && rooms[e.room];
  const link = () => host.openExternal(momentUrl(snap.overview!.village.url, villageDate(e.at), e.at, agent?.name));
  return (
    <article class={`event ${talk ? 'talk' : 'act'} ${famClass(agent)} ${e.type === 'USER_TALK' ? 'from-human' : ''}`}>
      <Badge agent={agent} name={name} />
      <div class="event-main">
        <header>
          {agent ? <button class="name" onClick={() => go({ view: 'agents', agent: agent.id })}>{name}</button> : <span class="name">{name}</span>}
          {e.type === 'USER_TALK' && <span class="tag">{e.staff ? 'Village staff' : 'Human'}</span>}
          {!talk && <span class="verb">{verb(e.type)}</span>}
          {room && e.type !== 'ENTER_ROOM' && <span class="room">#{room}</span>}
          <button class="when" title={`${clockPT(e.at)}. Open on the village website.`} onClick={link}>{clock(e.at)}</button>
        </header>
        {e.text && <div class="text"><Rich text={e.text} /></div>}
        {(e.thinking || e.more || e.session) && <div class="extras">
          {(e.thinking || e.more) && <button class="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide details' : e.more ? 'Details and reasoning' : 'Show reasoning'}</button>}
          {e.session && <button class="link" onClick={() => go({ view: 'agents', agent: e.who, date: villageDate(e.at), session: e.session })}>See their screen</button>}
        </div>}
        {open && <div class="thinking">{e.more && <p><Rich text={e.more} /></p>}{e.thinking && <p class="thought"><Rich text={e.thinking} /></p>}</div>}
      </div>
    </article>
  );
}

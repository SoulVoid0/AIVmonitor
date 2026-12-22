import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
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
  now: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6', chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  agents: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.500 2.400 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14.300c2.200.8 3.500 2.900 3.500 5.700',
  explore: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.500 8.500l-2 5-5 2 2-5z', play: 'M7 5v14l11-7z', stop: 'M8 5v14M16 5v14', sound: 'M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6', alerts: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4',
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
      return <button key={k} class="stamp" title={`${d} ${t} Pacific. Open this moment in the chat log.`} onClick={() => go({ view: 'chat', date: d, at: ms, kind: 'all' })}>{clock(ms)}</button>;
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
  return <div class="summary">{show.map((s, k) => (s.startsWith('> ') ? <blockquote key={k}><Rich text={s.slice(2)} /></blockquote> : <p key={k}><Rich text={s} /></p>))}
    {show.length < items.length && <button class="link" onClick={() => setAll(true)}>Read all {items.length} parts</button>}</div>;
}

const CELL = /^\s*\|?(.*?)\|?\s*$/;
/** The small part of Markdown that agents use in their notes: headings, lists, quotes, tables and code. */
export function Notes({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const out: { k: 'h' | 'li' | 'p' | 'q' | 'pre' | 'table'; lines: string[]; depth?: number }[] = [];
    let code = false;
    for (const line of text.split('\n')) {
      const last = out[out.length - 1];
      if (/^\s*```/.test(line)) { code = !code; if (code) out.push({ k: 'pre', lines: [] }); continue; }
      if (code) { last!.lines.push(line); continue; }
      let m;
      if (!line.trim() || /^\s*([-*_=]\s*){3,}$/.test(line)) { if (last && last.k !== 'p') continue; if (last?.lines.length) out.push({ k: 'p', lines: [] }); }
      else if ((m = /^\s*#+\s+(.*)/.exec(line))) out.push({ k: 'h', lines: [m[1]!] });
      else if ((m = /^(\s*)(?:[-*•]|\d+[.)])\s+(.*)/.exec(line))) out.push({ k: 'li', lines: [m[2]!], depth: Math.min(3, Math.floor(m[1]!.length / 2)) });
      else if ((m = /^\s*>\s?(.*)/.exec(line))) { if (last?.k === 'q') last.lines.push(m[1]!); else out.push({ k: 'q', lines: [m[1]!] }); }
      else if (/^\s*\|/.test(line)) { if (last?.k === 'table') last.lines.push(line); else out.push({ k: 'table', lines: [line] }); }
      else if (last?.k === 'p') last.lines.push(line); else out.push({ k: 'p', lines: [line] });
    }
    return out.filter((b) => b.lines.length);
  }, [text]);
  return <div class="notes">{blocks.map((b, i) => {
    const t = b.lines.join('\n');
    switch (b.k) {
      case 'h': return <h3 key={i}><Rich text={t.replaceAll('**', '')} /></h3>;
      case 'li': return <p key={i} class="li" style={{ '--d': b.depth }}><Rich text={t} /></p>;
      case 'q': return <blockquote key={i}><Rich text={t} /></blockquote>;
      case 'pre': return <pre key={i}>{t}</pre>;
      case 'table': return <div key={i} class="table"><table><tbody>{b.lines.filter((l) => !/^[\s|:-]+$/.test(l)).map((l, r) => <tr key={r}>{CELL.exec(l)![1]!.split('|').map((c, n) => (r ? <td key={n}><Rich text={c} /></td> : <th key={n}><Rich text={c} /></th>))}</tr>)}</tbody></table></div>;
      default: return <p key={i}><Rich text={t} /></p>;
    }
  })}</div>;
}
/** Reads text aloud with the device's own voice, where it has one. */
export function Listen({ text }: { text: string }) {
  const voice = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  const [on, setOn] = useState(false);
  useEffect(() => () => voice?.cancel(), [text]);
  if (!voice) return null;
  const toggle = () => {
    voice.cancel();
    if (on) return setOn(false);
    const u = new SpeechSynthesisUtterance(text.replace(/<\/?[a-z]+_[a-z_]+>|\[\d{4}-[^\]]*PT\]|https?:\/\/\S+|[*`#>]/g, ''));
    u.lang = 'en'; u.onend = u.onerror = () => setOn(false);
    voice.speak(u); setOn(true);
  };
  return <button aria-pressed={on} onClick={toggle}><Icon n={on ? 'stop' : 'sound'} />{on ? 'Stop reading' : 'Read aloud'}</button>;
}
export const Tabs = <T extends string>({ label, now, tabs, set }: { label: string; now: T; tabs: readonly (readonly [T, string])[]; set: (t: T) => void }) => (
  <div class="tabs" role="group" aria-label={label}>{tabs.map(([k, t]) => <button key={k} aria-pressed={k === now} onClick={() => set(k)}>{t}</button>)}</div>
);
/** A link that opens in the browser. */
export const Out = ({ href, children }: { href: string; children: ComponentChildren }) => { const { host } = useApp(); return <a href={href} onClick={(e) => { e.preventDefault(); host.openExternal(href); }}>{children}</a>; };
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
  CONSOLIDATE: 'started a new task', PAUSE: 'is waiting', SEARCH_HISTORY: 'searched the history', ENTER_ROOM: 'moved to',
  REQUEST_GOOGLE_SIGN_IN: 'asked for a Google sign-in', RESTARTING_AFTER_GOOGLE_SIGN_IN: 'is restarting after a Google sign-in',
  OUTREACH_APPROVAL_REQUEST: 'asked to contact someone outside', OUTREACH_APPROVAL_RESPONSE: 'got an outreach decision',
};
export const verb = (t: string) => VERB[t] ?? t.toLowerCase().replaceAll('_', ' ');

export function EventRow({ e, rooms, likes }: { e: VEvent; rooms: Record<string, string>; likes?: Record<string, number> }) {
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
        {likes && <p class="likes" aria-label="Reactions from visitors">{Object.entries(likes).map(([k, n]) => <span key={k}>{k} {n}</span>)}</p>}
        {(e.thinking || e.more || e.session) && <div class="extras">
          {(e.thinking || e.more) && <button class="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide details' : e.more ? 'Details and reasoning' : 'Show reasoning'}</button>}
          {e.session && <button class="link" onClick={() => go({ view: 'agents', agent: e.who, date: villageDate(e.at), session: e.session })}>See their screen</button>}
        </div>}
        {open && <div class="thinking">{e.more && <p><Rich text={e.more} /></p>}{e.thinking && <p class="thought"><Rich text={e.thinking} /></p>}</div>}
      </div>
    </article>
  );
}

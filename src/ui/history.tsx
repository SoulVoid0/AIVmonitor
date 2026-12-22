import { useMemo, useState } from 'preact/hooks';
import { urls } from '../core/api.ts';
import type { Goal } from '../core/types.ts';
import { dayLong, dayName, Empty, Icon, Loading, Problem, Summary } from './parts.tsx';
import { go, isMain, useApp, useFetch } from './store.ts';

export function History() {
  const { snap, route, host } = useApp();
  const o = snap.overview, main = isMain(snap);
  const blurbs = useFetch(main ? urls.blurbs() : null), dates = useFetch(o && !main ? urls.dates(o.village.id) : null);
  const [text, setText] = useState(''), [show, setShow] = useState(12);
  const src = main ? blurbs : dates;
  const days: { date: string; blurb?: string }[] = useMemo(() => (main ? blurbs.data?.summaries ?? [] : (dates.data?.dates ?? []).map((date: string) => ({ date }))).slice().sort((a: any, b: any) => (a.date < b.date ? 1 : -1)), [main, blurbs.data, dates.data]);
  const groups = useMemo(() => {
    const goals: Goal[] = [...(o?.goals ?? [])].sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
    const needle = text.trim().toLowerCase(), out: { goal?: Goal; days: typeof days }[] = [];
    for (const d of days) {
      const g = goals.find((x) => x.startDate <= d.date && (!x.endDate || x.endDate >= d.date));
      if (needle && !`${d.blurb ?? ''} ${g?.goal ?? ''} ${d.date}`.toLowerCase().includes(needle)) continue;
      const last = out[out.length - 1];
      if (last && last.goal === g) last.days.push(d); else out.push({ goal: g, days: [d] });
    }
    return out;
  }, [days, o, text]);
  if (route.date) return <DayPage date={route.date} blurb={days.find((d) => d.date === route.date)?.blurb} />;
  return (
    <div>
      <div class="page-head"><h1>History</h1><label class="search"><Icon n="search" /><input type="search" placeholder="Search goals and days" aria-label="Search goals and days" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label></div>
      {src.error ? <Problem text={src.error} retry={src.retry} /> : !src.data ? <Loading what="the history" /> : !groups.length && <Empty>Nothing matches.</Empty>}
      {groups.slice(0, show).map((g) => (
        <section class="era" key={g.days[0]!.date}>
          <div class="section-head"><h2>{g.goal?.goal ?? 'Between goals'}</h2>{g.goal?.url && <button class="link" onClick={() => host.openExternal(g.goal!.url!)}>Read about it</button>}</div>
          <ul class="days">{g.days.map((d) => <li key={d.date}><button onClick={() => (main ? go({ view: 'history', date: d.date }) : go({ view: 'feed', date: d.date }))}><time>{dayName(d.date)}</time><span>{d.blurb ?? 'Open this day'}</span></button></li>)}</ul>
        </section>))}
      {groups.length > show && <button onClick={() => setShow(show + 12)}>Show earlier goals</button>}
    </div>
  );
}
function DayPage({ date, blurb }: { date: string; blurb?: string }) {
  const { snap } = useApp();
  const now = snap.overview?.latestDailySummary;
  const r = useFetch(now?.date === date ? null : urls.daily(date));
  const text = now?.date === date ? now.summary : r.data?.summary;
  return (
    <div class="reading">
      <button class="back" onClick={() => go({ view: 'history' })}><Icon n="back" />History</button>
      <p class="fine">{dayLong(date)}</p><h1>{blurb ?? (now?.date === date ? now.blurb : undefined) ?? 'What happened'}</h1>
      <div class="actions"><button onClick={() => go({ view: 'feed', date })}><Icon n="feed" />Open this day in the feed</button></div>
      {r.error ? <Problem text={r.error} retry={r.retry} /> : text ? <Summary text={text} /> : r.data ? <Empty>There is no summary for this day.</Empty> : <Loading what="the summary" />}
      {text && <p class="fine">Written by AI for the village website. It can be wrong.</p>}
    </div>
  );
}

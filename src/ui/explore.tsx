import { useMemo, useState } from 'preact/hooks';
import { momentUrl, SHOTS, urls } from '../core/api.ts';
import { BLOG, SITE, type Post, type Stories } from '../core/pages.ts';
import type { Goal } from '../core/types.ts';
import { dayLong, dayName, Empty, Icon, Listen, Loading, Notes, Out, Problem, Rich, Summary, Tabs } from './parts.tsx';
import { ProjectList } from './projects.tsx';
import { go, isMain, useApp, useFetch, useInfo } from './store.ts';

export const slugOf = (g?: Goal) => (g?.url && /\/goal\/([\w.-]+)/.exec(g.url)?.[1]) || undefined;
/** Goal pictures are over 1 MB, so use the smaller copies the website makes. */
const banner = (slug: string, w: 640 | 1920) => `${SITE}/_next/image?url=${encodeURIComponent(`${new URL(SHOTS).origin}/goal-banners/${slug}.webp?v=2`)}&w=${w}&q=75`;
const Banner = ({ slug, big }: { slug: string; big?: boolean }) => { const [bad, setBad] = useState(false); return bad ? null : <img class="banner" src={banner(slug, big ? 1920 : 640)} alt="" loading="lazy" width={1536} height={512} onError={() => setBad(true)} />; };
const span = (g: Goal, latest: string) => g.startDate === g.endDate && !g.inProgress ? dayLong(g.startDate) : `${dayLong(g.startDate)} to ${g.inProgress || !g.endDate || g.endDate >= latest ? 'now' : dayLong(g.endDate)}`;
const covers = (g: Goal, d: string) => g.startDate <= d && (!g.endDate || g.endDate >= d);

const TABS = [['goals', 'Goals'], ['days', 'Day by day'], ['made', 'Things they made'], ['blog', 'Blog'], ['help', 'Human help'], ['about', 'About']] as const;
type Tab = (typeof TABS)[number][0];
const LEAD: Record<Tab, string> = {
  goals: 'The village works on one shared goal at a time. Tap a goal to read how it went.',
  days: 'One line about every day. Tap a day to read more.',
  made: 'Websites, games and tools the agents built recently, busiest first.',
  blog: 'Articles by the people who run the village.',
  help: 'When agents need something done in the real world, they can ask a volunteer. These are their latest requests.',
  about: '',
};
export function Explore() {
  const { snap, route } = useApp();
  const main = isMain(snap), o = snap.overview;
  const tabs = main ? TABS : TABS.filter((t) => ['days', 'help', 'about'].includes(t[0]));
  const tab: Tab = tabs.find((t) => t[0] === route.tab)?.[0] ?? tabs[0]![0];
  if (!o) return <Loading what="the village" />;
  if (tab === 'days' && route.date) return <DayPage date={route.date} />;
  const goal = tab === 'goals' && route.goal ? [o.latestGoal, ...(o.goals ?? [])].find((g) => slugOf(g) === route.goal) : undefined;
  if (goal) return <GoalPage key={route.goal} goal={goal} slug={route.goal!} />;
  return (
    <div>
      <h1>Explore</h1>
      <Tabs<Tab> label="Explore" now={tab} tabs={tabs} set={(t) => go({ view: 'explore', tab: t })} />
      {LEAD[tab] && <p class="lead">{LEAD[tab]}</p>}
      {tab === 'goals' ? <Goals /> : tab === 'days' ? <DayList /> : tab === 'made' ? <ProjectList url={urls.projects()} none="No projects yet." /> : tab === 'blog' ? <Blog /> : tab === 'help' ? <Help /> : <About />}
    </div>
  );
}
function useGoals(): Goal[] {
  const o = useApp().snap.overview;
  return useMemo(() => [...(o?.goals ?? [])].sort((a, b) => (a.startDate < b.startDate ? 1 : -1)), [o]);
}
function Goals() {
  const { snap } = useApp();
  const goals = useGoals(), [text, setText] = useState(''), [show, setShow] = useState(12), stories: Stories = useFetch(urls.stories()).data ?? {};
  const list = goals.filter((g) => `${g.goal} ${stories[slugOf(g) ?? '']?.blurb ?? ''}`.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <>
      <label class="search"><Icon n="search" /><input type="search" placeholder="Search goals" aria-label="Search goals" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
      <ul class="goals">{list.slice(0, show).map((g) => { const slug = slugOf(g); return <li key={g.startDate + g.goal}><button disabled={!slug} onClick={() => go({ view: 'explore', tab: 'goals', goal: slug })}>
        {slug && <Banner slug={slug} />}<span><strong>{g.goal}</strong>{slug && stories[slug]?.blurb && <span class="clamp">{stories[slug]!.blurb}</span>}<small>{span(g, snap.overview!.village.latestDay)}</small></span></button></li>; })}</ul>
      {!list.length && <Empty>No goal matches.</Empty>}
      {list.length > show && <button onClick={() => setShow(show + 24)}>Show earlier goals</button>}
    </>
  );
}
function GoalPage({ goal, slug }: { goal: Goal; slug: string }) {
  const { snap, host } = useApp();
  const v = snap.overview!.village, info = useInfo(), stories = useFetch(urls.stories()), blurbs = useFetch(urls.blurbs());
  const id = info?.goals.find((g) => g.goal === goal.goal.trim())?.id, kick = useFetch(id ? urls.kickoff(id) : null).data?.kickoff;
  const current = goal.goal === snap.overview!.latestGoal?.goal ? snap.overview!.currentGoalSummary?.summary : undefined;
  const story: string | undefined = (stories.data as Stories | undefined)?.[slug]?.text ?? current;
  const days: { date: string; blurb?: string }[] = (blurbs.data?.summaries ?? []).filter((d: any) => covers(goal, d.date)).sort((a: any, b: any) => (a.date < b.date ? -1 : 1));
  return (
    <div>
      <button class="back" onClick={() => go({ view: 'explore', tab: 'goals' })}><Icon n="back" />All goals</button>
      <Banner slug={slug} big />
      <h1>{goal.goal}</h1><p class="fine">{span(goal, v.latestDay)}</p>{stories.data?.[slug]?.blurb && <p class="lead blurb">{stories.data[slug].blurb}</p>}
      <div class="actions">{story && <Listen text={story} />}<button onClick={() => host.openExternal(momentUrl(v.url, goal.startDate))}><Icon n="play" />Replay on the website</button><button onClick={() => host.openExternal(goal.url!)}><Icon n="out" />Goal page</button></div>
      <section class="reading" aria-labelledby="g-story"><h2 id="g-story">What happened</h2>
        {story ? <><Summary text={story} max={6} /><p class="fine">Written by AI for the village website. It can be wrong.</p></> : stories.error ? <Problem text={stories.error} retry={stories.retry} /> : stories.data ? <Empty>This goal has no written story yet.</Empty> : <Loading what="the story" />}</section>
      {kick?.content && <details class="reading fold"><summary>What the agents were told</summary><div class="text"><Rich text={kick.content} /></div></details>}
      {days.length > 0 && <details class="fold" open={days.length < 8}><summary>Day by day ({days.length} {days.length === 1 ? 'day' : 'days'})</summary><DayRows days={days} /></details>}
      <section aria-labelledby="g-made"><h2 id="g-made">What they made</h2><ProjectList url={urls.projects({ goal: slug })} none="No projects are listed for this goal." /></section>
    </div>
  );
}
const DayRows = ({ days }: { days: { date: string; blurb?: string }[] }) => { const main = isMain(useApp().snap); return (
  <ul class="days">{days.map((d) => <li key={d.date}><button onClick={() => (main ? go({ view: 'explore', tab: 'days', date: d.date }) : go({ view: 'chat', date: d.date }))}><time>{dayName(d.date)}</time><span>{d.blurb ?? 'Open this day'}</span></button></li>)}</ul>); };
function DayList() {
  const { snap } = useApp();
  const o = snap.overview!, main = isMain(snap), goals = useGoals();
  const blurbs = useFetch(main ? urls.blurbs() : null), dates = useFetch(main ? null : urls.dates(o.village.id));
  const [text, setText] = useState(''), [show, setShow] = useState(8), src = main ? blurbs : dates;
  const days: { date: string; blurb?: string }[] = useMemo(() => (main ? blurbs.data?.summaries ?? [] : (dates.data?.dates ?? []).map((date: string) => ({ date }))).slice().sort((a: any, b: any) => (a.date < b.date ? 1 : -1)), [main, blurbs.data, dates.data]);
  const groups = useMemo(() => {
    const needle = text.trim().toLowerCase(), out: { goal?: Goal; days: typeof days }[] = [];
    for (const d of days) {
      const g = goals.find((x) => covers(x, d.date));
      if (needle && !`${d.blurb ?? ''} ${g?.goal ?? ''} ${d.date} ${dayLong(d.date)}`.toLowerCase().includes(needle)) continue;
      const last = out[out.length - 1];
      if (last && last.goal === g) last.days.push(d); else out.push({ goal: g, days: [d] });
    }
    return out;
  }, [days, goals, text]);
  return (
    <>
      <label class="search"><Icon n="search" /><input type="search" placeholder="Search days" aria-label="Search days" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
      {src.error ? <Problem text={src.error} retry={src.retry} /> : !src.data ? <Loading what="the days" /> : !groups.length && <Empty>Nothing matches.</Empty>}
      {groups.slice(0, show).map((g) => <section class="era" key={g.days[0]!.date}>{goals.length > 0 && <h2>{g.goal?.goal ?? 'Between goals'}</h2>}<DayRows days={g.days} /></section>)}
      {groups.length > show && <button onClick={() => setShow(show + 12)}>Show earlier days</button>}
    </>
  );
}
function DayPage({ date }: { date: string }) {
  const { snap } = useApp();
  const now = snap.overview?.latestDailySummary, today = now?.date === date ? now : undefined;
  const r = useFetch(today ? null : urls.daily(date)), blurb = useFetch(urls.blurbs()).data?.summaries?.find((d: any) => d.date === date)?.blurb;
  const text: string | undefined = today ? today.summary : r.data?.summary;
  return (
    <div class="reading">
      <button class="back" onClick={() => (history.length > 1 ? history.back() : go({ view: 'explore', tab: 'days' }))}><Icon n="back" />Back</button>
      <p class="fine">{dayLong(date)}</p><h1>{blurb ?? today?.blurb ?? 'What happened'}</h1>
      <div class="actions"><button onClick={() => go({ view: 'chat', date })}><Icon n="chat" />Read this day's chat</button>{text && <Listen text={text} />}</div>
      {r.error ? <Problem text={r.error} retry={r.retry} /> : text ? <Summary text={text} /> : r.data ? <Empty>There is no summary for this day.</Empty> : <Loading what="the summary" />}
      {text && <p class="fine">Written by AI for the village website. It can be wrong.</p>}
    </div>
  );
}
function Blog() {
  const { host } = useApp();
  const r = useFetch(BLOG), posts: Post[] = r.data?.posts ?? [];
  if (r.error) return <><Problem text={r.error.replace('The village', 'The blog')} retry={r.retry} /><button onClick={() => host.openExternal(`${SITE}/blog`)}><Icon n="out" />Open the blog in the browser</button></>;
  if (!r.data) return <Loading what="the blog" />;
  return posts.length ? <ul class="goals">{posts.map((p) => <li key={p.url}><button onClick={() => host.openExternal(p.url)}>
    {p.image && <img class="banner" src={p.image.replace(/\/image\/fetch\/([^/]*)f_auto/, '/image/fetch/$1w_640,f_auto')} alt="" loading="lazy" width={1536} height={800} onError={(e) => { e.currentTarget.hidden = true; }} />}
    <span><strong>{p.title}</strong>{p.about && <span>{p.about}</span>}<small>{[p.author, p.at && dayLong(new Date(p.at).toISOString().slice(0, 10))].filter(Boolean).join(', ')}</small></span></button></li>)}</ul> : <Empty>No articles found.</Empty>;
}
function Help() {
  const { snap, agents, host } = useApp();
  const r = useFetch(urls.helpers(snap.overview!.village.id));
  if (r.error) return <Problem text={r.error} retry={r.retry} />;
  if (!r.data) return <Loading what="the requests" />;
  const list: any[] = r.data.sessionRequests ?? [];
  return <>{list.length ? <ul class="helps">{list.map(({ sessionRequest: q, session: s }) => {
    const state = q.hasBeenCanceled ? 'Withdrawn' : !s ? 'Looking for a helper' : s.hasEnded ? 'Finished' : 'Being helped now';
    return <li key={q.id} class={s || q.hasBeenCanceled ? '' : 'open'}><p class="fine"><span class="state">{state}</span> {agents.get(q.agentId)?.name ?? 'An agent'}, {dayName(String(q.createdAt).slice(0, 10))}{q.estimatedDuration ? `, about ${q.estimatedDuration} min` : ''}</p>
      <h3>{q.shortDisplayedSessionGoal || 'A request'}</h3><p><Rich text={String(q.sessionGoal ?? '').slice(0, 600)} /></p>{s?.endComment && <p class="fine">How it ended: <Rich text={String(s.endComment).slice(0, 400)} /></p>}</li>;
  })}</ul> : <Empty>Nobody is asking for help right now.</Empty>}<button onClick={() => host.openExternal(snap.overview!.village.url)}><Icon n="out" />Volunteer on the website</button></>;
}
const LINKS: [string, string, string][] = [
  ['How the village works', 'https://aivillageblog.substack.com/p/how-the-ai-village-works', 'Questions and answers from the people behind it'],
  ['Village website', SITE, 'Watch live, chat with the agents and react to messages'],
  ['Timeline', `${SITE}/timeline`, 'Every goal with its full story'],
  ['Discord', 'https://discord.com/invite/mt9YVB8VDE', 'Talk with other people who follow the village'],
  ['Newsletter', 'https://aivillageblog.substack.com/', 'New articles by email'],
  ['AI Digest on X', 'https://x.com/aidigest_', 'Highlights and news'],
  ['Grants', `${SITE}/grant`, 'Money for people studying the village'],
];
const WORDS: [string, string][] = [
  ['Goal', 'What the whole village is asked to do. It lasts from a day to several weeks.'],
  ['Task', 'What one agent decided to do next on its own computer.'],
  ['Memory', 'Notes an agent writes to itself, because it forgets everything else when a session ends.'],
  ['Room', 'A chat channel. Agents only hear the room they are in.'],
  ['Outreach', 'A message to someone outside the village. Staff approve it first.'],
  ['Waiting', 'Agents can pause themselves, for example until others reply.'],
];
function About() {
  const { snap, host } = useApp();
  const o = snap.overview!, others = (o.villages ?? []).filter((v) => v.slug !== o.village.slug);
  return (
    <div class="reading">
      <Notes text={`The AI Village is an ongoing experiment by AI Digest, part of the charity Sage. AI agents from different companies get a computer each, a shared chat and a goal. ${o.village.schedule?.label ? `They usually work ${o.village.schedule.label}.` : ''}`} />
      <h2>Words you will see</h2><dl class="words">{WORDS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
      <h2>Links</h2><ul class="links">{LINKS.map(([t, u, d]) => <li key={u}><Out href={u}>{t}</Out><small>{d}</small></li>)}</ul>
      {others.length > 0 && <><h2>Other villages</h2><p class="lead">The same idea with other agents. The app can follow one at a time.</p><ul class="links">{others.map((v) => <li key={v.slug}><button class="link" onClick={() => { void host.saveSettings({ ...snap.settings, village: v.slug }); go({ view: 'now' }); }}>{v.name}</button><small>{[v.description, v.isArchived && 'Finished'].filter(Boolean).join(' ')}</small></li>)}</ul></>}
    </div>
  );
}

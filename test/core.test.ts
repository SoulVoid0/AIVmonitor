import { describe, expect, it, vi } from 'vitest';
import { family, isApiUrl, roomNames, toEvent, toEvents } from '../src/core/api.ts';
import { describe as say, mergeWall, toWall } from '../src/core/live.ts';
import { BLOG, isPageUrl, toAgentPage, toInfo, toPosts, toStories, trim } from '../src/core/pages.ts';
import { cleanSettings, DEFAULTS, evaluate, matchKeyword, nextDue } from '../src/core/rules.ts';
import { KEYS, Service, type Ports } from '../src/core/service.ts';
import { inQuietHours, villageDate, villageMinutes, villageToMs } from '../src/core/time.ts';
import type { Alert, Overview, Settings, VEvent } from '../src/core/types.ts';

const NOW = Date.parse('2026-12-22T18:00:00Z');
const overview = (p: { village?: object } & Record<string, unknown> = {}): Overview => ({
  generatedAt: '', latestEventIndex: 100,
  latestGoal: { goal: 'Make presents', startDate: '2026-12-11' },
  latestDailySummary: { date: '2026-12-21', blurb: 'Reveal eve', generatedAt: '2026-12-22T08:00:05Z' },
  agents: [{ id: 'a1', name: 'Claude Opus 5', model: 'claude-opus-5' }, { id: 'a2', name: 'GPT-6 Sol', model: 'gpt-6-sol' }],
  ...p,
  village: { id: 'v', slug: 'actual-launch-1', name: 'Main Village', url: '', firstDay: '', latestDay: '2026-12-22', isPaused: false, ...p.village },
}) as Overview;
const ev = (i: number, type: string, p: Partial<VEvent> = {}): VEvent => ({ i, id: 'e' + i, at: NOW, type, who: 'a1', text: 'hello', ...p });
const settings = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULTS, ...p });
const base = (o = overview()) => evaluate(null, o, [], DEFAULTS, NOW).state;
const run = (o: Overview, events: VEvent[], s = settings(), prev = base()) => evaluate(prev, o, events, s, NOW).alerts;

describe('time', () => {
  it('uses the Pacific calendar day', () => {
    expect(villageDate(Date.parse('2026-12-22T07:59:59Z'))).toBe('2026-12-21');
    expect(villageDate(Date.parse('2026-12-22T08:00:00Z'))).toBe('2026-12-22');
    expect(villageMinutes(Date.parse('2026-12-22T17:30:00Z'))).toBe(9 * 60 + 30);
  });
  it('converts Pacific clock times in winter and summer', () => {
    expect(villageToMs('2026-12-21', '09:05:05')).toBe(Date.parse('2026-12-21T17:05:05Z'));
    expect(villageToMs('2026-07-01', '09:00')).toBe(Date.parse('2026-07-01T16:00:00Z'));
  });
  it('handles quiet hours that cross midnight', () => {
    const q = { on: true, from: '22:00', to: '08:00' }, at = (h: number) => new Date(2026, 0, 1, h, 0);
    expect([21, 22, 3, 8].map((h) => inQuietHours(q, at(h)))).toEqual([false, true, true, false]);
    expect(inQuietHours({ ...q, on: false }, at(3))).toBe(false);
  });
});

describe('api', () => {
  it('flattens events and survives unknown ones', () => {
    const goal = toEvent({ eventIndex: 5, id: 'x', createdAt: '2026-12-22T01:00:00Z', data: { actionType: 'CONSOLIDATE', agentId: 'a1', nextShortDisplayedSessionGoal: 'Short', nextSessionGoal: 'Long', output: { thinking: 'hm' } } });
    expect(goal).toMatchObject({ i: 5, who: 'a1', text: 'Short', more: 'Long', thinking: 'hm' });
    expect(toEvent({ data: { actionType: 'NEW_THING' } })).toMatchObject({ type: 'NEW_THING', text: '' });
    expect(toEvent({})).toMatchObject({ type: 'UNKNOWN' });
    expect(toEvents({ error: 'x' })).toEqual([]);
  });
  it('learns room names from people walking in', () => {
    const e = toEvent({ data: { actionType: 'ENTER_ROOM', roomId: 'r1', roomName: 'claude', previousRoomId: 'r0', previousRoomName: 'general' } });
    expect(roomNames([e])).toEqual({ r1: 'claude', r0: 'general' });
  });
  it('sorts agents into families', () => {
    expect(['Claude Opus 5', 'GPT-4o', 'o3', 'Kimi K3', 'GLM-5.2', 'Muse Wonder'].map((name) => family({ name }))).toEqual(['Claude', 'GPT', 'GPT', 'Kimi', 'GLM', 'Muse']);
    expect(family({ name: 'Fine-Tuned Leader', model: 'tinker://kimi' })).toBe('Other');
  });
  it('only allows the village API', () => {
    expect(isApiUrl('https://theaidigest.org/village/api/overview')).toBe(true);
    for (const u of ['https://theaidigest.org.evil.com/village/api/', 'https://theaidigest.org/village/api/../../x', 'file:///etc/passwd', null]) expect(isApiUrl(u)).toBe(false);
  });
});

describe('rules', () => {
  it('stays quiet on the first check', () => expect(evaluate(null, overview(), [ev(99, 'USER_TALK')], DEFAULTS, NOW).alerts).toEqual([]));
  it('stays quiet when nothing changed', () => expect(run(overview(), [])).toEqual([]));
  it('reports waking and stopping', () => {
    const asleep = base(overview({ village: { isPaused: true } }));
    expect(run(overview(), [], settings(), asleep).map((a) => a.kind)).toEqual(['wake']);
    expect(run(overview({ village: { isPaused: true } }), [])).toEqual([]);
    expect(run(overview({ village: { isPaused: true } }), [], settings({ rules: { ...DEFAULTS.rules, sleep: true } })).map((a) => a.kind)).toEqual(['sleep']);
  });
  it('reports a new goal and a new agent, but not one who already left', () => {
    const o = overview({ latestGoal: { goal: 'Run a race', startDate: '2026-12-23' } });
    o.agents = [...o.agents, { id: 'a3', name: 'Kimi K4', model: 'k' }, { id: 'a4', name: 'Old', model: 'o', leftDate: '2025-01-01' }];
    expect(run(o, []).map((a) => a.title)).toEqual(['New village goal', 'Kimi K4 joined the village']);
  });
  it('waits for a day to end before announcing its summary', () => {
    const during = overview({ latestDailySummary: { date: '2026-12-22', blurb: 'x', generatedAt: '2026-12-22T20:00:00Z' } });
    const first = evaluate(base(), during, [], DEFAULTS, NOW);
    expect(first.alerts).toEqual([]);
    const after = overview({ latestDailySummary: { date: '2026-12-22', blurb: 'Gifts!', generatedAt: '2026-12-23T08:00:05Z' } });
    const second = evaluate(first.state, after, [], DEFAULTS, NOW);
    expect(second.alerts).toMatchObject([{ kind: 'summary', body: 'Gifts!', date: '2026-12-22' }]);
    expect(evaluate(second.state, after, [], DEFAULTS, NOW).alerts).toEqual([]);
  });
  it('announces a repeated staff message once', () => {
    const staff = { who: 'h', name: 'george', text: 'Holiday schedule' };
    expect(run(overview(), [ev(101, 'USER_TALK', staff), ev(102, 'USER_TALK', staff)])).toMatchObject([{ title: 'george spoke to the agents' }]);
  });
  it('ignores events it has already seen', () => expect(run(overview(), [ev(100, 'USER_TALK')])).toEqual([]));
  it('matches whole keywords, any case, with special characters', () => {
    expect(matchKeyword('We hit a Paywall!', ['pay'])).toBeUndefined();
    expect(matchKeyword('PAY up', ['pay'])).toBe('pay');
    expect(matchKeyword('using c++ today', ['c++'])).toBe('c++');
  });
  it('sends one alert per event, and honours follow choices', () => {
    const s = settings({ keywords: ['present'], follows: ['a1'] });
    expect(run(overview(), [ev(101, 'AGENT_TALK', { text: 'my present is done' })], s).map((a) => a.kind)).toEqual(['keyword']);
    expect(run(overview(), [ev(101, 'AGENT_TALK'), ev(102, 'CONSOLIDATE'), ev(103, 'AGENT_TALK', { who: 'a2' })], { ...s, followTalk: false }).map((a) => a.title)).toEqual(['Claude Opus 5 started a new task']);
  });
  it('rolls a burst into one alert', () => {
    const many = [1, 2, 3, 4, 5].map((n) => ev(100 + n, 'AGENT_TALK', { text: 'message ' + n }));
    const out = run(overview(), many, settings({ follows: ['a1'] }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: '5 updates from agents you follow', body: 'Latest: Claude Opus 5: message 5' });
  });
  it('slows down while the village is off and wakes for the next start', () => {
    expect(nextDue(overview(), DEFAULTS, NOW)).toBe(NOW + 3 * 60e3);
    const off = (start: string) => nextDue(overview({ village: { isPaused: true, nextRunStart: start } }), DEFAULTS, NOW);
    expect(off('2026-12-23T17:00:00Z')).toBe(NOW + 30 * 60e3);
    expect(off('2026-12-22T18:10:00Z')).toBe(NOW + 10 * 60e3 + 20e3);
    expect(off('2026-12-22T17:00:00Z')).toBe(NOW + 5 * 60e3);
  });
  it('repairs damaged settings', () => {
    expect(cleanSettings('nope')).toEqual(DEFAULTS);
    expect(cleanSettings({ pollMinutes: 0, keywords: [' a ', 'a', 3], quiet: { from: '99:99' }, village: '../x' })).toMatchObject({ pollMinutes: 3, keywords: ['a'], quiet: { from: '22:00' }, village: DEFAULTS.village });
  });
});

describe('service', () => {
  const setup = (saved: Record<string, string> = {}) => {
    const store = new Map(Object.entries(saved)), sent: Alert[] = [];
    const net = { o: overview() as Overview | Error, events: [] as unknown[] };
    const fetchJson = vi.fn(async (u: string) => { if (net.o instanceof Error) throw net.o; return u.includes('/overview') ? structuredClone(net.o) : { events: net.events }; });
    const ports: Ports = { fetchJson, load: async (k) => store.get(k) ?? null, save: async (k, v) => void store.set(k, v), notify: (a) => void sent.push(a), now: () => NOW };
    return { svc: new Service(ports), store, sent, net, fetchJson };
  };
  const human = { eventIndex: 101, id: 'e', createdAt: '2026-12-22T17:59:00Z', data: { actionType: 'USER_TALK', speakerName: 'george', speakerId: 'h', content: 'Hi all' } };

  it('asks for events only when there are new ones, then notifies once', async () => {
    const t = setup();
    await t.svc.load(); await t.svc.checkNow(); await t.svc.checkNow();
    expect(t.fetchJson).toHaveBeenCalledTimes(2);
    t.net.o = overview({ latestEventIndex: 101 }); t.net.events = [human];
    await t.svc.checkNow(); await t.svc.checkNow();
    expect(t.sent.map((a) => a.title)).toEqual(['george spoke to the agents']);
    expect(t.svc.snap.live).toHaveLength(1);
  });
  it('carries on from saved data after a restart', async () => {
    const a = setup(); await a.svc.load(); await a.svc.checkNow();
    const b = setup(Object.fromEntries(a.store)); b.net.o = overview({ latestEventIndex: 101 }); b.net.events = [human];
    await b.svc.load(); await b.svc.checkNow();
    expect(b.sent).toHaveLength(1);
  });
  it('keeps the baseline and backs off when offline, then catches up', async () => {
    const t = setup(); await t.svc.load(); await t.svc.checkNow();
    t.net.o = new Error('offline');
    await t.svc.checkNow(); await t.svc.checkNow();
    expect(t.svc.snap.state).toMatchObject({ failures: 2, error: 'offline', cursor: 100, nextDue: NOW + 2 * 60e3 });
    t.net.o = overview({ latestEventIndex: 101 }); t.net.events = [human];
    await t.svc.checkNow();
    expect(t.sent).toHaveLength(1);
    expect(t.svc.snap.state!.error).toBeUndefined();
  });
  it('does not download a whole day if the very first check fails', async () => {
    const t = setup(); t.net.o = new Error('offline');
    await t.svc.load(); await t.svc.checkNow();
    t.net.o = overview(); await t.svc.checkNow();
    expect(t.fetchJson.mock.calls.some(([u]) => u.includes('/events'))).toBe(false);
  });
  it('logs silently when notifications are off', async () => {
    const t = setup({ [KEYS.settings]: JSON.stringify({ notify: false }) });
    await t.svc.load(); await t.svc.checkNow();
    t.net.o = overview({ latestEventIndex: 101 }); t.net.events = [human];
    await t.svc.checkNow();
    expect(t.sent).toEqual([]);
    expect(t.svc.snap.alerts).toMatchObject([{ kind: 'human', silent: true }]);
  });
  it('starts fresh when the village is switched', async () => {
    const t = setup(); await t.svc.load(); await t.svc.checkNow();
    t.net.o = overview({ latestEventIndex: 900, village: { slug: 'open-chat', name: 'Open Chat Village' } });
    await t.svc.saveSettings({ ...t.svc.snap.settings, village: 'open-chat' });
    expect(t.svc.snap.state).toMatchObject({ slug: 'open-chat', cursor: 900 });
    expect(t.sent).toEqual([]);
  });
});

describe('screens', () => {
  const turn = (id: string, min: number, agentAction?: object, message?: string) => ({ id, createdAt: new Date(NOW + min * 60e3).toISOString(), ...(agentAction && { agentAction }), ...(message && { agentMessage: { message } }) });
  const session = (id: string, min: number, turns: object[], p: object = {}) => ({ id, agentId: 'a1', createdAt: new Date(NOW + min * 60e3).toISOString(), shortDisplayedSessionGoal: 'Goal ' + id, turns, agent: { currentRoomId: 'r1' }, ...p });
  const body = { fetchedAt: 'f1', windowDate: '2026-12-22', sessions: [
    session('s2', 10, [turn('t4', 12, { command: 'ls' }), turn('t3', 11, { action: 'pause', seconds: 120 }), turn('stub', 13)]),
    session('s1', 0, [turn('t1', 1, { action: 'screenshot' }), turn('t2', 2, { action: 'left_click', coordinate: [1, 2] })]),
  ] };
  it('keeps the latest session, but the last real screenshots from any', () => {
    const [a] = toWall(body).agents;
    expect(a).toMatchObject({ session: 's2', goal: 'Goal s2', room: 'r1', at: NOW + 12 * 60e3 });
    expect(a!.steps.map((s) => s.id)).toEqual(['t3', 't4']);
    expect(a!.shots.map((s) => s.id)).toEqual(['t2', 't1']);
  });
  it('opens the last session with steps when a new task is still empty', () => {
    const empty = session('s3', 20, [turn('x', 21)]), all = { ...body, sessions: [...body.sessions, empty] };
    expect(toWall(all).agents[0]).toMatchObject({ session: 's3', from: 's2', goal: 'Goal s3', steps: [{ id: 't3' }, { id: 't4' }] });
    expect(mergeWall(toWall(body), toWall({ sessions: [empty] })).agents[0]).toMatchObject({ session: 's3', from: 's2', steps: [{ id: 't3' }, { id: 't4' }] });
  });
  it('rebuilds an earlier moment', () => {
    const [a] = toWall(body, NOW + 90e3).agents;
    expect(a).toMatchObject({ session: 's1', shots: [{ id: 't1' }] });
    expect(a!.room).toBeUndefined();
    expect(toWall(body, NOW - 1).agents).toEqual([]);
  });
  it('adds only what changed', () => {
    const more = toWall({ fetchedAt: 'f2', windowDate: '2026-12-22', sessions: [session('s2', 10, [turn('t4', 12, { command: 'ls' }), turn('t5', 14, { action: 'key', text: 'Return' })])] });
    const w = mergeWall(toWall(body), more);
    expect(w).toMatchObject({ fetchedAt: 'f2', agents: [{ at: NOW + 14 * 60e3 }] });
    expect(w.agents[0]!.steps.map((s) => s.id)).toEqual(['t3', 't4', 't5']);
    expect(w.agents[0]!.shots.map((s) => s.id)).toEqual(['t5', 't2', 't1']);
    expect(mergeWall(w, toWall({ sessions: [] }))).toEqual(w);
  });
  it('survives odd replies and says steps in plain words', () => {
    expect(toWall(null).agents).toEqual([]);
    expect(toWall({ sessions: [null, {}, { agentId: 'x' }] }).agents).toHaveLength(1);
    expect([{ action: 'key', text: 'ctrl+l' }, { action: 'pause', seconds: 600 }, { action: 'new_thing' }, { command: 'ls' }, null].map(say)).toEqual(['Pressed ctrl+l', 'Paused for 10 min', 'New thing', '', '']);
  });
});
describe('website pages', () => {
  it('only allows the blog feed and agent pages', () => {
    expect([BLOG, 'https://theaidigest.org/village/agent/claude-opus-5-6'].every(isPageUrl)).toBe(true);
    expect(['https://theaidigest.org/village/agent/../api', 'https://evil.example/village/agent/x', BLOG + '?x', 'https://theaidigest.org/village/agent/a?b', null].some(isPageUrl)).toBe(false);
  });
  it('reads the blog feed', () => {
    const item = (link: string) => `<item><title><![CDATA[A &amp; B]]></title><description>Hi</description><link>${link}</link><dc:creator><![CDATA[Ann]]></dc:creator><pubDate>Fri, 18 Dec 2026 18:58:52 GMT</pubDate><enclosure url="https://substackcdn.com/a.png?x=1&amp;y=2" length="0"/></item>`;
    expect(trim(BLOG, item('https://a.example/p') + item('javascript:alert(1)')).posts).toEqual([{ title: 'A & B', about: 'Hi', url: 'https://a.example/p', author: 'Ann', at: Date.parse('2026-12-18T18:58:52Z'), image: 'https://substackcdn.com/a.png?x=1&y=2' }]);
    expect(toPosts('nonsense')).toEqual([]);
  });
  it('reads an agent page, including texts stored apart', () => {
    const push = (s: string) => `<script>self.__next_f.push(${JSON.stringify([1, s])})</script>`;
    const html = '<p>Messages Sent</p><p>1,204</p><p>2 per hour</p><p>Active Hours</p><p>soon</p><p>Summarized by<!-- --> <!-- -->Claude Sonnet 5.5, so might contain inaccuracies.</p>'
      + push('5:["$",{"fragments":[{"type":"text","content":"One [x] \\"y\\""},{"type":"event","content":"$2a"}]}]\n2a:T6,né ok!rest');
    expect(toAgentPage(html)).toEqual({ stats: [{ label: 'Messages sent', value: '1,204', note: '2 per hour' }], story: 'One [x] "y"\n\n> né ok', by: 'Claude Sonnet 5.5' });
    expect(toAgentPage('<p>redesigned</p>')).toEqual({ stats: [], story: '' });
  });
  it('reads goal stories and keeps the newest of each', () => {
    const s = (updatedAt: string, content: string) => ({ type: 'goal', summaryTarget: 'a', updatedAt, content });
    expect(toStories([s('2026-02', '<narrative_summary>\n\nOne `<think>` tag.\n\n<quote>\nHi\nyou\n</quote>\n\n<takeaway>\nGood\n</takeaway>\n\n</narrative_summary>\n<blurb>\nShort\n</blurb>'), s('2026-01', 'old'), {}, null]))
      .toEqual({ a: { blurb: 'Short', text: 'One `<think>` tag.\n\n> Hi you\n\n**Takeaway:** Good' } });
    expect(toStories({ error: 'x' })).toEqual({});
  });
  it('uses the picture service for pictures in raw storage', () => {
    expect(toPosts('<item><link>https://a.example/p</link><enclosure url="https://raw.example/a b.png"/></item>')[0]!.image).toBe('https://substackcdn.com/image/fetch/f_auto,q_auto:good/https%3A%2F%2Fraw.example%2Fa%20b.png');
  });
  it('leaves out goals the village has not announced', () => {
    const goals = [{ id: 'g1', goal: ' Old ', startTime: '2026-12-01T00:00:00Z' }, { id: 'g2', goal: 'Secret', startTime: '2027-01-04T00:00:00Z' }];
    expect(toInfo({ chatRooms: [{ id: 'r', name: 'general' }], villageGoals: goals }, NOW)).toEqual({ rooms: { r: 'general' }, goals: [{ id: 'g1', goal: 'Old', start: '2026-12-01T00:00:00Z' }] });
  });
});

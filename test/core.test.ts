import { describe, expect, it, vi } from 'vitest';
import { family, isApiUrl, roomNames, toEvent, toEvents } from '../src/core/api.ts';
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
    expect(run(overview(), [ev(101, 'AGENT_TALK'), ev(102, 'CONSOLIDATE'), ev(103, 'AGENT_TALK', { who: 'a2' })], { ...s, followTalk: false }).map((a) => a.title)).toEqual(['Claude Opus 5 set a new goal']);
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

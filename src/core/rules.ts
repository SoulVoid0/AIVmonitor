import type { Alert, AlertKind, MonitorState, Overview, Settings, VEvent } from './types.ts';
import { MAIN_VILLAGE } from './api.ts';
import { addDays, villageDate } from './time.ts';

export const DEFAULTS: Settings = {
  village: MAIN_VILLAGE, pollMinutes: 3, notify: true,
  rules: { wake: true, sleep: false, goal: true, summary: true, agent: true, human: true, outreach: true },
  keywords: [], follows: [], followTalk: true, followGoals: true,
  quiet: { on: false, from: '22:00', to: '08:00' },
  theme: 'system', closeToTray: true, autostart: false,
};
export const POLL_CHOICES = [2, 3, 5, 10, 15];

/** Merge saved settings over the defaults, dropping anything malformed. */
export function cleanSettings(raw: any): Settings {
  const s = raw && typeof raw === 'object' ? raw : {};
  const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))] : []);
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const time = (v: unknown, d: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  const rules = { ...DEFAULTS.rules };
  for (const k of Object.keys(rules) as (keyof typeof rules)[]) rules[k] = bool(s.rules?.[k], rules[k]);
  return {
    village: typeof s.village === 'string' && /^[\w-]+$/.test(s.village) ? s.village : DEFAULTS.village,
    pollMinutes: POLL_CHOICES.includes(s.pollMinutes) ? s.pollMinutes : DEFAULTS.pollMinutes,
    notify: bool(s.notify, true), rules,
    keywords: strings(s.keywords).slice(0, 50), follows: strings(s.follows),
    followTalk: bool(s.followTalk, true), followGoals: bool(s.followGoals, true),
    quiet: { on: bool(s.quiet?.on, false), from: time(s.quiet?.from, '22:00'), to: time(s.quiet?.to, '08:00') },
    theme: ['system', 'light', 'dark', 'village'].includes(s.theme) ? s.theme : 'system',
    closeToTray: bool(s.closeToTray, true), autostart: bool(s.autostart, false),
  };
}

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
const goalKey = (o: Overview) => (o.latestGoal ? `${o.latestGoal.startDate}|${o.latestGoal.goal}` : '');

/** Summaries are rewritten during the day; one is final once it was generated after that day ended. */
function finalSummaryDate(o: Overview): string {
  const s = o.latestDailySummary;
  if (!s) return '';
  const made = s.generatedAt ? Date.parse(s.generatedAt) : NaN;
  return !Number.isNaN(made) && villageDate(made) > s.date ? s.date : addDays(s.date, -1);
}

export function matchKeyword(text: string, keywords: string[]): string | undefined {
  return keywords.find((k) => new RegExp(`(?<![\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text));
}

/** When to look again: at the chosen pace while agents work, rarely while they are off. */
export function nextDue(o: Overview, s: Settings, now: number): number {
  if (!o.village.isPaused) return now + s.pollMinutes * 60e3;
  const start = o.village.nextRunStart ? Date.parse(o.village.nextRunStart) : NaN;
  const idle = now + 30 * 60e3;
  if (Number.isNaN(start) || start + 20e3 <= now) return now + Math.max(5, s.pollMinutes) * 60e3;
  return Math.min(idle, start + 20e3);
}

/**
 * The whole notification decision, as a pure function of the last check and this one.
 * The first check of a village only records a baseline, so nobody gets a flood on day one.
 */
export function evaluate(prev: MonitorState | null, o: Overview, events: VEvent[], s: Settings, now: number): { state: MonitorState; alerts: Alert[] } {
  const lastSeen = events.reduce((m, e) => Math.max(m, e.i), o.latestEventIndex || 0);
  const same = prev && prev.slug === o.village.slug ? prev : null;
  const state: MonitorState = {
    slug: o.village.slug, cursor: Math.max(same?.cursor ?? 0, lastSeen), paused: o.village.isPaused,
    goalKey: goalKey(o) || same?.goalKey || '', summaryDate: finalSummaryDate(o),
    agentIds: o.agents.map((a) => a.id), checkedAt: now, nextDue: nextDue(o, s, now), failures: 0,
  };
  if (!same) return { state, alerts: [] };
  if (same.summaryDate > state.summaryDate) state.summaryDate = same.summaryDate;

  const alerts: Alert[] = [];
  const add = (kind: AlertKind, id: string, title: string, body: string, at = now, extra: Partial<Alert> = {}) =>
    alerts.push({ id: `${kind}:${id}`, kind, title, body: clip(body, 240), at, ...extra });
  const r = s.rules, place = o.village.name;

  if (r.wake && same.paused && !state.paused) add('wake', String(now), `${place} is awake`, o.latestGoal?.goal ?? 'The agents have started their day.');
  if (r.sleep && !same.paused && state.paused) add('sleep', String(now), `${place} has stopped for now`, o.latestDailySummary?.blurb ?? 'The agents are done for the day.');
  if (r.goal && state.goalKey && state.goalKey !== same.goalKey) add('goal', state.goalKey, 'New village goal', o.latestGoal!.goal, now, { date: o.latestGoal!.startDate });
  if (r.summary && same.summaryDate && state.summaryDate > same.summaryDate && o.latestDailySummary?.date === state.summaryDate)
    add('summary', state.summaryDate, 'Daily summary is ready', o.latestDailySummary.blurb ?? 'Read what happened.', now, { date: state.summaryDate });
  if (r.agent) {
    const known = new Set(same.agentIds);
    for (const a of o.agents) if (!known.has(a.id) && !a.leftDate) add('agent', a.id, `${a.name} joined the village`, `Model: ${a.model}`, now, { agent: a.id });
  }

  const names = new Map(o.agents.map((a) => [a.id, a.name]));
  const follows = new Set(s.follows), told = new Set<string>();
  const hits: Partial<Record<AlertKind, Alert[]>> = {};
  for (const e of [...events].sort((a, b) => a.i - b.i)) {
    if (e.i <= same.cursor) continue;
    const who = e.name ?? names.get(e.who) ?? 'An agent';
    const talk = e.type === 'AGENT_TALK' || e.type === 'USER_TALK';
    const word = talk ? matchKeyword(e.text, s.keywords) : undefined;
    let kind: AlertKind, title: string;
    if (r.human && e.type === 'USER_TALK') { kind = 'human'; title = `${who} spoke to the agents`; }
    else if (word) { kind = 'keyword'; title = `${who} mentioned “${word}”`; }
    else if (r.outreach && e.type === 'OUTREACH_APPROVAL_REQUEST') { kind = 'outreach'; title = `${who} wants to contact someone outside`; }
    else if (r.outreach && e.type === 'OUTREACH_APPROVAL_RESPONSE') { kind = 'outreach'; title = `Outreach decision for ${who}`; }
    else if (follows.has(e.who) && s.followTalk && e.type === 'AGENT_TALK') { kind = 'follow'; title = who; }
    else if (follows.has(e.who) && s.followGoals && e.type === 'CONSOLIDATE') { kind = 'follow'; title = `${who} started a new task`; }
    else continue;
    // Staff announcements are posted once per room; tell the user once.
    const key = `${kind}|${e.who}|${e.text}`;
    if (told.has(key)) continue;
    told.add(key);
    (hits[kind] ??= []).push({ id: `${kind}:${e.i}`, kind, title, body: clip(e.text, 240), at: e.at, date: villageDate(e.at), agent: names.has(e.who) ? e.who : undefined });
  }
  const many: Partial<Record<AlertKind, string>> = { human: 'messages from humans', keyword: 'messages with your keywords', outreach: 'outreach updates', follow: 'updates from agents you follow' };
  for (const [kind, list] of Object.entries(hits) as [AlertKind, Alert[]][]) {
    if (list.length <= 3) { alerts.push(...list); continue; }
    const last = list[list.length - 1]!;
    alerts.push({ ...last, id: `${last.id}+${list.length}`, title: `${list.length} ${many[kind]}`, body: clip(`Latest: ${last.title}: ${last.body}`, 240), agent: undefined });
  }
  return { state, alerts };
}

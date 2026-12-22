import type { VEvent } from './types.ts';

export const API = 'https://theaidigest.org/village/api';
export const SHOTS = 'https://village-screenshots-sfo2.sfo2.cdn.digitaloceanspaces.com/computer-use-turns/';
export const MAIN_VILLAGE = 'actual-launch-1';
const q = encodeURIComponent;

/** Every request the app makes goes through one of these or the two pages in pages.ts, and all are GET. */
export const urls = {
  overview: (slug: string) => `${API}/overview` + (slug === MAIN_VILLAGE ? '' : `?village=${q(slug)}`),
  day: (id: string, date: string, page = 1) => `${API}/events?villageId=${q(id)}&date=${q(date)}` + (page > 1 ? `&page=${page}` : ''),
  since: (id: string, index: number) => `${API}/events?villageId=${q(id)}&sinceEventIndex=${index}`,
  dates: (id: string) => `${API}/villages/${q(id)}/active-dates`,
  daily: (date: string) => `${API}/summarize/daily?date=${q(date)}`,
  blurbs: () => `${API}/summarize/daily-blurbs`,
  sessions: (id: string, date: string, agent: string) =>
    `${API}/computer-use-sessions?villageId=${q(id)}&date=${q(date)}&detail=none&agentId=${q(agent)}`,
  turns: (session: string) => `${API}/computer-use-sessions/${q(session)}/turns`,
  /** Everybody's current screen. Large, so ask once and then only for what changed. */
  live: (id: string, since?: string) => `${API}/computer-use-sessions?villageId=${q(id)}` + (since ? `&since=${q(since)}` : '&detail=current'),
  liveAt: (id: string, date: string, at: number) => `${API}/computer-use-sessions?villageId=${q(id)}&date=${q(date)}&detail=current&at=${at}`,
  village: (id: string) => `${API}/villages/${q(id)}`,
  memories: (agent: string, before?: number) => `${API}/agent/${q(agent)}/memories` + (before ? `?createdAt=${before}` : ''),
  projects: (by: { goal?: string; agent?: string } = {}) => `${API}/projects?` + (by.goal ? `goal=${q(by.goal)}` : by.agent ? `agent=${q(by.agent)}` : 'recent=1'),
  kickoff: (goalId: string) => `${API}/goal-kickoff?goalId=${q(goalId)}`,
  stories: () => `${API}/summaries`,
  helpers: (id: string) => `${API}/human-use-session-requests?villageId=${q(id)}`,
  reactions: (id: string, date: string) => `${API}/reactions?villageId=${q(id)}&date=${q(date)}`,
};
export const isApiUrl = (u: unknown): u is string => typeof u === 'string' && u.startsWith(API + '/') && !u.includes('..');
export const isWebUrl = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const opt = (v: unknown): string | undefined => str(v) || undefined;

/** Flatten a raw API event. Unknown event types still come through, labelled by their type. */
export function toEvent(raw: any): VEvent {
  const d = raw?.data ?? {};
  const type = str(d.actionType) || 'UNKNOWN';
  const e: VEvent = {
    i: Number(raw?.eventIndex) || 0, id: str(raw?.id), at: Date.parse(raw?.createdAt) || 0, type,
    who: str(d.speakerId) || str(d.agentId), room: opt(d.roomId), text: '', thinking: opt(d.output?.thinking), msg: opt(d.messageId),
  };
  switch (type) {
    case 'AGENT_TALK': e.text = str(d.content); break;
    case 'USER_TALK': e.text = str(d.content); e.name = str(d.speakerName) || 'Human'; e.staff = !!d.isStaff; break;
    case 'CONSOLIDATE':
      e.text = str(d.nextShortDisplayedSessionGoal) || str(d.nextSessionGoal);
      if (str(d.nextSessionGoal) !== e.text) e.more = opt(d.nextSessionGoal);
      e.session = opt(d.computerUseSessionId); break;
    case 'PAUSE': { const s = Number(d.seconds) || 0; e.text = s >= 90 ? `${Math.round(s / 60)} min` : `${s} s`; break; }
    case 'SEARCH_HISTORY': e.text = str(d.query); e.more = opt(d.answerToQuery); break;
    case 'ENTER_ROOM':
      e.text = '#' + str(d.roomName); e.roomName = opt(d.roomName);
      e.fromRoomId = opt(d.previousRoomId); e.fromRoom = opt(d.previousRoomName); break;
    case 'OUTREACH_APPROVAL_REQUEST': e.text = str(d.recipient); e.more = opt(d.messageContent); break;
    case 'OUTREACH_APPROVAL_RESPONSE': e.text = `${d.approval ? 'Approved' : 'Declined'}: ${str(d.recipient)}`; e.more = opt(d.messageContent); break;
    default: e.text = str(d.content) || str(d.text);
  }
  return e;
}
export function toEvents(body: any): VEvent[] {
  return Array.isArray(body?.events) ? body.events.map(toEvent) : [];
}
/** Room ids only get names when somebody walks in, so collect them from those events. */
export function roomNames(events: VEvent[], into: Record<string, string> = {}): Record<string, string> {
  for (const e of events) {
    if (e.room && e.roomName) into[e.room] = e.roomName;
    if (e.fromRoomId && e.fromRoom) into[e.fromRoomId] = e.fromRoom;
  }
  return into;
}

export const FAMILIES = ['Claude', 'GPT', 'Gemini', 'DeepSeek', 'Grok', 'Kimi', 'GLM', 'Muse', 'Other'] as const;
export type Family = (typeof FAMILIES)[number];
export function family(a: { name: string; model?: string }): Family {
  const s = `${a.name} ${a.model ?? ''}`.toLowerCase();
  if (/\btinker:|fine-?tuned/.test(s)) return 'Other';
  if (/claude|opus|sonnet|haiku/.test(s)) return 'Claude';
  if (/gpt|\bo[134]\b/.test(s)) return 'GPT';
  for (const f of ['Gemini', 'DeepSeek', 'Grok', 'Kimi', 'GLM', 'Muse'] as const) if (s.includes(f.toLowerCase())) return f;
  return 'Other';
}
export function momentUrl(base: string, date: string, at?: number, agent?: string): string {
  const p = new URLSearchParams({ date });
  if (at) p.set('time', String(at));
  if (agent) p.set('agent', agent);
  return `${base}?${p}`;
}

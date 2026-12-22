// The live wall: what every agent has on its screen, cut down from the village's very large session list.
export interface Step { id: string; at: number; did: string; cmd?: string; msg?: string; shot: boolean }
export interface LiveAgent {
  agent: string; session: string; goal: string; at: number; room?: string; pausedUntil?: number; memory?: boolean;
  /** The session the steps come from. A new task starts out empty, so this can be the one before. */
  from: string;
  /** Newest last. */
  steps: Step[];
  /** The latest screenshots, newest first. A few are kept because some turn out blank. */
  shots: { id: string; at: number; session: string }[];
}
export interface Wall { fetchedAt: string; date: string; agents: LiveAgent[] }

const NO_SHOT = new Set(['pause', 'search_history', 'send_message_back_to_chat', 'move_to_room']);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
export const hasShot = (a: any): boolean => typeof a?.action === 'string' && !NO_SHOT.has(a.action);

/** One computer step in plain words. Commands are shown separately, so they return nothing here. */
export function describe(a: any): string {
  if (!a || typeof a !== 'object') return str(a);
  if (typeof a.command === 'string') return '';
  const text = str(a.text) || str(a.query) || str(a.element) || str(a.description), quoted = text && ` “${cut(text, 300)}”`;
  const secs = Number(a.seconds) || 0;
  switch (a.action) {
    case 'screenshot': return 'Looked at the screen';
    case 'left_click': return 'Clicked';
    case 'right_click': return 'Right-clicked';
    case 'double_click': return 'Double-clicked';
    case 'mouse_move': return 'Moved the mouse';
    case 'type': return 'Typed' + quoted;
    case 'key': return `Pressed ${text || 'a key'}`;
    case 'scroll': return 'Scrolled the page';
    case 'wait': return secs ? `Waited ${secs} s` : 'Waited';
    case 'pause': return secs >= 90 ? `Paused for ${Math.round(secs / 60)} min` : secs ? `Paused for ${secs} s` : 'Paused';
    case 'get_pixel_coords_of_element': return 'Looked for something on the screen' + (quoted && ':' + quoted);
    case 'search_history': return 'Searched its history' + (quoted && ' for' + quoted);
    case 'send_message_back_to_chat': return 'Wrote in the chat';
    case 'move_to_room': return 'Moved to another room';
  }
  const name = str(a.action).replaceAll('_', ' ');
  return name ? name[0]!.toUpperCase() + name.slice(1) + quoted : cut(JSON.stringify(a), 300);
}
function toStep(t: any): Step | null {
  const a = t?.agentAction, msg = str(t?.agentMessage?.message).trim(), cmd = str(a?.command).trim(), did = describe(a);
  if (!did && !cmd && !msg) return null; // a stub without its contents
  return { id: str(t.id), at: Date.parse(t.createdAt) || 0, did, shot: hasShot(a), ...(cmd && { cmd: cut(cmd, 600) }), ...(msg && { msg: cut(msg, 600) }) };
}
const STEPS = 12, SHOTS = 4;
/** `before` rebuilds the wall as it was at that moment. */
export function toWall(body: any, before = Infinity): Wall {
  const map = new Map<string, LiveAgent>();
  const sessions = (Array.isArray(body?.sessions) ? body.sessions : [])
    .map((s: any) => ({ s, at: Date.parse(s?.createdAt) || 0 })).filter((x: any) => x.s?.agentId && x.at <= before)
    .sort((a: any, b: any) => a.at - b.at);
  for (const { s, at } of sessions) {
    const steps: Step[] = (Array.isArray(s.turns) ? s.turns : []).map(toStep).filter((x: Step | null): x is Step => !!x && x.at <= before).sort((a: Step, b: Step) => a.at - b.at);
    const g = s.agent ?? {}, was = map.get(s.agentId), paused = Date.parse(g.pausedUntil) || 0;
    const shots = steps.filter((x) => x.shot).reverse().map((x) => ({ id: x.id, at: x.at, session: str(s.id) }));
    map.set(s.agentId, {
      agent: s.agentId, session: str(s.id), from: steps.length ? str(s.id) : was?.from ?? str(s.id), goal: str(s.shortDisplayedSessionGoal) || cut(str(s.sessionGoal), 200), at: Math.max(at, steps.at(-1)?.at ?? 0),
      steps: steps.length ? steps.slice(-STEPS) : was?.steps ?? [], shots: [...shots, ...(was?.shots ?? [])].slice(0, SHOTS),
      ...(before === Infinity && { ...(str(g.currentRoomId) && { room: g.currentRoomId }), ...(paused && { pausedUntil: paused }), ...(g.isUpdatingMemory && { memory: true }) }),
    });
  }
  return { fetchedAt: str(body?.fetchedAt), date: str(body?.windowDate), agents: [...map.values()].sort((a, b) => b.at - a.at) };
}
/** Add what changed since the last look. */
export function mergeWall(old: Wall, more: Wall): Wall {
  const map = new Map(old.agents.map((a) => [a.agent, a]));
  for (const n of more.agents) {
    const o = map.get(n.agent);
    if (!o) { map.set(n.agent, n); continue; }
    const same = o.session === n.session, ids = new Set(n.steps.map((s) => s.id)), shots = new Set(n.shots.map((s) => s.id));
    map.set(n.agent, {
      ...n, at: Math.max(o.at, n.at), from: n.steps.length ? n.from : o.from,
      steps: same ? [...o.steps.filter((s) => !ids.has(s.id)), ...n.steps].slice(-STEPS) : n.steps.length ? n.steps : o.steps,
      shots: [...n.shots, ...o.shots.filter((s) => !shots.has(s.id))].slice(0, SHOTS),
    });
  }
  return { fetchedAt: more.fetchedAt || old.fetchedAt, date: more.date || old.date, agents: [...map.values()].sort((a, b) => b.at - a.at) };
}

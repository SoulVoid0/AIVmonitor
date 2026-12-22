// Trims large or non-JSON replies to what the app shows, before they reach the interface.
import { API } from './api.ts';
import { toWall } from './live.ts';

export const SITE = 'https://theaidigest.org/village';
export const BLOG = `${SITE}/blog/feed`;
const AGENT_PAGE = /^https:\/\/theaidigest\.org\/village\/agent\/[\w.-]+$/;
/** The only two pages read as text: the blog feed and an agent's profile. */
export const isPageUrl = (u: unknown): u is string => typeof u === 'string' && (u === BLOG || AGENT_PAGE.test(u));

export interface Post { title: string; about: string; url: string; author: string; at: number; image?: string }
export interface AgentPage { stats: { label: string; value: string; note?: string }[]; story: string; by?: string }
export type Stories = Record<string, { text: string; blurb?: string }>;
export interface VillageInfo { rooms: Record<string, string>; goals: { id: string; goal: string; start: string }[] }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decode = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
/** Some blog pictures link to raw storage. Ask Substack's image service for those too, as the blog itself does. */
const picture = (u: string) => (u.startsWith('https://substackcdn.com/') ? u : `https://substackcdn.com/image/fetch/f_auto,q_auto:good/${encodeURIComponent(u)}`);
export function toPosts(xml: string): Post[] {
  const out: Post[] = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (n: string) => { const m = new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`).exec(item!); return m ? decode(m[1]!.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '')).trim() : ''; };
    const url = tag('link'), image = /<enclosure[^>]*\burl="([^"]+)"/.exec(item!)?.[1];
    if (/^https:\/\//.test(url)) out.push({ title: tag('title'), about: tag('description'), url, author: tag('dc:creator'), at: Date.parse(tag('pubDate')) || 0, ...(image && { image: picture(decode(image)) }) });
  }
  return out;
}

/** The village website streams its page data as text inside script tags. */
function flight(html: string): string {
  let out = '';
  for (const m of html.matchAll(/<script[^>]*>self\.__next_f\.push\((\[1,[\s\S]*?\])\)<\/script>/g)) { try { out += JSON.parse(m[1]!)[1]; } catch { /* skip a damaged part */ } }
  return out;
}
/** The JSON value that starts at `from`. */
function jsonAt(s: string, from: number): any {
  let depth = 0, quoted = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) { try { return JSON.parse(s.slice(from, i + 1)); } catch { return null; } }
  }
  return null;
}
/** Statistics and story from an agent's profile page. Anything not found is left out, and the app links to the page. */
export function toAgentPage(html: string): AgentPage {
  const words = decode(html.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '\n')).split('\n').map((s) => s.trim()).filter(Boolean);
  const stats: AgentPage['stats'] = [];
  for (const label of ['Active Hours', 'Messages Sent', 'Computer Sessions', 'Computer Actions']) {
    const i = words.indexOf(label), value = words[i + 1];
    if (i < 0 || !value || !/^[\d.,]+[kKmM]?$/.test(value)) continue;
    const note = /per hour$/.test(words[i + 2] ?? '') ? words[i + 2] : undefined;
    stats.push({ label: label[0] + label.slice(1).toLowerCase(), value, ...(note && { note }) });
  }
  const data = flight(html), at = data.indexOf('"fragments":[');
  const parts = at < 0 ? null : jsonAt(data, at + 12);
  const long = (s: string) => { // long texts are stored apart, as "id:T<length in bytes>,<text>"
    const id = /^\$([\da-f]+)$/.exec(s)?.[1], m = id && new RegExp(`(?:^|\\n|[\\]}"])${id}:T([\\da-f]+),`).exec(data);
    if (!m) return /^\$[\da-f]+$/.test(s) ? '' : s;
    const start = m.index + m[0].length, size = parseInt(m[1]!, 16);
    return new TextDecoder().decode(new TextEncoder().encode(data.slice(start, start + size)).slice(0, size));
  };
  const story = (Array.isArray(parts) ? parts : []).map((p: any) => { const t = typeof p?.content === 'string' ? long(p.content).trim() : ''; return t && p.type === 'event' ? '> ' + t.replace(/\n+/g, ' ') : t; }).filter(Boolean).join('\n\n');
  const by = /Summarized by\s+(.+?),? so might/.exec(words.join(' '))?.[1];
  return { stats, story, ...(story && by && { by }) };
}

/** Goals that have not started are left out: the village has not announced them yet. */
export function toInfo(body: any, now = Date.now()): VillageInfo {
  const list = (v: any): any[] => (Array.isArray(v) ? v : []);
  return {
    rooms: Object.fromEntries(list(body?.chatRooms).filter((r) => r?.id && r.name).map((r) => [r.id, r.name])),
    goals: list(body?.villageGoals).filter((g) => g?.id && Date.parse(g.startTime) <= now).map((g) => ({ id: g.id, goal: String(g.goal ?? '').trim(), start: String(g.startTime ?? '') })),
  };
}

/** Goal stories by goal address. Their markers become quotes and labels. */
export function toStories(body: any): Stories {
  const out: Stories = {}, when: Record<string, string> = {};
  for (const s of Array.isArray(body) ? body : []) {
    const raw = typeof s?.content === 'string' ? s.content : '', slug = String(s?.summaryTarget ?? ''), date = String(s?.updatedAt ?? '');
    if (s?.type !== 'goal' || !raw || !slug || date < (when[slug] ?? '')) continue;
    const blurb = /<blurb>([\s\S]*?)<\/blurb>/.exec(raw)?.[1]?.trim();
    const text = raw.replace(/<blurb>[\s\S]*?<\/blurb>/g, '').replace(/<\/?narrative_summary>/g, '')
      .replace(/\s*<quote>\s*([\s\S]*?)\s*<\/quote>\s*/g, (_m: string, q: string) => `\n\n> ${q.replace(/\n+/g, ' ')}\n\n`)
      .replace(/\s*<takeaway>\s*/g, '\n\n**Takeaway:** ').replace(/\s*<top_moment>\s*/g, '\n\n**Top moment:** ').replace(/\s*<\/(takeaway|top_moment)>\s*/g, '\n\n').trim();
    when[slug] = date;
    out[slug] = { text, ...(blurb && { blurb }) };
  }
  return out;
}

/** Every platform passes replies through here. */
export function trim(url: string, body: any): any {
  if (url === BLOG) return { posts: toPosts(String(body)) };
  if (AGENT_PAGE.test(url)) return toAgentPage(String(body));
  if (url === `${API}/summaries`) return toStories(body);
  const u = new URL(url), p = u.searchParams;
  if (u.href.startsWith(`${API}/computer-use-sessions?`) && (p.get('detail') === 'current' || p.has('since'))) return toWall(body, Number(p.get('at')) || undefined);
  if (/^\/village\/api\/villages\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith('/status')) return toInfo(body);
  return body;
}

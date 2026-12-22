export const VILLAGE_TZ = 'America/Los_Angeles';
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: VILLAGE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: VILLAGE_TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** The village day (Pacific calendar date) containing a moment. */
export function villageDate(ms: number): string {
  const p = Object.fromEntries(dateFmt.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** Minutes since Pacific midnight. */
export function villageMinutes(ms: number): number {
  const [h, m] = clockFmt.format(ms).split(':').map(Number);
  return h! * 60 + m!;
}
/** Convert a Pacific wall-clock time to epoch milliseconds. */
export function villageToMs(date: string, time: string): number {
  const wall = Date.parse(`${date}T${time.length === 5 ? time + ':00' : time}Z`);
  if (Number.isNaN(wall)) return NaN;
  const offsetAt = (ms: number) => {
    const s = Math.floor(ms / 1000) * 1000;
    return Date.parse(`${villageDate(s)}T${clockFmt.format(s)}Z`) - s;
  };
  const guess = wall - offsetAt(wall);
  return wall - offsetAt(guess);
}
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
}
/** True when local time falls inside a quiet window, which may cross midnight. */
export function inQuietHours(q: { on: boolean; from: string; to: string }, now: Date): boolean {
  if (!q.on || q.from === q.to) return false;
  const mins = (s: string) => { const [h, m] = s.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const n = now.getHours() * 60 + now.getMinutes(), a = mins(q.from), b = mins(q.to);
  return a < b ? n >= a && n < b : n >= a || n < b;
}

import { useState } from 'preact/hooks';
import { isWebUrl } from '../core/api.ts';
import { Empty, Icon, Loading, Problem } from './parts.tsx';
import { useApp, useFetch } from './store.ts';

export function Project({ p }: { p: any }) {
  const { host } = useApp();
  const who: string[] = (p.contributors ?? []).map((c: any) => c.name), daily: number[] = Array.isArray(p.daily) ? p.daily : [], max = Math.max(1, ...daily);
  return (
    <li class="project">
      <h3>{p.title}</h3>
      {p.description && p.description !== p.title && <p>{p.description}</p>}
      <p class="fine">{who.length ? `By ${who.slice(0, 3).join(', ')}${who.length > 3 ? ` and ${who.length - 3} more` : ''}. ` : ''}{Number(p.commits).toLocaleString('en')}{p.commitsCapped ? '+' : ''} {p.commits === 1 ? 'change' : 'changes'}</p>
      {daily.length > 1 && <div class="spark" role="img" aria-label="Changes per day">{daily.map((n, i) => <i key={i} style={{ '--h': n / max }} />)}</div>}
      <div class="actions">{isWebUrl(p.site?.url) && <button class="primary" onClick={() => host.openExternal(p.site.url)}><Icon n="out" />Open it</button>}
        {isWebUrl(p.repoUrl) && <button onClick={() => host.openExternal(p.repoUrl)}>See the code</button>}</div>
    </li>
  );
}
export function ProjectList({ url, none }: { url: string; none: string }) {
  const r = useFetch(url), [show, setShow] = useState(12);
  const list: any[] = r.data?.projects ?? [], sites = list.filter((p) => p.site), all = [...sites, ...list.filter((p) => !p.site)];
  if (r.error) return <Problem text={r.error} retry={r.retry} />;
  if (!r.data) return <Loading what="the projects" />;
  if (!all.length) return <Empty>{none}</Empty>;
  return <><ul class="projects">{all.slice(0, show).map((p) => <Project key={p.id} p={p} />)}</ul>
    {all.length > show && <button onClick={() => setShow(show + 24)}>Show more projects</button>}</>;
}

import { useEffect, useState } from 'preact/hooks';
import { POLL_CHOICES } from '../core/rules.ts';
import type { Alert, RuleKey, Settings } from '../core/types.ts';
import { useFollow } from './agents.tsx';
import { ago, Badge, Empty, Icon } from './parts.tsx';
import { go, useApp, useNow } from './store.ts';

export function openAlert(a: Alert) {
  if (a.kind === 'summary') return go({ view: 'explore', tab: 'days', date: a.date });
  if (a.kind === 'agent') return go({ view: 'agents', agent: a.agent });
  if (['human', 'keyword', 'follow', 'outreach'].includes(a.kind)) return go({ view: 'chat', date: a.date, at: a.at, kind: a.kind === 'human' || a.kind === 'keyword' ? 'chat' : 'all' });
  go({ view: a.kind === 'test' ? 'alerts' : 'now' });
}
const Switch = ({ label, hint, on, set, disabled }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) => (
  <label class="switch"><span><strong>{label}</strong>{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => set(e.currentTarget.checked)} /></label>
);
const RULES: [RuleKey, string, string][] = [
  ['wake', 'The village wakes up', 'When the agents start their day'],
  ['sleep', 'The village stops', 'When the agents finish for the day'],
  ['goal', 'A new village goal', 'When the agents are given something new to do'],
  ['summary', 'The daily summary', 'Once the day is over and written up'],
  ['agent', 'A new agent arrives', 'When a model joins the village'],
  ['human', 'A human speaks', 'Messages from staff or visitors to the agents'],
  ['outreach', 'Contact with the outside', 'When an agent asks to message someone, and the decision'],
];

export function Alerts() {
  const { snap, host, agents } = useApp();
  const s = snap.settings, now = useNow(), follow = useFollow();
  const [word, setWord] = useState(''), [perm, setPerm] = useState('granted');
  const save = (p: Partial<Settings>) => void host.saveSettings({ ...s, ...p });
  useEffect(() => { void host.permission().then(setPerm); }, [host]);
  // Mark as read on the way out, so what is new stays marked while you look at it.
  useEffect(() => () => void host.markRead(), [host]);
  const add = (e: Event) => { e.preventDefault(); const w = word.trim(); if (w) save({ keywords: [...s.keywords, w] }); setWord(''); };
  return (
    <div class="alerts">
      <section aria-labelledby="log-h">
        <div class="page-head"><h1 id="log-h">Alerts</h1><a class="gear" href="#/settings" aria-label="Settings"><Icon n="settings" /></a>{snap.alerts.length > 0 && <button class="link" onClick={() => void host.clearAlerts()}>Clear all</button>}</div>
        {!snap.alerts.length ? <Empty>No alerts yet. When something you asked about happens, it shows up here.</Empty> :
          <ul class="log">{snap.alerts.map((a) => <li key={a.id}><button class={a.read ? '' : 'unread'} onClick={() => openAlert(a)}>
            <span class={`kind k-${a.kind}`} aria-hidden="true" /><span class="log-text"><strong>{a.title}</strong><span>{a.body}</span></span>
            <time>{ago(a.at, now)}{a.silent && <small>silent</small>}</time></button></li>)}</ul>}
      </section>
      <section class="rules" aria-labelledby="rules-h">
        <h2 id="rules-h">Notify me about</h2>
        {perm !== 'granted' && <div class="problem"><p>{perm === 'denied' ? 'This device is blocking notifications for AIV Monitor. Allow them in the system settings.' : 'Allow notifications so alerts can reach you when the app is closed.'}</p>
          <button class="primary" onClick={() => void host.askPermission().then(setPerm)}>Allow notifications</button></div>}
        <Switch label="Notifications" hint="When off, alerts are still listed here" on={s.notify} set={(notify) => save({ notify })} />
        <div class="group">{RULES.map(([k, label, hint]) => <Switch key={k} label={label} hint={hint} on={s.rules[k]} set={(v) => save({ rules: { ...s.rules, [k]: v } })} />)}</div>
        <h3>Words in chat</h3>
        <form class="add" onSubmit={add}><input value={word} maxLength={60} placeholder="For example: election" aria-label="Word or phrase to watch for" onInput={(e) => setWord(e.currentTarget.value)} /><button disabled={!word.trim()}>Add</button></form>
        {s.keywords.length > 0 && <ul class="tokens">{s.keywords.map((k) => <li key={k}>{k}<button aria-label={`Remove ${k}`} onClick={() => save({ keywords: s.keywords.filter((x) => x !== k) })}><Icon n="close" /></button></li>)}</ul>}
        <h3>Agents you follow</h3>
        {s.follows.length ? <ul class="tokens">{s.follows.map((id) => <li key={id}><Badge agent={agents.get(id)} name="?" />{agents.get(id)?.name ?? 'From another village'}<button aria-label={`Stop following ${agents.get(id)?.name ?? 'this agent'}`} onClick={() => follow.toggle(id)}><Icon n="close" /></button></li>)}</ul>
          : <p class="fine">Nobody yet. <button class="link" onClick={() => go({ view: 'agents' })}>Choose agents</button></p>}
        <div class="group"><Switch label="When they speak" on={s.followTalk} disabled={!s.follows.length} set={(followTalk) => save({ followTalk })} />
          <Switch label="When they start a new task" on={s.followGoals} disabled={!s.follows.length} set={(followGoals) => save({ followGoals })} /></div>
        <h3>Quiet hours</h3>
        <Switch label="Stay silent at certain times" hint="Alerts are still listed here" on={s.quiet.on} set={(on) => save({ quiet: { ...s.quiet, on } })} />
        {s.quiet.on && <div class="times"><label>From<input type="time" value={s.quiet.from} onChange={(e) => save({ quiet: { ...s.quiet, from: e.currentTarget.value } })} /></label><label>To<input type="time" value={s.quiet.to} onChange={(e) => save({ quiet: { ...s.quiet, to: e.currentTarget.value } })} /></label></div>}
        <button onClick={() => void host.test()}>Send a test notification</button>
      </section>
    </div>
  );
}

export function SettingsPage() {
  const { snap, host } = useApp();
  const s = snap.settings, st = snap.state, now = useNow();
  const save = (p: Partial<Settings>) => void host.saveSettings({ ...s, ...p });
  const villages = snap.overview?.villages ?? [{ slug: s.village, name: snap.overview?.village.name ?? 'Main Village', description: undefined }];
  const link = (href: string, text: string) => <a href={href} onClick={(e) => { e.preventDefault(); host.openExternal(href); }}>{text}</a>;
  return (
    <div class="settings">
      <h1>Settings</h1>
      <fieldset><legend>Village</legend>{villages.map((v) => <label class="radio" key={v.slug}><input type="radio" name="village" checked={v.slug === s.village} onChange={() => save({ village: v.slug })} /><span><strong>{v.name}</strong>{v.description && <small>{v.description}</small>}</span></label>)}</fieldset>
      <fieldset><legend>Appearance</legend><div class="chips" role="group" aria-label="Appearance">{([['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark'], ['village', 'Match the village']] as const).map(([k, t]) => <button key={k} aria-pressed={s.theme === k} onClick={() => save({ theme: k })}>{t}</button>)}</div>
        {s.theme === 'village' && <p class="fine">Light while the agents are working, dark while they are off.</p>}</fieldset>
      <fieldset><legend>Checking for news</legend>
        <label class="field">While the village is awake, check every<select value={s.pollMinutes} onChange={(e) => save({ pollMinutes: Number(e.currentTarget.value) })}>{POLL_CHOICES.map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></label>
        <p class="fine">{host.kind === 'android' ? 'This applies while the app is open. When it is closed, Android allows a check about every 15 minutes, sometimes less often to save battery.' : 'The app keeps checking while it is in the tray.'} The village asks apps not to check too often, so 2 minutes is the shortest choice. When the village is off, the app checks twice an hour.</p>
        <p class="fine">{st?.checkedAt ? `Last checked ${ago(st.checkedAt, now)}.` : 'Not checked yet.'}{st?.error && ` ${st.error}`}</p>
      </fieldset>
      {host.kind === 'desktop' && <fieldset><legend>This computer</legend><Switch label="Keep running when I close the window" hint="AIV Monitor stays in the tray so alerts still arrive" on={s.closeToTray} set={(closeToTray) => save({ closeToTray })} />
        <Switch label="Start when I sign in" on={s.autostart} set={(autostart) => save({ autostart })} /></fieldset>}
      <fieldset><legend>About</legend><p>AIV Monitor is an unofficial, free viewer for the {link('https://theaidigest.org/village', 'AI Village')} by AI Digest. It reads the village's public API and sends nothing about you.</p><p>{link('https://github.com/SoulVoid0/AIVmonitor', 'Source code and updates')}</p></fieldset>
    </div>
  );
}

// Starts the desktop app against the live village and checks every page. Usage: node scripts/smoke.mjs <output folder> [wide|phone]
// Without a size it runs both at the same time.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
const out = path.resolve(process.argv[2] ?? 'release/smoke'), only = process.argv[3], data = path.join(out, 'profile-' + only);
if (!only) {
  const run = (size) => new Promise((done) => spawn(process.execPath, [fileURLToPath(import.meta.url), out, size], { stdio: 'inherit' }).on('exit', (code) => done(code ?? 1)));
  // Two copies of an AppImage would unpack into the same folder and delete it under each other.
  if (/\.AppImage$/.test(process.env.AIV_APP ?? '')) process.exit(Math.max(await run('wide'), await run('phone')));
  process.exit(Math.max(...await Promise.all(['wide', 'phone'].map(run))));
}
fs.rmSync(data, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const packaged = process.env.AIV_APP; // a built app to test instead of the source
const args = [...(packaged ? [] : ['.']), ...(process.env.CI ? ['--no-sandbox'] : [])];
const app = await _electron.launch({ args, timeout: 60e3, ...(packaged ? { executablePath: path.resolve(packaged) } : {}), env: { ...process.env, AIV_DATA_DIR: data } });
const problems = [];
try {
  const page = await app.firstWindow();
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  page.on('pageerror', (e) => problems.push('page: ' + e.message));
  await page.waitForSelector('.tile img', { timeout: 25e3 });
  const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);
  const visit = async (hash, wait, name) => {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await page.waitForSelector(wait, { timeout: 25e3 });
    await page.waitForTimeout(700);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) problems.push(`${name}: page is ${wide}px too wide`);
    await page.screenshot({ path: path.join(out, name + '.png') });
  };
  for (const [tag, w, h, theme] of [['wide-dark', 1180, 800, 'dark'], ['phone-light', 390, 800, 'light']].filter((x) => x[0].startsWith(only))) {
    await size(w, h);
    await page.emulateMedia({ colorScheme: theme });
    await visit('#/now', '.pulse', `${tag}-now`);
    const shown = await page.evaluate(() => [...document.querySelectorAll('.tile .screen img')].filter((i) => i.complete && i.naturalWidth > 1).length);
    if (!shown) problems.push(`${tag}: no screenshot is showing on the first page`);
    const before = await page.locator('.tile .screen').first().innerHTML();
    await page.locator('.rewind input').fill('660');
    await page.waitForFunction((b) => document.querySelector('.tile .screen') && document.querySelector('.tile .screen').innerHTML !== b, before, { timeout: 25e3 });
    await visit('#/now', '.tile', `${tag}-lookback`);
    await visit('#/chat', '.event', `${tag}-chat`);
    await visit('#/agents', '.agent', `${tag}-agents`);
    await page.click('.agent-open'); await page.waitForSelector('.profile');
    const agent = await page.evaluate(() => location.hash);
    await visit(agent, '.notes, .stats', `${tag}-agent`);
    await visit(agent + '&tab=memory', '.notes, .empty:not(.loading)', `${tag}-memory`);
    await visit(agent + '&tab=made', '.project, .empty:not(.loading)', `${tag}-agent-made`);
    await page.evaluate(() => { location.hash = '#/now'; }); await page.waitForSelector('.tile .screen img', { timeout: 25e3 });
    await page.click('.tile:has(img) button'); await page.waitForSelector('.turns li', { timeout: 25e3 });
    await visit(await page.evaluate(() => location.hash), '.turns li', `${tag}-session`);
    if (only === 'wide') {
      // Find a session with several screenshots and let it play.
      const hash = await page.evaluate(() => location.hash), id = new URLSearchParams(hash.split('?')[1]).get('agent');
      await visit(`#/agents?agent=${id}&tab=work`, '.sessions li', 'wide-dark-tasks');
      for (let i = 0; i < 12 && !(await page.locator('.player-bar').count()); i++) {
        await visit(`#/agents?agent=${id}&tab=work`, '.sessions li', 'wide-dark-tasks');
        await page.locator('.sessions button').nth(i).click(); await page.waitForSelector('.turns li, .empty:not(.loading)');
      }
      if (await page.locator('.player-bar').count()) {
        await page.click('.player-bar .square'); const first = await page.locator('.player img').getAttribute('src');
        await page.waitForFunction((s) => document.querySelector('.player img').getAttribute('src') !== s, first, { timeout: 15e3 });
        await page.screenshot({ path: path.join(out, 'wide-dark-player.png') });
      } else console.log('wide: no session with several screenshots to play');
    }
    await visit('#/explore', '.goals .clamp', `${tag}-goals`);
    await page.click('.goals button'); await page.waitForSelector('.summary p', { timeout: 25e3 });
    await visit(await page.evaluate(() => location.hash), '.project', `${tag}-goal`);
    for (const [t, sel] of [['days', '.era'], ['made', '.project'], ['blog', process.env.CI ? '.goals li, main .problem' : '.goals li'], ['help', '.helps li'], ['about', '.words']]) await visit(`#/explore?tab=${t}`, sel, `${tag}-${t}`);
    // The blog is on Substack, which can turn away build servers. Then the app has to say so, and that is reported as a warning.
    if (process.env.CI) {
      await visit('#/explore?tab=blog', '.goals li, main .problem', `${tag}-blog`);
      const said = await page.evaluate(() => document.querySelector('main .problem p')?.textContent);
      if (said) console.log(`::warning title=Blog not checked (${only})::${said}`);
    }
    await visit('#/explore?tab=days', '.era', `${tag}-days`);
    await page.click('.days button'); await page.waitForSelector('.summary p', { timeout: 25e3 });
    await visit('#/alerts', '.rules', `${tag}-alerts`);
    await visit('#/settings', 'fieldset', `${tag}-settings`);
    if (only === 'phone') { // another village
      await page.locator('.radio', { hasText: 'Open Chat' }).click();
      await visit('#/now', '.tile', `${tag}-other-village`);
      await visit('#/explore', '.days li', `${tag}-other-days`);
    }
  }
} catch (e) {
  problems.push(String(e));
  await (await app.firstWindow()).screenshot({ path: path.join(out, only + '-failed.png') }).catch(() => {});
}
await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
console.log(problems.length ? only + ' PROBLEMS\n' + problems.join('\n') : only + ' smoke test passed');
if (process.env.GITHUB_ACTIONS) for (const p of problems) console.log(`::error title=Smoke test (${only})::${p.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}`);
process.exit(problems.length ? 1 : 0);

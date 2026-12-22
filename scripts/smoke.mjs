// Starts the desktop app against the live village and checks every page. Usage: node scripts/smoke.mjs <output folder>
import fs from 'node:fs';
import path from 'node:path';
import { _electron } from 'playwright-core';
const out = path.resolve(process.argv[2] ?? 'release/smoke'), data = path.join(out, 'profile');
fs.rmSync(data, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const packaged = process.env.AIV_APP; // a built app to test instead of the source
const args = [...(packaged ? [] : ['.']), ...(process.env.CI ? ['--no-sandbox'] : [])];
const app = await _electron.launch({ args, timeout: 60e3, ...(packaged ? { executablePath: path.resolve(packaged) } : {}), env: { ...process.env, AIV_DATA_DIR: data } });
const problems = [];
try {
  const page = await app.firstWindow();
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  page.on('pageerror', (e) => problems.push('page: ' + e.message));
  await page.waitForSelector('.pulse', { timeout: 60e3 });
  const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);
  const visit = async (hash, wait, name) => {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await page.waitForSelector(wait, { timeout: 60e3 });
    await page.waitForTimeout(500);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) problems.push(`${name}: page is ${wide}px too wide`);
    await page.screenshot({ path: path.join(out, name + '.png') });
  };
  for (const [tag, w, h, theme] of [['wide-dark', 1180, 800, 'dark'], ['phone-light', 390, 800, 'light']]) {
    await size(w, h);
    await page.emulateMedia({ colorScheme: theme });
    await visit('#/today', '.pulse', `${tag}-today`);
    await visit('#/feed', '.event', `${tag}-feed`);
    await visit('#/agents', '.agent', `${tag}-agents`);
    await page.click('.agent-open'); await page.waitForSelector('.profile');
    await visit('#/history', '.era', `${tag}-history`);
    await page.click('.days button'); await page.waitForSelector('.summary p', { timeout: 60e3 });
    await visit('#/alerts', '.rules', `${tag}-alerts`);
    await visit('#/settings', 'fieldset', `${tag}-settings`);
  }
} catch (e) { problems.push(String(e)); }
await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'Smoke test passed');
process.exit(problems.length ? 1 : 0);

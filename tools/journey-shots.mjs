import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'tools', 'out', 'journey');
const PORT = 8823, DEBUG_PORT = 9353;
const QUERY = process.env.FIXTURE ? 'fixture' : process.env.QUERY || '';
const BASE = `http://localhost:${PORT}/journey${QUERY ? '?' + QUERY : ''}`;
const OUT_TAG = process.env.FIXTURE ? 'fixture-' : process.env.TAG ? process.env.TAG + '-' : '';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv.slice(2);

const VIEWPORTS = [
  { name: '360', width: 360, height: 780, dpr: 2, mobile: true },
  { name: '390', width: 390, height: 844, dpr: 2, mobile: true },
  { name: '412', width: 412, height: 915, dpr: 2, mobile: true },
  { name: '430', width: 430, height: 932, dpr: 2, mobile: true },
  { name: 'desktop', width: 1440, height: 900, dpr: 1, mobile: false },
].filter((v) => !only.length || only.includes(v.name));

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method) listeners.forEach((fn) => fn(msg));
  };
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); }),
    on: (fn) => listeners.push(fn),
    close: () => ws.close(),
  };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const profile = join(OUT, 'profile');
  rmSync(profile, { recursive: true, force: true });
  const server = await startServer(PORT, { quiet: true });
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await wait(200);
    try { target = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch { target = null; }
  }
  if (!target) throw new Error('Chrome did not start');
  const cdp = await connect(target.webSocketDebuggerUrl);
  const problems = [];
  cdp.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console: ' + m.params.args.map((a) => a.value || a.description).join(' '));
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`http ${m.params.response.status}: ${m.params.response.url}`);
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.enable');
  const evaluate = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
  const shot = async (file) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, OUT_TAG + file), Buffer.from(data, 'base64'));
    return file;
  };
  const report = [];
  for (const vp of VIEWPORTS) {
    for (const theme of ['light', 'dark']) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile });
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await cdp.send('Page.navigate', { url: BASE });
      for (let i = 0; i < 60; i++) { await wait(150); if (await evaluate('document.documentElement.dataset.ready === "1"')) break; }
      await wait(900);
      const tag = `${vp.name}-${theme}`;
      const files = [await shot(`${tag}-1-hero.png`)];
      const overflow = async () => evaluate('Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth');
      const o1 = await overflow();
      await evaluate(`(() => { const el = document.querySelector('.chapter'); scrollTo(0, el.getBoundingClientRect().top + scrollY - 60); })()`);
      await wait(1800);
      files.push(await shot(`${tag}-2-chapter.png`));
      await evaluate(`(() => { const el = document.querySelector('[data-spot="ochanomizu"]'); scrollTo(0, el.getBoundingClientRect().top + scrollY - 300); })()`);
      await wait(1800);
      files.push(await shot(`${tag}-3-spot.png`));
      await evaluate(`(() => { const el = document.getElementById('ch-nihondaira') || document.getElementById('ch-fuji'); scrollTo(0, el.getBoundingClientRect().top + scrollY + 900); })()`);
      await wait(2000);
      files.push(await shot(`${tag}-4-fuji.png`));
      await evaluate(`(() => { const b = document.querySelector('.mk-rg[data-region="japan"]') ; document.querySelector('.map-back')?.click(); })()`);
      await wait(1800);
      files.push(await shot(`${tag}-5-overview.png`));
      await evaluate(`document.querySelector('.fm')?.click()`);
      await wait(500);
      files.push(await shot(`${tag}-6-fact.png`));
      await evaluate(`(() => { document.querySelector('.pop-close')?.click(); document.querySelector('.term')?.click(); })()`);
      await wait(400);
      files.push(await shot(`${tag}-7-term.png`));
      await evaluate(`(() => { document.querySelector('.pop-close')?.click(); const g = document.querySelector('.gallery'); scrollTo(0, g.getBoundingClientRect().top + scrollY - 200); })()`);
      await wait(900);
      files.push(await shot(`${tag}-8-gallery.png`));
      await evaluate(`document.querySelector('.ph-open')?.click()`);
      await wait(900);
      files.push(await shot(`${tag}-9-lightbox.png`));
      await evaluate(`document.getElementById('lightbox').close()`);
      await evaluate(`(() => { const m = document.querySelector('.menu'); if (m) scrollTo(0, m.getBoundingClientRect().top + scrollY - (innerWidth < 1100 ? document.getElementById('map-panel').offsetHeight + 60 : 70)); })()`);
      await wait(1500);
      files.push(await shot(`${tag}-11-menu.png`));
      if (vp.mobile) {
        await evaluate(`(() => { document.querySelector('.map-size')?.click(); })()`);
        await wait(700);
        await evaluate(`document.querySelector('.mk-rg[data-region="kyoto"]:not(.is-off)')?.click() || document.querySelector('.map-back')?.click()`);
        await wait(1900);
        files.push(await shot(`${tag}-10-map-large.png`));
        await evaluate(`document.querySelector('.map-size')?.click()`);
      }
      const o2 = await overflow();
      const small = await evaluate(`[...document.querySelectorAll('button, a')].filter((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width && r.height && s.visibility !== 'hidden' && !el.closest('.is-off, [hidden], dialog:not([open])') && !el.matches('.fm, .term, .fc-source a, .colophon a, .story a, .skip') && (r.width < 40 || r.height < 40); }).map((el) => el.className + ' ' + Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height)).slice(0, 8)`);
      report.push({ tag, overflowTop: o1, overflowEnd: o2, smallTargets: small, files });
      console.log(tag, 'overflow', o1, o2, small.length ? 'small: ' + small.join(', ') : '');
    }
  }
  await evaluate(`localStorage.setItem('journey.lang', 'ja')`);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await cdp.send('Page.navigate', { url: BASE });
  await wait(2500);
  await shot('ja-390-1-hero.png');
  await evaluate(`(() => { const el = document.querySelector('.chapter'); scrollTo(0, el.getBoundingClientRect().top + scrollY - 60); })()`);
  await wait(1500);
  await shot('ja-390-2-chapter.png');
  const lang = await evaluate('document.documentElement.lang');
  await evaluate(`localStorage.removeItem('journey.lang')`);
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({ problems: [...new Set(problems)], report, jaLang: lang }, null, 1));
  console.log('problems:', [...new Set(problems)].slice(0, 20));
  console.log('ja lang attribute:', lang);
  cdp.close();
  chrome.kill();
  server.close();
}

main().catch((e) => { console.error(e); process.exit(1); });

// Smoke test: launches the Electron app with its sidecar in a throwaway data directory, checks the window loads the
// embedded hub's UI, makes a binding round trip (HubConfig), checks native WebTransport to the embedded hub, and
// reports (without failing on) WebGPU.
//
// Display: Chromium's headless Ozone backend (--ozone-platform=headless). CROW_SMOKE_DISPLAY=1 uses the current
// display with a hidden window instead (CI runs it under xvfb-run; Playwright puts its own flags first, so xvfb-run
// can't be the executable).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright-core';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const electronPath = require('electron');

test('Electron window loads the hub UI and calls a binding', { timeout: 120000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sparrow-electron-smoke-'));

  const env = {
    ...process.env,
    CROW_ELECTRON_USER_DATA: path.join(tmp, 'user-data'),
    CROW_ELECTRON_HIDDEN: '1',
    XDG_CONFIG_HOME: path.join(tmp, 'xdg'),
    XDG_DATA_HOME: path.join(tmp, 'xdg-data'),
    // A packaged build would claim sparrow:// links and look for updates.
    CROW_ELECTRON_REGISTER: '0',
    CROW_ELECTRON_AUTO_UPDATE: '0',
  };
  delete env.CROW_DESKTOP_CONFIG;

  // CROW_SMOKE_APP runs a packaged build (npm run pack: dist/linux-unpacked/crow-desktop-electron) instead.
  const packaged = process.env.CROW_SMOKE_APP || '';
  const bin = packaged || electronPath;
  const appArgs = packaged ? [] : [root];
  const executablePath = bin;
  let args = appArgs;
  let mode;
  if (process.env.CROW_SMOKE_DISPLAY === '1') {
    mode = 'current display, hidden window';
  } else {
    mode = 'headless ozone';
    args = ['--ozone-platform=headless', ...appArgs];
    delete env.WAYLAND_DISPLAY;
  }
  t.diagnostic(`display: ${mode}`);

  const app = await electron.launch({ executablePath, args, env, timeout: 60000 });
  t.after(async () => {
    await app.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const versions = await app.evaluate(() => ({ electron: process.versions.electron, chrome: process.versions.chrome }));
  t.diagnostic(`electron ${versions.electron}, chromium ${versions.chrome}`);
  if (packaged) {
    // Production build: devtools cannot open.
    const devtools = await app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0] || await new Promise((r) => setTimeout(() => r(BrowserWindow.getAllWindows()[0]), 2000));
      w.webContents.openDevTools();
      await new Promise((r) => setTimeout(r, 500));
      return w.webContents.isDevToolsOpened();
    });
    assert.equal(devtools, false, 'devtools are off in a packaged build');
  }

  const page = await app.firstWindow();
  if (process.env.SMOKE_DEBUG) {
    page.on('console', (m) => console.error('console:', m.type(), m.text()));
    page.on('pageerror', (e) => console.error('pageerror:', e));
  }
  const cspErrors = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) cspErrors.push(m.text()); });
  await page.waitForFunction(() => window.sparrowHost && window.sparrowHost.desktop === true, null, { timeout: 30000, polling: 250 });
  assert.match(page.url(), /^http:\/\/127\.0\.0\.1:\d+\/$/);

  // The page cannot reach Node or Electron.
  const isolated = await page.evaluate(() => typeof window.require === 'undefined' && typeof window.process === 'undefined');
  assert.ok(isolated, 'renderer has no Node globals');

  // One binding round trip through preload -> main -> DesktopApp.
  const cfg = await page.evaluate(() => window.sparrowHost.HubConfig());
  assert.match(cfg.local.baseUrl, /^http:\/\/127\.0\.0\.1:\d+/);
  assert.ok(cfg.configPath.startsWith(path.join(tmp, 'user-data')), `config in the test data dir: ${cfg.configPath}`);
  // A Go error comes back with its text unchanged.
  const err = await page.evaluate(() => window.sparrowHost.SelectProfile('nope').then(() => '', (e) => e.message));
  assert.equal(err, 'profile "nope" not found');
  // The primary app publishes its hub for local programs (in the test's XDG_CONFIG_HOME, never the real one).
  if (process.platform === 'linux') {
    const desc = JSON.parse(fs.readFileSync(path.join(tmp, 'xdg', 'sparrow', 'local-hub.json'), 'utf8'));
    assert.equal(desc.app, 'electron');
    assert.equal(desc.web, cfg.local.baseUrl);
  }

  // The hub UI renders: the boot placeholder is replaced (sign-in screen or workspace).
  try {
    // (Anywhere in the document: the sign-in screen may mount outside #sparrow-root.)
    await page.waitForFunction(() => !document.querySelector('.sp-boot') && document.querySelector('.sp-ui'), null, { timeout: 30000, polling: 250 });
  } catch (e) {
    const state = await page.evaluate(() => ({
      boot: [...document.querySelectorAll('.sp-boot')].map((el) => el.outerHTML.slice(0, 400)),
      text: document.body.innerText.slice(0, 400),
    })).catch((err) => String(err));
    console.error('hub UI did not render:', JSON.stringify(state, null, 2));
    throw e;
  }
  // "Skip for now" stays on the embedded hub and shows its workspace.
  // (Clicked from the page: a headless window can be phone-sized, with the button outside the viewport.)
  // Clicked until it goes: a click while the sign-in screen is still opening can be dropped.
  // A fresh profile shows the sign-in screen a moment after the workspace renders.
  const skipped = await page.waitForFunction(() => [...document.querySelectorAll('button')].some((el) => el.textContent.trim() === 'Skip for now'), null, { timeout: 10000, polling: 250 }).then(() => true, () => false);
  if (skipped) {
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === 'Skip for now');
      b?.click();
      return !b;
    }, null, { timeout: 15000, polling: 500 });
    // The hull's transport once connected: "WT" is native WebTransport ("WT-Bridge" would be the Go bridge, "WS"
    // WebSocket). Immersive (a phone-sized window) shows it on its home; the workbench stays quiet while connected, so
    // it is read from Settings > About there. Clicked from the page, as above.
    const transport = await (await page.waitForFunction(() => {
      const hero = document.querySelector('.sp-imm-hero p')?.textContent.match(/^connected\s*·\s*([\w-]+)/);
      if (hero) return hero[1];
      const stats = [...document.querySelectorAll('.sp-stat')].map((el) => el.textContent);
      if (stats.includes('Statusconnected')) return stats.find((x) => x.startsWith('Transport')).replace(/^Transport/, '');
      if (stats.length || !document.querySelector('.sp-bench')) return false;
      const about = [...document.querySelectorAll('.sp-settings-win a, .sp-settings-win button')].find((el) => el.textContent.trim().startsWith('About'));
      if (about) about.click();
      else document.querySelector('button[aria-label="Settings"]')?.click();
      return false;
    }, null, { timeout: 15000, polling: 500 })).jsonValue();
    t.diagnostic(`transport: ${transport}`);
    assert.equal(transport, 'WT', 'hull on native WebTransport');
  }
  assert.deepEqual(cspErrors, [], 'no CSP violations');

  // Single instance: a second launch with a sparrow:// link exits and hands the link to this window.
  await page.evaluate(() => { window.__links = []; window.sparrowHost.on('sparrow:link', (u) => window.__links.push(u)); });
  const link = 'sparrow://connect?url=https%3A%2F%2Fhub.example.com&name=Smoke';
  // Playwright starts the first instance with --no-sandbox on Linux; the second needs it too where the sandbox
  // can't start (Ubuntu's AppArmor), or it dies before it can hand the link over.
  const noSandbox = process.platform === 'linux' ? ['--no-sandbox'] : [];
  const second = spawn(executablePath, [...noSandbox, ...args, link], { env, stdio: 'ignore' });
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => { second.kill('SIGKILL'); resolve('timeout'); }, 30000);
    second.on('exit', (c, sig) => { clearTimeout(timer); resolve(c ?? sig); });
  });
  assert.equal(code, 0, 'second instance exits');
  await page.waitForFunction(() => window.__links.length > 0, null, { timeout: 10000, polling: 250 });
  assert.equal(await page.evaluate(() => window.__links[0]), link);

  // Native WebTransport to the embedded hub, with its pinned certificate hash.
  const wt = await page.evaluate(async (local) => {
    if (typeof WebTransport === 'undefined') return 'unavailable';
    const hex = local.certHash;
    const bytes = new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
    const s = new WebTransport(local.webtransport, { serverCertificateHashes: [{ algorithm: 'sha-256', value: bytes }] });
    try {
      await Promise.race([s.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
      s.close();
      return 'connected';
    } catch (e) {
      return 'failed: ' + (e?.message || e);
    }
  }, cfg.local);
  t.diagnostic(`native WebTransport to the embedded hub: ${wt}`);
  assert.equal(wt, 'connected');

  // WebGPU: reported, not asserted. Headless and virtual displays may only get a software adapter, or none.
  const gpu = await page.evaluate(async () => {
    if (!navigator.gpu) return { available: false, reason: 'navigator.gpu is undefined' };
    try {
      const a = await Promise.race([navigator.gpu.requestAdapter(), new Promise((_, rej) => setTimeout(() => rej(new Error('requestAdapter() did not answer in 10 s')), 10000))]);
      if (!a) return { available: false, reason: 'requestAdapter() returned null' };
      const i = a.info || {};
      return { available: true, vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description, fallback: Boolean(a.isFallbackAdapter || i.isFallbackAdapter) };
    } catch (e) {
      return { available: false, reason: String(e?.message || e) };
    }
  });
  t.diagnostic(`WebGPU: ${JSON.stringify(gpu)}`);
});

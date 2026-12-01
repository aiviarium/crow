// Manual check, not part of npm test: starts the app on the current display with a hidden window and prints the
// Ozone platform, Chromium's GPU feature status, what requestAdapter() returns, and any Vulkan or Ozone warnings
// from the log. Extra arguments go to Electron, e.g. --ozone-platform=x11.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright-core';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sparrow-electron-gpu-'));
const env = { ...process.env, SPARROW_ELECTRON_USER_DATA: path.join(tmp, 'user-data'), SPARROW_ELECTRON_HIDDEN: '1', XDG_CONFIG_HOME: path.join(tmp, 'xdg') };
delete env.SPARROW_DESKTOP_CONFIG;
const app = await electron.launch({ executablePath: require('electron'), args: [...process.argv.slice(2), root], env });
const log = [];
app.process().stderr.on('data', (d) => log.push(String(d)));
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.sparrowHost, null, { polling: 250, timeout: 30000 });
  await page.waitForTimeout(2000);
  const main = await app.evaluate(({ app: a }) => ({
    ozone: a.commandLine.getSwitchValue('ozone-platform') || '(auto)',
    features: a.commandLine.getSwitchValue('enable-features'),
    unsafeWebgpu: a.commandLine.hasSwitch('enable-unsafe-webgpu'),
    gpuSandboxOff: a.commandLine.hasSwitch('disable-gpu-sandbox'),
    gpu: a.getGPUFeatureStatus(),
  }));
  if (process.env.SKIP_ADAPTER) await page.evaluate(() => { window.__skipAdapter = true; });
  const adapter = await page.evaluate(async () => {
    if (!navigator.gpu) return 'navigator.gpu is undefined';
    if (window.__skipAdapter) return 'skipped';
    const a = await navigator.gpu.requestAdapter();
    if (!a) return null;
    return { vendor: a.info.vendor, architecture: a.info.architecture, fallback: Boolean(a.info.isFallbackAdapter) };
  });
  const platform = await page.evaluate(() => navigator.userAgentData?.platform || navigator.platform);
  console.log(JSON.stringify({ ...main, platform, adapter }, null, 2));
  await page.waitForTimeout(500);
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
const warnings = log.join('').split('\n').filter((l) => /vulkan|ozone/i.test(l));
console.log('log lines about Vulkan/Ozone:', warnings.length ? warnings : 'none');

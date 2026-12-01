// Manual check, not part of npm test: opens the window on the current display, waits for the hub UI, saves a
// screenshot and the GPU feature status, then closes. Usage: node test/visible-shot.mjs <out.png>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright-core';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = process.argv[2] || path.join(os.tmpdir(), 'sparrow-electron.png');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sparrow-electron-shot-'));
const env = { ...process.env, SPARROW_ELECTRON_USER_DATA: path.join(tmp, 'user-data'), XDG_CONFIG_HOME: path.join(tmp, 'xdg') };
delete env.SPARROW_DESKTOP_CONFIG;
const app = await electron.launch({ executablePath: require('electron'), args: [root], env });
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => {
    const r = document.getElementById('sparrow-root');
    return r && !r.querySelector('.sp-boot') && r.querySelector('.sp-ui');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: out });
  const gpu = await app.evaluate(({ app: a }) => a.getGPUFeatureStatus());
  console.log(JSON.stringify(gpu));
  console.log('screenshot:', out);
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  inlineScriptHashes,
  contentSecurityPolicy,
  startWebServer,
  ELECTRON_HOST_JS,
} = require('../build/app/web.js');

test('inlineScriptHashes computes SHA-256 hashes and contentSecurityPolicy includes them', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-web-csp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<script type="importmap">{}</script><script src="/host.js"></script><script>a()</script>',
  );

  const got = inlineScriptHashes(dir, ['index.html']);
  const want = [
    "'sha256-RBNvo1WzZ4oRRq0W9+hknpT7T8If536DEMBg9hyq/4o='",
    "'sha256-qVpDBgj7bpq5hMAcGp3AOc79J3Y1Z4HvySTwKrWDoy4='",
  ];
  assert.deepEqual(got, want);

  const csp = contentSecurityPolicy(got);
  assert.ok(csp.includes(`script-src 'self' blob: 'wasm-unsafe-eval' ${want[0]}`));
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(!csp.includes("script-src 'unsafe-inline'"));
});

test('startWebServer serves static files, /host.js, CSP headers, rejects traversal, and recomputes hashes in live mode', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-web-srv-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><script src="/host.js"></script><script>boot1()</script>',
  );
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'app.js'), 'console.log("ok");');

  const srv = await startWebServer({ webDir: dir, live: true });
  t.after(() => srv.close());

  assert.match(srv.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);

  const pageRes = await fetch(srv.url);
  assert.equal(pageRes.status, 200);
  const csp1 = pageRes.headers.get('content-security-policy') || '';
  assert.ok(csp1.includes("default-src 'none'"));
  assert.equal(pageRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(pageRes.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(pageRes.headers.get('referrer-policy'), 'no-referrer');
  assert.ok((await pageRes.text()).includes('src="/host.js"'));

  const hostRes = await fetch(`${srv.url}host.js`);
  assert.equal(hostRes.status, 200);
  assert.match(hostRes.headers.get('content-type') || '', /text\/javascript/);
  const hostBody = await hostRes.text();
  assert.equal(hostBody, ELECTRON_HOST_JS);
  assert.ok(hostBody.includes('sparrowElectron'));

  const jsRes = await fetch(`${srv.url}sub/app.js`);
  assert.equal(jsRes.status, 200);
  assert.match(jsRes.headers.get('content-type') || '', /text\/javascript/);

  const postRes = await fetch(srv.url, { method: 'POST' });
  assert.equal(postRes.status, 405);

  const travRes = await fetch(`${srv.url}../package.json`);
  assert.ok(travRes.status === 403 || travRes.status === 404);

  // In live mode, changing index.html updates the CSP hash on the next request.
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><script src="/host.js"></script><script>boot2()</script>',
  );
  const pageRes2 = await fetch(srv.url);
  const csp2 = pageRes2.headers.get('content-security-policy') || '';
  assert.notEqual(csp2, csp1);
});

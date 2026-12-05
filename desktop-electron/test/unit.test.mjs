// Unit tests for the main process's helpers that need no window: sparrow:// registration and auto-update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { registerProtocol, appImageEntry } = require('../build/app/protocol.js');
const { canUpdate, startUpdates } = require('../build/app/updates.js');

const fakeApp = (over = {}) => ({
  isPackaged: true,
  calls: [],
  isDefaultProtocolClient() { return false; },
  setAsDefaultProtocolClient(s) { this.calls.push(s); return true; },
  ...over,
});

test('a development run registers nothing', () => {
  const app = fakeApp({ isPackaged: false });
  const execFile = () => assert.fail('ran a command');
  assert.match(registerProtocol({ app, fs, path, execFile, env: {}, platform: 'linux', home: '/nowhere' }), /development/);
  assert.deepEqual(app.calls, []);
});

test('Windows and macOS use setAsDefaultProtocolClient', () => {
  for (const platform of ['win32', 'darwin']) {
    const app = fakeApp();
    assert.equal(registerProtocol({ app, fs, path, execFile: () => {}, env: {}, platform, home: '' }), 'registered');
    assert.deepEqual(app.calls, ['sparrow']);
    const already = fakeApp({ isDefaultProtocolClient: () => true });
    assert.equal(registerProtocol({ app: already, fs, path, execFile: () => {}, env: {}, platform, home: '' }), 'already the handler');
  }
});

test('deb and rpm make the installed desktop entry the default', () => {
  const ran = [];
  const did = registerProtocol({ app: fakeApp(), fs, path, execFile: (cmd, args) => ran.push([cmd, ...args]), env: {}, platform: 'linux', home: '/h' });
  assert.equal(did, 'registered crow-desktop-electron.desktop');
  assert.deepEqual(ran, [['xdg-mime', 'default', 'crow-desktop-electron.desktop', 'x-scheme-handler/sparrow']]);
});

test('an AppImage writes its own desktop entry, once per location', (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sparrow-proto-'));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const ran = [];
  const execFile = (cmd, args) => ran.push(cmd);
  const env = { APPIMAGE: '/opt/apps/Crow "x".AppImage', XDG_DATA_HOME: data };
  registerProtocol({ app: fakeApp(), fs, path, execFile, env, platform: 'linux', home: '/h' });
  const entry = fs.readFileSync(path.join(data, 'applications', 'crow-desktop-electron-appimage.desktop'), 'utf8');
  assert.equal(entry, appImageEntry(env.APPIMAGE));
  assert.match(entry, /^Exec="\/opt\/apps\/Crow \\"x\\"\.AppImage" %U$/m);
  assert.match(entry, /^MimeType=x-scheme-handler\/sparrow;$/m);
  assert.deepEqual(ran, ['update-desktop-database', 'xdg-mime']);
  ran.length = 0;
  registerProtocol({ app: fakeApp(), fs, path, execFile, env, platform: 'linux', home: '/h' });
  assert.deepEqual(ran, ['xdg-mime'], 'an unchanged entry is not rewritten');
});

test('only builds that can replace themselves update', () => {
  const app = fakeApp();
  assert.equal(canUpdate({ app, env: {}, platform: 'win32' }), true);
  assert.equal(canUpdate({ app, env: { APPIMAGE: '/a' }, platform: 'linux' }), true);
  assert.equal(canUpdate({ app, env: {}, platform: 'linux' }), false, 'deb and rpm update through the package manager');
  assert.equal(canUpdate({ app, env: {}, platform: 'darwin' }), false, 'unsigned macOS builds cannot install updates');
  assert.equal(canUpdate({ app: fakeApp({ isPackaged: false }), env: {}, platform: 'win32' }), false);
});

test('the updater checks at start and installs on quit, and the setting turns it off', () => {
  const checks = [];
  const updater = { on() {}, checkForUpdates: async () => { checks.push(1); } };
  const quiet = { warn() {}, info() {} };
  assert.equal(startUpdates({ app: fakeApp(), env: {}, platform: 'win32', enabled: false, load: () => updater, log: quiet }), null);
  const u = startUpdates({ app: fakeApp(), env: {}, platform: 'win32', enabled: true, load: () => updater, log: quiet });
  u.stop();
  assert.equal(checks.length, 1);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(updater.autoDownload, false, 'a download waits for the release check');
  assert.equal(startUpdates({ app: fakeApp(), env: {}, platform: 'win32', enabled: true, load: () => { throw new Error('missing'); }, log: quiet }), null);
});

// An updater that keeps its handlers, and counts downloads; fire() runs a handler and what it started.
const releaseUpdater = () => {
  const handlers = {};
  const u = {
    downloads: 0,
    on(ev, fn) { handlers[ev] = fn; },
    checkForUpdates: async () => {},
    downloadUpdate: async () => { u.downloads++; },
    fire: (ev, info) => handlers[ev](info),
  };
  return u;
};
const flush = () => new Promise((r) => setImmediate(r));

test('an update downloads once its SHA256SUMS passes the signature check', async () => {
  const warnings = [];
  const log = { warn: (...a) => warnings.push(a.join(' ')), info() {} };
  const files = { 'SHA256SUMS': 'abc  crow.AppImage\n', 'SHA256SUMS.sig': 'SIG\n' };
  const fetchFile = async (url) => files[url.split('/').pop()] ?? null;
  const start = (updater, checker) => {
    const u = startUpdates({ app: fakeApp(), env: {}, platform: 'win32', enabled: true, load: () => updater, log, checker: () => checker, fetchFile });
    u.stop();
  };
  const seen = [];
  const ok = { checkRelease: async (sums, sig) => { seen.push([sums, sig]); return { signed: true }; } };

  let updater = releaseUpdater();
  start(updater, ok);
  updater.fire('update-available', { version: '1.2.0' });
  await flush();
  assert.equal(updater.downloads, 1);
  assert.deepEqual(seen, [['abc  crow.AppImage\n', 'SIG\n']]);
  assert.deepEqual(warnings, []);

  updater = releaseUpdater();
  start(updater, { checkRelease: async () => { throw new Error('bad release signature'); } });
  updater.fire('update-available', { version: '1.2.0' });
  await flush();
  assert.equal(updater.downloads, 0, 'a bad signature blocks the update');
  assert.match(warnings.at(-1), /1\.2\.0 refused: bad release signature/);

  delete files['SHA256SUMS.sig'];
  updater = releaseUpdater();
  start(updater, { checkRelease: async (_s, sig) => ({ signed: false, warning: sig === null ? 'the release has no SHA256SUMS.sig' : '' }) });
  updater.fire('update-available', { version: '1.2.0' });
  await flush();
  assert.equal(updater.downloads, 1, 'a missing signature warns and goes on');
  assert.match(warnings.at(-1), /has no SHA256SUMS\.sig/);

  updater = releaseUpdater();
  start(updater, null);
  updater.fire('update-available', { version: '1.2.0' });
  await flush();
  assert.equal(updater.downloads, 1, 'without the sidecar the update is not checked');
  assert.match(warnings.at(-1), /not checked/);
});

test('a download that is not the file SHA256SUMS names is not installed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-update-'));
  try {
    const file = path.join(dir, 'crow.AppImage');
    fs.writeFileSync(file, 'the update');
    const sha = (b) => require('node:crypto').createHash('sha256').update(b).digest('hex');
    for (const [sum, installs] of [[sha('the update'), true], [sha('another file'), false]]) {
      const updater = releaseUpdater();
      const u = startUpdates({
        app: fakeApp(), env: {}, platform: 'win32', enabled: true, load: () => updater, log: { warn() {}, info() {} },
        checker: () => ({ checkRelease: async () => ({ signed: true }) }),
        fetchFile: async (url) => (url.endsWith('.sig') ? 'SIG' : `${sum}  crow.AppImage\n`),
      });
      u.stop();
      updater.fire('update-available', { version: '1.2.0' });
      await flush();
      await updater.fire('update-downloaded', { version: '1.2.0', downloadedFile: file });
      assert.equal(updater.autoInstallOnAppQuit, installs);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const { createSpelling } = require('../build/app/spelling.js');

const spellSession = (over = {}) => ({
  available: ['en-US', 'en-GB', 'de', 'fr'],
  system: ['en-US'],
  log: [],
  words: [],
  get availableSpellCheckerLanguages() { return this.available; },
  getSpellCheckerLanguages() { return this.system; },
  setSpellCheckerLanguages(l) { this.log.push(['languages', l]); },
  setSpellCheckerEnabled(e) { this.log.push(['enabled', e]); },
  addWordToSpellCheckerDictionary(w) { this.words.push(w); return true; },
  ...over,
});

test('spelling follows the system until languages are chosen, and applies what was kept', () => {
  const session = spellSession();
  const kept = [];
  const sp = createSpelling({ session, save: (s) => kept.push(s) });
  assert.deepEqual(sp.state(), { enabled: true, languages: ['en-US'], custom: false, system: ['en-US'], available: session.available });
  sp.apply();
  assert.deepEqual(session.log, [['enabled', true], ['languages', ['en-US']]]);
  const s = sp.set({ languages: ['de', 'fr'] });
  assert.deepEqual([s.languages, s.custom], [['de', 'fr'], true]);
  assert.deepEqual(kept.at(-1), { enabled: true, languages: ['de', 'fr'] });
  assert.deepEqual(session.log.at(-1), ['languages', ['de', 'fr']]);
  const back = sp.set({ languages: [] });
  assert.deepEqual([back.languages, back.custom], [['en-US'], false]);
  assert.deepEqual(kept.at(-1), { enabled: true, languages: null });
});

test('spelling starts from what was kept, and switches off', () => {
  const session = spellSession();
  const kept = [];
  const sp = createSpelling({ session, saved: { enabled: false, languages: ['fr', 'xx-XX'] }, save: (s) => kept.push(s) });
  sp.apply();
  assert.deepEqual(session.log, [['enabled', false], ['languages', ['fr']]]);
  assert.equal(sp.set({ enabled: true }).enabled, true);
  assert.deepEqual(kept.at(-1), { enabled: true, languages: ['fr'] });
});

test('spelling drops what it cannot check, and leaves a system that checks itself alone', () => {
  const session = spellSession();
  const sp = createSpelling({ session, save: () => {} });
  assert.deepEqual(sp.set({ languages: ['xx', 7, 'de', 'de'] }).languages, ['de']);
  assert.deepEqual(sp.set({ languages: ['xx'] }).custom, false);
  assert.equal(sp.set({ enabled: 'no', languages: 'de' }).enabled, true);
  assert.equal(sp.set(null).enabled, true);
  assert.equal(sp.set({ languages: ['en-US', 'en-GB', 'de', 'fr', 'en-US'] }).languages.length, 4);
  const mac = spellSession({ available: [], system: [] });
  createSpelling({ session: mac, save: () => {} }).apply();
  assert.deepEqual(mac.log, [['enabled', true]]);
});

test('spelling keeps only a sane word in the dictionary', () => {
  const session = spellSession();
  const sp = createSpelling({ session, save: () => {} });
  assert.equal(sp.add('Aiviarium'), true);
  for (const bad of ['', '  ', 'two words', 'x'.repeat(101), 4, null]) assert.equal(sp.add(bad), false);
  assert.deepEqual(session.words, ['Aiviarium']);
});

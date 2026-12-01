// Unit tests for the main process's helpers that need no window: sparrow:// registration and auto-update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { registerProtocol, appImageEntry } = require('../lib/protocol.js');
const { canUpdate, startUpdates } = require('../lib/updates.js');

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
  assert.equal(did, 'registered sparrow-desktop-electron.desktop');
  assert.deepEqual(ran, [['xdg-mime', 'default', 'sparrow-desktop-electron.desktop', 'x-scheme-handler/sparrow']]);
});

test('an AppImage writes its own desktop entry, once per location', (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sparrow-proto-'));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const ran = [];
  const execFile = (cmd, args) => ran.push(cmd);
  const env = { APPIMAGE: '/opt/apps/Sparrow "x".AppImage', XDG_DATA_HOME: data };
  registerProtocol({ app: fakeApp(), fs, path, execFile, env, platform: 'linux', home: '/h' });
  const entry = fs.readFileSync(path.join(data, 'applications', 'sparrow-desktop-electron-appimage.desktop'), 'utf8');
  assert.equal(entry, appImageEntry(env.APPIMAGE));
  assert.match(entry, /^Exec="\/opt\/apps\/Sparrow \\"x\\"\.AppImage" %U$/m);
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
  assert.equal(startUpdates({ app: fakeApp(), env: {}, platform: 'win32', enabled: true, load: () => { throw new Error('missing'); }, log: quiet }), null);
});

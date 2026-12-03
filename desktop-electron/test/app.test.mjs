import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseConnectURI, formatConnectURI } = require('../build/app/connect-uri.js');
const { keyID } = require('../build/app/trust.js');
const { DesktopApp } = require('../build/app/app.js');

const KEY_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function makeApp(t, flags = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'config.json');
  const app = new DesktopApp({ configPath, ...flags });
  app.prepareConfig();
  const events = [];
  let reloaded = 0;
  let shown = 0;
  const opened = [];
  app.setShell({
    openURL: (u) => opened.push(u),
    emit: (name, data) => events.push({ name, data }),
    reloadApp: () => {
      reloaded++;
    },
    showWindow: () => {
      shown++;
    },
  });
  return { app, dir, configPath, events, opened, getReloaded: () => reloaded, getShown: () => shown };
}

test('parseConnectURI and formatConnectURI handle valid, legacy peer, and invalid URIs', () => {
  const parsed = parseConnectURI(
    `sparrow://connect?url=https%3A%2F%2Fhub.example.com%2F&rk=${KEY_A.toUpperCase()}&rk=${KEY_B}&name=Prod&auth=oidc&tok=t1`,
  );
  assert.deepEqual(parsed, {
    kind: 'connect',
    url: 'https://hub.example.com',
    name: 'Prod',
    rootKeys: [KEY_A, KEY_B],
    auth: 'oidc',
    token: 't1',
  });

  const formatted = formatConnectURI(parsed);
  const reparsed = parseConnectURI(formatted);
  assert.deepEqual(reparsed, parsed);

  assert.throws(() => parseConnectURI('https://hub.example.com'), /start with sparrow:\/\//);
  assert.throws(() => parseConnectURI('sparrow://connect?url=ftp://bad'), /http:\/\/ or https:\/\//);
  assert.throws(() => parseConnectURI('sparrow://connect?url=https://h&rk=abc'), /64 hex chars/);
  assert.throws(() => parseConnectURI('sparrow://peer?url=wss://x'), /no longer used/);
  assert.throws(() => parseConnectURI('sparrow://other?url=https://x'), /unknown sparrow:\/\/ target/);
});

test('link trust is scoped to the hub and checks keyID', (t) => {
  const { app, configPath } = makeApp(t);

  let cfg = app.SaveRemote('Prod', 'https://hub.example.com', 'tok', KEY_A);
  assert.equal(cfg.rootKeys.length, 0);
  assert.equal(cfg.scopedKeys.length, 1);
  assert.equal(cfg.scopedKeys[0].prefix, '');
  assert.equal(cfg.scopedKeys[0].keys[0], KEY_A);

  // Signing in again without a key keeps the trust.
  cfg = app.SaveRemote('Prod', 'https://hub.example.com', 'tok2', '');
  assert.equal(cfg.scopedKeys.length, 1);

  // On the local hub, a direct hub's keys do not apply.
  cfg = app.ClearRemote();
  assert.equal(cfg.scopedKeys.length, 0);

  // Invalid key rejected.
  assert.throws(() => app.SaveRemote('x', 'https://x.example', '', 'abc'), /64 hex characters/);

  // TrustHubKeys checks keyID.
  app.SaveRemote('Prod', 'https://hub.example.com', 'tok', '');
  const id = 'direct:https://hub.example.com';
  assert.throws(() => app.TrustHubKeys(id, KEY_B, keyID(KEY_A)), /does not sign/);
  cfg = app.TrustHubKeys(id, KEY_A, keyID(KEY_A));
  assert.equal(cfg.scopedKeys.length, 1);
  assert.equal(cfg.scopedKeys[0].keys[0], KEY_A);
  assert.equal(cfg.rootKeys.length, 0);

  // Empty profileId adds to global settings rootKeys.
  cfg = app.TrustHubKeys('', KEY_B, '');
  assert.equal(cfg.rootKeys.length, 1);
  assert.equal(cfg.rootKeys[0], KEY_B);

  assert.throws(() => app.TrustHubKeys('nope', KEY_A, ''), /not found/);
  assert.ok(fs.existsSync(configPath));
});

test('changed publisher drops old trust and emits sparrow:trust', async (t) => {
  let advKeys = [KEY_A];
  const srv = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        modes: ['bearer'],
        modules: { publisher: 'Acme', keys: advKeys },
      }),
    );
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const hubURL = `http://127.0.0.1:${srv.address().port}`;

  const { app, events } = makeApp(t);
  app.SaveRemote('Acme', hubURL, 'tok', KEY_A);

  await app.checkPublishers();
  let cfg = app.HubConfig();
  assert.equal(cfg.scopedKeys.length, 1);
  assert.equal(cfg.savedProfiles[0].publisher, 'Acme');
  assert.equal(events.length, 0);

  advKeys = [KEY_B];
  await app.checkPublishers();
  cfg = app.HubConfig();
  const p = cfg.savedProfiles[0];
  assert.equal(p.rootKeys, undefined);
  assert.deepEqual(p.pendingKeys, [KEY_B]);
  assert.equal(cfg.scopedKeys.length, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].name, 'sparrow:trust');
  assert.deepEqual(events[0].data.keys, [KEY_B]);

  // Accepting the new key trusts it and clears pendingKeys.
  cfg = app.TrustHubKeys(p.id, KEY_B, '');
  assert.equal(cfg.savedProfiles[0].pendingKeys, undefined);
  assert.equal(cfg.scopedKeys.length, 1);
  assert.equal(cfg.scopedKeys[0].keys[0], KEY_B);
});

test('PendingConnectURI is taken once and openLink validates, emits, and shows window', (t) => {
  const uri = 'sparrow://connect?url=https%3A%2F%2Fhub.example.com';
  const { app, events, getShown } = makeApp(t, { connectUri: uri });
  assert.equal(app.PendingConnectURI(), uri);
  assert.equal(app.PendingConnectURI(), '');

  app.openLink('sparrow://invalid');
  assert.equal(events.length, 0);
  assert.equal(getShown(), 0);

  app.openLink(uri);
  assert.equal(events.length, 1);
  assert.equal(events[0].name, 'sparrow:link');
  assert.equal(events[0].data, uri);
  assert.equal(getShown(), 1);
  assert.equal(app.PendingConnectURI(), uri);
});

test('CancelOIDCLogin and ReopenOIDCLogin without sign-in', (t) => {
  const { app } = makeApp(t);
  app.CancelOIDCLogin();
  assert.throws(() => app.ReopenOIDCLogin(), /no sign-in is waiting/);
});

test('SignOut keeps hub, clears tokens, removes oidc-tokens.json, and marks signedOut', async (t) => {
  const { app, dir } = makeApp(t);
  app.SaveRemote('Prod', 'https://hub.example.com/', 'tok', '');
  const tokensFile = path.join(dir, 'oidc-tokens.json');
  fs.writeFileSync(tokensFile, '{}', { mode: 0o600 });

  const cfg = await app.SignOut('');
  assert.equal(cfg.remote, undefined);
  assert.equal(cfg.activeProfileId, undefined);
  assert.equal(cfg.savedProfiles.length, 1);
  assert.equal(cfg.savedProfiles[0].token, undefined);
  assert.equal(fs.existsSync(tokensFile), false);

  await assert.rejects(() => app.SignOut('direct:https://nope.example'), /not found/);

  const delCfg = await app.DeleteProfile('direct:https://hub.example.com');
  assert.equal(delCfg.remote, undefined);
  assert.equal(delCfg.savedProfiles.length, 0);
});

test('routes, recovery mode, and EscapeHotkey', (t) => {
  const { app, getReloaded } = makeApp(t, { shippedRoutes: 'direct', recovery: true });
  assert.deepEqual(app.HubConfig().routes, ['direct']);
  assert.equal(app.HubConfig().recovery, true);
  app.LeaveRecovery();
  assert.equal(app.HubConfig().recovery, undefined);
  assert.equal(getReloaded(), 1);

  const fallback = new DesktopApp({ shippedRoutes: 'bogus' });
  assert.deepEqual(fallback.HubConfig().routes, ['direct']);

  app.EscapeHotkey();
  assert.equal(app.HubConfig().recovery, true);
  assert.equal(getReloaded(), 2);
});

test('UpdateSettings validation and RenameProfile', (t) => {
  const { app } = makeApp(t);
  const key = '8A88E3DD7409F195FD52DB2D3CBA5D72CA6709BF1D94121BF3748801B40F6F5C';
  let cfg = app.UpdateSettings({
    oidcBrowser: 'local',
    oidcCallbackPort: 8765,
    rootKeys: [key, ' ', key.toLowerCase()],
  });
  assert.equal(cfg.oidcBrowser, 'local');
  assert.equal(cfg.oidcCallbackPort, 8765);
  assert.deepEqual(cfg.rootKeys, [key.toLowerCase()]);

  for (const bad of [
    { oidcBrowser: 'chrome', oidcCallbackPort: 0, rootKeys: [] },
    { oidcBrowser: 'system', oidcCallbackPort: 80, rootKeys: [] },
    { oidcBrowser: 'system', oidcCallbackPort: 0, rootKeys: ['abc'] },
  ]) {
    assert.throws(() => app.UpdateSettings(bad));
  }

  app.SaveRemote('Prod', 'https://hub.example.com', 'tok', '');
  cfg = app.RenameProfile('direct:https://hub.example.com', '  Production ');
  assert.equal(cfg.savedProfiles[0].name, 'Production');
  assert.equal(cfg.remote.name, 'Production');
  assert.throws(() => app.RenameProfile('direct:https://hub.example.com', ''), /name is required/);
});

test('AddUserLink, userLinkStates, handleTokenRequest, and SignOut stops link', async (t) => {
  const { app, events } = makeApp(t);
  const added = [];
  const removed = [];
  const fakeSidecar = {
    async init() {
      throw new Error('unused');
    },
    async addUserLink(linkId, baseUrl) {
      added.push({ linkId, baseUrl });
    },
    async removeUserLink(linkId) {
      removed.push(linkId);
    },
    async reauthorizeUserLink() {},
    async removePeer() {},
  };

  // Without a local hub running, AddUserLink persists the profile and fails.
  await assert.rejects(
    () => app.AddUserLink('Acme', 'https://hub.example.com', 'at', KEY_A),
    /local hub is not running/,
  );
  let cfg = app.HubConfig();
  assert.equal(cfg.savedProfiles.length, 1);
  const linkId = cfg.savedProfiles[0].linkId;
  assert.ok(linkId);
  assert.equal(cfg.scopedKeys[0].prefix, `${linkId}/`);

  // With sidecar + local hub ready, AddUserLink registers the link and handles token requests & state events.
  app.setLocalHubInfo({
    baseUrl: 'http://127.0.0.1:1234',
    webtransport: 'https://127.0.0.1:1235/sparrow/wt',
    websocket: 'ws://127.0.0.1:1234/sparrow/ws',
    certHash: '00'.repeat(32),
    token: 'local-tok',
    rootKeys: [],
    principal: 'user:local',
  });
  app.setSidecar(fakeSidecar);

  cfg = await app.AddUserLink('Acme', 'https://hub.example.com', 'at-2', '');
  assert.equal(added.length, 1);
  assert.equal(added[0].linkId, linkId);
  assert.equal(await app.handleTokenRequest(linkId, false), 'at-2');

  app.onUserLinkState({ linkId, state: 'connected', transport: 'WebTransport' });
  assert.equal(app.UserLinkState(`user:https://hub.example.com`), 'connected');
  assert.equal(app.UserLinkStates().length, 1);
  assert.equal(events.at(-1).name, 'sparrow:userlink');

  await app.SignOut(`user:https://hub.example.com`);
  assert.deepEqual(removed, [linkId]);
  assert.equal(app.UserLinkStates().length, 0);
  await assert.rejects(() => app.handleTokenRequest(linkId, false), /signed out/);
});

test('AddUserLink at the address a hub moved to replaces the old link and keeps its trust', async (t) => {
  const { app } = makeApp(t);
  const added = [];
  const removed = [];
  app.setLocalHubInfo({
    baseUrl: 'http://127.0.0.1:1234',
    webtransport: 'https://127.0.0.1:1235/sparrow/wt',
    websocket: 'ws://127.0.0.1:1234/sparrow/ws',
    certHash: '00'.repeat(32),
    token: 'local-tok',
    rootKeys: [],
    principal: 'user:local',
  });
  app.setSidecar({
    async init() {
      throw new Error('unused');
    },
    async addUserLink(linkId, baseUrl) {
      added.push({ linkId, baseUrl });
    },
    async removeUserLink(linkId) {
      removed.push(linkId);
    },
    async reauthorizeUserLink() {},
    async removePeer() {},
  });
  let cfg = await app.AddUserLink('Acme', 'https://hub.example.com', 'at', KEY_A);
  const oldLink = cfg.savedProfiles[0].linkId;
  cfg = await app.AddUserLink('Acme', 'https://hub.example.com:7443', 'at-2', '', 'https://hub.example.com');
  assert.deepEqual(cfg.savedProfiles.map((p) => p.id), ['user:https://hub.example.com:7443']);
  assert.deepEqual(cfg.savedProfiles[0].rootKeys, [KEY_A]);
  assert.deepEqual(removed, [oldLink]);
  assert.equal(added.at(-1).baseUrl, 'https://hub.example.com:7443');
});

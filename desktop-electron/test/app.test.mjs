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
const { Sidecar } = require('../build/app/sidecar.js');
const { SignedOutError } = require('../build/app/oidc.js');

const KEY_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function makeApp(t, flags = {}, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'config.json');
  const app = new DesktopApp({ configPath, ...flags }, opts);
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

test('SignOut keeps hub, clears tokens, and marks signedOut', async (t) => {
  const { app } = makeApp(t);
  app.SaveRemote('Prod', 'https://hub.example.com/', 'tok', '');

  const cfg = await app.SignOut('');
  assert.equal(cfg.remote, undefined);
  assert.equal(cfg.activeProfileId, undefined);
  assert.equal(cfg.savedProfiles.length, 1);
  assert.equal(cfg.savedProfiles[0].token, undefined);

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

// ----- Sign-in tokens: keying, sealing, forced renewal, deep links, failures -----

// A fake identity provider: discovery, an authorize step that sends the browser straight back, and a token endpoint.
async function fakeIdP(t, { fail = false } = {}) {
  const seen = { refreshGrants: [] };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/.well-known/openid-configuration') {
      const origin = `http://127.0.0.1:${srv.address().port}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token` }));
    } else if (u.pathname === '/authorize') {
      const back = new URL(u.searchParams.get('redirect_uri'));
      if (fail) back.searchParams.set('error', 'access_denied');
      else back.searchParams.set('code', 'code-1');
      back.searchParams.set('state', u.searchParams.get('state'));
      res.writeHead(302, { Location: back.toString() });
      res.end();
    } else if (u.pathname === '/token') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      if (form.get('grant_type') === 'refresh_token') seen.refreshGrants.push(form.get('refresh_token'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          form.get('grant_type') === 'refresh_token'
            ? { access_token: 'access-renewed', refresh_token: 'refresh-2', expires_in: 3600 }
            : { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 },
        ),
      );
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  return { issuer: `http://127.0.0.1:${srv.address().port}`, seen };
}

// hubFetch answers a hub's /sparrow/auth as an OIDC hub, as one that redirected from `asked` to `landed` when given.
function hubFetch(issuer, { asked = '', landed = '' } = {}) {
  return async (url, init) => {
    if (String(url).endsWith('/sparrow/auth')) {
      const redirected = asked !== '' && String(url) === `${asked}/sparrow/auth`;
      return {
        ok: true,
        status: 200,
        redirected,
        url: redirected ? `${landed}/sparrow/auth` : String(url),
        json: async () => ({ modes: ['oidc'], oidc: { issuer, clientId: 'crow' } }),
      };
    }
    return globalThis.fetch(url, init);
  };
}

// followAuth plays the browser: the identity provider sends it to the callback, which answers.
async function followAuth(authUrl) {
  const r1 = await fetch(authUrl, { redirect: 'manual' });
  return fetch(r1.headers.get('location'), { redirect: 'manual' });
}

// onDisk reads the config file back with every sealed value opened, as the app holds it.
function onDisk(configPath) {
  const open = (v) =>
    typeof v === 'string' && v.startsWith('safe:v1:')
      ? fakeBox.open(v)
      : Array.isArray(v)
        ? v.map(open)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x)]))
          : v;
  return open(JSON.parse(fs.readFileSync(configPath, 'utf8')));
}

// fakeBox seals as base64, which is enough to tell sealed from plain.
const fakeBox = {
  seal: (plain) => 'safe:v1:' + Buffer.from(plain).toString('base64'),
  open: (sealed) => Buffer.from(sealed.slice('safe:v1:'.length), 'base64').toString('utf8'),
};

test('a sign-in through a redirect is kept under the hub address it redirected to', async (t) => {
  const idp = await fakeIdP(t);
  const asked = 'https://hub.example.com';
  const landed = 'https://hub.example.com:8443';
  const { app, configPath } = makeApp(t, {}, { fetch: hubFetch(idp.issuer, { asked, landed }), secrets: fakeBox });
  app.setShell({ openURL: (u) => void followAuth(u), emit() {}, reloadApp() {}, showWindow() {} });

  const res = await app.StartOIDCLogin(asked, 'system');
  assert.equal(res.tokens.accessToken, 'access-1');
  // The page saves the hub under the address its discovery named, and may ask for the sign-in under either one.
  const cfg = app.SaveRemote('Hub', landed, res.tokens.accessToken, '');
  assert.ok(cfg.savedProfiles.some((p) => p.id === `direct:${landed}`));
  const prof = onDisk(configPath).savedProfiles.find((p) => p.id === `direct:${landed}`);
  assert.equal(prof.refreshToken, 'refresh-1');
  assert.equal(prof.issuer, idp.issuer);
  assert.equal(prof.clientId, 'crow');
  assert.ok(app.ConsumeOIDCToken(asked), 'the sign-in is found under the address it was asked at');
  assert.equal(app.ConsumeOIDCToken(landed), null, 'and is handed over once');
});

test('tokens and credentials are sealed in the config file, and read back', async (t) => {
  const { app, configPath } = makeApp(t, {}, { secrets: fakeBox });
  app.SaveRemote('Hub', 'https://hub.example.com', 'access-secret', '');
  const text = fs.readFileSync(configPath, 'utf8');
  assert.ok(!text.includes('access-secret'), 'no token in the clear on disk');
  assert.ok(text.includes('safe:v1:'));
  assert.equal(JSON.parse(text).remote.token, fakeBox.seal('access-secret'));

  const again = new DesktopApp({ configPath }, { secrets: fakeBox });
  again.prepareConfig();
  assert.equal(again.HubConfig().remote.token, 'access-secret');
  assert.equal(again.HubConfig().savedProfiles[0].token, 'access-secret');
});

test('a config written before sealing is sealed on start, and a sealed token the keychain cannot open is dropped', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      savedProfiles: [
        { id: 'direct:https://a.example', name: 'A', kind: 'direct', baseUrl: 'https://a.example', token: 't-a', refreshToken: 'r-a' },
        { id: 'direct:https://b.example', name: 'B', kind: 'direct', baseUrl: 'https://b.example', token: 'safe:v1:' + Buffer.from('gone').toString('base64') },
      ],
    }),
  );
  const brokenBox = { seal: fakeBox.seal, open: (s) => (s.includes('Z29uZQ') ? (() => { throw new Error('cannot decrypt'); })() : fakeBox.open(s)) };
  const app = new DesktopApp({ configPath }, { secrets: brokenBox });
  app.prepareConfig();
  assert.equal(app.HubConfig().savedProfiles[0].token, 't-a');
  const text = fs.readFileSync(configPath, 'utf8');
  assert.ok(!text.includes('r-a') && !text.includes('"t-a"'), 'the old plaintext is gone from the file');
  const [a, b] = onDisk(configPath).savedProfiles;
  assert.equal(a.token, 't-a');
  assert.equal(a.refreshToken, 'r-a');
  assert.equal(b.token, undefined);
});

test('sealed sign-ins survive a start and a save without a keychain, and open once it is back', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'config.json');
  const sealed = { token: fakeBox.seal('tok-b'), refreshToken: fakeBox.seal('ref-b') };
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      remote: { name: 'B', baseUrl: 'https://b.example', token: fakeBox.seal('tok-b') },
      savedProfiles: [{ id: 'direct:https://b.example', name: 'B', kind: 'direct', baseUrl: 'https://b.example', ...sealed }],
    }),
  );
  const locked = new DesktopApp({ configPath }, { secrets: null });
  locked.prepareConfig();
  assert.equal(locked.keychainLocked(), 3);
  assert.equal(locked.HubConfig().savedProfiles[0].token, undefined, 'a sealed value is not used as a token');
  locked.SaveRemote('Other', 'https://c.example', 'tok-c', '');
  const [b] = JSON.parse(fs.readFileSync(configPath, 'utf8')).savedProfiles.filter((p) => p.baseUrl === 'https://b.example');
  assert.equal(b.token, sealed.token);
  assert.equal(b.refreshToken, sealed.refreshToken);

  const back = new DesktopApp({ configPath }, { secrets: fakeBox });
  back.prepareConfig();
  const opened = back.HubConfig().savedProfiles.find((p) => p.baseUrl === 'https://b.example');
  assert.equal(opened.token, 'tok-b');
  back.SaveRemote('Again', 'https://d.example', 'tok-d', '');
  const kept = onDisk(configPath).savedProfiles.find((p) => p.baseUrl === 'https://b.example');
  assert.equal(kept.refreshToken, 'ref-b', 'opened, and written back sealed');
});

test('without a keychain the config stays readable to its owner only', (t) => {
  const { app, configPath } = makeApp(t);
  app.SaveRemote('Hub', 'https://hub.example.com', 'tok-plain', '');
  assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
  assert.ok(fs.readFileSync(configPath, 'utf8').includes('tok-plain'));
});

test('the old plaintext oidc-tokens.json is removed at start', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const legacy = path.join(dir, 'oidc-tokens.json');
  fs.writeFileSync(legacy, '{"refreshToken":"old"}', { mode: 0o600 });
  new DesktopApp({ configPath: path.join(dir, 'config.json') }).prepareConfig();
  assert.equal(fs.existsSync(legacy), false);
});

test('AccessToken renews a token that has not expired only when forced', async (t) => {
  const idp = await fakeIdP(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-app-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'config.json');
  const base = 'https://hub.example.com';
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      savedProfiles: [
        {
          id: `direct:${base}`,
          name: 'Hub',
          kind: 'direct',
          baseUrl: base,
          token: 'access-old',
          refreshToken: 'refresh-1',
          issuer: idp.issuer,
          clientId: 'crow',
          tokenExpiry: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    }),
  );
  const app = new DesktopApp({ configPath }, { secrets: fakeBox });
  app.prepareConfig();
  assert.equal(await app.AccessToken(base), 'access-old');
  assert.equal(await app.AccessToken(base, false), 'access-old');
  assert.deepEqual(idp.seen.refreshGrants, []);
  assert.equal(await app.AccessToken(base, true), 'access-renewed');
  assert.deepEqual(idp.seen.refreshGrants, ['refresh-1']);
  assert.equal(await app.AccessToken(base), 'access-renewed', 'the renewed token is the one kept');
  assert.ok(!fs.readFileSync(configPath, 'utf8').includes('refresh-2'), 'and is saved sealed');
});

test('a sparrow:// link is handed over once, whether it came on the command line or while running', (t) => {
  const link = `sparrow://connect?url=${encodeURIComponent('https://hub.example.com')}`;
  const first = makeApp(t, { connectUri: link });
  assert.equal(first.app.PendingConnectURI(), link);
  assert.equal(first.app.PendingConnectURI(), '', 'a reload does not run it again');

  const { app, events, getShown } = makeApp(t);
  app.openLink(link);
  assert.equal(events.at(-1).name, 'sparrow:link');
  assert.equal(getShown(), 1);
  assert.equal(app.PendingConnectURI(), link);
  assert.equal(app.PendingConnectURI(), '');
  app.openLink('https://not-a-sparrow-link.example');
  assert.equal(app.PendingConnectURI(), '', 'a link that is not valid is not kept');
});

test('a failed sign-in in the app window stays on its error page, a good one reloads the app', async (t) => {
  const back = 'http://127.0.0.1:5999/';
  for (const fail of [true, false]) {
    const idp = await fakeIdP(t, { fail });
    const { app, getReloaded } = makeApp(t, {}, { fetch: hubFetch(idp.issuer) });
    const res = await app.StartOIDCLogin('https://hub.example.com', 'local', back);
    assert.equal(res.pending, true);
    const done = app.WaitOIDCLogin().then(
      () => null,
      (e) => e,
    );
    const page = await followAuth(res.authUrl);
    const err = await done;
    await new Promise((r) => setTimeout(r, 200));
    if (fail) {
      assert.equal(page.status, 400);
      const html = await page.text();
      assert.match(html, /Sign-in failed/);
      assert.match(html, /access_denied/);
      assert.match(html, /<a href="http:\/\/127\.0\.0\.1:5999\/">Back to Crow<\/a>/);
      assert.match(String(err), /access_denied/);
      assert.equal(getReloaded(), 0, 'the error is not wiped by a reload');
    } else {
      assert.equal(err, null);
      assert.equal(page.status, 302);
      assert.equal(getReloaded(), 1);
    }
  }
});

test('only the sign-in that is waiting counts as the sign-in page', async (t) => {
  const idp = await fakeIdP(t);
  const { app } = makeApp(t, {}, { fetch: hubFetch(idp.issuer) });
  assert.equal(app.isOIDCAuthURL(`${idp.issuer}/authorize`), false);
  const res = await app.StartOIDCLogin('https://hub.example.com', 'local', 'http://127.0.0.1:5999/');
  assert.equal(app.isOIDCAuthURL(res.authUrl), true);
  assert.equal(app.isOIDCAuthURL('https://evil.example/'), false);
  app.CancelOIDCLogin();
  assert.equal(app.isOIDCAuthURL(res.authUrl), false);
});

test('safeStorageBox seals through the keychain, and gives none where there is no real one', () => {
  const { safeStorageBox } = require('../build/app/secrets.js');
  const ss = (over) => ({
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc(${s})`),
    decryptString: (b) => b.toString().slice(4, -1),
    ...over,
  });
  const box = safeStorageBox(ss());
  const sealed = box.seal('secret');
  assert.ok(sealed.startsWith('safe:v1:'));
  assert.equal(box.open(sealed), 'secret');
  assert.equal(safeStorageBox(ss({ isEncryptionAvailable: () => false })), null);
  assert.equal(safeStorageBox(ss({ getSelectedStorageBackend: () => 'basic_text' })), null, 'a fixed key is no keychain');
  assert.notEqual(safeStorageBox(ss({ getSelectedStorageBackend: () => 'gnome_libsecret' })), null);
  assert.equal(safeStorageBox(ss({ isEncryptionAvailable: () => { throw new Error('not ready'); } })), null);

});

// A provider that answers the token endpoint as asked, and a profile whose access token needs renewing.
async function linkWithRefreshToken(t, tokenAnswer, expiresInMs) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(String(url));
    if (String(url).endsWith('/.well-known/openid-configuration')) {
      return new Response(
        JSON.stringify({
          issuer: 'https://idp.example.com',
          authorization_endpoint: 'https://idp.example.com/authorize',
          token_endpoint: 'https://idp.example.com/token',
        }),
        { status: 200 },
      );
    }
    return tokenAnswer(init);
  };
  const { app } = makeApp(t, {}, { fetch });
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
    async init() {},
    async addUserLink() {},
    async removeUserLink() {},
    async reauthorizeUserLink() {},
    async removePeer() {},
  });
  const cfg = await app.AddUserLink('Acme', 'https://hub.example.com', 'old-access', '');
  const prof = app.cfg.savedProfiles[0];
  prof.refreshToken = 'refresh-1';
  prof.issuer = 'https://idp.example.com';
  prof.clientId = 'crow-desktop';
  prof.tokenExpiry = new Date(Date.now() + expiresInMs).toISOString();
  return { app, linkId: cfg.savedProfiles[0].linkId, calls };
}

const json = (status, body) => new Response(JSON.stringify(body), { status });

test('a token request fails for good only when the provider refuses the refresh token', async (t) => {
  for (const [name, answer] of [
    ['invalid_grant', () => json(400, { error: 'invalid_grant' })],
    ['invalid_client', () => json(401, { error: 'invalid_client' })],
    ['a bare 400', () => new Response('no', { status: 400 })],
    ['a bare 401', () => new Response('no', { status: 401 })],
  ]) {
    const { app, linkId } = await linkWithRefreshToken(t, answer, 60_000);
    await assert.rejects(
      () => app.handleTokenRequest(linkId, true),
      (err) => err instanceof SignedOutError,
      name,
    );
  }
});

test('a token request that fails for another reason keeps the sign-in', async (t) => {
  for (const [name, answer] of [
    ['a 503', () => new Response('down', { status: 503 })],
    ['a 500', () => new Response('oops', { status: 500 })],
    ['server_error', () => json(500, { error: 'server_error' })],
    ['temporarily_unavailable', () => json(503, { error: 'temporarily_unavailable' })],
    [
      'the network',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
  ]) {
    const { app, linkId } = await linkWithRefreshToken(t, answer, 60_000);
    await assert.rejects(
      () => app.handleTokenRequest(linkId, true),
      (err) => err instanceof Error && !(err instanceof SignedOutError),
      `${name}, forced`,
    );
    // The old access token has a minute left: it serves while the provider cannot be reached.
    assert.equal(await app.handleTokenRequest(linkId, false), 'old-access', `${name}, not forced`);
    // Once it has run out there is nothing to serve, and the sign-in is still not over.
    const out = await linkWithRefreshToken(t, answer, -1000);
    await assert.rejects(
      () => out.app.handleTokenRequest(out.linkId, false),
      (err) => err instanceof Error && !(err instanceof SignedOutError),
      `${name}, expired`,
    );
  }
});

test('a token request renews the access token when the provider is back', async (t) => {
  const { app, linkId } = await linkWithRefreshToken(
    t,
    () => json(200, { access_token: 'new-access', expires_in: 3600 }),
    -1000,
  );
  assert.equal(await app.handleTokenRequest(linkId, false), 'new-access');
  assert.equal(app.cfg.savedProfiles[0].refreshToken, 'refresh-1');
});

test('the sidecar is told whether a failed token request ended the sign-in', async () => {
  const sent = [];
  const sidecar = new Sidecar('unused', {
    onTokenRequest: async (linkId) => {
      throw linkId === 'gone' ? new SignedOutError('signed out') : new Error('the provider is down');
    },
  });
  sidecar.send = (m) => {
    sent.push(m);
    return true;
  };
  sidecar.handleMessage({ type: 'tokenRequest', reqId: 1, linkId: 'gone', force: false });
  sidecar.handleMessage({ type: 'tokenRequest', reqId: 2, linkId: 'there', force: true });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    sent.map((m) => [m.reqId, m.signedOut]),
    [
      [1, true],
      [2, false],
    ],
  );
});

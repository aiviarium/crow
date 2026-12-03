import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  startOIDCLogin,
  refreshOIDCToken,
  loadOIDCTokens,
  discoverHubAuth,
  movedBase,
  ERR_SIGN_IN_CANCELLED,
} = require('../build/app/oidc.js');

test('OIDC PKCE S256 system/local login, cancel, 0600 persistence, and refresh', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crow-oidc-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  let savedChallenge = '';
  let savedRedirect = '';
  const expectedCode = 'auth-code-123';
  const expectedRefresh = 'refresh-tok-1';
  let baseURL = '';

  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', baseURL);
    if (u.pathname === '/.well-known/openid-configuration') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          issuer: baseURL,
          authorization_endpoint: `${baseURL}/authorize`,
          token_endpoint: `${baseURL}/token`,
        }),
      );
      return;
    }
    if (u.pathname === '/authorize') {
      const q = u.searchParams;
      if (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) {
        res.writeHead(400);
        res.end('missing S256 PKCE');
        return;
      }
      savedChallenge = q.get('code_challenge') || '';
      savedRedirect = q.get('redirect_uri') || '';
      res.writeHead(302, {
        Location: `${savedRedirect}?code=${expectedCode}&state=${q.get('state')}`,
      });
      res.end();
      return;
    }
    if (u.pathname === '/token') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      const grantType = form.get('grant_type');
      if (grantType === 'authorization_code') {
        if (form.get('code') !== expectedCode) {
          res.writeHead(400);
          res.end('bad code');
          return;
        }
        if (form.get('redirect_uri') !== savedRedirect) {
          res.writeHead(400);
          res.end('redirect_uri mismatch');
          return;
        }
        const verifier = form.get('code_verifier') || '';
        const gotChallenge = crypto
          .createHash('sha256')
          .update(verifier)
          .digest('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');
        if (gotChallenge !== savedChallenge) {
          res.writeHead(400);
          res.end('pkce verifier mismatch');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'access-tok-1',
            refresh_token: expectedRefresh,
            id_token: 'id-tok-1',
            expires_in: 1800,
          }),
        );
        return;
      }
      if (grantType === 'refresh_token') {
        if (form.get('refresh_token') !== expectedRefresh) {
          res.writeHead(400);
          res.end('bad refresh_token');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'access-tok-2',
            refresh_token: 'refresh-tok-2',
            expires_in: 3600,
          }),
        );
        return;
      }
      res.writeHead(400);
      res.end('unsupported grant_type');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  baseURL = `http://127.0.0.1:${srv.address().port}`;

  const tokenFile = path.join(dir, 'oidc-tokens.json');

  // 1. System mode with openURL triggering /authorize -> /callback.
  let openedURL = '';
  const sess = await startOIDCLogin({
    issuer: baseURL,
    clientId: 'crow-desktop',
    mode: 'system',
    tokenStorePath: tokenFile,
    openURL: (u) => {
      openedURL = u;
      fetch(u).catch(() => {});
    },
  });
  assert.ok(openedURL.startsWith(`${baseURL}/authorize?`));

  const toks = await sess.wait(10_000);
  assert.equal(toks.accessToken, 'access-tok-1');
  assert.equal(toks.refreshToken, expectedRefresh);

  const st = fs.statSync(tokenFile);
  assert.equal(st.mode & 0o777, 0o600);
  const loaded = loadOIDCTokens(tokenFile);
  assert.equal(loaded.accessToken, 'access-tok-1');

  // 2. Local mode with prompt=login.
  const localSess = await startOIDCLogin({
    issuer: baseURL,
    clientId: 'crow-desktop',
    mode: 'local',
    prompt: 'login',
  });
  assert.equal(new URL(localSess.authUrl).searchParams.get('prompt'), 'login');
  fetch(localSess.authUrl).catch(() => {});
  const localToks = await localSess.wait(10_000);
  assert.equal(localToks.accessToken, 'access-tok-1');

  // 3. Cancellation rejects with ERR_SIGN_IN_CANCELLED.
  const cancelSess = await startOIDCLogin({
    issuer: baseURL,
    clientId: 'crow-desktop',
    mode: 'local',
  });
  const waitP = cancelSess.wait(10_000);
  cancelSess.cancel();
  await assert.rejects(waitP, { message: ERR_SIGN_IN_CANCELLED });

  // 4. Refresh token exchange.
  const refreshed = await refreshOIDCToken(baseURL, 'crow-desktop', toks.refreshToken);
  assert.equal(refreshed.accessToken, 'access-tok-2');
  assert.equal(refreshed.refreshToken, 'refresh-tok-2');
});

test('discovery follows a hub name to its port on the same host, and no further', async () => {
  assert.equal(movedBase('https://hub.example.com', 'https://hub.example.com:7443/sparrow/auth'), 'https://hub.example.com:7443');
  assert.equal(movedBase('https://hub.example.com', 'https://hub.example.com/sparrow/auth'), undefined);
  assert.equal(movedBase('https://hub.example.com', 'https://elsewhere.example.com/sparrow/auth'), undefined);
  assert.equal(movedBase('https://hub.example.com', 'http://hub.example.com:7443/sparrow/auth'), undefined);
  const landed = 'https://hub.example.com:7443/sparrow/auth';
  const fetchFn = async () => {
    const res = new Response(JSON.stringify({ modes: ['oidc'] }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(res, 'redirected', { value: true });
    Object.defineProperty(res, 'url', { value: landed });
    return res;
  };
  const disc = await discoverHubAuth('https://hub.example.com/', fetchFn);
  assert.equal(disc.url, 'https://hub.example.com:7443');
});

import fs from 'node:fs';
import path from 'node:path';
import { appendUnique, formatConnectURI, isHex64, parseConnectURI, parseKeys } from './connect-uri';
import {
  discoverHubAuth,
  type OIDCAuthSession,
  OIDCTokenError,
  RENEW_MARGIN_MS,
  refreshOIDCToken,
  SignedOutError,
  startOIDCLogin,
} from './oidc';
import { openConfig, type SecretBox, sealConfig } from './secrets';
import { keyID, sameKeys } from './trust';
import type {
  AppSettings,
  AuthDiscovery,
  BootConfig,
  CLIFlags,
  ConnectTarget,
  DesktopConfig,
  HubSidecar,
  LocalHubInfo,
  OIDCLoginResult,
  OIDCTokens,
  SavedProfile,
  ScopedKeys,
  ShellCallbacks,
  TrustEvent,
  UserLinkEvent,
} from './types';

export const HOST_METHODS = [
  'HubConfig',
  'DiscoverAuth',
  'StartOIDCLogin',
  'CancelOIDCLogin',
  'ReopenOIDCLogin',
  'WaitOIDCLogin',
  'ConsumeOIDCToken',
  'PendingConnectURI',
  'ParseConnectURI',
  'BuildConnectURI',
  'SaveRemote',
  'ClearRemote',
  'UpdateSettings',
  'RenameProfile',
  'RemovePeer',
  'SelectProfile',
  'SignOut',
  'DeleteProfile',
  'TrustHubKeys',
  'AddUserLink',
  'UserLinkState',
  'UserLinkStates',
  'AccessToken',
  'EnterRecovery',
  'LeaveRecovery',
  'EscapeHotkey',
] as const;

export type HostMethod = (typeof HOST_METHODS)[number];

const NODE_ID_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

function normalizeBaseURL(u: string): string {
  return u.trim().replace(/\/+$/, '');
}

function defaultProfileName(baseURL: string): string {
  try {
    const u = new URL(baseURL);
    if (u.host) return u.host;
  } catch {}
  return baseURL;
}

function upsertProfile(profiles: SavedProfile[], p: SavedProfile): SavedProfile[] {
  const idx = profiles.findIndex((q) => q.id === p.id);
  if (idx < 0) return [...profiles, p];
  const next = [...profiles];
  next[idx] = p;
  return next;
}

function profileBaseURL(p: SavedProfile): string {
  if (!p.baseUrl && p.peer) return p.peer.webBaseUrl ?? '';
  return p.baseUrl ?? '';
}

function loadDesktopConfig(configPath: string, box: SecretBox | null): { cfg: DesktopConfig; locked: number } {
  if (!configPath) return { cfg: {}, locked: 0 };
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const cfg = JSON.parse(raw) as DesktopConfig;
    const { lost, locked } = openConfig(cfg, box);
    if (lost > 0) console.warn(`${lost} saved sign-in(s) could not be read from the keychain and were dropped; sign in again`);
    if (locked > 0) console.warn(`${locked} saved sign-in(s) are sealed and the keychain is unavailable; they are kept until it is`);
    return { cfg, locked };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn(`ignoring malformed desktop config at ${configPath}:`, err);
    }
    return { cfg: {}, locked: 0 };
  }
}

// saveDesktopConfig writes the config with its tokens and credentials sealed by the OS keychain (the box), so a copy of
// the file, a backup or another local user's read does not hold a usable refresh token. Where there is no keychain the
// box is null and the file stays plaintext, readable by its owner only (0600).
function saveDesktopConfig(configPath: string, cfg: DesktopConfig, box: SecretBox | null): void {
  if (!configPath) return;
  fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 });
  const tmp = `${configPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(sealConfig(cfg, box), null, 2), { mode: 0o600 });
  fs.renameSync(tmp, configPath);
}

export class DesktopApp {
  private readonly flags: CLIFlags;
  private shell: ShellCallbacks | null = null;
  private sidecar: HubSidecar | null = null;
  private fetchFn?: typeof globalThis.fetch;

  private cfg: DesktopConfig = {};
  private configPath = '';
  private localInfo: LocalHubInfo | null = null;
  private oidcSess: OIDCAuthSession | null = null;
  private readonly secrets: SecretBox | null;
  private lockedSecrets = 0;
  // Both are keyed by the hub's canonical address (see canonicalHub), the one SaveRemote and AddUserLink are given.
  private completedOIDC = new Map<string, OIDCTokens>();
  private lastOIDC = new Map<string, OIDCTokens>();
  // The address a hub was asked at -> the canonical one its discovery named, for hubs that redirect.
  private movedHubs = new Map<string, string>();
  private pendingConnectURI = '';
  private recovery: boolean;
  private userLinkStates = new Map<string, UserLinkEvent>();
  private refreshInFlight = new Map<string, Promise<string>>();

  constructor(flags: CLIFlags = {}, opts: { fetch?: typeof globalThis.fetch; secrets?: SecretBox | null } = {}) {
    this.flags = flags;
    this.recovery = Boolean(flags.recovery);
    this.fetchFn = opts.fetch;
    this.secrets = opts.secrets ?? null;
  }

  // keychainLocked is how many saved sign-ins are sealed in the config but cannot be read because the keychain is
  // unavailable. They are kept and come back when it is.
  keychainLocked(): number {
    return this.lockedSecrets;
  }

  private saveConfig(): void {
    saveDesktopConfig(this.configPath, this.cfg, this.secrets);
  }

  // canonicalHub is the address a hub is saved under: the one its discovery redirected to, when it did.
  private canonicalHub(baseURL: string): string {
    const base = normalizeBaseURL(baseURL);
    return this.movedHubs.get(base) ?? base;
  }

  // forgetOIDC drops the sign-in kept in memory for a hub, so a later save cannot attach it again.
  private forgetOIDC(baseURL: string): void {
    const base = this.canonicalHub(baseURL);
    this.completedOIDC.delete(base);
    this.lastOIDC.delete(base);
  }

  setShell(shell: ShellCallbacks): void {
    this.shell = shell;
  }

  setSidecar(sidecar: HubSidecar): void {
    this.sidecar = sidecar;
  }

  // loadConfig reads desktop config and applies ephemeral CLI overrides before starting the sidecar.
  prepareConfig(): DesktopConfig {
    this.configPath = this.flags.configPath ?? '';
    this.removeLegacyOIDCTokens();
    const { cfg, locked } = loadDesktopConfig(this.configPath, this.secrets);
    this.lockedSecrets = locked;
    // Rewrite a config that predates sealing, so its tokens leave the disk in plaintext now, not at the next change.
    if (this.secrets && this.configPath && fs.existsSync(this.configPath)) {
      try {
        saveDesktopConfig(this.configPath, cfg, this.secrets);
      } catch (err) {
        console.warn('could not seal the desktop config:', err);
      }
    }

    if (this.flags.connectUri) {
      try {
        parseConnectURI(this.flags.connectUri);
        this.pendingConnectURI = this.flags.connectUri;
      } catch (err) {
        console.warn('ignoring invalid sparrow:// link:', this.flags.connectUri, err);
      }
    }

    if (this.flags.rootKey) {
      cfg.rootKeys = appendUnique(cfg.rootKeys ?? [], this.flags.rootKey.trim().toLowerCase());
    }
    if (this.flags.hubUrl) {
      cfg.remote = {
        baseUrl: normalizeBaseURL(this.flags.hubUrl),
        token: (this.flags.token ?? '').trim(),
      };
    }

    this.cfg = cfg;
    return cfg;
  }

  setLocalHubInfo(info: LocalHubInfo): void {
    this.localInfo = info;
  }

  async startBackgroundTasks(): Promise<void> {
    await this.startSavedUserLinks();
    void this.checkPublishers();
  }

  shutdown(): void {
    if (this.oidcSess) {
      this.oidcSess.cancel();
      this.oidcSess = null;
    }
  }

  private routes(): string[] {
    const raw = this.flags.shippedRoutes ?? 'direct,local';
    const out: string[] = [];
    for (const part of raw.split(',')) {
      const r = part.trim();
      if (r === 'direct' || r === 'local') out.push(r);
    }
    return out.length > 0 ? out : ['direct'];
  }

  // removeLegacyOIDCTokens deletes oidc-tokens.json, a plaintext copy of the last sign-in that older versions wrote and
  // nothing read back: the tokens that count are the saved profile's, sealed in the config.
  private removeLegacyOIDCTokens(): void {
    if (!this.configPath) return;
    try {
      fs.rmSync(path.join(path.dirname(this.configPath), 'oidc-tokens.json'), { force: true });
    } catch {}
  }

  private scopedKeys(): ScopedKeys[] {
    const out: ScopedKeys[] = [];
    for (const p of this.cfg.savedProfiles ?? []) {
      if (!p.rootKeys?.length) continue;
      if (p.kind === 'user-link' && p.linkId) {
        out.push({
          prefix: `${p.linkId}/`,
          profileId: p.id,
          name: p.name,
          keys: [...p.rootKeys],
        });
      } else if (
        p.kind === 'direct' &&
        this.cfg.remote?.baseUrl &&
        p.id === `direct:${this.cfg.remote.baseUrl}`
      ) {
        out.push({
          prefix: '',
          profileId: p.id,
          name: p.name,
          keys: [...p.rootKeys],
        });
      }
    }
    return out;
  }

  private keepTrust(p: SavedProfile, keys: string[]): void {
    for (const old of this.cfg.savedProfiles ?? []) {
      if (old.id === p.id) {
        if (old.rootKeys) p.rootKeys = [...old.rootKeys];
        if (old.pendingKeys) p.pendingKeys = [...old.pendingKeys];
        if (old.publisher) p.publisher = old.publisher;
      }
    }
    if (keys.length > 0) {
      p.rootKeys = keys;
      delete p.pendingKeys;
    }
  }

  private markSignedOut(baseURL: string): void {
    const normalized = normalizeBaseURL(baseURL);
    if (!normalized) return;
    this.cfg.signedOut ??= [];
    if (!this.cfg.signedOut.includes(normalized)) {
      this.cfg.signedOut.push(normalized);
    }
  }

  private leaveRemote(id: string): void {
    const inUse =
      this.cfg.activeProfileId === id ||
      Boolean(this.cfg.remote?.baseUrl && `direct:${this.cfg.remote.baseUrl}` === id);
    if (!inUse) return;
    delete this.cfg.activeProfileId;
    if (this.cfg.remote?.baseUrl && `direct:${this.cfg.remote.baseUrl}` === id) {
      delete this.cfg.remote;
    }
  }

  private freeLinkID(baseURL: string): string {
    let host = baseURL;
    try {
      const u = new URL(baseURL);
      if (u.host) host = u.host;
    } catch {}
    let cleaned = '';
    for (const ch of host.toLowerCase()) {
      if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch === '-' || ch === '.') {
        cleaned += ch;
      } else {
        cleaned += '-';
      }
    }
    let base = cleaned.replace(/^[.-]+|[.-]+$/g, '');
    if (!NODE_ID_RE.test(base)) {
      base = 'hub';
    }
    const taken = new Set<string>(['desktop']);
    for (const p of this.cfg.peers ?? []) taken.add(p.id);
    for (const p of this.cfg.savedProfiles ?? []) {
      if (p.linkId) taken.add(p.linkId);
    }
    let id = base;
    for (let n = 2; taken.has(id); n++) {
      id = `${base}-${n}`;
    }
    return id;
  }

  // ----- Host bindings (window.sparrowHost) -----

  HubConfig(): BootConfig {
    const local: LocalHubInfo = this.localInfo ?? {
      baseUrl: '',
      webtransport: '',
      websocket: '',
      certHash: '',
      token: '',
      rootKeys: [],
      principal: '',
    };
    const remote = this.cfg.remote?.baseUrl ? { ...this.cfg.remote } : undefined;
    const peers = (this.cfg.peers ?? []).map((p) => ({ ...p }));
    const savedProfiles = (this.cfg.savedProfiles ?? []).map((p) => {
      const { refreshToken: _rt, ...rest } = p;
      return { ...rest };
    });
    const rootKeys = [...(this.cfg.rootKeys ?? [])];
    const out: BootConfig = {
      local,
      peers,
      rootKeys,
      scopedKeys: this.scopedKeys(),
      savedProfiles,
      oidcBrowser: this.cfg.oidcBrowser || 'system',
      configPath: this.configPath,
      routes: this.routes(),
    };
    if (remote) out.remote = remote;
    if (this.cfg.activeProfileId) out.activeProfileId = this.cfg.activeProfileId;
    if (this.cfg.oidcCallbackPort) out.oidcCallbackPort = this.cfg.oidcCallbackPort;
    if (this.recovery) out.recovery = true;
    return out;
  }

  DiscoverAuth(baseURL: string): Promise<AuthDiscovery> {
    return discoverHubAuth(baseURL, this.fetchFn);
  }

  async StartOIDCLogin(baseURL: string, mode = '', returnURL = ''): Promise<OIDCLoginResult> {
    const asked = normalizeBaseURL(baseURL);
    if (!asked) {
      throw new Error('hub baseUrl is required');
    }
    const disc = await discoverHubAuth(asked, this.fetchFn);
    if (!disc.oidc?.issuer || !disc.oidc?.clientId) {
      throw new Error('hub does not advertise OIDC authentication');
    }
    // The hub may sit elsewhere than it was asked at (http to https, a name sent on to its port). SaveRemote and
    // AddUserLink are given that address, so the sign-in is kept under it, and under the asked one as an alias.
    const base = disc.url ? normalizeBaseURL(disc.url) : asked;
    if (base !== asked) this.movedHubs.set(asked, base);

    const effectiveMode = mode || this.cfg.oidcBrowser || 'system';
    const cbPort = this.cfg.oidcCallbackPort || 0;
    const signedOut = this.cfg.signedOut ?? [];
    const prompt = signedOut.includes(base) || signedOut.includes(asked) ? 'login' : undefined;

    if (this.oidcSess) {
      this.oidcSess.cancel();
      this.oidcSess = null;
    }
    this.completedOIDC.delete(base);

    const oidcIssuer = disc.oidc.issuer;
    const oidcClientId = disc.oidc.clientId;

    const sess = await startOIDCLogin({
      issuer: oidcIssuer,
      clientId: oidcClientId,
      scopes: disc.oidc.scopes,
      callbackPort: cbPort,
      mode: effectiveMode,
      openURL: effectiveMode === 'system' ? (u) => this.shell?.openURL(u) : undefined,
      localDoneURL: returnURL.trim(),
      prompt,
      fetch: this.fetchFn,
      onComplete: (toks, err) => {
        if (!err && toks) {
          if (!toks.issuer) {
            toks.issuer = oidcIssuer;
            toks.clientId = oidcClientId;
          }
          this.completedOIDC.set(base, toks);
          this.lastOIDC.set(base, toks);
          if (this.cfg.signedOut?.some((u) => u === base || u === asked)) {
            this.cfg.signedOut = this.cfg.signedOut.filter((u) => u !== base && u !== asked);
            this.saveConfig();
          }
        }
        // A failed sign-in in the app's own window stays on the callback page, which shows the error and a way back;
        // reloading would wipe it and leave the person with no idea why they are not signed in.
        if (effectiveMode === 'local' && !err) {
          setTimeout(() => this.shell?.reloadApp(), 50).unref?.();
        }
      },
    });

    this.oidcSess = sess;
    this.cfg.oidcBrowser = effectiveMode;
    this.saveConfig();

    if (effectiveMode === 'local') {
      return { mode: 'local', authUrl: sess.authUrl, pending: true };
    }

    const toks = await sess.wait(5 * 60 * 1000);
    return { mode: 'system', authUrl: sess.authUrl, tokens: toks };
  }

  // isOIDCAuthURL tells whether url is the page of the sign-in that is waiting, so the shell opens only that one in its
  // sign-in window.
  isOIDCAuthURL(url: string): boolean {
    const want = this.oidcSess?.authUrl;
    if (!want) return false;
    try {
      return new URL(url).href === new URL(want).href;
    } catch {
      return false;
    }
  }

  CancelOIDCLogin(): void {
    const sess = this.oidcSess;
    this.oidcSess = null;
    sess?.cancel();
  }

  ReopenOIDCLogin(): void {
    const sess = this.oidcSess;
    if (!sess || !sess.authUrl) {
      throw new Error('no sign-in is waiting');
    }
    this.shell?.openURL(sess.authUrl);
  }

  WaitOIDCLogin(): Promise<OIDCTokens> {
    if (!this.oidcSess) {
      return Promise.reject(new Error('no OIDC login in progress'));
    }
    return this.oidcSess.wait(5 * 60 * 1000);
  }

  ConsumeOIDCToken(baseURL: string): OIDCTokens | null {
    const base = this.canonicalHub(baseURL);
    const toks = this.completedOIDC.get(base) ?? null;
    this.completedOIDC.delete(base);
    return toks;
  }

  PendingConnectURI(): string {
    const uri = this.pendingConnectURI;
    this.pendingConnectURI = '';
    return uri;
  }

  ParseConnectURI(raw: string): ConnectTarget {
    return parseConnectURI(raw);
  }

  BuildConnectURI(): string {
    if (this.cfg.remote?.baseUrl) {
      return formatConnectURI({
        kind: 'connect',
        url: this.cfg.remote.baseUrl,
        name: this.cfg.remote.name,
        rootKeys: this.cfg.rootKeys,
        auth: this.cfg.remote.auth,
      });
    }
    if (this.localInfo?.baseUrl) {
      return formatConnectURI({
        kind: 'connect',
        url: this.localInfo.baseUrl,
        name: 'Local Sparrow Hub',
        rootKeys: this.cfg.rootKeys,
      });
    }
    throw new Error('no active hub to share');
  }

  SaveRemote(name: string, baseURL: string, token: string, rootKey: string): BootConfig {
    let trimmedName = name.trim();
    const base = normalizeBaseURL(baseURL);
    const tok = token.trim();
    if (!base) {
      throw new Error('hub baseUrl is required');
    }
    const keys = parseKeys(rootKey);
    if (!trimmedName) {
      trimmedName = defaultProfileName(base);
    }

    this.cfg.remote = { name: trimmedName, baseUrl: base, token: tok };
    const profID = `direct:${base}`;
    const prof: SavedProfile = {
      id: profID,
      name: trimmedName,
      kind: 'direct',
      baseUrl: base,
      token: tok,
    };
    this.keepTrust(prof, keys);
    const last = this.lastOIDC.get(this.canonicalHub(base));
    if (last && last.accessToken === tok) {
      prof.refreshToken = last.refreshToken;
      prof.tokenExpiry = last.expiresAt;
      prof.issuer = last.issuer;
      prof.clientId = last.clientId;
    }
    this.cfg.savedProfiles = upsertProfile(this.cfg.savedProfiles ?? [], prof);
    this.cfg.activeProfileId = profID;
    this.saveConfig();
    return this.HubConfig();
  }

  ClearRemote(): BootConfig {
    delete this.cfg.remote;
    delete this.cfg.activeProfileId;
    this.saveConfig();
    return this.HubConfig();
  }

  UpdateSettings(s: AppSettings): BootConfig {
    if (s.oidcBrowser !== 'system' && s.oidcBrowser !== 'local') {
      throw new Error(`sign-in browser must be "system" or "local", not ${JSON.stringify(s.oidcBrowser)}`);
    }
    if (
      !Number.isInteger(s.oidcCallbackPort) ||
      s.oidcCallbackPort < 0 ||
      s.oidcCallbackPort > 65535 ||
      (s.oidcCallbackPort > 0 && s.oidcCallbackPort < 1024)
    ) {
      throw new Error('callback port must be 0 (any free port) or between 1024 and 65535');
    }
    let keys: string[] = [];
    for (const raw of s.rootKeys ?? []) {
      const k = raw.trim().toLowerCase();
      if (!k) continue;
      if (!isHex64(k)) {
        throw new Error(`publisher key ${JSON.stringify(k)} is not 64 hex characters`);
      }
      keys = appendUnique(keys, k);
    }
    this.cfg.oidcBrowser = s.oidcBrowser;
    this.cfg.oidcCallbackPort = s.oidcCallbackPort;
    this.cfg.rootKeys = keys;
    this.saveConfig();
    return this.HubConfig();
  }

  RenameProfile(id: string, name: string): BootConfig {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('name is required');
    }
    let found = false;
    for (const p of this.cfg.savedProfiles ?? []) {
      if (p.id === id) {
        p.name = trimmed;
        found = true;
      }
    }
    if (!found) {
      throw new Error(`profile ${JSON.stringify(id)} not found`);
    }
    if (this.cfg.remote?.baseUrl && `direct:${this.cfg.remote.baseUrl}` === id) {
      this.cfg.remote.name = trimmed;
    }
    this.saveConfig();
    return this.HubConfig();
  }

  async RemovePeer(id: string): Promise<BootConfig> {
    const trimmed = id.trim();
    if (!trimmed) {
      throw new Error('peer id is required');
    }
    if (this.sidecar) {
      await this.sidecar.removePeer(trimmed);
    }
    this.cfg.peers = (this.cfg.peers ?? []).filter((p) => p.id !== trimmed);
    this.saveConfig();
    return this.HubConfig();
  }

  async SelectProfile(id: string): Promise<BootConfig> {
    const trimmed = id.trim();
    const found = (this.cfg.savedProfiles ?? []).find((p) => p.id === trimmed);
    if (!found) {
      throw new Error(`profile ${JSON.stringify(trimmed)} not found`);
    }
    this.cfg.activeProfileId = found.id;
    if (found.kind === 'user-link') {
      delete this.cfg.remote;
      this.saveConfig();
      if (!found.token) {
        throw new Error('sign in to this hub again');
      }
      await this.ensureUserLink(found);
      return this.HubConfig();
    }
    if (found.kind === 'direct') {
      this.cfg.remote = {
        name: found.name,
        baseUrl: found.baseUrl,
        token: found.token,
        auth: found.auth,
      };
    } else {
      delete this.cfg.remote;
    }
    this.saveConfig();
    if (found.kind === 'peer') {
      throw new Error('hubs linked by invite are no longer supported: forget this one and add the hub by its address');
    }
    return this.HubConfig();
  }

  async SignOut(id = ''): Promise<BootConfig> {
    let targetId = id.trim();
    if (!targetId) {
      targetId = this.cfg.activeProfileId ?? '';
    }
    if (!targetId && this.cfg.remote?.baseUrl) {
      targetId = `direct:${this.cfg.remote.baseUrl}`;
    }
    let found = false;
    let linkId = '';
    for (const p of this.cfg.savedProfiles ?? []) {
      if (p.id === targetId) {
        delete p.token;
        delete p.refreshToken;
        delete p.tokenExpiry;
        found = true;
        this.markSignedOut(profileBaseURL(p));
        this.forgetOIDC(profileBaseURL(p));
        if (p.kind === 'user-link' && p.linkId) {
          linkId = p.linkId;
        }
      }
    }
    if (!found && (!this.cfg.remote?.baseUrl || `direct:${this.cfg.remote.baseUrl}` !== targetId)) {
      throw new Error(`profile ${JSON.stringify(targetId)} not found`);
    }
    if (this.cfg.remote?.baseUrl && `direct:${this.cfg.remote.baseUrl}` === targetId) {
      this.markSignedOut(this.cfg.remote.baseUrl);
      this.forgetOIDC(this.cfg.remote.baseUrl);
    }
    this.leaveRemote(targetId);
    this.saveConfig();
    if (linkId) {
      await this.stopUserLink(linkId);
    }
    return this.HubConfig();
  }

  async DeleteProfile(id: string): Promise<BootConfig> {
    const targetId = id.trim();
    let peerId = '';
    let linkId = '';
    const kept: SavedProfile[] = [];
    for (const p of this.cfg.savedProfiles ?? []) {
      if (p.id !== targetId) {
        kept.push(p);
        continue;
      }
      this.markSignedOut(profileBaseURL(p));
      this.forgetOIDC(profileBaseURL(p));
      if (p.kind === 'peer' && p.peer) {
        peerId = p.peer.id;
      } else if (p.kind === 'user-link' && p.linkId) {
        linkId = p.linkId;
      }
    }
    this.cfg.savedProfiles = kept;
    this.leaveRemote(targetId);
    this.saveConfig();

    if (linkId) {
      await this.stopUserLink(linkId);
    }
    if (peerId && (this.cfg.peers ?? []).some((p) => p.id === peerId)) {
      await this.RemovePeer(peerId);
    }
    return this.HubConfig();
  }

  TrustHubKeys(profileID: string, keys: string, expectedKeyID = ''): BootConfig {
    const ks = parseKeys(keys);
    if (ks.length === 0) {
      throw new Error('no key to trust');
    }
    const wantID = expectedKeyID.trim().toLowerCase();
    if (wantID && !ks.some((k) => keyID(k) === wantID)) {
      throw new Error('that key does not sign these modules');
    }
    if (!profileID) {
      let rk = [...(this.cfg.rootKeys ?? [])];
      for (const k of ks) rk = appendUnique(rk, k);
      this.cfg.rootKeys = rk;
    } else {
      const p = (this.cfg.savedProfiles ?? []).find((q) => q.id === profileID);
      if (!p) {
        throw new Error(`profile ${JSON.stringify(profileID)} not found`);
      }
      let rk = [...(p.rootKeys ?? [])];
      for (const k of ks) rk = appendUnique(rk, k);
      p.rootKeys = rk;
      const remaining = (p.pendingKeys ?? []).filter((k) => !ks.includes(k));
      if (remaining.length > 0) {
        p.pendingKeys = remaining;
      } else {
        delete p.pendingKeys;
      }
    }
    this.saveConfig();
    return this.HubConfig();
  }

  // replaces is the address the hub was linked at before it moved (its name now redirects to base): that link goes, and
  // its trust carries over, so one hub is never linked twice (its modules would mount twice under one namespace).
  async AddUserLink(name: string, baseURL: string, token: string, rootKey: string, replaces = ''): Promise<BootConfig> {
    const base = normalizeBaseURL(baseURL);
    const tok = token.trim();
    if (!base) {
      throw new Error('hub baseUrl is required');
    }
    const keys = parseKeys(rootKey);
    const trimmedName = name.trim() || defaultProfileName(base);
    const profID = `user:${base}`;

    const existing = (this.cfg.savedProfiles ?? []).find((p) => p.id === profID);
    const prof: SavedProfile = {
      id: profID,
      name: trimmedName,
      kind: 'user-link',
      baseUrl: base,
      token: tok,
      linkId: existing?.linkId || this.freeLinkID(base),
    };
    const last = this.lastOIDC.get(this.canonicalHub(base));
    if (last && last.accessToken === tok) {
      prof.refreshToken = last.refreshToken;
      prof.tokenExpiry = last.expiresAt;
      prof.issuer = last.issuer;
      prof.clientId = last.clientId;
    }
    this.keepTrust(prof, keys);
    const old = replaces ? normalizeBaseURL(replaces) : '';
    const moved = old && old !== base ? (this.cfg.savedProfiles ?? []).find((p) => p.kind === 'user-link' && p.baseUrl === old) : undefined;
    if (moved) {
      if (!prof.rootKeys?.length && moved.rootKeys?.length) prof.rootKeys = [...moved.rootKeys];
      if (!prof.publisher && moved.publisher) prof.publisher = moved.publisher;
      this.cfg.savedProfiles = (this.cfg.savedProfiles ?? []).filter((p) => p.id !== moved.id);
    }
    this.cfg.savedProfiles = upsertProfile(this.cfg.savedProfiles ?? [], prof);
    this.cfg.activeProfileId = profID;
    delete this.cfg.remote;
    this.saveConfig();

    if (moved?.linkId) await this.stopUserLink(moved.linkId);
    await this.startUserLink(prof);
    return this.HubConfig();
  }

  UserLinkState(profileID: string): string {
    return this.userLinkStates.get(profileID)?.state ?? '';
  }

  UserLinkStates(): UserLinkEvent[] {
    const out: UserLinkEvent[] = [];
    for (const p of this.cfg.savedProfiles ?? []) {
      if (p.kind !== 'user-link') continue;
      const st = this.userLinkStates.get(p.id);
      if (st) out.push({ ...st });
    }
    return out;
  }

  // AccessToken is the token for a direct hub, renewed first when it is about to run out. The page passes force after
  // the hub refused the token it had (a revocation, a clock that is off), which renews it whatever its expiry says.
  async AccessToken(baseURL: string, force = false): Promise<string> {
    const base = normalizeBaseURL(baseURL);
    const prof = (this.cfg.savedProfiles ?? []).find((p) => p.kind === 'direct' && p.baseUrl === base);
    if (!prof) {
      return this.cfg.remote?.baseUrl === base ? (this.cfg.remote.token ?? '') : '';
    }
    return this.profileToken(prof.id, Boolean(force));
  }

  EnterRecovery(): void {
    this.setRecovery(true);
  }

  LeaveRecovery(): void {
    this.setRecovery(false);
  }

  EscapeHotkey(): void {
    const inWindow = this.oidcSess?.mode === 'local';
    if (!inWindow) {
      this.EnterRecovery();
      return;
    }
    this.CancelOIDCLogin();
    this.shell?.reloadApp();
  }

  private setRecovery(on: boolean): void {
    this.recovery = on;
    this.shell?.reloadApp();
  }

  // ----- Lifecycle & Sidecar callbacks -----

  openLink(uri: string): void {
    if (!uri) return;
    try {
      parseConnectURI(uri);
    } catch (err) {
      console.warn('ignoring invalid sparrow:// link:', uri, err);
      return;
    }
    this.pendingConnectURI = uri;
    this.shell?.emit('sparrow:link', uri);
    this.shell?.showWindow();
  }

  onUserLinkState(ev: { linkId: string; state: string; transport?: string; error?: string }): void {
    const prof = (this.cfg.savedProfiles ?? []).find((p) => p.kind === 'user-link' && p.linkId === ev.linkId);
    if (!prof) return;
    const out: UserLinkEvent = {
      profileId: prof.id,
      linkId: ev.linkId,
      name: prof.name,
      baseUrl: prof.baseUrl ?? '',
      state: ev.state,
    };
    if (ev.transport) out.transport = ev.transport;
    if (ev.error) out.error = ev.error;
    this.userLinkStates.set(prof.id, out);
    this.shell?.emit('sparrow:userlink', out);
  }

  handleTokenRequest(linkId: string, force: boolean): Promise<string> {
    const prof = (this.cfg.savedProfiles ?? []).find((p) => p.kind === 'user-link' && p.linkId === linkId);
    if (!prof) {
      return Promise.reject(new SignedOutError('signed out'));
    }
    return this.profileToken(prof.id, force);
  }

  async profileToken(profID: string, force: boolean): Promise<string> {
    const prof = (this.cfg.savedProfiles ?? []).find((p) => p.id === profID);
    if (!prof || !prof.token) {
      throw new SignedOutError('signed out');
    }
    if (!prof.refreshToken || !prof.issuer || !prof.clientId) {
      if (force) {
        throw new SignedOutError('the sign-in has ended and cannot be renewed here');
      }
      return prof.token;
    }

    const expiryMs = prof.tokenExpiry ? Date.parse(prof.tokenExpiry) : Number.NaN;
    const expired = Number.isFinite(expiryMs) && Date.now() + RENEW_MARGIN_MS >= expiryMs;
    if (!force && !expired) {
      return prof.token;
    }

    const existing = this.refreshInFlight.get(profID);
    if (existing) return existing;

    const p = (async () => {
      try {
        let refreshed: OIDCTokens;
        try {
          refreshed = await refreshOIDCToken(prof.issuer!, prof.clientId!, prof.refreshToken!, this.fetchFn);
        } catch (err) {
          // Only a refusal that no retry changes ends the sign-in. The network or the provider being down does
          // not: the access token in hand serves until it runs out, and a forced renewal fails, to be retried.
          if (err instanceof OIDCTokenError && err.permanent) {
            throw new SignedOutError(err.message);
          }
          if (!force && Number.isFinite(expiryMs) && Date.now() < expiryMs) {
            return prof.token!;
          }
          throw err;
        }
        const cur = (this.cfg.savedProfiles ?? []).find((q) => q.id === profID);
        if (cur) {
          cur.token = refreshed.accessToken;
          cur.tokenExpiry = refreshed.expiresAt;
          if (refreshed.refreshToken) cur.refreshToken = refreshed.refreshToken;
          if (
            this.cfg.remote &&
            cur.kind === 'direct' &&
            this.cfg.remote.baseUrl === cur.baseUrl
          ) {
            this.cfg.remote.token = refreshed.accessToken;
          }
          try {
            this.saveConfig();
          } catch (err) {
            console.warn('could not save renewed token:', err);
          }
        }
        return refreshed.accessToken;
      } finally {
        this.refreshInFlight.delete(profID);
      }
    })();
    this.refreshInFlight.set(profID, p);
    return p;
  }

  private async startSavedUserLinks(): Promise<void> {
    for (const p of this.cfg.savedProfiles ?? []) {
      if (p.kind === 'user-link' && p.token) {
        try {
          await this.startUserLink(p);
        } catch (err) {
          console.warn('could not start user link:', p.baseUrl, err);
        }
      }
    }
  }

  private async ensureUserLink(p: SavedProfile): Promise<void> {
    if (this.userLinkStates.has(p.id)) {
      // Already running; kick reauthorization if it was signed out.
      if (this.userLinkStates.get(p.id)?.state === 'signed-out') {
        await this.sidecar?.reauthorizeUserLink(p.linkId ?? '');
      }
      return;
    }
    await this.startUserLink(p);
  }

  private async startUserLink(p: SavedProfile): Promise<void> {
    if (!this.sidecar || !this.localInfo) {
      throw new Error('local hub is not running');
    }
    if (!p.linkId || !p.baseUrl) {
      throw new Error('invalid user link profile');
    }
    await this.sidecar.addUserLink(p.linkId, p.baseUrl);
  }

  private async stopUserLink(linkId: string): Promise<void> {
    for (const [profID, st] of this.userLinkStates) {
      if (st.linkId === linkId) this.userLinkStates.delete(profID);
    }
    if (this.sidecar) {
      await this.sidecar.removeUserLink(linkId);
    }
  }

  async checkPublishers(): Promise<void> {
    const todo = (this.cfg.savedProfiles ?? [])
      .filter((p) => (p.rootKeys?.length ?? 0) > 0 && Boolean(p.baseUrl))
      .map((p) => ({ id: p.id, baseUrl: p.baseUrl! }));
    for (const item of todo) {
      try {
        const disc = await discoverHubAuth(item.baseUrl, this.fetchFn);
        const keysRaw = disc.modules?.keys;
        if (!keysRaw?.length) continue;
        const adv = parseKeys(keysRaw.join(','));
        if (adv.length === 0) continue;
        this.applyAdvertised(item.id, disc.modules?.publisher ?? '', adv);
      } catch {}
    }
  }

  applyAdvertised(profileID: string, publisher: string, adv: string[]): void {
    const p = (this.cfg.savedProfiles ?? []).find((q) => q.id === profileID);
    if (!p) return;
    if (publisher) {
      p.publisher = publisher;
    } else {
      delete p.publisher;
    }
    const changed = !sameKeys(p.rootKeys, adv);
    if (changed) {
      delete p.rootKeys;
      p.pendingKeys = [...adv];
    }
    this.saveConfig();
    if (changed) {
      console.warn(`a hub's module publisher changed; asking before trusting it (${p.name})`);
      const ev: TrustEvent = {
        profileId: p.id,
        name: p.name,
        keys: [...adv],
      };
      if (publisher) ev.publisher = publisher;
      this.shell?.emit('sparrow:trust', ev);
    }
  }

  // dispatch invokes a bound host method by name, matching window.sparrowHost's contract.
  async dispatch(method: string, args: unknown[]): Promise<unknown> {
    if (!HOST_METHODS.includes(method as HostMethod)) {
      throw new Error(`unknown method ${method}`);
    }
    const fn = (this as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
    return await fn.apply(this, args);
  }
}

/// <reference lib="dom" />
// @aiviarium/sparrow-client/ui: Sparrow's built-in hub UI. It has the hub views, the connect dialog and a
// workspace that holds them.
//
// The main entry of this package has no UI; this subpath is opt-in. A hull shows the workspace before a shell
// module mounts, and a shell can mount any single view into its own DOM instead of writing it again. Every
// function reads a HubContext; build it from getters so a view always sees the current connection.
//
// Styling is in sparrow-ui.css next to this file (ensureStyles() loads it once). It is scoped to .sp-ui and themed
// by --sp-* custom properties, so a shell restyles a view by overriding those, or the sp-* classes.

import { cbor } from '@aiviarium/sparrow';
import { createComponent, createEffect, createRoot } from 'solid-js';
import { ensureStyles, esc } from '@crow/kit/common.js';
import type { LoadedModuleInfo } from '@aiviarium/sparrow-client';
import { cell } from '@crow/kit/cell.js';
import { appearance, ensureOutlet, mount, root as uiRoot } from '@crow/kit';
import { keyTaken, keyTarget, typingIn } from '@crow/kit/nav.js';
import { openLayers } from '@crow/kit/layers.js';
import { Immersive, type ImmersiveHandle } from './immersive.js';
import { useHubNodes, type HubScreen } from './hub-nodes.js';
import { NodesScreen, OverviewScreen, SecretsScreen, mountScreen, type ScreenComponent } from './hub-screens.js';
import { AccessScreen, AppSettingsScreen } from './settings-screens.js';
import { openConnect } from './connect-dialog.js';
import { Console, SwitcherPill } from './console.js';
import { phone } from '@crow/kit/phone.js';

export { BRAND, STYLESHEET, ensureStyles, esc, icon } from '@crow/kit/common.js';
// The UI contract for web modules (docs/ui.md): parts, the kit, fields, places and navigation.
export * from '@crow/kit';
export { openSignIn, friendlyError, type SignInOptions } from './sign-in.js';
export { mountTrustNotice, trustQuestions, trustFor, noticeText, type TrustQuestion } from './trust-notice.js';
export { keyIdOf, formatFingerprint, splitKeys } from './trust.js';
export {
  renderAccess,
  renderAppSettings,
  appSettings,
  editNode,
  commitConfig,
  formDialog,
  readGrants,
  withGrants,
  ConfigProblems,
  type AdminConfig,
  type AdminNode,
  type AdminLink,
  type AdminSnapshot,
  type Grant,
  type Problem,
  type AppSetting,
  type AppSettings,
} from './settings.js';

/** The part of a Sparrow session the views use. */
export interface HubSession {
  readonly peerSchema?: { facets: ReadonlyArray<HubFacet>; annotations?: Record<string, unknown> } | undefined;
  peerFacet(facet: string | number): unknown;
  call(facet: string | number, method: string | number, input?: unknown): Promise<unknown>;
  /** The round trip to the hub in milliseconds, measured with a Ping (a Session has it). */
  roundTrip?(timeoutMs?: number): Promise<number>;
}

export interface HubFacet {
  name: string;
  version?: string;
  implements?: Uint8Array | null;
  annotations?: Record<string, unknown>;
}

export interface ModuleRejection {
  id: string;
  version: string;
  reason?: string;
  error?: unknown;
}

/** The person signed in to the hub (docs/ui.md 5.7). */
export interface HubUser {
  readonly principal: string;
  readonly name?: string;
  readonly handle?: string;
  readonly avatar?: string;
}

export interface HubContext {
  /** The live session, or null while offline. */
  readonly session: HubSession | null;
  readonly status: 'connected' | 'connecting' | 'disconnected' | string;
  /** 'WT', 'WS', 'WT-Bridge' or 'OFFLINE'. */
  readonly transport: string;
  readonly endpoint?: string;
  /** The last connection error, if any. */
  readonly error?: string;
  readonly hub?: { name: string; url?: string; principal?: string; remote: boolean; user?: HubUser };
  /** An embedded local hub, when there is one (the desktop app). */
  readonly local?: { baseUrl?: string; webtransport?: string; websocket?: string };
  readonly configPath?: string;
  readonly modules?: { loaded: ReadonlyArray<LoadedModuleInfo>; errors: ReadonlyArray<ModuleRejection> };
  /** Saved hubs and how to switch them. Without it the connect dialog and the hub list are not offered. */
  readonly connections?: Connections;
  /** Opens the hub's own settings view, where a hub's web module shows this app's settings too. */
  readonly appSettingsView?: () => void;
}

export interface SavedHub {
  id: string;
  name: string;
  kind: string;
  baseUrl?: string;
  peer?: { url?: string };
  /** false when the hub is saved without a sign-in (after signing out); picking it then asks to sign in. */
  signedIn?: boolean;
  /** A user link's node ID on this computer's hub. */
  linkId?: string;
  /** A running user link's state: connecting, connected, offline or signed-out, with how it reaches the hub. */
  link?: { state: string; transport?: string; error?: string };
  /** Module publisher keys trusted for this hub's apps only, hex. */
  rootKeys?: string[];
  /** Keys the hub advertises now that are not trusted yet (its publisher changed). */
  pendingKeys?: string[];
  /** The publisher's name, as the hub gives it. */
  publisher?: string;
}

export interface PeerHub {
  id: string;
  url: string;
  credential?: string;
  pin?: string;
  webBaseUrl?: string;
  /** Authorization header the local hub sends when it fetches the peer's web modules. */
  webAuthHeader?: string;
}

export interface ParsedConnectString {
  kind: 'connect' | 'peer';
  url: string;
  name?: string;
  auth?: string;
  token?: string;
  rootKeys?: string[];
  id?: string;
  credential?: string;
  pin?: string;
  webBaseUrl?: string;
  /** On a connect link: the hub's link endpoint, so this computer's hub can link to it as well. */
  peerUrl?: string;
}

export interface AuthDiscovery {
  modes?: string[];
  oidc?: { issuer?: string };
  /** Who signs the hub's web modules: a name to show and the publisher's Ed25519 keys, hex. */
  modules?: { publisher?: string; keys?: string[] };
}

export interface Connections {
  readonly profiles: ReadonlyArray<SavedHub>;
  readonly activeProfileId?: string;
  /** Peer hubs federated into the local hub. */
  readonly peers: ReadonlyArray<PeerHub>;
  readonly remote?: { name?: string; baseUrl?: string; token?: string };
  readonly rootKey?: string;
  readonly oidcBrowser?: 'system' | 'local';
  /** Loopback port for sign-in redirects; 0 means any free port. */
  readonly oidcCallbackPort?: number;
  /** Trusted web module publisher keys, hex. */
  readonly rootKeys?: ReadonlyArray<string>;
  /** Where the app keeps its settings, to show. */
  readonly configPath?: string;
  /**
   * How a remote hub may be reached: 'direct' (this window talks to it) and 'local' (this computer's hub links to
   * it). The sign-in flow asks only when both are listed and the invite allows both. Defaults to both.
   */
  readonly routes?: ReadonlyArray<'direct' | 'local'>;
  parse(raw: string): Promise<ParsedConnectString>;
  discoverAuth(url: string): Promise<AuthDiscovery>;
  /** Resolves to an access token, or to undefined when sign-in continues in this window. */
  signIn(url: string, mode: 'system' | 'local', meta: { name: string; rootKey: string }): Promise<string | undefined>;
  /** Stops a sign-in that waits for the browser; signIn then rejects with "sign-in cancelled". */
  cancelSignIn?(): Promise<void>;
  /** Opens the waiting sign-in's page in the browser again. */
  reopenSignIn?(): Promise<void>;
  connectRemote(hub: { name: string; url: string; token: string; rootKey: string }): Promise<void>;
  /**
   * Brings a hub in through this computer's hub as the signed-in user (no link credential on the hub's side),
   * and switches the window to this computer's hub. Optional; without it "Through this computer" needs an invite
   * with a link credential.
   */
  addUserLink?(hub: { name: string; url: string; token: string; rootKey: string }): Promise<void>;
  addPeer?(peer: PeerHub, rootKey: string): Promise<void>;
  /**
   * Trusts module publisher keys for one saved hub's apps (profileId), or for this computer's own hub when it is
   * ''. With keyId, one of the keys must be the key it names, or it rejects. Without it no Trust action is offered.
   */
  trustHubKeys?(profileId: string, keys: string, keyId: string): Promise<void>;
  removePeer(id: string): Promise<void>;
  selectProfile(id: string): Promise<void>;
  /** Forgets a saved hub: its sign-in, its entry and, for a peer, the link. Leaves it first if it is in use. */
  deleteProfile(id: string): Promise<void>;
  /** Drops the sign-in of a saved hub but keeps it in the list. No id means the hub in use. */
  signOut?(id?: string): Promise<void>;
  useLocal(): Promise<void>;
  connectionString(): Promise<string>;
  /** Renames a saved hub. */
  renameProfile?(id: string, name: string): Promise<void>;
  /** Saves this app's settings as a whole. With it the workspace shows a Settings view. */
  updateSettings?(settings: { oidcBrowser: 'system' | 'local'; oidcCallbackPort: number; rootKeys: string[] }): Promise<void>;
}

/** An annotation value as text: CBOR bytes decoded, other values as JSON. */
export function annotationText(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v instanceof Uint8Array) {
    try {
      return annotationText(cbor.decode(v));
    } catch {
      return cbor.toHex(v);
    }
  }
  try {
    return JSON.stringify(v, (_k, x: unknown) => (x instanceof Uint8Array ? cbor.toHex(x) : typeof x === 'bigint' ? x.toString() : x));
  } catch {
    return String(v);
  }
}

/** True when the session can read the hub's admin config. */
export async function hasAdminAccess(session: HubSession | null | undefined): Promise<boolean> {
  if (!session || !session.peerFacet('sparrow.hub.admin')) return false;
  try {
    await session.call('sparrow.hub.admin', 'get', null);
    return true;
  } catch {
    return false;
  }
}

// -------------------------------------------------------------------------------------------------------------
// Views. Each one fills `el` and re-renders itself after its own actions.
// -------------------------------------------------------------------------------------------------------------

/** Status, connection details, the hub's facets and the web modules the hull loaded (OverviewScreen). */
export function renderOverview(el: HTMLElement, ctx: HubContext): Promise<void> {
  return mountScreen(el, OverviewScreen, ctx);
}

/** The hub's nodes, and the hubs linked into this computer's hub (NodesScreen). */
export function renderNodes(el: HTMLElement, ctx: HubContext): Promise<void> {
  return mountScreen(el, NodesScreen, ctx);
}

/** The secrets stored on the hub (SecretsScreen). */
export function renderSecrets(el: HTMLElement, ctx: HubContext): Promise<void> {
  return mountScreen(el, SecretsScreen, ctx);
}

/** A user link's state, in words: how it reaches the hub when connected, the reason when it is not. */
export function linkState(p: SavedHub): string {
  const dot = (tone: string, text: string, title = '') =>
    `<span class="sp-state" ${title ? `title="${esc(title)}"` : ''}><span class="sp-dot sp-dot--${tone}"></span>${esc(text)}</span>`;
  if (p.signedIn === false || p.link?.state === 'signed-out') return dot('warn', 'signed out', p.link?.error);
  switch (p.link?.state) {
    case 'connected':
      return dot('ok', p.link.transport ? `linked over ${p.link.transport}` : 'linked');
    case 'connecting':
      return dot('idle', 'connecting');
    case 'offline':
      return dot('danger', 'cannot reach it', p.link.error);
  }
  return dot('idle', 'not running');
}

// -------------------------------------------------------------------------------------------------------------
// Connect dialog
// -------------------------------------------------------------------------------------------------------------

export interface ConnectDialogOptions {
  tab?: 'quick' | 'manual' | 'saved';
  kind?: 'direct' | 'peer';
}


/**
 * Opens the connect dialog: paste a sparrow:// string, enter a hub by hand, or pick a saved hub.
 * Needs ctx.connections. Returns a function that closes it.
 */
/**
 * The saved hubs to offer as hubs of their own. A hub linked through this computer is not one: its facets are part
 * of this computer's hub, and Nodes & peers lists it.
 */
export function hubProfiles(profiles: ReadonlyArray<SavedHub> | undefined): SavedHub[] {
  return (profiles ?? []).filter((p) => p.kind !== 'user-link');
}

/** How a saved hub is reached, in words. */
export function kindLabel(kind: string): string {
  if (kind === 'direct') return 'direct';
  if (kind === 'peer' || kind === 'user-link') return 'via this computer';
  return kind;
}

export interface ConfirmOptions {
  title: string;
  text: string;
  confirm: string;
  danger?: boolean;
}

/** A small yes/no dialog: the kit's confirm (sparrow.confirm@1). Resolves true when the person confirms. */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  ensureStyles();
  ensureOutlet();
  return uiRoot.overlays.ask<boolean>('confirm', { title: opts.title, body: opts.text, confirm: opts.confirm, ...(opts.danger ? { danger: true } : {}) });
}

/** Asks, then forgets the saved hub. Resolves true when it was forgotten. */
export async function forgetHub(ctx: HubContext, p: SavedHub): Promise<boolean> {
  const ok = await confirmDialog({
    title: `Forget ${p.name}?`,
    text: p.kind === 'peer'
      ? 'It is unlinked from this computer and removed from your hubs. You need its link to add it again.'
      : 'You are signed out and it is removed from your hubs. You need its address to connect again.',
    confirm: 'Forget hub',
    danger: true,
  });
  if (ok) await ctx.connections!.deleteProfile(p.id);
  return ok;
}

/** Signs out of the hub in use (or the given saved hub) and keeps it in the list. */
export async function signOutHub(ctx: HubContext, id?: string): Promise<void> {
  await ctx.connections!.signOut!(id);
}

/** Opens the connect dialog (connect-dialog.tsx). Needs ctx.connections. Returns a function that closes it. */
export function openConnectDialog(ctx: HubContext, opts: ConnectDialogOptions = {}): () => void {
  ensureStyles();
  return openConnect(ctx, opts);
}

// -------------------------------------------------------------------------------------------------------------
// Workspace and switcher
// -------------------------------------------------------------------------------------------------------------

type ViewId = 'overview' | 'nodes' | 'secrets' | 'settings';
const VIEWS: Record<ViewId, { title: string; icon: string; sub: string; tab: string; admin?: boolean; app?: boolean; view: ScreenComponent }> = {
  overview: { title: 'Overview', icon: 'overview', sub: 'Status, facets and apps', tab: 'Hub', view: OverviewScreen },
  nodes: { title: 'Nodes & peers', icon: 'nodes', sub: 'What is attached', tab: 'Peers', view: NodesScreen },
  secrets: { title: 'Access & secrets', icon: 'key', sub: 'Who may do what', tab: 'Hub access', view: AccessScreen, admin: true },
  settings: { title: 'Settings', icon: 'sliders', sub: 'This app', tab: 'This app', view: AppSettingsScreen, app: true },
};

/** The hub views the person may open: access only for an admin, settings only where hubs can be switched. */
function viewsFor(ctx: HubContext, admin: boolean): ViewId[] {
  return (Object.keys(VIEWS) as ViewId[]).filter((id) => (!VIEWS[id].admin || admin) && (!VIEWS[id].app || !!ctx.connections));
}

/** Every screen, whether or not the person may open it now. */
const ALL_SCREENS: HubScreen[] = (Object.keys(VIEWS) as ViewId[]).map((id) => ({ id, ...VIEWS[id] }));

export interface RefreshOptions {
  /** Draw the current view again too. Without it only the status parts update, unless the session changed. */
  data?: boolean;
}

export interface Workspace {
  /**
   * Updates the workspace from the context. Status (dots, transport, hub list) updates in place; the
   * current view is drawn again only when its data can have changed: another session, `data: true` (after a
   * schema change, say) or the Refresh button. Its scroll position is kept either way.
   */
  refresh(opts?: RefreshOptions): Promise<void>;
  /** Stops following module places. The element is left as it is. */
  dispose(): void;
}

/**
 * The console: the hub and the navigation level in a sidebar, and what is shown beside it. The hub's screens are
 * subjects in the navigation tree with the nodes modules register (docs/ui.md 5); the Stage draws what is shown.
 */
export function mountWorkspace(el: HTMLElement, ctx: HubContext, opts: { onImmersive?: () => void; app?: { name: string; back: () => void } } = {}): Workspace {
  ensureStyles();
  ensureOutlet();
  el.className = 'sp-workspace';
  const tick = cell(0);
  const version = cell(0);
  const admin = cell(false);
  let drawnSession: HubSession | null | undefined;
  let first = true;
  const screens = (): HubScreen[] => viewsFor(ctx, admin.get()).map((id) => ({ id, ...VIEWS[id] }));
  const unhub = useHubNodes(ALL_SCREENS, { ctx, screens, version: () => version.get() });
  async function refresh(o: RefreshOptions = {}): Promise<void> {
    const session = ctx.session;
    if (session !== drawnSession || o.data) {
      drawnSession = session;
      admin.set(await hasAdminAccess(session));
      // The screen loads when it mounts, so the first refresh does not load it twice.
      if (!first) version.set(version.peek() + 1);
      first = false;
    }
    tick.set(tick.peek() + 1);
  }
  const unmount = mount(el, () =>
    createComponent(Console, {
      ctx,
      tick: () => tick.get(),
      onRefresh: () => void refresh({ data: true }),
      onImmersive: opts.onImmersive,
      app: opts.app,
    }),
  );
  void refresh({ data: true });
  return {
    refresh,
    dispose() {
      unmount();
      unhub();
    },
  };
}

/**
 * The immersive layer (immersive.tsx) in an element: Crow's default look. `onConsole` swaps it for the console;
 * `app` puts it over an app that owns the window, with a way back.
 */
export function mountImmersive(el: HTMLElement, ctx: HubContext, opts: { onConsole: () => void; app?: { name: string; back: () => void } }): Workspace {
  ensureStyles();
  ensureOutlet();
  el.classList.add('sp-ui', 'sp-imm-root');
  const admin = cell(false);
  const version = cell(0);
  let first = true;
  let handle: ImmersiveHandle | undefined;
  let drawnSession: HubSession | null | undefined;
  const screens = (): HubScreen[] => viewsFor(ctx, admin.get()).map((id) => ({ id, ...VIEWS[id] }));
  const unhub = useHubNodes(ALL_SCREENS, { ctx, screens, version: () => version.get() });
  const unmount = mount(el, () => createComponent(Immersive, { ctx, onConsole: opts.onConsole, app: opts.app, handle: (h: ImmersiveHandle) => (handle = h) }));
  async function refresh(o: RefreshOptions = {}): Promise<void> {
    const session = ctx.session;
    const changed = session !== drawnSession;
    if (changed || o.data) {
      drawnSession = session;
      admin.set(await hasAdminAccess(session));
      // The screen loads when it mounts, so the first refresh does not load it twice.
      if (!first) version.set(version.peek() + 1);
      first = false;
    }
    handle?.refresh(changed || !!o.data);
  }
  void refresh({ data: true });
  return {
    refresh,
    dispose() {
      unmount();
      unhub();
      el.classList.remove('sp-imm-root');
    },
  };
}

export type ShellMode = 'immersive' | 'console';
const MODE_KEY = 'sparrow.ui.mode';

/** The saved choice of renderer, else immersive. */
function savedMode(): ShellMode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === 'immersive' || saved === 'console') return saved;
  } catch {}
  return 'immersive';
}

export interface Shell extends Workspace {
  mode(): ShellMode;
  setMode(mode: ShellMode): void;
}

/**
 * The built-in UI in an element: the immersive renderer by default, or the console, the dense fallback for a screen
 * that is not used immersively. Ctrl+B swaps them and the choice is remembered. Both draw the same places, views and
 * hub screens. A phone always gets the immersive renderer, which is its shell: a console window that is made narrower
 * than the phone breakpoint switches to it, and back when it is widened again.
 */
export function mountShell(el: HTMLElement, ctx: HubContext, opts: { mode?: ShellMode } = {}): Shell {
  // The person's theme, accent, corners and density, kept on the device (kit/appearance.ts).
  appearance();
  let chosen: ShellMode = opts.mode ?? savedMode();
  const wanted = (): ShellMode => (phone() ? 'immersive' : chosen);
  let mode: ShellMode = wanted();
  let ws: Workspace;
  const start = () => {
    el.innerHTML = '';
    el.className = '';
    uiRoot.renderer.set(mode);
    ws = mode === 'immersive' ? mountImmersive(el, ctx, { onConsole: () => setMode('console') }) : mountWorkspace(el, ctx, { onImmersive: () => setMode('immersive') });
  };
  const show = (m: ShellMode) => {
    if (m === mode) return;
    mode = m;
    ws.dispose();
    start();
  };
  const setMode = (m: ShellMode) => {
    chosen = m;
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
    show(m);
  };
  // The immersive renderer takes Ctrl+B itself; the console's comes from here.
  const onKey = (e: KeyboardEvent) => {
    if (mode !== 'console' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'b') return;
    // Ctrl+B in a text field or editable is the field's (bold), as is a key an editor took (docs/ui.md 5.14).
    if (keyTaken(e) || typingIn(keyTarget(e))) return;
    const a = document.activeElement;
    if (a && a !== document.body && !el.contains(a)) return;
    e.preventDefault();
    setMode('immersive');
  };
  window.addEventListener('keydown', onKey);
  start();
  const stopWatching = createRoot((dispose) => {
    // The renderer mounts roots of its own, so it is started outside the effect's phase.
    createEffect(wanted, (m: ShellMode) => queueMicrotask(() => show(m)));
    return dispose;
  });
  return {
    refresh: (o) => ws.refresh(o),
    dispose() {
      stopWatching();
      window.removeEventListener('keydown', onKey);
      ws.dispose();
    },
    mode: () => mode,
    setMode,
  };
}

export interface SwitcherOptions {
  /** The app's element, which steps back while the shell is in front. Default: #sparrow-root. */
  app?: HTMLElement;
  /** The app's name, for "Back to …". */
  name?: string;
}

/**
 * For when a shell module owns the window: a pill in the corner, and Ctrl+. to tab out of the app into the shell's
 * immersive layer over it (Esc, Ctrl+. or Back returns). Ctrl+B there shows the console. Needs ctx.connections for
 * switching hubs. Returns a function that removes it.
 */
export function mountSwitcher(ctx: HubContext, opts: SwitcherOptions = {}): () => void {
  ensureStyles();
  const name = opts.name || 'app';
  const pill = document.createElement('div');
  pill.className = 'sp-ui sp-fab-host';
  document.body.appendChild(pill);
  const status = cell(ctx.status);
  const shown = cell(true);
  const unmountPill = mount(pill, () => createComponent(SwitcherPill, { status: () => status.get(), hidden: () => !shown.get(), onOpen: () => open() }));

  let over: { el: HTMLElement; ws: Workspace; timer: ReturnType<typeof setInterval>; mode: ShellMode } | undefined;
  const appEl = () => opts.app ?? document.getElementById('sparrow-root');
  // Windows fading out, disposed after the fade or at once when the switcher stops.
  const leaving = new Set<() => void>();
  const close = () => {
    if (!over) return;
    const o = over;
    over = undefined;
    clearInterval(o.timer);
    appEl()?.classList.remove('sp-tabbed');
    o.el.classList.add('sp-tabout--leaving');
    const done = () => {
      clearTimeout(t);
      leaving.delete(done);
      o.ws.dispose();
      o.el.remove();
    };
    const t = setTimeout(done, 160);
    leaving.add(done);
    shown.set(true);
    status.set(ctx.status);
  };
  const show = (mode: ShellMode) => {
    if (over) {
      over.ws.dispose();
      over.el.innerHTML = '';
    }
    const el = over?.el ?? document.createElement('div');
    if (!over) {
      el.className = 'sp-ui sp-tabout';
      document.body.appendChild(el);
    }
    const inner = document.createElement('div');
    inner.className = 'sp-tabout__inner';
    el.appendChild(inner);
    let ws: Workspace;
    if (mode === 'immersive') {
      ws = mountImmersive(inner, ctx, { onConsole: () => show('console'), app: { name, back: close } });
    } else {
      ws = mountWorkspace(inner, ctx, { onImmersive: () => show('immersive'), app: { name, back: close } });
    }
    const timer = over?.timer ?? setInterval(() => void over?.ws.refresh(), 1000);
    over = { el, ws, timer, mode };
  };
  const open = () => {
    if (over) return;
    appEl()?.classList.add('sp-tabbed');
    shown.set(false);
    show('immersive');
  };
  // Keys a field, an editor, a menu or a dialog took are theirs (docs/ui.md 5.14). Escape closes the app's window
  // only from the console itself: not from a text field, and not while the console has a panel or the side open,
  // which Escape closes first.
  const onKey = (e: KeyboardEvent) => {
    if (keyTaken(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const inText = typingIn(keyTarget(e));
    if (mod && e.key === '.') {
      e.preventDefault();
      if (over) close();
      else open();
    } else if (over?.mode === 'console' && e.key === 'Escape' && !mod && !inText && openLayers() === 0) {
      e.preventDefault();
      close();
    } else if (over?.mode === 'console' && mod && !e.shiftKey && e.key.toLowerCase() === 'b' && !inText) {
      e.preventDefault();
      show('immersive');
    }
  };
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    close();
    leaving.forEach((done) => done());
    unmountPill();
    pill.remove();
  };
}

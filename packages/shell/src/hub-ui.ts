/// <reference lib="dom" />
// The shell's built-in hub UI: the hub views, the connect dialog, and the workspace and switcher that hold them.
// Every function reads a HubContext; build it from getters so a view always sees the current connection.

import { bindDesktopSpelling, useSpellingPrefs } from './desktop-spelling.js';
import { cbor } from '@aiviarium/sparrow';
import { createElement } from 'react';
import { ensureStyles, esc } from '@crow/kit/common.js';
import type { LoadedModuleInfo } from '@aiviarium/sparrow-client';
import { cell } from '@crow/kit/cell.js';
import { appearance, ensureOutlet, mount, root as uiRoot } from '@crow/kit';
import { keyTaken, keyTarget, typingIn } from '@crow/kit/nav.js';
import { keepCustom, type HubPrefs } from '@crow/kit/nav-custom.js';
import { keepWidgetLayout } from '@crow/kit/widget-store.js';
import { createHomeBoard, homeBoard } from './home.js';
import { openLayers } from '@crow/kit/layers.js';
import { Shell as ShellView } from './frame.js';
import { layoutOf, type LayoutId } from './layouts.js';
import { useHubNodes, type HubScreen } from './hub-nodes.js';
import { NodesScreen, OverviewScreen, SecretsScreen, mountScreen, type ScreenComponent } from './hub-screens.js';
import type { Recorder } from './devtools.js';
import { DeveloperScreen } from './devtools-screen.js';
import type { HealthSource } from './health.js';
import { HealthScreen } from './health-screen.js';
export { healthKey, type HealthFinding, type HealthReport, type HealthSource, type HealthTable } from './health.js';
export { createRecorder, type CallRecord, type Recorder, type SchemaChange } from './devtools.js';
import { AccessScreen, AppearanceScreen, HubsScreen, SignInScreen } from './settings-screens.js';
import { openConnect } from './connect-dialog.js';
import { SwitcherPill } from './pill.js';
import { phone } from '@crow/kit/phone.js';

export { LAYOUTS, type LayoutId } from './layouts.js';

export { BRAND, STYLESHEET, ensureStyles, esc, icon } from '@crow/kit/common.js';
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

/** The person signed in to the hub. */
export interface HubUser {
  readonly principal: string;
  readonly name?: string;
  readonly handle?: string;
  readonly avatar?: string;
}

/**
 * A module the page runs: the hub's (source "hub") or one of the page's own integrations ("local"). `mounts` names
 * the interface it mounts on, when the page knows it (an integration for an interface); otherwise the facet says.
 */
export type ModuleInfo = LoadedModuleInfo & { readonly mounts?: string };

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
  readonly modules?: { loaded: ReadonlyArray<ModuleInfo>; errors: ReadonlyArray<ModuleRejection> };
  /** What the developer page shows: the calls made on the session and the schema's changes. */
  readonly devtools?: Recorder;
  /** The health sources the hub's integrations offer now (crow.health:<facet>); without it the health page says none do. */
  readonly health?: () => HealthSource[];
  /** Saved hubs and how to switch them. Without it the connect dialog and the hub list are not offered. */
  readonly connections?: Connections;
  /** Opens the hub's own settings view, where a hub's web module shows this app's settings too. */
  readonly appSettingsView?: () => void;
  /**
   * Settings the hub keeps for the person (the capability `sparrow.hub.prefs` a hub's web module offers), where the
   * shell keeps the navigation's arrangement. Without it the arrangement stays on the device.
   */
  readonly prefs?: HubPrefs;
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
  /** Where the hub is when its address redirected there; sign in and connect there instead. */
  url?: string;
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
  /** `replaces` is the address the hub was linked at before its name moved on to `url`: that link is replaced, not kept beside it. */
  addUserLink?(hub: { name: string; url: string; token: string; rootKey: string; replaces?: string }): Promise<void>;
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

/** Opens the connect dialog. Needs ctx.connections. Returns a function that closes it. */
export function openConnectDialog(ctx: HubContext, opts: ConnectDialogOptions = {}): () => void {
  ensureStyles();
  return openConnect(ctx, opts);
}

// -------------------------------------------------------------------------------------------------------------
// Workspace and switcher
// -------------------------------------------------------------------------------------------------------------

type ViewId = 'overview' | 'health' | 'developer' | 'nodes' | 'secrets' | 'settings' | 'hubs' | 'signin';
/** The headings of Settings' pages: this app's own, then the hub's (where modules add theirs). */
export const APP_GROUP = 'This app';
export const HUB_GROUP = 'Hub';
interface View {
  title: string;
  icon: string;
  sub: string;
  tab?: string;
  tabIcon?: string;
  admin?: boolean;
  /** Only where hubs can be switched (an app with connections). */
  app?: boolean;
  /** Only where the app's settings can be saved. */
  saves?: boolean;
  under?: string;
  /** A section of the root it heads, rather than a subject. */
  section?: boolean;
  order?: number;
  group?: string;
  keywords?: string[];
  view: ScreenComponent;
}
// Settings is the app's: its pages are this app's look, hubs and sign-in, then the hub's, which modules add to; the
// hub's details are one of them. Each page names the settings it holds, so a search finds the page by them.
const VIEWS: Record<ViewId, View> = {
  // Mesh is a section of the root: the machines, peers and hosts and how they connect, which modules add to.
  nodes: { title: 'Mesh', icon: 'network', sub: 'What is attached', tab: 'Peers', tabIcon: 'cable', section: true, view: NodesScreen },
  secrets: {
    title: 'Access & secrets',
    icon: 'key',
    sub: 'Who may do what',
    tab: 'Hub access',
    tabIcon: 'shield-check',
    under: 'settings',
    order: 85,
    group: HUB_GROUP,
    keywords: ['access', 'rules', 'secrets', 'permissions', 'roles'],
    view: AccessScreen,
    admin: true,
  },
  settings: {
    title: 'Settings',
    icon: 'settings',
    sub: 'This app',
    tab: 'Appearance',
    tabIcon: 'palette',
    group: APP_GROUP,
    keywords: ['theme', 'dark', 'light', 'accent', 'colour', 'color', 'corners', 'radius', 'density', 'icon labels', 'backdrop', 'wallpaper', 'background', 'layers', 'transparency', 'blur', 'darken', 'chrome', 'performance'],
    view: AppearanceScreen,
  },
  hubs: { title: 'Hubs', icon: 'globe', sub: 'Hubs this app connects to', under: 'settings', order: 1, group: APP_GROUP, keywords: ['hub', 'connect', 'switch', 'add a hub', 'address', 'sign out', 'forget'], view: HubsScreen, app: true },
  signin: { title: 'Sign-in', icon: 'log-in', sub: 'Sign-in and trusted publishers', under: 'settings', order: 2, group: APP_GROUP, keywords: ['sign in', 'browser', 'callback port', 'publisher', 'keys', 'trust'], view: SignInScreen, app: true, saves: true },
  overview: { title: 'About', icon: 'info', sub: 'Status, facets and apps', under: 'settings', order: 90, group: HUB_GROUP, keywords: ['status', 'facets', 'modules', 'version', 'transport'], view: OverviewScreen },
  health: { title: 'Health', icon: 'activity', sub: 'What is wrong, causes first, and a diagnostics bundle', under: 'settings', order: 89, group: HUB_GROUP, keywords: ['health', 'diagnostics', 'problems', 'errors', 'versions', 'quarantined', 'restarts', 'bundle', 'support'], view: HealthScreen },
  developer: { title: 'Developer', icon: 'code', sub: 'Session, calls, errors and schema changes', under: 'settings', order: 91, group: HUB_GROUP, keywords: ['devtools', 'debug', 'calls', 'errors', 'schema', 'session', 'inspect'], view: DeveloperScreen },
};

/** The hub views the person may open: access only for an admin, hubs and sign-in only where hubs can be switched. */
function viewsFor(ctx: HubContext, admin: boolean): ViewId[] {
  return (Object.keys(VIEWS) as ViewId[]).filter(
    (id) => (!VIEWS[id].admin || admin) && (!VIEWS[id].app || !!ctx.connections) && (!VIEWS[id].saves || !!ctx.connections?.updateSettings),
  );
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
 * The shell in an element: the hub's screens as nodes beside the ones modules register, and the frame that draws them
 * in the layout given. `app` puts it over an app that owns the window, with a way back.
 */
/** localStorage, where the page may use it. */
function deviceStore(): { get(k: string): string | null; set(k: string, v: string): void } | undefined {
  try {
    const ls = typeof localStorage === 'undefined' ? undefined : localStorage;
    return ls && typeof ls.getItem === 'function' ? { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) } : undefined;
  } catch {
    return undefined;
  }
}

function mountFrame(el: HTMLElement, ctx: HubContext, layout: LayoutId, app?: { name: string; back: () => void }): Workspace {
  ensureStyles();
  ensureOutlet();
  el.classList.add('sp-ui', 'sp-shell-root');
  const tick = cell(0);
  const admin = cell(false);
  const version = cell(0);
  let first = true;
  let drawnSession: HubSession | null | undefined;
  const screens = (): HubScreen[] => viewsFor(ctx, admin.peek()).map((id) => ({ id, ...VIEWS[id] }));
  const unhub = useHubNodes(ALL_SCREENS, { ctx, screens, version });
  // The person's arrangement of the navigation: on the device for this hub, and on the hub when it keeps it.
  const kept = keepCustom(uiRoot.nav, { key: `sparrow.ui.nav.custom:${ctx.hub?.url ?? 'local'}`, store: deviceStore() });
  kept.use(ctx.prefs);
  useSpellingPrefs(ctx.prefs);
  // Home's layout, the same way.
  const homeKept = keepWidgetLayout({ key: `sparrow.ui.home:${ctx.hub?.url ?? 'local'}`, prefsKey: 'home', device: deviceStore() });
  homeKept.use(ctx.prefs);
  const home = createHomeBoard(homeKept);
  homeBoard.set(home);
  // The shell reads Home's actions when it draws: editing changes them.
  let wasEditing = false;
  const offHome = home.subscribe(() => {
    if (home.editing() !== wasEditing) uiRoot.nav.refresh();
    wasEditing = home.editing();
  });
  async function refresh(o: RefreshOptions = {}): Promise<void> {
    kept.use(ctx.prefs);
    useSpellingPrefs(ctx.prefs);
    homeKept.use(ctx.prefs);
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
    createElement(ShellView, { ctx, tick, layout, onRefresh: () => void refresh({ data: true }), ...(app ? { app } : {}) }),
  );
  void refresh({ data: true });
  return {
    refresh,
    dispose() {
      unmount();
      unhub();
      kept.dispose();
      homeKept.dispose();
      offHome();
      home.dispose();
      if (homeBoard.peek() === home) homeBoard.set(undefined);
      el.classList.remove('sp-shell-root');
    },
  };
}

export interface Shell extends Workspace {
  /** The layout shown: the one asked for, or immersive on a phone. */
  layout(): LayoutId;
}

/**
 * Marks the page of Crow's desktop app, whose window has no frame (`data-frameless` on the root): what covers the app
 * bar, such as a full-window flow, then drags the window in its place.
 */
export function markFrameless(): void {
  if (typeof window !== 'undefined' && 'sparrowElectron' in window) document.documentElement.setAttribute('data-frameless', '');
}

/**
 * The built-in UI in an element: the workbench, or the layout `layout` names ("console" is read as the workbench). A
 * phone always shows the immersive layout, which is its shell.
 */
export function mountShell(el: HTMLElement, ctx: HubContext, opts: { layout?: string } = {}): Shell {
  // The person's theme, accent, corners, density and backdrop, kept on the device.
  appearance();
  markFrameless();
  bindDesktopSpelling();
  const layout = layoutOf(opts.layout) ?? 'workbench';
  const ws = mountFrame(el, ctx, layout);
  return { ...ws, layout: () => (phone() ? 'immersive' : layout) };
}

export interface SwitcherOptions {
  /** The app's element, which steps back while the shell is in front. Default: #sparrow-root. */
  app?: HTMLElement;
  /** The app's name, for "Back to …". */
  name?: string;
}

/**
 * For when a shell module owns the window: a pill in the corner, and Ctrl+. to tab out of the app into the shell over
 * it (Esc, Ctrl+. or Back returns). Needs ctx.connections for switching hubs. Returns a function that removes it.
 */
export function mountSwitcher(ctx: HubContext, opts: SwitcherOptions = {}): () => void {
  ensureStyles();
  const name = opts.name || 'app';
  const pill = document.createElement('div');
  pill.className = 'sp-ui sp-fab-host';
  document.body.appendChild(pill);
  const status = cell(ctx.status);
  const hidden = cell(false);
  const unmountPill = mount(pill, () => createElement(SwitcherPill, { status, hidden, onOpen: () => open() }));

  let over: { el: HTMLElement; ws: Workspace; timer: ReturnType<typeof setInterval> } | undefined;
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
    hidden.set(false);
    status.set(ctx.status);
  };
  const open = () => {
    if (over) return;
    appEl()?.classList.add('sp-tabbed');
    hidden.set(true);
    const el = document.createElement('div');
    el.className = 'sp-ui sp-tabout';
    document.body.appendChild(el);
    const inner = document.createElement('div');
    inner.className = 'sp-tabout__inner';
    el.appendChild(inner);
    const ws = mountFrame(inner, ctx, 'workbench', { name, back: close });
    over = { el, ws, timer: setInterval(() => void over?.ws.refresh(), 1000) };
  };
  // Keys a field, an editor, a menu or a dialog took are theirs. Escape closes the app's window only from the
  // workbench itself: not from a text field, and not while a panel or the side is open, which Escape closes first. On a
  // phone the immersive layout takes Escape a step up, and back to the app from its top.
  const onKey = (e: KeyboardEvent) => {
    if (keyTaken(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const inText = typingIn(keyTarget(e));
    if (mod && e.key === '.') {
      e.preventDefault();
      if (over) close();
      else open();
    } else if (over && !phone() && e.key === 'Escape' && !mod && !inText && openLayers() === 0) {
      e.preventDefault();
      close();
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

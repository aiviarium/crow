/// <reference lib="dom" />
// The sign-in flow: a full-window, step-by-step way into a hub, one question at a time.

import { ensureStyles, errText } from '@crow/kit/common.js';
import type { AuthDiscovery, Connections, HubContext, PeerHub, SavedHub } from './hub-ui.js';
import { openSignInView } from './sign-in-view.js';
import { formatFingerprint, keyIdOf, splitKeys } from './trust.js';

export interface SignInOptions {
  /** Start from this invite link or address instead of asking for one. */
  link?: string;
  /** Sign in to this hub directly, for example again after its session ended. */
  hub?: { url: string; name?: string; rootKey?: string };
  /** Why the flow opened. 'expired' says the session ended before asking to sign in again. */
  reason?: 'expired';
  /** What kept the hub in use from connecting, shown on the first step: a hub and a Crow whose versions do not fit. */
  problem?: Friendly;
  /** The person has to finish: there is no close button and Escape does nothing. */
  required?: boolean;
  /** Connect this way without asking, when it is possible (for example signing in again to a hub in use). */
  route?: 'direct' | 'local';
}

export type Step =
  | { kind: 'address'; value?: string; error?: Friendly }
  | { kind: 'busy'; title: string; text?: string }
  | { kind: 'signin'; target: Target; issuer: string; keyAllowed: boolean }
  | { kind: 'key'; target: Target; error?: string }
  | { kind: 'trust'; target: Target; publisher: string; keys: string[]; fingerprint: string; disc?: AuthDiscovery }
  | { kind: 'waiting'; target: Target }
  | { kind: 'route'; target: Target; viaKey: boolean }
  | { kind: 'link'; target: Target }
  | { kind: 'done'; name: string }
  | { kind: 'error'; error: Friendly; retry: () => void; back?: () => void };

export interface Target {
  /** The hub's web address, for connecting directly and for signing in. Empty for a link-only invite. */
  url: string;
  /** Set when this computer's hub can link to the hub (the invite carries a link credential). */
  peer?: PeerHub;
  name: string;
  host: string;
  token?: string;
  rootKey?: string;
  /** Set once the person answered the trust step (or there was nothing to ask). */
  trustDecided?: boolean;
  /** What the person typed, put back into the field when they go back. */
  typed?: string;
  /** The address asked first, when the hub's name sent it on to `url`: a link saved there is replaced. */
  movedFrom?: string;
}

export interface Friendly {
  title: string;
  text: string;
  detail?: string;
}

export const hostOf = (url: string): string => {
  try { return new URL(url).host; } catch { return url; }
};

const statusOf = (e: unknown): number | undefined => {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === 'number' ? s : undefined;
};

/** Says what went wrong in words a person can act on. The raw message goes into the details. */
export function friendlyError(e: unknown): Friendly {
  const detail = errText(e);
  const m = detail.toLowerCase();
  const status = statusOf(e);
  if (m.includes('sign-in timed out')) {
    return { title: 'Sign-in took too long', text: 'Nothing came back from the sign-in page. Start again when you’re ready.', detail };
  }
  if (status === 401 || status === 403 || /unauthenticated|unauthori[sz]ed|permission_denied|forbidden|access denied/.test(m)) {
    return { title: 'This account can’t use this hub', text: 'Ask whoever runs the hub to give you access, or sign in with a different account.', detail };
  }
  if (/not a sparrow|invalid (connect|sparrow|uri|url)|unsupported scheme|that doesn’t look/.test(m)) {
    return { title: 'That doesn’t look like a hub address', text: 'Paste the invite link or address exactly as you got it.', detail };
  }
  if (/fetch|network|refused|enotfound|no such host|timeout|timed out|dial|unreachable|econn|offline|failed to connect|does not advertise/.test(m)) {
    return { title: 'Can’t reach this hub', text: 'Check the address and your internet connection, then try again.', detail };
  }
  return { title: 'Something went wrong', text: 'Try again. If it keeps happening, send the details below to whoever runs the hub.', detail };
}

/** What the view does with the flow: draw a step, and leave. */
export interface SignInHooks {
  onStep(step: Step): void;
  onClose(): void;
}

/** The sign-in flow's steps, without any drawing: what each action does and which step comes next. */
export function createSignInFlow(conn: Connections, opts: SignInOptions, hooks: SignInHooks) {
  let step: Step = opts.problem ? { kind: 'address', error: opts.problem } : { kind: 'address' };
  let run = 0; // bumps when the person goes back or closes, so late results of an abandoned step are dropped
  let waitingFor: Target | null = null;

  const go = (next: Step) => {
    step = next;
    hooks.onStep(next);
  };

  const close = () => {
    run++;
    if (waitingFor) void conn.cancelSignIn?.();
    waitingFor = null;
    hooks.onClose();
  };

  // ----- actions -----

  const routes = conn.routes ?? ['direct', 'local'];

  // One invite covers both ways in: a connect link (optionally with peer fields), a peer link (optionally with
  // the hub's web address), or a plain address.
  async function toTarget(raw: string): Promise<Target> {
    const s = raw.trim();
    if (/^sparrow:\/\//i.test(s)) {
      const p = await conn.parse(s);
      const peerUrl = p.kind === 'peer' ? p.url : p.peerUrl;
      const url = (p.kind === 'peer' ? p.webBaseUrl : p.url) ?? '';
      const peer = peerUrl && p.id && p.credential ? { id: p.id, url: peerUrl, credential: p.credential, pin: p.pin ?? '' } : undefined;
      const name = p.name || (url ? hostOf(url) : p.id || hostOf(peerUrl ?? ''));
      return { url, peer, name, host: hostOf(url || peerUrl || ''), token: p.token, rootKey: p.rootKeys?.[0], typed: raw };
    }
    const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    let u: URL;
    try { u = new URL(url); } catch { throw new Error('That doesn’t look like a hub address'); }
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') throw new Error('That doesn’t look like a hub address');
    const base = u.href.replace(/\/+$/, '');
    return { url: base, name: hostOf(base), host: hostOf(base), typed: raw };
  }

  /** After the sign-in: ask how to connect when both ways are possible, else take the one there is. */
  async function proceed(t: Target, mine: number, viaKey = false): Promise<void> {
    const direct = routes.includes('direct') && Boolean(t.url);
    // Through this computer: with the invite's link credential, or as the signed-in user.
    const local = routes.includes('local') && Boolean(conn.addUserLink) && Boolean(t.url);
    if (direct && local && opts.route === 'local') await link(t);
    else if (direct && local && opts.route === 'direct') await connect(t, mine, viaKey);
    else if (direct && local) go({ kind: 'route', target: t, viaKey });
    else if (local) go({ kind: 'link', target: t });
    else if (direct) await connect(t, mine, viaKey);
    else go({ kind: 'error', error: { title: 'This invite doesn’t work here', text: 'This version of Crow can’t connect to the hub this way. Ask for a different invite link.' }, retry: () => go({ kind: 'address', value: t.typed }), back: () => go({ kind: 'address', value: t.typed }) });
  }

  async function begin(raw: string): Promise<void> {
    const mine = ++run;
    go({ kind: 'busy', title: 'Checking the link…' });
    try {
      const t = await toTarget(raw);
      if (mine !== run) return;
      if (!t.url) { await proceed(t, mine); return; } // link-only invite: nothing to sign in to
      await discover(t, mine);
    } catch (e) {
      if (mine === run) go({ kind: 'address', value: raw, error: friendlyError(e) });
    }
  }

  async function discover(t: Target, mine = ++run): Promise<void> {
    go({ kind: 'busy', title: `Finding ${t.host}…` });
    let disc: AuthDiscovery | undefined;
    try {
      disc = await conn.discoverAuth(t.url);
      // The hub's name may send it on to its real address: the rest of the sign-in goes there.
      if (disc?.url) t = { ...t, url: disc.url, movedFrom: t.movedFrom ?? t.url };
    } catch (e) {
      // An invite with a token can go ahead without it; there is just no publisher to show.
      if (mine !== run) return;
      if (!t.token) {
        go({ kind: 'error', error: friendlyError(e), retry: () => void discover(t), back: () => go({ kind: 'address', value: t.typed ?? t.url }) });
        return;
      }
    }
    if (mine !== run) return;
    if (!t.trustDecided && (await askTrust(t, disc, mine))) return;
    await afterTrust(t, disc, mine);
  }

  /**
   * Shows the hub's module publisher and asks to trust it, unless there is nothing to ask. Returns true when it
   * took over (the trust step or a refusal is showing). An invite's publisher key (rk) that the hub does not
   * advertise is refused: one of them is not what it claims.
   */
  async function askTrust(t: Target, disc: AuthDiscovery | undefined, mine: number): Promise<boolean> {
    const advertised = splitKeys(disc?.modules?.keys);
    const invited = splitKeys(t.rootKey);
    if (advertised.length && invited.length && !invited.every((k) => advertised.includes(k))) {
      go({
        kind: 'error',
        error: {
          title: 'This hub’s publisher doesn’t match the invite',
          text: 'The invite names a different app publisher than the hub does, so Crow won’t connect. Ask whoever runs the hub for a new invite.',
          detail: `invite: ${invited.join(', ')}\nhub: ${advertised.join(', ')}`,
        },
        retry: () => go({ kind: 'address' }),
        back: () => go({ kind: 'address', value: t.typed ?? t.url }),
      });
      return true;
    }
    const keys = advertised.length ? advertised : invited;
    if (!keys.length) return false;
    const saved = conn.profiles.find((p) => p.baseUrl === t.url && (p.rootKeys?.length ?? 0) > 0);
    if (saved && keys.every((k) => saved.rootKeys!.includes(k))) return false; // already trusted for this hub
    const fingerprint = formatFingerprint(await keyIdOf(keys[0]!));
    if (mine !== run) return true;
    go({ kind: 'trust', target: t, publisher: disc?.modules?.publisher?.trim() || t.name, keys, fingerprint, disc });
    return true;
  }

  async function afterTrust(t: Target, disc: AuthDiscovery | undefined, mine: number): Promise<void> {
    if (t.token) { await proceed(t, mine); return; }
    const modes = disc?.modes ?? [];
    if (disc?.oidc?.issuer) go({ kind: 'signin', target: t, issuer: disc.oidc.issuer, keyAllowed: modes.includes('bearer') });
    else if (modes.includes('bearer')) go({ kind: 'key', target: t });
    else await proceed(t, mine);
  }

  async function signIn(t: Target, mode: 'system' | 'local'): Promise<void> {
    const mine = ++run;
    if (mode === 'local') go({ kind: 'busy', title: 'Opening the sign-in page…' });
    else { waitingFor = t; go({ kind: 'waiting', target: t }); }
    try {
      const token = await conn.signIn(t.url, mode, { name: t.name, rootKey: t.rootKey ?? '' });
      waitingFor = null;
      if (mine !== run || !token) return; // closed, went back, or the page navigates to the in-window sign-in
      await proceed({ ...t, token }, mine);
    } catch (e) {
      waitingFor = null;
      if (mine !== run) return;
      if (errText(e).toLowerCase().includes('cancel')) { void discover(t); return; }
      go({ kind: 'error', error: friendlyError(e), retry: () => void signIn(t, mode), back: () => void discover(t) });
    }
  }

  async function connect(t: Target, mine: number, viaKey = false): Promise<void> {
    go({ kind: 'busy', title: `Connecting to ${t.name}…` });
    try {
      await conn.connectRemote({ name: t.name, url: t.url, token: t.token ?? '', rootKey: t.rootKey ?? '' });
      if (mine === run) finish(t.name);
    } catch (e) {
      if (mine !== run) return;
      const f = friendlyError(e);
      const auth = statusOf(e) === 401 || statusOf(e) === 403;
      if (auth && viaKey) { go({ kind: 'key', target: { ...t, token: undefined }, error: 'That key didn’t work. Check it and try again.' }); return; }
      go({ kind: 'error', error: f, retry: () => void (auth ? discover({ ...t, token: undefined }) : connect(t, ++run)), back: () => go({ kind: 'address', value: t.typed ?? t.url }) });
    }
  }

  async function openSaved(p: SavedHub): Promise<void> {
    const mine = ++run;
    const name = p.name || hostOf(p.baseUrl ?? '');
    if (p.signedIn === false && p.baseUrl) { await discover({ url: p.baseUrl, name, host: hostOf(p.baseUrl) }, mine); return; }
    go({ kind: 'busy', title: `Connecting to ${name}…` });
    try {
      await conn.selectProfile(p.id);
      if (mine === run) finish(name);
    } catch (e) {
      if (mine !== run) return;
      const url = p.baseUrl;
      const auth = statusOf(e) === 401 || statusOf(e) === 403;
      go({
        kind: 'error',
        error: auth ? { title: `Sign in to ${name} again`, text: 'Your session for this hub has ended.', detail: errText(e) } : friendlyError(e),
        retry: () => void (auth && url ? discover({ url, name, host: hostOf(url) }) : openSaved(p)),
        back: () => go({ kind: 'address' }),
      });
    }
  }

  async function link(t: Target): Promise<void> {
    const mine = ++run;
    go({ kind: 'busy', title: `Linking ${t.name} to this computer…` });
    try {
      // This computer's hub connects as the signed-in user.
      await conn.addUserLink!({ name: t.name, url: t.url, token: t.token ?? '', rootKey: t.rootKey ?? '', ...(t.movedFrom ? { replaces: t.movedFrom } : {}) });
      if (mine === run) finish(t.name);
    } catch (e) {
      if (mine === run) go({ kind: 'error', error: friendlyError(e), retry: () => void link(t), back: () => go({ kind: 'address', value: t.typed }) });
    }
  }

  function finish(name: string): void {
    const mine = run;
    go({ kind: 'done', name });
    setTimeout(() => { if (mine === run) close(); }, 900);
  }

  /** Back from the current step: where depends on the step and on how the flow was opened. */
  function back(): void {
    const s = step;
    run++;
    if (waitingFor) {
      void conn.cancelSignIn?.();
      waitingFor = null;
    }
    if (s.kind === 'error' && s.back) s.back();
    else if ((s.kind === 'key' || s.kind === 'signin' || s.kind === 'trust') && opts.hub && !opts.link) go({ kind: 'address' });
    else go({ kind: 'address', value: s.kind === 'signin' || s.kind === 'key' || s.kind === 'trust' ? (s.target.typed ?? s.target.url) : undefined });
  }

  /** Stops waiting for the browser and asks how to sign in again. */
  function cancelWaiting(t: Target): void {
    run++;
    void conn.cancelSignIn?.();
    waitingFor = null;
    void discover(t);
  }

  function useKey(t: Target, key: string): void {
    if (!key) go({ kind: 'key', target: t, error: 'Enter the key you were given.' });
    else void proceed({ ...t, token: key }, ++run, true);
  }

  /** The answer to the trust step: trust the publisher's keys for this hub's apps, or go on without. */
  function trust(s: Extract<Step, { kind: 'trust' }>, yes: boolean): void {
    void afterTrust({ ...s.target, rootKey: yes ? s.keys.join(',') : '', trustDecided: true }, s.disc, ++run);
  }

  function start(): void {
    if (opts.hub) void discover({ url: opts.hub.url, name: opts.hub.name || hostOf(opts.hub.url), host: hostOf(opts.hub.url), rootKey: opts.hub.rootKey });
    else if (opts.link) void begin(opts.link);
    else go(opts.problem ? { kind: 'address', error: opts.problem } : { kind: 'address' });
  }

  return {
    start,
    close,
    back,
    begin: (raw: string) => void begin(raw),
    openSaved: (p: SavedHub) => void openSaved(p),
    signIn: (t: Target, mode: 'system' | 'local') => void signIn(t, mode),
    useKey,
    trust,
    askKey: (t: Target) => go({ kind: 'key', target: t }),
    withoutKey: (t: Target) => void proceed(t, ++run),
    cancelWaiting,
    connect: (t: Target, viaKey: boolean) => void connect(t, ++run, viaKey),
    link: (t: Target) => void link(t),
    current: () => step,
  };
}

export type SignInFlow = ReturnType<typeof createSignInFlow>;

/** Opens the sign-in flow over the whole window. Needs ctx.connections. Returns a function that closes it. */
export function openSignIn(ctx: HubContext, opts: SignInOptions = {}): () => void {
  if (!ctx.connections) throw new Error('openSignIn needs ctx.connections');
  ensureStyles();
  return openSignInView(ctx, opts);
}

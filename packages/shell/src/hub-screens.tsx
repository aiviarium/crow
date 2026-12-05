/// <reference lib="dom" />
// The hub's own screens: overview, nodes and linked hubs, and secrets. Each keeps what it showed while it loads
// again, so a refresh does not empty the screen or lose its scroll position.

import { cbor } from '@aiviarium/sparrow';
import { Fragment, useCallback, useEffect, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { cx, errText } from '@crow/kit/common.js';
import { Actions, Badge, Button, Callout, Empty, Stat, State, Table, TextField, PasswordInput, root, copyText, tip, whenCut, type Column } from '@crow/kit';
import type { AdminSnapshot } from './settings.js';
import { AdminNodes, editNode } from './settings-screens.js';
import { openSignIn } from './sign-in.js';
import type { HubContext, SavedHub } from './hub-ui.js';
import { annotationText, hasAdminAccess, openConnectDialog, signOutHub } from './hub-ui.js';

/** A tag's whole text, while it is cut short. */
const cutTip = tip(whenCut());

export interface ScreenProps {
  ctx: HubContext;
  /** Bumped to load again: after a schema change or the Refresh button. */
  version?: number;
  /** Called after each load, done or failed. */
  onLoad?: () => void;
  /** Opens another of the shell's screens, such as `settings`, where hubs are switched and added. */
  open?: (screen: string) => void;
}

/** A screen of the hub. */
export type ScreenComponent = ComponentType<ScreenProps>;

/** Loads with `load` now and whenever `version` changes; the last result stays while the next one loads. */
export function useLoad<T>(props: ScreenProps, load: () => Promise<T>): { data: T | undefined; error: string; reload: () => void } {
  const [state, setState] = useState<{ data?: { v: T }; error: string; settled: number }>({ error: '', settled: 0 });
  const seqRef = useRef(0);
  const liveRef = useRef(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const onLoadRef = useRef(props.onLoad);
  onLoadRef.current = props.onLoad;

  useEffect(() => {
    liveRef.current = true;
    return () => {
      liveRef.current = false;
    };
  }, []);

  const run = useCallback(() => {
    const n = ++seqRef.current;
    loadRef.current().then(
      (v) => {
        if (!liveRef.current || n !== seqRef.current) return;
        setState((s) => ({ data: { v }, error: '', settled: s.settled + 1 }));
      },
      (e: unknown) => {
        if (!liveRef.current || n !== seqRef.current) return;
        setState((s) => ({ ...s, error: errText(e), settled: s.settled + 1 }));
      },
    );
  }, []);

  useEffect(() => {
    run();
  }, [props.version, run]);

  useEffect(() => {
    if (state.settled > 0) onLoadRef.current?.();
  }, [state.settled]);

  return { data: state.data?.v, error: state.error, reload: run };
}

/** A titled block with a count and actions at its end, around a card. */
/** A titled box on a screen; without a title (the page's own name already says it) it is the box alone. */
export function Section(p: { title?: string; count?: number | null; end?: ReactNode; children: ReactNode; card?: boolean }): ReactNode {
  return (
    <section className="sp-section">
      {p.title || p.end ? (
        <div className="sp-section__head">
          {p.title ? <h2 className="sp-section__title">{p.title}</h2> : null}
          {p.count != null ? <span className="sp-count">{p.count}</span> : null}
          <div className="sp-section__end">{p.end}</div>
        </div>
      ) : null}
      {p.card !== false ? <div className="sp-card">{p.children}</div> : p.children}
    </section>
  );
}

const statusTone = (s: string) => (s === 'connected' ? 'ok' : s === 'connecting' ? 'warn' : 'danger');

/** Runs an action that may fail, and shows why in a toast. */
async function attempt(f: () => Promise<unknown>): Promise<boolean> {
  try {
    await f();
    return true;
  } catch (e) {
    root.overlays.toast({ title: errText(e), tone: 'danger' });
    return false;
  }
}

// ---------- overview ----------

interface FacetRow {
  name: string;
  version: string;
  impl: string;
  implName?: string;
  anns: string[];
}

interface ModRow {
  id: string;
  version: string;
  ok: boolean;
  /** Where it came from: the hub, or this app's own build. */
  from?: string;
  /** What it mounts on (an interface, else a facet), or why it was refused. */
  details: string;
}

/** Status, connection details, the hub's facets and the web modules the hull loaded. */
export function OverviewScreen(props: ScreenProps): ReactNode {
  const view = useLoad(props, async () => {
    const ctx = props.ctx;
    const sess = ctx.session;
    let desktopInfo = '';
    if (sess?.peerFacet('desktop')) {
      try {
        desktopInfo = annotationText(await sess.call('desktop', 'info', null));
      } catch (e) {
        desktopInfo = errText(e);
      }
    }
    // sparrow.interfaces: interface hash -> [name, version], so an implements claim reads as what it is.
    const ifaceNames = new Map<string, string>();
    const named = sess?.peerSchema?.annotations?.['sparrow.interfaces'];
    if (named instanceof Map) {
      for (const [k, v] of named) {
        if (k instanceof Uint8Array && Array.isArray(v) && typeof v[0] === 'string') ifaceNames.set(cbor.toHex(k), typeof v[1] === 'string' && v[1] ? `${v[0]}@${v[1]}` : v[0]);
      }
    }
    const facets: FacetRow[] = (sess?.peerSchema?.facets ?? []).map((f) => {
      const impl = f.implements ? cbor.toHex(f.implements) : '';
      return { name: f.name, version: f.version ?? '', impl, implName: ifaceNames.get(impl), anns: Object.entries(f.annotations ?? {}).map(([k, v]) => `${k}=${annotationText(v)}`) };
    });
    const mods: ModRow[] = [
      ...(ctx.modules?.loaded ?? []).map((m) => {
        // An integration for an interface names it; a module of a facet that implements one reads as that interface.
        const facet = sess?.peerSchema?.facets?.find((f) => f.name === m.facet);
        const impl = facet?.implements ? ifaceNames.get(cbor.toHex(facet.implements)) : undefined;
        return { id: m.id, version: m.version, ok: true, from: m.source === 'local' ? 'This app' : 'Hub', details: m.mounts ?? (impl ? `${impl} (${m.facet})` : m.facet) };
      }),
      ...(ctx.modules?.errors ?? []).map((e) => ({ id: e.id, version: e.version, ok: false, details: e.reason ?? errText(e.error) })),
    ];
    const remote = Boolean(ctx.hub?.remote);
    const conn = ctx.connections;
    return {
      error: ctx.error,
      status: ctx.status,
      transport: ctx.transport,
      facets,
      mods,
      loaded: ctx.modules?.loaded.length ?? 0,
      rejected: ctx.modules?.errors.length ?? 0,
      remote,
      conn,
      active: conn?.profiles?.find((p) => p.id === conn.activeProfileId),
      props: [
        ['Hub', remote ? ctx.hub?.url : ctx.local ? 'Local embedded hub' : ctx.hub?.url],
        ['Endpoint', ctx.endpoint || ctx.hub?.url],
        ['Principal', ctx.hub?.principal],
        ['Name', ctx.hub?.user?.name],
        ['Local WebTransport', ctx.local?.webtransport],
        ['Local WebSocket', ctx.local?.websocket],
        ['desktop.info()', desktopInfo],
        ['Config file', ctx.configPath],
      ].filter((x): x is [string, string] => !!x[1]),
    };
  });

  const facetCols: Column<FacetRow>[] = [
    { key: 'name', title: 'Facet', render: (f) => <span className="sp-mono">{f.name}</span> },
    { key: 'version', title: 'Version', render: (f) => <span className="sp-mono sp-muted">{f.version}</span> },
    {
      key: 'impl',
      title: 'Implements',
      render: (f) =>
        f.impl ? (
          <span className={cx('sp-tag', { 'sp-mono': !f.implName })} data-tip={f.impl}>
            {f.implName ?? f.impl.slice(0, 16)}
          </span>
        ) : (
          <span className="sp-faint">–</span>
        ),
    },
    {
      key: 'anns',
      title: 'Annotations',
      render: (f) => (
        <div className="sp-chips">
          {f.anns.length ? (
            f.anns.map((t, i) => (
              <span key={i} className="sp-tag" ref={cutTip}>
                {t}
              </span>
            ))
          ) : (
            <span className="sp-faint">–</span>
          )}
        </div>
      ),
    },
  ];
  const modCols: Column<ModRow>[] = [
    { key: 'id', title: 'Module', render: (m) => <span className="sp-mono">{m.id}</span> },
    { key: 'version', title: 'Version', render: (m) => <span className="sp-mono sp-muted">{m.version}</span> },
    { key: 'from', title: 'From', render: (m) => <span className="sp-muted">{m.from ?? ''}</span> },
    { key: 'details', title: 'Mounts on', render: (m) => <span className={cx('sp-muted', { 'sp-mono': m.ok })}>{m.details}</span> },
    { key: 'state', title: 'State', render: (m) => <Badge tone={m.ok ? 'ok' : 'danger'}>{m.ok ? 'loaded' : 'rejected'}</Badge> },
  ];

  const d = view.data;
  if (!d) return view.error ? <Callout tone="danger">{view.error}</Callout> : null;

  return (
    <div className="sp-view-stack" data-screen="overview">
      {d.error ? (
        <Callout
          tone="danger"
          actions={
            props.ctx.connections && props.open ? (
              <Button size="sm" onClick={() => props.open!('hubs')}>
                Hubs
              </Button>
            ) : null
          }
        >
          Could not connect: {d.error}
        </Callout>
      ) : null}
      <div className="sp-stats">
        <Stat label="Status" value={<State tone={statusTone(d.status)}>{d.status}</State>} />
        <Stat label="Transport" value={d.transport} />
        <Stat label="Facets" value={d.facets.length} />
        <Stat
          label="Web modules"
          value={
            <>
              {d.loaded}
              {d.rejected ? (
                <>
                  {' '}
                  <Badge tone="danger">{d.rejected} rejected</Badge>
                </>
              ) : null}
            </>
          }
        />
      </div>
      <Section
        title="Connection"
        end={
          d.conn ? (
            // Switching back, and forgetting this hub, are in Settings with the other hubs.
            <Actions
              label="Connection actions"
              items={[
                { label: 'Copy connection string', icon: 'copy', run: () => void attempt(async () => copyText(await d.conn!.connectionString(), 'Connection string copied')) },
                ...(d.remote && d.active && d.conn.signOut ? [{ label: 'Sign out', icon: 'logout', run: () => void attempt(() => signOutHub(props.ctx)) }] : []),
              ]}
            />
          ) : null
        }
      >
        <dl className="sp-props">
          {d.props.map(([k, v]) => (
            <Fragment key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </Fragment>
          ))}
        </dl>
      </Section>
      <Section title="Facets" count={d.facets.length}>
        <Table label="Facets" rows={d.facets} rowKey={(f) => f.name} columns={facetCols} empty={<Empty title="No facets yet" />} />
      </Section>
      <Section title="Web modules" count={d.mods.length}>
        <Table label="Web modules" rows={d.mods} rowKey={(m) => `${m.ok ? 'ok' : 'no'}:${m.id}:${m.details}`} columns={modCols} empty={<Empty title="No web modules" />} />
      </Section>
    </div>
  );
}

// ---------- nodes and linked hubs ----------

/** A user link's state, in words: how it reaches the hub when connected, the reason when it is not. */
export function LinkState(p: { hub: SavedHub }): ReactNode {
  const h = p.hub;
  const s = (() => {
    if (h.signedIn === false || h.link?.state === 'signed-out') return { tone: 'warn' as const, text: 'signed out', title: h.link?.error };
    switch (h.link?.state) {
      case 'connected':
        return { tone: 'ok' as const, text: h.link.transport ? `linked over ${h.link.transport}` : 'linked' };
      case 'connecting':
        return { tone: 'neutral' as const, text: 'connecting' };
      case 'offline':
        return { tone: 'danger' as const, text: 'cannot reach it', title: h.link.error };
    }
    return { tone: 'neutral' as const, text: 'not running' };
  })();
  return (
    <span data-tip={s.title || undefined}>
      <State tone={s.tone}>{s.text}</State>
    </span>
  );
}

interface LinkRow {
  id: string;
  name: string;
  url: string;
  how: string;
  hub?: SavedHub;
}

/**
 * The hubs linked into this computer's hub, to manage: those linked as the signed-in person (user links) and those
 * linked with a peer invite. Linking one opens the sign-in flow on the "through this computer" route.
 */
export function LinkedHubs(p: { ctx: HubContext; reload: () => void }): ReactNode {
  const conn = p.ctx.connections!;
  const rows: LinkRow[] = [
    ...conn.profiles
      .filter((h) => h.kind === 'user-link')
      .map((h) => ({ id: `u:${h.id}`, name: h.name || h.baseUrl || h.id, url: h.baseUrl ?? '', how: 'As you', hub: h })),
    ...(conn.peers ?? []).map((h) => ({ id: `p:${h.id}`, name: h.id, url: h.url, how: 'Peer invite' })),
  ];
  const act = async (f: () => Promise<unknown>) => {
    if (await attempt(f)) p.reload();
  };
  const remove = (r: LinkRow) =>
    void act(async () => {
      const ok = r.hub
        ? await root.overlays.ask<boolean>('confirm', { title: `Remove ${r.name}?`, body: 'Its apps leave this computer.', confirm: 'Remove', danger: true })
        : await root.overlays.ask<boolean>('confirm', { title: `Remove ${r.name}?`, body: 'Adding it again needs its invite.', confirm: 'Remove', danger: true });
      if (!ok) return;
      if (r.hub) await conn.deleteProfile(r.hub.id);
      else await conn.removePeer(r.name);
    });
  const cols: Column<LinkRow>[] = [
    { key: 'name', title: 'Hub', render: (r) => <b>{r.name}</b> },
    { key: 'url', title: 'Address', render: (r) => <span className="sp-mono sp-muted">{r.url}</span> },
    { key: 'how', title: 'Linked', render: (r) => <span className="sp-muted">{r.how}</span> },
    { key: 'state', title: 'State', render: (r) => (r.hub ? <LinkState hub={r.hub} /> : <State tone="ok">linked</State>) },
    {
      key: 'act',
      title: '',
      align: 'end',
      render: (r) => (
        <span className="sp-actions">
          {r.hub?.signedIn === false ? (
            <Button variant="ghost" size="sm" icon="link" onClick={() => r.hub?.baseUrl && openSignIn(p.ctx, { hub: { url: r.hub.baseUrl, name: r.hub.name }, route: 'local' })}>
              Sign in
            </Button>
          ) : null}
          {r.hub && r.hub.signedIn !== false && conn.signOut ? (
            <Button variant="ghost" size="sm" icon="logout" onClick={() => void act(() => conn.signOut!(r.hub!.id))}>
              Sign out
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" icon="trash" onClick={() => remove(r)}>
            Remove
          </Button>
        </span>
      ),
    },
  ];
  return (
    <Section
      title="Linked hubs"
      count={rows.length}
      end={
        <>
          {conn.addPeer ? (
            <Button variant="ghost" size="sm" onClick={() => openConnectDialog(p.ctx, { tab: 'manual', kind: 'peer' })}>
              With a peer invite
            </Button>
          ) : null}
          <Button variant="primary" size="sm" icon="plus" onClick={() => openSignIn(p.ctx, { route: 'local' })}>
            Link a hub
          </Button>
        </>
      }
    >
      <Table label="Linked hubs" rows={rows} rowKey={(r) => r.id} columns={cols} empty={<Empty title="No linked hubs" />} />
    </Section>
  );
}

/**
 * The hub's nodes from sparrow.hub.admin, editable: add, edit, enable, disable and remove. On this computer's hub
 * the hubs linked into it come first. Without admin access it lists only those, when the context has connections.
 */
export function NodesScreen(props: ScreenProps): ReactNode {
  const [bump, setBump] = useState(0);
  const view = useLoad({ ctx: props.ctx, version: (props.version ?? 0) + bump, onLoad: props.onLoad }, async () => {
    const ctx = props.ctx;
    const sess = ctx.session;
    const conn = ctx.connections;
    let snap: AdminSnapshot | null = null;
    let loadErr = '';
    if (await hasAdminAccess(sess)) {
      try {
        snap = (await sess!.call('sparrow.hub.admin', 'get', null)) as AdminSnapshot;
      } catch (e) {
        loadErr = errText(e);
      }
    }
    const peersHere = !!conn && !ctx.hub?.remote;
    // A linked hub is a node of this hub too, but one the app runs: it is managed under Linked hubs, not here.
    const linked = new Set<string>(
      peersHere ? [...conn!.profiles.filter((p) => p.kind === 'user-link' && p.linkId).map((p) => p.linkId!), ...(conn!.peers ?? []).map((p) => p.id)] : [],
    );
    const shown = snap ? Object.keys(snap.config.nodes ?? {}).filter((id) => !linked.has(id)).length : 0;
    return { snap, loadErr, peersHere, linked, shown };
  });
  const reload = () => setBump((n) => n + 1);
  const d = view.data;
  if (!d) return view.error ? <Callout tone="danger">{view.error}</Callout> : null;
  return (
    <div className="sp-view-stack" data-screen="nodes">
      {d.loadErr ? <Callout tone="danger">{d.loadErr}</Callout> : null}
      {d.peersHere ? <LinkedHubs ctx={props.ctx} reload={reload} /> : null}
      {d.snap && props.ctx.session ? (
        <Section
          title="Nodes"
          count={d.shown}
          end={
            <Button size="sm" icon="plus" disabled={d.snap.state === 'pending'} onClick={() => void editNode(props.ctx.session!, d.snap!).then((ok) => ok && reload())}>
              Add node
            </Button>
          }
        >
          <AdminNodes sess={props.ctx.session} snap={d.snap} hidden={d.linked} reload={reload} />
        </Section>
      ) : null}
      {!d.snap && !d.peersHere && !d.loadErr ? (
        <Section title="Nodes">
          <Empty title="No access" />
        </Section>
      ) : null}
    </div>
  );
}

// ---------- secrets ----------

/** The secrets stored on the hub, from sparrow.hub.admin. Values are write-only. */
export function SecretsScreen(props: ScreenProps): ReactNode {
  const [bump, setBump] = useState(0);
  const view = useLoad({ ctx: props.ctx, version: (props.version ?? 0) + bump, onLoad: props.onLoad }, async () => {
    const sess = props.ctx.session;
    if (!sess) throw new Error('not connected');
    return ((await sess.call('sparrow.hub.admin', 'listSecrets', null)) as string[] | null) ?? [];
  });
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const reload = () => setBump((n) => n + 1);
  const save = async (ev: FormEvent) => {
    ev.preventDefault();
    const n = name.trim();
    if (!n || !value) return;
    if (await attempt(() => props.ctx.session!.call('sparrow.hub.admin', 'setSecret', { name: n, value: new TextEncoder().encode(value) }))) {
      setName('');
      setValue('');
      reload();
    }
  };
  const del = (n: string) => void attempt(() => props.ctx.session!.call('sparrow.hub.admin', 'deleteSecret', n)).then((ok) => ok && reload());
  return (
    <div className="sp-view-stack" data-screen="secrets">
      <Section title="Secrets" count={view.data?.length ?? null}>
        {view.error ? (
          <div className="sp-pad">
            <Callout tone="danger">{view.error}</Callout>
          </div>
        ) : null}
        <form className="sp-inline-form" onSubmit={(e) => void save(e)}>
          <TextField label="Name" value={name} onChange={setName} placeholder="Name, e.g. peer-eu" mono autoComplete="off" />
          <PasswordInput label="Value" value={value} onChange={setValue} placeholder="Value" />
          <Button variant="primary" type="submit">
            Set secret
          </Button>
        </form>
        <Table
          label="Secrets"
          rows={view.data ?? []}
          rowKey={(s) => s}
          columns={[
            { key: 'name', title: 'Name', render: (s: string) => <span className="sp-mono">{s}</span> },
            {
              key: 'act',
              title: '',
              align: 'end',
              render: (s: string) => (
                <Button variant="ghost" size="sm" icon="trash" onClick={() => del(s)}>
                  Delete
                </Button>
              ),
            },
          ]}
          empty={<Empty title="No secrets" />}
        />
      </Section>
    </div>
  );
}

// ---------- mounting into an element ----------

const mounted = new WeakMap<HTMLElement, { view: ScreenComponent; bump: (ctx: HubContext) => void; dispose: () => void; wait: (() => void)[] }>();

/** Takes down a screen mountScreen drew into the element. */
export function unmountScreen(el: HTMLElement): void {
  mounted.get(el)?.dispose();
  mounted.delete(el);
}

/**
 * Draws a screen into `el`, for code that mounts views into its own DOM. Drawing the same screen into the same
 * element again loads it again in place. Resolves once it has loaded.
 */
export function mountScreen(el: HTMLElement, view: ScreenComponent, ctx: HubContext): Promise<void> {
  if (!el.closest('.sp-ui')) el.classList.add('sp-ui');
  return new Promise<void>((resolve) => {
    const cur = mounted.get(el);
    if (cur && cur.view === view) {
      cur.wait.push(resolve);
      cur.bump(ctx);
      return;
    }
    cur?.dispose();
    el.textContent = '';
    const wait: (() => void)[] = [resolve];
    const r = createRoot(el);
    let version = 0;
    let currentCtx = ctx;
    const View = view;
    const draw = () => {
      r.render(<View ctx={currentCtx} version={version} onLoad={() => wait.splice(0).forEach((f) => f())} />);
    };
    const bump = (nextCtx: HubContext) => {
      currentCtx = nextCtx;
      version++;
      draw();
    };
    mounted.set(el, {
      view,
      bump,
      dispose: () => r.unmount(),
      wait,
    });
    draw();
  });
}

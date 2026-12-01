/// <reference lib="dom" />
// The hub's own screens as Solid components: overview, nodes and linked hubs, and secrets. Each loads what it
// shows from the HubContext when it mounts and again when `version` changes, keeping what it showed meanwhile, so
// a refresh does not empty the screen or lose its scroll position.

import { cbor } from '@aiviarium/sparrow';
import { For, Show, createComponent, createEffect, createSignal, onCleanup, type Component } from 'solid-js';
import { render, type JSX } from '@solidjs/web';
import { errText } from '@crow/kit/common.js';
import { Actions, Badge, Button, Callout, Empty, Stat, State, Table, TextField, PasswordInput, root, copyText, type Column } from '@crow/kit';
import type { AdminSnapshot } from './settings.js';
import { AdminNodes, editNode } from './settings-screens.js';
import { openSignIn } from './sign-in.js';
import type { HubContext, SavedHub } from './hub-ui.js';
import { annotationText, hasAdminAccess, openConnectDialog, signOutHub } from './hub-ui.js';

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
export type ScreenComponent = Component<ScreenProps>;

/** Loads with `load` now and whenever `version` changes; the last result stays while the next one loads. */
export function useLoad<T>(props: ScreenProps, load: () => Promise<T>): { data: () => T | undefined; error: () => string; reload: () => void } {
  const [data, setData] = createSignal<{ v: T } | undefined>(undefined);
  const [error, setError] = createSignal('');
  let seq = 0;
  let live = true;
  onCleanup(() => (live = false));
  const run = () => {
    const n = ++seq;
    load().then(
      (v) => {
        if (!live || n !== seq) return;
        setData({ v });
        setError('');
        props.onLoad?.();
      },
      (e: unknown) => {
        if (!live || n !== seq) return;
        setError(errText(e));
        props.onLoad?.();
      },
    );
  };
  createEffect(
    () => props.version,
    () => run(),
  );
  return { data: () => data()?.v, error, reload: run };
}

/** A titled block with a count and actions at its end, around a card. */
export function Section(p: { title: string; count?: number | null; end?: JSX.Element; children: JSX.Element; card?: boolean }): JSX.Element {
  return (
    <section class="sp-section">
      <div class="sp-section__head">
        <h2 class="sp-section__title">{p.title}</h2>
        <Show when={p.count != null}>
          <span class="sp-count">{p.count}</span>
        </Show>
        <div class="sp-section__end">{p.end}</div>
      </div>
      <Show when={p.card !== false} fallback={p.children}>
        <div class="sp-card">{p.children}</div>
      </Show>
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
  details: string;
}

/** Status, connection details, the hub's facets and the web modules the hull loaded. */
export function OverviewScreen(props: ScreenProps): JSX.Element {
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
      ...(ctx.modules?.loaded ?? []).map((m) => ({ id: m.id, version: m.version, ok: true, details: m.facet })),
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
    { key: 'name', title: 'Facet', render: (f) => <span class="sp-mono">{f.name}</span> },
    { key: 'version', title: 'Version', render: (f) => <span class="sp-mono sp-muted">{f.version}</span> },
    {
      key: 'impl',
      title: 'Implements',
      render: (f) =>
        f.impl ? (
          <span class={['sp-tag', { 'sp-mono': !f.implName }]} title={f.impl}>
            {f.implName ?? f.impl.slice(0, 16)}
          </span>
        ) : (
          <span class="sp-faint">–</span>
        ),
    },
    {
      key: 'anns',
      title: 'Annotations',
      render: (f) => (
        <div class="sp-chips">
          <For each={f.anns} fallback={<span class="sp-faint">–</span>}>
            {(t) => (
              <span class="sp-tag" title={t}>
                {t}
              </span>
            )}
          </For>
        </div>
      ),
    },
  ];
  const modCols: Column<ModRow>[] = [
    { key: 'id', title: 'Module', render: (m) => <span class="sp-mono">{m.id}</span> },
    { key: 'version', title: 'Version', render: (m) => <span class="sp-mono sp-muted">{m.version}</span> },
    { key: 'state', title: 'State', render: (m) => <Badge tone={m.ok ? 'ok' : 'danger'}>{m.ok ? 'loaded' : 'rejected'}</Badge> },
    { key: 'details', title: 'Details', render: (m) => <span class={['sp-muted', { 'sp-mono': !m.ok }]}>{m.details}</span> },
  ];

  return (
    <Show when={view.data()} fallback={<Show when={view.error()}>{(e) => <Callout tone="danger">{e()}</Callout>}</Show>}>
      {(d) => (
        <div class="sp-view-stack" data-screen="overview">
          <Show when={d().error}>
            {(e) => (
              <Callout
                tone="danger"
                actions={
                  <Show when={props.ctx.connections && props.open}>
                    <Button size="sm" onClick={() => props.open!('settings')}>
                      Hubs
                    </Button>
                  </Show>
                }
              >
                Could not connect: {e()}
              </Callout>
            )}
          </Show>
          <div class="sp-stats">
            <Stat label="Status" value={<State tone={statusTone(d().status)}>{d().status}</State>} />
            <Stat label="Transport" value={d().transport} />
            <Stat label="Facets" value={d().facets.length} />
            <Stat
              label="Web modules"
              value={
                <>
                  {d().loaded}
                  <Show when={d().rejected}>
                    {' '}
                    <Badge tone="danger">{d().rejected} rejected</Badge>
                  </Show>
                </>
              }
            />
          </div>
          <Section
            title="Connection"
            end={
              <Show when={d().conn}>
                {(conn) => (
                  // Switching back, and forgetting this hub, are in Settings with the other hubs.
                  <Actions
                    label="Connection actions"
                    items={[
                      { label: 'Copy connection string', icon: 'copy', run: () => void attempt(async () => copyText(await conn().connectionString(), 'Connection string copied')) },
                      ...(d().remote && d().active && conn().signOut ? [{ label: 'Sign out', icon: 'logout', run: () => void attempt(() => signOutHub(props.ctx)) }] : []),
                    ]}
                  />
                )}
              </Show>
            }
          >
            <dl class="sp-props">
              <For each={d().props}>
                {([k, v]) => (
                  <>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </>
                )}
              </For>
            </dl>
          </Section>
          <Section title="Facets" count={d().facets.length}>
            <Table
              label="Facets"
              rows={d().facets}
              key={(f) => f.name}
              columns={facetCols}
              empty={<Empty title="No facets yet" />}
            />
          </Section>
          <Section title="Web modules" count={d().mods.length}>
            <Table
              label="Web modules"
              rows={d().mods}
              key={(m) => `${m.ok ? 'ok' : 'no'}:${m.id}`}
              columns={modCols}
              empty={<Empty title="No web modules" />}
            />
          </Section>
        </div>
      )}
    </Show>
  );
}

// ---------- nodes and linked hubs ----------


/** A user link's state, in words: how it reaches the hub when connected, the reason when it is not. */
export function LinkState(p: { hub: SavedHub }): JSX.Element {
  const s = () => {
    const h = p.hub;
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
  };
  return (
    <span title={s().title ?? ''}>
      <State tone={s().tone}>{s().text}</State>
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
export function LinkedHubs(p: { ctx: HubContext; reload: () => void }): JSX.Element {
  const conn = () => p.ctx.connections!;
  const rows = (): LinkRow[] => [
    ...conn()
      .profiles.filter((h) => h.kind === 'user-link')
      .map((h) => ({ id: `u:${h.id}`, name: h.name || h.baseUrl || h.id, url: h.baseUrl ?? '', how: 'As you', hub: h })),
    ...(conn().peers ?? []).map((h) => ({ id: `p:${h.id}`, name: h.id, url: h.url, how: 'Peer invite' })),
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
      if (r.hub) await conn().deleteProfile(r.hub.id);
      else await conn().removePeer(r.name);
    });
  const cols: Column<LinkRow>[] = [
    { key: 'name', title: 'Hub', render: (r) => <b>{r.name}</b> },
    { key: 'url', title: 'Address', render: (r) => <span class="sp-mono sp-muted">{r.url}</span> },
    { key: 'how', title: 'Linked', render: (r) => <span class="sp-muted">{r.how}</span> },
    { key: 'state', title: 'State', render: (r) => (r.hub ? <LinkState hub={r.hub} /> : <State tone="ok">linked</State>) },
    {
      key: 'act',
      title: '',
      align: 'end',
      render: (r) => (
        <span class="sp-actions">
          <Show when={r.hub?.signedIn === false}>
            <Button variant="ghost" size="sm" icon="link" onClick={() => r.hub?.baseUrl && openSignIn(p.ctx, { hub: { url: r.hub.baseUrl, name: r.hub.name }, route: 'local' })}>
              Sign in
            </Button>
          </Show>
          <Show when={r.hub && r.hub.signedIn !== false && conn().signOut}>
            <Button variant="ghost" size="sm" icon="logout" onClick={() => void act(() => conn().signOut!(r.hub!.id))}>
              Sign out
            </Button>
          </Show>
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
      count={rows().length}
      end={
        <>
          <Show when={conn().addPeer}>
            <Button variant="ghost" size="sm" onClick={() => openConnectDialog(p.ctx, { tab: 'manual', kind: 'peer' })}>
              With a peer invite
            </Button>
          </Show>
          <Button variant="primary" size="sm" icon="plus" onClick={() => openSignIn(p.ctx, { route: 'local' })}>
            Link a hub
          </Button>
        </>
      }
    >
      <Table
        label="Linked hubs"
        rows={rows()}
        key={(r) => r.id}
        columns={cols}
        empty={<Empty title="No linked hubs" />}
      />
    </Section>
  );
}

/**
 * The hub's nodes from sparrow.hub.admin, editable: add, edit, enable, disable and remove. On this computer's hub
 * the hubs linked into it come first. Without admin access it lists only those, when the context has connections.
 */
export function NodesScreen(props: ScreenProps): JSX.Element {
  const [bump, setBump] = createSignal(0);
  const view = useLoad(
    {
      get ctx() {
        return props.ctx;
      },
      get version() {
        return (props.version ?? 0) + bump();
      },
      get onLoad() {
        return props.onLoad;
      },
    },
    async () => {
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
    },
  );
  const reload = () => setBump((n) => n + 1);
  return (
    <Show when={view.data()} fallback={<Show when={view.error()}>{(e) => <Callout tone="danger">{e()}</Callout>}</Show>}>
      {(d) => (
        <div class="sp-view-stack" data-screen="nodes">
          <Show when={d().loadErr}>{(e) => <Callout tone="danger">{e()}</Callout>}</Show>
          <Show when={d().peersHere}>
            <LinkedHubs ctx={props.ctx} reload={reload} />
          </Show>
          <Show when={d().snap && props.ctx.session}>
            <Section
              title="Nodes"
              count={d().shown}
              end={
                <Button size="sm" icon="plus" disabled={d().snap!.state === 'pending'} onClick={() => void editNode(props.ctx.session!, d().snap!).then((ok) => ok && reload())}>
                  Add node
                </Button>
              }
            >
              <AdminNodes sess={props.ctx.session!} snap={d().snap!} hidden={d().linked} reload={reload} />
            </Section>
          </Show>
          <Show when={!d().snap && !d().peersHere && !d().loadErr}>
            <Section title="Nodes">
              <Empty title="No access" />
            </Section>
          </Show>
        </div>
      )}
    </Show>
  );
}

// ---------- secrets ----------

/** The secrets stored on the hub, from sparrow.hub.admin. Values are write-only. */
export function SecretsScreen(props: ScreenProps): JSX.Element {
  const [bump, setBump] = createSignal(0);
  const view = useLoad(
    {
      get ctx() {
        return props.ctx;
      },
      get version() {
        return (props.version ?? 0) + bump();
      },
      get onLoad() {
        return props.onLoad;
      },
    },
    async () => {
      const sess = props.ctx.session;
      if (!sess) throw new Error('not connected');
      return ((await sess.call('sparrow.hub.admin', 'listSecrets', null)) as string[] | null) ?? [];
    },
  );
  const [name, setName] = createSignal('');
  const [value, setValue] = createSignal('');
  const reload = () => setBump((n) => n + 1);
  const save = async (ev: SubmitEvent) => {
    ev.preventDefault();
    const n = name().trim();
    if (!n || !value()) return;
    if (await attempt(() => props.ctx.session!.call('sparrow.hub.admin', 'setSecret', { name: n, value: new TextEncoder().encode(value()) }))) {
      setName('');
      setValue('');
      reload();
    }
  };
  const del = (n: string) => void attempt(() => props.ctx.session!.call('sparrow.hub.admin', 'deleteSecret', n)).then((ok) => ok && reload());
  return (
    <div class="sp-view-stack" data-screen="secrets">
      <Section title="Secrets" count={view.data()?.length ?? null}>
        <Show when={view.error()}>
          {(e) => (
            <div class="sp-pad">
              <Callout tone="danger">{e()}</Callout>
            </div>
          )}
        </Show>
        <form class="sp-inline-form" onSubmit={(e) => void save(e)}>
          <TextField label="Name" value={name()} onChange={setName} placeholder="Name, e.g. peer-eu" mono autoComplete="off" />
          <PasswordInput label="Value" value={value()} onChange={setValue} placeholder="Value" />
          <Button variant="primary" type="submit">
            Set secret
          </Button>
        </form>
        <Table
          label="Secrets"
          rows={view.data() ?? []}
          key={(s) => s}
          columns={[
            { key: 'name', title: 'Name', render: (s: string) => <span class="sp-mono">{s}</span> },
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

const mounted = new WeakMap<HTMLElement, { view: ScreenComponent; bump: () => void; dispose: () => void; wait: (() => void)[] }>();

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
      cur.bump();
      return;
    }
    cur?.dispose();
    el.textContent = '';
    const wait: (() => void)[] = [resolve];
    let setVersion!: (f: (n: number) => number) => void;
    const dispose = render(() => {
      const [version, set] = createSignal(0);
      setVersion = set;
      return createComponent(view, {
        ctx,
        get version() {
          return version();
        },
        onLoad: () => wait.splice(0).forEach((f) => f()),
      });
    }, el);
    mounted.set(el, { view, bump: () => setVersion((n) => n + 1), dispose, wait });
  });
}


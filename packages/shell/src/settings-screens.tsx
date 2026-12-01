/// <reference lib="dom" />
// The settings editors as Solid components: the hub's nodes and the node editor, access rules and secrets, and this
// app's settings. The data and the rules (commitConfig, grants, appSettings) stay in settings.ts, framework-free.

import { cbor } from '@aiviarium/sparrow';
import { For, Show, createSignal } from 'solid-js';
import { render, type JSX } from '@solidjs/web';
import { errText } from '@crow/kit/common.js';
import {
  Actions,
  Button,
  Callout,
  Checkbox,
  Dialog,
  Empty,
  Field,
  IconButton,
  PasswordInput,
  Segmented,
  Select,
  SettingRow,
  State,
  Switch,
  Table,
  TextField,
  Badge,
  root,
  type Column,
  AppearanceSettings,
} from '@crow/kit';
import { perfOn, setPerfOn } from './perf.js';
import { Section, useLoad, type ScreenProps } from './hub-screens.js';
import { ConfigProblems, adminReadable, commitConfig, readGrants, withGrants, type AdminConfig, type AdminLink, type AdminNode, type AdminSnapshot, type Grant } from './settings.js';
import type { HubContext, HubSession, SavedHub } from './hub-ui.js';
import { forgetHub, hubProfiles, kindLabel, signOutHub } from './hub-ui.js';
import { openSignIn } from './sign-in.js';

const ADMIN = 'sparrow.hub.admin';
const LEVELS = ['view', 'use', 'manage'] as const;
const NODE_ID = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const PRINCIPAL = /^(\*|(peer:[a-z0-9.-]+\/)?(user|group|node):[A-Za-z0-9._@-]+)$/;
const FACET_PATTERN = /^(\*|[A-Za-z0-9._/-]+(\.\*)?)$/;

/** What went wrong, with the hub's own list when it refused a change. */
export function Problems(p: { error: unknown }): JSX.Element {
  return (
    <Show when={p.error instanceof ConfigProblems ? (p.error as ConfigProblems) : undefined} fallback={<Callout tone="danger">{errText(p.error)}</Callout>}>
      {(e) => (
        <Callout tone="danger" title="The hub refused this change">
          <ul class="sp-problems">
            <For each={e().problems}>
              {(x) => (
                <li>
                  <span class="sp-mono">{x.path.join(' › ')}</span> {x.message}
                </li>
              )}
            </For>
          </ul>
        </Callout>
      )}
    </Show>
  );
}

/** Opens a view in a layer of its own until it calls done; resolves with what it gave. */
export function showDialog<T>(view: (done: (v: T) => void) => JSX.Element): Promise<T> {
  return new Promise<T>((resolve) => {
    const host = document.createElement('div');
    host.className = 'sp-ui';
    document.body.appendChild(host);
    let dispose = () => {};
    const done = (v: T) => {
      // After the dialog's own close has run, so focus goes back first.
      setTimeout(() => {
        dispose();
        host.remove();
      }, 0);
      resolve(v);
    };
    dispose = render(() => view(done), host);
  });
}

/** The secrets of cfg that a node's link names, by secret, with the node naming it. */
export function secretUsers(cfg: AdminConfig): Map<string, string> {
  const m = new Map<string, string>();
  for (const [id, n] of Object.entries(cfg.nodes ?? {})) m.set(n.link.variant === 'dial' ? n.link.value.credential : n.link.value, id);
  return m;
}

// ---------- the node editor ----------

/** Opens the node editor. Without id it adds a node. Resolves true when the hub took the change. */
export async function editNode(sess: HubSession, snap: AdminSnapshot, id?: string): Promise<boolean> {
  const secrets = ((await sess.call(ADMIN, 'listSecrets', null)) as string[] | null) ?? [];
  return showDialog<boolean>((done) => <NodeEditor sess={sess} snap={snap} id={id} secrets={secrets} done={done} />);
}

function NodeEditor(p: { sess: HubSession; snap: AdminSnapshot; id?: string; secrets: string[]; done: (ok: boolean) => void }): JSX.Element {
  const cur = p.id ? p.snap.config.nodes[p.id] : undefined;
  const dial0 = cur?.link.variant === 'dial' ? cur.link.value : undefined;
  const cred0 = cur ? (cur.link.variant === 'dial' ? cur.link.value.credential : cur.link.value) : '';
  const users = secretUsers(p.snap.config);
  const [open, setOpen] = createSignal(true);
  const [nid, setNid] = createSignal(p.id ?? '');
  const [mode, setMode] = createSignal<'credential' | 'dial'>(dial0 ? 'dial' : 'credential');
  const [url, setUrl] = createSignal(dial0?.url ?? '');
  const [pin, setPin] = createSignal(dial0 ? cbor.toHex(dial0.pin) : '');
  const [secret, setSecret] = createSignal(cred0);
  const [secretName, setSecretName] = createSignal(p.id && !cred0 ? `${p.id.replace(/\./g, '-')}-link` : '');
  const [named, setNamed] = createSignal(false);
  const [secretValue, setSecretValue] = createSignal('');
  const [peer, setPeer] = createSignal(!!cur?.peer);
  const [enabled, setEnabled] = createSignal(cur?.enabled !== false);
  const [error, setError] = createSignal<unknown>();
  const [busy, setBusy] = createSignal(false);
  const close = (ok: boolean) => {
    setOpen(false);
    p.done(ok);
  };
  const onId = (v: string) => {
    setNid(v);
    if (!named()) setSecretName(v ? `${v.replace(/\./g, '-')}-link` : '');
  };
  const save = async () => {
    setError(undefined);
    setBusy(true);
    let created = '';
    try {
      const id = nid().trim();
      if (!id) throw new Error('Give the node an ID.');
      if (!NODE_ID.test(id)) throw new Error('Use lowercase letters, digits, dashes and dots, like acme.charts.');
      if (!p.id && p.snap.config.nodes[id]) throw new Error(`There is already a node ${id}.`);
      let name = secret();
      if (!name) {
        name = secretName().trim();
        if (!name || !secretValue()) throw new Error('Name the new secret and give it a value.');
        await p.sess.call(ADMIN, 'setSecret', { name, value: new TextEncoder().encode(secretValue()) });
        created = name;
      }
      let link: AdminLink;
      if (mode() === 'dial') {
        const hex = pin().toLowerCase().replace(/[\s:]/g, '');
        if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('The certificate pin must be 64 hex characters.');
        link = { variant: 'dial', value: { url: url().trim(), pin: cbor.fromHex(hex), credential: name } };
      } else {
        link = { variant: 'credential', value: name };
      }
      const node: AdminNode = { ...(cur ?? {}), link };
      if (peer()) node.peer = true;
      else delete node.peer;
      if (enabled()) delete node.enabled;
      else node.enabled = false;
      const next = structuredClone(p.snap.config);
      next.nodes = { ...next.nodes, [id]: node };
      await commitConfig(p.sess, p.snap, next);
      close(true);
    } catch (e) {
      if (created) await p.sess.call(ADMIN, 'deleteSecret', created).catch(() => undefined);
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const options = () => [
    ...p.secrets.map((s) => {
      const user = users.get(s);
      const taken = !!user && user !== p.id;
      return { value: s, label: taken ? `${s} (used by ${user})` : s, disabled: taken };
    }),
  ];
  return (
    <Dialog
      open={open()}
      onClose={() => close(false)}
      title={p.id ? `Edit ${p.id}` : 'Add a node'}
      size="md"
      footer={
        <>
          <Button onClick={() => close(false)}>Cancel</Button>
          <Button variant="primary" busy={busy()} onClick={() => void save()}>
            {p.id ? 'Save' : 'Add node'}
          </Button>
        </>
      }
    >
      <form
        class="sp-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Node ID" for="sp-node-id">
          <TextField id="sp-node-id" value={nid()} onChange={onId} readOnly={!!p.id} placeholder="acme.charts" mono autoComplete="off" />
        </Field>
        <Field label="Connection">
          <Segmented
            value={mode()}
            onChange={(v) => setMode(v as 'credential' | 'dial')}
            label="Connection"
            options={[
              { value: 'credential', label: 'The node connects to this hub' },
              { value: 'dial', label: 'This hub connects to the node' },
            ]}
          />
        </Field>
        <Show when={mode() === 'dial'}>
          <Field label="Address" for="sp-node-url">
            <TextField id="sp-node-url" value={url()} onChange={setUrl} placeholder="https://node.example.com:4450/sparrow/wt" mono autoComplete="off" />
          </Field>
          <Field label="Certificate pin" for="sp-node-pin">
            <TextField id="sp-node-pin" value={pin()} onChange={setPin} placeholder="64 hex characters" mono autoComplete="off" />
          </Field>
        </Show>
        <Field label="Credential" for="sp-node-secret">
          <Select id="sp-node-secret" value={secret()} onChange={setSecret} options={options()} noneLabel="New secret…" label="Credential" />
        </Field>
        <Show when={!secret()}>
          <div class="sp-form__pair">
            <Field label="Secret name" for="sp-node-sname">
              <TextField
                id="sp-node-sname"
                value={secretName()}
                onChange={(v) => {
                  setNamed(true);
                  setSecretName(v);
                }}
                placeholder="acme-charts-link"
                mono
                autoComplete="off"
              />
            </Field>
            <Field label="Secret value" for="sp-node-svalue">
              <PasswordInput id="sp-node-svalue" value={secretValue()} onChange={setSecretValue} placeholder="A long random value" />
            </Field>
          </div>
        </Show>
        <div class="sp-checks">
          <Checkbox checked={peer()} onChange={setPeer} label="Another hub" />
          <Checkbox checked={enabled()} onChange={setEnabled} label="Enabled" />
        </div>
        <Show when={error()}>{(e) => <Problems error={e()} />}</Show>
      </form>
    </Dialog>
  );
}

// ---------- the nodes table ----------

/** The hub's nodes, but those in `hidden` (managed elsewhere, such as linked hubs), with their actions. */
export function AdminNodes(p: { sess: HubSession; snap: AdminSnapshot; hidden?: ReadonlySet<string>; reload: () => void }): JSX.Element {
  const [error, setError] = createSignal<unknown>();
  const rows = () =>
    Object.entries(p.snap.config.nodes ?? {})
      .filter(([id]) => !p.hidden?.has(id))
      .sort(([a], [b]) => a.localeCompare(b));
  const run = async (f: () => Promise<boolean | void>) => {
    setError(undefined);
    try {
      if ((await f()) !== false) p.reload();
    } catch (e) {
      setError(e);
    }
  };
  const toggle = (id: string) =>
    void run(async () => {
      const next = structuredClone(p.snap.config);
      const n = next.nodes[id]!;
      if (n.enabled === false) delete n.enabled;
      else n.enabled = false;
      await commitConfig(p.sess, p.snap, next);
    });
  const remove = (id: string) =>
    void run(async () => {
      const ok = await root.overlays.ask<boolean>('confirm', {
        title: `Remove ${id}?`,
        body: 'Its credential stays stored.',
        confirm: 'Remove node',
        danger: true,
      });
      if (!ok) return false;
      const next = structuredClone(p.snap.config);
      delete next.nodes[id];
      await commitConfig(p.sess, p.snap, next);
    });
  type Row = [string, AdminNode];
  const dialOf = (n: AdminNode) => (n.link.variant === 'dial' ? n.link.value : null);
  const cols: Column<Row>[] = [
    { key: 'id', title: 'ID', render: ([id]) => <span class="sp-mono">{id}</span> },
    { key: 'kind', title: 'Kind', render: ([, n]) => <Badge>{n.peer ? 'hub' : 'node'}</Badge> },
    { key: 'conn', title: 'Connection', render: ([, n]) => <span class="sp-mono sp-muted">{dialOf(n)?.url ?? 'connects in'}</span> },
    { key: 'cred', title: 'Credential', render: ([, n]) => <span class="sp-mono sp-muted">{dialOf(n)?.credential ?? (n.link.value as string)}</span> },
    { key: 'state', title: 'State', render: ([, n]) => <State tone={n.enabled === false ? 'neutral' : 'ok'}>{n.enabled === false ? 'disabled' : 'enabled'}</State> },
    {
      key: 'act',
      title: '',
      align: 'end',
      render: ([id, n]) => (
        <span class="sp-actions">
          <Button variant="ghost" size="sm" disabled={p.snap.state === 'pending'} onClick={() => toggle(id)}>
            {n.enabled === false ? 'Enable' : 'Disable'}
          </Button>
          <Button variant="ghost" size="sm" disabled={p.snap.state === 'pending'} onClick={() => void run(() => editNode(p.sess, p.snap, id))}>
            Edit
          </Button>
          <IconButton icon="trash" size="sm" label={`Remove ${id}`} disabled={p.snap.state === 'pending'} onClick={() => remove(id)} />
        </span>
      ),
    },
  ];
  return (
    <>
      <Show when={p.snap.state === 'pending'}>
        <div class="sp-pad">
          <Callout>A change is waiting to be confirmed</Callout>
        </div>
      </Show>
      <Show when={error()}>
        {(e) => (
          <div class="sp-pad">
            <Problems error={e()} />
          </div>
        )}
      </Show>
      <Table label="Nodes" rows={rows()} key={([id]) => id} columns={cols} empty={<Empty title="No nodes" />} />
    </>
  );
}

// ---------- access and secrets ----------

/** A rule being edited. Its fields are signals of their own, so typing does not draw the row again. */
interface GrantRow {
  key: number;
  principal: ReturnType<typeof createSignal<string>>;
  facet: ReturnType<typeof createSignal<string>>;
  level: ReturnType<typeof createSignal<Grant[2]>>;
}

/** The access policy (ref.policy) as rules edited in place and saved as a whole, and the hub's secrets. */
export function AccessScreen(props: ScreenProps): JSX.Element {
  const [bump, setBump] = createSignal(0);
  const reload = () => setBump((n) => n + 1);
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
      const snap = await adminReadable(sess);
      if (!sess || !snap) return null;
      let secrets: string[] = [];
      let secretsErr = '';
      try {
        secrets = ((await sess.call(ADMIN, 'listSecrets', null)) as string[] | null) ?? [];
      } catch (e) {
        secretsErr = errText(e);
      }
      let grants: Grant[] = [];
      let policyErr = '';
      try {
        grants = readGrants(snap.config);
      } catch (e) {
        policyErr = `The stored policy could not be read: ${errText(e)}`;
      }
      return { sess, snap, secrets, secretsErr, grants, policyErr, users: secretUsers(snap.config) };
    },
  );
  return (
    <Show when={view.data() !== undefined || view.error()} fallback={null}>
      <Show
        when={view.data()}
        fallback={
          <div class="sp-view-stack" data-screen="access">
            <Section title="Access">
              <Show when={view.error()} fallback={<Empty title="No access" />}>
                {(e) => <Callout tone="danger">{e()}</Callout>}
              </Show>
            </Section>
          </div>
        }
      >
        {(d) => (
          <div class="sp-view-stack" data-screen="access">
            <Rules sess={d().sess} snap={d().snap} grants={d().grants} policyErr={d().policyErr} reload={reload} />
            <Secrets sess={d().sess} secrets={d().secrets} error={d().secretsErr} users={d().users} reload={reload} />
          </div>
        )}
      </Show>
    </Show>
  );
}

function Rules(p: { sess: HubSession; snap: AdminSnapshot; grants: Grant[]; policyErr: string; reload: () => void }): JSX.Element {
  let next = 0;
  const row = ([principal, facet, level]: Grant): GrantRow => ({ key: next++, principal: createSignal(principal), facet: createSignal(facet), level: createSignal<Grant[2]>(level) });
  const toRows = (gs: Grant[]): GrantRow[] => gs.map(row);
  const [rows, setRows] = createSignal(toRows(p.grants));
  const [error, setError] = createSignal<unknown>();
  const [bad, setBad] = createSignal<Set<string>>(new Set());
  const [busy, setBusy] = createSignal(false);
  const current = (): Grant[] => rows().map((r) => [r.principal[0]().trim(), r.facet[0]().trim(), r.level[0]()]);
  const dirty = () => JSON.stringify(current()) !== JSON.stringify(p.grants);
  const save = async () => {
    const wrong = new Set<string>();
    for (const r of rows()) {
      if (!PRINCIPAL.test(r.principal[0]().trim())) wrong.add(`${r.key}:p`);
      if (!FACET_PATTERN.test(r.facet[0]().trim())) wrong.add(`${r.key}:f`);
    }
    setBad(wrong);
    if (wrong.size) {
      setError(new Error('Who is user:<id>, group:<name>, node:<id> or * for everyone. Facets is a facet name, a prefix like acme.* or * for all.'));
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await commitConfig(p.sess, p.snap, withGrants(p.snap.config, current()));
      p.reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const cols: Column<GrantRow>[] = [
    {
      key: 'p',
      title: 'Who',
      render: (r) => <TextField value={r.principal[0]()} onChange={r.principal[1]} label="Who" placeholder="user:alice, group:ops or *" invalid={bad().has(`${r.key}:p`)} mono autoComplete="off" />,
    },
    {
      key: 'f',
      title: 'Facets',
      render: (r) => <TextField value={r.facet[0]()} onChange={r.facet[1]} label="Facets" placeholder="*, acme.charts or acme.*" invalid={bad().has(`${r.key}:f`)} mono autoComplete="off" />,
    },
    {
      key: 'l',
      title: 'Level',
      render: (r) => <Select value={r.level[0]()} onChange={(v) => r.level[1](v as Grant[2])} label="Level" options={LEVELS.map((l) => ({ value: l }))} />,
    },
    { key: 'x', title: '', align: 'end', render: (r) => <IconButton icon="trash" size="sm" label="Remove rule" onClick={() => setRows(rows().filter((x) => x.key !== r.key))} /> },
  ];
  return (
    <Section
      title="Access"
      end={
        <>
          <Button variant="ghost" size="sm" icon="plus" onClick={() => setRows([...rows(), row(['', '*', 'use'])])}>
            Add rule
          </Button>
          <Show when={dirty()}>
            <Button variant="ghost" size="sm" onClick={() => setRows(toRows(p.grants))}>
              Discard
            </Button>
            <Button variant="primary" size="sm" busy={busy()} onClick={() => void save()}>
              Save changes
            </Button>
          </Show>
        </>
      }
    >
      <Show when={p.policyErr}>
        <div class="sp-pad">
          <Callout tone="danger">{p.policyErr}</Callout>
        </div>
      </Show>
      <Show when={error()}>
        {(e) => (
          <div class="sp-pad">
            <Problems error={e()} />
          </div>
        )}
      </Show>
      <Table label="Access rules" rows={rows()} key={(r) => String(r.key)} columns={cols} phone="table" empty={<Empty title="No rules: administrators only" />} />
    </Section>
  );
}

function Secrets(p: { sess: HubSession; secrets: string[]; error: string; users: Map<string, string>; reload: () => void }): JSX.Element {
  const [name, setName] = createSignal('');
  const [value, setValue] = createSignal('');
  const [error, setError] = createSignal(p.error);
  const store = async (ev: SubmitEvent) => {
    ev.preventDefault();
    const n = name().trim();
    if (!n || !value()) return;
    try {
      await p.sess.call(ADMIN, 'setSecret', { name: n, value: new TextEncoder().encode(value()) });
      p.reload();
    } catch (e) {
      setError((e as { code?: string }).code === 'already_exists' ? `${n} already exists` : errText(e));
    }
  };
  const del = async (n: string) => {
    try {
      await p.sess.call(ADMIN, 'deleteSecret', n);
      p.reload();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <Section title="Secrets" count={p.secrets.length}>
      <Show when={error()}>
        {(e) => (
          <div class="sp-pad">
            <Callout tone="danger">{e()}</Callout>
          </div>
        )}
      </Show>
      <form class="sp-inline-form" onSubmit={(e) => void store(e)}>
        <TextField label="Name" value={name()} onChange={setName} placeholder="Name, e.g. peer-eu" mono autoComplete="off" />
        <PasswordInput label="Value" value={value()} onChange={setValue} placeholder="Value" />
        <Button variant="primary" type="submit">
          Store secret
        </Button>
      </form>
      <Table
        label="Secrets"
        rows={p.secrets}
        key={(s) => s}
        columns={[
          { key: 'name', title: 'Name', render: (s: string) => <span class="sp-mono">{s}</span> },
          { key: 'used', title: 'Used by', render: (s: string) => <span class="sp-mono sp-muted">{p.users.get(s) ?? '–'}</span> },
          {
            key: 'x',
            title: '',
            align: 'end',
            render: (s: string) => (p.users.has(s) ? null : <IconButton icon="trash" size="sm" label={`Delete ${s}`} onClick={() => void del(s)} />),
          },
        ]}
        empty={<Empty title="No secrets" />}
      />
    </Section>
  );
}

// ---------- this app's settings ----------

let loads = 0;

/** Settings of this app: the hubs, display, sign-in and publisher keys. Sign-in and keys save together. */
export function AppSettingsScreen(props: ScreenProps): JSX.Element {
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
      const conn = props.ctx.connections;
      return { conn, n: ++loads };
    },
  );
  const [perf, setPerf] = createSignal(perfOn());
  return (
    <div class="sp-view-stack" data-screen="settings">
      <Show when={props.ctx.connections ? view.data() : undefined} keyed>
        {(_d) => <HubsSection ctx={props.ctx} reload={() => setBump((n) => n + 1)} />}
      </Show>
      <Show when={props.ctx.appSettingsView}>
        <Callout
          actions={
            <Button size="sm" onClick={() => props.ctx.appSettingsView?.()}>
              Open there
            </Button>
          }
        >
          Also in {props.ctx.hub?.name ?? 'the hub'}’s Settings
        </Callout>
      </Show>
      <Show when={props.ctx.connections?.updateSettings}>
      <Section title="Display">
        <SettingRow label="Show performance" for="sp-perf-toggle">
          <Switch
            id="sp-perf-toggle"
            checked={perf()}
            onChange={(v) => {
              setPerf(v);
              setPerfOn(v);
            }}
          />
        </SettingRow>
      </Section>
      </Show>
      <Section title="Appearance">
        <div class="sp-appearance-pad">
          <AppearanceSettings />
        </div>
      </Section>
      <Show when={view.data()?.conn?.updateSettings ? view.data() : undefined} keyed>
        {(_d) => <ConnectionSettings ctx={props.ctx} reload={() => setBump((n) => n + 1)} />}
      </Show>
    </div>
  );
}

/**
 * The one place hubs are switched, added and removed (spec/ui.md 5.12): this computer's hub and the saved ones. The
 * shells point here when a hub can't be reached or none is linked.
 */
function HubsSection(p: { ctx: HubContext; reload: () => void }): JSX.Element {
  const conn = p.ctx.connections!;
  const [error, setError] = createSignal('');
  type Row = { id: string; name: string; addr: string; how: string; current: boolean; hub?: SavedHub };
  const remote = () => !!p.ctx.hub?.remote;
  const rows = (): Row[] => [
    ...(p.ctx.local ? [{ id: '\u0000local', name: 'This computer', addr: p.ctx.local.baseUrl ?? '', how: 'embedded', current: !remote() }] : []),
    ...hubProfiles(conn.profiles).map((h) => ({
      id: h.id,
      name: h.name,
      addr: h.baseUrl ?? h.peer?.url ?? '',
      how: h.signedIn === false ? 'signed out' : kindLabel(h.kind),
      current: h.id === conn.activeProfileId && (remote() || h.kind !== 'direct'),
      hub: h,
    })),
  ];
  const attempt = async (f: () => Promise<unknown>) => {
    setError('');
    try {
      await f();
      p.reload();
    } catch (e) {
      setError(errText(e));
    }
  };
  const use = (r: Row) => {
    const h = r.hub;
    if (!h) return void attempt(() => conn.useLocal());
    // A hub saved without a sign-in goes through the sign-in flow instead of failing.
    if (h.signedIn === false && h.baseUrl) openSignIn(p.ctx, { hub: { url: h.baseUrl, name: h.name } });
    else void attempt(() => conn.selectProfile(h.id));
  };
  const rename = (h: SavedHub) =>
    void root.overlays
      .ask<string | undefined>('prompt', { title: 'Rename hub', field: { key: 'name', kind: 'text', title: 'Name', required: true, default: h.name }, confirm: 'Rename' })
      .then((name) => {
        const n = typeof name === 'string' ? name.trim() : '';
        if (n) void attempt(() => conn.renameProfile!(h.id, n));
      });
  const actions = (r: Row) => [
    ...(r.current ? [] : [{ label: r.hub?.signedIn === false ? 'Sign in' : 'Switch', icon: 'arrow-right', run: () => use(r) }]),
    ...(r.hub && conn.renameProfile ? [{ label: 'Rename', icon: 'pencil', run: () => rename(r.hub!) }] : []),
    ...(r.hub && r.current && r.hub.signedIn !== false && conn.signOut ? [{ label: 'Sign out', icon: 'logout', run: () => void attempt(() => signOutHub(p.ctx, r.hub!.id)) }] : []),
    ...(r.hub ? [{ label: 'Forget', icon: 'trash', danger: true, run: () => void forgetHub(p.ctx, r.hub!).then((ok) => ok && p.reload()) }] : []),
  ];
  const cols: Column<Row>[] = [
    { key: 'name', title: 'Hub', render: (r) => (r.current ? <State tone={p.ctx.status === 'connected' ? 'ok' : 'danger'}>{r.name}</State> : r.name) },
    { key: 'addr', title: 'Address', render: (r) => <span class="sp-mono sp-muted">{r.addr}</span> },
    { key: 'how', title: 'Route', render: (r) => <Badge>{r.how}</Badge> },
    { key: 'x', title: '', align: 'end', render: (r) => <Actions items={actions(r)} max={1} label={`${r.name} actions`} /> },
  ];
  return (
    <Section
      title="Hubs"
      end={
        <Button variant="primary" size="sm" icon="plus" onClick={() => openSignIn(p.ctx)}>
          Add a hub
        </Button>
      }
    >
      <Show when={error()}>{(e) => <Callout tone="danger">{e()}</Callout>}</Show>
      <Table
        label="Hubs"
        rows={rows()}
        key={(r) => r.id}
        columns={cols}
        onOpen={(r) => !r.current && use(r)}
        empty={
          <Empty title="No hubs yet" actions={<Button variant="primary" icon="plus" onClick={() => openSignIn(p.ctx)}>Add a hub</Button>} />
        }
      />
    </Section>
  );
}

function ConnectionSettings(p: { ctx: ScreenProps['ctx']; reload: () => void }): JSX.Element {
  const conn = p.ctx.connections!;
  const browser0 = conn.oidcBrowser ?? 'system';
  const port0 = conn.oidcCallbackPort ? String(conn.oidcCallbackPort) : '';
  const keys0 = [...(conn.rootKeys ?? [])];
  let next = 0;
  const [mode, setMode] = createSignal<'system' | 'local'>(browser0);
  const [port, setPort] = createSignal(port0);
  // Each key's text is a signal of its own, so typing does not draw its row again.
  const keyRow = (k: string) => ({ key: next++, value: createSignal(k) });
  const [keys, setKeys] = createSignal(keys0.map(keyRow));
  const [error, setError] = createSignal('');
  const [badPort, setBadPort] = createSignal(false);
  const [badKeys, setBadKeys] = createSignal<Set<number>>(new Set());
  const state = () => JSON.stringify([mode(), port().trim(), keys().map((k) => k.value[0]().trim().toLowerCase())]);
  const original = JSON.stringify([browser0, port0, keys0.map((k) => k.trim().toLowerCase())]);
  const keysChanged = () => JSON.stringify(keys().map((k) => k.value[0]().trim().toLowerCase()).filter(Boolean)) !== JSON.stringify(keys0.map((k) => k.trim().toLowerCase()));
  const save = async () => {
    setError('');
    const text = port().trim();
    const num = text ? Number(text) : 0;
    const portBad = !Number.isInteger(num) || num < 0 || num > 65535 || (num > 0 && num < 1024);
    const wrong = new Set(keys().filter((k) => k.value[0]().trim() && !/^[0-9a-fA-F]{64}$/.test(k.value[0]().trim())).map((k) => k.key));
    setBadPort(portBad);
    setBadKeys(wrong);
    if (portBad) return setError('The callback port must be empty or between 1024 and 65535.');
    if (wrong.size) return setError('A publisher key is 64 hex characters.');
    try {
      await conn.updateSettings!({ oidcBrowser: mode(), oidcCallbackPort: num, rootKeys: keys().map((k) => k.value[0]().trim().toLowerCase()).filter(Boolean) });
      p.reload();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <Section title="Sign-in">
        <div class="sp-pad sp-form">
          <Field label="Open sign-in pages">
            <Segmented
              value={mode()}
              onChange={(v) => setMode(v as 'system' | 'local')}
              label="Open sign-in pages"
              options={[
                { value: 'system', label: 'In my browser' },
                { value: 'local', label: 'In this window' },
              ]}
            />
          </Field>
          <Field label="Callback port" for="sp-callback-port">
            <TextField id="sp-callback-port" value={port()} onChange={setPort} placeholder="any" mono invalid={badPort()} />
          </Field>
        </div>
      </Section>
      <Section
        title="Trusted publishers"
        count={keys().length}
        end={
          <Button variant="ghost" size="sm" icon="plus" onClick={() => setKeys([...keys(), keyRow('')])}>
            Add key
          </Button>
        }
      >
        <div class="sp-list">
          <For each={keys()} fallback={<div class="sp-pad sp-muted sp-small">No keys</div>}>
            {(k) => (
              <div class="sp-list__row">
                <TextField
                  value={k.value[0]()}
                  onChange={k.value[1]}
                  label="Publisher key"
                  placeholder="64 hex characters"
                  mono
                  invalid={badKeys().has(k.key)}
                  autoComplete="off"
                />
                <IconButton icon="trash" size="sm" label="Remove key" onClick={() => setKeys(keys().filter((x) => x.key !== k.key))} />
              </div>
            )}
          </For>
        </div>
      </Section>
      <Show when={state() !== original || error()}>
        <div class="sp-savebar">
          <span class="sp-muted">{keysChanged() ? 'Unsaved; applies after a restart' : 'Unsaved changes'}</span>
          <Show when={error()}>{(e) => <Callout tone="danger">{e()}</Callout>}</Show>
          <Button size="sm" onClick={() => p.reload()}>
            Discard
          </Button>
          <Button variant="primary" size="sm" onClick={() => void save()}>
            Save
          </Button>
        </div>
      </Show>
      <Show when={conn.configPath}>
        <p class="sp-muted sp-small">
          Settings file: <span class="sp-mono">{conn.configPath}</span>
        </p>
      </Show>
    </>
  );
}

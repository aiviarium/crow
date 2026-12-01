/// <reference lib="dom" />
// An in-memory hub for the playground: a context the shells accept, and sample places with records and views, so
// both shells run with no hub. Nothing leaves the page; calls to the hub's own facets fail the way an empty hub's do.

import { createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Actions, Button, Callout, Empty, Props, RailButton, Rows, State, Table, ViewRail, root, shellUi, type ActionItem, type PlaceRecord, type Tone } from '@crow/kit';
import { cbor } from '@aiviarium/sparrow';
import type { Connections, HubContext, HubFacet, HubSession, SavedHub } from '../hub-ui.js';
import type { AdminConfig } from '../settings.js';
import { MACHINES } from './pages.js';

const FACETS: HubFacet[] = [
  { name: 'sparrow.web', version: '1.0.0' },
  { name: 'sparrow.hub.admin', version: '1.0.0' },
  { name: 'playground.machines', version: '0.1.0', annotations: { 'web.module': 'playground' } },
  { name: 'playground.projects', version: '0.1.0' },
];

// An admin facet kept in memory, so the playground shows the node, access and secret editors working.
let revision = 1;
let config: AdminConfig = {
  nodes: {
    'acme.charts': { link: { variant: 'credential', value: 'charts-link' }, peer: true },
    'lab.gpu': { link: { variant: 'dial', value: { url: 'https://gpu.lab.example:4450/sparrow/wt', pin: new Uint8Array(32).fill(7), credential: 'gpu-link' } }, enabled: false },
  },
  extensions: { 'ref.policy': cbor.encode([['user:ada', '*', 'manage'], ['group:ops', 'playground.*', 'use']]) },
};
const secrets = new Set(['charts-link', 'gpu-link', 'spare-key']);

async function adminCall(method: string, input: unknown): Promise<unknown> {
  switch (method) {
    case 'get':
      return { revision, config, state: 'active' };
    case 'listSecrets':
      return [...secrets].sort();
    case 'setSecret': {
      const name = (input as { name: string }).name;
      if (secrets.has(name)) throw Object.assign(new Error(`${name} exists`), { code: 'already_exists' });
      secrets.add(name);
      return null;
    }
    case 'deleteSecret':
      secrets.delete(input as string);
      return null;
    case 'validate':
      return [];
    case 'commit':
      config = (input as { config: AdminConfig }).config;
      return ++revision;
    case 'confirm':
      return null;
  }
  throw new Error(`sparrow.hub.admin.${method}: the playground hub has no such call`);
}

const session: HubSession = {
  peerSchema: { facets: FACETS },
  peerFacet: (f) => FACETS.find((x) => x.name === f),
  call: async (facet, method, input) => {
    if (facet === 'sparrow.hub.admin') return adminCall(String(method), input);
    throw new Error(`${String(facet)}.${String(method)}: the playground hub has no such call`);
  },
  roundTrip: async () => 1,
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nothing = async (): Promise<never> => {
  throw new Error('The playground hub cannot do that.');
};

/** Saved hubs and this app's settings, kept in memory. */
const connections = {
  profiles: [
    { id: 'cloud', name: 'cloud', kind: 'direct', baseUrl: 'https://hub.cloud.example' },
    { id: 'lab', name: 'lab', kind: 'user-link', baseUrl: 'https://lab.example', signedIn: true, linkId: 'lab', link: { state: 'connected', transport: 'WebTransport' } },
  ],
  peers: [],
  oidcBrowser: 'system',
  oidcCallbackPort: 0,
  rootKeys: ['3f9a0c1d2e4b5a6978c0d1e2f3a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6'],
  // Sign-in can be walked end to end: a host with "sso" in its name signs in with OIDC (it waits a moment, as the
  // browser would), any other asks for an access key, and every key but "wrong" works.
  parse: async (raw: string) => {
    const u = new URL(raw.replace(/^sparrow:/, 'https:'));
    const url = u.searchParams.get('url');
    if (!url) throw new Error('This invite link has no hub address.');
    return { kind: 'connect' as const, url, name: u.searchParams.get('name') ?? undefined, auth: u.searchParams.get('auth') ?? undefined };
  },
  discoverAuth: async (url: string) => {
    await wait(300);
    return /sso/.test(url) ? { modes: ['oidc', 'bearer'], oidc: { issuer: 'https://id.playground.test' } } : { modes: ['bearer'] };
  },
  signIn: async () => {
    await wait(1200);
    return 'playground-token';
  },
  connectRemote: async (hub: { name: string; url: string; token: string }) => {
    await wait(300);
    if (hub.token === 'wrong') throw Object.assign(new Error('unauthenticated'), { status: 401 });
    if (!connections.profiles.some((p) => p.baseUrl === hub.url)) {
      (connections.profiles as SavedHub[]).push({ id: `p${connections.profiles.length + 1}`, name: hub.name, kind: 'direct', baseUrl: hub.url });
    }
    root.overlays.toast({ title: `Connected to ${hub.name}`, tone: 'ok' });
  },
  removePeer: nothing,
  selectProfile: nothing,
  deleteProfile: nothing,
  useLocal: nothing,
  connectionString: async () => 'sparrow://playground',
  renameProfile: async (id: string, name: string) => {
    const p = connections.profiles.find((x) => x.id === id);
    if (p) p.name = name;
  },
  updateSettings: async (v: { oidcBrowser: 'system' | 'local'; oidcCallbackPort: number; rootKeys: string[] }) => {
    Object.assign(connections, v);
  },
} as unknown as Connections & { profiles: SavedHub[] };

/** The context the shells draw: connected, signed in, with one module loaded. */
export const FAKE_CONTEXT: HubContext = {
  session,
  status: 'connected',
  transport: 'OFFLINE',
  endpoint: 'memory://playground',
  hub: { name: 'Playground', url: 'memory://playground', principal: 'user:ada', remote: false, user: { principal: 'user:ada', name: 'Ada Lovelace', handle: 'ada' } },
  modules: { loaded: [], errors: [] },
  connections,
};

const TONE: Record<string, Tone> = { running: 'ok', stopped: 'neutral', error: 'danger' };

const PROJECTS = [
  { id: 'p1', name: 'Website', owner: 'ada', machines: 3, updated: '2 hours ago' },
  { id: 'p2', name: 'Data pipeline', owner: 'grace', machines: 5, updated: 'yesterday' },
  { id: 'p3', name: 'Mobile app', owner: 'alan', machines: 1, updated: 'last week' },
];

const PEOPLE = [
  { id: 'ada', name: 'Ada Lovelace', handle: '@ada', role: 'admin' },
  { id: 'grace', name: 'Grace Hopper', handle: '@grace', role: 'member' },
  { id: 'alan', name: 'Alan Turing', handle: '@alan', role: 'member' },
];

const GROUPS = [
  { id: 'ops', name: 'Operations', about: 'Runs the machines', members: ['ada', 'grace'] },
  { id: 'dev', name: 'Developers', about: 'Builds the projects', members: ['grace', 'alan'] },
  { id: 'guests', name: 'Guests', about: 'Can look, not touch', members: [] as string[] },
];

const HOSTS = [
  { id: 'h1', name: 'atelier', state: 'online', type: 'managed', address: 'fd7a::12', rookeryd: '0.31.0' },
  { id: 'h2', name: 'basement-nas', state: 'online', type: 'enrolled', address: 'fd7a::31', rookeryd: '0.29.4' },
  { id: 'h3', name: 'travel-laptop', state: 'offline', type: 'enrolled', address: 'fd7a::44', rookeryd: '0.31.0' },
];
const HOST_TONE: Record<string, Tone> = { online: 'ok', offline: 'danger' };

/**
 * Hosts entered as scopes, after Rookery's: a host has views under three lenses, a record head with four actions and
 * a remote desktop that fills the stage and puts its own tools on the view rail.
 */
function registerHosts(ui: ReturnType<typeof shellUi>, say: (title: string) => () => void): void {
  const hostActions = (name: string) => [
    { label: 'Rename', icon: 'pencil', run: say(`Rename ${name}`) },
    { label: 'Labels', icon: 'tag', run: say(`Labels of ${name}`) },
    { label: 'Update rookeryd', icon: 'download', run: say(`Updating rookeryd on ${name}`) },
    { label: 'Remove', icon: 'trash', danger: true, run: () => void ui.confirm({ title: `Remove ${name}?`, danger: true, confirm: 'Remove' }) },
  ];
  ui.place({
    id: 'hosts',
    label: 'Hosts',
    icon: 'monitor',
    order: 4,
    noun: 'host',
    enters: true,
    count: () => HOSTS.length,
    records: (): PlaceRecord[] =>
      HOSTS.map((h) => ({ id: h.id, label: h.name, icon: 'monitor', tone: HOST_TONE[h.state], meta: h.state, ref: { kind: 'host', id: h.id, label: h.name }, menu: hostActions(h.name) })),
    view: () => (
      <Table
        rows={HOSTS}
        key={(h) => h.id}
        columns={[
          { key: 'name', title: 'Name' },
          { key: 'state', title: 'State', render: (h) => <State tone={HOST_TONE[h.state] ?? 'neutral'}>{h.state}</State> },
          { key: 'type', title: 'Type' },
          { key: 'address', title: 'Address' },
        ]}
        menu={(h) => hostActions(h.name)}
        onOpen={(h) => ui.nav.open({ kind: 'host', id: h.id, label: h.name })}
      />
    ),
  });
  const host = (id: string) => HOSTS.find((h) => h.id === id);
  ui.view({
    id: 'host.overview',
    for: 'host',
    label: 'Overview',
    icon: 'activity',
    order: 0,
    render: (p) => {
      const h = () => host(p.target.id);
      return (
        <HostHead name={h()?.name ?? p.target.id} actions={hostActions(h()?.name ?? p.target.id)}>
          <Props
            items={[
              { label: 'Id', value: h()?.id ?? '', mono: true },
              { label: 'State', value: <State tone={HOST_TONE[h()?.state ?? ''] ?? 'neutral'}>{h()?.state}</State> },
              { label: 'Type', value: h()?.type ?? '' },
              { label: 'Overlay address', value: h()?.address ?? '', mono: true },
              { label: 'rookeryd', value: h()?.rookeryd ?? '' },
            ]}
          />
        </HostHead>
      );
    },
  });
  ui.view({
    id: 'host.desktop',
    for: 'host',
    label: 'Remote desktop',
    icon: 'monitor',
    order: 1,
    fill: true,
    render: (p) => (
      <div class="pg-desktop" data-testid="remote-desktop">
        <ViewRail>
          <RailButton icon="keyboard" label="Send keys" onClick={say('Ctrl+Alt+Del sent')} />
          <RailButton icon="clipboard" label="Clipboard" onClick={say('Clipboard sent')} />
        </ViewRail>
        <span>{p.target.label ?? p.target.id}</span>
      </div>
    ),
  });
  ui.view({ id: 'host.sessions', for: 'host', label: 'Sessions', icon: 'terminal', order: 2, render: () => <Empty icon="terminal" title="No sessions" /> });
  ui.view({ id: 'host.logs', for: 'host', label: 'Logs', icon: 'file', order: 3, render: () => <Empty icon="file" title="No logs yet" /> });
  ui.view({ id: 'host.settings', for: 'host', label: 'Settings', icon: 'sliders', order: 4, render: (p) => <Props items={[{ label: 'Name', value: p.target.label ?? p.target.id }]} /> });
  ui.lens({ id: 'host.lens.use', for: 'host', label: 'Use', icon: 'monitor', hue: 'sky', order: 0, views: ['host.overview', 'host.desktop', 'host.sessions'] });
  ui.lens({ id: 'host.lens.run', for: 'host', label: 'Run', icon: 'zap', hue: 'teal', order: 1, views: ['host.logs'] });
  ui.lens({ id: 'host.lens.setup', for: 'host', label: 'Set up', icon: 'sliders', hue: 'amber', order: 2, views: ['host.settings'] });
}

/** A record's head: its title, one action as a button and the rest in the menu beside it (sparrow.actions@1). */
function HostHead(p: { name: string; actions: ActionItem[]; children: JSX.Element }): JSX.Element {
  return (
    <section class="sp-section">
      <div class="sp-section__head">
        <h2 class="sp-section__title">{p.name}</h2>
        <div class="sp-section__end">
          <Actions items={p.actions} label={`${p.name} actions`} />
        </div>
      </div>
      <div class="sp-card">{p.children}</div>
    </section>
  );
}

let registered = false;

/** Registers the sample places once per page. */
export function registerFakeHub(): void {
  if (registered) return;
  registered = true;
  const ui = shellUi('playground-hub');
  const [machines, setMachines] = createSignal(MACHINES);
  const say = (title: string) => () => ui.toast({ title });
  const machineMenu = (name: string) => [
    { label: 'Restart', icon: 'refresh', run: say(`Restarting ${name}`) },
    { label: 'Delete', icon: 'trash', danger: true, run: () => void ui.confirm({ title: `Delete ${name}?`, danger: true, confirm: 'Delete' }).then((ok) => ok && setMachines(machines().filter((m) => m.name !== name))) },
  ];

  ui.place({
    id: 'machines',
    label: 'Machines',
    icon: 'server',
    order: 1,
    count: () => machines().length,
    records: (): PlaceRecord[] => machines().map((m) => ({ id: m.id, label: m.name, icon: 'server', tone: TONE[m.state], meta: m.state, ref: { kind: 'machine', id: m.id, label: m.name }, menu: machineMenu(m.name) })),
    actions: () => [{ label: 'Make a machine', icon: 'plus', run: say('The playground makes no machines') }],
    view: () => (
      <Table
        rows={machines()}
        key={(m) => m.id}
        columns={[
          { key: 'name', title: 'Name' },
          { key: 'state', title: 'State', render: (m) => <State tone={TONE[m.state] ?? 'neutral'}>{m.state}</State> },
          { key: 'cpu', title: 'CPU', align: 'end', spec: { key: 'cpu', kind: 'number', unit: 'cores' } },
          { key: 'memory', title: 'Memory', align: 'end', spec: { key: 'memory', kind: 'bytes' } },
        ]}
        menu={(m) => machineMenu(m.name)}
        onOpen={(m) => ui.nav.open({ kind: 'machine', id: m.id, label: m.name })}
        empty={<Empty icon="server" title="No machines" />}
      />
    ),
  });
  ui.view({
    id: 'machine-details',
    for: 'machine',
    label: 'Details',
    icon: 'info',
    render: (p) => {
      const m = () => machines().find((x) => x.id === p.target.id);
      return m() ? (
        <Props items={[{ label: 'Name', value: m()!.name }, { label: 'State', value: <State tone={TONE[m()!.state] ?? 'neutral'}>{m()!.state}</State> }, { label: 'CPU', value: `${m()!.cpu} cores` }, { label: 'Created', value: m()!.created }]} />
      ) : (
        <Empty title="Gone" />
      );
    },
  });
  ui.view({
    id: 'machine-console',
    for: 'machine',
    label: 'Console',
    icon: 'terminal',
    render: (p) => <Callout title={`Console of ${p.target.label ?? p.target.id}`}>The playground has no machines to attach to.</Callout>,
  });

  ui.place({
    id: 'projects',
    label: 'Projects',
    icon: 'folder',
    order: 2,
    count: () => PROJECTS.length,
    records: () => PROJECTS.map((p) => ({ id: p.id, label: p.name, icon: 'folder', meta: `${p.machines} machines`, ref: { kind: 'project', id: p.id, label: p.name } })),
    view: () => <Rows items={PROJECTS.map((p) => ({ id: p.id, label: p.name, sub: `${p.owner}, updated ${p.updated}`, icon: 'folder', end: `${p.machines} machines`, onOpen: say(`Open ${p.name}`) }))} />,
  });
  ui.view({
    id: 'project-overview',
    for: 'project',
    label: 'Overview',
    icon: 'overview',
    render: (p) => {
      const pr = PROJECTS.find((x) => x.id === p.target.id);
      return <Props items={[{ label: 'Name', value: pr?.name ?? p.target.id }, { label: 'Owner', value: pr?.owner ?? '' }, { label: 'Updated', value: pr?.updated ?? '' }]} />;
    },
  });

  // A place whose root has several views: the shell draws them as its lenses (docs/ui.md 5.9). Groups lists records
  // that drill in, so the trail and the history have something to walk.
  const openGroup = (g: (typeof GROUPS)[number]) => ui.nav.open({ kind: 'group', id: g.id, label: g.name });
  ui.place({
    id: 'people',
    label: 'People',
    icon: 'users',
    order: 3,
    noun: 'group',
    views: [
      {
        id: 'people.people',
        label: 'People',
        icon: 'users',
        render: () => <Rows items={PEOPLE.map((p) => ({ id: p.id, label: p.name, sub: p.handle, icon: 'user', end: p.role }))} />,
      },
      {
        id: 'people.groups',
        label: 'Groups',
        icon: 'shield',
        records: () => GROUPS.map((g) => ({ id: g.id, label: g.name, icon: 'shield', meta: `${g.members.length} members`, ref: { kind: 'group', id: g.id, label: g.name } })),
        render: () => <Rows items={GROUPS.map((g) => ({ id: g.id, label: g.name, sub: g.about, icon: 'shield', end: `${g.members.length} members`, onOpen: () => openGroup(g) }))} />,
      },
      {
        id: 'people.grants',
        label: 'Grants',
        icon: 'key',
        render: () => <Empty icon="key" title="No grants" actions={<Button variant="primary" icon="plus" onClick={say('The playground grants nothing')}>Grant access</Button>} />,
      },
    ],
  });
  ui.view({
    id: 'group-members',
    for: 'group',
    label: 'Members',
    icon: 'users',
    order: 1,
    render: (p) => {
      const g = () => GROUPS.find((x) => x.id === p.target.id);
      return <Rows items={(g()?.members ?? []).map((m) => ({ id: m, label: PEOPLE.find((x) => x.id === m)?.name ?? m, icon: 'user' }))} empty={<Empty title="No members" />} />;
    },
  });
  ui.view({
    id: 'group-settings',
    for: 'group',
    label: 'Settings',
    icon: 'sliders',
    order: 2,
    render: (p) => <Props items={[{ label: 'Name', value: p.target.label ?? p.target.id }, { label: 'About', value: GROUPS.find((x) => x.id === p.target.id)?.about ?? '' }]} />,
  });

  registerHosts(ui, say);

  ui.place({
    id: 'storage',
    label: 'Storage',
    icon: 'database',
    extends: 'settings',
    order: 5,
    view: () => <Callout tone="info" title="A place that extends a hub screen">It shows as a tab of Settings.</Callout>,
  });

  ui.panel({
    id: 'playground.notes',
    label: 'Notes',
    icon: 'file',
    render: (p) => <Callout tone="info" title="A panel">{p.target ? `About ${p.target.label ?? p.target.id}.` : 'It opens beside the view: at the side in the console, and as a sheet on a phone.'}</Callout>,
  });
  ui.command({ id: 'playground.hello', label: 'Say hello', icon: 'zap', run: say('Hello from the playground') });
}

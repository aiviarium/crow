/// <reference lib="dom" />
// An in-memory hub for the playground, with sample navigation nodes, so both shells run with no hub.

import { useEffect, useState, type ReactNode } from 'react';
import { Actions, Button, Callout, Empty, LogViewer, PageHead, Props, RailButton, Rows, Segmented, State, TextField, ViewRail, WidgetCard, cell, root, shellUi, useCell, type ActionItem, type Item, type Ref, type Tone } from '@crow/kit';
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
  grants: [{ principal: 'user:ada@login.example.test', target: '*', level: 'manage' }, { principal: 'group:ops@login.example.test', target: 'playground.*', level: 'use' }],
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

/**
 * The people, with a head of the page's own: a search, a switch between roles that wants width (`layout: "row"`),
 * and two primary actions of which Invite keeps its icon longer. Each shell places them as its head allows.
 */
function PeoplePage(p: { say: (title: string) => () => void }): ReactNode {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [handles, setHandles] = useState(true);
  const q = query.trim().toLowerCase();
  const shown = PEOPLE.filter((x) => (role === 'all' || x.role === role) && (!q || x.name.toLowerCase().includes(q) || x.handle.includes(q)));
  return (
    <>
      <PageHead
        search={{ value: query, onChange: setQuery, placeholder: 'Find a person' }}
        tools={[
          {
            id: 'role',
            place: { layout: 'row', anchor: 'start', minWidth: 230 },
            node: (
              <Segmented
                size="sm"
                label="Role"
                value={role}
                options={[
                  { value: 'all', label: 'Everyone' },
                  { value: 'admin', label: 'Admins' },
                  { value: 'member', label: 'Members' },
                ]}
                onChange={setRole}
              />
            ),
          },
        ]}
        actions={[
          { label: 'Export', icon: 'download', primary: true, place: { order: 1 }, run: p.say('The playground exports nothing') },
          { label: 'Invite someone', icon: 'user-plus', primary: true, place: { priority: 1 }, run: p.say('The playground invites nobody') },
          { label: 'Show handles', group: 'show', ...(handles ? { icon: 'check' } : {}), run: () => setHandles((x) => !x) },
        ]}
      />
      <Rows items={shown.map((x) => ({ id: x.id, label: x.name, ...(handles ? { sub: x.handle } : {}), icon: 'user', end: x.role }))} empty={<Empty title="Nobody matches" />} />
    </>
  );
}

const GROUPS = [
  { id: 'ops', name: 'Operations', about: 'Runs the machines, the mesh and every host the hub knows about', members: ['ada', 'grace'] },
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
 * Hosts: a collection whose hosts have pages in three groups, a record head with four actions, a
 * remote desktop that fills the stage and puts its own tools on the page rail, and an inline collection of sessions.
 */
function registerHosts(ui: ReturnType<typeof shellUi>, say: (title: string) => () => void): void {
  const hostActions = (name: string) => [
    { label: 'Rename', icon: 'pencil', run: say(`Rename ${name}`) },
    { label: 'Labels', icon: 'tag', run: say(`Labels of ${name}`) },
    { label: 'Update rookeryd', icon: 'download', run: say(`Updating rookeryd on ${name}`) },
    { label: 'Remove', icon: 'trash', danger: true, run: () => void ui.confirm({ title: `Remove ${name}?`, danger: true, confirm: 'Remove' }) },
  ];
  ui.node({
    kind: 'collection',
    id: 'hosts',
    label: 'Hosts',
    icon: 'monitor',
    in: 'nodes',
    order: 2,
    noun: 'host',
    show: 'own',
    search: true,
    badge: () => HOSTS.filter((h) => h.state === 'offline').length && { tone: 'danger', label: 'A host is offline' },
    items: (): Item[] =>
      HOSTS.map((h) => ({
        id: h.id,
        label: h.name,
        icon: 'monitor',
        status: { tone: HOST_TONE[h.state] ?? 'neutral', label: h.state },
        meta: h.state,
        fields: { state: h.state, type: h.type, address: h.address },
        ref: { kind: 'host', id: h.id, label: h.name },
        menu: hostActions(h.name),
      })),
    filters: [{ kind: 'facet', id: 'type', label: 'Type', field: 'type' }],
    columns: [
      { key: 'name', title: 'Name', value: (h) => h.label },
      { key: 'state', title: 'State', render: (h) => <State tone={h.status?.tone ?? 'neutral'}>{h.meta}</State> },
      { key: 'type', title: 'Type', value: (h) => h.fields?.type },
      { key: 'address', title: 'Address', value: (h) => h.fields?.address },
    ],
  });
  const host = (id: string) => HOSTS.find((h) => h.id === id);
  ui.node({
    kind: 'page',
    id: 'host.overview',
    group: 'Use',
    purpose: 'home',
    for: 'host',
    label: 'Overview',
    icon: 'activity',
    order: 0,
    render: (p) => {
      const h = host(p.target.id);
      return (
        <HostHead name={h?.name ?? p.target.id} actions={hostActions(h?.name ?? p.target.id)}>
          <Props
            items={[
              { label: 'Id', value: h?.id ?? '', mono: true },
              { label: 'State', value: <State tone={HOST_TONE[h?.state ?? ''] ?? 'neutral'}>{h?.state}</State> },
              { label: 'Type', value: h?.type ?? '' },
              { label: 'Overlay address', value: h?.address ?? '', mono: true },
              { label: 'rookeryd', value: h?.rookeryd ?? '' },
            ]}
          />
        </HostHead>
      );
    },
  });
  ui.node({
    kind: 'page',
    id: 'host.desktop',
    group: 'Use',
    purpose: 'browse',
    for: 'host',
    label: 'Remote desktop',
    icon: 'monitor',
    order: 1,
    fill: true,
    opens: 'split',
    render: (p) => (
      <div className="pg-desktop" data-testid="remote-desktop">
        <ViewRail>
          <RailButton icon="keyboard" label="Send keys" onClick={say('Ctrl+Alt+Del sent')} />
          <RailButton icon="clipboard" label="Clipboard" onClick={say('Clipboard sent')} />
        </ViewRail>
        <span>{p.target.label ?? p.target.id}</span>
      </div>
    ),
  });
  const sessions = cell<Record<string, string[]>>({ h1: ['shell', 'logs -f'] });
  ui.node({
    kind: 'collection',
    id: 'host.sessions',
    for: 'host',
    label: 'Sessions',
    icon: 'terminal',
    group: 'Use',
    purpose: 'browse',
    order: 2,
    noun: 'session',
    show: 'inline',
    items: (_q, t) => (sessions.peek()[t!.id] ?? []).map((name, i) => ({ id: `${t!.id}-${i}`, label: name, icon: 'terminal', ref: { kind: 'session', id: `${t!.id}-${i}`, label: name } })),
    ops: {
      create: () => {
        const hostRef = ui.nav.location().stack.find((x) => x.ref?.kind === 'host')?.ref;
        const at = hostRef?.id ?? 'h1';
        const cur = sessions.peek();
        sessions.set({ ...cur, [at]: [...(cur[at] ?? []), `shell ${(cur[at]?.length ?? 0) + 1}`] });
        if (hostRef) ui.nav.collection('host.sessions', hostRef)?.setQuery({});
      },
    },
  });
  ui.node({ kind: 'page', id: 'session.main', for: 'session', label: 'Session', icon: 'terminal', render: (p) => <div className="pg-desktop">{p.target.label}</div> });
  const journal = Array.from({ length: 60 }, (_, i) => ({
    id: i,
    at: new Date(2026, 11, 3, 18, i % 60, 1),
    text: i % 9 === 4 ? `cron.service: pam_unix(cron:session): session opened for user root (uid=0) by (uid=0), pass ${i}` : `user@1002.service: [session uid=1002 pid=625] Activating service name='org.freedesktop.portal' requested, line ${i}`,
    ...(i === 17 ? { level: 'warn' as const } : {}),
  }));
  ui.node({ kind: 'page', id: 'host.logs', for: 'host', label: 'Logs', icon: 'file', group: 'Run', purpose: 'operate', order: 3, render: () => <LogViewer label="Journal" entries={journal} timestamps follow={false} fill /> });
  // A host's units open in the unit panel beside the place: a tool of the host, in the workbench's right side bar.
  const UNITS = [
    ['nginx.service', 'active (running)', 'ok'],
    ['backup.timer', 'active (waiting)', 'ok'],
    ['cups.service', 'failed (failed)', 'danger'],
  ] as const;
  ui.node({
    kind: 'collection',
    id: 'host.units',
    for: 'host',
    label: 'Units',
    icon: 'list',
    group: 'Run',
    order: 3.5,
    noun: 'unit',
    show: 'own',
    beside: 'playground.unit',
    search: { placeholder: 'Find a unit' },
    filters: [
      { kind: 'facet', id: 'state', label: 'State', field: 'state' },
      { kind: 'facet', id: 'type', label: 'Type', field: 'type' },
    ],
    items: (q, t) =>
      UNITS.filter(([name]) => !q.text || name.includes(q.text)).map(([name, meta, tone]) => ({
        id: name,
        label: name,
        icon: 'list',
        meta,
        fields: { state: meta.split(' ')[0]!, type: name.split('.').at(-1)! },
        ...(tone === 'danger' ? { status: { tone: 'danger' as const, label: 'failed' } } : {}),
        ref: { kind: 'unit', id: `${t!.id}/${name}`, label: name },
      })),
  });
  ui.panel({
    id: 'playground.unit',
    label: 'Unit',
    icon: 'list',
    render: (p) => <Props items={[{ label: 'Unit', value: p.target?.label ?? '' }, { label: 'Host', value: p.target?.id.split('/')[0] ?? '' }]} />,
  });
  ui.node({ kind: 'page', id: 'host.settings', for: 'host', label: 'Settings', icon: 'sliders', group: 'Set up', purpose: 'configure', order: 4, render: (p) => <Props items={[{ label: 'Name', value: p.target.label ?? p.target.id ?? '' }]} /> });
}

/** A record's head: its title, one action as a button and the rest in the menu beside it. */
function HostHead(p: { name: string; actions: ActionItem[]; children: ReactNode }): ReactNode {
  return (
    <section className="sp-section">
      <div className="sp-section__head">
        <h2 className="sp-section__title">{p.name}</h2>
        <div className="sp-section__end">
          <Actions items={p.actions} label={`${p.name} actions`} />
        </div>
      </div>
      <div className="sp-card">{p.children}</div>
    </section>
  );
}

/** Chats, as an agent app lists them: an inline collection with search, folders, groups by day, and every operation. */
function registerChats(ui: ReturnType<typeof shellUi>): void {
  type Chat = { id: string; label: string; day: string; unread?: number; pinned?: boolean; archived?: boolean; working?: boolean };
  let next = 7;
  const chats = cell<Chat[]>([
    { id: 'c1', label: 'Release notes for 0.32', day: 'Today', unread: 2, working: true },
    { id: 'c2', label: 'Why is the mesh slow', day: 'Today', pinned: true },
    { id: 'c3', label: 'Draft the storage plan', day: 'Yesterday' },
    { id: 'c4', label: 'Rename the nest hosts', day: 'Yesterday' },
    { id: 'c5', label: 'Backup schedule', day: 'Last week' },
    { id: 'c6', label: 'Old migration', day: 'Last week', archived: true },
  ]);
  const refresh = () => ui.nav.collection('chats')?.setQuery({});
  const patch = (ids: string[], p: Partial<Chat>): void => {
    chats.set(chats.peek().map((c) => (ids.includes(c.id) ? { ...c, ...p } : c)));
    refresh();
  };
  let removed: Chat[] = [];
  ui.node({
    kind: 'collection',
    id: 'chats',
    label: 'Chats',
    icon: 'message-square',
    order: 0,
    noun: 'chat',
    show: 'inline',
    search: { placeholder: 'Find a chat' },
    limit: 5,
    items: () =>
      chats.peek().map((c) => ({
        id: c.id,
        label: c.label,
        icon: 'message-square',
        ...(c.unread ? { unread: c.unread } : {}),
        ...(c.pinned ? { pinned: true } : {}),
        ...(c.archived ? { archived: true } : {}),
        ...(c.working ? { status: { tone: 'info' as const, label: 'Working' } } : {}),
        fields: { day: c.day },
        ref: { kind: 'chat', id: c.id, label: c.label },
      })),
    filters: [
      { kind: 'folder', id: 'all', label: 'All' },
      { kind: 'folder', id: 'unread', label: 'Unread', match: (it) => !!it.unread },
      { kind: 'toggle', id: 'archived', label: 'Archived', reveals: (it) => !!it.archived },
    ],
    groupBy: [{ id: 'day', label: 'Day', by: (it) => String(it.fields?.day ?? '') }],
    ops: {
      create: () => {
        const c = { id: `c${next++}`, label: 'New chat', day: 'Today' };
        chats.set([c, ...chats.peek()]);
        ui.nav.open({ kind: 'chat', id: c.id, label: c.label }, { from: 'chats' });
        refresh();
      },
      rename: (it, label) => patch([it.id], { label }),
      pin: (it, on) => patch([it.id], { pinned: on }),
      archive: (items, on) => patch(items.map((i) => i.id), { archived: on }),
      remove: (items) => {
        removed = chats.peek().filter((c) => items.some((i) => i.id === c.id));
        chats.set(chats.peek().filter((c) => !removed.includes(c)));
        refresh();
      },
      restore: () => {
        chats.set([...removed, ...chats.peek()]);
        refresh();
      },
    },
  });
  ui.node({
    kind: 'page',
    id: 'chat.main',
    for: 'chat',
    label: 'Chat',
    icon: 'message-square',
    // A chat fills its stage: the transcript scrolls and the composer stays at the foot, as a real one does.
    fill: true,
    render: (p) => (
      <div className="pg-chat" data-testid="chat">
        <div className="pg-chat__log" role="log" aria-label={p.target.label ?? 'Chat'}>
          {Array.from({ length: 40 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed transcript
            <p key={i}>{i % 2 ? 'Here is what I found in the logs.' : `Message ${i + 1} about ${p.target.label ?? 'this'}`}</p>
          ))}
        </div>
        <div className="pg-chat__composer" data-testid="composer">
          <TextField value="" onChange={() => {}} placeholder="Message" label="Message" />
        </div>
      </div>
    ),
  });
}

let registered = false;

/** Registers the sample nodes once per page. */
/** The Machines list's layer: it has its collection read again after every draw, as Rookery's layers do. */
let machinesLayerDraws = 0;
export const machinesLayerDrawn = (): number => machinesLayerDraws;
function MachinesLayer(): null {
  machinesLayerDraws++;
  useEffect(() => {
    root.nav.collection('machines')?.refresh();
  });
  return null;
}

export function registerFakeHub(): void {
  if (registered) return;
  registered = true;
  const ui = shellUi('playground-hub');
  const machines = cell(MACHINES);
  const say = (title: string) => () => ui.toast({ title });
  const machineMenu = (name: string) => [{ label: 'Restart', icon: 'refresh', run: say(`Restarting ${name}`) }];

  registerChats(ui);
  // Home's board: what is up on the mesh, at a glance.
  ui.widget({
    id: 'hosts.online',
    label: 'Hosts online',
    icon: 'monitor',
    forms: ['card'],
    render: () => <WidgetCard title="Hosts online" figure={HOSTS.filter((h) => h.state === 'online').length} unit={`of ${HOSTS.length}`} />,
  });
  ui.widget({
    id: 'machines.running',
    label: 'Machines',
    icon: 'server',
    forms: ['card'],
    render: () => <WidgetCard title="Machines" figure={MACHINES.length} unit="running" />,
  });
  ui.node({
    kind: 'collection',
    id: 'machines',
    label: 'Machines',
    icon: 'server',
    in: 'nodes',
    order: 1,
    noun: 'machine',
    show: 'own',
    search: true,
    items: (): Item[] =>
      machines.peek().map((m) => ({
        id: m.id,
        label: m.name,
        icon: 'server',
        status: { tone: TONE[m.state] ?? 'neutral', label: m.state },
        meta: m.state,
        fields: { state: m.state, cpu: m.cpu, memory: m.memory, created: m.created },
        ref: { kind: 'machine', id: m.id, label: m.name },
        menu: machineMenu(m.name),
      })),
    filters: [
      { kind: 'folder', id: 'all', label: 'All' },
      { kind: 'folder', id: 'running', label: 'Running', match: (it) => it.fields?.state === 'running' },
      { kind: 'folder', id: 'stopped', label: 'Stopped', match: (it) => it.fields?.state !== 'running' },
    ],
    sort: [
      { key: 'cpu', label: 'CPU' },
      { key: 'created', label: 'Created' },
    ],
    groupBy: [{ id: 'state', label: 'State', by: (it) => String(it.fields?.state ?? '') }],
    // As a module's layer may: it tells its collection to read again after every draw, which a shell must not answer
    // by drawing the layer again.
    layer: MachinesLayer,
    columns: [
      { key: 'name', title: 'Name', value: (m) => m.label },
      { key: 'state', title: 'State', render: (m) => <State tone={m.status?.tone ?? 'neutral'}>{m.meta}</State> },
      { key: 'cpu', title: 'CPU', align: 'end', value: (m) => m.fields?.cpu, spec: { key: 'cpu', kind: 'number', unit: 'cores' } },
      { key: 'memory', title: 'Memory', align: 'end', value: (m) => m.fields?.memory, spec: { key: 'memory', kind: 'bytes' } },
    ],
    bulk: () => [{ label: 'Restart', icon: 'refresh', run: (items) => ui.toast({ title: `Restarting ${items.length} machines` }) }],
    ops: {
      create: say('The playground makes no machines'),
      remove: (items) => {
        machines.set(machines.peek().filter((m) => !items.some((i) => i.id === m.id)));
        ui.nav.collection('machines')?.setQuery({});
      },
      // A new name reaches the trail and the tabs through the navigation's refresh.
      rename: (it, label) => {
        machines.set(machines.peek().map((m) => (m.id === it.id ? { ...m, name: label } : m)));
        ui.nav.collection('machines')?.refresh();
        ui.nav.refresh();
      },
    },
  });
  function MachineDetails(p: { target: Ref }): ReactNode {
    const m = useCell(machines).find((x) => x.id === p.target.id);
    return m ? (
      <Props items={[{ label: 'Name', value: m.name }, { label: 'State', value: <State tone={TONE[m.state] ?? 'neutral'}>{m.state}</State> }, { label: 'CPU', value: `${m.cpu} cores` }, { label: 'Created', value: m.created }]} />
    ) : (
      <Empty title="Gone" />
    );
  }
  ui.node({
    kind: 'page',
    id: 'machine-details',
    for: 'machine',
    label: 'Details',
    icon: 'info',
    render: MachineDetails,
  });
  ui.node({
    kind: 'page',
    id: 'machine-console',
    for: 'machine',
    label: 'Console',
    icon: 'terminal',
    render: (p) => <Callout title={`Console of ${p.target.label ?? p.target.id}`}>The playground has no machines to attach to.</Callout>,
  });

  ui.node({
    kind: 'collection',
    id: 'projects',
    label: 'Projects',
    icon: 'folder',
    order: -1,
    noun: 'project',
    show: 'own',
    search: true,
    ops: { create: say('The playground makes no projects') },
    items: (q) =>
      PROJECTS.filter((p) => !q.text || p.name.toLowerCase().includes(q.text.toLowerCase())).map((p) => ({ id: p.id, label: p.name, icon: 'folder', meta: `${p.machines} machines`, ref: { kind: 'project', id: p.id, label: p.name } })),
  });
  ui.node({
    kind: 'page',
    id: 'project-overview',
    for: 'project',
    label: 'Overview',
    icon: 'overview',
    purpose: 'home',
    render: (p) => {
      const pr = PROJECTS.find((x) => x.id === p.target.id);
      return <Props items={[{ label: 'Name', value: pr?.name ?? p.target.id }, { label: 'Owner', value: pr?.owner ?? '' }, { label: 'Updated', value: pr?.updated ?? '' }]} />;
    },
  });
  // A project is a workspace: its files are there to browse.
  ui.node({
    kind: 'collection',
    id: 'project-files',
    for: 'project',
    label: 'Files',
    icon: 'folder',
    purpose: 'browse',
    order: 1,
    noun: 'file',
    show: 'own',
    items: (_q, target) => ['README.md', 'package.json', 'src/index.ts'].map((f) => ({ id: `${target?.id}/${f}`, label: f, icon: 'file' })),
  });

  // People, Groups and Grants are in one group, which both shells list under its name. Groups is a collection whose
  // groups have two pages, so the trail and the history have something to walk.
  ui.node({
    kind: 'page',
    id: 'people',
    label: 'People',
    icon: 'users',
    group: 'Team',
    order: 3,
    render: () => <PeoplePage say={say} />,
  });
  ui.node({
    kind: 'collection',
    id: 'groups',
    label: 'Groups',
    icon: 'shield',
    group: 'Team',
    order: 4,
    noun: 'group',
    show: 'own',
    items: () =>
      GROUPS.map((g) => ({
        id: g.id,
        label: g.name,
        icon: 'shield',
        marks: [{ icon: 'users', value: g.members.length, label: `${g.members.length} ${g.members.length === 1 ? 'member' : 'members'}` }],
        description: g.about,
        ...(g.id === 'ops' ? { badges: [{ label: 'built in' }] } : {}),
        facts: [{ label: 'Members', value: g.members.join(', ') || 'nobody' }],
        ref: { kind: 'group', id: g.id, label: g.name },
      })),
  });
  ui.node({
    kind: 'page',
    id: 'grants',
    label: 'Grants',
    icon: 'key',
    group: 'Team',
    order: 5,
    render: () => <Empty icon="key" title="No grants" actions={<Button variant="primary" icon="plus" onClick={say('The playground grants nothing')}>Grant access</Button>} />,
  });
  ui.node({
    kind: 'page',
    id: 'group-members',
    for: 'group',
    label: 'Members',
    icon: 'users',
    order: 1,
    render: (p) => {
      const g = GROUPS.find((x) => x.id === p.target.id);
      return <Rows items={(g?.members ?? []).map((m) => ({ id: m, label: PEOPLE.find((x) => x.id === m)?.name ?? m, icon: 'user' }))} empty={<Empty title="No members" />} />;
    },
  });
  ui.node({
    kind: 'page',
    id: 'group-settings',
    for: 'group',
    label: 'Settings',
    icon: 'sliders',
    order: 2,
    render: (p) => <Props items={[{ label: 'Name', value: p.target.label ?? p.target.id ?? '' }, { label: 'About', value: GROUPS.find((x) => x.id === p.target.id)?.about ?? '' }]} />,
  });

  registerHosts(ui, say);

  ui.node({
    kind: 'page',
    id: 'storage',
    label: 'Storage',
    icon: 'database',
    in: 'settings',
    order: 5,
    render: () => <Callout tone="info" title="A page in a hub screen">It shows as a page of Settings.</Callout>,
  });

  ui.panel({
    id: 'playground.notes',
    label: 'Notes',
    icon: 'file',
    render: (p) => <Callout tone="info" title="A panel">{p.target ? `About ${p.target.label ?? p.target.id}.` : 'It opens beside the page: at the side in the console, and as a sheet on a phone.'}</Callout>,
  });
  ui.command({ id: 'playground.hello', label: 'Say hello', icon: 'zap', run: say('Hello from the playground') });
}

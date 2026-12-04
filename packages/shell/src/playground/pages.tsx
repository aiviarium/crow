/// <reference lib="dom" />
// A page for every sparrow.*@1 part. test/playground.test.ts fails while a registered part has no page here.

import { NAV_PAGES } from './nav-pages.js';
import { TABS_PAGES } from './tabs-pages.js';
import { MENU_PAGES } from './menu-pages.js';
import { SHELL_PAGES } from './shell-pages.js';
import { TERMINAL_PAGES } from './terminal-pages.js';
import { WIDGET_PAGES } from './widget-pages.js';
import { MESSAGE_PAGES } from './message-pages.js';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { T, type Facet } from '@aiviarium/sparrow';
import {
  Board,
  Checkbox,
  Combobox,
  DatePicker,
  InlineField,
  NumberField,
  PasswordInput,
  RadioGroup,
  SearchField,
  Segmented,
  Select,
  Slider,
  Switch,
  TagInput,
  TextArea,
  TextField,
  TimeInput,
  Avatar,
  AvatarStack,
  Badge,
  Actions,
  Button,
  Chip,
  Count,
  Identicon,
  InfoTip,
  Kbd,
  Progress,
  Skeleton,
  Spinner,
  StatusDot,
  Tooltip,
  Truncate,
  Callout,
  Confirm,
  Controls,
  Dialog,
  Empty,
  ColorField,
  Field,
  Flow,
  Form,
  Icon,
  IconButton,
  Menu,
  Prompt,
  Props,
  Rows,
  ListRow,
  FilterBar,
  SelectionBar,
  Tree,
  SchemaForm,
  RowEditor,
  SettingRow,
  CodeBlock,
  LogViewer,
  JsonView,
  CopyBlock,
  WidgetCard,
  Sparkline,
  Gauge,
  Ring,
  Uptime,
  Meters,
  type LogEntry,
  Stat,
  State,
  Table,
  HoverCard,
  Popover,
  Sheet,
  Value,
  shellUi,
  toJson,
  type FieldSpec,
  type KitParts,
  type MenuItem,
  type Sort,
  type BoardColumn,
  type BoardDrop,
  type TreeDrop,
  type TreeNode,
  type Tone,
} from '@crow/kit';

export interface Demo {
  title: string;
  /** What to try: keys, states, what changes. */
  note?: string;
  render: () => ReactNode;
}

export interface Page {
  group: 'Basics' | 'Controls' | 'Data' | 'Text' | 'Widgets' | 'Fields' | 'Overlays' | 'Navigation';
  /** What the part is for, in a sentence. */
  about: string;
  demos: Demo[];
}

const ui = shellUi('playground');
const TONES: Tone[] = ['neutral', 'info', 'ok', 'warn', 'danger'];
const say = (title: string) => () => ui.toast({ title });
const MENU: MenuItem[] = [
  { label: 'Open', icon: 'external', run: say('Open') },
  { label: 'Rename', icon: 'file', run: say('Rename') },
  { label: 'Disabled', disabled: true, run: () => {} },
  { label: 'Delete', icon: 'trash', danger: true, run: say('Delete') },
];

const row = (...children: ReactNode[]) => <div className="pg-row">{children.map((c, i) => <Fragment key={i}>{c}</Fragment>)}</div>;
const hueOfTag = (t: string) => (['sky', 'teal', 'mint', 'amber'] as const)[t.length % 4];

interface Machine {
  id: string;
  name: string;
  state: string;
  cpu: number;
  memory: number;
  created: string;
}

export const MACHINES: Machine[] = [
  { id: 'm1', name: 'build-01', state: 'running', cpu: 4, memory: 8 * 2 ** 30, created: '2026-10-02' },
  { id: 'm2', name: 'db-primary', state: 'running', cpu: 8, memory: 32 * 2 ** 30, created: '2026-08-14' },
  { id: 'm3', name: 'staging-web', state: 'stopped', cpu: 2, memory: 4 * 2 ** 30, created: '2026-11-20' },
  { id: 'm4', name: 'gpu-lab', state: 'error', cpu: 16, memory: 64 * 2 ** 30, created: '2026-06-30' },
];

const STATE_TONE: Record<string, Tone> = { running: 'ok', stopped: 'neutral', error: 'danger' };

/** Many machines, for the long table. */
const manyMachines = (n: number): Machine[] =>
  Array.from({ length: n }, (_, i) => {
    const base = MACHINES[i % MACHINES.length]!;
    return { ...base, id: `x${i}`, name: `${base.name}-${String(i).padStart(5, '0')}`, cpu: 1 + ((i * 7) % 16), memory: (1 + ((i * 13) % 64)) * 2 ** 30 };
  });

/** Ten thousand machines, for the long table and list. */
const TEN_K = manyMachines(10_000);

/** A hundred folders of a hundred files, for the long tree. */
const BIG_TREE: TreeNode[] = Array.from({ length: 100 }, (_, f) => ({
  id: `folder-${f + 1}`,
  label: `Folder ${f + 1}`,
  icon: 'folder',
  children: Array.from({ length: 100 }, (_, i) => ({ id: `folder-${f + 1}/file-${i + 1}`, label: `File ${i + 1}.txt`, icon: 'file' })),
}));

const SAMPLE_CODE = `// Start a machine and wait until it answers.
import { connect } from '@aiviarium/sparrow';

export async function start(name: string, cores = 4): Promise<Machine> {
  const hub = await connect('wss://hub.example.org');
  const m = await hub.machines.create({ name, cores, image: "debian/13" });
  await m.ready(30_000); /* thirty seconds */
  return m;
}
`;

const LOG_LINES: LogEntry[] = [
  { id: 1, at: '2026-12-01T09:14:02Z', text: 'pulling debian/13' },
  { id: 2, at: '2026-12-01T09:14:05Z', text: 'image verified: sha256:7f3a9c21e0b4' },
  { id: 3, at: '2026-12-01T09:14:06Z', level: 'debug', text: 'mounting /var/lib/sparrow (ext4, 40 GiB)' },
  { id: 4, at: '2026-12-01T09:14:09Z', level: 'warn', text: 'clock skew of 1.2s against the hub' },
  { id: 5, at: '2026-12-01T09:14:11Z', text: 'network up on mesh0 (10.0.4.12)' },
  { id: 6, at: '2026-12-01T09:14:12Z', level: 'error', text: 'health check failed: connection refused on :8080' },
  { id: 7, at: '2026-12-01T09:14:15Z', text: 'retrying health check in 5s' },
];

const SAMPLE_JSON = {
  name: 'build-01',
  cores: 4,
  running: true,
  owner: null,
  tags: ['ci', 'linux'],
  network: { address: '10.0.4.12', mesh: 'mesh0', ports: [{ port: 8080, proto: 'tcp' }] },
};

const SPARK = [3, 5, 4, 8, 6, 9, 7, 12, 10, 8, 11, 14, 9, 13, 15, 12, 10, 16, 14, 18];

/** A facet with one struct, annotated the way a form reads it: groups, defaults, choices, and one kit prefix. */
const SAMPLE_FACET: Facet = {
  id: 16,
  name: 'acme.machines',
  version: '1.0.0',
  implements: null,
  retired: [],
  services: [],
  annotations: {},
  sigils: [
    { id: 64, name: 'Arch.amd64', kind: 0, annotations: { 'ui.label': 'x86-64' } },
    { id: 65, name: 'Arch.arm64', kind: 0, annotations: { 'ui.label': 'Arm' } },
  ],
  types: [
    { kind: 'enum', id: 64, name: 'Arch', values: [64, 65], annotations: {} },
    {
      kind: 'struct',
      id: 66,
      name: 'MachineSpec',
      flags: 0,
      annotations: {},
      fields: [
        { tag: 0, name: 'name', type: T.string, flags: 0, annotations: { 'ui.placeholder': 'build-01', 'ui.help': 'Lowercase letters, digits and dashes.' } },
        { tag: 1, name: 'image', type: T.string, flags: 0, annotations: { 'ui.choices': ['debian/13', 'ubuntu/24.04', 'alpine/3.21'], 'ui.default': 'debian/13' } },
        { tag: 2, name: 'arch', type: [2, 64], flags: 1, annotations: {} },
        { tag: 3, name: 'cores', type: T.uint, flags: 0, annotations: { 'ui.group': 'Size', 'ui.default': 2, 'ui.min': 1, 'ui.max': 32 } },
        { tag: 4, name: 'memory', type: T.uint, flags: 0, annotations: { 'ui.group': 'Size', 'ui.kind': 'bytes', 'ui.default': 4 * 2 ** 30 } },
        { tag: 5, name: 'autostart', type: T.bool, flags: 0, annotations: { 'ui.group': 'Size', 'ui.label': 'Start with the host' } },
        { tag: 6, name: 'token', type: [2, T.string], flags: 1, annotations: { 'rookery.ui.secret': true, 'rookery.ui.group': 'Access', 'rookery.ui.help': 'Read as ui.* through the prefix option.' } },
      ],
    },
  ],
};

/** `items` with node `id` moved where a tree's drop says, as a module would after its hub took the move. */
function applyDrop(items: TreeNode[], id: string, to: TreeDrop): TreeNode[] {
  let moved: TreeNode | undefined;
  const take = (ns: TreeNode[]): TreeNode[] =>
    ns.flatMap((n) => (n.id === id ? ((moved = n), []) : [n.children ? { ...n, children: take(n.children) } : n]));
  const rest = take(items);
  if (!moved) return items;
  const node = moved;
  const put = (ns: TreeNode[]): TreeNode[] => {
    const a = to.after ? ns.findIndex((n) => n.id === to.after) : -1;
    const b = to.before ? ns.findIndex((n) => n.id === to.before) : -1;
    const at = a >= 0 ? a + 1 : b >= 0 ? b : ns.length;
    return [...ns.slice(0, at), node, ...ns.slice(at)];
  };
  if (to.parent === null) return put(rest);
  const into = (ns: TreeNode[]): TreeNode[] => ns.map((n) => (n.id === to.parent ? { ...n, children: put(n.children ?? []) } : n.children ? { ...n, children: into(n.children) } : n));
  return into(rest);
}

/** `columns` with card `id` moved where a board's drop says, as a module would after its hub took the move. */
function applyBoardDrop(columns: BoardColumn[], id: string, to: BoardDrop): BoardColumn[] {
  const card = columns.flatMap((c) => c.cards).find((x) => x.id === id);
  if (!card) return columns;
  return columns.map((c) => {
    const rest = c.cards.filter((x) => x.id !== id);
    if (c.id !== to.column) return { ...c, cards: rest };
    const a = to.after ? rest.findIndex((x) => x.id === to.after) : -1;
    const b = to.before ? rest.findIndex((x) => x.id === to.before) : -1;
    const at = a >= 0 ? a + 1 : b >= 0 ? b : rest.length;
    return { ...c, cards: [...rest.slice(0, at), card, ...rest.slice(at)] };
  });
}

const ISSUE_BOARD: BoardColumn[] = [
  {
    id: 'backlog',
    label: 'Backlog',
    color: 'var(--sp-text-4)',
    cards: [{ id: 'ACME-14', kicker: 'ACME-14', label: 'Show the cost of a machine per month', badges: [{ label: 'Feature' }] }],
  },
  {
    id: 'todo',
    label: 'Todo',
    color: 'var(--sp-text-3)',
    cards: [
      { id: 'ACME-12', kicker: 'ACME-12', label: 'Restart a stuck host from its page', people: [{ name: 'Robin Example' }], marks: [{ icon: 'flag', label: 'Urgent', tone: 'danger' }] },
      { id: 'ACME-9', kicker: 'ACME-9', label: 'Name backups by their date', marks: [{ icon: 'message-square', value: 3, label: '3 comments' }] },
    ],
  },
  {
    id: 'doing',
    label: 'In progress',
    color: 'var(--sp-warn)',
    cards: [{ id: 'ACME-7', kicker: 'ACME-7', label: 'Move the mesh to the new CA', people: [{ name: 'Sam Sample' }, { name: 'Alex Placeholder' }], status: { tone: 'warn', label: 'Blocked' } }],
  },
  { id: 'done', label: 'Done', color: 'var(--sp-accent-text)', cards: [{ id: 'ACME-3', kicker: 'ACME-3', label: 'Sign in with the hub', fixed: true }] },
];

const PAGES_TREE: TreeNode[] = [
  { id: 'handbook', label: 'Handbook', icon: 'file-text', children: [{ id: 'onboarding', label: 'Onboarding', icon: 'file-text' }, { id: 'holidays', label: 'Holidays', icon: 'file-text' }] },
  { id: 'roadmap', label: 'Roadmap', icon: 'file-text' },
  { id: 'archive', label: 'Archive', icon: 'file-text', disabled: true },
];

const TREE: TreeNode[] = [
  {
    id: 'hosts',
    label: 'Hosts',
    icon: 'server',
    meta: '3',
    children: [
      { id: 'h1', label: 'build-01', tone: 'ok', children: [{ id: 'h1-c1', label: 'web', icon: 'box' }, { id: 'h1-c2', label: 'worker', icon: 'box' }] },
      { id: 'h2', label: 'db-primary', tone: 'ok', children: [] },
      { id: 'h3', label: 'gpu-lab', tone: 'danger', disabled: true },
    ],
  },
  { id: 'nets', label: 'Networks', icon: 'globe', meta: '1', children: [{ id: 'n1', label: 'mesh' }] },
  { id: 'readme', label: 'README', icon: 'file' },
];

/** One field of every kind, for the form and the control pages. */
export const SAMPLE_FIELDS: FieldSpec[] = [
  { key: 'name', kind: 'text', required: true, placeholder: 'build-01', help: 'Lowercase letters, digits and dashes.' },
  { key: 'notes', kind: 'longtext' },
  { key: 'cpu', kind: 'number', min: 1, max: 32, unit: 'cores' },
  { key: 'autostart', kind: 'boolean', title: 'Start with the host' },
  { key: 'size', kind: 'enum', options: [{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }], segmented: true },
  { key: 'region', kind: 'enum', options: [{ value: 'eu', label: 'Europe' }, { value: 'us', label: 'United States' }, { value: 'ap', label: 'Asia Pacific' }] },
  { key: 'token', kind: 'secret' },
  { key: 'expires', kind: 'date' },
  { key: 'backupAt', kind: 'datetime' },
  { key: 'disk', kind: 'bytes' },
  { key: 'tags', kind: 'tags' },
  { key: 'labels', kind: 'json' },
  { key: 'description', kind: 'richtext' },
  { key: 'price', kind: 'currency', unit: 'EUR', min: 0 },
  { key: 'project', kind: 'ref', format: 'project', options: [{ value: 'p1', label: 'Infra' }, { value: 'p2', label: 'Web' }] },
  { key: 'seed', kind: 'blob', maxLength: 1024 * 1024 },
  { key: 'embedding', kind: 'vector' },
];

const SAMPLE_VALUES: Record<string, unknown> = {
  text: 'build-01',
  longtext: 'A machine for CI builds.\nRebuilt weekly.',
  number: 4,
  boolean: true,
  enum: 'm',
  secret: '',
  date: '2026-12-31',
  datetime: new Date('2026-12-01T03:00:00Z'),
  bytes: 20 * 2 ** 30,
  tags: ['ci', 'linux'],
  json: { team: 'infra' },
  richtext: 'Builds the web app.\n\nRuns nightly at 03:00.',
  currency: 12.5,
  ref: 'p1',
  blob: new TextEncoder().encode('hello, sparrow'),
  vector: [0.12, -0.5, 0.33, 1],
};

function controlPage(kind: string): Page {
  const spec = SAMPLE_FIELDS.find((f) => f.kind === kind)!;
  return {
    group: 'Fields',
    about: `The ${kind} control a form draws for a field of kind "${kind}". Every control takes the same props.`,
    demos: [
      {
        title: 'Controlled',
        note: 'The value below follows every change.',
        render: () => {
          const C = Controls[kind]!;
          const [v, setV] = useState<unknown>(SAMPLE_VALUES[kind]);
          return (
            <div className="pg-stack">
              <Field label={spec.title ?? spec.key} for={`pg-${kind}`} help={spec.help}>
                <C id={`pg-${kind}`} spec={spec} value={v} onChange={setV} />
              </Field>
              <code className="pg-out">{toJson(v)}</code>
            </div>
          );
        },
      },
      {
        title: 'Invalid and read-only',
        render: () => {
          const C = Controls[kind]!;
          return (
            <div className="pg-stack">
              <Field label="Invalid" for={`pg-${kind}-bad`} error="This needs a value.">
                <C id={`pg-${kind}-bad`} spec={spec} value={SAMPLE_VALUES[kind]} onChange={() => {}} invalid />
              </Field>
              <Field label="Read-only" for={`pg-${kind}-ro`}>
                <C id={`pg-${kind}-ro`} spec={{ ...spec, readOnly: true }} value={SAMPLE_VALUES[kind]} onChange={() => {}} />
              </Field>
            </div>
          );
        },
      },
    ],
  };
}

export const PAGES: Record<keyof KitParts, Page> = {
  'sparrow.icon@1': {
    group: 'Basics',
    about: 'A Lucide icon by name, drawn in the current text colour.',
    demos: [
      { title: 'Sizes', render: () => row(<Icon name="server" size="sm" />, <Icon name="server" />) },
      { title: 'Some names', render: () => row(...['home', 'search', 'sliders', 'folder', 'users', 'trash', 'check', 'x', 'plus', 'refresh', 'square', 'sparkles'].map((n) => <Icon name={n} />)) },
    ],
  },
  'sparrow.button@1': {
    group: 'Basics',
    about: 'A button with a label, and an icon if it helps.',
    demos: [
      { title: 'Variants', render: () => row(<Button>Default</Button>, <Button variant="primary">Primary</Button>, <Button variant="ghost">Ghost</Button>, <Button variant="danger">Delete</Button>) },
      { title: 'Sizes and icons', render: () => row(<Button size="sm" icon="plus">Small</Button>, <Button icon="plus">Medium</Button>, <Button icon="refresh" variant="ghost" size="sm">Refresh</Button>) },
      {
        title: 'Busy and disabled',
        note: 'Press the first one: it stays busy for a second and ignores presses meanwhile.',
        render: () => {
          const [busy, setBusy] = useState(false);
          const run = () => {
            setBusy(true);
            setTimeout(() => setBusy(false), 1000);
          };
          return row(
            <Button variant="primary" busy={busy} onClick={run}>
              Save
            </Button>,
            <Button disabled>Disabled</Button>,
          );
        },
      },
    ],
  },
  'sparrow.icon-button@1': {
    group: 'Basics',
    about: 'A button that is only an icon. Its label is read out and shown as a tooltip.',
    demos: [
      { title: 'Variants', render: () => row(<IconButton icon="copy" label="Edit" />, <IconButton icon="plus" label="Add" variant="primary" />, <IconButton icon="refresh" label="Refresh" variant="ghost" />, <IconButton icon="trash" label="Delete" variant="danger" />) },
      { title: 'Small, busy and disabled', render: () => row(<IconButton icon="copy" label="Edit" size="sm" />, <IconButton icon="refresh" label="Refresh" busy />, <IconButton icon="trash" label="Delete" disabled />) },
    ],
  },
  'sparrow.actions@1': {
    group: 'Basics',
    about: 'A record’s or a page’s actions: one or two as buttons, the rest in a menu beside them. Destructive actions are always in the menu, last. Use it in a record’s head instead of a row of buttons.',
    demos: [
      {
        title: 'A record’s head',
        note: 'Four actions: the first shows, the rest and Remove are in the menu.',
        render: () =>
          row(
            <Actions
              label="atelier actions"
              items={[
                { label: 'Rename', icon: 'edit', run: say('Rename') },
                { label: 'Labels', icon: 'tag', run: say('Labels') },
                { label: 'Update rookeryd', icon: 'download', run: say('Update rookeryd') },
                { label: 'Remove', icon: 'trash', danger: true, run: say('Remove') },
              ]}
            />,
          ),
      },
      {
        title: 'Primary actions',
        note: 'primary marks the buttons, at most two; the first marked is the accent one.',
        render: () =>
          row(
            <Actions
              items={[
                { label: 'Edit', icon: 'edit', run: say('Edit') },
                { label: 'Deploy', icon: 'upload', primary: true, run: say('Deploy') },
                { label: 'Restart', icon: 'refresh', primary: true, run: say('Restart') },
                { label: 'Delete', icon: 'trash', danger: true, run: say('Delete') },
              ]}
            />,
          ),
      },
      { title: 'Two actions', note: 'With nothing for the menu but one action, both show.', render: () => row(<Actions items={[{ label: 'Copy', icon: 'copy', run: say('Copy') }, { label: 'Sign out', icon: 'logout', run: say('Sign out') }]} />) },
      { title: 'Busy', render: () => row(<Actions items={[{ label: 'Apply', primary: true, busy: true, run: say('Apply') }, { label: 'Remove', danger: true, run: say('Remove') }]} />) },
    ],
  },
  'sparrow.menu@1': {
    group: 'Overlays',
    about: 'A list of actions, from a button or from the item itself. Destructive ones go last, behind a line, and a line separates groups. From a button it is a bottom sheet on a phone.',
    demos: [
      { title: 'Icon trigger', note: 'Arrow keys move, Enter runs, Esc closes. Disabled items are skipped.', render: () => row(<Menu items={MENU} />) },
      { title: 'Labelled trigger', render: () => row(<Menu items={MENU} label="Actions" icon="chevron-down" />) },
      {
        title: 'Groups',
        render: () =>
          row(
            <Menu
              label="File actions"
              items={[
                { label: 'Open', icon: 'external', group: 'open', run: say('Open') },
                { label: 'Open to the side', icon: 'panel-right', group: 'open', run: say('Open to the side') },
                { label: 'Copy path', icon: 'copy', group: 'edit', run: say('Copy path') },
                { label: 'Rename', icon: 'edit', group: 'edit', run: say('Rename') },
                { label: 'Delete', icon: 'trash', danger: true, run: say('Delete') },
              ]}
            />,
          ),
      },
      {
        title: 'From the item',
        note: 'trigger="context": no button. Right-click a row, press and hold it on a touch screen, or focus it and press Shift+F10.',
        render: () => (
          <div className="pg-stack">
            {['build-01', 'build-02'].map((name) => (
              <Menu items={MENU} label={`${name} actions`} trigger="context">
                <div className="pg-card">
                  <strong>{name}</strong>
                  <div className="sp-muted">Running, 8 cores</div>
                </div>
              </Menu>
            ))}
          </div>
        ),
      },
    ],
  },
  'sparrow.badge@1': {
    group: 'Basics',
    about: 'A short label with a tone: a count, a kind, a flag.',
    demos: [{ title: 'Tones', render: () => row(...TONES.map((t) => <Badge tone={t}>{t}</Badge>)) }],
  },
  'sparrow.state@1': {
    group: 'Basics',
    about: 'A status with a dot: running, stopped, failing.',
    demos: [{ title: 'Tones', render: () => row(...TONES.map((t) => <State tone={t}>{t}</State>)) }],
  },
  'sparrow.callout@1': {
    group: 'Basics',
    about: 'A note in the flow of a page, with a tone, a title and actions.',
    demos: [
      {
        title: 'Tones',
        render: () => (
          <div className="pg-stack">
            <Callout title="Info">The hub restarts its modules after an update.</Callout>
            <Callout tone="ok" title="Saved">The profile is in use on 3 machines.</Callout>
            <Callout tone="warn" title="Certificate expires in 6 days" actions={<Button size="sm">Renew</Button>}>
              Renew it before it lapses, or peers stop trusting this hub.
            </Callout>
            <Callout tone="danger" title="The nest is unreachable" />
          </div>
        ),
      },
    ],
  },
  'sparrow.empty@1': {
    group: 'Basics',
    about: 'What a list or page shows while it has nothing, with the way to add the first thing.',
    demos: [
      {
        title: 'With an action',
        render: () => (
          <Empty icon="server" title="No machines yet" actions={<Button variant="primary" icon="plus">Make a machine</Button>}>
            Make one with a provisioner: a container or a VM on a nest.
          </Empty>
        ),
      },
    ],
  },
  'sparrow.stat@1': {
    group: 'Data',
    about: 'One figure with a label, and a hint or a tone.',
    demos: [
      {
        title: 'Tones and hints',
        render: () => (
          <div className="pg-grid">
            <Stat label="Machines" value="24" hint="3 stopped" />
            <Stat label="Status" value="connected" tone="ok" />
            <Stat label="Failed jobs" value="2" tone="danger" hint="last hour" />
          </div>
        ),
      },
    ],
  },
  'sparrow.props@1': {
    group: 'Data',
    about: 'Labelled values, for the details of one thing.',
    demos: [
      {
        title: 'Details',
        render: () => (
          <Props
            items={[
              { label: 'Hub', value: 'https://hub.example.org', mono: true },
              { label: 'Principal', value: 'user:ada', mono: true },
              { label: 'Transport', value: 'WebTransport' },
              { label: 'Since', value: '2 hours ago' },
            ]}
          />
        ),
      },
      {
        title: 'Copy, help and stacked',
        note: 'A copy button puts the value on the clipboard; stacked puts each label over its value, as on a phone.',
        render: () => (
          <div className="pg-stack">
            <Props
              label="Machine"
              items={[
                { label: 'ID', value: '7f3a9c21', mono: true, copy: '7f3a9c21' },
                { label: 'Address', value: '10.0.4.12', mono: true, copy: '10.0.4.12', help: 'On the mesh only.' },
              ]}
            />
            <Props stacked items={[{ label: 'Image', value: 'debian/13' }, { label: 'Created', value: '2026-10-02' }]} />
          </div>
        ),
      },
    ],
  },
  'sparrow.list-row@1': {
    group: 'Data',
    about: 'One row of a list: an icon or avatar, a title and a sub line, something at the end and a menu. Rows draws these.',
    demos: [
      {
        title: 'Kinds of row',
        render: () => {
          const [on, setOn] = useState(false);
          return (
            <div className="sp-list" role="list">
              <ListRow id="a" label="build-01" sub="4 cores" icon="server" tone="ok" onOpen={say('Open build-01')} menu={MENU} />
              <ListRow id="b" label="Ada Lovelace" sub="user:ada" avatar={{ name: 'Ada Lovelace' }} end={<State tone="ok">online</State>} />
              <ListRow id="c" label="Selectable" sub="has a checkbox" selectable selected={on} onSelectChange={setOn} />
              <ListRow id="d" label="Disabled" sub="cannot be opened" icon="lock" disabled onOpen={say('never')} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.rows@1': {
    group: 'Data',
    about: 'A list of things to open, each with an icon, a sub line, something at the end and a menu.',
    demos: [
      {
        title: 'Rows',
        note: 'Rows open with Enter or a click; the menu opens with its button, a right click, or a long press on a phone.',
        render: () => (
          <Rows
            items={MACHINES.map((m) => ({
              id: m.id,
              label: m.name,
              sub: `${m.cpu} cores`,
              icon: 'server',
              tone: STATE_TONE[m.state],
              end: <State tone={STATE_TONE[m.state] ?? 'neutral'}>{m.state}</State>,
              onOpen: say(`Open ${m.name}`),
              menu: MENU,
            }))}
          />
        ),
      },
      {
        title: 'Groups and selection',
        render: () => {
          const [selected, setSelected] = useState<string[]>([]);
          return (
            <div className="pg-stack">
              <Rows
                label="Machines"
                selected={selected}
                onSelect={setSelected}
                items={MACHINES.map((m) => ({ id: m.id, label: m.name, sub: `${m.cpu} cores`, icon: 'server', group: m.state === 'running' ? 'Running' : 'Other' }))}
              />
              <code className="pg-out">selected: {JSON.stringify(selected)}</code>
            </div>
          );
        },
      },
      {
        title: 'Ten thousand rows',
        note: 'The list layout draws only the rows in view and scrolls with the page. Arrow keys, Page Up and Down, Home and End move; typing jumps to a row; Enter opens.',
        render: () => {
          const items = TEN_K.map((m) => ({
            id: m.id,
            label: m.name,
            sub: `${m.cpu} cores`,
            icon: 'server',
            end: <State tone={STATE_TONE[m.state] ?? 'neutral'}>{m.state}</State>,
            onOpen: say(`Open ${m.name}`),
            menu: MENU,
          }));
          const [selected, setSelected] = useState<string[]>([]);
          return (
            <div className="pg-stack">
              <code className="pg-out">selected: {selected.length}</code>
              <Rows label="Ten thousand machines" items={items} selected={selected} onSelect={setSelected} />
            </div>
          );
        },
      },
      {
        title: 'Plain',
        note: 'No box and no lines, for rows that sit on a page or in a shell column (the immersive shell draws its records so).',
        render: () => <Rows plain label="Machines" items={MACHINES.map((m) => ({ id: m.id, label: m.name, sub: `${m.cpu} cores`, icon: 'server', onOpen: say(`Open ${m.name}`), menu: MENU }))} />,
      },
      { title: 'Loading', render: () => <Rows items={[]} loading /> },
      { title: 'Failed', render: () => <Rows items={[]} error={{ title: 'Can’t load the machines', detail: 'The hub is not answering.', retry: say('Retry') }} /> },
      { title: 'Empty', render: () => <Rows items={[]} empty={<Empty title="Nothing here" />} /> },
    ],
  },
  'sparrow.table@1': {
    group: 'Data',
    about: 'Rows and columns, sortable and selectable, with values drawn by their field kind.',
    demos: [
      {
        title: 'Sort, select and open',
        note: 'Press a column title to sort; a third press clears it. The checkboxes select; the menu is per row.',
        render: () => {
          const [sort, setSort] = useState<Sort | undefined>({ key: 'name', dir: 'asc' });
          const [selected, setSelected] = useState<string[]>([]);
          const rows = (() => {
            const s = sort;
            if (!s) return MACHINES;
            const k = s.key as keyof Machine;
            return [...MACHINES].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (s.dir === 'asc' ? 1 : -1));
          })();
          return (
            <div className="pg-stack">
              <Table
                rows={rows}
                rowKey={(r: Machine) => r.id}
                columns={[
                  { key: 'name', title: 'Name', sortable: true },
                  { key: 'state', title: 'State', render: (r: Machine) => <State tone={STATE_TONE[r.state] ?? 'neutral'}>{r.state}</State> },
                  { key: 'cpu', title: 'CPU', sortable: true, align: 'end', spec: { key: 'cpu', kind: 'number', unit: 'cores' } },
                  { key: 'memory', title: 'Memory', sortable: true, align: 'end', spec: { key: 'memory', kind: 'bytes' } },
                  { key: 'created', title: 'Created', spec: { key: 'created', kind: 'date' } },
                ]}
                sort={sort}
                onSort={setSort}
                selected={selected}
                onSelect={setSelected}
                onOpen={(r: Machine) => ui.toast({ title: `Open ${r.name}` })}
                menu={() => MENU}
              />
              <code className="pg-out">selected: {JSON.stringify(selected)}</code>
            </div>
          );
        },
      },
      {
        title: 'Reorder',
        note: 'Drag a row by its handle, or focus the handle and use the arrow keys.',
        render: () => {
          const [order, setOrder] = useState(MACHINES.map((m) => m.id));
          const rows = order.map((id) => MACHINES.find((m) => m.id === id)!);
          return <Table rows={rows} rowKey={(r: Machine) => r.id} columns={[{ key: 'name', title: 'Name' }, { key: 'state', title: 'State' }]} onReorder={setOrder} />;
        },
      },
      {
        title: 'Search, filters and groups',
        note: 'With a label, search, tools or a note the table gets a head. Groups come from group(row); stopped machines are dimmed. Right-click a row for its menu.',
        render: () => {
          const [q, setQ] = useState('');
          const [filter, setFilter] = useState<Record<string, string[]>>({});
          const rows = MACHINES.filter((m) => m.name.includes(q) && (!(filter.state ?? []).length || filter.state!.includes(m.state))).sort((a, b) => a.state.localeCompare(b.state));
          return (
            <Table
              label="Machines"
              rows={rows}
              rowKey={(r: Machine) => r.id}
              search={{ value: q, onChange: setQ, placeholder: 'Search machines' }}
              tools={
                <FilterBar
                  filters={[{ key: 'state', label: 'State', options: [{ value: 'running' }, { value: 'stopped' }, { value: 'error' }] }]}
                  value={filter}
                  onChange={setFilter}
                />
              }
              note="Sizes are what the host reports."
              group={(r: Machine) => r.state}
              dim={(r: Machine) => r.state === 'stopped'}
              columns={[
                { key: 'name', title: 'Name' },
                { key: 'cpu', title: 'CPU', align: 'end', spec: { key: 'cpu', kind: 'number', unit: 'cores' } },
                { key: 'memory', title: 'Memory', align: 'end', spec: { key: 'memory', kind: 'bytes' } },
              ]}
              menu={() => MENU}
              empty={<Empty title="No machines match" />}
            />
          );
        },
      },
      {
        title: 'Ten thousand rows',
        note: 'Only the rows in view are drawn; the table scrolls with the page and its head sticks. Every column sorts, and the sort and the widths you drag are kept across reloads (persist). Arrow keys, Page Up and Down, Home and End move; type to jump; Space, Shift and the arrows, and Ctrl+A select.',
        render: () => {
          const rows = TEN_K;
          const [selected, setSelected] = useState<string[]>([]);
          return (
            <div className="pg-stack">
              <code className="pg-out">selected: {selected.length}</code>
              <Table
                label="Ten thousand machines"
                rows={rows}
                rowKey={(r: Machine) => r.id}
                persist="playground.ten-k"
                selected={selected}
                onSelect={setSelected}
                onOpen={(r: Machine) => ui.toast({ title: `Open ${r.name}` })}
                menu={() => MENU}
                columns={[
                  { key: 'name', title: 'Name', width: '220px' },
                  { key: 'state', title: 'State', render: (r: Machine) => <State tone={STATE_TONE[r.state] ?? 'neutral'}>{r.state}</State>, sortValue: (r: Machine) => r.state },
                  { key: 'cpu', title: 'CPU', align: 'end', spec: { key: 'cpu', kind: 'number', unit: 'cores' } },
                  { key: 'memory', title: 'Memory', align: 'end', spec: { key: 'memory', kind: 'bytes' } },
                  { key: 'created', title: 'Created', spec: { key: 'created', kind: 'date' } },
                ]}
              />
            </div>
          );
        },
      },
      {
        title: 'In a box of its own',
        note: 'With height the table scrolls in its own box, the head held at its top. Drag a column edge, or focus it and use the arrow keys; a double click puts the widths back.',
        render: () => (
          <Table
            label="Machines in a box"
            rows={TEN_K}
            rowKey={(r: Machine) => r.id}
            height="320px"
            persist="playground.box"
            columns={[
              { key: 'name', title: 'Name' },
              { key: 'state', title: 'State' },
              { key: 'cpu', title: 'CPU', align: 'end' },
              { key: 'created', title: 'Created', compare: (a: Machine, b: Machine) => a.created.localeCompare(b.created) },
            ]}
          />
        ),
      },
      {
        title: 'Loading, failed, empty',
        note: 'The same states in the table, its phone layout and Rows.',
        render: () => {
          const [state, setState] = useState('loading');
          return (
            <div className="pg-stack">
              <Segmented
                label="State"
                value={state}
                onChange={setState}
                options={[{ value: 'loading', label: 'Loading' }, { value: 'error', label: 'Failed' }, { value: 'empty', label: 'Empty' }, { value: 'rows', label: 'Rows' }]}
              />
              <Table
                label="Machines"
                rows={state === 'rows' ? MACHINES : []}
                rowKey={(r: Machine) => r.id}
                loading={state === 'loading'}
                error={state === 'error' ? { title: 'Can’t reach build-01', detail: 'The host did not answer in 10 seconds.', retry: say('Retry') } : undefined}
                empty={<Empty title="No machines" actions={<Button size="sm" icon="plus">New machine</Button>} />}
                columns={[
                  { key: 'name', title: 'Name' },
                  { key: 'state', title: 'State' },
                  { key: 'cpu', title: 'CPU', align: 'end' },
                ]}
              />
            </div>
          );
        },
      },
      {
        title: 'On a phone',
        note: 'Open the phone frame: the table becomes the kit list layout. Column.list puts a column in a slot: the leading mark, the title, meta, or the end.',
        render: () => (
          <Table
            label="Machines"
            rows={MACHINES}
            rowKey={(r: Machine) => r.id}
            onOpen={(r: Machine) => ui.toast({ title: `Open ${r.name}` })}
            menu={() => MENU}
            columns={[
              { key: 'kind', title: '', list: 'lead', sortable: false, render: () => <Icon name="server" />, width: '40px' },
              { key: 'name', title: 'Name' },
              { key: 'cpu', title: 'CPU', spec: { key: 'cpu', kind: 'number', unit: 'cores' } },
              { key: 'memory', title: 'Memory', spec: { key: 'memory', kind: 'bytes' } },
              { key: 'state', title: 'State', align: 'end', list: 'end', render: (r: Machine) => <State tone={STATE_TONE[r.state] ?? 'neutral'}>{r.state}</State>, sortValue: (r: Machine) => r.state },
            ]}
          />
        ),
      },
    ],
  },
  'sparrow.filter-bar@1': {
    group: 'Data',
    about: 'Filters over a list: a search, a menu of choices per filter, and a chip for each choice that is on.',
    demos: [
      {
        title: 'Filters',
        render: () => {
          const [q, setQ] = useState('');
          const [value, setValue] = useState<Record<string, string[]>>({ state: ['running'] });
          return (
            <div className="pg-stack">
              <FilterBar
                search={{ value: q, onChange: setQ }}
                filters={[
                  { key: 'state', label: 'State', options: [{ value: 'running', label: 'Running' }, { value: 'stopped', label: 'Stopped' }, { value: 'error', label: 'Error' }] },
                  { key: 'size', label: 'Size', single: true, options: [{ value: 's', label: 'Small' }, { value: 'l', label: 'Large' }] },
                ]}
                value={value}
                onChange={setValue}
                end={<Button size="sm">New machine</Button>}
              />
              <code className="pg-out">{JSON.stringify({ q: q, ...value })}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.selection-bar@1': {
    group: 'Data',
    about: 'What can be done to the selected things, shown while any are selected. Arrow keys move between its buttons.',
    demos: [
      {
        title: 'With a table',
        render: () => {
          const [selected, setSelected] = useState<string[]>(['m1', 'm3']);
          return (
            <div className="pg-stack">
              <SelectionBar
                count={selected.length}
                noun={(n) => (n === 1 ? 'machine' : 'machines')}
                actions={[
                  { label: 'Delete', icon: 'trash', danger: true, run: say('Delete') },
                  { label: 'Start', icon: 'play', run: say('Start') },
                  { label: 'Stop', icon: 'pause', run: say('Stop') },
                ]}
                onClear={() => setSelected([])}
              />
              <Table rows={MACHINES} rowKey={(r: Machine) => r.id} columns={[{ key: 'name', title: 'Name' }, { key: 'state', title: 'State' }]} selected={selected} onSelect={setSelected} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.tree@1': {
    group: 'Data',
    about: 'Nested things to open: arrow keys move and open branches, typing jumps to a label, and a branch can load its children.',
    demos: [
      {
        title: 'Tree',
        note: 'db-primary loads its children when opened. Right-click or Shift+F10 opens the menu.',
        render: () => {
          const [selected, setSelected] = useState<string | null>('h1');
          return (
            <div className="pg-stack">
              <Tree
                label="Inventory"
                items={TREE}
                selected={selected}
                onSelect={setSelected}
                onOpen={(id) => ui.toast({ title: `Open ${id}` })}
                onLoad={async (id) => {
                  await new Promise((r) => setTimeout(r, 400));
                  return [{ id: `${id}-c1`, label: 'postgres', icon: 'box' }];
                }}
                menu={() => MENU}
              />
              <code className="pg-out">selected: {JSON.stringify(selected)}</code>
            </div>
          );
        },
      },
      {
        title: 'Arranging',
        note: 'While arranging, drag a node (a finger by its grip) before, after or into another, or press Alt with the arrows. Nothing goes into Roadmap.',
        render: () => {
          const [items, setItems] = useState(PAGES_TREE);
          const [on, setOn] = useState(true);
          const [open, setOpen] = useState(['handbook']);
          return (
            <div className="pg-stack">
              <Button size="sm" variant={on ? 'primary' : 'default'} onClick={() => setOn(!on)}>
                {on ? 'Done' : 'Arrange'}
              </Button>
              <Tree
                label="Pages"
                items={items}
                expanded={open}
                onExpandedChange={setOpen}
                arranging={on}
                onMove={(id, to) => setItems((now) => applyDrop(now, id, to))}
                canMove={(_id, to) => (to.parent === 'roadmap' ? 'Roadmap takes no subpages' : true)}
              />
            </div>
          );
        },
      },
      {
        title: 'Ten thousand nodes',
        note: 'Past 100 open nodes only those in view are drawn. Press End to go to the last folder; arrow keys open and close folders.',
        render: () => <Tree label="Archive" items={BIG_TREE} expanded={['folder-1', 'folder-2']} height="320px" />,
      },
    ],
  },
  'sparrow.board@1': {
    group: 'Data',
    about: 'Columns of cards, such as issues by state. Cards move only while the board is arranged.',
    demos: [
      {
        title: 'Board',
        note: 'Arrows move between cards. Right-click or Shift+F10 opens a card’s menu.',
        render: () => <Board label="Issues" columns={ISSUE_BOARD} onOpen={(id) => ui.toast({ title: `Open ${id}` })} menu={() => MENU} />,
      },
      {
        title: 'Arranging',
        note: 'While arranging, drag a card (a finger by its grip) into a column or between cards, or press Alt with the arrows. Nothing goes back to Backlog, and ACME-3 stays where it is.',
        render: () => {
          const [columns, setColumns] = useState(ISSUE_BOARD);
          const [on, setOn] = useState(true);
          return (
            <div className="pg-stack">
              <Button size="sm" variant={on ? 'primary' : 'default'} onClick={() => setOn(!on)}>
                {on ? 'Done' : 'Arrange'}
              </Button>
              <Board
                label="Issues"
                columns={columns}
                arranging={on}
                onMove={(id, to) => setColumns((now) => applyBoardDrop(now, id, to))}
                canMove={(id, to) => (to.column === 'backlog' && !ISSUE_BOARD[0]!.cards.some((x) => x.id === id) ? 'Started issues don’t go back to Backlog' : true)}
              />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.code-block@1': {
    group: 'Text',
    about: 'Code with line numbers and colours, a bar with its name and a copy button, and problems marked in it.',
    demos: [
      { title: 'TypeScript', render: () => <CodeBlock code={SAMPLE_CODE} language="ts" title="start.ts" currentLine={7} /> },
      {
        title: 'Problems',
        note: 'A problem is a wavy underline, with its message under the line.',
        render: () => <CodeBlock code={'{\n  "name": "build-01",\n  "cores": "four"\n}'} language="json" errors={[{ line: 3, from: 11, to: 17, message: 'cores must be a number' }]} />,
      },
      { title: 'Bare and wrapped', render: () => <CodeBlock code="sparrow machine create build-01 --cores 4 --image debian/13 --network mesh0 --autostart" language="sh" bare wrap lineNumbers={false} /> },
    ],
  },
  'sparrow.log-viewer@1': {
    group: 'Text',
    about: 'Lines of a stream as they come, kept at the newest while the reader is at the bottom, with levels and times.',
    demos: [
      {
        title: 'Live',
        note: 'A line arrives every half second. Scroll up and it stops following; Latest jumps back.',
        render: () => {
          const [lines, setLines] = useState<LogEntry[]>(LOG_LINES);
          useEffect(() => {
            const timer = setInterval(() => {
              setLines((l) => (l.length > 4000 ? l : [...l, { id: l.length + 1, at: Date.now(), text: `tick ${l.length + 1}: ${Math.round(Math.random() * 900 + 100)} req/s` }]));
            }, 500);
            return () => clearInterval(timer);
          }, []);
          return <LogViewer title="build-01" entries={lines} timestamps height="260px" />;
        },
      },
      { title: 'Empty', render: () => <LogViewer entries={[]} height="120px" /> },
    ],
  },
  'sparrow.json-view@1': {
    group: 'Text',
    about: 'A value as a tree to open, coloured by type: arrow keys move and open, and the whole value copies.',
    demos: [{ title: 'Object', render: () => <JsonView value={SAMPLE_JSON} open={2} /> }],
  },
  'sparrow.copy-block@1': {
    group: 'Text',
    about: 'Text to copy as it is: a command, an address, a token, hidden until shown when it is a secret.',
    demos: [
      {
        title: 'Kinds',
        render: () => (
          <div className="pg-stack">
            <CopyBlock label="Join command" text="sparrow join wss://hub.example.org --token 7f3a9c21" />
            <CopyBlock label="API token" text="spk_live_7f3a9c21e0b44d1c9a" secret />
            <CopyBlock label="Install script" text={'curl -fsSL https://get.example.org | sh\nsparrow login'} multiline />
          </div>
        ),
      },
    ],
  },
  'sparrow.widget@1': {
    group: 'Widgets',
    about: 'A small card with one live reading: a title or figure, a value, and a live part under them.',
    demos: [
      {
        title: 'Sizes',
        render: () => (
          <div className="pg-tiles">
            <WidgetCard title="Requests" value="1.2k/s" axis={['-1h', 'now']}>
              <Sparkline values={SPARK} label="Requests, last hour" />
            </WidgetCard>
            <WidgetCard figure="48" unit="req/s" title="Throughput" size="lg" caption="Peak 61 at 09:12">
              <Sparkline values={SPARK} label="Throughput" variant="wave" />
            </WidgetCard>
            <WidgetCard title="Disk" value="72%" size="sm" hue="warn">
              <Meters label="Disk" items={[{ label: 'Used', value: 72, hue: 'amber' }]} />
            </WidgetCard>
            <WidgetCard title="Context" value="64%" size="row" onOpen={say('Open context')}>
              <Ring value={64} label="Context used" />
            </WidgetCard>
          </div>
        ),
      },
    ],
  },
  'sparrow.sparkline@1': {
    group: 'Widgets',
    about: 'Thin bars of recent values in the widget\'s colour, scaled to the largest.',
    demos: [
      {
        title: 'Bars and wave',
        render: () => (
          <div className="pg-tiles">
            <WidgetCard title="Bars"><Sparkline values={SPARK} label="Bars" /></WidgetCard>
            <WidgetCard title="Wave" hue="info"><Sparkline values={SPARK} label="Wave" variant="wave" /></WidgetCard>
          </div>
        ),
      },
    ],
  },
  'sparrow.gauge@1': {
    group: 'Widgets',
    about: 'A shallow arc for a reading out of 100, with the value under it.',
    demos: [
      {
        title: 'Gauges',
        render: () => (
          <div className="pg-tiles">
            <WidgetCard title="CPU"><Gauge value={38} label="CPU" /></WidgetCard>
            <WidgetCard title="Memory" hue="danger"><Gauge value={91} label="Memory" display="29 GiB" /></WidgetCard>
          </div>
        ),
      },
    ],
  },
  'sparrow.ring@1': {
    group: 'Widgets',
    about: 'A small ring of progress, for the start of a row widget: a quota, time left.',
    demos: [
      {
        title: 'Sizes',
        render: () => row(<Ring value={25} label="Quota" />, <Ring value={64} label="Context" size="md" />, <WidgetCard title="Backups" value="3 of 4" size="row" hue="ok"><Ring value={75} label="Backups done" /></WidgetCard>),
      },
    ],
  },
  'sparrow.uptime@1': {
    group: 'Widgets',
    about: 'A strip of periods, up in the widget\'s colour and down in danger.',
    demos: [
      {
        title: 'Thirty days',
        render: () => (
          <WidgetCard title="Uptime" value="99.2%" hue="ok" axis={['30d', 'today']}>
            <Uptime label="Uptime, last 30 days: 2 days down" days={Array.from({ length: 30 }, (_, i) => (i === 11 || i === 23 ? 'down' : i < 2 ? 'none' : 'up'))} />
          </WidgetCard>
        ),
      },
    ],
  },
  'sparrow.meters@1': {
    group: 'Widgets',
    about: 'Rows of a label, a thin bar in its own colour and a reading: CPU, memory and disk.',
    demos: [
      {
        title: 'Host',
        render: () => (
          <WidgetCard title="build-01" value="4 cores">
            <Meters
              label="build-01"
              items={[
                { label: 'CPU', value: 38 },
                { label: 'Memory', value: 64, display: '5.1 GiB' },
                { label: 'Disk', value: 72, display: '29 GiB' },
              ]}
            />
          </WidgetCard>
        ),
      },
    ],
  },
  'sparrow.value@1': {
    group: 'Data',
    about: 'A value drawn by its field kind, read-only: bytes, dates, booleans, secrets.',
    demos: [
      {
        title: 'Kinds',
        render: () => (
          <Props
            items={SAMPLE_FIELDS.filter((f) => f.kind !== 'longtext').map((f) => ({
              label: `${f.kind}`,
              value: <Value spec={f} value={f.kind === 'enum' ? (f.options?.[1]?.value ?? '') : SAMPLE_VALUES[f.kind]} />,
            }))}
          />
        ),
      },
    ],
  },
  'sparrow.field@1': {
    group: 'Fields',
    about: 'A label, the control, help and an error, laid out the same everywhere.',
    demos: [
      {
        title: 'Help, error and required',
        render: () => (
          <div className="pg-stack">
            <Field label="Name" for="pg-f1" help="Shown in lists." required>
              <input id="pg-f1" className="sp-input" defaultValue="build-01" />
            </Field>
            <Field label="Address" for="pg-f2" error="That is not an address.">
              <input id="pg-f2" className="sp-input" defaultValue="hub..example" aria-invalid="true" />
            </Field>
          </div>
        ),
      },
      {
        title: 'Inline, for a switch',
        render: () => (
          <Field label="Start with the host" for="pg-f3" inline>
            <Switch id="pg-f3" checked onChange={() => {}} />
          </Field>
        ),
      },
    ],
  },
  'sparrow.form@1': {
    group: 'Fields',
    about: 'A form from field specs: it validates, shows problems by the fields, and submits the values.',
    demos: [
      {
        title: 'Every kind',
        note: 'Submit with the name empty to see a problem; Enter in a one-line field submits.',
        render: () => {
          const [out, setOut] = useState<Record<string, unknown> | undefined>();
          return (
            <div className="pg-stack">
              <Form fields={SAMPLE_FIELDS} value={{ cpu: 2, size: 'm', autostart: true }} submit="Make it" onSubmit={async (v) => { await new Promise((r) => setTimeout(r, 400)); setOut(v); }} />
              {out ? <code className="pg-out">{JSON.stringify(out)}</code> : null}
            </div>
          );
        },
      },
      {
        title: 'Problems from the server',
        render: () => <Form fields={SAMPLE_FIELDS.slice(0, 2)} value={{ name: 'build-01' }} problems={{ name: 'A machine with that name exists.' }} onSubmit={() => {}} />,
      },
    ],
  },
  'sparrow.dialog@1': {
    group: 'Overlays',
    about: 'A modal with a title, content and buttons. On a phone it is a bottom sheet.',
    demos: (['sm', 'md', 'lg'] as const).map((size) => ({
      title: `Size ${size}`,
      note: size === 'md' ? 'Esc or the backdrop closes it; focus stays inside while it is open.' : undefined,
      render: () => {
        const [open, setOpen] = useState(false);
        const [name, setName] = useState('build-01');
        return (
          <>
            <Button onClick={() => setOpen(true)}>Open {size}</Button>
            <Dialog
              open={open}
              onClose={() => setOpen(false)}
              size={size}
              title="Rename machine"
              description="The new name shows everywhere the machine is listed."
              footer={
                <>
                  <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button variant="primary" onClick={() => setOpen(false)}>Rename</Button>
                </>
              }
            >
              <Field label="Name" for={`pg-dlg-${size}`}>
                <TextField id={`pg-dlg-${size}`} value={name} onChange={setName} />
              </Field>
            </Dialog>
          </>
        );
      },
    })),
  },
  'sparrow.flow@1': {
    group: 'Overlays',
    about: 'A full-window flow of steps, for making something. Its own screen until it is done or left.',
    demos: [
      {
        title: 'Steps',
        render: () => {
          const steps = [{ id: 'kind', label: 'Kind' }, { id: 'size', label: 'Size' }, { id: 'name', label: 'Name' }];
          const [open, setOpen] = useState(false);
          const [at, setAt] = useState(0);
          const close = () => {
            setOpen(false);
            setAt(0);
          };
          return (
            <>
              <Button variant="primary" icon="plus" onClick={() => setOpen(true)}>Make a machine</Button>
              <Flow
                open={open}
                onClose={close}
                title="Make a machine"
                steps={steps}
                step={steps[at]!.id}
                heading={['How should it run?', 'How big?', 'What is it called?'][at]}
                onBack={at > 0 ? () => setAt(at - 1) : undefined}
                footer={<Button variant="primary" onClick={() => (at < 2 ? setAt(at + 1) : close())}>{at < 2 ? 'Next' : 'Make it'}</Button>}
              >
                <Callout>Step {at + 1} of 3.</Callout>
              </Flow>
            </>
          );
        },
      },
    ],
  },
  'sparrow.confirm@1': {
    group: 'Overlays',
    about: 'Asks before something that cannot be undone. Modules call ui.confirm(); the part is how it looks.',
    demos: [
      {
        title: 'Danger',
        render: () => {
          const [open, setOpen] = useState(false);
          return (
            <>
              <Button variant="danger" onClick={() => setOpen(true)}>Delete machine</Button>
              {open ? <Confirm title="Delete build-01?" body="Its disks go too. This cannot be undone." confirm="Delete" danger onResult={(ok) => { setOpen(false); ui.toast({ title: ok ? 'Deleted' : 'Kept' }); }} /> : null}
            </>
          );
        },
      },
      { title: 'Through ui.confirm()', render: () => <Button onClick={() => void ui.confirm({ title: 'Restart the hub?', body: 'Sessions reconnect by themselves.' }).then((ok) => ui.toast({ title: ok ? 'Restarting' : 'Not restarted' }))}>Restart</Button> },
    ],
  },
  'sparrow.prompt@1': {
    group: 'Overlays',
    about: 'Asks for one value with a field. Modules call ui.prompt(); the part is how it looks.',
    demos: [
      {
        title: 'Text',
        render: () => {
          const [open, setOpen] = useState(false);
          return (
            <>
              <Button onClick={() => setOpen(true)}>Rename</Button>
              {open ? <Prompt title="Rename machine" field={{ key: 'name', kind: 'text', required: true }} value="build-01" confirm="Rename" onResult={(v) => { setOpen(false); if (v !== undefined) ui.toast({ title: `Renamed to ${String(v)}` }); }} /> : null}
            </>
          );
        },
      },
    ],
  },
  'sparrow.toasts@1': {
    group: 'Overlays',
    about: 'Short notices in a corner that go by themselves. Modules call ui.toast(); the part is how they look.',
    demos: [
      { title: 'Through ui.toast()', render: () => row(...TONES.map((t) => <Button size="sm" onClick={() => ui.toast({ title: `A ${t} notice`, tone: t, description: 'It goes after five seconds.' })}>{t}</Button>), <Button size="sm" onClick={() => ui.toast({ title: 'Machine deleted', action: { label: 'Undo', run: say('Undone') } })}>With an action</Button>) },
      {
        title: 'Kept until dismissed',
        note: 'A toast stays while the pointer is on it or focus is in it. F6 moves focus to the newest one; Escape closes it. Swipe one away on a touch screen.',
        render: () => <Button size="sm" onClick={() => ui.toast({ title: 'Upload finished', description: 'It stays until you close it.', duration: 0 })}>Keep it</Button>,
      },
    ],
  },
  'sparrow.popover@1': {
    group: 'Overlays',
    about: 'A small panel by its trigger, for a few controls or details that belong to it. A sheet on a phone.',
    demos: [
      {
        title: 'Filter',
        note: 'Click or press Enter on the trigger. Escape or a click outside closes it, and focus goes back to the trigger.',
        render: () => {
          const [mine, setMine] = useState(false);
          const [state, setState] = useState('all');
          return row(
            <Popover title="Filter" trigger={(t) => <button {...t} type="button" className="sp-btn"><Icon name="filter" size="sm" />Filter</button>}>
              <div className="pg-stack">
                <Segmented label="State" value={state} onChange={setState} options={[{ value: 'all', label: 'All' }, { value: 'running', label: 'Running' }, { value: 'stopped', label: 'Stopped' }]} />
                <Switch label="Only mine" checked={mine} onChange={setMine} />
              </div>
            </Popover>,
            <code className="pg-out">{JSON.stringify({ state: state, mine: mine })}</code>,
          );
        },
      },
      {
        title: 'Controlled',
        render: () => {
          const [open, setOpen] = useState(false);
          return row(
            <Popover open={open} onOpenChange={setOpen} side="right" trigger={(t) => <button {...t} type="button" className="sp-btn">Details</button>}>
              <p className="sp-muted">Build host, 8 cores, 32 GB.</p>
            </Popover>,
            <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>{open ? 'Close it' : 'Open it from here'}</Button>,
          );
        },
      },
    ],
  },
  'sparrow.hover-card@1': {
    group: 'Overlays',
    about: 'A preview of what a link points to, on hover or focus. Nothing in it can be reached only from here.',
    demos: [
      {
        title: 'A person',
        note: 'Rest the pointer on the name or tab to it. On a touch screen it does not open; the link still works.',
        render: () => (
          <p>
            Last change by{' '}
            <HoverCard trigger={(t) => <a {...t} href="#/part/sparrow.hover-card%401">Ada Lovelace</a>}>
              <div className="pg-row">
                <Avatar name="Ada Lovelace" />
                <div>
                  <div><strong>Ada Lovelace</strong></div>
                  <div className="sp-muted">Owner of 4 machines</div>
                </div>
              </div>
            </HoverCard>
            , two hours ago.
          </p>
        ),
      },
    ],
  },
  ...MENU_PAGES,
  'sparrow.sheet@1': {
    group: 'Overlays',
    about: 'A panel from an edge of the screen. From the bottom it can rest at more than one height; drag the handle or use its arrow keys.',
    demos: [
      {
        title: 'From the bottom, two heights',
        note: 'Drag the handle, or focus it and press the arrow keys. Escape, the close button or a tap on the dim area closes it.',
        render: () => {
          const [open, setOpen] = useState(false);
          return (
            <>
              <Button onClick={() => setOpen(true)}>Show logs</Button>
              <Sheet open={open} onClose={() => setOpen(false)} title="Logs" description="build-01" snapPoints={[0.5, 1]}>
                <pre className="pg-out">{Array.from({ length: 40 }, (_, i) => `12:${String(i).padStart(2, '0')} step ${i + 1} ok`).join('\n')}</pre>
              </Sheet>
            </>
          );
        },
      },
      {
        title: 'From the side, with a footer',
        render: () => {
          const [open, setOpen] = useState(false);
          const [name, setName] = useState('build-01');
          return (
            <>
              <Button onClick={() => setOpen(true)}>Edit</Button>
              <Sheet
                open={open}
                onClose={() => setOpen(false)}
                side="end"
                title="Edit machine"
                footer={
                  <>
                    <Button onClick={() => setOpen(false)}>Cancel</Button>
                    <Button variant="primary" onClick={() => { setOpen(false); ui.toast({ title: `Saved ${name}`, tone: 'ok' }); }}>Save</Button>
                  </>
                }
              >
                <Field label="Name" for="pg-sheet-name">
                  <TextField id="pg-sheet-name" value={name} onChange={setName} />
                </Field>
              </Sheet>
            </>
          );
        },
      },
    ],
  },
  'sparrow.tooltip@1': {
    group: 'Basics',
    about: 'A short hint on hover or focus. Plain text only: it cannot be focused. Icon buttons get one from their label.',
    demos: [
      {
        title: 'On any trigger',
        note: 'Rest the pointer or tab to a button. On a touch screen tooltips stay away; the label is still the name.',
        render: () =>
          row(
            <Tooltip content="Saves without closing">{(t) => <button {...t} type="button" className="sp-btn">Save</button>}</Tooltip>,
            <Tooltip content="Search" shortcut="mod+k" type="label">{(t) => <button {...t} type="button" className="sp-icon-btn" aria-label="Search"><Icon name="search" /></button>}</Tooltip>,
            <IconButton icon="refresh" label="Refresh" shortcut="mod+r" />,
          ),
      },
    ],
  },
  'sparrow.info-tip@1': {
    group: 'Basics',
    about: 'An info button whose tip opens on hover, focus or a press, so a touch screen can read it too.',
    demos: [{ title: 'Next to a label', render: () => row(<span>Retention</span>, <InfoTip>Events older than this are deleted at midnight, hub time.</InfoTip>) }],
  },
  'sparrow.avatar@1': {
    group: 'Basics',
    about: 'A person or a thing: a picture, or initials in a colour picked from the name.',
    demos: [
      { title: 'Sizes', render: () => row(...(['xs', 'sm', 'md', 'lg'] as const).map((s) => <Avatar name="Ada Lovelace" size={s} />)) },
      { title: 'Names pick the colour', render: () => row(...['Ada Lovelace', 'Grace Hopper', 'Alan Turing', 'Katherine Johnson', 'Linus', 'build-bot'].map((n) => <Avatar name={n} />), <Avatar name="Deploy agent" kind="thing" />) },
      { title: 'A picture that fails', note: 'The initials stay when the image does not load.', render: () => row(<Avatar name="Grace Hopper" src="/nowhere.png" size="lg" />) },
    ],
  },
  'sparrow.avatar-stack@1': {
    group: 'Basics',
    about: 'A few people, overlapping, then +N.',
    demos: [{ title: 'Over the limit', render: () => row(<AvatarStack people={['Ada Lovelace', 'Grace Hopper', 'Alan Turing', 'Katherine Johnson', 'Linus Torvalds', 'Barbara Liskov'].map((name) => ({ name }))} />, <AvatarStack size="md" people={[{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }]} />) }],
  },
  'sparrow.identicon@1': {
    group: 'Basics',
    about: 'A small image unique to an id, for things with no picture or icon of their own.',
    demos: [{ title: 'Seeds', render: () => row(...['m1', 'm2', 'db-primary', 'staging-web', 'gpu-lab', 'build-01'].map((s) => <Identicon seed={s} size="md" />), <Identicon seed="m1" />) }],
  },
  'sparrow.count@1': {
    group: 'Basics',
    about: 'A number in a pill: unread, failing, waiting.',
    demos: [{ title: 'Tones and the cap', render: () => row(<Count value={3} />, <Count value={12} tone="info" />, <Count value={2} tone="danger" />, <Count value={140} />, <Count value={7} tone="ok" />) }],
  },
  'sparrow.chip@1': {
    group: 'Basics',
    about: 'A tag or a choice, with a hue and a remove button if it can go.',
    demos: [
      {
        title: 'Removable',
        note: 'Each remove button is named after its chip (Remove linux).',
        render: () => {
          const [tags, setTags] = useState(['ci', 'linux', 'gpu', 'nightly']);
          return row(...tags.map((t) => <Chip key={t} hue={hueOfTag(t)} onRemove={() => setTags(tags.filter((x) => x !== t))}>{t}</Chip>));
        },
      },
      { title: 'Plain and with an icon', render: () => row(<Chip>draft</Chip>, <Chip icon="folder">Website</Chip>, <Chip hue="orchid" disabled>locked</Chip>) },
    ],
  },
  'sparrow.status-dot@1': {
    group: 'Basics',
    about: 'A dot for a status, with a name when no text says it. State is the dot with its text.',
    demos: [{ title: 'Tones', render: () => row(...TONES.map((t) => <StatusDot tone={t} label={t} />), <StatusDot tone="info" pulse label="live" />) }],
  },
  'sparrow.kbd@1': {
    group: 'Basics',
    about: 'A key or a shortcut, drawn for this platform: ⌘K on a Mac, Ctrl+K elsewhere.',
    demos: [{ title: 'Shortcuts', render: () => row(<Kbd keys="mod+k" />, <Kbd keys="shift+?" />, <Kbd keys="mod+shift+p" />, <Kbd>Esc</Kbd>) }],
  },
  'sparrow.truncate@1': {
    group: 'Basics',
    about: 'Text cut to fit with an ellipsis, the whole of it in the title. Middle truncation keeps the end of ids.',
    demos: [
      {
        title: 'End, middle and lines',
        render: () => (
          <div className="pg-stack" style={{ maxWidth: '280px' }}>
            <Truncate text="A very long machine name that does not fit in a narrow column" />
            <Truncate text="sha256:3f9a7c0e5b1d2a4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f2a4b6c8d0e2f4a6c1d2" middle mono />
            <Truncate lines={2} text="Wrapped text cut after two lines keeps a paragraph to a fixed height in a card or a row, and the rest is in the title." />
          </div>
        ),
      },
    ],
  },
  'sparrow.skeleton@1': {
    group: 'Basics',
    about: 'The shape of what is loading, so the page does not jump when it arrives.',
    demos: [{ title: 'Shapes', render: () => <div className="pg-row" style={{ alignItems: 'flex-start' }}><Skeleton shape="circle" width="36px" /><div style={{ flex: '1' }}><Skeleton lines={3} /></div><Skeleton shape="block" width="120px" height="64px" /></div> }],
  },
  'sparrow.spinner@1': {
    group: 'Basics',
    about: 'Something is under way and how long is unknown. Read out by its label.',
    demos: [{ title: 'Sizes', render: () => row(<Spinner size="sm" />, <Spinner />, <Spinner size="lg" label="Connecting" />) }],
  },
  'sparrow.progress@1': {
    group: 'Basics',
    about: 'How far something has got, or a moving bar while that is unknown.',
    demos: [
      {
        title: 'Known and unknown',
        render: () => (
          <div className="pg-stack">
            <Progress value={42} label="Uploading image" showValue />
            <Progress value={100} label="Done" tone="ok" showValue />
            <Progress value={88} label="Disk" tone="warn" showValue />
            <Progress value={null} label="Waiting for the nest" />
          </div>
        ),
      },
    ],
  },
  'sparrow.text-field@1': {
    group: 'Controls',
    about: 'One line of text, with an icon, a unit or a clear button beside it if it needs one.',
    demos: [
      {
        title: 'Plain, with a unit, clearable',
        note: 'The clear button shows while there is text, and puts focus back in the field.',
        render: () => {
          const [name, setName] = useState('build-01');
          const [quota, setQuota] = useState('20');
          const [path, setPath] = useState('/var/lib/sparrow');
          return (
            <div className="pg-stack">
              <Field label="Name" for="pg-tf1"><TextField id="pg-tf1" value={name} onChange={setName} clearable /></Field>
              <Field label="Quota" for="pg-tf2"><TextField id="pg-tf2" value={quota} onChange={setQuota} suffix="GiB" /></Field>
              <Field label="Data path" for="pg-tf3"><TextField id="pg-tf3" value={path} onChange={setPath} icon="folder" mono /></Field>
              <code className="pg-out">{JSON.stringify({ name: name, quota: quota, path: path })}</code>
            </div>
          );
        },
      },
      {
        title: 'Invalid, read-only, disabled',
        render: () => (
          <div className="pg-stack">
            <Field label="Address" for="pg-tf4" error="That is not an address."><TextField id="pg-tf4" value="hub..example" onChange={() => {}} invalid /></Field>
            <Field label="Id" for="pg-tf5"><TextField id="pg-tf5" value="m-3f9a7c0e" onChange={() => {}} readOnly mono /></Field>
            <Field label="Region" for="pg-tf6"><TextField id="pg-tf6" value="eu-west" onChange={() => {}} disabled /></Field>
          </div>
        ),
      },
    ],
  },
  'sparrow.search-field@1': {
    group: 'Controls',
    about: 'A search box: an icon, a shortcut hint while it is empty, and a clear button.',
    demos: [
      {
        title: 'With a shortcut',
        note: 'Type, then press Enter: onSubmit gets the text. Escape does not clear it; the clear button does.',
        render: () => {
          const [q, setQ] = useState('');
          const [sent, setSent] = useState('');
          return (
            <div className="pg-stack">
              <SearchField value={q} onChange={setQ} placeholder="Search machines" shortcut="mod+k" onSubmit={setSent} />
              <code className="pg-out">{JSON.stringify({ query: q, submitted: sent })}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.text-area@1': {
    group: 'Controls',
    about: 'Several lines of text. It can grow with what is typed, and mod+Enter can submit it.',
    demos: [
      {
        title: 'Growing, with mod+Enter',
        note: 'Press Ctrl+Enter (⌘Enter on a Mac) to submit; Enter is a new line.',
        render: () => {
          const [v, setV] = useState('Nightly builds for the web team.');
          const [sent, setSent] = useState('');
          return (
            <div className="pg-stack">
              <Field label="Notes" for="pg-ta1"><TextArea id="pg-ta1" value={v} onChange={setV} rows={2} autoResize onSubmit={setSent} /></Field>
              <code className="pg-out">{JSON.stringify({ submitted: sent })}</code>
            </div>
          );
        },
      },
      { title: 'Mono and read-only', render: () => <TextArea label="Config" value={'listen: 0.0.0.0:7910\nlog: info'} onChange={() => {}} mono readOnly rows={2} /> },
    ],
  },
  'sparrow.number-field@1': {
    group: 'Controls',
    about: 'A number, typed or stepped. Empty is undefined. Typing out of range is clamped when you leave the field.',
    demos: [
      {
        title: 'Plain, with a unit, with steppers',
        note: 'ArrowUp and ArrowDown step it; Shift steps by ten; hold a stepper to repeat.',
        render: () => {
          const [cpu, setCpu] = useState<number | undefined>(2);
          const [mem, setMem] = useState<number | undefined>(4096);
          const [n, setN] = useState<number | undefined>(3);
          return (
            <div className="pg-stack">
              <Field label="vCPUs" for="pg-nf1"><NumberField id="pg-nf1" value={cpu} onChange={setCpu} min={1} max={64} /></Field>
              <Field label="Memory" for="pg-nf2"><NumberField id="pg-nf2" value={mem} onChange={setMem} min={256} step={256} unit="MiB" /></Field>
              <Field label="Replicas" for="pg-nf3"><NumberField id="pg-nf3" value={n} onChange={setN} min={0} max={9} stepper /></Field>
              <code className="pg-out">{JSON.stringify({ cpu: cpu, mem: mem, replicas: n })}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.password-input@1': {
    group: 'Controls',
    about: 'A password or a secret, with a button that shows and hides it. Password managers are told which kind.',
    demos: [
      {
        title: 'New password',
        render: () => {
          const [v, setV] = useState('');
          return (
            <Field label="Token" for="pg-pw1" help="Stored on the hub, never shown again.">
              <PasswordInput id="pg-pw1" value={v} onChange={setV} newPassword placeholder="Paste the token" />
            </Field>
          );
        },
      },
    ],
  },
  'sparrow.switch@1': {
    group: 'Controls',
    about: 'A setting that takes effect at once. The label says what it is and stays the same either way.',
    demos: [
      {
        title: 'With a label, in a field, disabled',
        note: 'Space toggles it; Enter does not.',
        render: () => {
          const [on, setOn] = useState(true);
          const [auto, setAuto] = useState(false);
          return (
            <div className="pg-stack">
              <Switch checked={on} onChange={setOn} label="Start with the host" />
              <Field label="Update on its own" for="pg-sw2" help="Restarts when a new image is out." inline>
                <Switch id="pg-sw2" checked={auto} onChange={setAuto} />
              </Field>
              <Switch checked={false} onChange={() => {}} label="Locked by policy" disabled />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.checkbox@1': {
    group: 'Controls',
    about: 'A yes or no that is applied later, with a form or a button; or one of a set. It can be half checked.',
    demos: [
      {
        title: 'A set with a parent',
        note: 'The parent is half checked while some of the set are.',
        render: () => {
          const all = ['Hosts', 'Machines', 'Services'];
          const [on, setOn] = useState(['Hosts']);
          const toggle = (x: string, yes: boolean) => setOn(yes ? [...on, x] : on.filter((y) => y !== x));
          return (
            <div className="pg-stack">
              <Checkbox checked={on.length === all.length ? true : on.length ? 'mixed' : false} onChange={(yes) => setOn(yes ? all : [])} label="Everything" />
              <div className="pg-stack" style={{ paddingLeft: '24px' }}>
                {all.map((x) => <Checkbox key={x} checked={on.includes(x)} onChange={(yes) => toggle(x, yes)} label={x} />)}
              </div>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.radio-group@1': {
    group: 'Controls',
    about: 'One of a few choices, all in view, each with a line of help if it needs one.',
    demos: [
      {
        title: 'With help, and in a row',
        note: 'Tab enters on the chosen one; arrow keys move and choose.',
        render: () => {
          const [mode, setMode] = useState('dial');
          const [size, setSize] = useState('m');
          return (
            <div className="pg-stack">
              <RadioGroup
                label="How it connects"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'credential', label: 'The node connects here', help: 'Give it a credential; it dials the hub.' },
                  { value: 'dial', label: 'This hub connects to the node', help: 'The node must be reachable from here.' },
                  { value: 'off', label: 'Not yet', disabled: true },
                ]}
              />
              <RadioGroup label="Size" orientation="horizontal" value={size} onChange={setSize} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }]} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.segmented@1': {
    group: 'Controls',
    about: 'A choice between a few views or modes, as a row of buttons. One tab stop; arrows move and choose.',
    demos: [
      {
        title: 'Sizes, icons, filling the row',
        render: () => {
          const [view, setView] = useState('list');
          const [theme, setTheme] = useState('dark');
          return (
            <div className="pg-stack">
              <Segmented label="View" value={view} onChange={setView} options={[{ value: 'list', label: 'List', icon: 'list' }, { value: 'grid', label: 'Grid', icon: 'apps' }, { value: 'tree', label: 'Tree', icon: 'folder' }]} />
              <Segmented label="Theme" size="sm" value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System', disabled: true }]} />
              <Segmented label="Browser" fill value="system" onChange={() => {}} options={[{ value: 'system', label: 'In my browser' }, { value: 'local', label: 'In this window' }]} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.slider@1': {
    group: 'Controls',
    about: 'A number along a scale, dragged or stepped with the arrow keys.',
    demos: [
      {
        title: 'With a unit and a step',
        note: 'Page Up and Page Down move ten steps; Home and End go to the ends.',
        render: () => {
          const [v, setV] = useState<number | undefined>(4);
          return (
            <div className="pg-stack">
              <Field label="vCPUs" for="pg-sl1"><Slider id="pg-sl1" labelledBy="pg-sl1-label" value={v} onChange={setV} min={1} max={16} unit="cores" /></Field>
              <Slider label="Volume" value={30} onChange={() => {}} disabled />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.select@1': {
    group: 'Controls',
    about: 'One of a list of choices in a popup; a sheet on a phone. A choice that is not required can go back to none.',
    demos: [
      {
        title: 'Required and optional',
        render: () => {
          const [os, setOs] = useState('debian');
          const [team, setTeam] = useState('');
          const OSES = [{ value: 'debian', label: 'Debian 13' }, { value: 'ubuntu', label: 'Ubuntu 26.04' }, { value: 'fedora', label: 'Fedora 44' }];
          return (
            <div className="pg-stack">
              <Field label="Image" for="pg-se1"><Select id="pg-se1" value={os} onChange={setOs} options={OSES} /></Field>
              <Field label="Team" for="pg-se2"><Select id="pg-se2" value={team} onChange={setTeam} noneLabel="No team" placeholder="No team" options={[{ value: 'web', label: 'Web' }, { value: 'infra', label: 'Infra' }]} /></Field>
              <code className="pg-out">{JSON.stringify({ os: os, team: team })}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.combobox@1': {
    group: 'Controls',
    about: 'A choice from a long list, found by typing. With allowCustom, text that matches nothing can be the value.',
    demos: [
      {
        title: 'Strict and free',
        note: 'Type to filter; Enter takes the highlighted choice; Escape closes the list.',
        render: () => {
          const ZONES = ['Europe/Amsterdam', 'Europe/Berlin', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney'].map((value) => ({ value }));
          const [zone, setZone] = useState('Europe/Amsterdam');
          const [host, setHost] = useState('');
          return (
            <div className="pg-stack">
              <Field label="Time zone" for="pg-cb1"><Combobox id="pg-cb1" value={zone} onChange={setZone} options={ZONES} /></Field>
              <Field label="Host" for="pg-cb2" help="A known host, or any name."><Combobox id="pg-cb2" value={host} onChange={setHost} options={[{ value: 'h1', label: 'build-01' }, { value: 'h2', label: 'gpu-lab' }]} allowCustom placeholder="Any host" /></Field>
              <code className="pg-out">{JSON.stringify({ zone: zone, host: host })}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.tag-input@1': {
    group: 'Controls',
    about: 'A list of short words as chips: picked from suggestions or made from what is typed.',
    demos: [
      {
        title: 'Suggestions and new tags',
        note: 'Type and press Enter to add; Backspace in the empty input removes the last chip; each chip has a named remove button.',
        render: () => {
          const [tags, setTags] = useState(['ci', 'linux']);
          return (
            <div className="pg-stack">
              <Field label="Labels" for="pg-tg1"><TagInput id="pg-tg1" value={tags} onChange={setTags} suggestions={['ci', 'linux', 'gpu', 'nightly', 'arm64', 'web']} /></Field>
              <Field label="Read-only" for="pg-tg2"><TagInput id="pg-tg2" value={['prod', 'eu']} onChange={() => {}} readOnly /></Field>
              <code className="pg-out">{JSON.stringify(tags)}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.color-field@1': {
    group: 'Fields',
    about: 'A colour: its swatch and hex code open a picker of hue, saturation and brightness, with a hex field and presets.',
    demos: [
      {
        title: 'Colour',
        render: () => {
          const [c, setC] = useState('#8f8ffa'); // lint-tokens-ignore
          return <ColorField label="Accent" value={c} onChange={setC} />;
        },
      },
      {
        title: 'With presets, and empty',
        render: () => {
          const [c, setC] = useState('');
          return <ColorField label="Tag colour" value={c} onChange={setC} placeholder="None" presets={['#e5484d', '#f5a524', '#3fcf8e', '#3e9bf0', '#8f8ffa', '#a1a1a1']} />; // lint-tokens-ignore
        },
      },
    ],
  },
  'sparrow.date-picker@1': {
    group: 'Controls',
    about: 'A day, typed in your language or picked from a calendar. The value is an ISO day such as "2026-10-16".',
    demos: [
      {
        title: 'With bounds',
        note: 'Type a date and press Enter, or open the calendar; arrow keys move by day, Page Up and Down by month.',
        render: () => {
          const [d, setD] = useState<string | null>('2026-12-31');
          return (
            <div className="pg-stack">
              <Field label="Expires" for="pg-dp1"><DatePicker id="pg-dp1" value={d} onChange={setD} min="2026-01-01" max="2027-12-31" /></Field>
              <code className="pg-out">{JSON.stringify(d)}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.time-input@1': {
    group: 'Controls',
    about: 'A time of day, typed a part at a time, on the clock your language uses. The value is 24-hour, such as "14:30".',
    demos: [
      {
        title: 'Minutes and seconds',
        note: 'Click the hour and type; ArrowUp and ArrowDown step a part.',
        render: () => {
          const [t, setT] = useState<string | null>('03:00');
          return (
            <div className="pg-stack">
              <Field label="Backups at" for="pg-ti1"><TimeInput id="pg-ti1" labelledBy="pg-ti1-label" value={t} onChange={setT} /></Field>
              <TimeInput label="Precise" value="14:30:15" onChange={() => {}} seconds />
              <code className="pg-out">{JSON.stringify(t)}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.inline-field@1': {
    group: 'Controls',
    about: 'Text edited where it is shown: a title, a name in a row. Enter or leaving saves; Escape puts it back.',
    demos: [
      {
        title: 'Title, text and mono',
        render: () => {
          const [title, setTitle] = useState('Website redesign');
          const [owner, setOwner] = useState('ada');
          return (
            <div className="pg-stack" style={{ maxWidth: '360px' }}>
              <InlineField label="Title" variant="title" value={title} onCommit={setTitle} />
              <InlineField label="Owner" value={owner} onCommit={setOwner} placeholder="Nobody" />
              <InlineField label="Id" variant="mono" value="sp-3f9a7c0e" onCommit={() => {}} readOnly />
              <code className="pg-out">{JSON.stringify({ title: title, owner: owner })}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.schema-form@1': {
    group: 'Fields',
    about: 'A form from a struct type of a facet: fields from its ui.* annotations, under their group headings, starting at their defaults.',
    demos: [
      {
        title: 'From a struct',
        note: 'The token field is annotated rookery.ui.*, read here with prefix="rookery.ui.". What the form gives back is the struct\'s value.',
        render: () => {
          const [out, setOut] = useState<unknown>();
          return (
            <div className="pg-stack">
              <SchemaForm facet={SAMPLE_FACET} type="MachineSpec" prefix="rookery.ui." submit="Create" onChange={setOut} onSubmit={(v) => void ui.toast({ title: `Create ${String(v.name)}` })} />
              <code className="pg-out">{toJson(out, 2)}</code>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.row-editor@1': {
    group: 'Fields',
    about: 'A list of rows to edit, one control per column: environment variables, ports. Each row is a card on a phone.',
    demos: [
      {
        title: 'Environment',
        render: () => {
          const [rows, setRows] = useState<Record<string, unknown>[]>([
            { name: 'NODE_ENV', value: 'production' },
            { name: 'PORT', value: '8080' },
          ]);
          return (
            <div className="pg-stack">
              <RowEditor
                label="Environment variables"
                add="Add variable"
                columns={[
                  { key: 'name', kind: 'text', mono: true, required: true, placeholder: 'NAME' },
                  { key: 'value', kind: 'text', mono: true },
                ]}
                value={rows}
                onChange={setRows}
                problems={rows.some((r) => !r.name) ? Object.fromEntries(rows.flatMap((r, i) => (r.name ? [] : [[`${i}.name`, 'Required.']]))) : undefined}
              />
              <code className="pg-out">{toJson(rows)}</code>
            </div>
          );
        },
      },
      {
        title: 'Ports',
        render: () => {
          const [rows, setRows] = useState<Record<string, unknown>[]>([{ port: 443, proto: 'tcp', bind: 'public' }]);
          return (
            <RowEditor
              label="Ports"
              add="Add port"
              max={4}
              columns={[
                { key: 'port', kind: 'number', min: 1, max: 65535, step: 1, required: true },
                { key: 'proto', title: 'Protocol', kind: 'enum', required: true, default: 'tcp', options: [{ value: 'tcp', label: 'TCP' }, { value: 'udp', label: 'UDP' }] },
                { key: 'bind', kind: 'enum', required: true, default: 'mesh', options: [{ value: 'mesh', label: 'Mesh' }, { value: 'local', label: 'Local' }, { value: 'public', label: 'Public' }] },
              ]}
              title={(r) => (r.port ? `Port ${String(r.port)}` : 'New port')}
              value={rows}
              onChange={setRows}
              empty={<Empty title="No ports" />}
            />
          );
        },
      },
    ],
  },
  'sparrow.setting-row@1': {
    group: 'Fields',
    about: 'One setting: its name and what it does on the left, its control on the right. It stacks on a phone.',
    demos: [
      {
        title: 'Settings',
        render: () => {
          const [on, setOn] = useState(true);
          return (
            <div className="sp-card">
              <SettingRow label="Start with the host" description="Starts the machine when its host boots." for="pg-set-1">
                <Switch id="pg-set-1" checked={on} onChange={setOn} />
              </SettingRow>
              <SettingRow label="Region" description="Where new machines go." for="pg-set-2">
                <Select labelledBy="pg-set-2-label" value="eu" onChange={() => {}} options={[{ value: 'eu', label: 'Europe' }, { value: 'us', label: 'United States' }]} />
              </SettingRow>
              <SettingRow label="Delete the project" description="Removes every machine in it. This cannot be undone." danger>
                <Button variant="danger" size="sm">Delete</Button>
              </SettingRow>
            </div>
          );
        },
      },
      {
        title: 'Stacked, as in a settings editor',
        render: () => {
          const [zone, setZone] = useState('Europe/Berlin');
          const menu = [
            { label: 'Reset', icon: 'rotate-ccw', run: () => setZone('') },
            { label: 'Copy setting ID', icon: 'copy', group: 'copy', run: () => {} },
          ];
          return (
            <div>
              <SettingRow stack label="Time zone" description="An IANA time zone for times shown." for="pg-set-3" modified={!!zone} menu={menu} meta={<span className="sp-mono">rookery.timezone</span>}>
                <TextField id="pg-set-3" value={zone} onChange={setZone} />
              </SettingRow>
              <SettingRow stack label="Locale" description="A language tag, such as en-GB." for="pg-set-4" menu={menu} meta={<span className="sp-mono">rookery.locale</span>}>
                <TextField id="pg-set-4" value="" onChange={() => {}} />
              </SettingRow>
            </div>
          );
        },
      },
      {
        title: 'In an inspector (sp-inspector), as in Settings',
        render: () => {
          const [zone, setZone] = useState('Europe/Berlin');
          const [day, setDay] = useState('monday');
          const [on, setOn] = useState(false);
          return (
            <div className="sp-inspector">
              <SettingRow stack label="Time zone" description="An IANA time zone, such as Europe/Berlin, for times shown and things scheduled. Empty: the device's." for="pg-set-5" meta={<span className="sp-mono">rookery.timezone</span>}>
                <TextField id="pg-set-5" value={zone} onChange={setZone} />
              </SettingRow>
              <SettingRow stack label="First day of the week" for="pg-set-6" meta={<span className="sp-mono">rookery.weekStart</span>}>
                <Select id="pg-set-6" labelledBy="pg-set-6-label" value={day} onChange={setDay} options={['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => ({ value: d, label: d.charAt(0).toUpperCase() + d.slice(1) }))} />
              </SettingRow>
              <div className="sp-form sp-pad">
                <Field label="Icon labels" for="pg-set-7">
                  <Switch id="pg-set-7" checked={on} onChange={setOn} />
                </Field>
                <Field label="Callback port" for="pg-set-8">
                  <TextField id="pg-set-8" value="" onChange={() => {}} placeholder="any" mono />
                </Field>
              </div>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.field.text@1': controlPage('text'),
  'sparrow.field.longtext@1': controlPage('longtext'),
  'sparrow.field.number@1': controlPage('number'),
  'sparrow.field.boolean@1': controlPage('boolean'),
  'sparrow.field.enum@1': controlPage('enum'),
  'sparrow.field.secret@1': controlPage('secret'),
  'sparrow.field.date@1': controlPage('date'),
  'sparrow.field.datetime@1': controlPage('datetime'),
  'sparrow.field.bytes@1': controlPage('bytes'),
  'sparrow.field.tags@1': controlPage('tags'),
  'sparrow.field.json@1': controlPage('json'),
  'sparrow.field.richtext@1': controlPage('richtext'),
  'sparrow.field.currency@1': controlPage('currency'),
  'sparrow.field.ref@1': controlPage('ref'),
  'sparrow.field.blob@1': controlPage('blob'),
  'sparrow.field.vector@1': controlPage('vector'),
  ...NAV_PAGES,
  ...TABS_PAGES,
  ...SHELL_PAGES,
  ...TERMINAL_PAGES,
  ...WIDGET_PAGES,
  ...MESSAGE_PAGES,
};

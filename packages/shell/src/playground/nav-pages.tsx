// Playground pages for the navigation parts (docs/ui.md 5.12): a made-up hub on a Nav of its own, with hosts whose
// pages are in two groups, a host's jobs, an inline collection of chats with every operation, and a working set.

import { useMemo, useState, type ReactNode } from 'react';
import { Contributions, Nav, useCollection, type CollectionEntry, type Item, type PageEntry, type Ref, type SectionEntry } from '@crow/kit/nav.js';
import { HistoryArrows, Trail } from '@crow/kit/navigation.js';
import { Collection, CollectionQuery, NavCollection, NavEntry, NavItem, NavLevel, NavSection, NavSet } from '@crow/kit/nav-parts.js';
import { Kbd } from '@crow/kit/primitives.js';
import { root, useNav } from '@crow/kit/root.js';
import { cell } from '@crow/kit/cell.js';
import type { Page } from './pages.js';

const HOSTS = ['build-01', 'db-primary', 'staging-web', 'gpu-lab', 'edge-ams', 'edge-fra', 'edge-nyc', 'edge-sin', 'edge-syd', 'mail'];
const TONE = ['ok', 'ok', 'warn', 'danger', 'ok', 'ok', 'ok', 'neutral', 'ok', 'ok'] as const;
const REGION = ['eu', 'eu', 'eu', 'us', 'eu', 'eu', 'us', 'ap', 'ap', 'eu'];
const host = (id: string): Ref => ({ kind: 'demo.host', id, label: id });
const job = (h: string, n: number): Ref => ({ kind: 'demo.job', id: `${h}#${n}`, label: `#${400 + n}` });

const Note = (p: { children: ReactNode }) => <p className="pg-note">{p.children}</p>;

/** A fresh demo Nav at its root. */
export function demoNav(): Nav {
  const c = new Contributions();
  const nav = new Nav(c);
  // The demo asks and toasts through the page's own overlays.
  nav.setAsk({ toast: (o) => void root.overlays.toast(o), confirm: (o) => root.overlays.ask<boolean>('confirm', o) });
  const hosts = (): Item[] =>
    HOSTS.map((h, i) => ({
      id: h,
      label: h,
      icon: 'server',
      status: { tone: TONE[i]!, label: TONE[i]! },
      meta: REGION[i],
      fields: { region: REGION[i] },
      ref: host(h),
      menu: [{ label: 'Restart', icon: 'refresh', run: () => {} }],
    }));
  c.nodes.add({ kind: 'subject', id: 'demo.settings', label: 'Settings', icon: 'sliders', in: 'manage' });
  c.nodes.add({ kind: 'page', id: 'demo.settings.hub', label: 'Hub', icon: 'sliders', in: 'demo.settings', render: () => 'hub' });
  c.nodes.add({ kind: 'page', id: 'demo.settings.app', label: 'This app', icon: 'monitor', in: 'demo.settings', render: () => 'app' });
  c.nodes.add({ kind: 'page', id: 'demo.overview', label: 'Overview', icon: 'overview', order: 0, render: () => 'overview' });
  c.nodes.add({
    kind: 'collection',
    id: 'demo.hosts',
    label: 'Hosts',
    icon: 'server',
    order: 1,
    noun: 'host',
    show: 'own',
    search: true,
    items: hosts,
    filters: [
      { kind: 'folder', id: 'all', label: 'All' },
      { kind: 'folder', id: 'trouble', label: 'Needs a look', match: (it) => it.status?.tone === 'warn' || it.status?.tone === 'danger' },
      { kind: 'facet', id: 'region', label: 'Region', field: 'region' },
    ],
    groupBy: [{ id: 'region', label: 'Region', by: (it) => String(it.fields?.region ?? '') }],
    ops: { create: () => root.overlays.toast({ title: 'A demo makes no hosts' }) },
  });
  c.nodes.add({ kind: 'page', id: 'demo.keys', label: 'Keys', icon: 'key', group: 'Access', order: 2, render: () => 'keys' });
  c.nodes.add({ kind: 'page', id: 'demo.people', label: 'People', icon: 'users', group: 'Access', order: 3, render: () => 'people' });
  const chats = cell<Item[]>(
    ['Plan the release', 'Mesh is slow', 'Storage plan', 'Rename nests', 'Backups', 'Old migration', 'Metrics'].map((label, i) => ({
      id: `c${i}`,
      label,
      icon: 'message-square',
      ref: { kind: 'demo.chat', id: `c${i}`, label },
      ...(i === 0 ? { unread: 2, status: { tone: 'info' as const, label: 'Working' } } : {}),
      ...(i === 5 ? { archived: true } : {}),
      fields: { day: i < 2 ? 'Today' : i < 4 ? 'Yesterday' : 'Earlier' },
    })),
  );
  const refreshChats = () => nav.collection('demo.chats')?.setQuery({});
  let removed: Item[] = [];
  c.nodes.add({
    kind: 'collection',
    id: 'demo.chats',
    label: 'Chats',
    icon: 'message-square',
    order: 4,
    noun: 'chat',
    show: 'inline',
    search: true,
    limit: 4,
    items: () => chats.peek(),
    filters: [
      { kind: 'folder', id: 'all', label: 'All' },
      { kind: 'folder', id: 'unread', label: 'Unread', match: (it) => !!it.unread },
      { kind: 'toggle', id: 'archived', label: 'Archived', reveals: (it) => !!it.archived },
    ],
    groupBy: [{ id: 'day', label: 'Day', by: (it) => String(it.fields?.day ?? '') }],
    ops: {
      create: () => {
        chats.set([{ id: `c${Date.now()}`, label: 'New chat', icon: 'message-square', fields: { day: 'Today' } }, ...chats.peek()]);
        refreshChats();
      },
      rename: (it, label) => {
        chats.set(chats.peek().map((x) => (x.id === it.id ? { ...x, label } : x)));
        refreshChats();
      },
      pin: (it, on) => {
        chats.set(chats.peek().map((x) => (x.id === it.id ? { ...x, pinned: on } : x)));
        refreshChats();
      },
      archive: (items, on) => {
        chats.set(chats.peek().map((x) => (items.some((i) => i.id === x.id) ? { ...x, archived: on } : x)));
        refreshChats();
      },
      remove: (items) => {
        removed = chats.peek().filter((x) => items.some((i) => i.id === x.id));
        chats.set(chats.peek().filter((x) => !removed.includes(x)));
        refreshChats();
      },
      restore: () => {
        chats.set([...removed, ...chats.peek()]);
        refreshChats();
      },
    },
  });
  c.nodes.add({ kind: 'page', id: 'demo.chat.main', for: 'demo.chat', label: 'Chat', render: () => 'chat' });
  c.nodes.add({ kind: 'page', id: 'demo.host.overview', for: 'demo.host', label: 'Overview', icon: 'overview', group: 'Run', order: 1, render: () => 'o' });
  c.nodes.add({
    kind: 'collection',
    id: 'demo.host.jobs',
    for: 'demo.host',
    label: 'Jobs',
    icon: 'play',
    group: 'Run',
    order: 2,
    noun: 'job',
    show: 'own',
    items: (_q, t) =>
      [1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), label: `#${400 + n}`, meta: `${n * 3}m`, status: { tone: n === 2 ? 'danger' : 'ok' }, ref: job(t!.id, n) })),
  });
  c.nodes.add({ kind: 'page', id: 'demo.host.logs', for: 'demo.host', label: 'Logs', icon: 'file-text', group: 'Run', order: 3, render: () => 'logs' });
  c.nodes.add({ kind: 'page', id: 'demo.host.files', for: 'demo.host', label: 'Files', icon: 'folder', group: 'Storage', order: 4, render: () => 'files' });
  c.nodes.add({ kind: 'page', id: 'demo.host.disks', for: 'demo.host', label: 'Disks', icon: 'hard-drive', group: 'Storage', order: 5, render: () => 'disks' });
  c.nodes.add({ kind: 'page', id: 'demo.job.main', for: 'demo.job', label: 'Job', render: () => 'job' });
  return nav;
}

/** The demo Nav at a host's Jobs with one job open. */
export function inJob(): Nav {
  const nav = demoNav();
  nav.go('demo.hosts');
  nav.open(host('db-primary'), { page: 'demo.host.jobs' });
  nav.open(job('db-primary', 2), { from: 'demo.host.jobs' });
  return nav;
}

/** Where the demo Nav is, as text. */
function Where(p: { nav: Nav }): ReactNode {
  useNav(p.nav);
  const text =
    p.nav
      .location()
      .stack.map((s) => (s.ref ? `${s.ref.label ?? s.ref.id}${s.page ? ` (${s.page.split('.').pop()})` : ''}` : `${s.node}${s.page ? ` (${s.page.split('.').pop()})` : ''}`))
      .join(' / ') || 'Home';
  return <code className="pg-out">{text}</code>;
}

function SidebarDemo({ make }: { make: () => Nav }): ReactNode {
  const nav = useMemo(make, []);
  useNav(nav);
  return (
    <div className="pg-stack">
      <div className="pg-sidebar">
        <NavLevel level={nav.level()} form="sidebar" />
      </div>
      <Where nav={nav} />
    </div>
  );
}

type NavPart =
  | 'sparrow.trail@1'
  | 'sparrow.history-arrows@1'
  | 'sparrow.nav-level@1'
  | 'sparrow.nav-section@1'
  | 'sparrow.nav-entry@1'
  | 'sparrow.nav-collection@1'
  | 'sparrow.nav-item@1'
  | 'sparrow.nav-set@1'
  | 'sparrow.collection@1'
  | 'sparrow.collection-query@1';

export const NAV_PAGES: Record<NavPart, Page> = {
  'sparrow.trail@1': {
    group: 'Navigation',
    about: 'Where the person is: each level drilled into, with a switcher beside a thing for its siblings.',
    demos: [
      {
        title: 'Trail',
        note: 'The chevrons beside a crumb list its siblings. On a phone only back and the title show.',
        render: () => {
          const nav = useMemo(() => inJob(), []);
          useNav(nav);
          return (
            <div className="pg-stack">
              <Trail crumbs={nav.trail()} />
              <Where nav={nav} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.history-arrows@1': {
    group: 'Navigation',
    about: 'Back and forward through the locations visited. Right-click an arrow to list where it leads.',
    demos: [
      {
        title: 'History',
        note: 'Siblings replace each other, so back leads up the tree rather than through every host passed on the way.',
        render: () => {
          const nav = useMemo(() => inJob(), []);
          useNav(nav);
          const stops = nav.stops();
          return (
            <div className="pg-stack">
              <div className="pg-row">
                <HistoryArrows behind={stops.behind} ahead={stops.ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />
                <Where nav={nav} />
              </div>
              <Note>
                Keys: <Kbd keys="mod+[" /> <Kbd keys="mod+]" />, <Kbd keys="alt+arrowleft" /> <Kbd keys="alt+arrowright" /> and the mouse’s side buttons.
              </Note>
              <ul className="pg-list">
                {stops.behind.map((s) => (
                  <li key={s.index}>{s.label}</li>
                ))}
              </ul>
              {stops.behind.length === 0 ? <span>No stops behind.</span> : null}
            </div>
          );
        },
      },
    ],
  },
  'sparrow.nav-level@1': {
    group: 'Navigation',
    about: 'One level of the tree in the form a shell draws it: a sidebar, an icon rail, home tiles, or a phone’s drawer.',
    demos: [
      { title: 'Sidebar, at the root', note: 'Manage first, then Apps with the chats inline, then the Access group.', render: () => <SidebarDemo make={demoNav} /> },
      { title: 'Sidebar, in a thing', note: 'A host’s pages by group; the arrow leaves the host and the chevrons switch host.', render: () => <SidebarDemo make={inJob} /> },
      {
        title: 'Rail',
        note: 'Each section a box that folds; the least recently used folds first when they do not fit.',
        render: () => {
          const nav = useMemo(() => inJob(), []);
          useNav(nav);
          return (
            <div className="pg-stack">
              <div className="pg-rail">
                <NavLevel level={nav.level()} form="rail" />
              </div>
              <Where nav={nav} />
            </div>
          );
        },
      },
      {
        title: 'Home',
        note: 'A shelf per section; an inline collection’s items are tiles of their own.',
        render: () => {
          const nav = useMemo(() => demoNav(), []);
          useNav(nav);
          return (
            <div className="pg-stack">
              <NavLevel level={nav.level()} form="home" />
              <Where nav={nav} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.nav-section@1': {
    group: 'Navigation',
    about: 'A heading over entries. It folds unless it holds what is shown.',
    demos: [
      {
        title: 'Section',
        render: () => {
          const nav = useMemo(() => demoNav(), []);
          useNav(nav);
          const sec = nav.level().entries.find((e): e is SectionEntry => e.kind === 'section' && e.id === 'group:Access');
          const [folded, setFolded] = useState(false);
          return (
            <div className="pg-sidebar">
              {sec ? (
                <NavSection entry={sec} form="sidebar" folded={folded} onFold={setFolded}>
                  <ul className="sp-side__rows">
                    {(sec.entries as PageEntry[]).map((e) => (
                      <NavEntry key={e.id} entry={e} form="sidebar" />
                    ))}
                  </ul>
                </NavSection>
              ) : null}
            </div>
          );
        },
      },
    ],
  },
  'sparrow.nav-entry@1': {
    group: 'Navigation',
    about: 'One destination: a row in a sidebar, a tile at home, a tile on a rail.',
    demos: [
      {
        title: 'Forms',
        render: () => {
          const entry = { kind: 'page' as const, id: 'x', label: 'Machines', icon: 'server', badge: 3, current: false, within: false, open: () => {}, menu: [{ label: 'Make a machine', run: () => {} }] };
          return (
            <div className="pg-row">
              <div className="pg-sidebar">
                <ul className="sp-side__rows">
                  <NavEntry entry={entry} form="sidebar" />
                  <NavEntry entry={{ ...entry, label: 'Shown', current: true }} form="sidebar" />
                </ul>
              </div>
              <NavEntry entry={entry} form="home" />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.nav-collection@1': {
    group: 'Navigation',
    about: 'A collection in the navigation: its items under its heading, with its search, folders, New action and menus.',
    demos: [
      {
        title: 'Chats',
        note: 'Right-click a chat for Rename, Pin, Archive and Remove (with Undo). Four show before “Show more”.',
        render: () => {
          const nav = useMemo(() => demoNav(), []);
          useNav(nav);
          const entry = nav.level().entries.flatMap((e) => (e.kind === 'section' ? e.entries : [e])).find((e): e is CollectionEntry => e.kind === 'collection' && e.id === 'demo.chats');
          return (
            <div className="pg-stack">
              <div className="pg-sidebar">{entry ? <NavCollection entry={entry} form="sidebar" /> : null}</div>
              <Where nav={nav} />
            </div>
          );
        },
      },
      {
        title: 'Grouped by day',
        render: () => {
          const nav = useMemo(() => {
            const n = demoNav();
            n.collection('demo.chats')!.setQuery({ group: 'day' });
            return n;
          }, []);
          useNav(nav);
          const entry = nav.level().entries.flatMap((e) => (e.kind === 'section' ? e.entries : [e])).find((e): e is CollectionEntry => e.kind === 'collection' && e.id === 'demo.chats');
          return <div className="pg-sidebar">{entry ? <NavCollection entry={entry} form="sidebar" /> : null}</div>;
        },
      },
    ],
  },
  'sparrow.nav-item@1': {
    group: 'Navigation',
    about: 'One item of a collection: its mark, status, unread count and meta, its menu, and Rename in place.',
    demos: [
      {
        title: 'Items',
        render: () => {
          const nav = useMemo(() => demoNav(), []);
          const s = useCollection(nav.collection('demo.chats')!);
          return (
            <div className="pg-sidebar">
              <ul className="sp-side__rows">
                {s
                  .items()
                  .slice(0, 3)
                  .map((it) => (
                    <NavItem key={it.id} item={it} state={s} form="sidebar" />
                  ))}
              </ul>
            </div>
          );
        },
      },
    ],
  },
  'sparrow.nav-set@1': {
    group: 'Navigation',
    about: 'The working set: the things open right now, as tabs that switch and close.',
    demos: [
      {
        title: 'Open files',
        render: () => {
          const [items, setItems] = useState<Item[]>([
            { id: 'a', label: 'nav.ts', icon: 'file' },
            { id: 'b', label: 'nav-parts.tsx', icon: 'file', dirty: true },
            { id: 'c', label: 'Terminal', icon: 'terminal' },
          ]);
          const [active, setActive] = useState('a');
          return (
            <NavSet
              form="rail"
              entry={{
                kind: 'set',
                id: 'demo.open',
                label: 'Open',
                items,
                active,
                open: (it) => setActive(it.id),
                close: (it) => setItems(items.filter((x) => x.id !== it.id)),
              }}
            />
          );
        },
      },
    ],
  },
  'sparrow.collection@1': {
    group: 'Navigation',
    about: 'A collection as a page’s body: its query bar, then its items as a table, tiles, rows or a board.',
    demos: [
      {
        title: 'List',
        render: () => {
          const s = useMemo(() => demoNav().collection('demo.hosts')!, []);
          return <Collection state={s} form="list" />;
        },
      },
      {
        title: 'Tiles',
        render: () => {
          const s = useMemo(() => demoNav().collection('demo.hosts')!, []);
          return <Collection state={s} form="tiles" />;
        },
      },
      {
        title: 'Board, by region',
        render: () => {
          const s = useMemo(() => {
            const st = demoNav().collection('demo.hosts')!;
            st.setQuery({ group: 'region' });
            return st;
          }, []);
          return <Collection state={s} form="board" />;
        },
      },
    ],
  },
  'sparrow.collection-query@1': {
    group: 'Navigation',
    about: 'A collection’s query: its search, folders with their counts, facets and toggles, sorting and grouping.',
    demos: [
      {
        title: 'Hosts',
        render: () => {
          const s = useCollection(useMemo(() => demoNav().collection('demo.hosts')!, []));
          return (
            <div className="pg-stack">
              <CollectionQuery state={s} form="bar" />
              <code className="pg-out">{JSON.stringify(s.query())}</code>
            </div>
          );
        },
      },
    ],
  },
};

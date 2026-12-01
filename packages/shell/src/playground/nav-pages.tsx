// Playground pages for the navigation parts: a made-up hub with hosts that enter as scopes, two lenses over a
// host's views, jobs that drill in under a host, and a Recent section, all on a Nav of its own.

import { For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Contributions, Nav, type PlaceRecord, type Ref } from '@crow/kit/nav.js';
import { HistoryArrows, LensSwitch, NavSidebar, Trail } from '@crow/kit/navigation.js';
import { Kbd } from '@crow/kit/primitives.js';
import type { Page } from './pages.js';

const HOSTS = ['build-01', 'db-primary', 'staging-web', 'gpu-lab', 'edge-ams', 'edge-fra', 'edge-nyc', 'edge-sin', 'edge-syd', 'mail'];
const TONE = ['ok', 'ok', 'warn', 'danger', 'ok', 'ok', 'ok', 'neutral', 'ok', 'ok'] as const;
const host = (id: string): Ref => ({ kind: 'demo.host', id });
const job = (h: string, n: number): Ref => ({ kind: 'demo.job', id: `${h}#${n}`, label: `#${400 + n}` });

const Note = (p: { children: JSX.Element }) => <p class="pg-note">{p.children}</p>;

/** A fresh demo Nav, at a host's Jobs with one job open. */
export function demoNav(): Nav {
  const c = new Contributions();
  const nav = new Nav(c);
  const hostRecs = (): PlaceRecord[] =>
    HOSTS.map((h, i) => ({ id: h, label: h, icon: 'server', tone: TONE[i], ref: host(h), menu: [{ label: 'Restart', icon: 'refresh', run: () => {} }] }));
  c.places.add({ id: 'demo.overview', label: 'Overview', icon: 'overview', order: 0, view: () => 'overview' });
  c.places.add({ id: 'demo.hosts', label: 'Hosts', icon: 'server', order: 1, enters: true, noun: 'host', count: () => HOSTS.length, records: hostRecs, view: () => 'hosts' });
  c.places.add({ id: 'demo.keys', label: 'Keys', icon: 'key', group: 'Access', order: 2, view: () => 'keys' });
  c.places.add({ id: 'demo.people', label: 'People', icon: 'users', group: 'Access', order: 3, view: () => 'people' });
  c.places.add({ id: 'demo.hostlist', label: 'Pinned hosts', icon: 'pin', order: 4, entries: { limit: 3 }, records: () => hostRecs().slice(0, 6), view: () => 'pinned' });
  c.places.add({ id: 'demo.audit', label: 'Audit log', icon: 'history', section: 'manage', view: () => 'audit' });
  c.views.add({ id: 'demo.host.overview', for: 'demo.host', label: 'Overview', icon: 'overview', order: 1, render: () => 'o' });
  c.views.add({
    id: 'demo.host.jobs',
    for: 'demo.host',
    label: 'Jobs',
    icon: 'play',
    order: 2,
    noun: 'job',
    entries: { limit: 4 },
    records: (t) => [1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), label: `#${400 + n}`, meta: `${n * 3}m`, tone: n === 2 ? 'danger' : 'ok', ref: job(t.id, n) })),
    render: () => 'jobs',
  });
  c.views.add({ id: 'demo.host.logs', for: 'demo.host', label: 'Logs', icon: 'file-text', order: 3, render: () => 'logs' });
  c.views.add({ id: 'demo.host.files', for: 'demo.host', label: 'Files', icon: 'folder', order: 4, render: () => 'files' });
  c.views.add({ id: 'demo.host.disks', for: 'demo.host', label: 'Disks', icon: 'hard-drive', order: 5, render: () => 'disks' });
  c.views.add({ id: 'demo.job.main', for: 'demo.job', label: 'Job', render: () => 'job' });
  c.lenses.add({ id: 'demo.run', for: 'demo.host', label: 'Run', icon: 'play', hue: 'sky', order: 1, views: ['demo.host.overview', 'demo.host.jobs', 'demo.host.logs'] });
  c.lenses.add({ id: 'demo.store', for: 'demo.host', label: 'Storage', icon: 'database', hue: 'amber', order: 2, views: ['demo.host.files', 'demo.host.disks'] });
  nav.go('demo.hosts');
  nav.open(host('db-primary'));
  nav.setView('demo.host.jobs');
  nav.open(job('db-primary', 2), { as: 'push' });
  return nav;
}

/** Where the demo Nav is, as text. */
function Where(p: { nav: Nav }): JSX.Element {
  const text = () =>
    p.nav
      .location()
      .stack.map((s) => (s.ref ? `${s.ref.label ?? s.ref.id}${s.view ? ` (${s.view.split('.').pop()})` : ''}` : s.place))
      .join(' / ');
  return <code class="pg-out">{text()}</code>;
}

export const NAV_PAGES: Record<'sparrow.trail@1' | 'sparrow.lens-switch@1' | 'sparrow.nav-sidebar@1' | 'sparrow.history-arrows@1', Page> = {
  'sparrow.trail@1': {
    group: 'Navigation',
    about: 'Where the person is: the place and each thing drilled into, with a switcher beside each crumb.',
    demos: [
      {
        title: 'Trail',
        note: 'The chevrons beside a crumb list its siblings. On a phone only back and the title show.',
        render: () => {
          const nav = demoNav();
          return (
            <div class="pg-stack">
              <Trail crumbs={nav.trail()} />
              <Where nav={nav} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.lens-switch@1': {
    group: 'Navigation',
    about: 'Ways of looking at one kind of thing. Each lens remembers what it last showed, and switching lens does not add to the history.',
    demos: [
      {
        title: 'Lenses',
        note: 'Ctrl+1 and Ctrl+2 (⌘ on a Mac) switch in a shell. Put on Storage, then Run: the open job comes back.',
        render: () => {
          const nav = demoNav();
          return (
            <div class="pg-stack">
              <LensSwitch lenses={nav.lenses()} />
              <Where nav={nav} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.nav-sidebar@1': {
    group: 'Navigation',
    about: 'The places, grouped, with sections that list their records; inside a scope, the way up, a switcher, the lens and the scope’s views with their entries.',
    demos: [
      {
        title: 'In a scope',
        note: 'Jobs lists four entries and folds the rest. The arrow at the top leaves the host; the chevrons switch host.',
        render: () => {
          const nav = demoNav();
          return (
            <div class="pg-stack">
              <div class="pg-sidebar">
                <NavSidebar sidebar={nav.sidebar()} />
              </div>
              <Where nav={nav} />
            </div>
          );
        },
      },
      {
        title: 'Places',
        note: 'Pinned hosts is a section of its own; Audit log is listed last, with the screens a shell manages.',
        render: () => {
          const nav = demoNav();
          nav.go('demo.keys');
          return (
            <div class="pg-stack">
              <div class="pg-sidebar">
                <NavSidebar sidebar={nav.sidebar()} />
              </div>
              <Where nav={nav} />
            </div>
          );
        },
      },
    ],
  },
  'sparrow.history-arrows@1': {
    group: 'Navigation',
    about: 'Back and forward through the places visited. Right-click an arrow to list where it leads.',
    demos: [
      {
        title: 'History',
        note: 'Siblings replace each other, so back leads up the hierarchy rather than through every host passed on the way.',
        render: () => {
          const nav = demoNav();
          const stops = () => nav.stops();
          return (
            <div class="pg-stack">
              <div class="pg-row">
                <HistoryArrows behind={stops().behind} ahead={stops().ahead} onBack={() => nav.back()} onForward={() => nav.forward()} />
                <Where nav={nav} />
              </div>
              <Note>
                Keys: <Kbd keys="mod+[" /> <Kbd keys="mod+]" />, <Kbd keys="alt+arrowleft" /> <Kbd keys="alt+arrowright" /> and the mouse’s side buttons.
              </Note>
              <ul class="pg-list">
                <For each={stops().behind}>{(s) => <li>{s.label}</li>}</For>
              </ul>
              <Show when={stops().behind.length === 0}>
                <span>No stops behind.</span>
              </Show>
            </div>
          );
        },
      },
    ],
  },
};

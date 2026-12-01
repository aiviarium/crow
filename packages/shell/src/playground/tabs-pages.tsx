// The playground page for sparrow.tabs@1: panels, the strip alone, overflow in a box whose width changes, the
// segmented look, closable tabs and right to left.

import { createSignal } from 'solid-js';
import { Button, IconButton, Slider, Tabs, type TabItem } from '@crow/kit';
import type { Page } from './pages.js';

const Panel = (p: { text: string }) => <p class="pg-note">{p.text}</p>;

const MACHINE: TabItem[] = [
  { id: 'overview', label: 'Overview', icon: 'overview', render: () => <Panel text="4 cores, 8 GiB, running for 3 days." /> },
  { id: 'disks', label: 'Disks', icon: 'hard-drive', count: 3, render: () => <Panel text="root, data and scratch." /> },
  { id: 'network', label: 'Network', icon: 'globe', render: () => <Panel text="Two interfaces, one public address." /> },
  { id: 'logs', label: 'Logs', icon: 'file-text', count: 0, render: () => <Panel text="Nothing logged in the last hour." /> },
  { id: 'snapshots', label: 'Snapshots', icon: 'history', disabled: true, render: () => <Panel text="Snapshots" /> },
];

const REGIONS = ['Amsterdam', 'Frankfurt', 'London', 'Paris', 'Madrid', 'Milan', 'Stockholm', 'Warsaw', 'New York', 'Toronto', 'São Paulo', 'Singapore', 'Sydney', 'Tokyo', 'Mumbai', 'Johannesburg'];
const regionTabs = (): TabItem[] => REGIONS.map((r) => ({ id: r.toLowerCase().replace(/[^a-z]+/g, '-'), label: r, render: () => <Panel text={`Machines in ${r}.`} /> }));

export const TABS_PAGES: Record<'sparrow.tabs@1', Page> = {
  'sparrow.tabs@1': {
    group: 'Navigation',
    about: 'Sections of one thing, one shown at a time: a strip of tabs with the chosen tab’s panel under it, or the strip alone for a caller that draws the content itself.',
    demos: [
      {
        title: 'With panels',
        note: 'Tab enters the strip at the chosen tab; the arrow keys move and choose, Home and End go to the ends. Snapshots is disabled: the arrows reach it, but it can’t be chosen. A count shows while it is above zero.',
        render: () => <Tabs label="Machine" tabs={MACHINE} />,
      },
      {
        title: 'More tabs than fit',
        note: 'Narrow the box: the strip scrolls sideways (a mouse wheel too), keeps the chosen tab in view, and the chevron lists the tabs out of sight.',
        render: () => {
          const [width, setWidth] = createSignal<number | undefined>(420);
          return (
            <div class="pg-stack">
              <Slider label="Width" value={width()} onChange={setWidth} min={160} max={960} step={10} unit="px" />
              <div data-demo="overflow" style={{ width: `${width()}px`, 'max-width': '100%' }}>
                <Tabs label="Regions" tabs={regionTabs()} defaultValue="tokyo" />
              </div>
            </div>
          );
        },
      },
      {
        title: 'The strip alone, controlled',
        note: 'No tab has a panel: the caller shows what the chosen tab means, here as text. A value that is not a tab shows the first one.',
        render: () => {
          const [at, setAt] = createSignal('jobs');
          return (
            <div class="pg-stack">
              <Tabs label="Activity" value={at()} onChange={setAt} tabs={[{ id: 'jobs', label: 'Jobs' }, { id: 'audit', label: 'Audit' }, { id: 'alerts', label: 'Alerts', count: 2 }]} />
              <code class="pg-out" data-demo="route">{at()}</code>
              <div class="pg-row">
                <Button size="sm" onClick={() => setAt('audit')}>Go to Audit</Button>
                <Button size="sm" onClick={() => setAt('gone')}>Go to a tab that is not there</Button>
              </div>
            </div>
          );
        },
      },
      {
        title: 'Segmented',
        note: 'For two to five short tabs. With fill they share the row, as on a phone.',
        render: () => (
          <div class="pg-stack">
            <Tabs label="Range" variant="segmented" tabs={[{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]} />
            <Tabs label="Source" variant="segmented" fill tabs={[{ id: 'preview', label: 'Preview', render: () => <Panel text="The page as it shows." /> }, { id: 'code', label: 'Code', render: () => <Panel text="<main>…</main>" /> }]} />
          </div>
        ),
      },
      {
        title: 'Closable, with a button after the strip',
        note: 'Delete on a focused tab or a middle click closes it. The plus stays in view while the tabs scroll.',
        render: () => {
          let n = 3;
          const [files, setFiles] = createSignal(['main.ts', 'kit.tsx', 'README.md']);
          const [at, setAt] = createSignal('main.ts');
          const close = (id: string) => {
            const list = files();
            const i = list.indexOf(id);
            const next = list.filter((f) => f !== id);
            setFiles(next);
            if (id === at()) setAt(next[Math.min(i, next.length - 1)] ?? '');
          };
          return (
            <Tabs
              label="Open files"
              value={at()}
              onChange={setAt}
              onClose={close}
              tabs={files().map((f) => ({ id: f, label: f, icon: 'file-text', render: () => <Panel text={`Editing ${f}.`} /> }))}
              end={
                <IconButton
                  icon="plus"
                  label="New file"
                  size="sm"
                  onClick={() => {
                    const f = `untitled-${++n}.ts`;
                    setFiles([...files(), f]);
                    setAt(f);
                  }}
                />
              }
            />
          );
        },
      },
      {
        title: 'Right to left',
        note: 'The strip reads from the right: the arrow keys follow the reading direction, and the menu of hidden tabs sits at the left end.',
        render: () => (
          <div dir="rtl" data-demo="rtl" style={{ width: '320px', 'max-width': '100%' }}>
            <Tabs label="Regions" tabs={REGIONS.slice(0, 8).map((r) => ({ id: r, label: r }))} />
          </div>
        ),
      },
    ],
  },
};

/// <reference lib="dom" />
// The playground page for context menus (docs/ui.md 3.4): sparrow.context-menu@1 on an area, and the kit-wide
// menus every item, text field and selection gets, with the browser's own menu suppressed everywhere else.

import { useEffect, useRef, useState } from 'react';
import { ContextMenu, PointMenu, Rows, Table, Tabs, TextArea, TextField, WithMenu, longPress, shellUi, type MenuItem, type TabItem } from '@crow/kit';
import type { Page } from './pages.js';

const ui = shellUi('playground-menus');
const say = (title: string) => () => ui.toast({ title });

type Machine = { id: string; name: string; state: string; cores: number };
const MACHINES: Machine[] = [
  { id: 'build-01', name: 'build-01', state: 'running', cores: 8 },
  { id: 'build-02', name: 'build-02', state: 'stopped', cores: 8 },
  { id: 'db-01', name: 'db-01', state: 'running', cores: 16 },
];
const machineMenu = (m: { name: string }): MenuItem[] => [
  { label: 'Open', icon: 'external', run: say(`Opened ${m.name}`) },
  { label: 'Restart', icon: 'refresh', run: say(`Restarting ${m.name}`) },
  { label: 'Copy name', icon: 'copy', group: 'copy', run: say(`Copied ${m.name}`) },
  { label: 'Delete', icon: 'trash', danger: true, run: say(`Deleted ${m.name}`) },
];

export const MENU_PAGES: Record<'sparrow.context-menu@1', Page> = {
  'sparrow.context-menu@1': {
    group: 'Overlays',
    about:
      'Every item with actions opens them on a right-click, a long press, Shift+F10 or the menu key: table rows, list rows, tabs, nav entries, and anything wrapped in WithMenu or given itemMenu. Text fields and selected text get Cut, Copy, Paste and Select all; elsewhere the browser’s own menu never shows. sparrow.context-menu@1 is the same for a whole area that takes focus itself.',
    demos: [
      {
        title: 'Table rows',
        note: 'Right-click a row, or tab to its open button and press Shift+F10 or the menu key. The same actions are behind the row’s menu button. On a phone, press and hold a row.',
        render: () => (
          <Table
            label="Machines"
            rows={MACHINES}
            rowKey={(m) => m.id}
            columns={[
              { key: 'name', title: 'Name' },
              { key: 'state', title: 'State' },
              { key: 'cores', title: 'Cores', align: 'end' },
            ]}
            onOpen={(m) => ui.toast({ title: `Opened ${m.name}` })}
            menu={machineMenu}
          />
        ),
      },
      {
        title: 'List rows',
        note: 'A row of sparrow.rows@1 with `menu` opens it on a right-click or a long press too.',
        render: () => <Rows label="Machines" items={MACHINES.map((m) => ({ id: m.id, label: m.name, sub: `${m.cores} cores`, icon: 'server', onOpen: say(`Opened ${m.name}`), menu: machineMenu(m) }))} />,
      },
      {
        title: 'Tabs',
        note: 'Right-click a tab: its own actions, then Close and Close others, since these tabs close.',
        render: () => {
          const [tabs, setTabs] = useState<TabItem[]>(['main.ts', 'kit.tsx', 'menus.tsx'].map((f) => ({ id: f, label: f, icon: 'file' })));
          return (
            <Tabs
              label="Files"
              tabs={tabs}
              onClose={(id) => setTabs((ts) => ts.filter((t) => t.id !== id))}
              menu={(t) => [{ label: 'Copy path', icon: 'copy', run: say(`Copied src/${t.label}`) }]}
            />
          );
        },
      },
      {
        title: 'Any element',
        note: 'WithMenu (or itemMenu as a ref) gives any element an item’s actions without drawing anything of its own.',
        render: () => (
          <WithMenu items={machineMenu({ name: 'build-01' })} label="build-01 actions">
            <button type="button" className="pg-card" data-demo="tile">
              <strong>build-01</strong>
              <span className="sp-muted">Running, 8 cores</span>
            </button>
          </WithMenu>
        ),
      },
      {
        title: 'An area that takes focus',
        note: 'sparrow.context-menu@1: the card is a tab stop of its own, for an area with nothing focusable in it.',
        render: () => (
          <ContextMenu items={machineMenu({ name: 'build-01' })} label="Machine actions">
            <div className="pg-card">
              <strong>build-01</strong>
              <div className="sp-muted">Running, 8 cores</div>
            </div>
          </ContextMenu>
        ),
      },
      {
        title: 'Text',
        note: 'Right-click in a field or on selected text: Cut, Copy, Paste and Select all, greyed out when there is nothing to act on. Paste asks the browser for the clipboard; where it says no, a toast says which keys paste. On a phone a long press keeps the system’s own selection and menu.',
        render: () => {
          const [name, setName] = useState('build-01');
          const [notes, setNotes] = useState('Rebuilt on Tuesday.\nKeep the data disk.');
          return (
            <div className="pg-stack" style={{ maxWidth: '420px' }}>
              <TextField label="Name" value={name} onChange={setName} />
              <TextField label="Read only" value="sk-live-0000" onChange={() => {}} readOnly />
              <TextArea label="Notes" value={notes} onChange={setNotes} rows={3} />
              <div className="pg-editable" contentEditable suppressContentEditableWarning data-demo="editable">
                An editable: select a word and right-click it.
              </div>
              <p className="pg-note" data-demo="prose">
                Plain text: select some of it and right-click the selection to copy it. Right-click anywhere else on the page and nothing opens, not the browser’s menu either.
              </p>
            </div>
          );
        },
      },
      {
        title: 'An editor’s own menu',
        note: 'An editor that claims the right-click (or Shift+F10) and opens PointMenu at the point with its own entries. The menu takes focus from the text, so the arrows and Escape reach it, and gives it back when it closes. “Turn into…” opens a second menu in its place as the first one closes.',
        render: () => {
          type At = { x: number; y: number; items: MenuItem[]; back?: HTMLElement | null };
          const [at, setAt] = useState<At>();
          const editorRef = useRef<HTMLDivElement | null>(null);
          const atRef = useRef(at);
          atRef.current = at;
          useEffect(() => {
            const el = editorRef.current;
            if (!el) return;
            const entries = (x: number, y: number, back: HTMLElement): MenuItem[] => [
              { label: 'Bold', run: say('Bold') },
              { label: 'Turn into…', run: () => setAt({ x, y, back, items: [{ label: 'Heading', run: say('Turned into a heading') }, { label: 'Quote', run: say('Turned into a quote') }] }) },
            ];
            const open = (x: number, y: number) => setAt({ x, y, back: el, items: entries(x, y, el) });
            const onCtx = (e: MouseEvent) => {
              e.preventDefault();
              // A long press sends this as well on Android: one menu for it.
              if (!atRef.current) open(e.clientX, e.clientY);
            };
            const onKey = (e: KeyboardEvent) => {
              if (e.key !== 'F10' || !e.shiftKey) return;
              e.preventDefault();
              const r = el.getBoundingClientRect();
              open(r.left + 16, r.bottom);
            };
            el.addEventListener('contextmenu', onCtx);
            el.addEventListener('keydown', onKey);
            const offLong = longPress(el, (p) => !atRef.current && open(p.x, p.y));
            return () => {
              el.removeEventListener('contextmenu', onCtx);
              el.removeEventListener('keydown', onKey);
              offLong();
            };
          }, []);
          return (
            <div className="pg-stack" style={{ maxWidth: '420px' }}>
              <div
                ref={editorRef}
                className="pg-editable"
                contentEditable
                suppressContentEditableWarning
                data-demo="editor"
                aria-label="Editor"
              >
                Right-click here, or press Shift+F10.
              </div>
              <PointMenu at={at} onClose={() => setAt(undefined)} label="Editor actions" />
            </div>
          );
        },
      },
    ],
  },
};

// Playground pages for the shell parts: the command palette, a split and the appearance settings.

import { createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { AppearanceSettings, CommandPalette, Split } from '@crow/kit/shell.js';
import { Button } from '@crow/kit/kit.js';
import { shellUi } from '@crow/kit';
import type { PaletteSection } from '@crow/kit/types.js';
import type { Page } from './pages.js';

const ui = shellUi('playground-shell');
const say = (title: string) => () => ui.toast({ title });
const Note = (p: { children: JSX.Element }) => <p class="pg-note">{p.children}</p>;

const HOSTS = ['build-01', 'db-primary', 'staging-web', 'gpu-lab', 'edge-ams', 'edge-fra'];
const search = (): PaletteSection[] => [
  { title: 'Places', commands: ['Machines', 'Projects', 'People'].map((l) => ({ id: `p:${l}`, label: l, icon: 'apps', run: say(`Go to ${l}`) })) },
  { title: 'Machines', commands: HOSTS.map((h) => ({ id: `h:${h}`, label: h, hint: 'Machine', icon: 'server', run: say(`Open ${h}`) })) },
];
const actions: PaletteSection[] = [
  {
    title: 'Actions',
    commands: [
      { id: 'a:theme', label: 'Switch theme', icon: 'sun', run: say('Switch theme') },
      { id: 'a:imm', label: 'Immersive view', icon: 'expand', shortcut: 'mod+b', run: say('Immersive') },
    ],
  },
];

export const SHELL_PAGES: Record<'sparrow.command-palette@1' | 'sparrow.split@1' | 'sparrow.appearance-settings@1', Page> = {
  'sparrow.command-palette@1': {
    group: 'Navigation',
    about: 'One field over everything a shell can go to or do: places, records, hub screens and commands. > lists only actions.',
    demos: [
      {
        title: 'Palette',
        note: 'Ctrl+K (⌘K on a Mac) opens it in the console, and Ctrl+Shift+P opens it from anywhere, a text field too. Type “db”, or “>” for actions. On a phone it fills the screen.',
        render: () => {
          const [open, setOpen] = createSignal(false);
          return (
            <>
              <Button icon="search" onClick={() => setOpen(true)}>
                Open the palette
              </Button>
              <CommandPalette open={open()} onClose={() => setOpen(false)} search={search} actions={actions} />
            </>
          );
        },
      },
    ],
  },
  'sparrow.split@1': {
    group: 'Navigation',
    about: 'Two panes with a handle between them. Drag it or use the arrow keys; Enter folds a pane that may fold. Sizes are kept on the device.',
    demos: [
      {
        title: 'Sidebar and content',
        render: () => (
          <div class="pg-split">
            <Split id="playground" collapsible label="Resize the sidebar" first={<div class="pg-pane">Sidebar</div>} second={<div class="pg-pane">Content</div>} />
          </div>
        ),
      },
    ],
  },
  'sparrow.appearance-settings@1': {
    group: 'Navigation',
    about: 'Theme, accent, corners and density, applied to the whole page and kept on this device.',
    demos: [
      {
        title: 'Appearance',
        note: 'This changes the playground itself, as its own controls at the top do.',
        render: () => <AppearanceSettings />,
      },
    ],
  },
};

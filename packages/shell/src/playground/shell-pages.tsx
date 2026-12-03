// Playground pages for the shell parts: the app bar, the command palette, a split and the appearance settings.

import { useState } from 'react';
import { AppBar, AppearanceSettings, CommandPalette, Split } from '@crow/kit/shell.js';
import { Button, Icon, IconButton } from '@crow/kit/kit.js';
import { Kbd } from '@crow/kit/primitives.js';
import { BRAND } from '@crow/kit/common.js';
import { shellUi } from '@crow/kit';
import type { PaletteSection } from '@crow/kit/types.js';
import type { Page } from './pages.js';

const ui = shellUi('playground-shell');
const say = (title: string) => () => ui.toast({ title });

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

export const SHELL_PAGES: Record<'sparrow.app-bar@1' | 'sparrow.command-palette@1' | 'sparrow.split@1' | 'sparrow.appearance-settings@1', Page> = {
  'sparrow.app-bar@1': {
    group: 'Navigation',
    about: 'The bar across the top of a shell: the mark, the way here, the middle on the centre line, and the end. In a desktop app without a frame it is the title bar.',
    demos: [
      {
        title: 'Immersive',
        render: () => (
          <div className="pg-frame">
            <AppBar
              mark={
                <button type="button" className="sp-imm__logo" aria-label="Crow menu">
                  <img src={BRAND.icon} alt="" />
                </button>
              }
              center={
                <h1 className="sp-imm__name">
                  <b>build-01</b>
                  <span>Machine</span>
                </h1>
              }
              end={<IconButton icon="layout-grid" size="sm" label="Workbench layout" onClick={say('Workbench')} />}
            />
          </div>
        ),
      },
      {
        title: 'Dense',
        render: () => (
          <div className="pg-frame">
            <AppBar
              size="sm"
              mark={
                <button type="button" className="sp-appbar__mark" aria-label="Home">
                  <img src={BRAND.icon} alt="" />
                </button>
              }
              center={
                <button type="button" className="sp-appbar__search" onClick={say('Search')}>
                  <Icon name="search" size="sm" />
                  <span>Search</span>
                  <Kbd>Ctrl K</Kbd>
                </button>
              }
              end={<IconButton icon="expand" size="sm" label="Immersive layout" onClick={say('Immersive')} />}
            />
          </div>
        ),
      },
    ],
  },
  'sparrow.command-palette@1': {
    group: 'Navigation',
    about: 'One field over everything a shell can go to or do: places, records, hub screens and commands. > lists only actions.',
    demos: [
      {
        title: 'Palette',
        note: 'Ctrl+K (⌘K on a Mac) opens it in the console, and Ctrl+Shift+P opens it from anywhere, a text field too. Type “db”, or “>” for actions. On a phone it fills the screen.',
        render: () => {
          const [open, setOpen] = useState(false);
          return (
            <>
              <Button icon="search" onClick={() => setOpen(true)}>
                Open the palette
              </Button>
              <CommandPalette open={open} onClose={() => setOpen(false)} search={search} actions={actions} />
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
          <div className="pg-split">
            <Split id="playground" collapsible label="Resize the sidebar" first={<div className="pg-pane">Sidebar</div>} second={<div className="pg-pane">Content</div>} />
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

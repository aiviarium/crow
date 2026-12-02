/// <reference lib="dom" />
// What the command palette lists, for both renderers, all from the navigation tree (docs/ui.md 5): every
// destination as a result, the items of the collections once something is typed, and as actions the modules'
// commands, the actions of what is shown, the panels and the client's own. `:` lists the pages of the level. Hubs are
// switched and added in Settings, which the palette opens.

import { appearance } from '@crow/kit/appearance.js';
import { flatten } from '@crow/kit/collection.js';
import type { NavNode, Ref } from '@crow/kit/nav.js';
import { root } from '@crow/kit/root.js';
import type { PaletteCommand, PaletteSection } from '@crow/kit/types.js';
import type { HubContext } from './hub-ui.js';

const nav = root.nav;
const c = root.contributions;

export interface PaletteHooks {
  ctx: HubContext;
  /** The other renderer, as an action. */
  swap?: { label: string; icon: string; run: () => void };
  onRefresh?: () => void;
}

/** Every destination in the tree, depth first, with the label of the node it is in. */
function destinations(): { node: NavNode; in?: string }[] {
  const out: { node: NavNode; in?: string }[] = [];
  const walk = (slot: string, parent?: string) => {
    for (const n of nav.childrenOf(slot)) {
      if (n.kind === 'section') walk(n.id, parent);
      else if (n.kind === 'page' || n.kind === 'subject' || n.kind === 'collection') {
        out.push({ node: n, ...(parent ? { in: parent } : {}) });
        if (n.kind === 'subject') walk(n.id, n.label);
      }
    }
  };
  walk('manage');
  walk('apps');
  return out;
}

/** The collections whose items are searched: every one in the tree, and those of the things on the stack. */
function collections(): { id: string; label: string; target?: Ref }[] {
  const out: { id: string; label: string; target?: Ref }[] = [];
  for (const d of destinations()) if (d.node.kind === 'collection') out.push({ id: d.node.id, label: d.node.label });
  const refs = nav.location().stack.flatMap((s) => (s.ref ? [s.ref] : []));
  for (const ref of refs) for (const n of nav.kindChildren(ref.kind)) if (n.kind === 'collection') out.push({ id: n.id, label: n.label, target: ref });
  return out;
}

/** The results for what is typed. Items show only once something is typed. */
export function paletteSearch(_h: PaletteHooks): (q: string) => PaletteSection[] {
  return (q) => {
    const out: PaletteSection[] = [
      {
        title: 'Go to',
        commands: destinations().map(({ node: n, in: parent }) => ({ id: `n:${n.id}`, label: n.label, icon: n.icon, hint: parent, run: () => nav.go(n.id) })),
      },
    ];
    if (q) {
      for (const col of collections()) {
        const s = nav.collection(col.id, col.target);
        if (!s) continue;
        const items = flatten(s.all()).filter((it) => it.ref || it.open);
        if (items.length === 0) continue;
        out.push({
          title: col.target ? `${col.label} · ${col.target.label ?? col.target.id}` : col.label,
          commands: items.map((it) => ({ id: `i:${s.key}:${it.id}`, label: it.label, hint: it.meta, icon: it.icon ?? s.node().icon, run: () => s.open(it) })),
        });
      }
    }
    return out;
  };
}

/** What `>` lists: the modules' commands, the actions of what is shown, its panels, then the client's own. */
export function paletteActions(h: PaletteHooks): PaletteSection[] {
  const about = nav.current()?.ref;
  const here = nav.location().stack.length > 0;
  return [
    {
      title: 'Commands',
      commands: c.commands
        .list()
        .filter((x) => x.when?.() !== false)
        .map((x) => ({ id: `c:${x.id}`, label: x.label, icon: x.icon ?? 'command', shortcut: x.shortcut, hint: x.group, run: () => x.run() })),
    },
    {
      title: nav.here().title || 'Here',
      commands: (here ? nav.actions() : []).map((a, i) => ({ id: `a:${i}:${a.label}`, label: a.label, icon: a.icon ?? 'command', run: () => a.run() })),
    },
    {
      title: 'Panels',
      commands: (here ? nav.panelsFor() : []).map((x) => ({
        id: `panel:${x.id}`,
        label: x.label,
        icon: x.icon ?? 'sidebar',
        hint: nav.panel() === x.id ? 'Open' : undefined,
        run: () => (nav.panel() === x.id ? nav.closePanel() : nav.openPanel(x.id, about)),
      })),
    },
    {
      title: 'Crow',
      commands: [
        ...(h.swap ? [{ id: 's:swap', label: h.swap.label, icon: h.swap.icon, shortcut: 'mod+b', run: h.swap.run }] : []),
        ...(h.ctx.connections && nav.childrenOf('manage').some((n) => n.id === 'settings')
          ? [{ id: 's:hubs', label: 'Hubs', icon: 'globe', keywords: ['switch', 'add', 'connect', 'link'], run: () => nav.go('settings') }]
          : []),
        { id: 's:theme', label: 'Switch theme', icon: 'sun', keywords: ['dark', 'light'], run: () => appearance().toggleTheme() },
        ...(h.onRefresh ? [{ id: 's:refresh', label: 'Refresh', icon: 'refresh', run: h.onRefresh }] : []),
      ],
    },
  ];
}

/** What `:` lists: the pages of the level shown. */
export function paletteViews(): PaletteCommand[] {
  return nav.pages().map((p) => ({ id: `v:${p.id}`, label: p.label, icon: p.icon, hint: p.current ? 'Shown' : undefined, shortcut: p.key ? `mod+${p.key}` : undefined, run: () => p.open() }));
}

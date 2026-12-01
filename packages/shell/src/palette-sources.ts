/// <reference lib="dom" />
// What the command palette lists, for both renderers: places, records and Sparrow's screens as results; the modules'
// commands, the panels and Sparrow's own as actions; the lenses of what is open. Each renderer says how to go. Hubs
// are switched and added in Settings, which the palette opens.

import { appearance } from '@crow/kit/appearance.js';
import type { Ref } from '@crow/kit/nav.js';
import { root } from '@crow/kit/root.js';
import type { PaletteCommand, PaletteSection } from '@crow/kit/types.js';
import type { HubScreen } from './immersive.js';
import type { HubContext } from './hub-ui.js';

const nav = root.nav;
const c = root.contributions;

export interface PaletteHooks {
  ctx: HubContext;
  screens: () => HubScreen[];
  openScreen: (id: string) => void;
  openPlace: (id: string) => void;
  openRecord: (ref: Ref, place: string) => void;
  /** The other renderer, as an action. */
  swap?: { label: string; icon: string; run: () => void };
  onRefresh?: () => void;
  /** Whether the place's panels are offered now: while a place is shown. */
  panels?: () => boolean;
}

/** The results for what is typed. Records show only once something is typed. */
export function paletteSearch(h: PaletteHooks): (q: string) => PaletteSection[] {
  return (q) => {
    const out: PaletteSection[] = [];
    out.push(
      { title: 'Places', commands: c.places.list().map((p) => ({ id: `p:${p.id}`, label: p.label, icon: p.icon, hint: p.group, run: () => h.openPlace(p.id) })) },
      { title: 'Hub', commands: h.screens().map((s) => ({ id: `h:${s.id}`, label: s.title, icon: s.icon, hint: s.sub, run: () => h.openScreen(s.id) })) },
    );
    if (q) {
      for (const p of c.places.list()) {
        const recs = p.records?.() ?? [];
        if (recs.length) {
          out.push({
            title: p.label,
            commands: recs.map((r) => ({ id: `r:${p.id}:${r.ref.kind}:${r.ref.id}`, label: r.label, hint: r.meta, icon: r.icon ?? p.icon, run: () => h.openRecord(r.ref, p.id) })),
          });
        }
      }
    }
    return out;
  };
}

/** What `>` lists: the modules' commands, the panels of the place shown (opened about what is shown), then Sparrow's. */
export function paletteActions(h: PaletteHooks): PaletteSection[] {
  const settings = h.screens().some((s) => s.id === 'settings');
  const about = nav.current()?.ref;
  return [
    {
      title: 'Commands',
      commands: c.commands
        .list()
        .filter((x) => x.when?.() !== false)
        .map((x) => ({ id: `c:${x.id}`, label: x.label, icon: x.icon ?? 'command', shortcut: x.shortcut, hint: x.group, run: () => x.run() })),
    },
    {
      title: 'Panels',
      commands: (h.panels?.() ? nav.panelsFor() : []).map((x) => ({
        id: `panel:${x.id}`,
        label: x.label,
        icon: x.icon ?? 'sidebar',
        hint: nav.panel() === x.id ? 'Open' : undefined,
        run: () => (nav.panel() === x.id ? nav.closePanel() : nav.openPanel(x.id, about)),
      })),
    },
    {
      title: 'Sparrow',
      commands: [
        ...(h.swap ? [{ id: 's:swap', label: h.swap.label, icon: h.swap.icon, shortcut: 'mod+b', run: h.swap.run }] : []),
        ...(h.ctx.connections && settings ? [{ id: 's:hubs', label: 'Hubs', icon: 'globe', keywords: ['switch', 'add', 'connect', 'link'], run: () => h.openScreen('settings') }] : []),
        { id: 's:theme', label: 'Switch theme', icon: 'sun', keywords: ['dark', 'light'], run: () => appearance().toggleTheme() },
        ...(h.onRefresh ? [{ id: 's:refresh', label: 'Refresh', icon: 'refresh', run: h.onRefresh }] : []),
      ],
    },
  ];
}

/** What `:` lists: the lenses of what is open. */
export function paletteLenses(): PaletteCommand[] {
  return nav
    .lenses()
    .filter((l) => !l.hidden || l.current)
    .map((l) => ({ id: `l:${l.id}`, label: l.label, icon: l.icon, hint: l.current ? 'On' : undefined, shortcut: l.key ? `mod+${l.key}` : undefined, run: () => l.put() }));
}

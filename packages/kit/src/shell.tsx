/// <reference lib="dom" />
// Parts a shell is built from: the app bar, the command palette, a resizable split and the appearance settings.

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Dialog as DialogBase } from '@base-ui/react/dialog';
import { Command } from 'cmdk';
import { Group, Panel, Separator, useDefaultLayout, type LayoutStorage } from 'react-resizable-panels';
import { appearance as shared, layerOf, useAppearance, BACKDROPS, MAX_BLUR, type Appearance, type AppearanceChoice, type Backdrop, type SurfaceLayer, type ThemeChoice } from './appearance.js';
import { ColorField, Segmented, Select, Slider, Switch } from './controls.js';
import { def } from './def.js';
import { Field, Icon } from './kit.js';
import { usePhone } from './phone.js';
import { Kbd } from './primitives.js';
import { cx } from './common.js';
import type { CommandPaletteProps, PaletteCommand, PaletteSection, SplitSize } from './types.js';

/** How well a command matches: the label's start, a word's start, anywhere in the label, then its hint or keywords. */
export function paletteScore(query: string, c: Pick<PaletteCommand, 'label' | 'hint' | 'keywords'>): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const label = c.label.toLowerCase();
  if (label.startsWith(q)) return 4;
  if (label.includes(` ${q}`)) return 3;
  if (label.includes(q)) return 2;
  const hay = `${label} ${c.hint ?? ''} ${(c.keywords ?? []).join(' ')}`.toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w)) ? 1 : 0;
}

/** Ranks each section's commands for a query, best first, and keeps at most `limit` of each. */
export function rankPalette(q: string, sections: PaletteSection[], limit: number): PaletteSection[] {
  return sections
    .map((s) => ({
      title: s.title,
      commands: s.commands
        .map((c, i) => ({ c, i, score: paletteScore(q, c) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .map((x) => x.c)
        .slice(0, limit),
    }))
    .filter((s) => s.commands.length > 0);
}

/**
 * The command palette: a field over everything a shell can go to or do. Typing searches; `>` lists only actions
 * and `:` only the views of what is open. ↑/↓ move, Enter runs, Esc clears the field and then closes. On a phone it fills the screen.
 */
/**
 * The app bar: three columns, so the middle sits on the window's centre line whatever the start and end hold. As a
 * window's title bar it drags the window and keeps clear of the window's controls (CSS `titlebar-area-*`).
 */
export const AppBar = def('sparrow.app-bar@1', (p) => (
  <header className={cx('sp-appbar', p.size === 'sm' && 'sp-appbar--sm', p.className)} data-part="app-bar" data-window={p.window ? '' : undefined} aria-label={p.label}>
    <div className="sp-appbar__start">
      {p.lead}
      {p.mark}
      {p.trail}
    </div>
    {p.center ? <div className="sp-appbar__center">{p.center}</div> : null}
    <div className="sp-appbar__end">{p.end}</div>
  </header>
));

export const CommandPalette = def('sparrow.command-palette@1', (p) => (
  <DialogBase.Root
    open={p.open}
    onOpenChange={(next) => {
      if (!next) p.onClose();
    }}
  >
    {p.open ? <PaletteSurface {...p} /> : null}
  </DialogBase.Root>
));

function PaletteSurface(p: CommandPaletteProps): ReactElement {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));
  const full = usePhone();

  // The surface unmounts as it closes, so it hands focus back itself, unless a press outside already moved it.
  useEffect(() => {
    const opener = openerRef.current;
    return () => {
      setTimeout(() => {
        const now = document.activeElement;
        if ((!now || now === document.body) && opener?.isConnected) opener.focus();
      }, 0);
    };
  }, []);

  const mode = query.startsWith('>') ? 'actions' : query.startsWith(':') ? 'views' : 'all';
  const text = (mode === 'all' ? query : query.slice(1)).trim();
  const sections = useMemo((): PaletteSection[] => {
    if (mode === 'actions') return rankPalette(text, p.actions ?? [], 12);
    if (mode === 'views') return rankPalette(text, [{ title: 'Views', commands: p.views ?? [] }], 20);
    return rankPalette(text, p.search(text), text ? 8 : 6);
  }, [mode, text, p.actions, p.views, p.search]);

  const run = (id: string) => {
    for (const s of sections) {
      const c = s.commands.find((x) => x.id === id);
      if (c) {
        p.onClose();
        c.run();
        return;
      }
    }
  };

  return (
    <DialogBase.Portal>
      <DialogBase.Backdrop className="sp-ui sp-scrim sp-palette-scrim" />
      <DialogBase.Popup
        className="sp-ui sp-palette"
        data-part="command-palette"
        data-full={full ? '' : undefined}
        aria-label={p.label ?? 'Command palette'}
        initialFocus={inputRef}
        finalFocus={() => openerRef.current}
      >
        <Command
          className="sp-palette__command"
          shouldFilter={false}
          loop
          label={p.label ?? 'Command palette'}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery('');
            }
          }}
        >
          <div className="sp-palette__field">
            <Icon name="search" size="sm" />
            <Command.Input
              ref={inputRef}
              value={query}
              onValueChange={setQuery}
              className="sp-palette__input"
              aria-label={p.label ?? 'Command palette'}
              placeholder={p.placeholder ?? 'Go to, search, or > for actions'}
              spellCheck={false}
              autoComplete="off"
            />
            {full ? (
              <button type="button" className="sp-palette__cancel" onClick={() => p.onClose()}>
                Cancel
              </button>
            ) : (
              <Kbd keys="esc" />
            )}
          </div>
          <Command.List className="sp-palette__list">
            {sections.map((s) => (
              <Command.Group key={s.title} className="sp-palette__group" heading={<div className="sp-palette__title">{s.title}</div>}>
                {s.commands.map((c) => (
                  <Command.Item key={c.id} value={c.id} className="sp-palette__item" onSelect={() => run(c.id)}>
                    <Icon name={c.icon ?? 'arrow-right'} size="sm" />
                    <span className="sp-palette__label">{c.label}</span>
                    {c.hint ? <span className="sp-palette__hint">{c.hint}</span> : null}
                    {c.shortcut ? <Kbd keys={c.shortcut} /> : null}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
            <Command.Empty className="sp-palette__empty">No results for “{text}”</Command.Empty>
          </Command.List>
          {!full ? (
            <div className="sp-palette__foot">
              <span>
                <Kbd keys="up" /> <Kbd keys="down" /> move
              </span>
              <span>
                <Kbd keys="enter" /> open
              </span>
              <span>
                <Kbd>&gt;</Kbd> actions
              </span>
              {p.views?.length ? (
                <span>
                  <Kbd>:</Kbd> views
                </span>
              ) : null}
            </div>
          ) : null}
        </Command>
      </DialogBase.Popup>
    </DialogBase.Portal>
  );
}

const NOOP_STORAGE: LayoutStorage = { getItem: () => null, setItem: () => {} };

function splitStorage(): LayoutStorage {
  try {
    const ls = typeof localStorage === 'undefined' ? undefined : localStorage;
    if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') return ls;
  } catch {
    // Storage unavailable.
  }
  return NOOP_STORAGE;
}

const toPanelSize = (s: SplitSize): string => (typeof s === 'number' ? `${s}%` : s);

/**
 * Two panes with a handle between them, dragged or moved with the arrow keys; Enter on the handle folds the first
 * pane when it may fold. Sizes are kept on the device under `id`.
 */
export const Split = def('sparrow.split@1', (p) => {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: p.id ? `sparrow.split.${p.id}` : 'sparrow.split.ephemeral',
    storage: p.id ? splitStorage() : NOOP_STORAGE,
  });
  const sized = (pane: 'a' | 'b') => (pane === 'b') === !!p.end;
  const bounds = (pane: 'a' | 'b') =>
    sized(pane)
      ? {
          defaultSize: toPanelSize(p.size ?? 30),
          minSize: toPanelSize(p.min ?? 15),
          maxSize: toPanelSize(p.max ?? 70),
          collapsible: p.collapsible,
        }
      : {};
  return (
    <Group
      className="sp-split"
      data-part="split"
      orientation={p.orientation ?? 'horizontal'}
      defaultLayout={p.id ? defaultLayout : undefined}
      onLayoutChanged={p.id ? onLayoutChanged : undefined}
    >
      <Panel id="a" className="sp-split__pane" {...bounds('a')}>
        {p.first}
      </Panel>
      <Separator className="sp-split__handle" aria-label={p.label ?? 'Resize'} />
      <Panel id="b" className="sp-split__pane" {...bounds('b')}>
        {p.second}
      </Panel>
    </Group>
  );
});

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const BACKDROP_LABELS: Record<string, string> = { none: 'Flat', glow: 'Glow', dusk: 'Dusk', tide: 'Tide', moss: 'Moss', image: 'Picture' };
const backdropValue = (b: Backdrop | undefined): string => (!b ? '' : b.kind === 'builtin' ? b.id : b.kind);

/** Picks a picture and reads it as a data URL, kept with the rest of the appearance. */
function pickPicture(done: (url: string) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' && done(reader.result);
    reader.readAsDataURL(file);
  };
  input.click();
}

/** One layer over the backdrop: how much shows through it, and how blurred and dark that is. */
function LayerFields(p: { app: Appearance; choice: AppearanceChoice; which: 'ground' | 'panels'; label: string; through: boolean }): ReactElement {
  const layer = layerOf(p.choice, p.which);
  const set = (patch: Partial<SurfaceLayer>) => p.app.set({ [p.which]: { ...p.choice[p.which], ...patch } });
  const off = !p.through || layer.transparency === 0;
  return (
    <fieldset className="sp-appearance__layer" data-layer={p.which}>
      <legend>{p.label}</legend>
      <Field label="Transparency">
        <Slider value={Math.round(layer.transparency * 100)} min={0} max={100} step={5} disabled={!p.through} onChange={(v) => set({ transparency: v / 100 })} label={`${p.label} transparency`} unit="%" />
      </Field>
      <Field label="Blur">
        <Slider value={layer.blur} min={0} max={MAX_BLUR} step={2} disabled={off} onChange={(v) => set({ blur: v })} label={`${p.label} blur`} unit="px" />
      </Field>
      <Field label="Darken">
        <Slider value={Math.round(layer.darken * 100)} min={0} max={100} step={5} disabled={off} onChange={(v) => set({ darken: v / 100 })} label={`${p.label} darken`} unit="%" />
      </Field>
    </fieldset>
  );
}

/**
 * Theme, accent, corner radius, density and what the shell sits on: the backdrop, the background layer on it and the
 * panels over that, and which of the chrome and the content is raised. Kept on this device (kit/appearance.ts).
 */
export const AppearanceSettings = def('sparrow.appearance-settings@1', (p) => {
  const app = p.appearance ?? shared();
  const choice = useAppearance(app);
  const backdrop = backdropValue(choice.backdrop);
  const ground = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--sp-bg').trim() : '';
  const setBackdrop = (v: string) => {
    if (v === 'image') {
      const url = choice.backdrop?.kind === 'image' ? choice.backdrop.url : '';
      if (url) app.set({ backdrop: { kind: 'image', url } });
      else pickPicture((u) => app.set({ backdrop: { kind: 'image', url: u } }));
    } else app.set({ backdrop: !v ? undefined : v === 'none' ? { kind: 'none' } : { kind: 'builtin', id: v as (typeof BACKDROPS)[number] } });
  };
  const accent =
    choice.accent || (typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--sp-accent').trim() : '');
  return (
    <div className="sp-appearance" data-part="appearance-settings">
      <Field label="Theme">
        <Segmented value={choice.theme ?? app.resolved()} options={THEMES} onChange={(v) => app.set({ theme: v as ThemeChoice })} label="Theme" />
      </Field>
      <Field label="Accent" for="sp-appearance-accent">
        <span className="sp-appearance__accent">
          <ColorField id="sp-appearance-accent" label="Accent" value={accent} onChange={(v) => app.set({ accent: v })} />
          {choice.accent ? (
            <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => app.set({ accent: '' })}>
              Theme’s own
            </button>
          ) : null}
        </span>
      </Field>
      <Field label="Corners">
        <Slider value={choice.radius} min={0} max={2} step={0.25} onChange={(v) => app.set({ radius: v })} label="Corners" unit="×" />
      </Field>
      <Field label="Density">
        <Slider value={choice.density} min={0.75} max={1.5} step={0.125} onChange={(v) => app.set({ density: v })} label="Density" unit="×" />
      </Field>
      <Field label="Icon labels" for="sp-appearance-labels">
        <Switch id="sp-appearance-labels" checked={!!choice.labels} onChange={(v) => app.set({ labels: v })} />
      </Field>
      <Field label="Backdrop" for="sp-appearance-backdrop">
        <span className="sp-appearance__accent">
          <Select
            id="sp-appearance-backdrop"
            value={backdrop}
            noneLabel="Default"
            placeholder="Default"
            options={[...['none', ...BACKDROPS, 'image'].map((v) => ({ value: v, label: BACKDROP_LABELS[v] ?? v }))]}
            onChange={setBackdrop}
          />
          {backdrop === 'image' ? (
            <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => pickPicture((u) => app.set({ backdrop: { kind: 'image', url: u } }))}>
              Choose picture
            </button>
          ) : null}
          {backdrop === 'none' ? (
            <ColorField
              label="Backdrop colour"
              value={choice.backdrop?.kind === 'none' && choice.backdrop.color ? choice.backdrop.color : ground}
              onChange={(v) => app.set({ backdrop: { kind: 'none', color: v } })}
            />
          ) : null}
        </span>
      </Field>
      <LayerFields app={app} choice={choice} which="ground" label="Background" through={backdrop !== 'none'} />
      <LayerFields app={app} choice={choice} which="panels" label="Panels" through />
      <Field label="Chrome above content" for="sp-appearance-chrome">
        <Switch id="sp-appearance-chrome" checked={!!choice.raiseChrome} onChange={(v) => app.set({ raiseChrome: v })} />
      </Field>
    </div>
  );
});

/// <reference lib="dom" />
// Parts a shell is built from, after Nocturne's shell: the command palette, a resizable split and the appearance
// settings. Each takes what to show as props, so the console, the immersive shell on a phone and a
// module's own shell use the same ones.

import { For, Show, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/solid/command';
import { Dialog as DialogRoot, DialogBackdrop, DialogContent } from '@ui-sdk/solid/dialog';
import { Resizable, ResizableHandle, ResizablePanel } from '@ui-sdk/solid/resizable';
import { def } from './def.js';
import { Field, Icon } from './kit.js';
import { Kbd } from './primitives.js';
import { Segmented, Slider, Switch } from './controls.js';
import { phone } from './phone.js';
import { appearance as shared, type ThemeChoice } from './appearance.js';
import type { PaletteCommand, PaletteSection } from './types.js';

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
export const CommandPalette = def('sparrow.command-palette@1', (p) => (
  <DialogRoot
    open={p.open}
    closeOnOutsidePress
    onOpenChange={(next: boolean) => {
      if (!next) p.onClose();
    }}
  >
    <Show when={p.open}>
      <PaletteSurface {...p} />
    </Show>
  </DialogRoot>
));

function PaletteSurface(p: Parameters<typeof CommandPalette>[0]): JSX.Element {
  const [query, setQuery] = createSignal('');
  let input: HTMLInputElement | undefined;
  const opener = typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);
  // The surface unmounts as it closes, so it hands focus back itself, unless a press outside already moved it.
  onCleanup(() =>
    setTimeout(() => {
      const now = document.activeElement;
      if ((!now || now === document.body) && opener?.isConnected) opener.focus();
    }, 0),
  );
  const mode = () => (query().startsWith('>') ? 'actions' : query().startsWith(':') ? 'views' : 'all');
  const text = () => (mode() === 'all' ? query() : query().slice(1)).trim();
  const sections = createMemo((): PaletteSection[] => {
    const q = text();
    if (mode() === 'actions') return rankPalette(q, p.actions ?? [], 12);
    if (mode() === 'views') return rankPalette(q, [{ title: 'Views', commands: p.views ?? [] }], 20);
    return rankPalette(q, p.search(q), q ? 8 : 6);
  });
  const run = (id: string) => {
    for (const s of sections()) {
      const c = s.commands.find((x) => x.id === id);
      if (c) {
        p.onClose();
        c.run();
        return;
      }
    }
  };
  const full = untrack(phone);
  return (
    <>
      <DialogBackdrop class="sp-ui sp-scrim sp-palette-scrim" />
      <DialogContent class="sp-ui sp-palette" data-part="command-palette" data-full={full ? '' : undefined} aria-label={p.label ?? 'Command palette'} initialFocus={() => input}>
        <Command class="sp-palette__command" filter={false} loop query={query()} onQueryChange={(q: string) => setQuery(q)} onAction={(v: string) => run(v)}>
          <div class="sp-palette__field">
            <Icon name="search" size="sm" />
            <CommandInput
              ref={(el: HTMLInputElement) => (input = el)}
              class="sp-palette__input"
              aria-label={p.label ?? 'Command palette'}
              placeholder={p.placeholder ?? 'Go to, search, or > for actions'}
              spellcheck={false}
              autocomplete="off"
            />
            <Show when={full} fallback={<Kbd keys="esc" />}>
              <button type="button" class="sp-palette__cancel" onClick={() => p.onClose()}>
                Cancel
              </button>
            </Show>
          </div>
          <CommandList class="sp-palette__list">
            <For each={sections()}>
              {(s) => (
                <CommandGroup class="sp-palette__group">
                  <CommandGroupLabel class="sp-palette__title">{s.title}</CommandGroupLabel>
                  <For each={s.commands}>
                    {(c) => (
                      <CommandItem value={c.id} label={c.label} class="sp-palette__item">
                        <Icon name={c.icon ?? 'arrow-right'} size="sm" />
                        <span class="sp-palette__label">{c.label}</span>
                        <Show when={c.hint}>
                          <span class="sp-palette__hint">{c.hint}</span>
                        </Show>
                        <Show when={c.shortcut}>{(k) => <Kbd keys={k()} />}</Show>
                      </CommandItem>
                    )}
                  </For>
                </CommandGroup>
              )}
            </For>
            <CommandEmpty class="sp-palette__empty">No results for “{text()}”</CommandEmpty>
          </CommandList>
          <Show when={!full}>
            <div class="sp-palette__foot">
              <span>
                <Kbd keys="up" /> <Kbd keys="down" /> move
              </span>
              <span>
                <Kbd keys="enter" /> open
              </span>
              <span>
                <Kbd>&gt;</Kbd> actions
              </span>
              <Show when={p.views?.length}>
                <span>
                  <Kbd>:</Kbd> views
                </span>
              </Show>
            </div>
          </Show>
        </Command>
      </DialogContent>
    </>
  );
}

/**
 * Two panes with a handle between them, dragged or moved with the arrow keys; Enter on the handle folds the first
 * pane when it may fold. Sizes are kept on the device under `id`.
 */
export const Split = def('sparrow.split@1', (p) => {
  const sized = (pane: 'a' | 'b') => (pane === 'b') === !!p.end;
  const bounds = (pane: 'a' | 'b') =>
    sized(pane) ? { defaultSize: p.size ?? 30, minSize: p.min ?? 15, maxSize: p.max ?? 70, collapsible: p.collapsible } : {};
  return (
    <Resizable class="sp-split" data-part="split" orientation={p.orientation ?? 'horizontal'} autoSaveId={p.id ? `sparrow.split.${p.id}` : undefined}>
      <ResizablePanel id="a" class="sp-split__pane" {...bounds('a')}>
        {p.first}
      </ResizablePanel>
      <ResizableHandle class="sp-split__handle" aria-label={p.label ?? 'Resize'} />
      <ResizablePanel id="b" class="sp-split__pane" {...bounds('b')}>
        {p.second}
      </ResizablePanel>
    </Resizable>
  );
});

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Theme, accent, corner radius and density, kept on this device (kit/appearance.ts). */
export const AppearanceSettings = def('sparrow.appearance-settings@1', (p) => {
  const a = () => p.appearance ?? shared();
  const accent = () => a().get().accent || getComputedStyle(document.documentElement).getPropertyValue('--sp-accent').trim();
  return (
    <div class="sp-appearance" data-part="appearance-settings">
      <Field label="Theme">
        <Segmented value={a().get().theme ?? a().resolved()} options={THEMES} onChange={(v) => a().set({ theme: v as ThemeChoice })} label="Theme" />
      </Field>
      <Field label="Accent" for="sp-appearance-accent">
        <span class="sp-appearance__accent">
          <input id="sp-appearance-accent" type="color" value={accent()} onInput={(e) => a().set({ accent: e.currentTarget.value })} />
          <Show when={a().get().accent}>
            <button type="button" class="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => a().set({ accent: '' })}>
              Theme’s own
            </button>
          </Show>
        </span>
      </Field>
      <Field label="Corners">
        <Slider value={a().get().radius} min={0} max={2} step={0.25} onChange={(v) => a().set({ radius: v })} label="Corners" unit="×" />
      </Field>
      <Field label="Density">
        <Slider value={a().get().density} min={0.75} max={1.5} step={0.125} onChange={(v) => a().set({ density: v })} label="Density" unit="×" />
      </Field>
      <Field label="Icon labels" for="sp-appearance-labels">
        <Switch id="sp-appearance-labels" checked={!!a().get().labels} onChange={(v) => a().set({ labels: v })} />
      </Field>
    </div>
  );
});

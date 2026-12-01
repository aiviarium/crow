/// <reference lib="dom" />
// Primitives (docs/ui.md section 3): tooltips, avatars, identicons, counts, chips, dots, keys, truncation and
// loading marks. Behaviour that ui-sdk ships (tooltip, avatar, progress) comes from it; these draw Sparrow's look.

import { For, Show, createUniqueId } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from '@ui-sdk/solid/avatar';
import { Progress as ProgressRoot, ProgressIndicator, ProgressLabel, ProgressTrack, ProgressValue } from '@ui-sdk/solid/progress';
import { Tooltip as TooltipRoot, TooltipContent, TooltipShortcut, TooltipTrigger } from '@ui-sdk/solid/tooltip';
import { formatShortcut } from '@ui-sdk/solid/shortcuts';
import { def } from './def.js';
import { phone, touchScreen } from './phone.js';
import { Icon } from './kit.js';
import type { Hue } from './types.js';

export const HUES: Hue[] = ['sky', 'teal', 'mint', 'amber', 'ember', 'rose', 'orchid'];

/** A 32-bit FNV-1a hash: the same text always gives the same number. */
export function hashOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The hue a name gets when none is chosen. */
export const hueOf = (name: string): Hue => HUES[hashOf(name.trim().toLowerCase()) % HUES.length]!;

/** Up to two letters of a name: "Ada Lovelace" → "AL", "ada" → "AD", "" → "?". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return [...words[0]!].slice(0, 2).join('').toUpperCase();
  return ([...words[0]!][0]! + [...words[words.length - 1]!][0]!).toUpperCase();
}

/** The filled cells of a 5×5 grid mirrored left to right, from a seed; never empty. */
export function identiconCells(seed: string): { cells: [number, number][]; hue: Hue } {
  const h = hashOf(seed);
  const cells: [number, number][] = [];
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++)
      if ((h >>> (y * 3 + x)) & 1) {
        cells.push([x, y]);
        if (x < 2) cells.push([4 - x, y]);
      }
  if (!cells.length) cells.push([2, 2]);
  return { cells, hue: HUES[(h >>> 15) % HUES.length]! };
}

/** "sha256:3f9a7c…" → "sha256:3f9…c1d2": the head and the tail of a long id, `keep` characters in all. */
export function middleText(text: string, keep = 24): string {
  if (text.length <= keep + 1) return text;
  const tail = Math.floor(keep / 3);
  return `${text.slice(0, keep - tail)}…${text.slice(-tail)}`;
}

/** A press by a finger or pen, which has no hover to show a tooltip by. */
const notMouse = (ev: unknown) => typeof PointerEvent !== 'undefined' && ev instanceof PointerEvent && ev.pointerType !== '' && ev.pointerType !== 'mouse';

// A tooltip needs hover: none shows on a phone or a touch screen, or for a finger, where it would stay over the
// content after a tap. The label stays the trigger's name.
export const Tooltip = def('sparrow.tooltip@1', (p) => (
  <TooltipRoot
    delay={500}
    closeDelay={80}
    shortcut={p.shortcut}
    type={p.type}
    disabled={phone() || touchScreen()}
    onOpenChange={(open: boolean, details: { event?: Event; cancel: () => void }) => {
      if (open && notMouse(details.event)) details.cancel();
    }}
  >
    <TooltipTrigger render={(t: Record<string, unknown>) => p.children(t)} />
    <TooltipContent class="sp-ui sp-tooltip" data-part="tooltip" side={p.side ?? 'top'} sideOffset={6} collisionPadding={8}>
      {p.content}
      <Show when={p.shortcut}>
        <TooltipShortcut class="sp-tooltip__keys" />
      </Show>
    </TooltipContent>
  </TooltipRoot>
));

export const InfoTip = def('sparrow.info-tip@1', (p) => (
  // A press opens it too, so a touch screen can read it.
  <TooltipRoot delay={200} toggleable type="description">
    <TooltipTrigger
      render={(t: Record<string, unknown>) => (
        <button {...t} type="button" class="sp-info-tip" data-part="info-tip" aria-label={p.label ?? 'More information'}>
          <Icon name="info" size="sm" />
        </button>
      )}
    />
    <TooltipContent class="sp-ui sp-tooltip sp-tooltip--wide" side="top" sideOffset={6} collisionPadding={8}>
      {p.children}
    </TooltipContent>
  </TooltipRoot>
));

export const Avatar = def('sparrow.avatar@1', (p) => (
  <AvatarRoot
    class={['sp-avatar', `sp-avatar--${p.size ?? 'md'}`, { 'sp-avatar--thing': p.kind === 'thing' }]}
    data-part="avatar"
    data-size={p.size ?? 'md'}
    data-kind={p.kind ?? 'person'}
    data-hue={p.hue ?? hueOf(p.name)}
    role={p.decorative ? undefined : 'img'}
    aria-label={p.decorative ? undefined : p.name}
    aria-hidden={p.decorative ? 'true' : undefined}
  >
    <Show when={p.src}>{(src) => <AvatarImage class="sp-avatar__img" src={src()} alt="" />}</Show>
    <AvatarFallback class="sp-avatar__initials" delay={p.src ? 300 : undefined}>
      {p.kind === 'thing' ? initialsOf(p.name).slice(0, 1) : initialsOf(p.name)}
    </AvatarFallback>
  </AvatarRoot>
));

export const AvatarStack = def('sparrow.avatar-stack@1', (p) => {
  const max = () => p.max ?? 4;
  const shown = () => p.people.slice(0, p.people.length > max() ? max() - 1 : max());
  const rest = () => p.people.length - shown().length;
  return (
    <span class={['sp-avatar-stack', `sp-avatar-stack--${p.size ?? 'sm'}`]} data-part="avatar-stack" role="group" aria-label={p.people.map((x) => x.name).join(', ')}>
      <For each={shown()}>{(x) => <Avatar name={x.name} src={x.src} size={p.size ?? 'sm'} decorative />}</For>
      <Show when={rest() > 0}>
        <span class={['sp-avatar', `sp-avatar--${p.size ?? 'sm'}`, 'sp-avatar--more']} aria-hidden="true">
          +{rest()}
        </span>
      </Show>
    </span>
  );
});

export const Identicon = def('sparrow.identicon@1', (p) => {
  const drawn = () => identiconCells(p.seed);
  return (
    <svg
      class={['sp-identicon', { 'sp-identicon--md': p.size === 'md' }]}
      data-part="identicon"
      data-hue={drawn().hue}
      viewBox="-1 -1 7 7"
      role={p.label ? 'img' : undefined}
      aria-label={p.label}
      aria-hidden={p.label ? undefined : 'true'}
    >
      <For each={drawn().cells}>{(c) => <rect x={c[0]} y={c[1]} width="1" height="1" />}</For>
    </svg>
  );
});

export const Count = def('sparrow.count@1', (p) => {
  const max = () => p.max ?? 99;
  return (
    <span class="sp-count" data-part="count" data-tone={p.tone ?? 'neutral'} aria-label={p.value > max() ? `More than ${max()}` : undefined}>
      {p.value > max() ? `${max()}+` : String(p.value)}
    </span>
  );
});

export const Chip = def('sparrow.chip@1', (p) => {
  const id = createUniqueId();
  return (
    <span class="sp-chip" data-part="chip" data-hue={p.hue} data-disabled={p.disabled ? '' : undefined}>
      <Show when={p.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>
      <span class="sp-chip__label" id={`${id}-l`}>
        {p.children}
      </span>
      <Show when={p.onRemove}>
        <button type="button" class="sp-chip__remove" id={`${id}-b`} aria-label="Remove" aria-labelledby={`${id}-b ${id}-l`} disabled={p.disabled} onClick={() => p.onRemove?.()}>
          <Icon name="x" size="sm" />
        </button>
      </Show>
    </span>
  );
});

export const StatusDot = def('sparrow.status-dot@1', (p) => (
  <span
    class="sp-status-dot"
    data-part="status-dot"
    data-tone={p.tone}
    data-pulse={p.pulse ? '' : undefined}
    role={p.label ? 'img' : undefined}
    aria-label={p.label}
    aria-hidden={p.label ? undefined : 'true'}
  />
));

export const Kbd = def('sparrow.kbd@1', (p) => (
  <kbd class="sp-kbd" data-part="kbd">
    {p.children ?? (p.keys ? formatShortcut(p.keys) : '')}
  </kbd>
));

export const Truncate = def('sparrow.truncate@1', (p) => (
  <span
    class={['sp-truncate', { 'sp-truncate--lines': (p.lines ?? 1) > 1, 'sp-mono': !!p.mono }]}
    data-part="truncate"
    data-lines={p.lines && p.lines > 1 ? String(p.lines) : undefined}
    title={p.text}
  >
    {p.middle ? middleText(p.text) : p.text}
  </span>
));

export const Skeleton = def('sparrow.skeleton@1', (p) => {
  const style = (): JSX.CSSProperties | undefined =>
    p.width || p.height ? { ...(p.width ? { '--skeleton-w': p.width } : {}), ...(p.height ? { '--skeleton-h': p.height } : {}) } : undefined;
  return (
    <Show
      when={(p.shape ?? 'text') === 'text'}
      fallback={<span class="sp-skeleton" data-part="skeleton" data-shape={p.shape} style={style()} aria-hidden="true" />}
    >
      <span class="sp-skeleton-lines" data-part="skeleton" data-shape="text" style={style()} aria-hidden="true">
        <For each={Array.from({ length: p.lines ?? 1 }, (_, i) => i)}>{() => <span class="sp-skeleton" data-shape="text" />}</For>
      </span>
    </Show>
  );
});

export const Spinner = def('sparrow.spinner@1', (p) => (
  <span class="sp-spin" data-part="spinner" data-size={p.size ?? 'md'} role="status" aria-label={p.label ?? 'Loading'} />
));

export const Progress = def('sparrow.progress@1', (p) => (
  <ProgressRoot class="sp-progress" data-part="progress" data-tone={p.tone ?? 'neutral'} value={p.value} max={p.max ?? 100}>
    <Show when={p.label || p.showValue}>
      <div class="sp-progress__head">
        <Show when={p.label}>
          <ProgressLabel class="sp-progress__label">{p.label}</ProgressLabel>
        </Show>
        <Show when={p.showValue && p.value !== null}>
          <ProgressValue class="sp-progress__value" />
        </Show>
      </div>
    </Show>
    <ProgressTrack class="sp-progress__track">
      <ProgressIndicator class="sp-progress__bar" />
    </ProgressTrack>
  </ProgressRoot>
));

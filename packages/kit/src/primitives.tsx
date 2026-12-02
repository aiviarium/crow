/// <reference lib="dom" />
// Primitives (docs/ui.md section 3): tooltips, avatars, identicons, counts, chips, dots, keys, truncation and
// loading marks. Behaviour that Base UI ships (tooltip, avatar, progress) comes from it; these draw Sparrow's look.

import { useId, useState, type CSSProperties, type ReactElement } from 'react';
import { Avatar as AvatarBase } from '@base-ui/react/avatar';
import { Progress as ProgressBase } from '@base-ui/react/progress';
import { Tooltip as TooltipBase } from '@base-ui/react/tooltip';
import { cx } from './common.js';
import { def } from './def.js';
import { usePhone, useTouchScreen } from './phone.js';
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

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const KEY_LABELS: Record<string, string> = {
  up: '↑',
  arrowup: '↑',
  down: '↓',
  arrowdown: '↓',
  left: '←',
  arrowleft: '←',
  right: '→',
  arrowright: '→',
  enter: '↵',
  return: '↵',
  esc: 'Esc',
  escape: 'Esc',
  backspace: '⌫',
  delete: 'Del',
  del: 'Del',
  space: 'Space',
  tab: 'Tab',
};

/** Formats a shortcut like "mod+k" for the current platform ("⌘K" on Mac, "Ctrl+K" elsewhere). */
export function formatShortcut(keys: string): string {
  const mac = isMac();
  const parts = keys.split('+').map((raw) => {
    const k = raw.trim().toLowerCase();
    if (k === 'mod') return mac ? '⌘' : 'Ctrl';
    if (k === 'meta' || k === 'cmd' || k === 'command') return mac ? '⌘' : 'Meta';
    if (k === 'ctrl' || k === 'control') return mac ? '⌃' : 'Ctrl';
    if (k === 'alt' || k === 'option' || k === 'opt') return mac ? '⌥' : 'Alt';
    if (k === 'shift') return mac ? '⇧' : 'Shift';
    if (KEY_LABELS[k]) return KEY_LABELS[k];
    return raw.trim().length === 1 ? raw.trim().toUpperCase() : raw.trim();
  });
  return mac ? parts.join('') : parts.join('+');
}

/** A press by a finger or pen, which has no hover to show a tooltip by. */
const notMouse = (ev: unknown) => typeof PointerEvent !== 'undefined' && ev instanceof PointerEvent && ev.pointerType !== '' && ev.pointerType !== 'mouse';

// A tooltip needs hover: none shows on a phone or a touch screen, or for a finger, where it would stay over the
// content after a tap. The label stays the trigger's name.
export const Tooltip = def('sparrow.tooltip@1', (p) => {
  const isPhone = usePhone();
  const isTouch = useTouchScreen();
  return (
    <TooltipBase.Root
      disabled={isPhone || isTouch}
      onOpenChange={(open, details) => {
        if (open && notMouse(details.event)) details.cancel();
      }}
    >
      <TooltipBase.Trigger
        delay={500}
        closeDelay={80}
        render={(props) =>
          p.children({
            ...props,
            ...(p.shortcut ? { 'aria-keyshortcuts': p.shortcut } : {}),
          }) as ReactElement
        }
      />
      <TooltipBase.Portal keepMounted>
        <TooltipBase.Positioner side={p.side ?? 'top'} sideOffset={6} collisionPadding={8}>
          <TooltipBase.Popup className="sp-ui sp-tooltip" data-part="tooltip">
            {p.content}
            {p.shortcut ? <span className="sp-tooltip__keys">{formatShortcut(p.shortcut)}</span> : null}
          </TooltipBase.Popup>
        </TooltipBase.Positioner>
      </TooltipBase.Portal>
    </TooltipBase.Root>
  );
});

export const InfoTip = def('sparrow.info-tip@1', (p) => {
  // A press opens it too, so a touch screen can read it.
  const [open, setOpen] = useState(false);
  return (
    <TooltipBase.Root open={open} onOpenChange={setOpen}>
      <TooltipBase.Trigger
        delay={200}
        closeOnClick={false}
        render={(props) => (
          <button
            {...props}
            type="button"
            className="sp-info-tip"
            data-part="info-tip"
            aria-label={p.label ?? 'More information'}
            onClick={(ev) => {
              props.onClick?.(ev);
              setOpen((was) => !was);
            }}
          >
            <Icon name="info" size="sm" />
          </button>
        )}
      />
      <TooltipBase.Portal>
        <TooltipBase.Positioner side="top" sideOffset={6} collisionPadding={8}>
          <TooltipBase.Popup className="sp-ui sp-tooltip sp-tooltip--wide">{p.children}</TooltipBase.Popup>
        </TooltipBase.Positioner>
      </TooltipBase.Portal>
    </TooltipBase.Root>
  );
});

export const Avatar = def('sparrow.avatar@1', (p) => (
  <AvatarBase.Root
    className={cx('sp-avatar', `sp-avatar--${p.size ?? 'md'}`, { 'sp-avatar--thing': p.kind === 'thing' })}
    data-part="avatar"
    data-size={p.size ?? 'md'}
    data-kind={p.kind ?? 'person'}
    data-hue={p.hue ?? hueOf(p.name)}
    role={p.decorative ? undefined : 'img'}
    aria-label={p.decorative ? undefined : p.name}
    aria-hidden={p.decorative ? true : undefined}
  >
    {p.src ? <AvatarBase.Image className="sp-avatar__img" src={p.src} alt="" /> : null}
    <AvatarBase.Fallback className="sp-avatar__initials" delay={p.src ? 300 : undefined}>
      {p.kind === 'thing' ? initialsOf(p.name).slice(0, 1) : initialsOf(p.name)}
    </AvatarBase.Fallback>
  </AvatarBase.Root>
));

export const AvatarStack = def('sparrow.avatar-stack@1', (p) => {
  const max = p.max ?? 4;
  const shown = p.people.slice(0, p.people.length > max ? max - 1 : max);
  const rest = p.people.length - shown.length;
  return (
    <span className={cx('sp-avatar-stack', `sp-avatar-stack--${p.size ?? 'sm'}`)} data-part="avatar-stack" role="group" aria-label={p.people.map((x) => x.name).join(', ')}>
      {shown.map((x, i) => (
        <Avatar key={`${x.name}-${i}`} name={x.name} src={x.src} size={p.size ?? 'sm'} decorative />
      ))}
      {rest > 0 ? (
        <span className={cx('sp-avatar', `sp-avatar--${p.size ?? 'sm'}`, 'sp-avatar--more')} aria-hidden="true">
          +{rest}
        </span>
      ) : null}
    </span>
  );
});

export const Identicon = def('sparrow.identicon@1', (p) => {
  const drawn = identiconCells(p.seed);
  return (
    <svg
      className={cx('sp-identicon', { 'sp-identicon--md': p.size === 'md' })}
      data-part="identicon"
      data-hue={drawn.hue}
      viewBox="-1 -1 7 7"
      role={p.label ? 'img' : undefined}
      aria-label={p.label}
      aria-hidden={p.label ? undefined : true}
    >
      {drawn.cells.map((c, i) => (
        <rect key={i} x={c[0]} y={c[1]} width="1" height="1" />
      ))}
    </svg>
  );
});

export const Count = def('sparrow.count@1', (p) => {
  const max = p.max ?? 99;
  return (
    <span className="sp-count" data-part="count" data-tone={p.tone ?? 'neutral'} aria-label={p.value > max ? `More than ${max}` : undefined}>
      {p.value > max ? `${max}+` : String(p.value)}
    </span>
  );
});

export const Chip = def('sparrow.chip@1', (p) => {
  const id = useId();
  return (
    <span className="sp-chip" data-part="chip" data-hue={p.hue} data-disabled={p.disabled ? '' : undefined}>
      {p.icon ? <Icon name={p.icon} size="sm" /> : null}
      <span className="sp-chip__label" id={`${id}-l`}>
        {p.children}
      </span>
      {p.onRemove ? (
        <button type="button" className="sp-chip__remove" id={`${id}-b`} aria-label="Remove" aria-labelledby={`${id}-b ${id}-l`} disabled={p.disabled} onClick={() => p.onRemove?.()}>
          <Icon name="x" size="sm" />
        </button>
      ) : null}
    </span>
  );
});

export const StatusDot = def('sparrow.status-dot@1', (p) => (
  <span
    className="sp-status-dot"
    data-part="status-dot"
    data-tone={p.tone}
    data-pulse={p.pulse ? '' : undefined}
    role={p.label ? 'img' : undefined}
    aria-label={p.label}
    aria-hidden={p.label ? undefined : true}
  />
));

export const Kbd = def('sparrow.kbd@1', (p) => (
  <kbd className="sp-kbd" data-part="kbd">
    {p.children ?? (p.keys ? formatShortcut(p.keys) : '')}
  </kbd>
));

export const Truncate = def('sparrow.truncate@1', (p) => (
  <span
    className={cx('sp-truncate', { 'sp-truncate--lines': (p.lines ?? 1) > 1, 'sp-mono': !!p.mono })}
    data-part="truncate"
    data-lines={p.lines && p.lines > 1 ? String(p.lines) : undefined}
    title={p.text}
  >
    {p.middle ? middleText(p.text) : p.text}
  </span>
));

export const Skeleton = def('sparrow.skeleton@1', (p) => {
  const style: CSSProperties | undefined =
    p.width || p.height
      ? ({ ...(p.width ? { '--skeleton-w': p.width } : {}), ...(p.height ? { '--skeleton-h': p.height } : {}) } as CSSProperties)
      : undefined;
  return (p.shape ?? 'text') === 'text' ? (
    <span className="sp-skeleton-lines" data-part="skeleton" data-shape="text" style={style} aria-hidden="true">
      {Array.from({ length: p.lines ?? 1 }, (_, i) => (
        <span key={i} className="sp-skeleton" data-shape="text" />
      ))}
    </span>
  ) : (
    <span className="sp-skeleton" data-part="skeleton" data-shape={p.shape} style={style} aria-hidden="true" />
  );
});

export const Spinner = def('sparrow.spinner@1', (p) => (
  <span className="sp-spin" data-part="spinner" data-size={p.size ?? 'md'} role="status" aria-label={p.label ?? 'Loading'} />
));

export const Progress = def('sparrow.progress@1', (p) => (
  <ProgressBase.Root className="sp-progress" data-part="progress" data-tone={p.tone ?? 'neutral'} value={p.value} max={p.max ?? 100}>
    {p.label || p.showValue ? (
      <div className="sp-progress__head">
        {p.label ? <ProgressBase.Label className="sp-progress__label">{p.label}</ProgressBase.Label> : null}
        {p.showValue && p.value !== null ? <ProgressBase.Value className="sp-progress__value" /> : null}
      </div>
    ) : null}
    <ProgressBase.Track className="sp-progress__track">
      <ProgressBase.Indicator className="sp-progress__bar" />
    </ProgressBase.Track>
  </ProgressBase.Root>
));

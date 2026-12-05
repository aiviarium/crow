/// <reference lib="dom" />
// The default implementation of every sparrow.*@1 part, on the sp-* stylesheet.

import { Fragment, useEffect, useId, useMemo, useRef, useState, type ComponentType, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { ContextMenu as ContextMenuBase } from '@base-ui/react/context-menu';
import { Dialog as DialogBase } from '@base-ui/react/dialog';
import { Drawer } from '@base-ui/react/drawer';
import { Menu as MenuBase } from '@base-ui/react/menu';
import { Toast as ToastBase } from '@base-ui/react/toast';
import { cell, useCell, useVersion } from './cell.js';
import { ICONS, cx } from './common.js';
import { Checkbox, Combobox, DatePicker, NumberField, PasswordInput, Segmented, Select, Slider, Switch, TagInput, TextArea, TextField, TimeInput } from './controls.js';
import { def } from './def.js';
import { FIELD_KINDS, JsonText, grouped, startValues, titleOf, validate, type FieldSpec } from './fields.js';
import type { MenuItem, Tone } from './nav.js';
import { PART_NAME } from './parts.js';
import { positionerStyle, usePhone } from './phone.js';
import { Tooltip, formatShortcut } from './primitives.js';
import { root, useOverlays } from './root.js';
import type { Choice, ControlProps, FlowProps, KitParts, Placement, Toast, ToastOptions } from './types.js';

// ---------------------------------------------------------------------------------------------------------------
// Icons and buttons
// ---------------------------------------------------------------------------------------------------------------

const iconPaths = (name: string): string => ICONS[name] ?? '';

export const Icon = def('sparrow.icon@1', (p) => (
  <svg
    className={cx('sp-icon', { 'sp-icon--sm': p.size === 'sm' })}
    data-part="icon"
    data-icon={p.name}
    viewBox="0 0 24 24"
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: iconPaths(p.name) }}
  />
));

const variantClass = (v: string | undefined) => ({
  'sp-btn--primary': v === 'primary',
  'sp-btn--danger': v === 'danger',
  'sp-btn--ghost': v === 'ghost',
});

export const Button = def('sparrow.button@1', (p) => (
  <button
    type={p.type ?? 'button'}
    className={cx('sp-btn', variantClass(p.variant), { 'sp-btn--sm': p.size === 'sm' })}
    data-part="button"
    data-variant={p.variant ?? 'default'}
    data-size={p.size ?? 'md'}
    data-busy={p.busy ? '' : undefined}
    disabled={p.disabled || p.busy}
    aria-busy={p.busy ? true : undefined}
    data-tip={p.title}
    onClick={(ev) => p.onClick?.(ev)}
  >
    {p.busy ? <span className="sp-spinner sp-spinner--sm" /> : p.icon ? <Icon name={p.icon} size="sm" /> : null}
    {p.children}
  </button>
));

// The label is both the button's name and its tooltip, so mouse users see what the icon means.
export const IconButton = def('sparrow.icon-button@1', (p) => (
  <Tooltip content={p.label} type="label" shortcut={p.shortcut}>
    {(t) => (
      <button
        {...t}
        type="button"
        className={cx('sp-icon-btn', { 'sp-icon-btn--danger': p.variant === 'danger', 'sp-icon-btn--sm': p.size === 'sm' })}
        data-part="icon-button"
        data-variant={p.variant ?? 'default'}
        data-size={p.size ?? 'md'}
        data-busy={p.busy ? '' : undefined}
        aria-label={p.label}
        disabled={p.disabled || p.busy}
        onClick={(ev) => p.onClick?.(ev)}
      >
        {p.busy ? <span className="sp-spinner sp-spinner--sm" /> : <Icon name={p.icon} size={p.size} />}
      </button>
    )}
  </Tooltip>
));

/** Destructive actions last, behind a line. */
export const ordered = (items: readonly MenuItem[]): MenuItem[] => [...items.filter((m) => !m.danger), ...items.filter((m) => m.danger)];

/** Whether a line goes before `items[i]`: where the group changes, and before the first destructive item. */
const lineBefore = (items: readonly MenuItem[], i: number): boolean => {
  const prev = items[i - 1];
  const m = items[i]!;
  return !!prev && ((!!m.danger && !prev.danger) || (m.group ?? '') !== (prev.group ?? ''));
};

let entryRanAt = -Infinity;
/** Whether a menu's entry ran just now, so a menu opening now is one that entry opened in place of its own. */
export const entryJustRan = (): boolean => performance.now() - entryRanAt < 250;

/** Runs the chosen item once the menu has closed, so a dialog it opens takes focus from where the menu was opened. */
export const runLater = (items: () => readonly MenuItem[]) => (value: string) => {
  const item = items()[Number(value)];
  setTimeout(() => {
    entryRanAt = performance.now();
    item?.run();
  }, 0);
};

/**
 * A menu's entries, each one's value its index in `items`. When any item has an icon, the others keep an empty one,
 * so the labels line up.
 */
export function MenuEntries(p: { items: readonly MenuItem[]; onSelect?: (value: string) => void }): ReactElement {
  const icons = p.items.some((m) => m.icon);
  const run = p.onSelect ?? runLater(() => p.items);
  const isPhone = usePhone();
  return (
    <>
      {p.items.map((m, i) => (
        <Fragment key={`${i}-${m.label}`}>
          {lineBefore(p.items, i) ? <MenuBase.Separator className="sp-menu__sep" /> : null}
          {m.items ? (
            // A submenu opens beside its item; on a phone, where there is no room beside, under it.
            <MenuBase.SubmenuRoot>
              <MenuBase.SubmenuTrigger disabled={m.disabled} label={m.label} className="sp-menu__item" data-sub="">
                {icons ? <Icon name={m.icon ?? ''} size="sm" /> : null}
                <span>{m.label}</span>
                <Icon name="chevron-right" size="sm" />
              </MenuBase.SubmenuTrigger>
              <MenuBase.Portal>
                <MenuBase.Positioner {...(isPhone ? { side: 'bottom' as const, align: 'start' as const } : { alignOffset: -4 })} collisionPadding={8}>
                  <MenuBase.Popup className="sp-ui sp-menu" data-presentation="popover" aria-label={m.label}>
                    {m.items.length ? <MenuEntries items={m.items} /> : <div className="sp-menu__empty">Nothing here</div>}
                  </MenuBase.Popup>
                </MenuBase.Positioner>
              </MenuBase.Portal>
            </MenuBase.SubmenuRoot>
          ) : (
            <MenuBase.Item
              disabled={m.disabled}
              label={m.label}
              className={cx('sp-menu__item', { 'sp-menu__item--danger': !!m.danger })}
              aria-checked={m.checked === undefined ? undefined : m.checked}
              aria-keyshortcuts={m.shortcut}
              data-checked={m.checked ? '' : undefined}
              onClick={() => run(String(i))}
            >
              {icons ? <Icon name={m.icon ?? ''} size="sm" /> : null}
              <span>{m.label}</span>
              {m.shortcut && !isPhone ? <kbd className="sp-menu__keys">{formatShortcut(m.shortcut)}</kbd> : null}
              {m.checked ? <Icon name="check" size="sm" /> : null}
            </MenuBase.Item>
          )}
        </Fragment>
      ))}
    </>
  );
}

export const Menu = def('sparrow.menu@1', (p) => {
  const isPhone = usePhone();
  const items = ordered(p.items);
  if (p.trigger === 'context') {
    return (
      <ContextMenuBase.Root>
        <ContextMenuBase.Trigger className="sp-context" data-part="menu" data-trigger="context" tabIndex={0}>
          {p.children}
        </ContextMenuBase.Trigger>
        <ContextMenuBase.Portal>
          <ContextMenuBase.Positioner sideOffset={4}>
            <ContextMenuBase.Popup className="sp-ui sp-menu" data-presentation="popover" aria-label={p.label ?? 'Actions'}>
              <MenuEntries items={items} />
            </ContextMenuBase.Popup>
          </ContextMenuBase.Positioner>
        </ContextMenuBase.Portal>
      </ContextMenuBase.Root>
    );
  }
  return (
    <MenuBase.Root>
      <MenuBase.Trigger
        render={(props) => (
          <button {...props} type="button" className={p.className ?? 'sp-icon-btn'} data-part="menu" aria-label={p.label ?? 'More actions'} data-tip={p.label ?? 'More actions'}>
            {p.children ?? <Icon name={p.icon ?? 'more'} />}
          </button>
        )}
      />
      <MenuBase.Portal>
        <MenuBase.Positioner sideOffset={4} align={p.align ?? 'center'} style={positionerStyle(isPhone)}>
          <MenuBase.Popup className="sp-ui sp-menu" data-presentation={isPhone ? 'sheet' : 'popover'} aria-label={p.label ?? 'Actions'}>
            <MenuEntries items={items} />
          </MenuBase.Popup>
        </MenuBase.Positioner>
      </MenuBase.Portal>
    </MenuBase.Root>
  );
});

/**
 * Which of a record's or page's actions show as buttons and which go in its overflow menu: the ones marked
 * `primary` (else the first that is not `danger`), up to `max`; danger actions and submenus go in the menu. A menu that
 * would hold a single plain action shows it as a button instead.
 */
export function splitActions<T extends { primary?: boolean; danger?: boolean; place?: Placement; items?: readonly unknown[] }>(items: readonly T[], max = 2): { buttons: T[]; menu: T[] } {
  // A submenu has nothing to run: it opens its items, which only a menu does.
  const plain = (a: T) => !a.danger && !a.items?.length;
  // The primary ones that keep a button longest are the highest `priority`, then the lowest `order`; they show in their `order`.
  const rank = (a: T) => a.place?.priority ?? 0;
  const order = (a: T) => a.place?.order ?? 0;
  const marked = items.filter((a) => a.primary && plain(a)).sort((a, b) => rank(b) - rank(a) || order(a) - order(b));
  let buttons = (marked.length ? marked : items.filter(plain).slice(0, 1)).slice(0, max).sort((a, b) => order(a) - order(b) || items.indexOf(a) - items.indexOf(b));
  let menu = items.filter((a) => !buttons.includes(a));
  if (menu.length === 1 && plain(menu[0]!) && buttons.length < max) {
    buttons = items.filter(plain);
    menu = [];
  }
  return { buttons, menu };
}

export const Actions = def('sparrow.actions@1', (p) => {
  if (!p.items.length) return null;
  const split = splitActions(p.items, p.max ?? 2);
  return (
    <span className="sp-acts" data-part="actions">
      {split.buttons.map((a, i) => (
        <Button
          key={`${i}-${a.label}`}
          size={p.size ?? 'sm'}
          variant={i === 0 && a.primary ? 'primary' : undefined}
          icon={a.icon}
          busy={a.busy}
          disabled={a.disabled}
          onClick={() => a.run()}
        >
          {a.label}
        </Button>
      ))}
      {split.menu.length ? <Menu items={split.menu} label={p.label ?? 'More actions'} /> : null}
    </span>
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Status and data
// ---------------------------------------------------------------------------------------------------------------

const BADGE: Record<Tone, string> = { neutral: '', info: 'sp-badge--accent', ok: 'sp-badge--ok', warn: 'sp-badge--warn', danger: 'sp-badge--danger' };
export const DOT: Record<Tone, string> = { neutral: 'sp-dot--idle', info: 'sp-dot--live', ok: 'sp-dot--ok', warn: 'sp-dot--warn', danger: 'sp-dot--error' };
const NOTE: Record<Tone, string> = { neutral: '', info: '', ok: 'sp-note--ok', warn: 'sp-note--warn', danger: 'sp-note--danger' };
const NOTE_ICON: Record<Tone, string> = { neutral: 'info', info: 'info', ok: 'check', warn: 'alert', danger: 'alert' };

export const Badge = def('sparrow.badge@1', (p) => (
  <span className={cx('sp-badge', BADGE[p.tone ?? 'neutral'])} data-part="badge" data-tone={p.tone ?? 'neutral'}>
    {p.children}
  </span>
));

export const State = def('sparrow.state@1', (p) => (
  <span className="sp-state" data-part="state" data-tone={p.tone}>
    <span className={cx('sp-dot', DOT[p.tone])} />
    {p.children}
  </span>
));

export const Callout = def('sparrow.callout@1', (p) => (
  <div className={cx('sp-note', NOTE[p.tone ?? 'info'])} data-part="callout" data-tone={p.tone ?? 'info'} role={p.tone === 'danger' ? 'alert' : undefined}>
    <Icon name={NOTE_ICON[p.tone ?? 'info']} />
    <div className="sp-note__body">
      {p.title ? <strong className="sp-note__title">{p.title}</strong> : null}
      {p.children}
    </div>
    {p.actions ? <div className="sp-note__actions">{p.actions}</div> : null}
  </div>
));

export const Empty = def('sparrow.empty@1', (p) => (
  <div className="sp-empty" data-part="empty">
    {p.icon ? <Icon name={p.icon} /> : null}
    <div className="sp-empty__title">{p.title}</div>
    {p.children ? <div className="sp-empty__text">{p.children}</div> : null}
    {p.actions ? <div className="sp-empty__actions">{p.actions}</div> : null}
  </div>
));

export const Stat = def('sparrow.stat@1', (p) => (
  <div className={cx('sp-stat', p.tone ? `sp-stat--${p.tone}` : '')} data-part="stat" data-tone={p.tone}>
    <div className="sp-stat__label">{p.label}</div>
    <div className="sp-stat__value">{p.value}</div>
    {p.hint ? <div className="sp-stat__hint">{p.hint}</div> : null}
  </div>
));

/** A value as plain text, for a cell with no spec. */
export function textOf(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return v.toLocaleString();
  if (typeof v === 'object') return toJson(v);
  return String(v);
}

/** JSON text for any value: bigints as decimal text, bytes as 0x hex, and String(v) when it cannot be encoded. */
export function toJson(v: unknown, space?: number): string {
  try {
    return (
      JSON.stringify(
        v,
        (_k, x: unknown) =>
          typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? `0x${[...x].map((b) => b.toString(16).padStart(2, '0')).join('')}` : x,
        space,
      ) ?? ''
    );
  } catch {
    return String(v);
  }
}

export const Value = def('sparrow.value@1', (p) => {
  const renderShown = (): ReactNode => {
    const v = p.value;
    const s = p.spec;
    if (v === undefined || v === null || v === '') return <span className="sp-faint">—</span>;
    switch (s.kind) {
      case 'boolean':
        return v ? 'Yes' : 'No';
      case 'secret':
        return '••••••';
      case 'enum': {
        const o = s.options?.find((x) => x.value === v);
        return o?.tone ? <Badge tone={o.tone}>{o.label ?? o.value}</Badge> : (o?.label ?? String(v));
      }
      case 'number':
        return typeof v === 'number' ? `${v.toLocaleString()}${s.unit ? ` ${s.unit}` : ''}` : String(v);
      case 'bytes':
        return typeof v === 'number' ? bytesText(v) : String(v);
      case 'currency':
        return typeof v === 'number' ? currencyText(v, s.unit) : String(v);
      case 'ref': {
        const o = s.options?.find((x) => x.value === v);
        return (
          <span className="sp-ref">
            <Icon name="link" size="sm" />
            {o?.label ?? String(v)}
          </span>
        );
      }
      case 'richtext':
        return <span className="sp-pre">{String(v)}</span>;
      case 'blob':
        return v instanceof Uint8Array ? <span className="sp-mono">{blobText(v)}</span> : String(v);
      case 'vector':
        return Array.isArray(v) ? <span className="sp-mono">{vectorText(v)}</span> : String(v);
      case 'datetime':
        return v instanceof Date ? v.toLocaleString() : String(v);
      case 'tags':
        return Array.isArray(v) ? (
          <span className="sp-chips">
            {v.map((t, i) => (
              <span key={i} className="sp-tag">
                {String(t)}
              </span>
            ))}
          </span>
        ) : (
          String(v)
        );
      case 'json':
        return <code className="sp-mono">{toJson(v)}</code>;
      default:
        return typeof v === 'string' ? v : textOf(v);
    }
  };
  return <span className={cx({ 'sp-mono': !!p.spec.mono })}>{renderShown()}</span>;
});

// ---------------------------------------------------------------------------------------------------------------
// Fields and forms
// ---------------------------------------------------------------------------------------------------------------

export const Field = def('sparrow.field@1', (p) => {
  const label = (
    <label className="sp-field__label" htmlFor={p.for} id={p.for ? labelIdOf(p.for) : undefined}>
      {p.label}
      {p.required ? (
        <span className="sp-field__required" aria-hidden="true">
          {' *'}
        </span>
      ) : null}
    </label>
  );
  const notes = (
    <>
      {p.error ? (
        <div className="sp-field__error" role="alert">
          {p.error}
        </div>
      ) : null}
      {p.help && !p.error ? <div className="sp-field__help">{p.help}</div> : null}
    </>
  );
  return p.inline ? (
    <div className={cx('sp-field sp-field--inline', { 'sp-field--error': !!p.error })} data-part="field" data-inline="" data-invalid={p.error ? '' : undefined}>
      <div className="sp-field__control">{p.children}</div>
      <div className="sp-field__text">
        {label}
        {notes}
      </div>
    </div>
  ) : (
    <div className={cx('sp-field', { 'sp-field--error': !!p.error })} data-part="field" data-invalid={p.error ? '' : undefined}>
      {label}
      {p.children}
      {notes}
    </div>
  );
});

/** Fields in runs: consecutive switches together, so a form can lay them out as a grid. */
export function fieldRuns<F extends { kind: string }>(fields: readonly F[]): { switches: boolean; fields: F[] }[] {
  const runs: { switches: boolean; fields: F[] }[] = [];
  for (const f of fields) {
    const sw = f.kind === 'boolean';
    const last = runs.at(-1);
    if (last && last.switches === sw) last.fields.push(f);
    else runs.push({ switches: sw, fields: [f] });
  }
  return runs;
}

/** The id of a Field's label, for controls that are named by it rather than by a `for` (groups of parts). */
export const labelIdOf = (controlId: string) => `${controlId}-label`;

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date | undefined) => (d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : null);
const timeOf = (d: Date | undefined) => (d && !Number.isNaN(d.getTime()) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : null);

/** The units a bytes field is typed in. */
const BYTE_UNITS = [
  ['MiB', 2 ** 20],
  ['GiB', 2 ** 30],
  ['TiB', 2 ** 40],
] as const;

/** The unit a size reads best in: the largest it is a whole number of, GiB for nothing yet. */
const unitOf = (v: number | undefined): number => {
  if (!v) return 1;
  for (let i = BYTE_UNITS.length - 1; i >= 0; i--) if (v % BYTE_UNITS[i]![1] === 0) return i;
  return 0;
};

/** 4294967296 → "4 GiB". */
export function bytesText(v: number): string {
  if (v < 2 ** 20) return `${v.toLocaleString()} B`;
  const i = Math.max(0, BYTE_UNITS.findLastIndex(([, m]) => v >= m));
  return `${+(v / BYTE_UNITS[i]![1]).toFixed(2)} ${BYTE_UNITS[i]![0]}`;
}

/** 12.5 and "EUR" → "€12.50", in the reader's language; without a currency, the number. */
export function currencyText(v: number, currency?: string): string {
  try {
    if (currency) return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(v);
  } catch {
    // Not a currency code: the number and the unit.
  }
  return `${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`;
}

/** Bytes as their size and the first few in hex: "12 B · 0x48656c6c6f…". */
export function blobText(v: Uint8Array): string {
  const head = [...v.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${bytesText(v.length)}${v.length ? ` · 0x${head}${v.length > 8 ? '…' : ''}` : ''}`;
}

/** A vector as its length and first few numbers: "[3] 0.1, 0.2, 0.3". */
export function vectorText(v: readonly unknown[]): string {
  const shown = v.slice(0, 6).map((x) => (typeof x === 'number' ? +x.toPrecision(4) : String(x)));
  return `[${v.length}] ${shown.join(', ')}${v.length > 6 ? ', …' : ''}`;
}

/** "0.1, 0.2 -3" or "[1, 2]" as numbers; undefined when any part is not one. */
export function parseVector(raw: string): number[] | undefined {
  const parts = raw.replace(/^\s*\[|\]\s*$/g, '').split(/[\s,]+/).filter(Boolean);
  const out = parts.map(Number);
  return out.some((n) => !Number.isFinite(n)) ? undefined : out;
}

const choicesOf = (spec: FieldSpec): Choice[] => (spec.options ?? []).map((o) => ({ value: o.value, label: o.label, help: o.help }));

function BytesControl(p: ControlProps<number | undefined>): ReactElement {
  // The number is typed in the unit shown; switching the unit keeps the number and changes the size.
  const [unit, setUnit] = useState(() => unitOf(p.value));
  const shown = p.value === undefined ? undefined : +(p.value / BYTE_UNITS[unit]![1]).toFixed(3);
  const set = (n: number | undefined, i = unit) => p.onChange(n === undefined ? undefined : Math.round(n * BYTE_UNITS[i]![1]));
  return (
    <div className="sp-input-row">
      <NumberField id={p.id} value={shown} onChange={(n) => set(n)} min={0} placeholder={p.spec.placeholder} readOnly={p.spec.readOnly} invalid={p.invalid} />
      <Segmented
        label="Unit"
        size="sm"
        value={BYTE_UNITS[unit]![0]}
        options={BYTE_UNITS.map(([u]) => ({ value: u }))}
        readOnly={p.spec.readOnly}
        onChange={(u) => {
          const i = BYTE_UNITS.findIndex(([name]) => name === u);
          setUnit(i);
          if (shown !== undefined) set(shown, i);
        }}
      />
    </div>
  );
}

function DateTimeControl(p: ControlProps<Date | undefined>): ReactElement {
  // The time is kept while there is no day yet, so picking the day afterwards uses it.
  const [time, setTime] = useState<string | null>(() => timeOf(p.value));
  const join = (day: string | null, t: string | null) => p.onChange(day ? new Date(`${day}T${t ?? '00:00'}`) : undefined);
  return (
    <div className="sp-input-row">
      <DatePicker id={p.id} value={dayOf(p.value)} onChange={(day) => join(day, time ?? timeOf(p.value))} readOnly={p.spec.readOnly} invalid={p.invalid} />
      <TimeInput
        label="Time"
        value={timeOf(p.value) ?? time}
        onChange={(t) => {
          setTime(t);
          if (dayOf(p.value)) join(dayOf(p.value), t);
        }}
        readOnly={p.spec.readOnly}
        invalid={p.invalid}
      />
    </div>
  );
}

function BlobControl(p: ControlProps<Uint8Array | undefined>): ReactElement {
  const [name, setName] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="sp-input-row sp-blob" data-empty={p.value?.length ? undefined : ''}>
      <span className="sp-blob__text">
        {p.value ? (
          <>
            {name ? <span className="sp-blob__name">{name}</span> : null}
            <span className="sp-mono">{blobText(p.value)}</span>
          </>
        ) : (
          <span className="sp-faint">{p.spec.placeholder ?? 'No file'}</span>
        )}
      </span>
      {!p.spec.readOnly ? (
        <>
          <input
            ref={fileRef}
            type="file"
            style={{ display: 'none' }}
            aria-hidden="true"
            tabIndex={-1}
            onChange={(ev) => {
              const file = ev.currentTarget.files?.[0];
              ev.currentTarget.value = '';
              if (!file) return;
              setName(file.name);
              void file.arrayBuffer().then((b) => p.onChange(new Uint8Array(b)));
            }}
          />
          <button type="button" className="sp-btn sp-btn--sm" id={p.id} onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size="sm" />
            {p.value ? 'Replace' : 'Choose file'}
          </button>
          {p.value ? (
            <IconButton
              icon="x"
              size="sm"
              label="Clear"
              onClick={() => {
                setName('');
                p.onChange(undefined);
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function VectorControl(p: ControlProps<number[] | JsonText | undefined>): ReactElement {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const shown = draft ?? (p.value instanceof JsonText ? p.value.text : Array.isArray(p.value) ? p.value.join(', ') : '');
  return (
    <TextField
      id={p.id}
      value={shown}
      mono
      placeholder={p.spec.placeholder ?? '0.12, -0.5, 1.0'}
      suffix={Array.isArray(p.value) ? `${p.value.length}` : undefined}
      readOnly={p.spec.readOnly}
      invalid={p.invalid}
      onChange={(raw) => {
        setDraft(raw);
        if (raw.trim() === '') return p.onChange(undefined);
        const v = parseVector(raw);
        p.onChange(v ?? new JsonText(raw, 'Numbers, separated by commas or spaces.'));
      }}
    />
  );
}

function JsonControl(p: ControlProps<unknown>): ReactElement {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const shown = draft ?? (p.value instanceof JsonText ? p.value.text : p.value === undefined ? '' : toJson(p.value, 2));
  return (
    <TextArea
      id={p.id}
      value={shown}
      rows={5}
      mono
      readOnly={p.spec.readOnly}
      invalid={p.invalid}
      onChange={(raw) => {
        setDraft(raw);
        if (raw.trim() === '') return p.onChange(undefined);
        try {
          p.onChange(JSON.parse(raw));
        } catch (e) {
          p.onChange(new JsonText(raw, `Not valid JSON: ${e instanceof Error ? e.message : String(e)}`));
        }
      }}
    />
  );
}

/** The field kinds, each drawn with one of the controls (controls.tsx). */
const CONTROLS = {
  text: (p: ControlProps<string>) => (
    <TextField
      id={p.id}
      value={p.value ?? ''}
      onChange={p.onChange}
      placeholder={p.spec.placeholder}
      mono={p.spec.mono}
      maxLength={p.spec.maxLength}
      suffix={p.spec.unit}
      readOnly={p.spec.readOnly}
      invalid={p.invalid}
    />
  ),
  secret: (p: ControlProps<string>) => (
    <PasswordInput
      id={p.id}
      value={p.value ?? ''}
      onChange={p.onChange}
      newPassword
      placeholder={p.spec.placeholder ?? (p.spec.stored ? 'Stored; type to replace' : '')}
      readOnly={p.spec.readOnly}
      invalid={p.invalid}
    />
  ),
  longtext: (p: ControlProps<string>) => (
    <TextArea id={p.id} value={p.value ?? ''} onChange={p.onChange} placeholder={p.spec.placeholder} maxLength={p.spec.maxLength} mono={p.spec.mono} readOnly={p.spec.readOnly} invalid={p.invalid} />
  ),
  number: (p: ControlProps<number | undefined>) =>
    p.spec.slider ? (
      <Slider
        id={p.id}
        labelledBy={labelIdOf(p.id)}
        value={p.value}
        onChange={p.onChange}
        min={p.spec.min}
        max={p.spec.max}
        step={p.spec.step}
        unit={p.spec.unit}
        readOnly={p.spec.readOnly}
      />
    ) : (
      <NumberField
        id={p.id}
        value={p.value}
        onChange={p.onChange}
        min={p.spec.min}
        max={p.spec.max}
        step={p.spec.step}
        unit={p.spec.unit}
        placeholder={p.spec.placeholder}
        readOnly={p.spec.readOnly}
        invalid={p.invalid}
      />
    ),
  bytes: BytesControl,
  boolean: (p: ControlProps<boolean>) => <Switch id={p.id} checked={!!p.value} onChange={p.onChange} readOnly={p.spec.readOnly} />,
  enum: (p: ControlProps<string>) =>
    p.spec.segmented ? (
      <Segmented id={p.id} labelledBy={labelIdOf(p.id)} value={p.value} onChange={p.onChange} options={choicesOf(p.spec)} readOnly={p.spec.readOnly} />
    ) : (
      <Select
        id={p.id}
        labelledBy={labelIdOf(p.id)}
        value={p.value ?? ''}
        onChange={p.onChange}
        options={choicesOf(p.spec)}
        noneLabel={p.spec.required ? undefined : (p.spec.placeholder ?? 'None')}
        placeholder={p.spec.placeholder}
        readOnly={p.spec.readOnly}
        invalid={p.invalid}
      />
    ),
  date: (p: ControlProps<string>) => (
    <DatePicker id={p.id} value={p.value || null} onChange={(v) => p.onChange(v ?? '')} placeholder={p.spec.placeholder} readOnly={p.spec.readOnly} invalid={p.invalid} />
  ),
  datetime: DateTimeControl,
  tags: (p: ControlProps<string[]>) => (
    <TagInput
      id={p.id}
      value={p.value ?? []}
      onChange={p.onChange}
      suggestions={p.spec.options?.map((o) => o.value)}
      placeholder={p.spec.placeholder}
      readOnly={p.spec.readOnly}
      invalid={p.invalid}
    />
  ),
  richtext: (p: ControlProps<string>) => (
    <TextArea id={p.id} value={p.value ?? ''} onChange={p.onChange} placeholder={p.spec.placeholder} maxLength={p.spec.maxLength} rows={4} autoResize readOnly={p.spec.readOnly} invalid={p.invalid} />
  ),
  currency: (p: ControlProps<number | undefined>) => (
    <NumberField
      id={p.id}
      value={p.value}
      onChange={p.onChange}
      min={p.spec.min}
      max={p.spec.max}
      step={p.spec.step ?? 0.01}
      unit={p.spec.unit}
      placeholder={p.spec.placeholder}
      readOnly={p.spec.readOnly}
      invalid={p.invalid}
    />
  ),
  ref: (p: ControlProps<string>) =>
    p.spec.options?.length ? (
      <Combobox id={p.id} value={p.value ?? ''} onChange={p.onChange} options={choicesOf(p.spec)} allowCustom placeholder={p.spec.placeholder} readOnly={p.spec.readOnly} invalid={p.invalid} />
    ) : (
      <TextField id={p.id} value={p.value ?? ''} onChange={p.onChange} icon="link" mono placeholder={p.spec.placeholder ?? (p.spec.format ? `${p.spec.format} id` : undefined)} readOnly={p.spec.readOnly} invalid={p.invalid} />
    ),
  blob: BlobControl,
  vector: VectorControl,
  json: JsonControl,
} satisfies Record<(typeof FIELD_KINDS)[number], ComponentType<any>>;

/** The controls as parts, by kind. */
export const Controls: Record<string, ComponentType<ControlProps>> = Object.fromEntries(
  FIELD_KINDS.map((k) => [k, def(`sparrow.field.${k}@1` as keyof KitParts, CONTROLS[k] as ComponentType<any>)]),
) as Record<string, ComponentType<ControlProps>>;

/** The control for a spec's kind; a kind no part is registered for draws as json, or text for a string. */
export function Control(p: ControlProps): ReactElement {
  useVersion(root.parts);
  const Part = useMemo(() => {
    const name = `sparrow.field.${p.spec.kind}@1`;
    if (PART_NAME.test(name) && root.parts.has(name)) return root.parts.component<ControlProps>(name);
    return typeof p.value === 'string' ? Controls.text! : Controls.json!;
  }, [p.spec.kind, typeof p.value === 'string']);
  return <Part {...p} />;
}

export const Form = def('sparrow.form@1', (p) => {
  // Cells, not useState: two changes in one tick (a control setting two fields) must both land.
  const valuesRef = useRef<ReturnType<typeof cell<Record<string, unknown>>> | null>(null);
  if (!valuesRef.current) valuesRef.current = cell<Record<string, unknown>>(startValues(p.fields, p.value));
  const shownRef = useRef<ReturnType<typeof cell<Record<string, string>>> | null>(null);
  if (!shownRef.current) shownRef.current = cell<Record<string, string>>({});

  const value = useCell(valuesRef.current);
  const shown = useCell(shownRef.current);
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const base = useId();
  const problems = { ...(p.problems ?? {}), ...shown };

  const change = (key: string, v: unknown) => {
    const next = { ...valuesRef.current!.peek(), [key]: v };
    valuesRef.current!.set(next);
    const { [key]: gone, ...rest } = shownRef.current!.peek();
    if (gone) shownRef.current!.set(rest);
    p.onChange?.(next);
  };

  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (busy || !p.onSubmit) return;
    const v = valuesRef.current!.peek();
    const found = validate(p.fields, v);
    shownRef.current!.set(found);
    if (Object.keys(found).length > 0) return;
    setError('');
    setBusy(true);
    try {
      await p.onSubmit(v);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sp-form" data-part="form" data-busy={busy ? '' : undefined} noValidate onSubmit={(ev) => void submit(ev)}>
      {grouped(p.fields).map((g, gi) => (
        <Fragment key={g.group ?? `ungrouped-${gi}`}>
          {g.group ? <h4 className="sp-form__group">{g.group}</h4> : null}
          {fieldRuns(g.fields).map((run, ri) => {
            const fields = run.fields.map((f: FieldSpec) => (
              <Field key={f.key} inline={run.switches} label={titleOf(f)} help={f.help} error={problems[f.key]} required={f.required} for={`${base}-${f.key}`}>
                <Control id={`${base}-${f.key}`} spec={f} value={value[f.key]} invalid={!!problems[f.key]} onChange={(v) => change(f.key, v)} />
              </Field>
            ));
            return run.switches ? (
              <div key={ri} className="sp-switches">
                {fields}
              </div>
            ) : (
              <Fragment key={ri}>{fields}</Fragment>
            );
          })}
        </Fragment>
      ))}
      {p.fields.length === 0 ? <div className="sp-muted">{p.empty ?? 'It takes nothing.'}</div> : null}
      {error ? <Callout tone="danger">{error}</Callout> : null}
      {p.onSubmit || p.actions ? (
        <div className="sp-form__actions">
          {p.actions}
          {p.onSubmit ? (
            <Button type="submit" variant="primary" busy={busy}>
              {p.submit ?? 'Save'}
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Dialogs and toasts
// ---------------------------------------------------------------------------------------------------------------

export const Dialog = def('sparrow.dialog@1', (p) => {
  const isPhone = usePhone();
  if (isPhone) {
    return (
      <Drawer.Root
        open={p.open}
        swipeDirection="down"
        onOpenChange={(next) => {
          if (!next) p.onClose();
        }}
      >
        <Drawer.Portal>
          <Drawer.Backdrop className="sp-ui sp-scrim" />
          <Drawer.Viewport>
            <Drawer.Popup className={cx('sp-ui sp-dialog', `sp-dialog--${p.size ?? 'md'}`)} data-part="dialog" data-size={p.size ?? 'md'} data-presentation="sheet">
              <Drawer.Content>
                <div className="sp-dialog__head">
                  <div className="sp-dialog__titles">
                    <Drawer.Title className="sp-dialog__title">{p.title}</Drawer.Title>
                    {p.description ? <Drawer.Description className="sp-dialog__sub">{p.description}</Drawer.Description> : null}
                  </div>
                  <IconButton icon="x" label="Close" onClick={() => p.onClose()} />
                </div>
                {p.children ? <div className="sp-dialog__body">{p.children}</div> : null}
                {p.footer ? <div className="sp-dialog__foot">{p.footer}</div> : null}
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <DialogBase.Root
      open={p.open}
      onOpenChange={(next) => {
        if (!next) p.onClose();
      }}
    >
      <DialogBase.Portal>
        <DialogBase.Backdrop className="sp-ui sp-scrim sp-scrim--center" />
        <DialogBase.Popup className={cx('sp-ui sp-dialog', `sp-dialog--${p.size ?? 'md'}`)} data-part="dialog" data-size={p.size ?? 'md'}>
          <div className="sp-dialog__head">
            <div className="sp-dialog__titles">
              <DialogBase.Title className="sp-dialog__title">{p.title}</DialogBase.Title>
              {p.description ? <DialogBase.Description className="sp-dialog__sub">{p.description}</DialogBase.Description> : null}
            </div>
            <IconButton icon="x" label="Close" onClick={() => p.onClose()} />
          </div>
          {p.children ? <div className="sp-dialog__body">{p.children}</div> : null}
          {p.footer ? <div className="sp-dialog__foot">{p.footer}</div> : null}
        </DialogBase.Popup>
      </DialogBase.Portal>
    </DialogBase.Root>
  );
});

// A flow owns the window while it is open, as the sign-in does. Esc leaves it, unless something inside it (a select's
// list, say) took the key first.
function FlowFrame(p: FlowProps): ReactElement {
  const at = (p.steps ?? []).findIndex((s) => s.id === p.step);
  const titleId = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus();
  }, []);
  return (
    <div
      ref={ref}
      className="sp-ui sp-immersive sp-flow"
      data-part="flow"
      data-size={p.size ?? 'md'}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(ev) => {
        if (ev.key !== 'Escape' || ev.defaultPrevented || p.required) return;
        ev.preventDefault();
        p.onClose();
      }}
    >
      <div className="sp-flow__bar">
        <div className="sp-flow__start" />
        <div className="sp-flow__name" id={titleId}>
          {p.title}
        </div>
        <div className="sp-flow__end">
          {!p.required ? (
            <IconButton icon="x" label={p.closeLabel ?? 'Cancel'} onClick={() => p.onClose()} />
          ) : null}
        </div>
      </div>
      {p.steps?.length ? (
        <ol className="sp-flow__steps" aria-label="Steps">
          {p.steps.map((s, i) => (
            <li
              key={s.id}
              className={cx('sp-flow__step', i < at && 'sp-flow__step--done', i === at && 'sp-flow__step--here')}
              aria-current={i === at ? 'step' : undefined}
            >
              <span className="sp-flow__num">{i < at ? <Icon name="check" size="sm" /> : i + 1}</span>
              <span className="sp-flow__label">{s.label}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className={cx('sp-flow__stage', p.size === 'full' && 'sp-flow__stage--full')}>
        <div className={cx('sp-flow__card', `sp-flow__card--${p.size ?? 'md'}`)}>
          {p.heading ? <h1 className="sp-flow__heading">{p.heading}</h1> : null}
          {p.description ? <p className="sp-flow__text">{p.description}</p> : null}
          {p.children}
          {p.footer || p.onBack ? (
            <div className="sp-flow__foot">
              <div className="sp-flow__foot-inner">
                {p.onBack ? (
                  <span className="sp-flow__back">
                    <Button icon="back" onClick={() => p.onBack?.()}>
                      Back
                    </Button>
                  </span>
                ) : null}
                {p.footer}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export const Flow = def('sparrow.flow@1', (p) => (p.open && typeof document !== 'undefined' ? createPortal(<FlowFrame {...p} />, document.body) : null));

// An alert dialog waits for an answer: a click outside doesn't close it, and Escape or Cancel answers no.
export const Confirm = def('sparrow.confirm@1', (p) => {
  const answeredRef = useRef(false);
  const answer = (ok: boolean) => {
    if (answeredRef.current) return;
    answeredRef.current = true;
    p.onResult(ok);
  };
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="sp-ui sp-scrim sp-scrim--center" />
        <AlertDialog.Popup className="sp-ui sp-dialog sp-dialog--sm" data-part="confirm" data-size="sm">
          <div className="sp-dialog__head">
            <div className="sp-dialog__titles">
              <AlertDialog.Title className="sp-dialog__title">{p.title}</AlertDialog.Title>
            </div>
          </div>
          {p.body ? (
            <div className="sp-dialog__body">
              <AlertDialog.Description className="sp-muted">{p.body}</AlertDialog.Description>
            </div>
          ) : null}
          <div className="sp-dialog__foot">
            <AlertDialog.Close className="sp-btn" onClick={() => answer(false)}>
              Cancel
            </AlertDialog.Close>
            <AlertDialog.Close className={cx('sp-btn', p.danger ? 'sp-btn--danger' : 'sp-btn--primary')} onClick={() => answer(true)}>
              {p.confirm ?? 'OK'}
            </AlertDialog.Close>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
});

export const Prompt = def('sparrow.prompt@1', (p) => {
  const answeredRef = useRef(false);
  const initialValueRef = useRef({ [p.field.key]: p.value });
  const answer = (v: unknown) => {
    if (answeredRef.current) return;
    answeredRef.current = true;
    p.onResult(v);
  };
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) answer(undefined);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="sp-ui sp-scrim sp-scrim--center" />
        <AlertDialog.Popup className="sp-ui sp-dialog sp-dialog--sm" data-part="prompt" data-size="sm">
          <div className="sp-dialog__head">
            <div className="sp-dialog__titles">
              <AlertDialog.Title className="sp-dialog__title">{p.title}</AlertDialog.Title>
              {p.body ? <AlertDialog.Description className="sp-dialog__sub">{p.body}</AlertDialog.Description> : null}
            </div>
            <AlertDialog.Close className="sp-icon-btn" aria-label="Cancel" onClick={() => answer(undefined)}>
              <Icon name="x" />
            </AlertDialog.Close>
          </div>
          <div className="sp-dialog__body">
            <Form
              fields={[{ ...p.field, required: p.field.required ?? true }]}
              value={initialValueRef.current}
              submit={p.confirm ?? 'OK'}
              onSubmit={(v) => answer(v[p.field.key])}
            />
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
});

const TOAST_TYPE: Record<Tone, string> = { neutral: 'default', info: 'info', ok: 'success', warn: 'warning', danger: 'error' };

/** How long a toast shows: 5 s, at least 8 s with an action, and 0 for until it's dismissed. */
export const toastDuration = (t: ToastOptions): number => (t.duration === 0 ? Infinity : Math.max(t.duration ?? 5000, t.action ? 8000 : 0));

function ToastList(): ReactElement {
  const { toasts } = ToastBase.useToastManager<{ tone: Tone }>();
  return (
    <ToastBase.Portal>
      <ToastBase.Viewport className="sp-ui sp-toasts" data-part="toasts" aria-label="Notifications">
        <ol>
          {toasts.map((t) => {
            const tone: Tone = t.data?.tone ?? 'neutral';
            return (
              <li key={t.id}>
                <ToastBase.Root toast={t} className="sp-toast" data-part="toast" data-tone={tone}>
                  <ToastBase.Content style={{ display: 'contents' }}>
                    <span className={cx('sp-dot', DOT[tone])} />
                    <div className="sp-toast__text">
                      <ToastBase.Title className="sp-toast__title" />
                      {t.description ? <ToastBase.Description className="sp-toast__desc" /> : null}
                    </div>
                    {t.actionProps ? <ToastBase.Action className="sp-btn sp-btn--sm" /> : null}
                    <ToastBase.Close className="sp-icon-btn sp-icon-btn--sm" aria-label="Dismiss">
                      <Icon name="x" size="sm" />
                    </ToastBase.Close>
                  </ToastBase.Content>
                </ToastBase.Root>
              </li>
            );
          })}
        </ol>
      </ToastBase.Viewport>
    </ToastBase.Portal>
  );
}

// Base UI's toaster times, stacks, pauses and announces the toasts; `items` is the queue, and a toast that leaves it
// (timed out, closed, swiped, or dismissed by code) leaves both.
export const Toasts = def('sparrow.toasts@1', (p) => {
  const managerRef = useRef<ReturnType<typeof ToastBase.createToastManager<{ tone: Tone }>> | null>(null);
  if (!managerRef.current) managerRef.current = ToastBase.createToastManager<{ tone: Tone }>();
  const manager = managerRef.current;
  const shownRef = useRef(new Set<number>());
  const dismissRef = useRef(p.dismiss);
  dismissRef.current = p.dismiss;

  useEffect(() => {
    const live = new Set(p.items.map((t) => t.id));
    for (const id of [...shownRef.current]) {
      if (live.has(id)) continue;
      shownRef.current.delete(id);
      manager.close(String(id));
    }
    for (const t of p.items) {
      if (shownRef.current.has(t.id)) continue;
      shownRef.current.add(t.id);
      const ms = toastDuration(t);
      manager.add({
        id: String(t.id),
        title: t.title,
        description: t.description,
        type: TOAST_TYPE[t.tone ?? 'neutral'],
        timeout: ms === Infinity ? 0 : ms,
        data: { tone: t.tone ?? 'neutral' },
        // The action closes its toast, as Dismiss does.
        actionProps: t.action
          ? {
              children: t.action.label,
              onClick: () => {
                t.action!.run();
                manager.close(String(t.id));
              },
            }
          : undefined,
        onClose: () => {
          if (!shownRef.current.delete(t.id)) return;
          dismissRef.current(t.id);
        },
      });
    }
  }, [p.items, manager]);

  useEffect(
    () => () => {
      for (const id of [...shownRef.current]) manager.close(String(id));
      shownRef.current.clear();
    },
    [manager],
  );

  return (
    <ToastBase.Provider toastManager={manager} limit={10}>
      <ToastList />
    </ToastBase.Provider>
  );
});

/** Draws the queued toasts and the open confirm and prompt dialogs. Mount it once, where the shell draws. */
export function Outlet(): ReactElement {
  const { toasts, modals } = useOverlays(root.overlays);
  return (
    <>
      <Toasts items={toasts} dismiss={(id) => root.overlays.dismiss(id)} />
      {modals.map((m) =>
        m.kind === 'confirm' ? (
          <Confirm key={m.id} {...(m.options as KitParts['sparrow.confirm@1'])} onResult={(ok) => m.resolve(ok)} />
        ) : (
          <Prompt key={m.id} {...(m.options as KitParts['sparrow.prompt@1'])} onResult={(v) => m.resolve(v)} />
        ),
      )}
    </>
  );
}

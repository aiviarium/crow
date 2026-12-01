/// <reference lib="dom" />
// The fallback: a default for every sparrow.*@1 part (spec/ui.md section 3), on the sp-* stylesheet.

import { For, Show, createComponent, createEffect, createMemo, onCleanup, createSignal, createUniqueId, untrack, type Component } from 'solid-js';
import { Dynamic, Portal, type JSX } from '@solidjs/web';
import { Dialog as DialogRoot, DialogBackdrop, DialogContent, DialogDescription, DialogTitle } from '@ui-sdk/solid/dialog';
import { MenuContent, MenuContextTrigger, MenuItem as MenuEntry, Menu as MenuRoot, MenuSeparator, MenuTrigger } from '@ui-sdk/solid/menu';
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@ui-sdk/solid/alert-dialog';
import {
  createToaster,
  Toast as ToastPart,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  type ToastData,
  type ToastType,
} from '@ui-sdk/solid/toast';
import { ICONS } from './common.js';
import { FIELD_KINDS, JsonText, grouped, startValues, titleOf, validate, type FieldSpec } from './fields.js';
import type { MenuItem, Tone } from './nav.js';
import { cell } from './cell.js';
import { PART_NAME } from './parts.js';
import { sheetOr } from './phone.js';
import { root } from './root.js';
import type { Choice, ControlProps, FlowProps, KitParts, Sort, Toast, ToastOptions } from './types.js';
import { def } from './def.js';
import { Tooltip } from './primitives.js';
import { Checkbox, Combobox, DatePicker, NumberField, PasswordInput, Segmented, Select, Slider, Switch, TagInput, TextArea, TextField, TimeInput } from './controls.js';
import { FileInput, FileInputTrigger } from '@ui-sdk/solid/file-input';

// ---------------------------------------------------------------------------------------------------------------
// Icons and buttons
// ---------------------------------------------------------------------------------------------------------------

const iconPaths = (name: string): string => ICONS[name] ?? '';

export const Icon = def('sparrow.icon@1', (p) => (
  <svg class={['sp-icon', { 'sp-icon--sm': p.size === 'sm' }]} data-part="icon" data-icon={p.name} viewBox="0 0 24 24" aria-hidden="true" innerHTML={iconPaths(p.name)} />
));

const variantClass = (v: string | undefined) => ({
  'sp-btn--primary': v === 'primary',
  'sp-btn--danger': v === 'danger',
  'sp-btn--ghost': v === 'ghost',
});

export const Button = def('sparrow.button@1', (p) => (
  <button
    type={p.type ?? 'button'}
    class={['sp-btn', variantClass(p.variant), { 'sp-btn--sm': p.size === 'sm' }]}
    data-part="button"
    data-variant={p.variant ?? 'default'}
    data-size={p.size ?? 'md'}
    data-busy={p.busy ? '' : undefined}
    disabled={p.disabled || p.busy}
    aria-busy={p.busy ? 'true' : undefined}
    title={p.title}
    onClick={(ev) => p.onClick?.(ev)}
  >
    <Show when={p.busy} fallback={<Show when={p.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>}>
      <span class="sp-spinner sp-spinner--sm" />
    </Show>
    {p.children}
  </button>
));

// The label is the button's name and its tooltip, so an icon is never left unexplained to a mouse.
export const IconButton = def('sparrow.icon-button@1', (p) => (
  <Tooltip content={p.label} type="label" shortcut={p.shortcut}>
    {(t) => (
      <button
        {...t}
        type="button"
        class={['sp-icon-btn', { 'sp-icon-btn--danger': p.variant === 'danger', 'sp-icon-btn--sm': p.size === 'sm' }]}
        data-part="icon-button"
        data-variant={p.variant ?? 'default'}
        data-size={p.size ?? 'md'}
        data-busy={p.busy ? '' : undefined}
        aria-label={p.label}
        disabled={p.disabled || p.busy}
        onClick={(ev) => p.onClick?.(ev)}
      >
        <Show when={p.busy} fallback={<Icon name={p.icon} size={p.size} />}>
          <span class="sp-spinner sp-spinner--sm" />
        </Show>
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

/**
 * A menu's entries, each one's value its index in `items`. When any item has an icon, the others keep an empty one,
 * so the labels line up.
 */
export function MenuEntries(p: { items: readonly MenuItem[] }): JSX.Element {
  const icons = () => p.items.some((m) => m.icon);
  return (
    <For each={p.items}>
      {(m, i) => (
        <>
          <Show when={lineBefore(p.items, i())}>
            <MenuSeparator class="sp-menu__sep" />
          </Show>
          <MenuEntry value={String(i())} label={m.label} disabled={m.disabled} destructive={m.danger} class={['sp-menu__item', { 'sp-menu__item--danger': !!m.danger }]}>
            <Show when={icons()}>
              <Icon name={m.icon ?? ''} size="sm" />
            </Show>
            <span>{m.label}</span>
          </MenuEntry>
        </>
      )}
    </For>
  );
}

/** Runs the chosen item once the menu has closed, so a dialog it opens takes focus from where the menu was opened. */
export const runLater = (items: () => readonly MenuItem[]) => (value: string) => {
  const item = items()[Number(value)];
  setTimeout(() => {
    entryRanAt = performance.now();
    item?.run();
  }, 0);
};

let entryRanAt = -Infinity;
/** Whether a menu's entry ran just now, so a menu opening now is one that entry opened in place of its own. */
export const entryJustRan = (): boolean => performance.now() - entryRanAt < 250;

export const Menu = def('sparrow.menu@1', (p) => {
  const items = () => ordered(p.items);
  return (
    // A button's menu is a sheet on a phone; a context menu stays by the finger (ui-sdk keeps those as popovers).
    <MenuRoot presentation={sheetOr('popover')} onAction={runLater(items)}>
      <Show
        when={p.trigger === 'context'}
        fallback={
          <MenuTrigger
            render={(t: Record<string, unknown>) => (
              <button {...t} type="button" class="sp-icon-btn" data-part="menu" aria-label={p.label ?? 'More actions'} title={p.label ?? 'More actions'}>
                <Icon name={p.icon ?? 'more'} />
              </button>
            )}
          />
        }
      >
        <MenuContextTrigger class="sp-context" data-part="menu" data-trigger="context" tabindex={0}>
          {p.children}
        </MenuContextTrigger>
      </Show>
      <MenuContent class="sp-ui sp-menu" sideOffset={4} aria-label={p.label ?? 'Actions'}>
        <MenuEntries items={items()} />
      </MenuContent>
    </MenuRoot>
  );
});

/**
 * Which of a record's or page's actions show as buttons and which go in its overflow menu: the ones marked
 * `primary` (else the first that is not `danger`), up to `max`; danger actions always go in the menu. A menu that
 * would hold a single action that is not dangerous shows it as a button instead.
 */
export function splitActions<T extends { primary?: boolean; danger?: boolean }>(items: readonly T[], max = 2): { buttons: T[]; menu: T[] } {
  const marked = items.filter((a) => a.primary && !a.danger);
  let buttons = (marked.length ? marked : items.filter((a) => !a.danger).slice(0, 1)).slice(0, max);
  let menu = items.filter((a) => !buttons.includes(a));
  if (menu.length === 1 && !menu[0]!.danger && buttons.length < max) {
    buttons = items.filter((a) => !a.danger);
    menu = [];
  }
  return { buttons, menu };
}

export const Actions = def('sparrow.actions@1', (p) => {
  const split = () => splitActions(p.items, p.max ?? 2);
  return (
    <Show when={p.items.length}>
      <span class="sp-acts" data-part="actions">
        <For each={split().buttons}>
          {(a, i) => (
            <Button size={p.size ?? 'sm'} variant={i() === 0 && a.primary ? 'primary' : undefined} icon={a.icon} busy={a.busy} disabled={a.disabled} onClick={() => a.run()}>
              {a.label}
            </Button>
          )}
        </For>
        <Show when={split().menu.length}>
          <Menu items={split().menu} label={p.label ?? 'More actions'} />
        </Show>
      </span>
    </Show>
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Status and data
// ---------------------------------------------------------------------------------------------------------------

const BADGE: Record<Tone, string> = { neutral: '', info: 'sp-badge--accent', ok: 'sp-badge--ok', warn: 'sp-badge--warn', danger: 'sp-badge--danger' };
export const DOT: Record<Tone, string> = { neutral: 'sp-dot--idle', info: 'sp-dot--live', ok: 'sp-dot--ok', warn: 'sp-dot--warn', danger: 'sp-dot--error' };
const NOTE: Record<Tone, string> = { neutral: '', info: '', ok: 'sp-note--ok', warn: 'sp-note--warn', danger: 'sp-note--danger' };
const NOTE_ICON: Record<Tone, string> = { neutral: 'info', info: 'info', ok: 'check', warn: 'alert', danger: 'alert' };

export const Badge = def('sparrow.badge@1', (p) => <span class={['sp-badge', BADGE[p.tone ?? 'neutral']]} data-part="badge" data-tone={p.tone ?? 'neutral'}>{p.children}</span>);

export const State = def('sparrow.state@1', (p) => (
  <span class="sp-state" data-part="state" data-tone={p.tone}>
    <span class={['sp-dot', DOT[p.tone]]} />
    {p.children}
  </span>
));

export const Callout = def('sparrow.callout@1', (p) => (
  <div class={['sp-note', NOTE[p.tone ?? 'info']]} data-part="callout" data-tone={p.tone ?? 'info'} role={p.tone === 'danger' ? 'alert' : undefined}>
    <Icon name={NOTE_ICON[p.tone ?? 'info']} />
    <div class="sp-note__body">
      <Show when={p.title}>
        <strong class="sp-note__title">{p.title}</strong>
      </Show>
      {p.children}
    </div>
    <Show when={p.actions}>
      <div class="sp-note__actions">{p.actions}</div>
    </Show>
  </div>
));

export const Empty = def('sparrow.empty@1', (p) => (
  <div class="sp-empty" data-part="empty">
    <Show when={p.icon}>{(n) => <Icon name={n()} />}</Show>
    <div class="sp-empty__title">{p.title}</div>
    <Show when={p.children}>
      <div class="sp-empty__text">{p.children}</div>
    </Show>
    <Show when={p.actions}>
      <div class="sp-empty__actions">{p.actions}</div>
    </Show>
  </div>
));

export const Stat = def('sparrow.stat@1', (p) => (
  <div class={['sp-stat', p.tone ? `sp-stat--${p.tone}` : '']} data-part="stat" data-tone={p.tone}>
    <div class="sp-stat__label">{p.label}</div>
    <div class="sp-stat__value">{p.value}</div>
    <Show when={p.hint}>
      <div class="sp-stat__hint">{p.hint}</div>
    </Show>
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
    return JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? `0x${[...x].map((b) => b.toString(16).padStart(2, '0')).join('')}` : x), space) ?? '';
  } catch {
    return String(v);
  }
}

export const Value = def('sparrow.value@1', (p) => {
  const shown = () => {
    const v = p.value;
    const s = p.spec;
    if (v === undefined || v === null || v === '') return <span class="sp-faint">—</span>;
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
          <span class="sp-ref">
            <Icon name="link" size="sm" />
            {o?.label ?? String(v)}
          </span>
        );
      }
      case 'richtext':
        return <span class="sp-pre">{String(v)}</span>;
      case 'blob':
        return v instanceof Uint8Array ? <span class="sp-mono">{blobText(v)}</span> : String(v);
      case 'vector':
        return Array.isArray(v) ? <span class="sp-mono">{vectorText(v)}</span> : String(v);
      case 'datetime':
        return v instanceof Date ? v.toLocaleString() : String(v);
      case 'tags':
        return Array.isArray(v) ? (
          <span class="sp-chips">
            <For each={v}>{(t) => <span class="sp-tag">{String(t)}</span>}</For>
          </span>
        ) : String(v);
      case 'json':
        return <code class="sp-mono">{toJson(v)}</code>;
      default:
        return typeof v === 'string' ? v : textOf(v);
    }
  };
  return <span class={{ 'sp-mono': !!p.spec.mono }}>{shown()}</span>;
});

// ---------------------------------------------------------------------------------------------------------------
// Fields and forms
// ---------------------------------------------------------------------------------------------------------------

export const Field = def('sparrow.field@1', (p) => {
  const label = () => (
    <label class="sp-field__label" for={p.for} id={p.for ? labelIdOf(p.for) : undefined}>
      {p.label}
      <Show when={p.required}>
        <span class="sp-field__required" aria-hidden="true">
          {' *'}
        </span>
      </Show>
    </label>
  );
  const notes = () => (
    <>
      <Show when={p.error}>
        <div class="sp-field__error" role="alert">
          {p.error}
        </div>
      </Show>
      <Show when={p.help && !p.error}>
        <div class="sp-field__help">{p.help}</div>
      </Show>
    </>
  );
  return (
    <Show
      when={p.inline}
      fallback={
        <div class={['sp-field', { 'sp-field--error': !!p.error }]} data-part="field" data-invalid={p.error ? '' : undefined}>
          {label()}
          {p.children}
          {notes()}
        </div>
      }
    >
      <div class={['sp-field sp-field--inline', { 'sp-field--error': !!p.error }]} data-part="field" data-inline="" data-invalid={p.error ? '' : undefined}>
        <div class="sp-field__control">{p.children}</div>
        <div class="sp-field__text">
          {label()}
          {notes()}
        </div>
      </div>
    </Show>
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

const choicesOf = (spec: FieldSpec): Choice[] => (spec.options ?? []).map((o) => ({ value: o.value, label: o.label }));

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
  number: (p: ControlProps<number | undefined>) => (
    <Show
      when={p.spec.slider}
      fallback={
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
      }
    >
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
    </Show>
  ),
  bytes: (p: ControlProps<number | undefined>) => {
    // The number is typed in the unit shown; switching the unit keeps the number and changes the size.
    const [unit, setUnit] = createSignal(untrack(() => unitOf(p.value)));
    const shown = () => (p.value === undefined ? undefined : +(p.value / BYTE_UNITS[unit()]![1]).toFixed(3));
    const set = (n: number | undefined, i = unit()) => p.onChange(n === undefined ? undefined : Math.round(n * BYTE_UNITS[i]![1]));
    return (
      <div class="sp-input-row">
        <NumberField id={p.id} value={shown()} onChange={(n) => set(n)} min={0} placeholder={p.spec.placeholder} readOnly={p.spec.readOnly} invalid={p.invalid} />
        <Segmented
          label="Unit"
          size="sm"
          value={BYTE_UNITS[unit()]![0]}
          options={BYTE_UNITS.map(([u]) => ({ value: u }))}
          readOnly={p.spec.readOnly}
          onChange={(u) => {
            const i = BYTE_UNITS.findIndex(([name]) => name === u);
            const n = shown();
            setUnit(i);
            if (n !== undefined) set(n, i);
          }}
        />
      </div>
    );
  },
  boolean: (p: ControlProps<boolean>) => <Switch id={p.id} checked={!!p.value} onChange={p.onChange} readOnly={p.spec.readOnly} />,
  enum: (p: ControlProps<string>) => (
    <Show
      when={p.spec.segmented}
      fallback={
        <Select
          labelledBy={labelIdOf(p.id)}
          value={p.value ?? ''}
          onChange={p.onChange}
          options={choicesOf(p.spec)}
          noneLabel={p.spec.required ? undefined : (p.spec.placeholder ?? 'None')}
          placeholder={p.spec.placeholder}
          readOnly={p.spec.readOnly}
          invalid={p.invalid}
        />
      }
    >
      <Segmented id={p.id} labelledBy={labelIdOf(p.id)} value={p.value} onChange={p.onChange} options={choicesOf(p.spec)} readOnly={p.spec.readOnly} />
    </Show>
  ),
  date: (p: ControlProps<string>) => (
    <DatePicker id={p.id} value={p.value || null} onChange={(v) => p.onChange(v ?? '')} placeholder={p.spec.placeholder} readOnly={p.spec.readOnly} invalid={p.invalid} />
  ),
  datetime: (p: ControlProps<Date | undefined>) => {
    // The time is kept while there is no day yet, so picking the day afterwards uses it.
    const [time, setTime] = createSignal<string | null>(untrack(() => timeOf(p.value)));
    const join = (day: string | null, t: string | null) => p.onChange(day ? new Date(`${day}T${t ?? '00:00'}`) : undefined);
    return (
      <div class="sp-input-row">
        <DatePicker id={p.id} value={dayOf(p.value)} onChange={(day) => join(day, time() ?? timeOf(p.value))} readOnly={p.spec.readOnly} invalid={p.invalid} />
        <TimeInput
          label="Time"
          value={timeOf(p.value) ?? time()}
          onChange={(t) => {
            setTime(t);
            if (dayOf(p.value)) join(dayOf(p.value), t);
          }}
          readOnly={p.spec.readOnly}
          invalid={p.invalid}
        />
      </div>
    );
  },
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
  ref: (p: ControlProps<string>) => (
    <Show
      when={p.spec.options?.length}
      fallback={<TextField id={p.id} value={p.value ?? ''} onChange={p.onChange} icon="link" mono placeholder={p.spec.placeholder ?? (p.spec.format ? `${p.spec.format} id` : undefined)} readOnly={p.spec.readOnly} invalid={p.invalid} />}
    >
      <Combobox id={p.id} value={p.value ?? ''} onChange={p.onChange} options={choicesOf(p.spec)} allowCustom placeholder={p.spec.placeholder} readOnly={p.spec.readOnly} invalid={p.invalid} />
    </Show>
  ),
  blob: (p: ControlProps<Uint8Array | undefined>) => {
    const [name, setName] = createSignal('');
    return (
      <div class="sp-input-row sp-blob" data-empty={p.value?.length ? undefined : ''}>
        <span class="sp-blob__text">
          <Show when={p.value} fallback={<span class="sp-faint">{p.spec.placeholder ?? 'No file'}</span>}>
            {(v) => (
              <>
                <Show when={name()}>
                  <span class="sp-blob__name">{name()}</span>
                </Show>
                <span class="sp-mono">{blobText(v())}</span>
              </>
            )}
          </Show>
        </span>
        <Show when={!p.spec.readOnly}>
          <FileInput
            value={[]}
            onValueChange={(files: File[]) => {
              const file = files[0];
              if (!file) return;
              setName(file.name);
              void file.arrayBuffer().then((b) => p.onChange(new Uint8Array(b)));
            }}
          >
            <FileInputTrigger class="sp-btn sp-btn--sm" id={p.id}>
              <Icon name="upload" size="sm" />
              {p.value ? 'Replace' : 'Choose file'}
            </FileInputTrigger>
          </FileInput>
          <Show when={p.value}>
            <IconButton
              icon="x"
              size="sm"
              label="Clear"
              onClick={() => {
                setName('');
                p.onChange(undefined);
              }}
            />
          </Show>
        </Show>
      </div>
    );
  },
  vector: (p: ControlProps<number[] | JsonText | undefined>) => {
    const [draft, setDraft] = createSignal<string | undefined>(undefined);
    const shown = () => draft() ?? (p.value instanceof JsonText ? p.value.text : Array.isArray(p.value) ? p.value.join(', ') : '');
    return (
      <TextField
        id={p.id}
        value={shown()}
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
  },
  json: (p: ControlProps<unknown>) => {
    const [draft, setDraft] = createSignal<string | undefined>(undefined);
    const shown = () => draft() ?? (p.value instanceof JsonText ? p.value.text : p.value === undefined ? '' : toJson(p.value, 2));
    return (
      <TextArea
        id={p.id}
        value={shown()}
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
  },
} satisfies Record<(typeof FIELD_KINDS)[number], Component<any>>;

/** The controls as parts, by kind. */
export const Controls: Record<string, Component<ControlProps>> = Object.fromEntries(
  FIELD_KINDS.map((k) => [k, def(`sparrow.field.${k}@1` as keyof KitParts, CONTROLS[k] as Component<any>)]),
);

/** The control for a spec's kind; a kind no part is registered for draws as json, or text for a string. */
export function Control(p: ControlProps): JSX.Element {
  const part = createMemo(() => {
    const name = `sparrow.field.${p.spec.kind}@1`;
    if (PART_NAME.test(name) && root.parts.has(name)) return root.parts.component<ControlProps>(name);
    return typeof p.value === 'string' ? Controls.text! : Controls.json!;
  });
  return <Dynamic component={part()} {...p} />;
}

export const Form = def('sparrow.form@1', (p) => {
  // Cells, not signals: two changes in one tick (a control setting two fields) must both land.
  const values = cell<Record<string, unknown>>(untrack(() => startValues(p.fields, p.value)));
  const value = () => values.get();
  const shownCell = cell<Record<string, string>>({});
  const shown = () => shownCell.get();
  const [error, setError] = createSignal<string>('');
  const [busy, setBusy] = createSignal(false);
  const base = createUniqueId();
  const problems = () => ({ ...(p.problems ?? {}), ...shown() });
  const change = (key: string, v: unknown) => {
    const next = { ...values.peek(), [key]: v };
    values.set(next);
    const { [key]: gone, ...rest } = shownCell.peek();
    if (gone) shownCell.set(rest);
    p.onChange?.(next);
  };
  const submit = async (ev: SubmitEvent) => {
    ev.preventDefault();
    if (busy() || !p.onSubmit) return;
    const v = values.peek();
    const found = validate(p.fields, v);
    shownCell.set(found);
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
    <form class="sp-form" data-part="form" data-busy={busy() ? '' : undefined} novalidate onSubmit={(ev) => void submit(ev)}>
      <For each={grouped(p.fields)}>
        {(g) => (
          <>
            <Show when={g.group}>
              <h4 class="sp-form__group">{g.group}</h4>
            </Show>
            <For each={fieldRuns(g.fields)}>
              {(run) => {
                const fields = () => (
                  <For each={run.fields}>
                    {(f: FieldSpec) => (
                      <Field inline={run.switches} label={titleOf(f)} help={f.help} error={problems()[f.key]} required={f.required} for={`${base}-${f.key}`}>
                        <Control id={`${base}-${f.key}`} spec={f} value={value()[f.key]} invalid={!!problems()[f.key]} onChange={(v) => change(f.key, v)} />
                      </Field>
                    )}
                  </For>
                );
                return run.switches ? <div class="sp-switches">{fields()}</div> : fields();
              }}
            </For>
          </>
        )}
      </For>
      <Show when={p.fields.length === 0}>
        <div class="sp-muted">{p.empty ?? 'It takes nothing.'}</div>
      </Show>
      <Show when={error()}>
        <Callout tone="danger">{error()}</Callout>
      </Show>
      <Show when={p.onSubmit || p.actions}>
        <div class="sp-form__actions">
          {p.actions}
          <Show when={p.onSubmit}>
            <Button type="submit" variant="primary" busy={busy()}>
              {p.submit ?? 'Save'}
            </Button>
          </Show>
        </div>
      </Show>
    </form>
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Dialogs and toasts
// ---------------------------------------------------------------------------------------------------------------

export const Dialog = def('sparrow.dialog@1', (p) => (
  <DialogRoot open={p.open} presentation={sheetOr('dialog')} onOpenChange={(next: boolean) => { if (!next) p.onClose(); }}>
    <DialogBackdrop class="sp-ui sp-scrim sp-scrim--center" />
    <DialogContent class={['sp-ui sp-dialog', `sp-dialog--${p.size ?? 'md'}`]} data-part="dialog" data-size={p.size ?? 'md'}>
      <div class="sp-dialog__head">
        <div class="sp-dialog__titles">
          <DialogTitle class="sp-dialog__title">{p.title}</DialogTitle>
          <Show when={p.description}>
            <DialogDescription class="sp-dialog__sub">{p.description}</DialogDescription>
          </Show>
        </div>
        <IconButton icon="x" label="Close" onClick={() => p.onClose()} />
      </div>
      <Show when={p.children}>
        <div class="sp-dialog__body">{p.children}</div>
      </Show>
      <Show when={p.footer}>
        <div class="sp-dialog__foot">{p.footer}</div>
      </Show>
    </DialogContent>
  </DialogRoot>
));

// A flow owns the window while it is open, as the sign-in does. Esc leaves it, unless something inside it (a select's
// list, say) took the key first.
function FlowFrame(p: FlowProps): JSX.Element {
  const at = createMemo(() => (p.steps ?? []).findIndex((s) => s.id === p.step));
  const titleId = createUniqueId();
  return (
    <div
      class="sp-ui sp-immersive sp-flow"
      data-part="flow"
      data-size={p.size ?? 'md'}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabindex="-1"
      ref={(el: HTMLElement) => queueMicrotask(() => { if (!el.contains(document.activeElement)) el.focus(); })}
      onKeyDown={(ev: KeyboardEvent) => {
        if (ev.key !== 'Escape' || ev.defaultPrevented || p.required) return;
        ev.preventDefault();
        p.onClose();
      }}
    >
      <div class="sp-flow__bar">
        <div class="sp-flow__start" />
        <div class="sp-flow__name" id={titleId}>
          {p.title}
        </div>
        <div class="sp-flow__end">
          <Show when={!p.required}>
            <Button variant="ghost" onClick={() => p.onClose()}>
              {p.closeLabel ?? 'Cancel'}
            </Button>
          </Show>
        </div>
      </div>
      <Show when={p.steps?.length}>
        <ol class="sp-flow__steps" aria-label="Steps">
          <For each={p.steps}>
            {(s, i) => (
              <li
                class={['sp-flow__step', i() < at() && 'sp-flow__step--done', i() === at() && 'sp-flow__step--here']}
                aria-current={i() === at() ? 'step' : undefined}
              >
                <span class="sp-flow__num">{i() < at() ? <Icon name="check" size="sm" /> : i() + 1}</span>
                <span class="sp-flow__label">{s.label}</span>
              </li>
            )}
          </For>
        </ol>
      </Show>
      <div class={['sp-flow__stage', p.size === 'full' && 'sp-flow__stage--full']}>
        <div class={['sp-flow__card', `sp-flow__card--${p.size ?? 'md'}`]}>
          <Show when={p.heading}>
            <h1 class="sp-flow__heading">{p.heading}</h1>
          </Show>
          <Show when={p.description}>
            <p class="sp-flow__text">{p.description}</p>
          </Show>
          {p.children}
          <Show when={p.footer || p.onBack}>
            <div class="sp-flow__foot">
              <div class="sp-flow__foot-inner">
                <Show when={p.onBack}>
                  <span class="sp-flow__back">
                    <Button icon="back" onClick={() => p.onBack?.()}>
                      Back
                    </Button>
                  </span>
                </Show>
                {p.footer}
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}

export const Flow = def('sparrow.flow@1', (p) => (
  <Show when={p.open}>
    <Portal>
      <FlowFrame {...p} />
    </Portal>
  </Show>
));

// An alert dialog waits for an answer: a click outside doesn't close it, and Escape or Cancel answers no.
export const Confirm = def('sparrow.confirm@1', (p) => (
  <AlertDialog open onOpenChange={(open: boolean, d: { returnValue?: string }) => { if (!open) p.onResult(d.returnValue === 'confirm'); }}>
    <AlertDialogBackdrop class="sp-ui sp-scrim sp-scrim--center" />
    <AlertDialogContent class="sp-ui sp-dialog sp-dialog--sm" data-part="confirm" data-size="sm">
      <div class="sp-dialog__head">
        <div class="sp-dialog__titles">
          <AlertDialogTitle class="sp-dialog__title">{p.title}</AlertDialogTitle>
        </div>
      </div>
      <Show when={p.body}>
        <div class="sp-dialog__body">
          <AlertDialogDescription class="sp-muted">{p.body}</AlertDialogDescription>
        </div>
      </Show>
      <div class="sp-dialog__foot">
        <AlertDialogClose class="sp-btn" value="cancel">Cancel</AlertDialogClose>
        <AlertDialogClose class={['sp-btn', p.danger ? 'sp-btn--danger' : 'sp-btn--primary']} value="confirm">
          {p.confirm ?? 'OK'}
        </AlertDialogClose>
      </div>
    </AlertDialogContent>
  </AlertDialog>
));

export const Prompt = def('sparrow.prompt@1', (p) => {
  let answered = false;
  const answer = (v: unknown) => {
    if (answered) return;
    answered = true;
    p.onResult(v);
  };
  return (
    <AlertDialog open onOpenChange={(open: boolean) => { if (!open) answer(undefined); }}>
      <AlertDialogBackdrop class="sp-ui sp-scrim sp-scrim--center" />
      <AlertDialogContent class="sp-ui sp-dialog sp-dialog--sm" data-part="prompt" data-size="sm">
        <div class="sp-dialog__head">
          <div class="sp-dialog__titles">
            <AlertDialogTitle class="sp-dialog__title">{p.title}</AlertDialogTitle>
            <Show when={p.body}>
              <AlertDialogDescription class="sp-dialog__sub">{p.body}</AlertDialogDescription>
            </Show>
          </div>
          <AlertDialogClose class="sp-icon-btn" aria-label="Cancel">
            <Icon name="x" />
          </AlertDialogClose>
        </div>
        <div class="sp-dialog__body">
          <Form
            fields={[{ ...p.field, required: p.field.required ?? true }]}
            value={{ [p.field.key]: untrack(() => p.value) }}
            submit={p.confirm ?? 'OK'}
            onSubmit={(v) => answer(v[p.field.key])}
          />
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
});

const TOAST_TYPE: Record<Tone, ToastType> = { neutral: 'default', info: 'info', ok: 'success', warn: 'warning', danger: 'error' };

/** How long a toast shows: 5 s, at least 8 s with an action, and 0 for until it's dismissed. */
export const toastDuration = (t: ToastOptions): number => (t.duration === 0 ? Infinity : Math.max(t.duration ?? 5000, t.action ? 8000 : 0));

// ui-sdk's toaster times, stacks, pauses and announces the toasts; `items` is the queue, and a toast that leaves it
// (timed out, closed, swiped, or dismissed by code) leaves both.
export const Toasts = def('sparrow.toasts@1', (p) => {
  const toaster = createToaster<JSX.Element>();
  const shown = new Set<number>();
  createEffect(
    () => [...p.items],
    (items: readonly Toast[]) => {
      const live = new Set(items.map((t) => t.id));
      for (const id of [...shown]) {
        if (live.has(id)) continue;
        shown.delete(id);
        toaster.dismiss(String(id));
      }
      for (const t of items) {
        if (shown.has(t.id)) continue;
        shown.add(t.id);
        toaster({
          id: String(t.id),
          title: t.title,
          description: t.description,
          type: TOAST_TYPE[t.tone ?? 'neutral'],
          duration: toastDuration(t),
          data: t.tone ?? 'neutral',
          action: t.action && { label: t.action.label, onAction: () => t.action!.run() },
          onDismiss: () => {
            if (!shown.delete(t.id)) return;
            p.dismiss(t.id);
          },
        });
      }
    },
  );
  onCleanup(() => toaster.dismiss());
  return (
    <ToastRegion toaster={toaster} class="sp-ui sp-toasts" data-part="toasts" aria-label="Notifications" side="bottom" align="end">
      {(t: ToastData<JSX.Element>) => (
        <ToastPart class="sp-toast" data-part="toast" data-tone={t.data as Tone}>
          <span class={['sp-dot', DOT[t.data as Tone]]} />
          <div class="sp-toast__text">
            <ToastTitle class="sp-toast__title" />
            <Show when={t.description}>
              <ToastDescription class="sp-toast__desc" />
            </Show>
          </div>
          <Show when={t.action}>
            <ToastAction class="sp-btn sp-btn--sm" />
          </Show>
          <ToastClose class="sp-icon-btn sp-icon-btn--sm" aria-label="Dismiss">
            <Icon name="x" size="sm" />
          </ToastClose>
        </ToastPart>
      )}
    </ToastRegion>
  );
});

/** Draws the queued toasts and the open confirm and prompt dialogs. Mount it once, where the shell draws. */
export function Outlet(): JSX.Element {
  const o = root.overlays;
  return (
    <>
      <Toasts items={o.toasts.get()} dismiss={(id) => o.dismiss(id)} />
      <For each={o.modals.get()}>
        {(m) =>
          m.kind === 'confirm' ? (
            <Confirm {...(m.options as KitParts['sparrow.confirm@1'])} onResult={(ok) => m.resolve(ok)} />
          ) : (
            <Prompt {...(m.options as KitParts['sparrow.prompt@1'])} onResult={(v) => m.resolve(v)} />
          )
        }
      </For>
    </>
  );
}

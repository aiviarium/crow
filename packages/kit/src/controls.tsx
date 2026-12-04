/// <reference lib="dom" />
// Text, number, switch, choice, tag, date and time controls on Base UI. The field kinds in kit.tsx are built from these.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import { Checkbox as CheckboxBase } from '@base-ui/react/checkbox';
import { Combobox as ComboboxBase } from '@base-ui/react/combobox';
import { Drawer } from '@base-ui/react/drawer';
import { Input } from '@base-ui/react/input';
import { NumberField as NumberFieldBase } from '@base-ui/react/number-field';
import { Popover as PopoverBase } from '@base-ui/react/popover';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup as RadioGroupBase } from '@base-ui/react/radio-group';
import { Slider as SliderBase } from '@base-ui/react/slider';
import { Switch as SwitchBase } from '@base-ui/react/switch';
import { cx } from './common.js';
import { tip, whenCut } from './tips.js';
import { def } from './def.js';
import { Icon } from './kit.js';
import { positionerStyle, usePhone } from './phone.js';
import { Kbd, hueOf } from './primitives.js';
import type { Choice } from './types.js';

const invalidAttr = (on: boolean | undefined) => (on ? true : undefined);
const labelOf = (c: Choice) => c.label ?? c.value;

/** The look of a text box around an input and what sits beside it. */
const box = (p: { invalid?: boolean; mono?: boolean }, extra?: string) =>
  cx('sp-input sp-input--group', extra, { 'sp-input--error': !!p.invalid, 'sp-mono': !!p.mono });

export const TextField = def('sparrow.text-field@1', (p) => (
  <div className={box(p)} data-part="text-field" data-invalid={p.invalid ? '' : undefined} data-disabled={p.disabled ? '' : undefined}>
    {p.icon ? <Icon name={p.icon} size="sm" /> : null}
    <Input
      id={p.id}
      className="sp-input__bare"
      type={p.type ?? 'text'}
      value={p.value ?? ''}
      placeholder={p.placeholder}
      maxLength={p.maxLength}
      readOnly={p.readOnly}
      disabled={p.disabled}
      autoComplete={p.autoComplete ?? 'off'}
      spellCheck={p.mono ? false : undefined}
      aria-label={p.label}
      aria-invalid={invalidAttr(p.invalid)}
      onValueChange={(v) => p.onChange(v)}
    />
    {p.suffix ? <span className="sp-input__suffix">{p.suffix}</span> : null}
    {p.clearable && !p.readOnly ? (
      <button
        type="button"
        className="sp-input__btn"
        aria-label={p.label ? `Clear ${p.label}` : 'Clear'}
        data-empty={!p.value ? '' : undefined}
        disabled={p.disabled}
        onClick={() => p.onChange('')}
      >
        <Icon name="x" size="sm" />
      </button>
    ) : null}
  </div>
));

export const SearchField = def('sparrow.search-field@1', (p) => (
  <div className={box({}, 'sp-search')} data-part="search-field" data-disabled={p.disabled ? '' : undefined}>
    <Icon name="search" size="sm" />
    <Input
      id={p.id}
      className="sp-input__bare"
      type="search"
      value={p.value ?? ''}
      placeholder={p.placeholder ?? 'Search'}
      disabled={p.disabled}
      autoComplete="off"
      aria-label={p.label ?? 'Search'}
      onValueChange={(v) => p.onChange(v)}
      onKeyDown={(ev) => {
        if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) p.onSubmit?.(ev.currentTarget.value);
      }}
    />
    {p.shortcut && !p.value ? <Kbd keys={p.shortcut} /> : null}
    <button
      type="button"
      className="sp-input__btn"
      aria-label="Clear search"
      data-empty={!p.value ? '' : undefined}
      disabled={p.disabled}
      onClick={() => p.onChange('')}
    >
      <Icon name="x" size="sm" />
    </button>
  </div>
));

export const TextArea = def('sparrow.text-area@1', (p) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !p.autoResize) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [p.value, p.autoResize]);
  return (
    <textarea
      ref={ref}
      id={p.id}
      className={cx('sp-input sp-input--area', { 'sp-input--error': !!p.invalid, 'sp-mono': !!p.mono })}
      data-part="text-area"
      data-auto-resize={p.autoResize ? '' : undefined}
      value={p.value ?? ''}
      rows={p.rows ?? 4}
      placeholder={p.placeholder}
      maxLength={p.maxLength}
      readOnly={p.readOnly}
      disabled={p.disabled}
      spellCheck={p.mono ? false : undefined}
      aria-label={p.label}
      aria-invalid={invalidAttr(p.invalid)}
      onChange={(ev) => p.onChange(ev.currentTarget.value)}
      onKeyDown={(ev) => {
        if (p.onSubmit && ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.nativeEvent.isComposing) {
          ev.preventDefault();
          p.onSubmit(ev.currentTarget.value);
        }
      }}
    />
  );
});

export const NumberField = def('sparrow.number-field@1', (p) => (
  <NumberFieldBase.Root
    id={p.id}
    value={p.value ?? null}
    min={p.min}
    max={p.max}
    step={p.step}
    readOnly={p.readOnly}
    disabled={p.disabled}
    format={{ maximumFractionDigits: 20, useGrouping: false }}
    onValueChange={(v) => p.onChange(v ?? undefined)}
  >
    <NumberFieldBase.Group className={box(p, 'sp-number')} data-part="number-field" data-invalid={p.invalid ? '' : undefined}>
      {p.stepper ? (
        <NumberFieldBase.Decrement className="sp-input__btn" aria-label="Decrease">
          <Icon name="minus" size="sm" />
        </NumberFieldBase.Decrement>
      ) : null}
      <NumberFieldBase.Input className="sp-input__bare" placeholder={p.placeholder} aria-label={p.label} aria-invalid={invalidAttr(p.invalid)} />
      {p.unit ? <span className="sp-input__suffix">{p.unit}</span> : null}
      {p.stepper ? (
        <NumberFieldBase.Increment className="sp-input__btn" aria-label="Increase">
          <Icon name="plus" size="sm" />
        </NumberFieldBase.Increment>
      ) : null}
    </NumberFieldBase.Group>
  </NumberFieldBase.Root>
));

export const PasswordInput = def('sparrow.password-input@1', (p) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className={box(p)} data-part="password-input" data-invalid={p.invalid ? '' : undefined} data-disabled={p.disabled ? '' : undefined}>
      <input
        id={p.id}
        className="sp-input__bare"
        type={visible ? 'text' : 'password'}
        value={p.value ?? ''}
        placeholder={p.placeholder}
        autoComplete={p.newPassword ? 'new-password' : 'current-password'}
        readOnly={p.readOnly}
        disabled={p.disabled}
        aria-label={p.label}
        aria-invalid={invalidAttr(p.invalid)}
        onChange={(ev) => p.onChange(ev.currentTarget.value)}
      />
      <button
        type="button"
        className="sp-input__btn"
        disabled={p.disabled}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onClick={() => setVisible((v) => !v)}
      >
        <Icon name={visible ? 'eye-off' : 'eye'} size="sm" />
      </button>
    </div>
  );
});

export const Switch = def('sparrow.switch@1', (p) => {
  const control = (
    <SwitchBase.Root
      id={p.id}
      className="sp-switch"
      data-part="switch"
      checked={!!p.checked}
      disabled={p.disabled}
      readOnly={p.readOnly}
      onCheckedChange={(on) => p.onChange(on)}
    >
      <SwitchBase.Thumb className="sp-switch__thumb" />
    </SwitchBase.Root>
  );
  return p.label ? (
    <label className="sp-choice" data-disabled={p.disabled ? '' : undefined}>
      {control}
      <span className="sp-choice__label">{p.label}</span>
    </label>
  ) : (
    control
  );
});

export const Checkbox = def('sparrow.checkbox@1', (p) => {
  const control = (
    <CheckboxBase.Root
      id={p.id}
      className="sp-checkbox"
      data-part="checkbox"
      checked={p.checked === true}
      indeterminate={p.checked === 'mixed'}
      disabled={p.disabled}
      aria-label={p.ariaLabel}
      onCheckedChange={(on) => p.onChange(on)}
    >
      <CheckboxBase.Indicator className="sp-checkbox__mark">
        <Icon name={p.checked === 'mixed' ? 'minus' : 'check'} size="sm" />
      </CheckboxBase.Indicator>
    </CheckboxBase.Root>
  );
  return p.label ? (
    <label className="sp-choice" data-disabled={p.disabled ? '' : undefined}>
      {control}
      <span className="sp-choice__label">{p.label}</span>
    </label>
  ) : (
    control
  );
});

export const RadioGroup = def('sparrow.radio-group@1', (p) => (
  <RadioGroupBase
    id={p.id}
    className="sp-radios"
    data-part="radio-group"
    data-orientation={p.orientation ?? 'vertical'}
    value={p.value ?? null}
    disabled={p.disabled}
    readOnly={p.readOnly}
    aria-label={p.label}
    aria-labelledby={p.labelledBy}
    onValueChange={(v) => {
      if (typeof v === 'string') p.onChange(v);
    }}
  >
    {p.options.map((o) => (
      <label key={o.value} className="sp-choice sp-choice--radio" data-disabled={o.disabled ? '' : undefined}>
        <Radio.Root value={o.value} disabled={o.disabled} className="sp-radio">
          <Radio.Indicator className="sp-radio__dot" />
        </Radio.Root>
        <span className="sp-choice__text">
          <span className="sp-choice__label">{labelOf(o)}</span>
          {o.help ? <span className="sp-choice__help">{o.help}</span> : null}
        </span>
      </label>
    ))}
  </RadioGroupBase>
));

export const Segmented = def('sparrow.segmented@1', (p) => {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const indRef = useRef<HTMLSpanElement | null>(null);

  const syncIndicator = () => {
    const group = groupRef.current;
    const ind = indRef.current;
    if (!group || !ind) return;
    const active = group.querySelector<HTMLElement>('[data-active]');
    if (!active) {
      ind.style.opacity = '0';
      return;
    }
    ind.style.opacity = '1';
    ind.style.setProperty('--segmented-control-indicator-left', `${active.offsetLeft}px`);
    ind.style.setProperty('--segmented-control-indicator-top', `${active.offsetTop}px`);
    ind.style.setProperty('--segmented-control-indicator-width', `${active.offsetWidth}px`);
    ind.style.setProperty('--segmented-control-indicator-height', `${active.offsetHeight}px`);
  };

  useLayoutEffect(syncIndicator, [p.value, p.options, p.size, p.fill]);

  useEffect(() => {
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncIndicator);
    ro.observe(group);
    return () => ro.disconnect();
  }, []);

  return (
    // One value of a few: a radio group (the arrow keys move and choose), drawn as a row of segments.
    <RadioGroupBase
      ref={groupRef}
      id={p.id}
      className="sp-segmented"
      data-part="segmented"
      data-size={p.size ?? 'md'}
      data-fill={p.fill ? '' : undefined}
      data-readonly={p.readOnly ? '' : undefined}
      value={p.value ?? null}
      disabled={p.disabled}
      readOnly={p.readOnly}
      aria-label={p.label}
      aria-labelledby={p.labelledBy}
      onValueChange={(v) => {
        if (p.readOnly) return;
        if (typeof v === 'string' && v !== p.value) p.onChange(v);
      }}
    >
      <span ref={indRef} className="sp-segmented__indicator" aria-hidden="true" />
      {p.options.map((o) => {
        const active = p.value === o.value;
        return (
          <Radio.Root
            key={o.value}
            value={o.value}
            disabled={o.disabled}
            nativeButton
            render={<button type="button" />}
            data-active={active ? '' : undefined}
            className="sp-segmented__item"
          >
            {o.icon ? <Icon name={o.icon} size="sm" /> : null}
            <span>{labelOf(o)}</span>
          </Radio.Root>
        );
      })}
    </RadioGroupBase>
  );
});

export const Slider = def('sparrow.slider@1', (p) => (
  <SliderBase.Root
    className="sp-slider"
    data-part="slider"
    data-readonly={p.readOnly ? '' : undefined}
    value={p.value ?? p.min ?? 0}
    min={p.min ?? 0}
    max={p.max ?? 100}
    step={p.step ?? 1}
    disabled={p.disabled}
    onValueChange={(v) => {
      if (p.readOnly) return;
      p.onChange(v);
    }}
  >
    <SliderBase.Control className="sp-slider__control">
      <SliderBase.Track className="sp-slider__track">
        <SliderBase.Indicator className="sp-slider__fill" />
        <SliderBase.Thumb
          id={p.id}
          className="sp-slider__thumb"
          aria-label={p.label}
          aria-labelledby={p.labelledBy}
          disabled={p.disabled || p.readOnly}
        />
      </SliderBase.Track>
    </SliderBase.Control>
    {p.showValue !== false ? (
      <span className="sp-slider__value">
        <SliderBase.Value />
        {p.unit ? ` ${p.unit}` : null}
      </span>
    ) : null}
  </SliderBase.Root>
));

/** A key that types a character: on a closed select it opens the list and starts its filter. */
const typesChar = (e: ReactKeyboardEvent) => e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;

export const Select = def('sparrow.select@1', (p) => {
  const isPhone = usePhone();
  const filterRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const items = [
    ...(p.noneLabel !== undefined ? [{ value: '', label: p.noneLabel, help: undefined, disabled: false }] : []),
    ...p.options.map((o) => ({ value: o.value, label: labelOf(o), help: o.help, disabled: !!o.disabled })),
  ];
  const values = items.map((o) => o.value);
  const find = (v: string) => items.find((o) => o.value === v);
  const value = p.value ? p.value : p.noneLabel !== undefined ? '' : null;
  const shown = value !== null ? find(value)?.label ?? value : undefined;
  return (
    <ComboboxBase.Root
      items={values}
      value={value}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery('');
      }}
      inputValue={query}
      onInputValueChange={setQuery}
      autoHighlight
      disabled={p.disabled || p.readOnly}
      itemToStringLabel={(v: string) => find(v)?.label ?? v}
      onValueChange={(v) => p.onChange(typeof v === 'string' ? v : '')}
    >
      <ComboboxBase.Trigger
        ref={triggerRef}
        id={p.id}
        className={cx('sp-input sp-select', { 'sp-input--error': !!p.invalid })}
        data-part="select"
        data-placeholder={shown === undefined ? '' : undefined}
        aria-label={p.labelledBy ? undefined : p.label}
        aria-labelledby={p.labelledBy}
        aria-invalid={invalidAttr(p.invalid)}
        onKeyDown={(e) => {
          if (open || !typesChar(e)) return;
          e.preventDefault();
          setQuery(e.key);
          setOpen(true);
        }}
      >
        <span className="sp-select__value">{shown ?? p.placeholder ?? 'Choose…'}</span>
        <Icon name="chevron-down" size="sm" />
      </ComboboxBase.Trigger>
      <ComboboxBase.Portal>
        {isPhone ? <ComboboxBase.Backdrop className="sp-ui sp-scrim" /> : null}
        <ComboboxBase.Positioner anchor={triggerRef} sideOffset={4} align="start" style={positionerStyle(isPhone)}>
          <ComboboxBase.Popup className="sp-ui sp-menu sp-select__list" data-presentation={isPhone ? 'sheet' : 'popover'} initialFocus={filterRef}>
            {/* Speed search: the filter holds focus from the start but shows only once something is typed. */}
            <div className="sp-select__search" data-empty={query ? undefined : ''}>
              <Icon name="search" size="sm" />
              <ComboboxBase.Input ref={filterRef} className="sp-select__filter" aria-label={p.label ? `Filter ${p.label}` : 'Filter'} />
            </div>
            <ComboboxBase.Empty className="sp-menu__empty">No matches</ComboboxBase.Empty>
            <ComboboxBase.List className="sp-select__items">
              {(v: string) => {
                const o = find(v);
                return (
                  <ComboboxBase.Item key={v} value={v} disabled={o?.disabled} className="sp-menu__item sp-select__item">
                    <span className="sp-choice__text">
                      <span className={v === '' ? 'sp-muted' : undefined}>{o?.label ?? v}</span>
                      {o?.help ? <span className="sp-choice__help">{o.help}</span> : null}
                    </span>
                    <ComboboxBase.ItemIndicator className="sp-select__check">
                      <Icon name="check" size="sm" />
                    </ComboboxBase.ItemIndicator>
                  </ComboboxBase.Item>
                );
              }}
            </ComboboxBase.List>
          </ComboboxBase.Popup>
        </ComboboxBase.Positioner>
      </ComboboxBase.Portal>
    </ComboboxBase.Root>
  );
});

export const Combobox = def('sparrow.combobox@1', (p) => {
  const isPhone = usePhone();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const sheetInputRef = useRef<HTMLInputElement | null>(null);
  const itemValues = useMemo(() => p.options.map((o) => o.value), [p.options]);
  const labelFor = (v: string) => {
    const o = p.options.find((c) => c.value === v);
    return o ? labelOf(o) : v;
  };
  return (
    <ComboboxBase.Root
      items={itemValues}
      value={p.value || null}
      autoHighlight
      disabled={p.disabled}
      readOnly={p.readOnly}
      itemToStringLabel={labelFor}
      onInputValueChange={(input, details) => {
        if (p.allowCustom && details.reason === 'input-change') p.onChange(input);
      }}
      onValueChange={(v) => p.onChange(v ?? '')}
    >
      <div ref={boxRef} className={box(p)} data-part="combobox" data-invalid={p.invalid ? '' : undefined}>
        {isPhone ? (
          // On a phone the field opens a sheet that holds the text entry; the field shows the choice.
          <>
            <ComboboxBase.Trigger
              id={p.id}
              nativeButton={false}
              className="sp-input__bare"
              aria-label={p.label}
              aria-invalid={invalidAttr(p.invalid)}
              render={<input readOnly value={p.value ? labelFor(p.value) : ''} placeholder={p.placeholder} />}
            />
            <Icon name="chevron-down" size="sm" />
          </>
        ) : (
          <>
            <ComboboxBase.Input id={p.id} className="sp-input__bare" placeholder={p.placeholder} aria-label={p.label} aria-invalid={invalidAttr(p.invalid)} />
            <ComboboxBase.Trigger className="sp-input__btn" aria-label="Show choices">
              <Icon name="chevron-down" size="sm" />
            </ComboboxBase.Trigger>
          </>
        )}
      </div>
      <ComboboxBase.Portal>
        {isPhone ? <ComboboxBase.Backdrop className="sp-ui sp-scrim" /> : null}
        <ComboboxBase.Positioner anchor={boxRef} align="start" sideOffset={4} style={positionerStyle(isPhone)}>
          <ComboboxBase.Popup
            className="sp-ui sp-menu sp-select__list"
            data-slot="combobox-content"
            data-presentation={isPhone ? 'sheet' : 'popover'}
            initialFocus={isPhone ? sheetInputRef : undefined}
          >
            {isPhone ? <ComboboxBase.Input ref={sheetInputRef} data-slot="combobox-input" placeholder={p.placeholder} aria-label={p.label} /> : null}
            <ComboboxBase.Empty className="sp-menu__empty">{p.empty ?? 'No matches'}</ComboboxBase.Empty>
            <ComboboxBase.List>
              {(v: string) => {
                const o = p.options.find((c) => c.value === v);
                return (
                  <ComboboxBase.Item key={v} value={v} disabled={o?.disabled} className="sp-menu__item sp-select__item">
                    <span>{o ? labelOf(o) : v}</span>
                    <ComboboxBase.ItemIndicator className="sp-select__check">
                      <Icon name="check" size="sm" />
                    </ComboboxBase.ItemIndicator>
                  </ComboboxBase.Item>
                );
              }}
            </ComboboxBase.List>
          </ComboboxBase.Popup>
        </ComboboxBase.Positioner>
      </ComboboxBase.Portal>
    </ComboboxBase.Root>
  );
});

export const TagInput = def('sparrow.tag-input@1', (p) => {
  const isPhone = usePhone();
  const chipsRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const tags = p.value ?? [];
  // The suggestions, and any tag already chosen that is not one of them, so its chip and check show.
  const options = useMemo(() => [...new Set([...(p.suggestions ?? []), ...tags])], [p.suggestions, tags]);
  const add = (text: string) => {
    const tag = text.trim();
    if (!tag || tags.includes(tag) || (p.max !== undefined && tags.length >= p.max)) return;
    p.onChange([...tags, tag]);
    setQuery('');
  };
  const trimmed = query.trim();
  const canCreate = p.create !== false && trimmed.length > 0 && !options.includes(trimmed) && (p.max === undefined || tags.length < p.max);
  const sheetInputRef = useRef<HTMLInputElement | null>(null);
  const onEntryKey = (ev: ReactKeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'Enter' && !ev.nativeEvent.isComposing && canCreate) {
      ev.preventDefault();
      add(trimmed);
    }
  };
  return (
    <ComboboxBase.Root
      multiple
      items={options}
      value={tags}
      autoHighlight
      disabled={p.disabled}
      readOnly={p.readOnly}
      inputValue={query}
      onInputValueChange={(q) => setQuery(q)}
      onValueChange={(v) => {
        const next = v.map((t) => t.trim()).filter(Boolean);
        p.onChange(p.max !== undefined ? next.slice(0, p.max) : next);
      }}
    >
      <ComboboxBase.Chips ref={chipsRef} className={box(p, 'sp-tags')} data-part="tag-input" data-invalid={p.invalid ? '' : undefined}>
        <ComboboxBase.Value>
          {(selected: string[]) => (
            <>
              {(selected ?? []).map((tag) => (
                <ComboboxBase.Chip key={tag} className="sp-chip" data-hue={hueOf(tag)}>
                  <span className="sp-chip__label">{tag}</span>
                  {!p.readOnly && !p.disabled ? (
                    <ComboboxBase.ChipRemove className="sp-chip__remove" aria-label={`Remove ${tag}`}>
                      <Icon name="x" size="sm" />
                    </ComboboxBase.ChipRemove>
                  ) : null}
                </ComboboxBase.Chip>
              ))}
              {isPhone ? (
                // On a phone the field opens a sheet that holds the text entry.
                <ComboboxBase.Trigger
                  id={p.id}
                  nativeButton={false}
                  className="sp-input__bare"
                  aria-label={p.label}
                  aria-invalid={invalidAttr(p.invalid)}
                  render={<input readOnly value="" placeholder={tags.length ? '' : (p.placeholder ?? 'Add a tag')} />}
                />
              ) : (
                <ComboboxBase.Input
                  id={p.id}
                  className="sp-input__bare"
                  placeholder={tags.length ? '' : (p.placeholder ?? 'Add a tag')}
                  aria-label={p.label}
                  aria-invalid={invalidAttr(p.invalid)}
                  onKeyDown={onEntryKey}
                />
              )}
            </>
          )}
        </ComboboxBase.Value>
      </ComboboxBase.Chips>
      <ComboboxBase.Portal>
        {isPhone ? <ComboboxBase.Backdrop className="sp-ui sp-scrim" /> : null}
        <ComboboxBase.Positioner anchor={chipsRef} align="start" sideOffset={4} style={positionerStyle(isPhone)}>
          <ComboboxBase.Popup
            className="sp-ui sp-menu sp-select__list"
            data-slot="combobox-content"
            data-presentation={isPhone ? 'sheet' : 'popover'}
            initialFocus={isPhone ? sheetInputRef : undefined}
          >
            {isPhone ? (
              <ComboboxBase.Input ref={sheetInputRef} data-slot="combobox-input" placeholder={p.placeholder ?? 'Add a tag'} aria-label={p.label} onKeyDown={onEntryKey} />
            ) : null}
            <ComboboxBase.List>
              {(tag: string) => (
                <ComboboxBase.Item key={tag} value={tag} className="sp-menu__item sp-select__item">
                  <span>{tag}</span>
                  <ComboboxBase.ItemIndicator className="sp-select__check">
                    <Icon name="check" size="sm" />
                  </ComboboxBase.ItemIndicator>
                </ComboboxBase.Item>
              )}
            </ComboboxBase.List>
            {canCreate ? (
              <button
                type="button"
                className="sp-menu__item"
                style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left' }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => add(trimmed)}
              >
                <Icon name="plus" size="sm" />
                <span>Add “{trimmed}”</span>
              </button>
            ) : null}
          </ComboboxBase.Popup>
        </ComboboxBase.Positioner>
      </ComboboxBase.Portal>
    </ComboboxBase.Root>
  );
});

// ---------- calendar & time helpers ----------

const pad2 = (n: number) => String(n).padStart(2, '0');

function parseIsoDate(raw: string | null | undefined): { year: number; month: number; day: number } | undefined {
  if (!raw) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined;
  return { year, month, day };
}

const isoOf = (y: number, m: number, d: number) => `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;

function todayIso(): string {
  const now = new Date();
  return isoOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

interface CalendarDayCell {
  iso: string;
  day: number;
  outside: boolean;
  today: boolean;
  selected: boolean;
  disabled: boolean;
  label: string;
}

function buildWeeks(year: number, month: number, selectedIso: string | null, min?: string, max?: string): CalendarDayCell[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startOffset = first.getUTCDay();
  const start = new Date(Date.UTC(year, month - 1, 1 - startOffset));
  const today = todayIso();
  const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' });
  const weeks: CalendarDayCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: CalendarDayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + w * 7 + d));
      const cy = cur.getUTCFullYear();
      const cm = cur.getUTCMonth() + 1;
      const cd = cur.getUTCDate();
      const iso = isoOf(cy, cm, cd);
      row.push({
        iso,
        day: cd,
        outside: cm !== month,
        today: iso === today,
        selected: iso === selectedIso,
        disabled: (!!min && iso < min) || (!!max && iso > max),
        label: fmt.format(cur),
      });
    }
    weeks.push(row);
  }
  return weeks;
}

export const DatePicker = def('sparrow.date-picker@1', (p) => {
  const isPhone = usePhone();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const parsed = parseIsoDate(p.value);
  const now = new Date();
  const [view, setView] = useState<{ year: number; month: number }>(() =>
    parsed ? { year: parsed.year, month: parsed.month } : { year: now.getFullYear(), month: now.getMonth() + 1 },
  );

  useEffect(() => {
    if (open && parsed) setView({ year: parsed.year, month: parsed.month });
  }, [open, parsed?.year, parsed?.month]);

  const stepMonth = (delta: number) =>
    setView((v) => {
      const d = new Date(Date.UTC(v.year, v.month - 1 + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
    });

  const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(view.year, view.month - 1, 1)),
  );
  const weeks = buildWeeks(view.year, view.month, p.value, p.min, p.max);

  const calendar = (
    <>
      <div className="sp-calendar__head">
        <button type="button" className="sp-icon-btn" aria-label="Previous month" onClick={() => stepMonth(-1)}>
          <Icon name="chevron-left" size="sm" />
        </button>
        <span className="sp-calendar__title" aria-live="polite">
          {monthTitle}
        </span>
        <button type="button" className="sp-icon-btn" aria-label="Next month" onClick={() => stepMonth(1)}>
          <Icon name="chevron-right" size="sm" />
        </button>
      </div>
      <table className="sp-calendar__grid" role="grid" aria-label={monthTitle}>
        <thead>
          <tr>
            {WEEKDAYS.map((w) => (
              <th key={w} scope="col" className="sp-calendar__weekday">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, wi) => (
            <tr key={wi}>
              {week.map((cell) => (
                <td key={cell.iso}>
                  <button
                    type="button"
                    className="sp-calendar__day"
                    disabled={cell.disabled}
                    data-today={cell.today ? '' : undefined}
                    data-selected={cell.selected ? '' : undefined}
                    data-outside-month={cell.outside ? '' : undefined}
                    data-disabled={cell.disabled ? '' : undefined}
                    aria-label={cell.label}
                    aria-pressed={cell.selected}
                    onClick={() => {
                      setDraft(undefined);
                      p.onChange(cell.iso);
                      setOpen(false);
                    }}
                  >
                    {cell.day}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const input = (
    <input
      id={p.id}
      className="sp-input__bare"
      type="text"
      value={draft ?? (p.value ?? '')}
      placeholder={p.placeholder ?? 'YYYY-MM-DD'}
      readOnly={p.readOnly}
      disabled={p.disabled}
      aria-label={p.label}
      aria-invalid={invalidAttr(p.invalid)}
      onChange={(ev) => {
        const raw = ev.currentTarget.value;
        setDraft(raw);
        if (raw.trim() === '') {
          p.onChange(null);
          return;
        }
        const ok = parseIsoDate(raw);
        if (ok) {
          const iso = isoOf(ok.year, ok.month, ok.day);
          if ((!p.min || iso >= p.min) && (!p.max || iso <= p.max)) p.onChange(iso);
        }
      }}
      onBlur={() => setDraft(undefined)}
    />
  );

  if (isPhone) {
    return (
      <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="down">
        <div className={box(p, 'sp-date')} data-part="date-picker" data-invalid={p.invalid ? '' : undefined}>
          {input}
          <Drawer.Trigger className="sp-input__btn" aria-label="Choose a date" disabled={p.disabled || p.readOnly}>
            <Icon name="calendar" size="sm" />
          </Drawer.Trigger>
        </div>
        <Drawer.Portal>
          <Drawer.Backdrop className="sp-ui sp-scrim" />
          <Drawer.Viewport>
            <Drawer.Popup className="sp-ui sp-calendar" data-presentation="sheet">
              <Drawer.Content>{calendar}</Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <PopoverBase.Root open={open} onOpenChange={setOpen}>
      <div className={box(p, 'sp-date')} data-part="date-picker" data-invalid={p.invalid ? '' : undefined}>
        {input}
        <PopoverBase.Trigger className="sp-input__btn" aria-label="Choose a date" disabled={p.disabled || p.readOnly}>
          <Icon name="calendar" size="sm" />
        </PopoverBase.Trigger>
      </div>
      <PopoverBase.Portal>
        <PopoverBase.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8}>
          <PopoverBase.Popup className="sp-ui sp-pop sp-calendar">{calendar}</PopoverBase.Popup>
        </PopoverBase.Positioner>
      </PopoverBase.Portal>
    </PopoverBase.Root>
  );
});

// ---------- colour ----------

/** A colour as hue (0 to 360), saturation and value (0 to 1). */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

/** "#8f8ffa" or "8F8FFA" as a lowercase "#rrggbb"; undefined when it isn't one (three-digit forms are widened). */
export function normalHex(raw: string): string | undefined {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim());
  if (!m) return undefined;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  return `#${h.toLowerCase()}`;
}

export function hexToHsv(hex: string): Hsv {
  const n = Number.parseInt((normalHex(hex) ?? '#0').slice(1), 16) || 0;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The square of saturation (across) and brightness (up) for one hue: dragged, or moved with the arrow keys. */
function ColorArea(p: { hsv: Hsv; onChange: (hsv: Hsv) => void }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    p.onChange({ h: p.hsv.h, s: clamp01((e.clientX - r.left) / r.width), v: clamp01(1 - (e.clientY - r.top) / r.height) });
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a two-way slider has no element of its own
    <div
      ref={ref}
      className="sp-colorpick__area"
      role="slider"
      tabIndex={0}
      aria-label="Saturation and brightness"
      aria-valuenow={Math.round(p.hsv.s * 100)}
      aria-valuetext={`Saturation ${Math.round(p.hsv.s * 100)}%, brightness ${Math.round(p.hsv.v * 100)}%`}
      // The hue, fully saturated, under the white and black washes; it is a colour the person chose, not a token.
      // lint-tokens-ignore-next-line
      style={{ backgroundColor: `hsl(${p.hsv.h} 100% 50%)` }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        at(e);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) at(e);
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.01;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
        if (!d) return;
        e.preventDefault();
        p.onChange({ h: p.hsv.h, s: clamp01(p.hsv.s + d[0]!), v: clamp01(p.hsv.v + d[1]!) });
      }}
    >
      <span className="sp-colorpick__thumb" style={{ left: `${p.hsv.s * 100}%`, top: `${(1 - p.hsv.v) * 100}%` }} />
    </div>
  );
}

/** A colour: a swatch and its hex code that open a picker of hue, saturation and brightness, a hex field and presets. */
export const ColorField = def('sparrow.color-field@1', (p) => {
  const isPhone = usePhone();
  const [open, setOpen] = useState(false);
  const hex = normalHex(p.value) ?? '';
  // The picker keeps its own hue, so a grey or black doesn't lose the hue it was dragged from.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(hex));
  const [draft, setDraft] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (hex && hsvToHex(hsv) !== hex) setHsv(hexToHsv(hex));
    // biome-ignore lint/correctness/useExhaustiveDependencies: follows the value from outside only
  }, [hex]);
  const set = (next: Hsv) => {
    setHsv(next);
    setDraft(undefined);
    p.onChange(hsvToHex(next));
  };
  const picker = (
    <div className="sp-colorpick">
      <ColorArea hsv={hsv} onChange={set} />
      <SliderBase.Root className="sp-colorpick__hue-slider" value={hsv.h} min={0} max={360} step={1} onValueChange={(h) => set({ ...hsv, h: h as number })}>
        <SliderBase.Control className="sp-slider__control">
          <SliderBase.Track className="sp-colorpick__hue">
            <SliderBase.Thumb className="sp-colorpick__hue-thumb" aria-label="Hue" />
          </SliderBase.Track>
        </SliderBase.Control>
      </SliderBase.Root>
      <div className="sp-colorpick__row">
        <span className="sp-colorpick__swatch" style={{ background: hsvToHex(hsv) }} />
        <input
          className="sp-input sp-mono sp-colorpick__hex"
          aria-label="Hex code"
          spellCheck={false}
          value={draft ?? hsvToHex(hsv)}
          onChange={(e) => {
            setDraft(e.currentTarget.value);
            const h = normalHex(e.currentTarget.value);
            if (h) {
              setHsv(hexToHsv(h));
              p.onChange(h);
            }
          }}
          onBlur={() => setDraft(undefined)}
        />
      </div>
      {p.presets?.length ? (
        <div className="sp-colorpick__presets" role="group" aria-label="Presets">
          {p.presets.map((c) => (
            <button
              key={c}
              type="button"
              className="sp-colorpick__preset"
              aria-label={c}
              aria-pressed={normalHex(c) === hex}
              style={{ background: c }}
              onClick={() => {
                const h = normalHex(c);
                if (h) set(hexToHsv(h));
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
  const trigger = (
    <>
      <span className="sp-color__swatch" style={hex ? { background: hex } : undefined} data-empty={hex ? undefined : ''} />
      <span className="sp-color__hex">{hex ? hex.toUpperCase() : (p.placeholder ?? 'None')}</span>
    </>
  );
  const triggerProps = {
    id: p.id,
    className: cx('sp-input sp-color', { 'sp-input--error': !!p.invalid }),
    'data-part': 'color-field',
    'aria-label': p.label,
    disabled: p.disabled || p.readOnly,
  };
  if (isPhone) {
    return (
      <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="down">
        <Drawer.Trigger {...triggerProps}>{trigger}</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Backdrop className="sp-ui sp-scrim" />
          <Drawer.Viewport>
            <Drawer.Popup className="sp-ui sp-pop sp-colorpick-pop" data-presentation="sheet">
              <Drawer.Content>{picker}</Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <PopoverBase.Root open={open} onOpenChange={setOpen}>
      <PopoverBase.Trigger {...triggerProps}>{trigger}</PopoverBase.Trigger>
      <PopoverBase.Portal>
        <PopoverBase.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={8}>
          <PopoverBase.Popup className="sp-ui sp-pop sp-colorpick-pop">{picker}</PopoverBase.Popup>
        </PopoverBase.Positioner>
      </PopoverBase.Portal>
    </PopoverBase.Root>
  );
});

function parseTime(raw: string | null | undefined): [number | null, number | null, number | null] {
  if (!raw) return [null, null, null];
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!m) return [null, null, null];
  const h = Number(m[1]);
  const min = Number(m[2]);
  const s = m[3] !== undefined ? Number(m[3]) : null;
  if (h > 23 || min > 59 || (s !== null && s > 59)) return [null, null, null];
  return [h, min, s];
}

export const TimeInput = def('sparrow.time-input@1', (p) => {
  const [h, m, s] = parseTime(p.value);
  const segRefs = useRef<(HTMLInputElement | null)[]>([]);
  const typedRef = useRef('');

  const commit = (nh: number | null, nm: number | null, ns: number | null) => {
    if (nh === null && nm === null && (!p.seconds || ns === null)) {
      p.onChange(null);
      return;
    }
    const hh = pad2(nh ?? 0);
    const mm = pad2(nm ?? 0);
    p.onChange(p.seconds ? `${hh}:${mm}:${pad2(ns ?? 0)}` : `${hh}:${mm}`);
  };

  const parts: { key: 'hour' | 'minute' | 'second'; label: string; max: number; val: number | null }[] = [
    { key: 'hour', label: 'Hour', max: 23, val: h },
    { key: 'minute', label: 'Minute', max: 59, val: m },
    ...(p.seconds ? [{ key: 'second' as const, label: 'Second', max: 59, val: s }] : []),
  ];

  const updateAt = (idx: number, next: number | null) => {
    const vals: [number | null, number | null, number | null] = [h, m, s];
    vals[idx] = next;
    commit(vals[0], vals[1], vals[2]);
  };

  const onSegKeyDown = (idx: number, max: number, cur: number | null, ev: ReactKeyboardEvent<HTMLInputElement>) => {
    if (p.disabled || p.readOnly) return;
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      typedRef.current = '';
      segRefs.current[Math.max(0, idx - 1)]?.focus();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      typedRef.current = '';
      segRefs.current[Math.min(parts.length - 1, idx + 1)]?.focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      typedRef.current = '';
      updateAt(idx, cur === null ? 0 : (cur + 1) % (max + 1));
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      typedRef.current = '';
      updateAt(idx, cur === null ? max : (cur + max) % (max + 1));
    } else if (ev.key === 'Backspace' || ev.key === 'Delete') {
      ev.preventDefault();
      typedRef.current = '';
      updateAt(idx, null);
    } else if (/^\d$/.test(ev.key)) {
      ev.preventDefault();
      const combined = typedRef.current + ev.key;
      const n = Number(combined);
      if (combined.length === 1) {
        updateAt(idx, n);
        if (n * 10 > max) {
          typedRef.current = '';
          segRefs.current[Math.min(parts.length - 1, idx + 1)]?.focus();
        } else {
          typedRef.current = combined;
        }
      } else {
        typedRef.current = '';
        updateAt(idx, n <= max ? n : Number(ev.key));
        segRefs.current[Math.min(parts.length - 1, idx + 1)]?.focus();
      }
    } else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
    }
  };

  return (
    <div
      id={p.id}
      role="group"
      className={cx('sp-input sp-time', { 'sp-input--error': !!p.invalid })}
      data-part="time-input"
      data-disabled={p.disabled ? '' : undefined}
      data-readonly={p.readOnly ? '' : undefined}
      aria-label={p.label}
      aria-labelledby={p.labelledBy}
      aria-invalid={invalidAttr(p.invalid)}
    >
      {parts.map((part, idx) => (
        <span key={part.key} style={{ display: 'contents' }}>
          {idx > 0 ? (
            <span data-slot="time-input-segment" data-type="literal" aria-hidden="true">
              :
            </span>
          ) : null}
          <input
            ref={(el) => {
              segRefs.current[idx] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            role="spinbutton"
            disabled={p.disabled}
            readOnly={p.readOnly}
            data-slot="time-input-segment"
            data-type={part.key}
            aria-label={part.label}
            aria-valuemin={0}
            aria-valuemax={part.max}
            aria-valuenow={part.val ?? undefined}
            aria-valuetext={part.val !== null ? pad2(part.val) : 'empty'}
            value={part.val !== null ? pad2(part.val) : ''}
            placeholder="--"
            onChange={() => {}}
            onFocus={(ev) => {
              typedRef.current = '';
              ev.currentTarget.select();
            }}
            onKeyDown={(ev) => onSegKeyDown(idx, part.max, part.val, ev)}
          />
        </span>
      ))}
    </div>
  );
});

export const InlineField = def('sparrow.inline-field@1', (p) => {
  // What was typed since the field took focus; until then, and after a commit or Escape, the saved value shows.
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const typedRef = useRef<string | undefined>(undefined);
  const editingRef = useRef(false);
  const commit = () => {
    if (!editingRef.current) return;
    editingRef.current = false;
    const text = typedRef.current;
    typedRef.current = undefined;
    setTyped(undefined);
    if (text !== undefined && text !== p.value) p.onCommit(text);
  };
  const shown = typed ?? p.value;
  const cutTip = useMemo(() => tip(whenCut()), []);
  return (
    <input
      data-part="inline-field"
      className="sp-inline-field"
      data-variant={p.variant ?? 'text'}
      aria-label={p.label}
      placeholder={p.placeholder}
      readOnly={p.readOnly}
      value={shown}
      ref={cutTip}
      spellCheck={p.variant === 'mono' ? false : undefined}
      onFocus={() => {
        editingRef.current = true;
      }}
      onChange={(ev) => {
        const v = ev.currentTarget.value;
        typedRef.current = v;
        setTyped(v);
      }}
      onBlur={commit}
      onKeyDown={(ev) => {
        const el = ev.currentTarget;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          editingRef.current = false;
          typedRef.current = undefined;
          el.value = p.value;
          setTyped(undefined);
          el.blur();
        } else if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) {
          ev.preventDefault();
          el.blur();
        }
      }}
    />
  );
});

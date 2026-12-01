/// <reference lib="dom" />
// Controls (spec/ui.md section 3): text, numbers, switches, choices, tags, dates and times. Each is a ui-sdk
// control with Sparrow's look; ui-sdk owns the behaviour, the keyboard and the ARIA. The field kinds (kit.tsx)
// are built from these.

import { For, Show, createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Checkbox as CheckboxRoot, CheckboxIndicator } from '@ui-sdk/solid/checkbox';
import {
  Combobox as ComboboxRoot,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@ui-sdk/solid/combobox';
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker as DatePickerRoot,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
} from '@ui-sdk/solid/date-picker';
import { Input, InputClear, InputGroup } from '@ui-sdk/solid/input';
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from '@ui-sdk/solid/number-input';
import { PasswordInput as PasswordRoot, PasswordInputControl, PasswordInputToggle } from '@ui-sdk/solid/password-input';
import { Radio, RadioGroup as RadioGroupRoot, RadioIndicator } from '@ui-sdk/solid/radio';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/solid/segmented-control';
import { SelectContent, SelectItem, SelectItemIndicator, SelectLabel, Select as SelectRoot, SelectTrigger, SelectValue } from '@ui-sdk/solid/select';
import { Slider as SliderRoot, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from '@ui-sdk/solid/slider';
import { Switch as SwitchRoot, SwitchThumb } from '@ui-sdk/solid/switch';
import { Textarea } from '@ui-sdk/solid/textarea';
import { TimeInput as TimeInputRoot } from '@ui-sdk/solid/time-input';
import { def } from './def.js';
import { Icon } from './kit.js';
import { sheetOr } from './phone.js';
import { Kbd, hueOf } from './primitives.js';
import type { Choice } from './types.js';

const invalidAttr = (on: boolean | undefined) => (on ? 'true' : undefined);
const labelOf = (c: Choice) => c.label ?? c.value;

/** The look of a text box around an input and what sits beside it. */
const box = (p: { invalid?: boolean; mono?: boolean }, extra?: string) => [
  'sp-input sp-input--group',
  extra,
  { 'sp-input--error': !!p.invalid, 'sp-mono': !!p.mono },
];

export const TextField = def('sparrow.text-field@1', (p) => (
  <InputGroup class={box(p)} data-part="text-field" data-invalid={p.invalid ? '' : undefined}>
    <Show when={p.icon}>{(name) => <Icon name={name()} size="sm" />}</Show>
    <Input
      id={p.id}
      class="sp-input__bare"
      type={p.type ?? 'text'}
      value={p.value ?? ''}
      placeholder={p.placeholder}
      maxlength={p.maxLength}
      readonly={p.readOnly}
      disabled={p.disabled}
      autocomplete={p.autoComplete ?? 'off'}
      spellcheck={p.mono ? false : undefined}
      aria-label={p.label}
      aria-invalid={invalidAttr(p.invalid)}
      onValueChange={(v: string) => p.onChange(v)}
    />
    <Show when={p.suffix}>
      <span class="sp-input__suffix">{p.suffix}</span>
    </Show>
    <Show when={p.clearable && !p.readOnly}>
      <InputClear class="sp-input__btn" aria-label={p.label ? `Clear ${p.label}` : 'Clear'}>
        <Icon name="x" size="sm" />
      </InputClear>
    </Show>
  </InputGroup>
));

export const SearchField = def('sparrow.search-field@1', (p) => (
  <InputGroup class={box({}, 'sp-search')} data-part="search-field">
    <Icon name="search" size="sm" />
    <Input
      id={p.id}
      class="sp-input__bare"
      type="search"
      value={p.value ?? ''}
      placeholder={p.placeholder ?? 'Search'}
      disabled={p.disabled}
      autocomplete="off"
      aria-label={p.label ?? 'Search'}
      onValueChange={(v: string) => p.onChange(v)}
      onKeyDown={(ev: KeyboardEvent) => {
        if (ev.key === 'Enter' && !ev.isComposing) p.onSubmit?.((ev.currentTarget as HTMLInputElement).value);
      }}
    />
    <Show when={p.shortcut && !p.value}>
      <Kbd keys={p.shortcut} />
    </Show>
    <InputClear class="sp-input__btn" aria-label="Clear search">
      <Icon name="x" size="sm" />
    </InputClear>
  </InputGroup>
));

export const TextArea = def('sparrow.text-area@1', (p) => (
  <Textarea
    id={p.id}
    class={['sp-input sp-input--area', { 'sp-input--error': !!p.invalid, 'sp-mono': !!p.mono }]}
    data-part="text-area"
    value={p.value ?? ''}
    rows={p.rows ?? 4}
    autoResize={p.autoResize}
    placeholder={p.placeholder}
    maxlength={p.maxLength}
    readonly={p.readOnly}
    disabled={p.disabled}
    spellcheck={p.mono ? false : undefined}
    aria-label={p.label}
    aria-invalid={invalidAttr(p.invalid)}
    submitShortcut="mod+enter"
    onSubmit={p.onSubmit ? (v: string) => p.onSubmit?.(v) : undefined}
    onValueChange={(v: string) => p.onChange(v)}
  />
));

export const NumberField = def('sparrow.number-field@1', (p) => (
  <NumberInput
    value={p.value ?? null}
    min={p.min}
    max={p.max}
    step={p.step}
    readOnly={p.readOnly}
    disabled={p.disabled}
    format={{ maximumFractionDigits: 20, useGrouping: false }}
    onValueChange={(v: number | null) => p.onChange(v ?? undefined)}
  >
    <NumberInputGroup class={box(p, 'sp-number')} data-part="number-field" data-invalid={p.invalid ? '' : undefined}>
      <Show when={p.stepper}>
        <NumberInputDecrement class="sp-input__btn" aria-label="Decrease">
          <Icon name="minus" size="sm" />
        </NumberInputDecrement>
      </Show>
      <NumberInputControl id={p.id} class="sp-input__bare" placeholder={p.placeholder} aria-label={p.label} aria-invalid={invalidAttr(p.invalid)} />
      <Show when={p.unit}>
        <span class="sp-input__suffix">{p.unit}</span>
      </Show>
      <Show when={p.stepper}>
        <NumberInputIncrement class="sp-input__btn" aria-label="Increase">
          <Icon name="plus" size="sm" />
        </NumberInputIncrement>
      </Show>
    </NumberInputGroup>
  </NumberInput>
));

export const PasswordInput = def('sparrow.password-input@1', (p) => (
  <PasswordRoot
    class={box(p)}
    data-part="password-input"
    value={p.value ?? ''}
    autoComplete={p.newPassword ? 'new-password' : 'current-password'}
    readOnly={p.readOnly}
    disabled={p.disabled}
    onValueChange={(v: string) => p.onChange(v)}
  >
    <PasswordInputControl id={p.id} class="sp-input__bare" placeholder={p.placeholder} aria-label={p.label} aria-invalid={invalidAttr(p.invalid)} />
    <PasswordInputToggle class="sp-input__btn" aria-label="Show password">
      {(state: { visible: boolean }) => <Icon name={state.visible ? 'eye-off' : 'eye'} size="sm" />}
    </PasswordInputToggle>
  </PasswordRoot>
));

export const Switch = def('sparrow.switch@1', (p) => {
  const control = () => (
    <SwitchRoot
      id={p.id}
      class="sp-switch"
      data-part="switch"
      checked={!!p.checked}
      disabled={p.disabled}
      readOnly={p.readOnly}
      onCheckedChange={(on: boolean) => p.onChange(on)}
    >
      <SwitchThumb class="sp-switch__thumb" />
    </SwitchRoot>
  );
  return (
    <Show when={p.label} fallback={control()}>
      <label class="sp-choice">
        {control()}
        <span class="sp-choice__label">{p.label}</span>
      </label>
    </Show>
  );
});

export const Checkbox = def('sparrow.checkbox@1', (p) => {
  const control = () => (
    <CheckboxRoot
      id={p.id}
      class="sp-checkbox"
      data-part="checkbox"
      checked={p.checked === 'mixed' ? 'indeterminate' : !!p.checked}
      disabled={p.disabled}
      aria-label={p.ariaLabel}
      onCheckedChange={(on: boolean | 'indeterminate') => p.onChange(on === true)}
    >
      <CheckboxIndicator class="sp-checkbox__mark">
        <Icon name={p.checked === 'mixed' ? 'minus' : 'check'} size="sm" />
      </CheckboxIndicator>
    </CheckboxRoot>
  );
  return (
    <Show when={p.label} fallback={control()}>
      <label class="sp-choice">
        {control()}
        <span class="sp-choice__label">{p.label}</span>
      </label>
    </Show>
  );
});

export const RadioGroup = def('sparrow.radio-group@1', (p) => (
  <RadioGroupRoot
    id={p.id}
    class="sp-radios"
    data-part="radio-group"
    data-orientation={p.orientation ?? 'vertical'}
    value={p.value ?? null}
    disabled={p.disabled}
    readOnly={p.readOnly}
    aria-label={p.label}
    aria-labelledby={p.labelledBy}
    onValueChange={(v: string | null) => v !== null && p.onChange(v)}
  >
    <For each={p.options}>
      {(o) => (
        <label class="sp-choice sp-choice--radio" data-disabled={o.disabled ? '' : undefined}>
          <Radio value={o.value} disabled={o.disabled} class="sp-radio">
            <RadioIndicator class="sp-radio__dot" />
          </Radio>
          <span class="sp-choice__text">
            <span class="sp-choice__label">{labelOf(o)}</span>
            <Show when={o.help}>
              <span class="sp-choice__help">{o.help}</span>
            </Show>
          </span>
        </label>
      )}
    </For>
  </RadioGroupRoot>
));

export const Segmented = def('sparrow.segmented@1', (p) => (
  <SegmentedControl
    id={p.id}
    class="sp-segmented"
    data-part="segmented"
    data-size={p.size ?? 'md'}
    data-fill={p.fill ? '' : undefined}
    value={p.value ?? null}
    disabled={p.disabled}
    readOnly={p.readOnly}
    aria-label={p.label}
    aria-labelledby={p.labelledBy}
    onValueChange={(v: string | null) => v !== null && p.onChange(v)}
  >
    <SegmentedControlIndicator class="sp-segmented__indicator" />
    <For each={p.options}>
      {(o) => (
        <SegmentedControlItem value={o.value} disabled={o.disabled} class="sp-segmented__item">
          <Show when={o.icon}>{(name) => <Icon name={name()} size="sm" />}</Show>
          <span>{labelOf(o)}</span>
        </SegmentedControlItem>
      )}
    </For>
  </SegmentedControl>
));

export const Slider = def('sparrow.slider@1', (p) => (
  <SliderRoot
    class="sp-slider"
    data-part="slider"
    value={p.value ?? p.min ?? 0}
    min={p.min ?? 0}
    max={p.max ?? 100}
    step={p.step ?? 1}
    disabled={p.disabled}
    readOnly={p.readOnly}
    onValueChange={(v: number | number[]) => p.onChange(Array.isArray(v) ? v[0]! : v)}
  >
    <SliderControl class="sp-slider__control">
      <SliderTrack class="sp-slider__track">
        <SliderIndicator class="sp-slider__fill" />
        <SliderThumb id={p.id} class="sp-slider__thumb" aria-label={p.label} aria-labelledby={p.labelledBy} />
      </SliderTrack>
    </SliderControl>
    <Show when={p.showValue !== false}>
      <span class="sp-slider__value">
        <SliderValue />
        <Show when={p.unit}>{` ${p.unit}`}</Show>
      </span>
    </Show>
  </SliderRoot>
));

export const Select = def('sparrow.select@1', (p) => {
  const items = () => [...(p.noneLabel !== undefined ? [{ value: '', label: p.noneLabel }] : []), ...p.options.map((o) => ({ value: o.value, label: labelOf(o) }))];
  return (
    <SelectRoot
      items={items()}
      presentation={sheetOr('popover')}
      value={p.value || ''}
      placeholder={p.placeholder ?? 'Choose…'}
      disabled={p.disabled || p.readOnly}
      onValueChange={(v: string | null) => p.onChange(v ?? '')}
    >
      {/* ui-sdk names the trigger from its own label and sets its id, so a label elsewhere is pointed at. */}
      <Show when={p.label && !p.labelledBy}>
        <SelectLabel class="sp-sr-only">{p.label}</SelectLabel>
      </Show>
      <SelectTrigger
        class={['sp-input sp-select', { 'sp-input--error': !!p.invalid }]}
        data-part="select"
        aria-labelledby={p.labelledBy}
        aria-invalid={invalidAttr(p.invalid)}
      >
        <SelectValue class="sp-select__value" />
        <Icon name="chevron-down" size="sm" />
      </SelectTrigger>
      <SelectContent class="sp-ui sp-menu sp-select__list" sideOffset={4}>
        <For each={items()}>
          {(o) => (
            <SelectItem value={o.value} label={o.label} class="sp-menu__item sp-select__item">
              <span class={{ 'sp-muted': o.value === '' }}>{o.label}</span>
              <SelectItemIndicator class="sp-select__check">
                <Icon name="check" size="sm" />
              </SelectItemIndicator>
            </SelectItem>
          )}
        </For>
      </SelectContent>
    </SelectRoot>
  );
});

/** The list part of a combobox: the choices with a check on the chosen ones. */
const ChoiceItems = (p: { options: Choice[] }): JSX.Element => (
  <For each={p.options}>
    {(o) => (
      <ComboboxItem value={o.value} label={labelOf(o)} disabled={o.disabled} class="sp-menu__item sp-select__item">
        <span>{labelOf(o)}</span>
        <ComboboxItemIndicator class="sp-select__check">
          <Icon name="check" size="sm" />
        </ComboboxItemIndicator>
      </ComboboxItem>
    )}
  </For>
);

export const Combobox = def('sparrow.combobox@1', (p) => (
  <ComboboxRoot
    value={p.value || null}
    allowCustomValue={p.allowCustom}
    autoHighlight
    presentation={sheetOr('popover')}
    disabled={p.disabled}
    readOnly={p.readOnly}
    itemToLabel={(v: string) => {
      const o = p.options.find((c) => c.value === v);
      return o ? labelOf(o) : v;
    }}
    onValueChange={(v: string | null) => p.onChange(v ?? '')}
  >
    <div class={box(p)} data-part="combobox" data-invalid={p.invalid ? '' : undefined}>
      <ComboboxInput id={p.id} class="sp-input__bare" placeholder={p.placeholder} aria-label={p.label} aria-invalid={invalidAttr(p.invalid)} />
      <ComboboxTrigger class="sp-input__btn" aria-label="Show choices">
        <Icon name="chevron-down" size="sm" />
      </ComboboxTrigger>
    </div>
    <ComboboxContent class="sp-ui sp-menu sp-select__list" sideOffset={4}>
      <ComboboxEmpty class="sp-menu__empty">{p.empty ?? 'No matches'}</ComboboxEmpty>
      <ComboboxList>
        <ChoiceItems options={p.options} />
      </ComboboxList>
    </ComboboxContent>
  </ComboboxRoot>
));

export const TagInput = def('sparrow.tag-input@1', (p) => {
  const tags = () => p.value ?? [];
  // The suggestions, and any tag already chosen that is not one of them, so its chip and check show.
  const options = () => [...new Set([...(p.suggestions ?? []), ...tags()])].map((value) => ({ value }));
  const add = (text: string) => {
    const tag = text.trim();
    if (tag && !tags().includes(tag)) p.onChange([...tags(), tag]);
  };
  return (
    <ComboboxRoot
      multiple
      value={tags()}
      maxSelected={p.max}
      autoHighlight
      allowCustomValue={p.create !== false}
      presentation={sheetOr('popover')}
      disabled={p.disabled}
      readOnly={p.readOnly}
      onValueChange={(v: string[]) => p.onChange(v.map((t) => t.trim()).filter(Boolean))}
    >
      <ComboboxChips class={box(p, 'sp-tags')} data-part="tag-input" data-invalid={p.invalid ? '' : undefined}>
        <ComboboxValue>
          {(state: { value: unknown }) => (
            <For each={state.value as string[]}>
              {(tag) => (
                <ComboboxChip value={tag} class="sp-chip" data-hue={hueOf(tag)}>
                  <span class="sp-chip__label">{tag}</span>
                  <Show when={!p.readOnly && !p.disabled}>
                    <ComboboxChipRemove class="sp-chip__remove" aria-label={`Remove ${tag}`}>
                      <Icon name="x" size="sm" />
                    </ComboboxChipRemove>
                  </Show>
                </ComboboxChip>
              )}
            </For>
          )}
        </ComboboxValue>
        <ComboboxInput
          id={p.id}
          class="sp-input__bare"
          placeholder={tags().length ? '' : (p.placeholder ?? 'Add a tag')}
          aria-label={p.label}
          aria-invalid={invalidAttr(p.invalid)}
        />
      </ComboboxChips>
      <ComboboxContent class="sp-ui sp-menu sp-select__list" sideOffset={4}>
        <ComboboxList>
          <ChoiceItems options={options()} />
          <Show when={p.create !== false}>
            <ComboboxCreate class="sp-menu__item" minLength={1} onCreate={(query: string) => add(query)}>
              {(state: { query: string }) => (
                <>
                  <Icon name="plus" size="sm" />
                  <span>Add “{state.query.trim()}”</span>
                </>
              )}
            </ComboboxCreate>
          </Show>
        </ComboboxList>
      </ComboboxContent>
    </ComboboxRoot>
  );
});

export const DatePicker = def('sparrow.date-picker@1', (p) => (
  <DatePickerRoot
    value={p.value || null}
    min={p.min}
    max={p.max}
    readOnly={p.readOnly}
    disabled={p.disabled}
    presentation={sheetOr('popover')}
    onValueChange={(v: unknown) => p.onChange(typeof v === 'string' ? v : null)}
  >
    <div class={box(p, 'sp-date')} data-part="date-picker" data-invalid={p.invalid ? '' : undefined}>
      <DatePickerInput id={p.id} class="sp-input__bare" placeholder={p.placeholder} aria-label={p.label} aria-invalid={invalidAttr(p.invalid)} />
      <DatePickerTrigger class="sp-input__btn" aria-label="Choose a date">
        <Icon name="calendar" size="sm" />
      </DatePickerTrigger>
    </div>
    <DatePickerContent class="sp-ui sp-pop sp-calendar">
      <div class="sp-calendar__head">
        <CalendarPrevious class="sp-icon-btn" aria-label="Previous month">
          <Icon name="chevron-left" size="sm" />
        </CalendarPrevious>
        <CalendarHeading class="sp-calendar__title" />
        <CalendarNext class="sp-icon-btn" aria-label="Next month">
          <Icon name="chevron-right" size="sm" />
        </CalendarNext>
      </div>
      <CalendarGrid class="sp-calendar__grid">
        <CalendarWeekdays>{(index: number) => <CalendarWeekday index={index} class="sp-calendar__weekday" />}</CalendarWeekdays>
        <CalendarWeeks>{(cell: { date: string }) => <CalendarDay value={cell.date} class="sp-calendar__day" />}</CalendarWeeks>
      </CalendarGrid>
    </DatePickerContent>
  </DatePickerRoot>
));

export const TimeInput = def('sparrow.time-input@1', (p) => (
  <TimeInputRoot
    id={p.id}
    class={['sp-input sp-time', { 'sp-input--error': !!p.invalid }]}
    data-part="time-input"
    value={p.value || null}
    granularity={p.seconds ? 'second' : 'minute'}
    readOnly={p.readOnly}
    disabled={p.disabled}
    aria-label={p.label}
    aria-labelledby={p.labelledBy}
    aria-invalid={invalidAttr(p.invalid)}
    onValueChange={(v: string | null) => p.onChange(v)}
  />
));

export const InlineField = def('sparrow.inline-field@1', (p) => {
  // What was typed since the field took focus; until then, and after a commit or Escape, the saved value shows.
  const [typed, setTyped] = createSignal<string | undefined>(undefined);
  let editing = false;
  const commit = () => {
    if (!editing) return;
    editing = false;
    const text = typed();
    setTyped(undefined);
    if (text !== undefined && text !== p.value) p.onCommit(text);
  };
  return (
    <input
      data-part="inline-field"
      class="sp-inline-field"
      data-variant={p.variant ?? 'text'}
      aria-label={p.label}
      placeholder={p.placeholder}
      readonly={p.readOnly}
      value={typed() ?? p.value}
      title={(typed() ?? p.value) || undefined}
      spellcheck={p.variant === 'mono' ? false : undefined}
      onFocus={() => (editing = true)}
      onInput={(ev) => setTyped(ev.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(ev) => {
        const el = ev.currentTarget;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          editing = false;
          el.value = p.value;
          setTyped(undefined);
          el.blur();
        } else if (ev.key === 'Enter' && !ev.isComposing) {
          ev.preventDefault();
          el.blur();
        }
      }}
    />
  );
});

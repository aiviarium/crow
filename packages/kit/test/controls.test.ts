// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Checkbox,
  Controls,
  Field,
  InlineField,
  NumberField,
  PasswordInput,
  RadioGroup,
  Segmented,
  Select,
  Slider,
  Switch,
  TagInput,
  TextField,
  TimeInput,
  type FieldSpec,
} from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mountInto<P extends Record<string, any>>(C: ComponentType<P>, props: P): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => {
    root.render(createElement(C, props));
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    el.remove();
  });
  return el;
}

/** The accessible name from aria-labelledby, aria-label or a label pointing at the element. */
function nameOf(el: Element): string {
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const label = el.id ? document.querySelector(`label[for="${el.id}"]`) : el.closest('label');
  return label?.textContent?.trim() ?? '';
}

const setNativeValue = (input: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
};

const type = (input: HTMLInputElement, text: string) => {
  act(() => {
    setNativeValue(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const key = (el: Element, k: string) => {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
};

const click = (el: HTMLElement) => {
  act(() => {
    el.click();
  });
};

describe('controls', () => {
  it('hands a text field change back, names it and marks it invalid', () => {
    const onChange = vi.fn();
    const el = mountInto(TextField, { value: 'a', onChange, label: 'Name', invalid: true });
    const input = el.querySelector('input')!;
    expect(nameOf(input)).toBe('Name');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    type(input, 'ab');
    expect(onChange).toHaveBeenLastCalledWith('ab');
  });

  it('empties a number field to undefined', () => {
    const onChange = vi.fn();
    const el = mountInto(NumberField, { value: 3, onChange, label: 'Replicas', stepper: true });
    const input = el.querySelector('input')!;
    expect(input.value).toBe('3');
    type(input, '');
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    expect(Array.from(el.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Decrease', 'Increase']);
  });

  it('draws a switch as a named switch and toggles it', () => {
    const onChange = vi.fn();
    const el = mountInto(Switch, { checked: false, onChange, label: 'Start with the host' });
    const sw = el.querySelector('[role="switch"]')!;
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(nameOf(sw)).toBe('Start with the host');
    click(sw as HTMLElement);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('shows a half-checked checkbox as mixed', () => {
    const el = mountInto(Checkbox, { checked: 'mixed', onChange: () => {}, ariaLabel: 'Select all' });
    const box = el.querySelector('[role="checkbox"]')!;
    expect(box.getAttribute('aria-checked')).toBe('mixed');
    expect(nameOf(box)).toBe('Select all');
  });

  it('names a radio group and checks a radio', () => {
    const onChange = vi.fn();
    const el = mountInto(RadioGroup, {
      label: 'Size',
      value: 's',
      onChange,
      options: [{ value: 's', label: 'Small' }, { value: 'l', label: 'Large', help: 'Two GPUs' }],
    });
    const group = el.querySelector('[role="radiogroup"]')!;
    expect(nameOf(group)).toBe('Size');
    const radios = el.querySelectorAll<HTMLElement>('[role="radio"]');
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true');
    click(radios[1]!);
    expect(onChange).toHaveBeenCalledWith('l');
  });

  it('moves a segmented control with the arrow keys', async () => {
    const onChange = vi.fn();
    const el = mountInto(Segmented, { label: 'View', value: 'list', onChange, options: [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }] });
    expect(nameOf(el.querySelector('[data-part="segmented"]')!)).toBe('View');
    const checked = el.querySelector<HTMLElement>('[data-part="segmented"] [role="radio"][aria-checked="true"]')!;
    expect(checked.textContent).toBe('List');
    await act(async () => {
      checked.focus();
      await Promise.resolve();
    });
    await act(async () => {
      checked.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.activeElement?.textContent).toBe('Grid');
    click(document.activeElement as HTMLElement);
    expect(onChange).toHaveBeenCalledWith('grid');
  });

  it('names a slider thumb and reports its value', () => {
    const el = mountInto(Slider, { label: 'vCPUs', value: 4, min: 1, max: 16, onChange: () => {}, unit: 'cores' });
    const range = el.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(nameOf(range)).toBe('vCPUs');
    expect(range.value).toBe('4');
    expect(el.querySelector('.sp-slider__value')!.textContent).toContain('cores');
  });

  it('names a select trigger and shows the chosen label', () => {
    const el = mountInto(Select, { label: 'Image', value: 'b', onChange: () => {}, options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] });
    const trigger = el.querySelector('[data-part="select"]')!;
    expect(nameOf(trigger)).toBe('Image');
    expect(trigger.textContent).toContain('Beta');
  });

  it('lists an option\'s help under its label', async () => {
    const el = mountInto(Select, {
      label: 'Image',
      value: '',
      onChange: () => {},
      options: [
        { value: 'a', label: 'Alpha', help: 'The first one' },
        { value: 'b', label: 'Beta' },
      ],
    });
    click(el.querySelector<HTMLElement>('[data-part="select"]')!);
    await vi.waitFor(() => expect(document.querySelectorAll('[role="option"]').length).toBe(2));
    const [alpha, beta] = Array.from(document.querySelectorAll('[role="option"]'));
    expect(alpha!.querySelector('.sp-choice__help')?.textContent).toBe('The first one');
    expect(beta!.querySelector('.sp-choice__help')).toBeNull();
  });

  it('draws tags as chips with remove buttons named after them', () => {
    const onChange = vi.fn();
    const el = mountInto(TagInput, { label: 'Labels', value: ['ci', 'linux'], onChange });
    const chips = Array.from(el.querySelectorAll('.sp-chip'));
    expect(chips.map((c) => c.querySelector('.sp-chip__label')!.textContent)).toEqual(['ci', 'linux']);
    const remove = chips[1]!.querySelector<HTMLElement>('.sp-chip__remove')!;
    expect(nameOf(remove)).toBe('Remove linux');
    click(remove);
    expect(onChange).toHaveBeenLastCalledWith(['ci']);
  });

  it('draws read-only tags without remove buttons', () => {
    const el = mountInto(TagInput, { value: ['prod'], onChange: () => {}, readOnly: true });
    expect(el.querySelector('.sp-chip__remove')).toBeNull();
  });

  it('shows and hides a password', () => {
    const el = mountInto(PasswordInput, { value: 'hunter2', onChange: () => {}, label: 'Token' });
    const input = el.querySelector('input')!;
    expect(input.type).toBe('password');
    click(el.querySelector<HTMLElement>('button')!);
    expect(input.type).toBe('text');
  });

  it('names a time input from the label it points at', () => {
    const label = document.createElement('span');
    label.id = 'when-label';
    label.textContent = 'Backups at';
    document.body.appendChild(label);
    cleanups.push(() => label.remove());
    const el = mountInto(TimeInput, { value: '03:00', onChange: () => {}, labelledBy: 'when-label' });
    expect(nameOf(el.querySelector('[data-part="time-input"]')!)).toBe('Backups at');
  });

  it('commits an inline field on Enter and puts it back on Escape', () => {
    const onCommit = vi.fn();
    const el = mountInto(InlineField, { value: 'Old', onCommit, label: 'Title' });
    const input = el.querySelector('input')!;
    act(() => {
      input.focus();
    });
    type(input, 'New');
    key(input, 'Enter');
    act(() => {
      input.blur();
    });
    expect(onCommit).toHaveBeenCalledWith('New');
    onCommit.mockClear();
    act(() => {
      input.focus();
    });
    type(input, 'Scrap');
    key(input, 'Escape');
    act(() => {
      input.blur();
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('Old');
  });
});

describe('field kinds on the controls', () => {
  const inField = (spec: FieldSpec, value: unknown, onChange = vi.fn()) =>
    mountInto(Field, {
      label: spec.title ?? spec.key,
      for: `f-${spec.key}`,
      children: createElement(Controls[spec.kind]!, { id: `f-${spec.key}`, spec, value, onChange }),
    });

  it('draws a boolean as a switch named by its field', () => {
    const el = inField({ key: 'auto', kind: 'boolean', title: 'Start with the host' }, true);
    const sw = el.querySelector('[role="switch"]')!;
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(nameOf(sw)).toBe('Start with the host');
  });

  it('draws a segmented enum named by its field', () => {
    const el = inField({ key: 'size', kind: 'enum', title: 'Size', segmented: true, options: [{ value: 's' }, { value: 'm' }] }, 'm');
    expect(nameOf(el.querySelector('[data-part="segmented"]')!)).toBe('Size');
  });

  it('draws a slider number named by its field', () => {
    const el = inField({ key: 'cpu', kind: 'number', title: 'vCPUs', slider: true, min: 1, max: 8 }, 2);
    expect(nameOf(el.querySelector('input[type="range"]')!)).toBe('vCPUs');
  });

  it('names every kind of control by its field', () => {
    const kinds: FieldSpec[] = [
      { key: 'text', kind: 'text' },
      { key: 'secret', kind: 'secret' },
      { key: 'longtext', kind: 'longtext' },
      { key: 'number', kind: 'number' },
      { key: 'bytes', kind: 'bytes' },
      { key: 'enum', kind: 'enum', options: [{ value: 'a' }] },
      { key: 'date', kind: 'date' },
      { key: 'datetime', kind: 'datetime' },
      { key: 'tags', kind: 'tags' },
      { key: 'json', kind: 'json' },
    ];
    for (const spec of kinds) {
      const el = inField({ ...spec, title: `The ${spec.key}` }, undefined);
      const control = el.querySelector('input:not([type="hidden"]):not([aria-hidden="true"]), textarea, button, [role="combobox"]')!;
      expect([spec.key, nameOf(control)]).toEqual([spec.key, `The ${spec.key}`]);
    }
  });

  it('draws tags as chips and secrets as a password input', () => {
    expect(inField({ key: 'tags', kind: 'tags' }, ['a', 'b']).querySelectorAll('.sp-chip').length).toBe(2);
    expect(inField({ key: 'token', kind: 'secret' }, '').querySelector<HTMLInputElement>('input')!.type).toBe('password');
  });
});

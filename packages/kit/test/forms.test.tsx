// @vitest-environment happy-dom
// Forms (kit/forms.tsx), the newer field kinds and fields from annotations (kit/fields.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { T, type Facet } from '@aiviarium/sparrow';
import {
  Form,
  RowEditor,
  SchemaForm,
  SettingRow,
  Value,
  blobText,
  cell,
  currencyText,
  fieldsFor,
  grouped,
  parseVector,
  problemsAt,
  startValues,
  structValue,
  useCell,
  validate,
  withChoices,
  JsonText,
  type FieldSpec,
} from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const root = createRoot(el);
  const Host = () => view();
  act(() => {
    root.render(<Host />);
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    el.remove();
  });
  return el;
}

const part = (c: unknown, props: Record<string, unknown>) => () => createElement(c as ComponentType<any>, props);

const facet: Facet = {
  id: 16,
  name: 'acme.machines',
  version: '1.0.0',
  implements: null,
  retired: [],
  services: [],
  annotations: {},
  sigils: [],
  types: [
    {
      kind: 'struct',
      id: 64,
      name: 'Spec',
      flags: 0,
      annotations: {},
      fields: [
        { tag: 0, name: 'name', type: T.string, flags: 0, annotations: {} },
        { tag: 1, name: 'image', type: T.string, flags: 0, annotations: { 'ui.choices': ['debian', 'alpine'], 'ui.default': 'debian' } },
        { tag: 2, name: 'cores', type: T.uint, flags: 0, annotations: { 'ui.group': 'Size', 'ui.default': 2 } },
        { tag: 3, name: 'seed', type: [2, T.bytes], flags: 1, annotations: {} },
        { tag: 4, name: 'embedding', type: [2, [0, T.float32]], flags: 1, annotations: {} },
        { tag: 5, name: 'token', type: [2, T.string], flags: 1, annotations: { 'kit.ui.secret': true, 'kit.ui.group': 'Access' } },
        { tag: 6, name: 'on', type: T.bool, flags: 0, annotations: {} },
      ],
    },
  ],
};

describe('fields from annotations', () => {
  it('reads groups, defaults and choices, bytes as blob, float lists as vector, and a prefix as ui.*', () => {
    const fields = fieldsFor(facet, 'Spec', { prefix: 'kit.ui.' });
    const by = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(by.image).toMatchObject({ kind: 'enum', options: [{ value: 'debian' }, { value: 'alpine' }], default: 'debian' });
    expect(by.cores).toMatchObject({ group: 'Size', default: 2 });
    expect(by.seed!.kind).toBe('blob');
    expect(by.embedding!.kind).toBe('vector');
    expect(by.token).toMatchObject({ kind: 'secret', group: 'Access' });
    expect(fieldsFor(facet, 'Spec').find((f) => f.key === 'token')!.kind).toBe('text');
  });

  it('starts at defaults, groups ungrouped first, and gives back a struct value', () => {
    const fields = fieldsFor(facet, 'Spec', { prefix: 'kit.ui.' });
    expect(startValues(fields, { cores: 8 })).toEqual({ image: 'debian', cores: 8 });
    expect(grouped(fields).map((g) => g.group)).toEqual([undefined, 'Size', 'Access']);
    expect(structValue(fields, { name: '', image: 'alpine', token: '' })).toEqual({ name: '', image: 'alpine', on: false });
    expect(withChoices(fields, { name: ['a', 'b'] }).find((f) => f.key === 'name')).toMatchObject({ kind: 'enum', options: [{ value: 'a' }, { value: 'b' }] });
    expect(problemsAt([{ path: ['spec', 'name'], message: 'Taken.' }, { path: ['other'], message: 'Nope.' }], ['spec'])).toEqual({ byField: { name: 'Taken.' }, other: ['Nope.'] });
  });

  it('checks blob sizes, vector lengths and vector text', () => {
    const fields: FieldSpec[] = [
      { key: 'b', kind: 'blob', maxLength: 2 },
      { key: 'v', kind: 'vector', maxLength: 3 },
      { key: 'w', kind: 'vector' },
    ];
    expect(validate(fields, { b: new Uint8Array(3), v: [1, 2], w: new JsonText('1, x', 'Numbers.') })).toEqual({ b: 'At most 2 bytes.', v: '3 numbers.', w: 'Numbers.' });
    expect(parseVector('[0.5, -1 2]')).toEqual([0.5, -1, 2]);
    expect(parseVector('1, x')).toBeUndefined();
  });

  it('shows the newer kinds as values', () => {
    expect(currencyText(12.5, 'EUR')).toMatch(/12[.,]50/);
    expect(currencyText(3, 'not a code')).toBe('3.00 not a code');
    expect(blobText(new Uint8Array([0xde, 0xad]))).toBe('2 B · 0xdead');
    const el = mount(() => (
      <>
        {part(Value, { spec: { key: 'v', kind: 'vector' }, value: [1, 2, 3] })()}
        {part(Value, { spec: { key: 'r', kind: 'ref', options: [{ value: 'p1', label: 'Infra' }] }, value: 'p1' })()}
      </>
    ));
    expect(el.textContent).toContain('[3] 1, 2, 3');
    expect(el.textContent).toContain('Infra');
  });
});

describe('forms', () => {
  it('draws group headings, starts at defaults, and has no button without onSubmit', () => {
    const el = mount(
      part(Form, {
        fields: [
          { key: 'name', kind: 'text' },
          { key: 'cores', kind: 'number', group: 'Size', default: 2 },
        ],
      }),
    );
    expect(Array.from(el.querySelectorAll('.sp-form__group')).map((h) => h.textContent)).toEqual(['Size']);
    expect(el.querySelector<HTMLInputElement>('input[inputmode], input[type="text"][id$="-cores"], [id$="-cores"]')).toBeTruthy();
    expect(el.querySelector('button[type="submit"]')).toBeNull();
  });

  it('draws a schema form and hands back the struct value', () => {
    const onChange = vi.fn();
    const el = mount(part(SchemaForm, { facet, type: 'Spec', prefix: 'kit.ui.', onChange, onSubmit: () => {} }));
    expect(el.querySelectorAll('[data-part="field"]').length).toBe(7);
    const name = el.querySelector<HTMLInputElement>('input[id$="-name"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'build-01');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'build-01', image: 'debian', cores: 2, on: false }));
    expect(el.querySelector('button[type="submit"]')).toBeTruthy();
  });

  it('adds, edits and removes rows, naming each cell and showing problems', () => {
    const rows = cell<Record<string, unknown>[]>([{ name: 'A', value: '1' }]);
    const el = mount(() => (
      <RowEditor
        label="Environment"
        add="Add variable"
        columns={[
          { key: 'name', kind: 'text' },
          { key: 'value', kind: 'text', default: 'x' },
        ]}
        value={useCell(rows)}
        onChange={(next) => rows.set(next)}
        problems={{ '0.value': 'Too short.' }}
        max={2}
      />
    ));
    expect(el.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Environment');
    const input = el.querySelector<HTMLInputElement>('input[id$="-0-name"]')!;
    expect(el.querySelector(`label[for="${input.id}"]`)!.textContent).toBe('Name');
    expect(el.querySelector('.sp-field__error')!.textContent).toBe('Too short.');
    act(() => {
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Add variable'))!.click();
    });
    expect(rows.peek()).toEqual([{ name: 'A', value: '1' }, { value: 'x' }]);
    expect(Array.from(el.querySelectorAll('button')).some((b) => b.textContent?.includes('Add variable'))).toBe(false);
    act(() => {
      el.querySelector<HTMLButtonElement>('button[aria-label="Remove A"]')!.click();
    });
    expect(rows.peek()).toEqual([{ value: 'x' }]);
  });

  it('names a setting row control by its label', () => {
    const el = mount(part(SettingRow, { label: 'Autostart', description: 'On boot.', for: 'x1', children: <input id="x1" type="checkbox" /> }));
    expect(el.querySelector('label[for="x1"]')!.textContent).toBe('Autostart');
    expect(el.querySelector('.sp-setting-row__description')!.textContent).toBe('On boot.');
  });
});

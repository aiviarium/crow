// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { T, type Facet } from '@aiviarium/sparrow';
import { act, createElement, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import type { ModuleHost } from '@aiviarium/sparrow-client';
import {
  Actions,
  Button,
  Flow,
  Form,
  Outlet,
  Table,
  cell,
  createSteps,
  decodeLocation,
  encodeLocation,
  fieldsFor,
  keyedRows,
  moveKey,
  root,
  shellUi,
  splitActions,
  uiFor,
  useKeyedRows,
  validate,
  type Ui,
} from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const handles: Ui[] = [];
const cleanups: (() => void)[] = [];

function shell(): Ui {
  const h = shellUi('test-shell');
  handles.push(h);
  return h;
}

function moduleHost(id: string, facet: string, annotations: Record<string, unknown> = {}) {
  const disposers: (() => void)[] = [];
  const host = {
    module: { id, version: '1.0.0', facet, entry: {} },
    schema: { format: 1, name: 's', version: '1.0.0', facets: [], annotations },
    onDispose: (cb: () => void) => {
      disposers.push(cb);
      return () => {};
    },
  } as unknown as ModuleHost;
  const ui = uiFor(host);
  handles.push(ui);
  return { host, ui, dispose: () => disposers.forEach((d) => d()) };
}

function mountInto<P extends Record<string, any>>(C: ComponentType<P>, props: P): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const r = createRoot(el);
  act(() => {
    r.render(createElement(C, props));
  });
  cleanups.push(() => {
    act(() => {
      r.unmount();
    });
    el.remove();
  });
  return el;
}

const setNativeValue = (input: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
};

afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  handles.splice(0).forEach((h) => h.dispose());
  root.grants.clear();
  while (root.nav.canBack()) root.nav.back();
});

describe('parts', () => {
  it('draws the default, then an override, live, and the default again after undo', () => {
    const { ui } = moduleHost('acme.notes', 'acme.notes');
    const Card = ui.part<{ title: string }>('acme.notes.card@1', (p) => createElement('b', null, `default ${p.title}`));
    const el = mountInto(Card, { title: 'a' });
    expect(el.textContent).toBe('default a');

    let undo!: () => void;
    act(() => {
      undo = shell().override<{ title: string }>('acme.notes.card@1', (p, Next) => createElement('i', null, `shell ${p.title} / `, createElement(Next, p)));
    });
    expect(el.textContent).toBe('shell a / default a');

    act(() => {
      undo();
    });
    expect(el.textContent).toBe('default a');
  });

  it('puts the shell above modules whatever the order, and the latest module above earlier ones', () => {
    const s = shell();
    const a = moduleHost('acme', 'acme');
    s.override('acme.x@1', () => 'shell');
    a.ui.part('acme.x@1', () => 'default');
    a.ui.override('acme.x@1', () => 'module 1');
    a.ui.override('acme.x@1', () => 'module 2');
    expect(s.overrides().filter((l) => l.name === 'acme.x@1').map((l) => l.rank)).toEqual(['shell', 'module', 'module', 'default']);
    const el = mountInto(a.ui.part('acme.x@1'), {});
    expect(el.textContent).toBe('shell');
  });

  it('draws nothing for a name nobody registered, until someone does', () => {
    const { ui } = moduleHost('acme', 'acme');
    const Maybe = ui.part('other.widget@1');
    const el = mountInto(Maybe, {});
    expect(el.textContent).toBe('');
    expect(ui.has('other.widget@1')).toBe(false);
    const other = moduleHost('other', 'other');
    act(() => {
      other.ui.part('other.widget@1', () => 'here');
    });
    expect(ui.has('other.widget@1')).toBe(true);
    expect(el.textContent).toBe('here');
  });

  it('keeps modules to their namespace unless the shell grants more', () => {
    const { ui } = moduleHost('acme.notes', 'peer-1/acme.notes');
    expect(() => ui.part('acme.notes.card@1', () => 'ok')).not.toThrow();
    expect(() => ui.override('globex.card@1', () => 'no')).toThrow(/outside its namespace/);
    expect(() => ui.override('sparrow.button@1', () => 'no')).toThrow(/outside its namespace/);
    expect(() => ui.part('sparrow.button@1', () => 'no')).toThrow(/kit's/);
    expect(() => ui.part('acme.notes.Card', () => 'no')).toThrow(/not a part name/);
    shell().grant('acme.notes', ['globex.']);
    expect(() => ui.override('globex.card@1', () => 'yes')).not.toThrow();
  });

  it('removes what a module registered when the module is disposed', () => {
    const m = moduleHost('acme', 'acme');
    m.ui.part('acme.y@1', () => 'y');
    m.ui.node({ kind: 'page', id: 'acme.home', label: 'Home', render: () => 'home' });
    expect(root.parts.has('acme.y@1')).toBe(true);
    expect(root.contributions.nodes.get('acme.home')).toBeDefined();
    m.dispose();
    expect(root.parts.has('acme.y@1')).toBe(false);
    expect(root.contributions.nodes.get('acme.home')).toBeUndefined();
    expect(() => m.ui.part('acme.z@1', () => 'z')).toThrow(/disposed/);
  });

  it('gives shell rank to the module web.ui.shell names', () => {
    const { ui } = moduleHost('nocturne.shell', 'nocturne', { 'web.ui.shell': 'nocturne.shell' });
    expect(ui.rank).toBe('shell');
    expect(() => ui.override('sparrow.button@1', () => 'restyled')).not.toThrow();
    expect(moduleHost('acme', 'acme').ui.rank).toBe('module');
  });
});

describe('kit', () => {
  it('draws the fallback, and follows a shell override of a sparrow part', () => {
    const el = mountInto(Button, { children: 'Save', variant: 'primary' });
    const btn = el.querySelector('button')!;
    expect(btn.className).toContain('sp-btn--primary');
    expect(btn.textContent).toBe('Save');
    act(() => {
      shell().override('sparrow.button@1', (p) => createElement('button', { className: 'shell-btn' }, String(p.children)));
    });
    expect(el.querySelector('button')!.className).toBe('shell-btn');
  });

  it('names each part and its state in data attributes, for a theme to style', () => {
    const el = mountInto(Button, { children: 'Save', variant: 'danger', size: 'sm', busy: true });
    const btn = el.querySelector('[data-part="button"]')!;
    expect(btn.getAttribute('data-variant')).toBe('danger');
    expect(btn.getAttribute('data-size')).toBe('sm');
    expect(btn.hasAttribute('data-busy')).toBe(true);
    expect(btn.getAttribute('style')).toBeNull();

    const rows = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    const table = mountInto(Table, { rows, rowKey: (r: { id: string }) => r.id, columns: [{ key: 'name', title: 'Name' }], selected: ['b'], onSelect: () => {} });
    expect(table.querySelector('[data-part="table"]')).not.toBeNull();
    expect([...table.querySelectorAll('tr[data-selected]')].map((tr) => tr.getAttribute('data-key'))).toEqual(['b']);
  });

  it('draws a flow over the window, with its steps, back and Esc to leave', () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    mountInto(Flow, {
      open: true,
      title: 'Make a machine',
      heading: 'Name it',
      steps: [
        { id: 'kind', label: 'Kind' },
        { id: 'name', label: 'Name' },
        { id: 'review', label: 'Review' },
      ],
      step: 'name',
      onBack,
      onClose,
      children: 'the step',
    });
    const flow = document.body.querySelector<HTMLElement>('.sp-flow')!;
    expect(flow.getAttribute('role')).toBe('dialog');
    expect(flow.textContent).toContain('Make a machine');
    expect(flow.textContent).toContain('the step');
    const steps = Array.from(flow.querySelectorAll('.sp-flow__step'));
    expect(steps.map((s) => s.className.includes('sp-flow__step--done'))).toEqual([true, false, false]);
    expect(steps[1]!.getAttribute('aria-current')).toBe('step');
    const btn = (label: string) => Array.from(flow.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;
    btn('Back').click();
    expect(onBack).toHaveBeenCalledTimes(1);
    // Closing is an X named by closeLabel (default Cancel).
    flow.querySelector<HTMLButtonElement>('.sp-flow__end button[aria-label="Cancel"]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    // A key something inside took is left to it.
    const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    taken.preventDefault();
    flow.dispatchEvent(taken);
    expect(onClose).toHaveBeenCalledTimes(1);
    flow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('fills the window with a full flow', () => {
    mountInto(Flow, { open: true, title: 'Desktop', size: 'full', onClose: () => {}, children: 'the screen' });
    const flow = document.body.querySelector<HTMLElement>('.sp-flow')!;
    expect(flow.querySelector('.sp-flow__stage--full')).not.toBeNull();
    expect(flow.querySelector('.sp-flow__card--full')?.textContent).toContain('the screen');
  });

  it('lets a shell draw flows its own way', () => {
    shell().override('sparrow.flow@1', (p) => createElement('section', { className: 'shell-flow' }, String(p.title)));
    const el = mountInto(Flow, { open: true, title: 'Connect', onClose: () => {} });
    expect(el.querySelector('.shell-flow')?.textContent).toBe('Connect');
    expect(document.body.querySelector('.sp-flow')).toBeNull();
  });

  it('checks a form before submitting it and hands over the values', async () => {
    const onSubmit = vi.fn();
    const el = mountInto(Form, {
      fields: [
        { key: 'title', kind: 'text', required: true },
        { key: 'count', kind: 'number', min: 1, step: 1 },
      ],
      onSubmit,
    });
    const form = el.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Required.');

    const input = el.querySelector<HTMLInputElement>('input[type="text"]')!;
    const num = el.querySelector<HTMLInputElement>('input[inputmode]')!;
    act(() => {
      setNativeValue(input, 'Hello');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      setNativeValue(num, '3');
      num.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await Promise.resolve();
    });
    expect(onSubmit).toHaveBeenCalledWith({ title: 'Hello', count: 3 });
  });

  it('types a bytes field in a unit and hands over the byte count', async () => {
    const onSubmit = vi.fn();
    const el = mountInto(Form, { fields: [{ key: 'memory', kind: 'bytes' }], value: { memory: 2 * 2 ** 30 }, onSubmit });
    const num = el.querySelector<HTMLInputElement>('input[inputmode]')!;
    expect(num.value).toBe('2');
    expect(el.querySelector('[data-part="segmented"] [role="radio"][aria-checked="true"]')!.textContent).toBe('GiB');
    act(() => {
      setNativeValue(num, '512');
      num.dispatchEvent(new Event('input', { bubbles: true }));
      Array.from(el.querySelectorAll<HTMLButtonElement>('[data-part="segmented"] button')).find((b) => b.textContent === 'MiB')!.click();
    });
    await act(async () => {
      el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await Promise.resolve();
    });
    expect(onSubmit).toHaveBeenCalledWith({ memory: 512 * 2 ** 20 });
  });

  it('sorts a table by a column and redraws a row in place when it changes', () => {
    const list = keyedRows((r: { id: string; n: number }) => r.id, [
      { id: 'a', n: 2 },
      { id: 'b', n: 1 },
    ]);
    const LiveTable = () =>
      createElement(Table, {
        rows: useKeyedRows(list),
        rowKey: (r: { id: string }) => r.id,
        columns: [
          { key: 'id', title: 'Id' },
          { key: 'n', title: 'N', sortable: true },
        ],
      });
    const el = mountInto(LiveTable, {});
    const ids = () => Array.from(el.querySelectorAll('tbody tr')).map((tr) => tr.querySelector('td')!.textContent);
    expect(ids()).toEqual(['a', 'b']);
    act(() => {
      el.querySelector<HTMLButtonElement>('th[data-col="n"] .sp-table__sort')!.click();
    });
    expect(ids()).toEqual(['b', 'a']);
    const rowB = el.querySelector('tbody tr');
    act(() => {
      list.upsert({ id: 'b', n: 0 });
    });
    expect(el.querySelector('tbody tr')).toBe(rowB);
    expect(el.querySelector('tbody tr')!.textContent).toContain('0');
    act(() => {
      list.remove('a');
    });
    expect(ids()).toEqual(['b']);
  });

  it('reorders rows by keyboard and hides the handles while sorted', () => {
    expect(moveKey(['a', 'b', 'c'], 'a', 'c', true)).toEqual(['b', 'c', 'a']);
    expect(moveKey(['a', 'b', 'c'], 'c', 'a', false)).toEqual(['c', 'a', 'b']);
    const list = keyedRows((r: { id: string }) => r.id, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    const onReorder = vi.fn((keys: string[]) => list.reset(keys.map((id) => ({ id }))));
    const LiveTable = () =>
      createElement(Table, {
        rows: useKeyedRows(list),
        rowKey: (r: { id: string }) => r.id,
        columns: [{ key: 'id', title: 'Id', sortable: true }],
        onReorder,
      });
    const el = mountInto(LiveTable, {});
    const ids = () => Array.from(el.querySelectorAll('tbody tr')).map((tr) => tr.getAttribute('data-key'));
    const grip = (k: string) => el.querySelector<HTMLButtonElement>(`tr[data-key="${k}"] .sp-table__grip`)!;
    act(() => {
      grip('a').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'a', 'c']);
    expect(ids()).toEqual(['b', 'a', 'c']);
    act(() => {
      grip('b').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(onReorder).toHaveBeenCalledTimes(1);
    const sortBtn = el.querySelector<HTMLButtonElement>('.sp-table__sort')!;
    act(() => {
      sortBtn.click();
    });
    expect(el.querySelector('.sp-table__grip')).toBeNull();
    act(() => {
      sortBtn.click();
    });
    act(() => {
      sortBtn.click();
    });
    expect(ids()).toEqual(['b', 'a', 'c']);
    expect(el.querySelector('.sp-table__grip')).not.toBeNull();
  });

  it('asks through the outlet and resolves with the answer', async () => {
    const el = mountInto(Outlet, {});
    let asked!: Promise<boolean>;
    act(() => {
      asked = shell().confirm({ title: 'Delete it?', confirm: 'Delete', danger: true });
    });
    const del = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Delete');
    expect(del).toBeDefined();
    act(() => {
      del!.click();
    });
    await expect(asked).resolves.toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(el.ownerDocument.body.textContent).not.toContain('Delete it?');
  });

  it('queues toasts and dismisses them', async () => {
    mountInto(Outlet, {});
    const s = shell();
    let id!: number;
    act(() => {
      id = s.toast({ title: 'Saved', tone: 'ok', duration: 0 });
    });
    const toast = document.querySelector('[data-part="toast"]');
    expect(toast?.textContent).toContain('Saved');
    expect(toast?.getAttribute('data-type')).toBe('success');
    await act(async () => {
      s.dismiss(id);
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.querySelector('[data-part="toast"]')).toBeNull();
  });

  it('takes a toast out of the queue when its close button is pressed', async () => {
    mountInto(Outlet, {});
    const s = shell();
    act(() => {
      s.toast({ title: 'Copied', duration: 0 });
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-part="toast"] button[aria-label="Dismiss"]')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(root.overlays.toasts.peek().some((t) => t.title === 'Copied')).toBe(false);
  });

  it('answers a confirm with no on Escape', async () => {
    mountInto(Outlet, {});
    let asked!: Promise<boolean>;
    act(() => {
      asked = shell().confirm({ title: 'Stop it?' });
    });
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Stop it?');
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await expect(asked).resolves.toBe(false);
  });
});

describe('actions', () => {
  const a = (id: string, more: { primary?: boolean; danger?: boolean } = {}) => ({ id, label: id, run: vi.fn(), ...more });

  it('shows the marked or first safe actions as buttons and keeps danger in the menu', () => {
    const ids = (r: { buttons: { id: string }[]; menu: { id: string }[] }) => [r.buttons.map((x) => x.id), r.menu.map((x) => x.id)];
    expect(ids(splitActions([a('edit'), a('labels'), a('update'), a('remove', { danger: true })]))).toEqual([['edit'], ['labels', 'update', 'remove']]);
    expect(ids(splitActions([a('edit'), a('open', { primary: true }), a('copy', { primary: true }), a('more')]))).toEqual([['open', 'copy'], ['edit', 'more']]);
    expect(ids(splitActions([a('remove', { danger: true, primary: true }), a('edit')]))).toEqual([['edit'], ['remove']]);
    // A menu that would hold one safe action shows it as a button; one that holds only danger stays a menu.
    expect(ids(splitActions([a('edit'), a('copy')]))).toEqual([['edit', 'copy'], []]);
    expect(ids(splitActions([a('edit'), a('remove', { danger: true })]))).toEqual([['edit'], ['remove']]);
    expect(ids(splitActions([a('edit'), a('copy')], 1))).toEqual([['edit'], ['copy']]);
    // A submenu opens its items, so it stays in the menu, alone or not.
    const group = { id: 'demo', label: 'demo', items: [a('run')] };
    expect(ids(splitActions([a('close'), group]))).toEqual([['close'], ['demo']]);
  });

  it('draws the buttons and an overflow menu named after the record', () => {
    const items = [a('Rename', { primary: true }), a('Labels'), a('Update'), a('Remove', { danger: true })];
    const el = mountInto(Actions, { items, label: 'atelier actions' });
    const buttons = Array.from(el.querySelectorAll('.sp-acts > button:not([data-part="menu"])'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Rename']);
    expect(buttons[0]!.getAttribute('data-variant') ?? buttons[0]!.className).toMatch(/primary/);
    (buttons[0] as HTMLButtonElement).click();
    expect(items[0]!.run).toHaveBeenCalled();
    expect(el.querySelector('[data-part="menu"]')?.getAttribute('aria-label')).toBe('atelier actions');
    expect(mountInto(Actions, { items: [] }).querySelector('[data-part="actions"]')).toBeNull();
  });
});

describe('steps', () => {
  type S = 'how' | 'where' | 'extra' | 'review' | 'progress';
  const make = () => {
    const extra = cell(false);
    const s = createSteps<S>({
      steps: () => ['how', 'where', ...(extra.get() ? (['extra'] as const) : []), 'review', 'progress'],
      label: (x) => x.toUpperCase(),
      final: ['progress'],
    });
    return { s, setExtra: (v: boolean) => extra.set(v) };
  };

  it('goes on when a check passes, back, and not back from a final step', async () => {
    const { s, setExtra } = make();
    expect(s.step()).toBe('how');
    expect(s.onBack()).toBeUndefined();
    expect(s.closeLabel()).toBe('Cancel');
    await s.next();
    expect(s.step()).toBe('where');
    expect(await s.next(() => false)).toBe(false);
    expect(s.step()).toBe('where');
    setExtra(true);
    expect(s.flowSteps().map((x) => x.label)).toEqual(['HOW', 'WHERE', 'EXTRA', 'REVIEW', 'PROGRESS']);
    expect(await s.next(async () => true)).toBe(true);
    expect(s.step()).toBe('extra');
    s.onBack()!();
    expect(s.step()).toBe('where');
    s.go('progress');
    expect(s.onBack()).toBeUndefined();
    expect(s.closeLabel()).toBe('Close');
    s.back();
    expect(s.step()).toBe('progress');
    s.reset();
    expect(s.step()).toBe('how');
  });

  it('keeps a check that throws as the error, busy while it runs, and one at a time', async () => {
    const { s } = make();
    let release = () => {};
    const slow = s.next(() => new Promise<boolean>((r) => (release = () => r(true))));
    expect(s.busy()).toBe(true);
    expect(await s.next()).toBe(false);
    release();
    expect(await slow).toBe(true);
    expect(s.busy()).toBe(false);
    expect(s.step()).toBe('where');
    expect(
      await s.next(() => {
        throw new Error('no such host');
      }),
    ).toBe(false);
    expect(s.error()).toBe('no such host');
    expect(s.step()).toBe('where');
    // A check that does not wait is decided at once, so a click right after a refused one counts.
    let tries = 0;
    void s.next(() => ++tries > 1);
    void s.next(() => ++tries > 1);
    expect(tries).toBe(2);
    expect(s.step()).toBe('review');
    expect(await s.run(async () => 7)).toBe(7);
    expect(s.error()).toBeUndefined();
  });
});

describe('navigation', () => {
  it('drills in, replaces, shows a side segment, goes up and through history', () => {
    const m = moduleHost('acme', 'acme');
    m.ui.node({ kind: 'collection', id: 'acme.notes', label: 'Notes', noun: 'note', show: 'own', items: () => [] });
    m.ui.node({ kind: 'page', id: 'acme.note.body', for: 'acme.note', label: 'Body', order: 1, render: () => 'body' });
    m.ui.node({ kind: 'page', id: 'acme.note.history', for: 'acme.note', label: 'History', order: 2, render: () => 'history' });
    const nav = m.ui.nav;
    const shown = () => {
      const s = nav.shown();
      return s.kind === 'empty' ? undefined : s.node.id;
    };
    nav.go('acme.notes');
    nav.open({ kind: 'acme.note', id: '1', label: 'One' });
    expect(nav.location().stack.map((s) => s.ref?.id ?? s.node)).toEqual(['acme.notes', '1']);
    expect(nav.pages().map((p) => p.id)).toEqual(['acme.note.body', 'acme.note.history']);
    nav.setPage('acme.note.history');
    expect(shown()).toBe('acme.note.history');
    nav.open({ kind: 'acme.note', id: '2' }, { as: 'replace' });
    expect(nav.scope().map((s) => s.node)).toEqual(['acme.notes']);
    expect(nav.current()?.ref?.id).toBe('2');
    nav.open({ kind: 'acme.note', id: '3' }, { as: 'side' });
    expect(nav.side()?.ref?.id).toBe('3');
    expect(nav.current()?.ref?.id).toBe('2');
    nav.up();
    expect(nav.current()?.ref).toBeUndefined();
    expect(nav.canForward()).toBe(false);
    expect(() => moduleHost('globex', 'globex').ui.node({ kind: 'page', id: 'acme.other', label: 'x', render: () => '' })).toThrow(/outside its namespace/);
    // The types refuse it too; a module in plain JS still gets told.
    // @ts-expect-error a page is either in a node or for a kind
    expect(() => m.ui.node({ kind: 'page', id: 'acme.both', label: 'x', in: 'acme.notes', for: 'acme.note', render: () => '' })).toThrow(/either in a node or for a kind/);
  });

  it('keeps one history entry per step down the hierarchy', () => {
    const m = moduleHost('acme', 'acme');
    m.ui.node({ kind: 'collection', id: 'acme.hosts', label: 'Hosts', noun: 'host', show: 'own', items: () => [] });
    m.ui.node({ kind: 'page', id: 'acme.jobs', label: 'Jobs', render: () => 'jobs' });
    m.ui.node({ kind: 'page', id: 'acme.host.main', for: 'acme.host', label: 'Host', order: 1, render: () => 'host' });
    m.ui.node({ kind: 'page', id: 'acme.host.files', for: 'acme.host', label: 'Files', order: 2, render: () => 'files' });
    m.ui.node({ kind: 'page', id: 'acme.job.main', for: 'acme.job', label: 'Job', render: () => 'job' });
    const nav = m.ui.nav;
    const path = () => nav.location().stack.map((s) => s.ref?.id ?? s.node).join('/');
    const trail = () => {
      const out: string[] = [];
      const here = path();
      while (nav.canBack()) {
        nav.back();
        out.push(path());
      }
      while (path() !== here) nav.forward();
      // The nav is shared, so entries from earlier tests come before these.
      return out.filter((p) => /^acme\.(hosts|jobs)/.test(p));
    };
    nav.go('acme.jobs');
    nav.go('acme.hosts');
    nav.go('acme.hosts');
    expect(trail()).toEqual(['acme.jobs']);

    nav.open({ kind: 'acme.host', id: 'a' });
    nav.open({ kind: 'acme.host', id: 'a' });
    expect(trail()).toEqual(['acme.hosts', 'acme.jobs']);

    // Another page of the same thing replaces the entry.
    nav.setPage('acme.host.files');
    nav.open({ kind: 'acme.host', id: 'a' }, { page: 'acme.host.main' });
    expect(nav.current()?.page).toBe('acme.host.main');
    expect(trail()).toEqual(['acme.hosts', 'acme.jobs']);

    // A sibling takes the place of the current entry.
    nav.open({ kind: 'acme.host', id: 'b' });
    expect(path()).toBe('acme.hosts/b');
    expect(trail()).toEqual(['acme.hosts', 'acme.jobs']);

    // Deeper pushes; a sibling of an ancestor drops the entries below it.
    nav.open({ kind: 'acme.job', id: 'j1' });
    expect(path()).toBe('acme.hosts/b/j1');
    nav.open({ kind: 'acme.job', id: 'j2' });
    expect(trail()).toEqual(['acme.hosts/b', 'acme.hosts', 'acme.jobs']);
    nav.open({ kind: 'acme.host', id: 'c' }, { from: 'acme.hosts' });
    expect(path()).toBe('acme.hosts/c');
    expect(trail()).toEqual(['acme.hosts', 'acme.jobs']);

    // A parent goes back to its own entry rather than adding one.
    nav.open({ kind: 'acme.job', id: 'j3' });
    nav.upTo(0);
    expect(path()).toBe('acme.hosts');
    expect(trail()).toEqual(['acme.jobs']);

    // Back returns to where the step came from.
    nav.open({ kind: 'acme.host', id: 'd' });
    nav.open({ kind: 'acme.job', id: 'j4' });
    nav.back();
    expect(path()).toBe('acme.hosts/d');
    nav.back();
    expect(path()).toBe('acme.hosts');

    // An explicit push stacks a ref of the same kind.
    nav.open({ kind: 'acme.host', id: 'd' });
    nav.open({ kind: 'acme.host', id: 'e' }, { as: 'push' });
    expect(path()).toBe('acme.hosts/d/e');
  });

  it('turns a location into a string and back', () => {
    const loc = { stack: [{ node: 'acme.notes' }, { node: 'acme.notes', ref: { kind: 'acme.note', id: 'a/b', params: { v: '2' } }, page: 'x' }] };
    expect(decodeLocation(encodeLocation(loc))).toEqual(loc);
    expect(decodeLocation('%7B')).toBeUndefined();
    expect(decodeLocation(encodeURIComponent('[{"nope":1}]'))).toBeUndefined();
  });
});

describe('fields', () => {
  const facet: Facet = {
    id: 16,
    name: 'acme.notes',
    version: '1.0.0',
    implements: null,
    retired: [],
    services: [],
    annotations: {},
    sigils: [
      { id: 64, name: 'Color.red', kind: 0, annotations: { 'ui.label': 'Red', 'ui.tone': 'danger' } },
      { id: 65, name: 'Color.blue', kind: 0, annotations: {} },
    ],
    types: [
      { kind: 'enum', id: 64, name: 'Color', values: [64, 65], annotations: {} },
      { kind: 'alias', id: 65, name: 'NoteId', target: T.uuid, annotations: {} },
      {
        kind: 'struct',
        id: 66,
        name: 'Note',
        flags: 0,
        annotations: {},
        fields: [
          { tag: 2, name: 'body', type: [2, T.string], flags: 1, annotations: { 'ui.multiline': true, 'ui.maxLength': 20000 } },
          { tag: 0, name: 'id', type: 65, flags: 0, annotations: { 'ui.readOnly': true } },
          { tag: 1, name: 'title', type: T.string, flags: 0, annotations: { 'ui.label': 'Name' } },
          { tag: 3, name: 'tags', type: [0, T.string], flags: 0, annotations: {} },
          { tag: 4, name: 'updatedAt', type: T.timestamp, flags: 0, annotations: {} },
          { tag: 5, name: 'legacy', type: T.string, flags: 4, annotations: {} },
          { tag: 6, name: 'color', type: [2, 64], flags: 1, annotations: {} },
          { tag: 7, name: 'pinned', type: T.bool, flags: 0, annotations: {} },
          { tag: 8, name: 'extra', type: [1, T.string, T.int], flags: 1, annotations: { 'ui.hidden': true } },
          { tag: 9, name: 'size', type: T.uint, flags: 0, annotations: { 'ui.max': 10 } },
        ],
      },
    ],
  };

  it('reads a struct and its ui.* annotations', () => {
    expect(fieldsFor(facet, 'Note')).toEqual([
      { key: 'id', kind: 'text', mono: true, required: true, readOnly: true },
      { key: 'title', kind: 'text', required: true, title: 'Name' },
      { key: 'body', kind: 'longtext', maxLength: 20000 },
      { key: 'tags', kind: 'tags', required: true },
      { key: 'updatedAt', kind: 'datetime', required: true },
      { key: 'color', kind: 'enum', options: [{ value: 'red', label: 'Red', tone: 'danger' }, { value: 'blue' }] },
      { key: 'pinned', kind: 'boolean' },
      { key: 'size', kind: 'number', step: 1, min: 0, required: true, max: 10 },
    ]);
    expect(() => fieldsFor(facet, 'Color')).toThrow(/not a struct/);
  });

  it('validates required fields, bounds, lengths and whole numbers', () => {
    const fields = fieldsFor(facet, 'Note');
    expect(validate(fields, { title: '', tags: [], size: 11.5, body: 'x'.repeat(20001), pinned: false })).toEqual({
      title: 'Required.',
      tags: 'Required.',
      updatedAt: 'Required.',
      size: 'At most 10.',
      body: 'At most 20000 characters.',
    });
    expect(validate([{ key: 'n', kind: 'number', step: 1 }], { n: 1.5 })).toEqual({ n: 'A whole number.' });
  });
});

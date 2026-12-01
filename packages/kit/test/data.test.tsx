// @vitest-environment happy-dom
// The data parts (kit/data.tsx): the table's head, groups, row menu, long tables and phone layout; lists of rows,
// property lists, the filter and selection bars and the tree.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createComponent, createSignal, flush, type Component } from 'solid-js';
import { render, type JSX } from '@solidjs/web';
import { FilterBar, Props, Rows, SelectionBar, Table, Tree, groupRuns, type MenuItem } from '../src/index.js';
import { forcePhone } from '../src/phone.js';
import { root } from '../src/root.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  forcePhone(null);
});

function mount(view: () => JSX.Element): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const dispose = render(view, el);
  cleanups.push(() => {
    dispose();
    el.remove();
  });
  flush();
  return el;
}

const part = (c: unknown, props: Record<string, unknown>) => () => createComponent(c as Component<any>, props);

const tick = async () => {
  flush();
  await new Promise((r) => setTimeout(r, 0));
  flush();
};

type M = { id: string; name: string; state: string };
const ROWS: M[] = [
  { id: 'a', name: 'alpha', state: 'running' },
  { id: 'b', name: 'beta', state: 'running' },
  { id: 'c', name: 'gamma', state: 'stopped' },
];
const COLS = [
  { key: 'name', title: 'Name' },
  { key: 'state', title: 'State' },
];

describe('data', () => {
  it('splits rows into runs of the same group', () => {
    expect(groupRuns(ROWS, (r) => r.state).map((g) => [g.group, g.rows.length])).toEqual([
      ['running', 2],
      ['stopped', 1],
    ]);
  });

  it('draws a head with search and tools, group rows and dimmed rows', () => {
    const onChange = vi.fn();
    const el = mount(
      part(Table, {
        label: 'Machines',
        rows: ROWS,
        key: (r: M) => r.id,
        columns: COLS,
        search: { value: '', onChange, placeholder: 'Search machines' },
        tools: <button type="button">Tool</button>,
        note: 'A note',
        group: (r: M) => r.state,
        dim: (r: M) => r.state === 'stopped',
      }),
    );
    const box = el.querySelector('[data-part="data-table"]')!;
    expect(box.getAttribute('aria-label')).toBe('Machines');
    expect(box.querySelector('.sp-table-box__tools')!.textContent).toBe('Tool');
    expect(box.querySelector('.sp-table-box__note')!.textContent).toBe('A note');
    const input = box.querySelector('input')!;
    input.value = 'al';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    expect(onChange).toHaveBeenCalledWith('al');
    expect(Array.from(el.querySelectorAll('.sp-table__group')).map((g) => g.textContent)).toEqual(['running', 'stopped']);
    expect(el.querySelector('tr[data-key="c"]')!.hasAttribute('data-dim')).toBe(true);
  });

  it('opens the row menu on a right-click', async () => {
    const run = vi.fn();
    const menu: MenuItem[] = [{ label: 'Open', run }];
    const el = mount(part(Table, { rows: ROWS, key: (r: M) => r.id, columns: COLS, menu: () => menu }));
    const tr = el.querySelector('tr[data-key="b"]')!;
    tr.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    await tick();
    const item = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')).find((i) => i.textContent?.includes('Open'));
    expect(item).toBeTruthy();
    item!.click();
    await tick();
    expect(run).toHaveBeenCalled();
  });

  it('draws only the rows in view of a long table, and all of a short one', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `row ${i}`, state: 'running' }));
    const el = mount(part(Table, { rows: many, key: (r: M) => r.id, columns: COLS, height: '300px' }));
    expect(el.querySelector('table')!.hasAttribute('data-virtual')).toBe(true);
    const drawn = el.querySelectorAll('tbody tr:not(.sp-table__spacer)').length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(100);
    const spacer = el.querySelector<HTMLElement>('.sp-table__spacer td')!;
    expect(parseInt(spacer.style.height)).toBeGreaterThan(1000);
    const short = mount(part(Table, { rows: ROWS, key: (r: M) => r.id, columns: COLS }));
    expect(short.querySelector('table')!.hasAttribute('data-virtual')).toBe(false);
    expect(short.querySelectorAll('tbody tr').length).toBe(3);
  });

  it('lays a table out as a list on a phone, unless told to stay a table', () => {
    forcePhone(true);
    const el = mount(part(Table, { rows: ROWS, key: (r: M) => r.id, columns: COLS, group: (r: M) => r.state }));
    const list = el.querySelector('[data-layout="list"]')!;
    expect(list).toBeTruthy();
    expect(el.querySelector('table')).toBeNull();
    expect(list.querySelector('[data-row-key="a"] .sp-list__name')!.textContent).toBe('alpha');
    expect(list.querySelector('[data-row-key="a"] .sp-list__sub')!.textContent).toBe('running');
    expect(list.querySelector('[data-row-key="a"]')!.getAttribute('data-part')).toBe('list-row');
    expect(list.querySelectorAll('.sp-list__group').length).toBe(2);
    const kept = mount(part(Table, { rows: ROWS, key: (r: M) => r.id, columns: COLS, phone: 'table' }));
    expect(kept.querySelector('table')).toBeTruthy();
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `row ${i}`, state: 'running' }));
    const long = mount(part(Table, { rows: many, key: (r: M) => r.id, columns: COLS }));
    expect(long.querySelector('[data-layout="list"]')).toBeTruthy();
    expect(long.querySelectorAll('.sp-list__row').length).toBeLessThan(100);
    expect(long.querySelector('[data-row-key="r0"]')!.getAttribute('aria-setsize')).toBe('1000');
  });

  it('groups rows and selects them', () => {
    const [sel, setSel] = createSignal<string[]>([]);
    const el = mount(
      part(Rows, {
        label: 'Machines',
        items: ROWS.map((r) => ({ id: r.id, label: r.name, group: r.state })),
        get selected() {
          return sel();
        },
        onSelect: setSel,
      }),
    );
    expect(Array.from(el.querySelectorAll('.sp-list__group')).map((g) => g.textContent)).toEqual(['running', 'stopped']);
    el.querySelectorAll<HTMLElement>('[role="checkbox"]')[1]!.click();
    flush();
    expect(sel()).toEqual(['b']);
  });

  it('copies a property value', async () => {
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const el = mount(part(Props, { items: [{ label: 'ID', value: 'x1', copy: 'x1', help: 'The id.' }] }));
    expect(el.querySelector('.sp-props__help')!.textContent).toBe('The id.');
    el.querySelector<HTMLButtonElement>('dd button')!.click();
    await tick();
    expect(write).toHaveBeenCalledWith('x1');
  });

  it('shows a chip per filter that is on, and clears them', () => {
    const [value, setValue] = createSignal<Record<string, string[]>>({ state: ['running'] });
    const el = mount(
      part(FilterBar, {
        filters: [{ key: 'state', label: 'State', options: [{ value: 'running', label: 'Running' }, { value: 'stopped' }] }],
        get value() {
          return value();
        },
        onChange: setValue,
      }),
    );
    expect(el.querySelector('.sp-filter-bar__chip')!.textContent).toContain('Running');
    el.querySelector<HTMLButtonElement>('.sp-filter-bar__chip .sp-chip__remove')!.click();
    flush();
    expect(value()).toEqual({ state: [] });
    expect(el.querySelector('.sp-filter-bar__chip')).toBeNull();
  });

  it('shows the selection bar while anything is selected', () => {
    const [count, setCount] = createSignal(0);
    const onClear = vi.fn();
    const el = mount(
      part(SelectionBar, {
        get count() {
          return count();
        },
        noun: (n: number) => (n === 1 ? 'machine' : 'machines'),
        actions: [
          { label: 'Delete', danger: true, run: () => {} },
          { label: 'Start', run: () => {} },
        ],
        onClear,
      }),
    );
    expect(el.querySelector('[data-part="selection-bar"]')).toBeNull();
    setCount(2);
    flush();
    const bar = el.querySelector('[data-part="selection-bar"]')!;
    expect(bar.querySelector('.sp-selection-bar__count')!.textContent).toBe('2 machines selected');
    expect(bar.querySelector('[role="toolbar"]')).toBeTruthy();
    const labels = Array.from(bar.querySelectorAll('button')).map((b) => b.textContent);
    expect(labels.slice(0, 2)).toEqual(['Start', 'Delete']);
    bar.querySelector<HTMLButtonElement>('.sp-selection-bar__clear')!.click();
    expect(onClear).toHaveBeenCalled();
  });

  it('draws a tree with its labels, meta and branches', () => {
    const onSelect = vi.fn();
    const el = mount(
      part(Tree, {
        label: 'Inventory',
        items: [
          { id: 'h', label: 'Hosts', meta: '2', children: [{ id: 'h1', label: 'build-01' }] },
          { id: 'r', label: 'README' },
        ],
        expanded: ['h'],
        onSelect,
      }),
    );
    const tree = el.querySelector('[role="tree"]')!;
    expect(tree.getAttribute('aria-label')).toBe('Inventory');
    const labels = Array.from(tree.querySelectorAll('.sp-tree__label')).map((l) => l.textContent);
    expect(labels).toEqual(['Hosts', 'build-01', 'README']);
    expect(tree.querySelector('.sp-tree__meta')!.textContent).toBe('2');
    expect(tree.querySelectorAll('[role="treeitem"]').length).toBe(3);
  });

  // ---------- lists and tables as one system (docs/ui.md 3.5) ----------

  const key = (target: Element, k: string, more: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more });
    target.dispatchEvent(ev);
    flush();
    return ev;
  };

  it('moves through rows with the keys, opens on Enter and jumps by typing', () => {
    const opened: string[] = [];
    const el = mount(
      part(Rows, {
        label: 'Machines',
        items: ['alpha', 'beta', 'bravo', 'gamma'].map((n) => ({ id: n, label: n, onOpen: () => opened.push(n) })),
      }),
    );
    const rows = () => Array.from(el.querySelectorAll<HTMLElement>('[data-part="list-row"]'));
    // One tab stop: the first row.
    expect(rows().map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(rows()[2]!.getAttribute('aria-posinset')).toBe('3');
    expect(rows()[2]!.getAttribute('aria-setsize')).toBe('4');
    rows()[0]!.focus();
    key(rows()[0]!, 'ArrowDown');
    expect(document.activeElement).toBe(rows()[1]);
    expect(rows().map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);
    key(document.activeElement!, 'End');
    expect(document.activeElement).toBe(rows()[3]);
    // An arrow at the end is left to the page.
    expect(key(document.activeElement!, 'ArrowDown').defaultPrevented).toBe(false);
    key(document.activeElement!, 'Home');
    key(document.activeElement!, 'b');
    expect(document.activeElement).toBe(rows()[1]);
    key(document.activeElement!, 'Enter');
    expect(opened).toEqual(['beta']);
    // Escape with nothing selected is not the list's: the shell goes up.
    expect(key(document.activeElement!, 'Escape').defaultPrevented).toBe(false);
  });

  it('selects with Space, Shift and the arrows, Cmd+A, clicks with keys held, and clears with Escape', () => {
    const [sel, setSel] = createSignal<string[]>([]);
    const el = mount(
      part(Table, {
        rows: ROWS,
        key: (r: M) => r.id,
        columns: COLS,
        get selected() {
          return sel();
        },
        onSelect: setSel,
      }),
    );
    const tr = (k: string) => el.querySelector<HTMLElement>(`tr[data-row-key="${k}"]`)!;
    expect(el.querySelector('table')!.getAttribute('aria-rowcount')).toBe('4');
    expect(tr('b').getAttribute('aria-rowindex')).toBe('3');
    tr('a').focus();
    key(tr('a'), ' ');
    expect(sel()).toEqual(['a']);
    expect(tr('a').getAttribute('aria-selected')).toBe('true');
    key(tr('a'), 'ArrowDown', { shiftKey: true });
    key(document.activeElement!, 'ArrowDown', { shiftKey: true });
    expect(sel()).toEqual(['a', 'b', 'c']);
    key(document.activeElement!, 'Escape');
    expect(sel()).toEqual([]);
    key(document.activeElement!, 'a', { ctrlKey: true });
    expect(sel()).toEqual(['a', 'b', 'c']);
    // A plain click on a row that opens nothing takes it alone; Ctrl toggles; Shift selects the range.
    tr('b').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flush();
    expect(sel()).toEqual(['b']);
    tr('c').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    flush();
    expect(sel()).toEqual(['b', 'c']);
    tr('a').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    flush();
    expect(sel()).toEqual(['a', 'b', 'c']);
    expect(el.querySelector('th [role="checkbox"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('sorts on any plain column and keeps the sort and widths under its persist id', () => {
    const cols = [
      { key: 'name', title: 'Name' },
      { key: 'state', title: 'State', render: (r: M) => <b>{r.state}</b> },
      { key: 'n', title: 'Length', value: (r: M) => r.name.length },
    ];
    const names = (el: HTMLElement) => Array.from(el.querySelectorAll('tbody tr[data-row-key]')).map((t) => t.getAttribute('data-row-key'));
    const el = mount(part(Table, { rows: ROWS, key: (r: M) => r.id, columns: cols, persist: 'test.sort' }));
    // A column that only renders does not sort; the others do.
    expect(el.querySelectorAll('.sp-table__sort').length).toBe(2);
    expect(el.querySelector('th[data-col="state"] .sp-table__sort')).toBeNull();
    el.querySelector<HTMLButtonElement>('th[data-col="name"] .sp-table__sort')!.click();
    el.querySelector<HTMLButtonElement>('th[data-col="name"] .sp-table__sort')!.click();
    flush();
    expect(names(el)).toEqual(['c', 'b', 'a']);
    expect(el.querySelector('th[data-col="name"]')!.getAttribute('aria-sort')).toBe('descending');
    // A column edge moves with the arrow keys, and the width is kept.
    const edge = el.querySelector<HTMLElement>('th[data-col="name"] .sp-table__resize')!;
    expect(edge.getAttribute('role')).toBe('separator');
    expect(el.querySelector('th[data-col="n"] .sp-table__resize')).toBeNull();
    key(edge, 'ArrowRight');
    // Kept through the nav store (localStorage in a page; this page's memory here).
    expect(root.nav.listPrefs('test.sort')).toMatchObject({ sort: { key: 'name', dir: 'desc' }, widths: { name: expect.any(Number) } });
    const w = root.nav.listPrefs('test.sort').widths!.name!;
    expect(el.querySelector('table')!.hasAttribute('data-fixed')).toBe(true);
    // Drawn again (a reload), it starts from them.
    const again = mount(part(Table, { rows: ROWS, key: (r: M) => r.id, columns: cols, persist: 'test.sort' }));
    expect(names(again)).toEqual(['c', 'b', 'a']);
    expect(again.querySelector<HTMLElement>('col[data-col="name"]')!.style.width).toBe(`${w}px`);
    // Enter on the edge gives the column back its own width.
    key(again.querySelector<HTMLElement>('th[data-col="name"] .sp-table__resize')!, 'Enter');
    expect(again.querySelector('table')!.hasAttribute('data-fixed')).toBe(false);
  });

  it('shows skeleton rows while loading, the error with Retry, and the empty state', () => {
    const retry = vi.fn();
    const [state, setState] = createSignal<'loading' | 'error' | 'empty'>('loading');
    const el = mount(
      part(Table, {
        columns: COLS,
        key: (r: M) => r.id,
        get rows() {
          return state() === 'empty' ? [] : ROWS;
        },
        get loading() {
          return state() === 'loading';
        },
        get error() {
          return state() === 'error' ? { title: 'Can’t reach the hub', detail: 'Timed out', retry } : undefined;
        },
        empty: <p class="nothing">Nothing yet</p>,
      }),
    );
    expect(el.querySelector('table')!.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelectorAll('.sp-table__skeleton').length).toBe(5);
    setState('error');
    flush();
    expect(el.querySelector('[data-state="error"]')!.textContent).toContain('Can’t reach the hub');
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Retry')!.click();
    expect(retry).toHaveBeenCalled();
    setState('empty');
    flush();
    expect(el.querySelector('.nothing')!.textContent).toBe('Nothing yet');
    // A list draws the same states.
    forcePhone(true);
    const list = mount(part(Rows, { items: [], loading: true }));
    expect(list.querySelector('[data-state="loading"]')!.getAttribute('aria-busy')).toBe('true');
    const failed = mount(part(Rows, { items: [], error: { title: 'Failed' } }));
    expect(failed.querySelector('[data-state="error"]')!.textContent).toContain('Failed');
  });

  it('draws only the open nodes in view of a long tree', () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `f${i}`, label: `Folder ${i}`, children: Array.from({ length: 50 }, (_, j) => ({ id: `f${i}/${j}`, label: `File ${j}` })) }));
    const el = mount(part(Tree, { label: 'Files', items, expanded: ['f0', 'f1'], height: '300px' }));
    const tree = el.querySelector('[role="tree"]')!;
    expect(tree.hasAttribute('data-virtual')).toBe(true);
    const drawn = tree.querySelectorAll('[role="treeitem"]').length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(80);
    const small = mount(part(Tree, { label: 'Few', items: items.slice(0, 2), expanded: ['f0'] }));
    expect(small.querySelector('[role="tree"]')!.hasAttribute('data-virtual')).toBe(false);
  });
});

// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar, Props, Rows, SelectionBar, Table, Tree, closeMenu, groupRuns, treeDropAt, treeIndex, treeNudge, type MenuItem, type TreeNode } from '../src/index.js';
import { cell, useCell } from '../src/cell.js';
import { forcePhone } from '../src/phone.js';
import { root } from '../src/root.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  closeMenu();
  cleanups.splice(0).forEach((c) => c());
  act(() => {
    forcePhone(null);
  });
});

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const r = createRoot(el);
  act(() => {
    r.render(view());
  });
  cleanups.push(() => {
    act(() => {
      r.unmount();
    });
    el.remove();
  });
  return el;
}

const part = (c: unknown, props: Record<string, unknown>) => () => createElement(c as ComponentType<Record<string, unknown>>, props);

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

const tick = async () => {
  await flush();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  await flush();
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

  it('draws a head with search and tools, group rows and dimmed rows', async () => {
    const onChange = vi.fn();
    const el = mount(
      part(Table, {
        label: 'Machines',
        rows: ROWS,
        rowKey: (r: M) => r.id,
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
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'al');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    expect(onChange).toHaveBeenCalledWith('al');
    expect(Array.from(el.querySelectorAll('.sp-table__group')).map((g) => g.textContent)).toEqual(['running', 'stopped']);
    expect(el.querySelector('tr[data-key="c"]')!.hasAttribute('data-dim')).toBe(true);
  });

  it('opens the row menu on a right-click', async () => {
    const run = vi.fn();
    const menu: MenuItem[] = [{ label: 'Open', run }];
    const el = mount(part(Table, { rows: ROWS, rowKey: (r: M) => r.id, columns: COLS, menu: () => menu }));
    const tr = el.querySelector('tr[data-key="b"]')!;
    act(() => {
      tr.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    });
    await tick();
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((i) => i.textContent?.includes('Open'));
    expect(item).toBeTruthy();
    act(() => {
      item!.click();
    });
    await tick();
    expect(run).toHaveBeenCalled();
  });

  it('draws only the rows in view of a long table, and all of a short one', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `row ${i}`, state: 'running' }));
    const el = mount(part(Table, { rows: many, rowKey: (r: M) => r.id, columns: COLS, height: '300px' }));
    expect(el.querySelector('table')!.hasAttribute('data-virtual')).toBe(true);
    const drawn = el.querySelectorAll('tbody tr:not(.sp-table__spacer)').length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(100);
    const spacer = el.querySelector<HTMLElement>('.sp-table__spacer td')!;
    expect(parseInt(spacer.style.height)).toBeGreaterThan(1000);
    const short = mount(part(Table, { rows: ROWS, rowKey: (r: M) => r.id, columns: COLS }));
    expect(short.querySelector('table')!.hasAttribute('data-virtual')).toBe(false);
    expect(short.querySelectorAll('tbody tr').length).toBe(3);
  });

  it('lays a table out as a list on a phone, unless told to stay a table', () => {
    forcePhone(true);
    const el = mount(part(Table, { rows: ROWS, rowKey: (r: M) => r.id, columns: COLS, group: (r: M) => r.state }));
    const list = el.querySelector('[data-layout="list"]')!;
    expect(list).toBeTruthy();
    expect(el.querySelector('table')).toBeNull();
    expect(list.querySelector('[data-row-key="a"] .sp-list__name')!.textContent).toBe('alpha');
    expect(list.querySelector('[data-row-key="a"] .sp-list__sub')!.textContent).toBe('running');
    expect(list.querySelector('[data-row-key="a"]')!.getAttribute('data-part')).toBe('list-row');
    expect(list.querySelectorAll('.sp-list__group').length).toBe(2);
    const kept = mount(part(Table, { rows: ROWS, rowKey: (r: M) => r.id, columns: COLS, phone: 'table' }));
    expect(kept.querySelector('table')).toBeTruthy();
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `row ${i}`, state: 'running' }));
    const long = mount(part(Table, { rows: many, rowKey: (r: M) => r.id, columns: COLS }));
    expect(long.querySelector('[data-layout="list"]')).toBeTruthy();
    expect(long.querySelectorAll('.sp-list__row').length).toBeLessThan(100);
    expect(long.querySelector('[data-row-key="r0"]')!.getAttribute('aria-setsize')).toBe('1000');
  });

  it('groups rows and selects them', async () => {
    const sel = cell<string[]>([]);
    function Harness() {
      const selected = useCell(sel);
      return (
        <Rows
          label="Machines"
          items={ROWS.map((r) => ({ id: r.id, label: r.name, group: r.state }))}
          selected={selected}
          onSelect={(v) => sel.set(v)}
        />
      );
    }
    const el = mount(() => <Harness />);
    expect(Array.from(el.querySelectorAll('.sp-list__group')).map((g) => g.textContent)).toEqual(['running', 'stopped']);
    act(() => {
      el.querySelectorAll<HTMLElement>('[role="checkbox"]')[1]!.click();
    });
    await flush();
    expect(sel.peek()).toEqual(['b']);
  });

  it('copies a property value', async () => {
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const el = mount(part(Props, { items: [{ label: 'ID', value: 'x1', copy: 'x1', help: 'The id.' }] }));
    expect(el.querySelector('.sp-props__help')!.textContent).toBe('The id.');
    act(() => {
      el.querySelector<HTMLButtonElement>('dd button')!.click();
    });
    await tick();
    expect(write).toHaveBeenCalledWith('x1');
  });

  it('shows a chip per filter that is on, and clears them', async () => {
    const value = cell<Record<string, string[]>>({ state: ['running'] });
    function Harness() {
      const v = useCell(value);
      return (
        <FilterBar
          filters={[{ key: 'state', label: 'State', options: [{ value: 'running', label: 'Running' }, { value: 'stopped' }] }]}
          value={v}
          onChange={(next) => value.set(next)}
        />
      );
    }
    const el = mount(() => <Harness />);
    expect(el.querySelector('.sp-filter-bar__chip')!.textContent).toContain('Running');
    act(() => {
      el.querySelector<HTMLButtonElement>('.sp-filter-bar__chip .sp-chip__remove')!.click();
    });
    await flush();
    expect(value.peek()).toEqual({ state: [] });
    expect(el.querySelector('.sp-filter-bar__chip')).toBeNull();
  });

  it('puts every filter behind one Filters button when compact, with a section per filter', async () => {
    const value = cell<Record<string, string[]>>({});
    function Harness() {
      const v = useCell(value);
      return (
        <FilterBar
          compact
          filters={[
            { key: 'state', label: 'State', options: [{ value: 'running', label: 'Running' }, { value: 'stopped' }] },
            { key: 'boot', label: 'At boot', options: [{ value: 'enabled' }] },
          ]}
          value={v}
          onChange={(next) => value.set(next)}
        />
      );
    }
    const el = mount(() => <Harness />);
    expect(el.querySelectorAll('.sp-filter-bar__pick')).toHaveLength(0);
    const all = el.querySelector<HTMLButtonElement>('.sp-filter-bar__all')!;
    expect(all.getAttribute('aria-label')).toBe('Filters');
    act(() => all.click());
    await tick();
    const pop = document.body.querySelector('.sp-filter-bar__sections')!;
    expect(Array.from(pop.querySelectorAll('.sp-filter-bar__heading')).map((h) => h.textContent)).toEqual(['State', 'At boot']);
    const running = Array.from(pop.querySelectorAll<HTMLElement>('label')).find((l) => l.textContent?.includes('Running'))!;
    act(() => running.click());
    await flush();
    expect(value.peek()).toEqual({ state: ['running'] });
    expect(el.querySelector('.sp-filter-bar__all')!.getAttribute('aria-label')).toBe('Filters, 1 on');
    expect(el.querySelector('.sp-filter-bar__chip')!.textContent).toContain('Running');
  });

  it('shows the selection bar while anything is selected', async () => {
    const count = cell(0);
    const onClear = vi.fn();
    function Harness() {
      const c = useCell(count);
      return (
        <SelectionBar
          count={c}
          noun={(n: number) => (n === 1 ? 'machine' : 'machines')}
          actions={[
            { label: 'Delete', danger: true, run: () => {} },
            { label: 'Start', run: () => {} },
          ]}
          onClear={onClear}
        />
      );
    }
    const el = mount(() => <Harness />);
    expect(el.querySelector('[data-part="selection-bar"]')).toBeNull();
    act(() => {
      count.set(2);
    });
    await flush();
    const bar = el.querySelector('[data-part="selection-bar"]')!;
    expect(bar.querySelector('.sp-selection-bar__count')!.textContent).toBe('2 machines selected');
    expect(bar.querySelector('[role="toolbar"]')).toBeTruthy();
    const labels = Array.from(bar.querySelectorAll('button')).map((b) => b.textContent);
    expect(labels.slice(0, 2)).toEqual(['Start', 'Delete']);
    act(() => {
      bar.querySelector<HTMLButtonElement>('.sp-selection-bar__clear')!.click();
    });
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

  const pages: TreeNode[] = [
    { id: 'a', label: 'Alpha', children: [{ id: 'a1', label: 'Alpha one' }, { id: 'a2', label: 'Alpha two' }] },
    { id: 'b', label: 'Bravo', children: [] },
    { id: 'c', label: 'Charlie' },
  ];

  it('works out where a node moved in a tree goes', () => {
    const ix = treeIndex(pages);
    expect(treeDropAt(ix, 'c', 'a', 'before')).toEqual({ parent: null, before: 'a' });
    expect(treeDropAt(ix, 'a', 'b', 'after')).toEqual({ parent: null, after: 'b', before: 'c' });
    expect(treeDropAt(ix, 'c', 'a', 'into')).toEqual({ parent: 'a', after: 'a2' });
    // A branch whose children aren't read: it goes there with no neighbours.
    expect(treeDropAt(ix, 'a1', 'b', 'into')).toEqual({ parent: 'b' });
    expect(treeDropAt(ix, 'a2', 'a1', 'before')).toEqual({ parent: 'a', before: 'a1' });
    // Into itself, under itself, or where it is already: nowhere.
    expect(treeDropAt(ix, 'a', 'a', 'into')).toBeUndefined();
    expect(treeDropAt(ix, 'a', 'a1', 'after')).toBeUndefined();
    expect(treeDropAt(ix, 'b', 'a', 'after')).toBeUndefined();
    expect(treeDropAt(ix, 'a2', 'a', 'into')).toBeUndefined();

    expect(treeNudge(ix, 'b', 'up')).toEqual({ parent: null, before: 'a' });
    expect(treeNudge(ix, 'b', 'down')).toEqual({ parent: null, after: 'c' });
    expect(treeNudge(ix, 'c', 'down')).toBeUndefined();
    expect(treeNudge(ix, 'c', 'in')).toEqual({ parent: 'b' });
    expect(treeNudge(ix, 'a1', 'out')).toEqual({ parent: null, after: 'a', before: 'b' });
    expect(treeNudge(ix, 'a', 'out')).toBeUndefined();
    expect(treeNudge(ix, 'a', 'in')).toBeUndefined();
  });

  it('moves nodes with Alt and the arrows only while arranging, as far as canMove lets it', async () => {
    const onMove = vi.fn();
    const arranging = cell(false);
    const View = () => {
      const on = useCell(arranging);
      return createElement(Tree as unknown as ComponentType<Record<string, unknown>>, {
        label: 'Pages',
        items: pages,
        expanded: ['a'],
        arranging: on,
        onMove,
        canMove: (_id: string, to: { parent: string | null }) => (to.parent === 'b' ? 'Bravo takes no subpages' : true),
      });
    };
    const el = mount(() => createElement(View));
    const tree = el.querySelector<HTMLElement>('[role="tree"]')!;
    const item = (id: string) => tree.querySelector<HTMLElement>(`[data-value="${id}"]`)!;
    const alt = (target: Element, k: string) => {
      act(() => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: k, altKey: true, bubbles: true, cancelable: true }));
      });
    };
    expect(tree.hasAttribute('data-arranging')).toBe(false);
    expect(tree.querySelector('.sp-tree__grip')).toBeNull();
    alt(item('c'), 'ArrowUp');
    expect(onMove).not.toHaveBeenCalled();

    act(() => arranging.set(true));
    expect(tree.hasAttribute('data-arranging')).toBe(true);
    expect(tree.querySelectorAll('.sp-tree__grip').length).toBe(5);
    alt(item('c'), 'ArrowUp');
    expect(onMove).toHaveBeenLastCalledWith('c', { parent: null, after: 'a', before: 'b' });
    alt(item('a2'), 'ArrowLeft');
    expect(onMove).toHaveBeenLastCalledWith('a2', { parent: null, after: 'a', before: 'b' });
    // Refused by canMove: into Bravo.
    onMove.mockClear();
    alt(item('c'), 'ArrowRight');
    expect(onMove).not.toHaveBeenCalled();
  });

  // ---------- lists and tables ----------

  const key = async (target: Element, k: string, more: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more });
    act(() => {
      target.dispatchEvent(ev);
    });
    await flush();
    return ev;
  };

  it('moves through rows with the keys, opens on Enter and jumps by typing', async () => {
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
    act(() => {
      rows()[0]!.focus();
    });
    await key(rows()[0]!, 'ArrowDown');
    expect(document.activeElement).toBe(rows()[1]);
    expect(rows().map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1]);
    await key(document.activeElement!, 'End');
    expect(document.activeElement).toBe(rows()[3]);
    // An arrow at the end is left to the page.
    expect((await key(document.activeElement!, 'ArrowDown')).defaultPrevented).toBe(false);
    await key(document.activeElement!, 'Home');
    await key(document.activeElement!, 'b');
    expect(document.activeElement).toBe(rows()[1]);
    await key(document.activeElement!, 'Enter');
    expect(opened).toEqual(['beta']);
    // Escape with nothing selected is not the list's: the shell goes up.
    expect((await key(document.activeElement!, 'Escape')).defaultPrevented).toBe(false);
  });

  it('selects with Space, Shift and the arrows, Cmd+A, clicks with keys held, and clears with Escape', async () => {
    const sel = cell<string[]>([]);
    function Harness() {
      const selected = useCell(sel);
      return (
        <Table
          rows={ROWS}
          rowKey={(r: M) => r.id}
          columns={COLS}
          selected={selected}
          onSelect={(v) => sel.set(v)}
        />
      );
    }
    const el = mount(() => <Harness />);
    const tr = (k: string) => el.querySelector<HTMLElement>(`tr[data-row-key="${k}"]`)!;
    expect(el.querySelector('table')!.getAttribute('aria-rowcount')).toBe('4');
    expect(tr('b').getAttribute('aria-rowindex')).toBe('3');
    act(() => {
      tr('a').focus();
    });
    await key(tr('a'), ' ');
    expect(sel.peek()).toEqual(['a']);
    expect(tr('a').getAttribute('aria-selected')).toBe('true');
    await key(tr('a'), 'ArrowDown', { shiftKey: true });
    await key(document.activeElement!, 'ArrowDown', { shiftKey: true });
    expect(sel.peek()).toEqual(['a', 'b', 'c']);
    await key(document.activeElement!, 'Escape');
    expect(sel.peek()).toEqual([]);
    await key(document.activeElement!, 'a', { ctrlKey: true });
    expect(sel.peek()).toEqual(['a', 'b', 'c']);
    // A plain click on a row that opens nothing takes it alone; Ctrl toggles; Shift selects the range.
    act(() => {
      tr('b').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(sel.peek()).toEqual(['b']);
    act(() => {
      tr('c').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    });
    await flush();
    expect(sel.peek()).toEqual(['b', 'c']);
    act(() => {
      tr('a').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    });
    await flush();
    expect(sel.peek()).toEqual(['a', 'b', 'c']);
    expect(el.querySelector('th [role="checkbox"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('sorts on any plain column and keeps the sort and widths under its persist id', async () => {
    const cols = [
      { key: 'name', title: 'Name' },
      { key: 'state', title: 'State', render: (r: M) => <b>{r.state}</b> },
      { key: 'n', title: 'Length', value: (r: M) => r.name.length },
    ];
    const names = (el: HTMLElement) => Array.from(el.querySelectorAll('tbody tr[data-row-key]')).map((t) => t.getAttribute('data-row-key'));
    const el = mount(part(Table, { rows: ROWS, rowKey: (r: M) => r.id, columns: cols, persist: 'test.sort' }));
    // A column that only renders does not sort; the others do.
    expect(el.querySelectorAll('.sp-table__sort').length).toBe(2);
    expect(el.querySelector('th[data-col="state"] .sp-table__sort')).toBeNull();
    act(() => {
      el.querySelector<HTMLButtonElement>('th[data-col="name"] .sp-table__sort')!.click();
    });
    await flush();
    act(() => {
      el.querySelector<HTMLButtonElement>('th[data-col="name"] .sp-table__sort')!.click();
    });
    await flush();
    expect(names(el)).toEqual(['c', 'b', 'a']);
    expect(el.querySelector('th[data-col="name"]')!.getAttribute('aria-sort')).toBe('descending');
    // A column edge moves with the arrow keys, and the width is kept.
    const edge = el.querySelector<HTMLElement>('th[data-col="name"] .sp-table__resize')!;
    expect(edge.getAttribute('role')).toBe('separator');
    expect(el.querySelector('th[data-col="n"] .sp-table__resize:not(.sp-table__resize--start)')).toBeNull();
    await key(edge, 'ArrowRight');
    // Kept through the nav store (localStorage in a page; this page's memory here).
    expect(root.nav.listPrefs('test.sort')).toMatchObject({ sort: { key: 'name', dir: 'desc' }, widths: { name: expect.any(Number) } });
    const w = root.nav.listPrefs('test.sort').widths!.name!;
    expect(el.querySelector('table')!.hasAttribute('data-fixed')).toBe(true);
    // Drawn again (a reload), it starts from them.
    const again = mount(part(Table, { rows: ROWS, rowKey: (r: M) => r.id, columns: cols, persist: 'test.sort' }));
    expect(names(again)).toEqual(['c', 'b', 'a']);
    expect(again.querySelector<HTMLElement>('col[data-col="name"]')!.style.width).toBe(`${w}px`);
    // Enter on the edge gives the column back its own width.
    await key(again.querySelector<HTMLElement>('th[data-col="name"] .sp-table__resize')!, 'Enter');
    expect(again.querySelector('table')!.hasAttribute('data-fixed')).toBe(false);
  });

  it('shows skeleton rows while loading, the error with Retry, and the empty state', async () => {
    const retry = vi.fn();
    const state = cell<'loading' | 'error' | 'empty'>('loading');
    function Harness() {
      const s = useCell(state);
      return (
        <Table
          columns={COLS}
          rowKey={(r: M) => r.id}
          rows={s === 'empty' ? [] : ROWS}
          loading={s === 'loading'}
          error={s === 'error' ? { title: 'Can’t reach the hub', detail: 'Timed out', retry } : undefined}
          empty={<p className="nothing">Nothing yet</p>}
        />
      );
    }
    const el = mount(() => <Harness />);
    expect(el.querySelector('table')!.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelectorAll('.sp-table__skeleton').length).toBe(5);
    act(() => {
      state.set('error');
    });
    await flush();
    expect(el.querySelector('[data-state="error"]')!.textContent).toContain('Can’t reach the hub');
    act(() => {
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Retry')!.click();
    });
    expect(retry).toHaveBeenCalled();
    act(() => {
      state.set('empty');
    });
    await flush();
    expect(el.querySelector('.nothing')!.textContent).toBe('Nothing yet');
    // A list draws the same states.
    act(() => {
      forcePhone(true);
    });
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

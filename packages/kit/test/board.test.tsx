// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Board, Collection, CollectionQuery, Contributions, Nav, boardDropAt, boardNudge, closeMenu, formFor, groupItems, queryMenu, type BoardColumn, type Item, type ItemMove } from '../src/index.js';
import { cell, useCell } from '../src/cell.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  closeMenu();
  cleanups.splice(0).forEach((c) => c());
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

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

const COLUMNS: BoardColumn[] = [
  { id: 'todo', label: 'Todo', color: '#888888', cards: [{ id: 'a', label: 'Alpha', kicker: 'ACME-1' }, { id: 'b', label: 'Bravo', kicker: 'ACME-2' }] },
  { id: 'doing', label: 'In progress', cards: [{ id: 'c', label: 'Charlie', kicker: 'ACME-3' }] },
  { id: 'done', label: 'Done', cards: [] },
];

describe('boardDropAt and boardNudge', () => {
  it('names a card’s column and new neighbours, and nothing where it already is', () => {
    expect(boardDropAt(COLUMNS, 'b', 'todo', { id: 'a', after: false })).toEqual({ column: 'todo', before: 'a' });
    expect(boardDropAt(COLUMNS, 'a', 'doing', { id: 'c', after: true })).toEqual({ column: 'doing', after: 'c' });
    expect(boardDropAt(COLUMNS, 'a', 'done')).toEqual({ column: 'done' });
    expect(boardDropAt(COLUMNS, 'c', 'todo')).toEqual({ column: 'todo', after: 'b' });
    expect(boardDropAt(COLUMNS, 'a', 'todo', { id: 'b', after: false })).toBeUndefined();
    expect(boardDropAt(COLUMNS, 'a', 'todo', { id: 'a', after: true })).toBeUndefined();
    expect(boardDropAt(COLUMNS, 'b', 'todo')).toBeUndefined();
    expect(boardDropAt(COLUMNS, 'a', 'nowhere')).toBeUndefined();
  });

  it('moves up and down in a column, and across at the same height', () => {
    expect(boardNudge(COLUMNS, 'b', 'up')).toEqual({ column: 'todo', before: 'a' });
    expect(boardNudge(COLUMNS, 'a', 'down')).toEqual({ column: 'todo', after: 'b' });
    expect(boardNudge(COLUMNS, 'a', 'up')).toBeUndefined();
    expect(boardNudge(COLUMNS, 'b', 'right')).toEqual({ column: 'doing', after: 'c' });
    expect(boardNudge(COLUMNS, 'a', 'right')).toEqual({ column: 'doing', before: 'c' });
    expect(boardNudge(COLUMNS, 'c', 'right')).toEqual({ column: 'done' });
    expect(boardNudge(COLUMNS, 'a', 'left')).toBeUndefined();
  });
});

describe('Board', () => {
  const alt = (target: Element, k: string) => {
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, altKey: true, bubbles: true, cancelable: true }));
    });
  };

  it('draws columns with their counts and cards, and opens a card on a press', () => {
    const onOpen = vi.fn();
    const el = mount(() => createElement(Board, { columns: COLUMNS, label: 'Issues', onOpen }));
    const cols = Array.from(el.querySelectorAll('[data-column]'));
    expect(cols.map((c) => c.getAttribute('aria-label'))).toEqual(['Todo, 2', 'In progress, 1', 'Done, 0']);
    expect(text(el.querySelector('[data-card="a"]')!)).toContain('ACME-1');
    expect(el.querySelector('.sp-board__dot')).not.toBeNull();
    act(() => el.querySelector<HTMLElement>('[data-card="c"]')!.click());
    expect(onOpen).toHaveBeenCalledWith('c');
  });

  it('moves focus between cards with the arrows', () => {
    const el = mount(() => createElement(Board, { columns: COLUMNS, label: 'Issues' }));
    const card = (id: string) => el.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
    act(() => card('a').focus());
    act(() => {
      card('a').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(card('b'));
    act(() => {
      card('b').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.activeElement).toBe(card('c'));
  });

  it('moves cards with Alt and the arrows only while arranging, as far as canMove lets it', () => {
    const onMove = vi.fn();
    const arranging = cell(false);
    const View = () =>
      createElement(Board, {
        columns: COLUMNS,
        label: 'Issues',
        arranging: useCell(arranging),
        onMove,
        canMove: (_id: string, to: { column: string }) => (to.column === 'done' ? 'Close it from its page' : true),
      });
    const el = mount(() => createElement(View));
    const board = el.querySelector<HTMLElement>('[data-part="board"]')!;
    const card = (id: string) => el.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
    expect(board.hasAttribute('data-arranging')).toBe(false);
    expect(el.querySelector('.sp-board__grip')).toBeNull();
    alt(card('b'), 'ArrowUp');
    expect(onMove).not.toHaveBeenCalled();

    act(() => arranging.set(true));
    expect(board.hasAttribute('data-arranging')).toBe(true);
    expect(el.querySelectorAll('.sp-board__grip').length).toBe(3);
    alt(card('b'), 'ArrowUp');
    expect(onMove).toHaveBeenLastCalledWith('b', { column: 'todo', before: 'a' });
    alt(card('a'), 'ArrowRight');
    expect(onMove).toHaveBeenLastCalledWith('a', { column: 'doing', before: 'c' });
    onMove.mockClear();
    alt(card('c'), 'ArrowRight');
    expect(onMove).not.toHaveBeenCalled();
  });
});

describe('a collection as a board', () => {
  function setup(move?: (item: Item, to: ItemMove) => void) {
    const c = new Contributions();
    const nav = new Nav(c);
    const items: Item[] = [
      { id: '1', label: 'Fix the login', meta: 'ACME-1', people: [{ name: 'Robin Example' }], fields: { state: 'todo', priority: 'high' } },
      { id: '2', label: 'Write the guide', meta: 'ACME-2', fields: { state: 'doing', priority: 'low' } },
    ];
    c.nodes.add({
      kind: 'collection',
      id: 'acme.issues',
      label: 'Issues',
      noun: 'issue',
      show: 'own',
      forms: ['list', 'board'],
      items: () => items,
      groupBy: [
        {
          id: 'state',
          label: 'Status',
          by: (it) => String(it.fields?.state ?? ''),
          lanes: () => [
            { value: 'todo', label: 'Todo', color: '#888888' },
            { value: 'doing', label: 'In progress' },
            { value: 'done', label: 'Done' },
          ],
        },
        { id: 'priority', label: 'Priority', by: (it) => String(it.fields?.priority ?? '') },
      ],
      ...(move ? { ops: { move, canMove: (_it: Item, to: ItemMove) => (to.group === 'done' ? 'Close it from its page' : true) } } : {}),
    });
    return { nav, s: nav.collection('acme.issues')! };
  }

  it('starts on its first form, and takes the one picked of those it offers', () => {
    const node = { forms: ['list', 'board'] as const };
    expect(formFor(node, { layout: 'workbench', place: 'stage' })).toBe('list');
    expect(formFor(node, { layout: 'workbench', place: 'stage', query: { form: 'board' } })).toBe('board');
    expect(formFor(node, { place: 'side', query: { form: 'board' } })).toBe('list');
    expect(formFor(node, { layout: 'workbench', query: { form: 'tiles' } })).toBe('list');
    expect(formFor({}, { layout: 'workbench' })).toBe('table');
  });

  it('groups by the lanes in order, empty ones too, and a board takes the first grouping', () => {
    const items: Item[] = [
      { id: '1', label: 'One', fields: { state: 'doing' } },
      { id: '2', label: 'Two', fields: { state: 'odd' } },
    ];
    const shape = { groupBy: [{ id: 'state', label: 'Status', by: (it: Item) => String(it.fields?.state), lanes: () => [{ value: 'todo', label: 'Todo' }, { value: 'doing', label: 'Doing' }] }] };
    expect(groupItems(items, shape, {})).toBeUndefined();
    const g = groupItems(items, shape, {}, 'board')!;
    expect(g.map((x) => [x.label, x.value, x.items.length])).toEqual([
      ['Todo', 'todo', 0],
      ['Doing', 'doing', 1],
      ['odd', 'odd', 1],
    ]);
  });

  it('offers its forms in a pane head’s menu', () => {
    const { s } = setup();
    const forms = queryMenu(s).filter((m) => m.group === 'form');
    expect(forms.map((m) => [m.label, m.icon])).toEqual([
      ['Show as list', 'check'],
      ['Show as board', undefined],
    ]);
    act(() => forms[1]!.run());
    expect(s.query().form).toBe('board');
  });

  it('switches between list and board from its query bar', async () => {
    const { s } = setup();
    const el = mount(() => <CollectionQuery state={s} form="bar" />);
    const seg = el.querySelector('[aria-label="Show as"]');
    expect(seg).not.toBeNull();
    const board = Array.from(seg!.querySelectorAll<HTMLElement>('button, [role="radio"]')).find((b) => /board/i.test(text(b)))!;
    act(() => board.click());
    await flush();
    expect(s.query().form).toBe('board');
  });

  it('draws its groups as columns with cards, and arranges only with Arrange on', async () => {
    const move = vi.fn();
    const { s } = setup(move);
    const el = mount(() => <Collection state={s} form="board" />);
    const cols = Array.from(el.querySelectorAll('[data-column]'));
    expect(cols.map((c) => c.getAttribute('aria-label'))).toEqual(['Todo, 1', 'In progress, 1', 'Done, 0']);
    expect(text(el.querySelector('[data-card="1"]')!)).toContain('ACME-1');
    expect(el.querySelector('[data-card="1"] [data-part="avatar-stack"]')).not.toBeNull();
    const board = el.querySelector<HTMLElement>('[data-part="board"]')!;
    expect(board.hasAttribute('data-arranging')).toBe(false);

    const arrange = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => text(b) === 'Arrange')!;
    act(() => arrange.click());
    await flush();
    expect(el.querySelector('[data-part="board"]')!.hasAttribute('data-arranging')).toBe(true);
    const card = (id: string) => el.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
    act(() => {
      card('1').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true }));
    });
    expect(move).toHaveBeenLastCalledWith(expect.objectContaining({ id: '1' }), { grouping: 'state', group: 'doing', before: '2' });
    // Refused by canMove: into Done.
    move.mockClear();
    act(() => {
      card('2').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true }));
    });
    expect(move).not.toHaveBeenCalled();

    const done = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => text(b) === 'Done')!;
    act(() => done.click());
    await flush();
    expect(el.querySelector('[data-part="board"]')!.hasAttribute('data-arranging')).toBe(false);
  });

  it('can’t be arranged while sorted', async () => {
    const { s } = setup(vi.fn());
    act(() => s.setQuery({ sort: { key: 'label', dir: 'asc' } }));
    const el = mount(() => <Collection state={s} form="board" />);
    const arrange = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => text(b) === 'Arrange')!;
    expect(arrange.disabled).toBe(true);
  });

  it('has no Arrange without a move', () => {
    const { s } = setup();
    const el = mount(() => <Collection state={s} form="board" />);
    expect(Array.from(el.querySelectorAll('button')).some((b) => text(b) === 'Arrange')).toBe(false);
  });
});

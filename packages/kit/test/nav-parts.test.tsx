// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Collection, Contributions, HeadActions, HeadRow, Nav, NavLevel, NavSet, PageHead, PageHeadSlots, foldItems, placeHead, queryMenu, queryNarrowed, sortPlaced, splitActions, useNav, type ActionItem, type HeadSearch, type HeadSlots, type Item, type NavForm, type PlacedTool, type Ref } from '../src/index.js';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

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

const tick = async () => {
  await flush();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  await flush();
};

const chat = (id: string): Ref => ({ kind: 'acme.chat', id });

function setup(count = 3) {
  const c = new Contributions();
  const nav = new Nav(c);
  const items: Item[] = Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `Chat ${i + 1}`, ref: chat(String(i + 1)), fields: { state: i % 2 ? 'done' : 'open' } }));
  const ops = { create: vi.fn(), rename: vi.fn() };
  c.nodes.add({ kind: 'page', id: 'acme.home', label: 'Overview', icon: 'house', render: () => 'home' });
  c.nodes.add({ kind: 'page', id: 'acme.keys', label: 'Keys', group: 'Access', render: () => 'keys' });
  c.nodes.add({
    kind: 'collection',
    id: 'acme.chats',
    label: 'Chats',
    noun: 'chat',
    show: 'inline',
    search: true,
    limit: 4,
    items: () => items,
    ops,
    filters: [
      { kind: 'folder', id: 'all', label: 'All' },
      { kind: 'folder', id: 'open', label: 'Open', match: (it) => it.fields?.state === 'open' },
    ],
  });
  c.nodes.add({ kind: 'page', id: 'acme.chat.main', for: 'acme.chat', label: 'Chat', render: () => 'chat' });
  return { c, nav, ops, items };
}

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

const LiveLevel = ({ nav, form }: { nav: Nav; form: NavForm }) => <NavLevel level={useNav(nav).level()} form={form} />;

describe('sparrow.nav-level@1', () => {
  it('draws the root as a sidebar of sections, and opens an entry', async () => {
    const { nav } = setup();
    const el = mount(() => <LiveLevel nav={nav} form="sidebar" />);
    const navEl = el.querySelector('[data-part="nav-level"]')!;
    expect(navEl.getAttribute('data-form')).toBe('sidebar');
    expect(Array.from(el.querySelectorAll('.sp-side__heading')).map(text)).toEqual(expect.arrayContaining(['Apps', 'Access']));
    const keys = Array.from(el.querySelectorAll<HTMLButtonElement>('.sp-side__open')).find((b) => text(b) === 'Keys')!;
    act(() => {
      keys.click();
    });
    await flush();
    expect(nav.location().stack).toEqual([{ node: 'acme.keys' }]);
    // The same row, kept across the move, so focus stays on it.
    expect(keys.isConnected).toBe(true);
    expect(keys.getAttribute('aria-current')).toBe('page');
  });

  it('lists an inline collection’s items under it, folds the rest, and opens one in place', async () => {
    const { nav } = setup(6);
    const el = mount(() => <LiveLevel nav={nav} form="sidebar" />);
    const coll = el.querySelector('[data-part="nav-collection"]')!;
    const rows = () => Array.from(coll.querySelectorAll('.sp-side__open')).map(text);
    expect(rows()).toEqual(['Chat 1', 'Chat 2', 'Chat 3', 'Chat 4']);
    const more = coll.querySelector<HTMLButtonElement>('.sp-side__more')!;
    expect(text(more)).toBe('Show 2 more');
    act(() => {
      more.click();
    });
    await flush();
    expect(rows()).toHaveLength(6);
    act(() => {
      Array.from(coll.querySelectorAll<HTMLButtonElement>('.sp-side__open')).find((b) => text(b) === 'Chat 5')!.click();
    });
    await flush();
    expect(nav.location().stack).toEqual([{ node: 'acme.chats', ref: chat('5') }]);
    expect(coll.querySelector('[aria-current="page"]') && text(coll.querySelector('.sp-side__row[data-current] .sp-side__open')!)).toBe('Chat 5');
  });

  it('searches an inline collection, switches its folders, and runs its New action', async () => {
    const { nav, ops } = setup(4);
    const el = mount(() => <LiveLevel nav={nav} form="sidebar" />);
    const coll = el.querySelector('[data-part="nav-collection"]')!;
    act(() => {
      coll.querySelector<HTMLButtonElement>('button[aria-label="Search Chats"]')!.click();
    });
    await flush();
    const input = coll.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      input.value = '3';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    expect(Array.from(coll.querySelectorAll('.sp-side__open')).map(text)).toEqual(['Chat 3']);
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(coll.querySelectorAll('.sp-side__open')).toHaveLength(4);
    const open = Array.from(coll.querySelectorAll<HTMLButtonElement>('.sp-nav-coll__folder')).find((b) => text(b).startsWith('Open'))!;
    expect(open.querySelector('.sp-nav-coll__count')?.textContent).toBe('2');
    act(() => {
      open.click();
    });
    await flush();
    expect(Array.from(coll.querySelectorAll('.sp-side__open')).map(text)).toEqual(['Chat 1', 'Chat 3']);
    act(() => {
      coll.querySelector<HTMLButtonElement>('button[aria-label="New chat"]')!.click();
    });
    expect(ops.create).toHaveBeenCalled();
  });

  it('renames an item inline from its menu', async () => {
    const { nav, ops } = setup(2);
    const el = mount(() => <LiveLevel nav={nav} form="sidebar" />);
    act(() => {
      nav.collection('acme.chats')!.startRename('2');
    });
    await flush();
    const input = el.querySelector<HTMLInputElement>('input[aria-label="Rename Chat 2"]')!;
    expect(input).not.toBeNull();
    act(() => {
      input.value = 'Plans';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await flush();
    expect(ops.rename).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }), 'Plans');
    expect(el.querySelector('input[aria-label="Rename Chat 2"]')).toBeNull();
    await tick();
  });

  it('draws a thing’s level with its way up and its switcher', async () => {
    const { c, nav } = setup();
    c.nodes.add({ kind: 'page', id: 'acme.chat.files', for: 'acme.chat', label: 'Files', render: () => 'files' });
    nav.collection('acme.chats')!.open({ id: '2', label: 'Chat 2', ref: chat('2') });
    const el = mount(() => <LiveLevel nav={nav} form="sidebar" />);
    expect(text(el.querySelector('.sp-side__name')!)).toBe('Chat 2');
    expect(el.querySelector('button[aria-label="Switch chat"]')).not.toBeNull();
    expect(Array.from(el.querySelectorAll('.sp-side__open')).map(text)).toEqual(['Chat', 'Files']);
    act(() => {
      el.querySelector<HTMLButtonElement>('.sp-side__up')!.click();
    });
    await flush();
    expect(nav.location().stack).toEqual([]);
  });

  it('draws the root as home tiles, an inline collection as a shelf of its own, the hub’s own screens last', () => {
    const { c, nav, ops } = setup(10);
    c.nodes.add({ kind: 'page', id: 'acme.settings', label: 'Settings', in: 'manage', render: () => 's' });
    const el = mount(() => <LiveLevel nav={nav} form="home" />);
    const shelves = Array.from(el.querySelectorAll('.sp-imm-shelf'));
    expect(shelves.map((s) => s.getAttribute('data-section'))).toEqual(['acme.chats', 'apps', 'group:Access', 'manage']);
    expect(text(shelves[0]!.querySelector('h2')!)).toBe('Chats');
    // Its latest items up to its limit, then its New action.
    expect(Array.from(shelves[0]!.querySelectorAll('.sp-imm-tile__label')).map(text)).toEqual(['Chat 1', 'Chat 2', 'Chat 3', 'Chat 4', 'New chat']);
    expect(Array.from(shelves[1]!.querySelectorAll('.sp-imm-tile__label')).map(text)).toEqual(['Overview']);
    act(() => {
      shelves[0]!.querySelector<HTMLButtonElement>('.sp-imm-tile--add')!.click();
    });
    expect(ops.create).toHaveBeenCalled();
  });

  it('draws the rail as tiles, each section in a box that folds', async () => {
    const { nav } = setup(2);
    const el = mount(() => <LiveLevel nav={nav} form="rail" />);
    const groups = () => Array.from(el.querySelectorAll('.sp-imm-rail__group')).map((g) => g.getAttribute('aria-label'));
    expect(groups()).toEqual(['Apps', 'Access']);
    act(() => {
      el.querySelector<HTMLButtonElement>('button[aria-label="Fold Access"]')!.click();
    });
    await flush();
    expect(groups()).toEqual(['Apps']);
    // A folded section is one tile with one icon, not a grid of its pages' icons.
    expect(el.querySelectorAll('.sp-imm-tab--folder[aria-label="Access"] svg.sp-icon')).toHaveLength(1);
    act(() => {
      el.querySelector<HTMLButtonElement>('.sp-imm-tab--folder[aria-label="Access"]')!.click();
    });
    await flush();
    expect(groups()).toEqual(['Apps', 'Access']);
  });
});

describe('foldItems', () => {
  it('shows the first items and the one shown wherever it is', () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ id: String(i), label: String(i) }));
    expect(foldItems(items, 3, false).shown.map((i) => i.id)).toEqual(['0', '1', '2']);
    expect(foldItems(items, 3, false, '5')).toMatchObject({ more: 2 });
    expect(foldItems(items, 3, false, '5').shown.map((i) => i.id)).toEqual(['0', '1', '2', '5']);
    expect(foldItems(items, 3, true).more).toBe(0);
  });
});

describe('sparrow.nav-set@1', () => {
  it('draws the things open as tabs that switch and close', () => {
    const open = vi.fn();
    const close = vi.fn();
    const el = mount(() => (
      <NavSet
        form="rail"
        entry={{ kind: 'set', id: 'acme.open', label: 'Open files', items: [{ id: 'a', label: 'a.ts' }, { id: 'b', label: 'b.ts', dirty: true }], active: 'a', open, close }}
      />
    ));
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(Array.from(tabs).map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    act(() => {
      tabs[1]!.click();
    });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
    act(() => {
      el.querySelector<HTMLButtonElement>('button[aria-label="Close a.ts"]')!.click();
    });
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });
});

describe('sparrow.collection@1', () => {
  it('draws a collection as a page with its folders, and opens an item', async () => {
    const { nav } = setup(3);
    const s = nav.collection('acme.chats')!;
    const el = mount(() => <Collection state={s} form="list" />);
    expect(el.querySelector('[data-part="collection"]')).not.toBeNull();
    expect(el.querySelector('[data-part="collection-query"]')).not.toBeNull();
    expect(el.textContent).toContain('Chat 3');
    act(() => {
      s.setQuery({ folder: 'open' });
    });
    await flush();
    expect(el.textContent).not.toContain('Chat 2');
  });

  it('draws why its items could not be loaded, with a retry, in each form', () => {
    const c = new Contributions();
    const nav = new Nav(c);
    const retry = vi.fn();
    c.nodes.add({ kind: 'collection', id: 'acme.hosts', label: 'Hosts', noun: 'host', show: 'own', items: () => [], error: () => ({ title: 'Hosts could not be loaded', detail: 'offline', retry }) });
    const s = nav.collection('acme.hosts')!;
    expect(s.error()?.title).toBe('Hosts could not be loaded');
    for (const form of ['list', 'table', 'tiles'] as const) {
      const el = mount(() => <Collection state={s} form={form} />);
      expect(el.textContent).toContain('Hosts could not be loaded');
      expect(el.textContent).not.toContain('No hosts yet');
      const again = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => /retry/i.test(text(b)));
      if (again) act(() => { again.click(); });
    }
    expect(retry).toHaveBeenCalled();
  });

  it('draws the columns its function gives now, and again after a refresh', () => {
    const c = new Contributions();
    const nav = new Nav(c);
    let admin = false;
    const column = (key: string, title: string) => ({ key, title, value: (it: Item) => String(it.fields?.[key] ?? '') });
    c.nodes.add({
      kind: 'collection',
      id: 'acme.people',
      label: 'People',
      noun: 'person',
      show: 'own',
      layout: 'table',
      items: () => [{ id: 'a', label: 'Ada', fields: { email: 'ada@example.test' } }],
      columns: () => [column('name', 'Name'), ...(admin ? [column('email', 'Email')] : [])],
    });
    const s = nav.collection('acme.people')!;
    const el = mount(() => <Collection state={s} form="table" />);
    const heads = () => Array.from(el.querySelectorAll('thead th[data-col]')).map((h) => (h.getAttribute('data-col') ?? ''));
    expect(heads()).toEqual(['name']);
    expect(el.textContent).not.toContain('ada@example.test');
    admin = true;
    act(() => {
      s.refresh();
    });
    expect(heads()).toEqual(['name', 'email']);
    expect(el.textContent).toContain('ada@example.test');
  });

  it('keeps drawing a removed collection until its view goes', async () => {
    const c = new Contributions();
    const nav = new Nav(c);
    const drop = c.nodes.add({ kind: 'collection', id: 'acme.chats', label: 'Chats', noun: 'chat', show: 'own', search: true, items: () => [{ id: '1', label: 'Chat 1' }], filters: [{ kind: 'folder', id: 'all', label: 'All' }] });
    const s = nav.collection('acme.chats')!;
    const el = mount(() => <Collection state={s} form="list" />);
    act(() => {
      drop();
    });
    await expect(flush()).resolves.toBeUndefined();
    expect(s.node().noun).toBe('chat');
    void el;
  });
});

describe('queryMenu', () => {
  it('lists a collection’s folders and sort as menu items, checks the current ones, and changes the query', () => {
    const { c, nav } = setup(3);
    c.nodes.add({ kind: 'collection', id: 'acme.sorted', label: 'Sorted', noun: 'thing', show: 'own', items: () => [], sort: [{ key: 'size', label: 'Size' }] });
    const s = nav.collection('acme.chats')!;
    const items = queryMenu(s);
    expect(items.map((i) => i.label)).toEqual(['All', 'Open']);
    expect(items.map((i) => i.icon)).toEqual(['check', undefined]);
    expect(queryNarrowed(s)).toBe(false);
    act(() => items[1]!.run());
    expect(queryMenu(s).map((i) => i.icon)).toEqual([undefined, 'check']);
    // A folder other than the first narrows what shows.
    expect(queryNarrowed(s)).toBe(true);
    const sorted = nav.collection('acme.sorted')!;
    expect(queryMenu(sorted).map((i) => i.label)).toEqual(['Their own order', 'Sort by name', 'Sort by size']);
    act(() => queryMenu(sorted)[2]!.run());
    expect(sorted.query().sort).toEqual({ key: 'size', dir: 'asc' });
    expect(queryMenu(sorted)[2]!.label).toBe('Sort by size (ascending)');
  });
});

describe('PageHead', () => {
  it('draws in place outside a shell, in the shell’s slots inside one, and nowhere when the shell gives none', () => {
    const head = () => (
      <PageHead title={<span>Path</span>}>
        <button type="button">Refresh</button>
      </PageHead>
    );
    const plain = mount(head);
    expect(plain.querySelector('[data-part="page-head"]')!.textContent).toBe('PathRefresh');
    const title = document.createElement('div');
    const tools = document.createElement('div');
    document.body.append(title, tools);
    cleanups.push(() => {
      title.remove();
      tools.remove();
    });
    const shelled = mount(() => <PageHeadSlots slots={{ title, tools }}>{head()}</PageHeadSlots>);
    expect(shelled.querySelector('[data-part="page-head"]')).toBeNull();
    expect(title.textContent).toBe('Path');
    expect(tools.textContent).toBe('Refresh');
    const none = mount(() => <PageHeadSlots slots={null}>{head()}</PageHeadSlots>);
    expect(none.textContent).toBe('');
  });
});

describe('HeadActions', () => {
  it('shows the primary actions as icons and the rest in its menu, and hands a page’s actions to a shell that takes them', () => {
    const run = vi.fn();
    const items = [
      { label: 'Refresh', icon: 'refresh', primary: true, run },
      { label: 'Go to a folder', run },
      { label: 'Delete', danger: true, primary: true, run },
    ];
    const el = mount(() => <HeadActions items={items} label="Files actions" />);
    const names = Array.from(el.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Refresh', 'Files actions']);
    act(() => el.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!.click());
    expect(run).toHaveBeenCalledTimes(1);
    // A shell that takes the actions gets them, kept current, and they go when the page does.
    const taken: (ActionItem[] | undefined)[] = [];
    const slots: HeadSlots = { title: null, tools: null, actions: (a) => void taken.push(a) };
    const page = mount(() => (
      <PageHeadSlots slots={slots}>
        <PageHead actions={items} />
      </PageHeadSlots>
    ));
    expect(taken.at(-1)?.map((a) => a.label)).toEqual(['Refresh', 'Go to a folder', 'Delete']);
    expect(page.querySelector('button')).toBeNull();
    act(() => taken.at(-1)![0]!.run());
    expect(run).toHaveBeenCalledTimes(2);
    cleanups.pop()!();
    expect(taken.at(-1)).toBeUndefined();
  });
});

describe('PageHead search', () => {
  it('hands its search to a shell that takes it, kept current, and draws a field of its own otherwise', () => {
    const onChange = vi.fn();
    const taken: (HeadSearch | undefined)[] = [];
    const slots: HeadSlots = { title: null, tools: null, search: (x) => void taken.push(x) };
    mount(() => (
      <PageHeadSlots slots={slots}>
        <PageHead search={{ value: 'ho', onChange, placeholder: 'Find a file' }} />
      </PageHeadSlots>
    ));
    expect(taken.at(-1)).toMatchObject({ value: 'ho', placeholder: 'Find a file' });
    act(() => taken.at(-1)!.onChange('host'));
    expect(onChange).toHaveBeenCalledWith('host');
    cleanups.pop()!();
    expect(taken.at(-1)).toBeUndefined();
    const plain = mount(() => <PageHead search={{ value: '', onChange, placeholder: 'Find a file' }} />);
    expect(plain.querySelector('input[type="search"]')!.getAttribute('placeholder')).toBe('Find a file');
  });
});

describe('placeHead', () => {
  const icon = (place?: ActionItem['place']) => ({ width: 28, menu: true, ...(place ? { place } : {}) });
  it('keeps everything on the line while the room is unknown, and moves what wants width to a row that is always there', () => {
    const tool = { width: 200, place: { layout: 'row' as const } };
    expect(placeHead([icon(), tool], { row: 'fit' })).toEqual(['line', 'line']);
    expect(placeHead([icon(), tool], { row: 'always' })).toEqual(['line', 'row']);
  });

  it('gives the line to the highest priority first, then the lowest order, and sends the rest to the menu or the row', () => {
    const entries = [icon({ order: 1 }), icon({ priority: 1 }), icon(), { width: 120 }, { width: 60, place: { layout: 'row' as const, minWidth: 200 } }, icon({ layout: 'row' })];
    // 60px: the priority one, then the first with order 0; the third icon goes to the menu, the tools and the wide action to the row.
    expect(placeHead(entries, { room: 60, row: 'fit' })).toEqual(['menu', 'line', 'line', 'row', 'row', 'row']);
    // Room enough for a tool, but not for what a tool needs at least.
    expect(placeHead([{ width: 60, place: { minWidth: 200 } }], { room: 150, row: 'fit' })).toEqual(['row']);
    expect(placeHead([{ width: 60, place: { minWidth: 200 } }], { room: 250, row: 'fit' })).toEqual(['line']);
    // With no row, an action goes to the menu and a tool stays, squeezed.
    expect(placeHead([icon({ layout: 'row' }), { width: 300 }], { room: 10, row: 'none' })).toEqual(['menu', 'line']);
  });

  it('orders by `order`, keeping the given order among equals', () => {
    const items = [{ id: 'a', place: { order: 2 } }, { id: 'b' }, { id: 'c', place: { order: -1 } }, { id: 'd' }];
    expect(sortPlaced(items, (x) => x.place).map((x) => x.id)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('lets the actions with the highest priority keep their buttons, shown in their order', () => {
    const run = () => {};
    const items = [
      { label: 'Export', primary: true, place: { order: 1 }, run },
      { label: 'Refresh', primary: true, run },
      { label: 'Invite', primary: true, place: { priority: 1, order: 2 }, run },
    ];
    expect(splitActions(items, 2).buttons.map((a) => a.label)).toEqual(['Refresh', 'Invite']);
    expect(splitActions(items, 1).buttons.map((a) => a.label)).toEqual(['Invite']);
    const el = mount(() => <HeadActions items={items} label="More" max={1} />);
    expect(Array.from(el.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Invite', 'More']);
  });
});

describe('PageHead tools', () => {
  it('draws its tools in place outside a shell, and hands them as elements to a shell that places them, kept in the page', () => {
    const tools = [
      { id: 'role', node: <button type="button">Role</button>, place: { layout: 'row' as const, anchor: 'start' as const } },
      { id: 'zoom', node: <button type="button">Zoom</button>, place: { order: -1 } },
    ];
    const plain = mount(() => <PageHead tools={tools} />);
    expect(plain.querySelector('.sp-page-head__tools')!.textContent).toBe('ZoomRole');
    const taken: (PlacedTool[] | undefined)[] = [];
    const slots: HeadSlots = { title: null, tools: null, place: (t) => void taken.push(t) };
    const page = mount(() => (
      <PageHeadSlots slots={slots}>
        <PageHead tools={tools}>
          <span>Unsaved</span>
        </PageHead>
      </PageHeadSlots>
    ));
    expect(page.textContent).toBe('');
    const list = taken.at(-1)!;
    expect(list.map((t) => [t.id, t.place.layout, t.el.textContent])).toEqual([
      ['role', 'row', 'Role'],
      ['zoom', undefined, 'Zoom'],
      ['\u0000children', undefined, 'Unsaved'],
    ]);
    // The shell puts each where it wants: the row draws them from the start, the ones keeping to the end at its end.
    const row = mount(() => <HeadRow tools={list} label="Page tools" />);
    expect(row.querySelector('[data-part="head-row"]')!.getAttribute('aria-label')).toBe('Page tools');
    expect(row.querySelector('.sp-head-row__end')!.textContent).toBe('ZoomUnsaved');
    expect(row.textContent).toBe('RoleZoomUnsaved');
    cleanups.splice(-1)[0]!();
    cleanups.pop()!();
    expect(taken.at(-1)).toBeUndefined();
  });

  it('draws no row with nothing to show', () => {
    const el = mount(() => <HeadRow tools={[]} />);
    expect(el.querySelector('[data-part="head-row"]')).toBeNull();
  });
});

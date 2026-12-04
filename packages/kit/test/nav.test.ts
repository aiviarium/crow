// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { Contributions, Nav, bindNavKeys, combineBadges, keyTaken, matchEntries, typingIn, decodeLocation, encodeLocation, type Entry, type Item, type Ref } from '../src/index.js';

const host = (id: string): Ref => ({ kind: 'acme.host', id });
const job = (id: string): Ref => ({ kind: 'acme.job', id });
const chat = (id: string): Ref => ({ kind: 'acme.chat', id });
const page = (id: string, label: string, more: Record<string, unknown> = {}) => ({ kind: 'page' as const, id, label, render: () => label, ...more });

/**
 * Hosts are a collection with a page of its own; a host has Overview and Jobs (Run), Files (Storage) and Notes. A
 * host's jobs are a collection for the host. Chats are an inline collection. Settings is a subject in manage.
 */
function setup(store?: Map<string, string>) {
  const c = new Contributions();
  const nav = new Nav(c, store && { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) });
  const chats: Item[] = ['1', '2', '3'].map((x) => ({ id: x, label: `Chat ${x}`, ref: chat(x), fields: { model: x === '2' ? 'small' : 'large' } }));
  c.nodes.add({
    kind: 'collection',
    id: 'acme.hosts',
    label: 'Hosts',
    icon: 'server',
    noun: 'host',
    show: 'own',
    items: () => ['a', 'b', 'c'].map((x) => ({ id: x, label: `host-${x}`, icon: 'server', ref: host(x) })),
  });
  c.nodes.add(page('acme.keys', 'Keys', { group: 'Access' }));
  c.nodes.add({ kind: 'collection', id: 'acme.chats', label: 'Chats', noun: 'chat', show: 'inline', items: () => chats, filters: [{ kind: 'facet', id: 'model', label: 'Model', field: 'model' }] });
  c.nodes.add({ kind: 'subject', id: 'acme.settings', label: 'Settings', in: 'manage' });
  c.nodes.add(page('acme.general', 'General', { in: 'acme.settings', order: 1 }));
  c.nodes.add(page('acme.extra', 'Extra', { in: 'acme.settings', order: 2 }));
  c.nodes.add(page('acme.lost', 'Lost', { in: 'acme.nowhere' }));
  c.nodes.add(page('acme.host.overview', 'Overview', { for: 'acme.host', group: 'Run', order: 1 }));
  c.nodes.add({
    kind: 'collection',
    id: 'acme.host.jobs',
    label: 'Jobs',
    for: 'acme.host',
    group: 'Run',
    order: 2,
    noun: 'job',
    show: 'own',
    items: (_q, t) => ['1', '2'].map((x) => ({ id: `${t!.id}${x}`, label: `Job ${t!.id}${x}`, ref: job(`${t!.id}${x}`) })),
  });
  c.nodes.add(page('acme.host.files', 'Files', { for: 'acme.host', group: 'Storage', order: 3, covers: ['acme.activity'] }));
  c.nodes.add(page('acme.host.notes', 'Notes', { for: 'acme.host', order: 4 }));
  c.nodes.add(page('acme.job.main', 'Job', { for: 'acme.job' }));
  c.nodes.add(page('acme.chat.main', 'Chat', { for: 'acme.chat' }));
  c.panels.add({ id: 'acme.activity', label: 'Activity', render: () => 'a' });
  c.panels.add({ id: 'acme.details', label: 'Details', render: () => 'd' });
  return { c, nav, chats };
}

const ids = (nav: Nav) => nav.location().stack.map((s) => s.ref?.id ?? s.node);
const flat = (list: readonly Entry[]): Entry[] => list.flatMap((e) => (e.kind === 'section' ? [e, ...flat(e.entries)] : [e]));
const entry = (nav: Nav, id: string) => flat(nav.level().entries).find((e) => e.id === id)!;
const shownId = (nav: Nav) => {
  const s = nav.shown();
  return s.kind === 'empty' ? undefined : s.node.id;
};

describe('places drawn apart from the location', () => {
  it('lets a claim take moves to a place and leaves the location; a restore is never taken', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    const before = nav.location();
    const taken: string[][] = [];
    const drop = nav.claim((loc) => {
      if (loc.stack[0]?.node !== 'acme.settings') return false;
      taken.push(loc.stack.map((s) => s.page ?? s.node));
      return true;
    });
    nav.go('acme.extra');
    expect(taken).toEqual([['acme.extra']]);
    expect(nav.location()).toBe(before);
    // Its level is marked by the stack it is drawn at, and its entries open from there, through the claim.
    const at = [{ node: 'acme.settings', page: 'acme.extra' }];
    const level = nav.levelOf(at, 0);
    const list = flat(level.entries);
    expect(list.find((e) => e.id === 'acme.extra')).toMatchObject({ current: true });
    expect(list.find((e) => e.id === 'acme.general')).toMatchObject({ current: false });
    const general = list.find((e) => e.id === 'acme.general');
    if (general?.kind === 'page') general.open();
    expect(taken.at(-1)).toEqual(['acme.general']);
    expect(nav.location()).toBe(before);
    expect(nav.shownAt(at, 0)).toMatchObject({ kind: 'page', node: { id: 'acme.extra' } });
    nav.restore({ stack: at });
    expect(ids(nav)).toEqual(['acme.settings']);
    drop();
    nav.go('acme.hosts');
    nav.go('acme.general');
    expect(nav.location().stack[0]?.page).toBe('acme.general');
  });
});

describe('the tree and the root level', () => {
  it('lists manage, then what the hub offers, then each group; a node whose parent is gone is in manage', () => {
    const { nav } = setup();
    const lv = nav.level();
    expect(lv).toMatchObject({ key: 'root', depth: -1 });
    expect(lv.up).toBeUndefined();
    expect(lv.entries.map((e) => [e.kind, e.id])).toEqual([
      ['section', 'manage'],
      ['section', 'apps'],
      ['section', 'group:Access'],
    ]);
    const ids = (e: Entry) => (e.kind === 'section' ? e.entries.map((x) => x.id) : []);
    expect(ids(lv.entries[0]!)).toEqual(['acme.lost', 'acme.settings']);
    expect(ids(lv.entries[1]!)).toEqual(['acme.chats', 'acme.hosts']);
    expect(ids(lv.entries[2]!)).toEqual(['acme.keys']);
    expect(nav.pages().map((p) => [p.id, p.key])).toEqual([
      ['acme.lost', 1],
      ['acme.settings', 2],
      ['acme.chats', 3],
      ['acme.hosts', 4],
      ['acme.keys', 5],
    ]);
  });

  it('hides a node while its when is false', () => {
    const { c, nav } = setup();
    let on = false;
    c.nodes.add(page('acme.beta', 'Beta', { when: () => on }));
    expect(nav.pages().some((p) => p.id === 'acme.beta')).toBe(false);
    on = true;
    expect(nav.pages().some((p) => p.id === 'acme.beta')).toBe(true);
  });

  it('marks the entry shown, and goes home', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    expect(ids(nav)).toEqual(['acme.keys']);
    expect(entry(nav, 'acme.keys')).toMatchObject({ current: true, within: false });
    expect(entry(nav, 'group:Access')).toMatchObject({ current: true });
    nav.up();
    expect(ids(nav)).toEqual([]);
    expect(nav.shown().kind).toBe('empty');
    expect(nav.stops().behind[0]).toMatchObject({ label: 'Keys' });
    nav.back();
    expect(ids(nav)).toEqual(['acme.keys']);
    expect(nav.stops().ahead[0]).toMatchObject({ label: 'Home' });
  });

  it('gives an entry its actions as its menu, going to it first from elsewhere', async () => {
    const { c, nav } = setup();
    const ran: string[] = [];
    c.nodes.add(page('acme.builds', 'Builds', { actions: () => [{ label: 'New build', run: () => ran.push(nav.location().stack[0]!.node) }] }));
    nav.go('acme.keys');
    expect(entry(nav, 'acme.builds').kind === 'page' && (entry(nav, 'acme.builds') as { menu?: unknown[] }).menu?.length).toBe(1);
    (entry(nav, 'acme.builds') as { menu: { run: () => void }[] }).menu[0]!.run();
    expect(ids(nav)).toEqual(['acme.builds']);
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toEqual(['acme.builds']);
    expect(nav.actions().map((a) => a.label)).toEqual(['New build']);
  });
});

describe('subjects', () => {
  it('enters a subject as a level of its pages, and switches them in place', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.settings');
    expect(ids(nav)).toEqual(['acme.settings']);
    const lv = nav.level();
    expect(lv).toMatchObject({ depth: 0, title: 'Settings', up: { label: 'Home' } });
    expect(lv.entries.map((e) => e.id)).toEqual(['acme.general', 'acme.extra']);
    expect(shownId(nav)).toBe('acme.general');
    expect(entry(nav, 'acme.general')).toMatchObject({ current: true });
    nav.setPage('acme.extra');
    expect(shownId(nav)).toBe('acme.extra');
    expect(nav.here()).toEqual({ title: 'Extra', sub: 'Settings' });
    // Another page of the same subject is no new stop.
    expect(nav.stops().behind.map((s) => s.label)).toEqual(['Keys']);
    nav.level().up!.go();
    expect(ids(nav)).toEqual([]);
  });

  it('goes straight to a page of a subject', () => {
    const { nav } = setup();
    nav.go('acme.extra');
    expect(nav.location().stack).toEqual([{ node: 'acme.settings', page: 'acme.extra' }]);
    expect(shownId(nav)).toBe('acme.extra');
  });
});

describe('things', () => {
  it('opens an item of a collection as a level: up, switcher, grouped pages with keys', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    expect(shownId(nav)).toBe('acme.hosts');
    nav.collection('acme.hosts')!.open({ id: 'b', label: 'host-b', ref: host('b') });
    expect(ids(nav)).toEqual(['acme.hosts', 'b']);
    const lv = nav.level();
    expect(lv).toMatchObject({ depth: 1, title: 'host-b', icon: 'server', up: { label: 'Hosts' } });
    expect(lv.switcher!.noun).toBe('host');
    expect(lv.switcher!.collection.current()).toBe('b');
    expect(lv.entries.map((e) => [e.kind, e.id])).toEqual([
      ['section', 'group:Run'],
      ['section', 'group:Storage'],
      ['page', 'acme.host.notes'],
    ]);
    expect(nav.pages().map((p) => [p.id, p.key])).toEqual([
      ['acme.host.overview', 1],
      ['acme.host.jobs', 2],
      ['acme.host.files', 3],
      ['acme.host.notes', 4],
    ]);
    expect(shownId(nav)).toBe('acme.host.overview');
    expect(nav.here()).toMatchObject({ title: 'Overview', sub: 'host-b' });
  });

  it('switches a sibling in place and keeps the page shown', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    nav.setPage('acme.host.files');
    nav.level().switcher!.collection.open({ id: 'c', label: 'host-c', ref: host('c') });
    expect(ids(nav)).toEqual(['acme.hosts', 'c']);
    expect(nav.current()?.page).toBe('acme.host.files');
    // A sibling replaces: back goes to the collection, not to every host seen.
    nav.back();
    expect(ids(nav)).toEqual(['acme.hosts']);
  });

  it('opens a collection for a thing with the thing as its target, and its items under it', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    entry(nav, 'acme.host.jobs').kind === 'collection' && (entry(nav, 'acme.host.jobs') as { open: () => void }).open();
    const s = nav.shown();
    expect(s.kind === 'collection' && [s.node.id, s.target?.id, s.state.items().map((i) => i.id)]).toEqual(['acme.host.jobs', 'a', ['a1', 'a2']]);
    s.kind === 'collection' && s.state.open(s.state.items()[1]!);
    expect(ids(nav)).toEqual(['acme.hosts', 'a', 'a2']);
    expect(shownId(nav)).toBe('acme.job.main');
    // A job has one page: the host is still the level, and Jobs holds what is shown.
    expect(nav.level().depth).toBe(1);
    expect(entry(nav, 'acme.host.jobs')).toMatchObject({ current: false, within: true });
    const crumbs = nav.trail();
    expect(crumbs.map((c) => c.label)).toEqual(['Hosts', 'host-a', 'Job a2']);
    expect(crumbs[2]!.siblings!.target?.id).toBe('a');
    expect(crumbs[2]!.noun).toBe('job');
    crumbs[1]!.go!();
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
    // The trail of another place: none of it is current, and each crumb goes there.
    const other = nav.location().stack;
    nav.go('acme.hosts');
    const away = nav.trail(other);
    expect(away.map((c) => [c.label, c.current])).toEqual([['Hosts', false], ['host-a', false]]);
    away[1]!.go!();
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
  });

  it('hands a page or collection for a thing its thing: in its actions, its New and its layer', () => {
    const { c, nav } = setup();
    const seen: string[] = [];
    const Layer = (p: { target?: Ref }) => (seen.push(`layer:${p.target?.id}`), null);
    c.nodes.add({ kind: 'page', id: 'acme.host.memo', label: 'Memo', for: 'acme.host', render: () => null, layer: Layer, actions: (t) => [{ label: `Note on ${t?.id}`, run: () => {} }] });
    c.nodes.add({
      kind: 'collection',
      id: 'acme.host.keys',
      label: 'Keys',
      for: 'acme.host',
      noun: 'key',
      show: 'own',
      items: () => [],
      actions: (t) => [{ label: `Rotate on ${t?.id}`, run: () => {} }],
      ops: { create: (t) => seen.push(`create:${t?.id}`) },
    });
    nav.go('acme.hosts');
    nav.open(host('b'));
    nav.setPage('acme.host.memo');
    expect(nav.actions().map((a) => a.label)).toEqual(['Note on b']);
    expect(nav.layers().map((l) => [l.id, l.target?.id])).toEqual([['acme.host.memo', 'b']]);
    nav.setPage('acme.host.keys');
    const acts = nav.actions();
    expect(acts.map((a) => a.label)).toEqual(['New key', 'Rotate on b']);
    acts[0]!.run();
    expect(seen).toEqual(['create:b']);
  });

  it('redraws its readers on refresh without moving', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    const before = nav.location();
    const heard = vi.fn();
    const off = nav.subscribe(heard);
    nav.refresh();
    off();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(nav.location()).toEqual(before);
  });

  it('offers the panels the page shown does not cover, and drills a panel', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'), { page: 'acme.host.files' });
    expect(nav.panelsFor().map((p) => p.id)).toEqual(['acme.details']);
    nav.openPanel('acme.details', host('a'));
    nav.drillPanel(job('a1'));
    expect(nav.panelTarget()?.id).toBe('a1');
    nav.panelBack();
    expect(nav.panelTarget()?.id).toBe('a');
    nav.closePanel();
    expect(nav.panel()).toBeUndefined();
  });

  it('shows a thing at the side without moving', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'), { as: 'side' });
    expect(ids(nav)).toEqual(['acme.hosts']);
    expect(nav.side()?.ref?.id).toBe('a');
    const side = nav.shownAt([nav.side()!], 0);
    expect(side.kind === 'page' && side.node.id).toBe('acme.host.overview');
    nav.closeSide();
    expect(nav.side()).toBeUndefined();
  });

  it('drills into a collection item with pages of its own, and opens a one-page item beside the list', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    const hosts = nav.collection('acme.hosts')!;
    expect(nav.hasPages(host('b'))).toBe(true);
    hosts.open({ id: 'b', label: 'host-b', ref: host('b') }, { as: 'side' });
    expect(nav.side()).toBeUndefined();
    expect(ids(nav)).toEqual(['acme.hosts', 'b']);
    nav.go('acme.keys');
    const chats = nav.collection('acme.chats')!;
    expect(nav.hasPages(chat('2'))).toBe(false);
    chats.open(chats.items()[1]!, { as: 'side' });
    expect(nav.side()?.ref?.id).toBe('2');
    expect(chats.current()).toBe('2');
  });

  it('lists the pages of a kind in order, what the person removed too, and the one page of a chat', () => {
    const { nav } = setup();
    expect(nav.pagesOf('acme.host').map((n) => n.id)).toEqual(['acme.host.overview', 'acme.host.jobs', 'acme.host.files', 'acme.host.notes']);
    nav.hide('acme.host.jobs', true);
    expect(nav.pagesOf('acme.host').map((n) => n.id)).toContain('acme.host.jobs');
    expect(nav.pagesOf('acme.chat').map((n) => n.id)).toEqual(['acme.chat.main']);
    expect(nav.pagesOf('acme.none')).toEqual([]);
  });

  it('shows a thing opened beside the list with its pages, and opens it whole', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('b'), { from: 'acme.hosts', as: 'side' });
    expect(ids(nav)).toEqual(['acme.hosts']);
    expect(nav.collection('acme.hosts')!.current()).toBe('b');
    expect(nav.sidePages().map((p) => p.id)).toEqual(['acme.host.overview', 'acme.host.jobs', 'acme.host.files', 'acme.host.notes']);
    expect(nav.sidePage()).toBe('acme.host.overview');
    nav.setSidePage('acme.host.files');
    const shown = nav.shownAt([nav.side()!], 0);
    expect(shown.kind === 'page' && shown.node.id).toBe('acme.host.files');
    nav.expandSide();
    expect(nav.side()).toBeUndefined();
    expect(ids(nav)).toEqual(['acme.hosts', 'b']);
    expect(shownId(nav)).toBe('acme.host.files');
  });

  it('closes the side when the location moves elsewhere', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'), { from: 'acme.hosts', as: 'side' });
    nav.go('acme.keys');
    expect(nav.side()).toBeUndefined();
  });
});

describe('inline collections', () => {
  it('opens an item in the collection’s place, switching siblings without new stops', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    const chats = nav.collection('acme.chats')!;
    chats.open(chats.items()[0]!);
    expect(nav.location().stack).toEqual([{ node: 'acme.chats', ref: chat('1') }]);
    expect(shownId(nav)).toBe('acme.chat.main');
    expect(entry(nav, 'acme.chats')).toMatchObject({ current: false, within: true });
    expect(chats.current()).toBe('1');
    chats.open(chats.items()[2]!);
    expect(nav.location().stack).toEqual([{ node: 'acme.chats', ref: chat('3') }]);
    expect(nav.stops().behind.map((s) => s.label)).toEqual(['Keys']);
    expect(nav.trail().map((c) => [c.label, c.noun])).toEqual([['Chat 3', 'chat']]);
  });

  it('filters by its query, keeps the query but not the search, and counts nothing it hides', () => {
    const store = new Map<string, string>();
    const { nav } = setup(store);
    const chats = nav.collection('acme.chats')!;
    chats.setQuery({ text: '3' });
    expect(chats.items().map((i) => i.id)).toEqual(['3']);
    chats.setQuery({ text: '', facets: { model: ['large'] } });
    expect(chats.items().map((i) => i.id)).toEqual(['1', '3']);
    expect(JSON.parse(store.get('sparrow.ui.query.acme.chats|')!)).toEqual({ facets: { model: ['large'] } });
    chats.setQuery({ text: 'x' });
    expect(JSON.parse(store.get('sparrow.ui.query.acme.chats|')!).text).toBeUndefined();
    // A new Nav on the same store starts with the kept query.
    const again = setup(store).nav.collection('acme.chats')!;
    expect(again.query()).toEqual({ facets: { model: ['large'] } });
  });
});

describe('collection operations', () => {
  function withOps() {
    const { c, nav } = setup();
    const items: Item[] = [
      { id: 'p', label: 'Plan', ref: chat('p') },
      { id: 'q', label: 'Query', ref: chat('q'), archived: true },
    ];
    const ops = {
      create: vi.fn(),
      rename: vi.fn(),
      remove: vi.fn(async () => {}),
      archive: vi.fn(),
      pin: vi.fn(),
    };
    c.nodes.add({
      kind: 'collection',
      id: 'acme.threads',
      label: 'Threads',
      noun: 'thread',
      show: 'inline',
      items: () => items,
      ops,
      filters: [{ kind: 'toggle', id: 'archived', label: 'Archived', reveals: (it) => !!it.archived }],
      bulk: () => [{ label: 'Export', run: (its) => ops.rename(its[0], 'exported') }],
    });
    const toast = vi.fn();
    const confirm = vi.fn(async () => true);
    nav.setAsk({ toast, confirm });
    return { nav, ops, toast, confirm, s: nav.collection('acme.threads')! };
  }

  it('hides archived items until their toggle is on', () => {
    const { s } = withOps();
    expect(s.items().map((i) => i.id)).toEqual(['p']);
    s.setQuery({ toggles: ['archived'] });
    expect(s.items().map((i) => i.id)).toEqual(['p', 'q']);
  });

  it('gives a New action, and an item menu from its operations', () => {
    const { s, ops } = withOps();
    expect(s.actions()[0]).toMatchObject({ label: 'New thread', primary: true });
    s.actions()[0]!.run();
    expect(ops.create).toHaveBeenCalled();
    const menu = s.itemMenu(s.items()[0]!);
    expect(menu.map((m) => m.label)).toEqual(['Rename', 'Pin', 'Archive', 'Remove']);
    menu[0]!.run();
    expect(s.renaming()).toBe('p');
    s.commitRename(s.items()[0]!, '  Plan B ');
    expect(ops.rename).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), 'Plan B');
    expect(s.renaming()).toBeUndefined();
    menu[2]!.run();
    expect(ops.archive).toHaveBeenCalledWith([expect.objectContaining({ id: 'p' })], true);
  });

  it('asks before removing, or offers Undo when it can restore', async () => {
    const { s, ops, toast, confirm, nav } = withOps();
    s.itemMenu(s.items()[0]!).find((m) => m.label === 'Remove')!.run();
    await new Promise((r) => setTimeout(r, 0));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove Plan?', danger: true }));
    expect(ops.remove).toHaveBeenCalledTimes(1);
    const restore = vi.fn();
    (nav.node('acme.threads') as { ops: Record<string, unknown> }).ops.restore = restore;
    s.itemMenu(s.items()[0]!).find((m) => m.label === 'Remove')!.run();
    await new Promise((r) => setTimeout(r, 0));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Removed Plan' }));
    toast.mock.calls[0]![0].action.run();
    expect(restore).toHaveBeenCalled();
  });

  it('runs bulk actions on the items selected', () => {
    const { s, ops } = withOps();
    s.select(['p']);
    expect(s.bulk().map((b) => b.label)).toEqual(['Export', 'Archive', 'Remove']);
    s.bulk()[0]!.run();
    expect(ops.rename).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), 'exported');
  });
});

describe('trail and stops', () => {
  it('lists stops behind and ahead, jumps, and saves and loads the history', () => {
    const { c, nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.open(host('a'));
    const { behind, ahead } = nav.stops();
    expect(behind.map((s) => s.label)).toEqual(['Hosts', 'Keys']);
    expect(ahead).toEqual([]);
    behind[1]!.go();
    expect(ids(nav)).toEqual(['acme.keys']);
    expect(nav.stops().ahead.map((s) => s.label)).toEqual(['Hosts', 'host-a']);
    const saved = nav.save();
    const other = new Nav(c);
    expect(other.load(saved)).toBe(true);
    expect(ids(other)).toEqual(['acme.keys']);
    other.forward();
    expect(ids(other)).toEqual(['acme.hosts']);
    expect(other.load('nope')).toBe(false);
  });

  it('keeps the page and the query in an encoded location', () => {
    const loc = { stack: [{ node: 'acme.hosts', q: { text: 'a' } }, { node: 'acme.hosts', ref: host('a'), page: 'acme.host.files' }] };
    expect(decodeLocation(encodeLocation(loc))).toEqual(loc);
  });

  it('changes the query of the collection shown without a new stop', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.setQuery({ text: 'b' });
    expect(nav.current()?.q).toEqual({ text: 'b' });
    const s = nav.shown();
    expect(s.kind === 'collection' && s.state.items().map((i) => i.id)).toEqual(['b']);
    expect(nav.stops().behind.map((x) => x.label)).toEqual(['Keys']);
  });

  it('binds the history and page keys', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.open(host('a'));
    const off = bindNavKeys(nav, window);
    const key = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent('keydown', { ...init, cancelable: true }));
    key({ key: '3', ctrlKey: true });
    expect(nav.current()?.page).toBe('acme.host.files');
    key({ key: '[', metaKey: true });
    expect(ids(nav)).toEqual(['acme.hosts']);
    key({ key: 'ArrowRight', altKey: true });
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
    window.dispatchEvent(new MouseEvent('mouseup', { button: 3 }));
    expect(ids(nav)).toEqual(['acme.hosts']);
    off();
    key({ key: ']', metaKey: true });
    expect(ids(nav)).toEqual(['acme.hosts']);
  });

  it('leaves keys typed into a text field or editable to the field', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.open(host('a'));
    const off = bindNavKeys(nav, window);
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    const fields = [document.createElement('input'), document.createElement('textarea'), editable];
    document.body.append(...fields);
    for (const el of fields) {
      for (const init of [{ key: '2', ctrlKey: true }, { key: '[', ctrlKey: true }, { key: ']', metaKey: true }, { key: 'ArrowLeft', altKey: true }]) {
        const ev = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        expect(ev.defaultPrevented, `${el.tagName} ${init.key}`).toBe(false);
      }
    }
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
    expect(nav.current()?.page).not.toBe('acme.host.files');
    // A checkbox is not a text field: the keys are the shell's.
    const box = document.createElement('input');
    box.type = 'checkbox';
    document.body.append(box);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: '[', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(ids(nav)).toEqual(['acme.hosts']);
    off();
    document.body.innerHTML = '';
  });

  it('leaves a key that a handler before it took', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    const off = bindNavKeys(nav, window);
    const view = document.createElement('div');
    view.tabIndex = 0;
    document.body.append(view);
    view.addEventListener('keydown', (e) => e.preventDefault());
    view.dispatchEvent(new KeyboardEvent('keydown', { key: '[', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(ids(nav)).toEqual(['acme.hosts']);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '[', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(ids(nav)).toEqual(['acme.keys']);
    off();
    document.body.innerHTML = '';
  });

  it('leaves keys inside a menu or dialog, and any key while a menu is open', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.open(host('a'));
    const off = bindNavKeys(nav, window);
    const send = (el: Element, init: KeyboardEventInit) => {
      const ev = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev;
    };
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('div');
    menu.append(item);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const inDialog = document.createElement('button');
    dialog.append(inDialog);
    document.body.append(menu, dialog);
    for (const el of [item, inDialog]) {
      expect(send(el, { key: '[', ctrlKey: true }).defaultPrevented).toBe(false);
      expect(send(el, { key: '2', ctrlKey: true }).defaultPrevented).toBe(false);
    }
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
    // A menu open over the page holds the keys wherever focus is.
    menu.setAttribute('data-open', '');
    expect(keyTaken(new KeyboardEvent('keydown', { key: '[' }))).toBe(true);
    send(document.body, { key: '[', ctrlKey: true });
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
    menu.remove();
    dialog.remove();
    expect(keyTaken(new KeyboardEvent('keydown', { key: '[' }))).toBe(false);
    send(document.body, { key: '[', ctrlKey: true });
    expect(ids(nav)).toEqual(['acme.hosts']);
    off();
    document.body.innerHTML = '';
  });

  it('tells text fields and editables from other targets', () => {
    const make = (tag: string, attrs: Record<string, string> = {}) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      document.body.append(el);
      return el;
    };
    expect(typingIn(make('input'))).toBe(true);
    expect(typingIn(make('input', { type: 'search' }))).toBe(true);
    expect(typingIn(make('textarea'))).toBe(true);
    expect(typingIn(make('select'))).toBe(true);
    expect(typingIn(make('div', { contenteditable: 'true' }))).toBe(true);
    expect(typingIn(make('input', { type: 'checkbox' }))).toBe(false);
    expect(typingIn(make('button'))).toBe(false);
    expect(typingIn(document.body)).toBe(false);
    expect(typingIn(null)).toBe(false);
    document.body.innerHTML = '';
  });
});

describe('page keys in a field', () => {
  it('leaves Ctrl+1 to 9 in an editable to it, deep inside one too, and takes them elsewhere', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    const off = bindNavKeys(nav, window);
    const editor = document.createElement('div');
    editor.contentEditable = 'true';
    const word = document.createElement('b');
    editor.append(word);
    document.body.append(editor);
    for (const el of [editor, word]) {
      const ev = new KeyboardEvent('keydown', { key: '2', ctrlKey: true, bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(shownId(nav)).toBe('acme.host.overview');
    const ev = new KeyboardEvent('keydown', { key: '2', metaKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(shownId(nav)).toBe('acme.host.jobs');
    off();
    document.body.innerHTML = '';
  });
});

describe('collections whose items open beside', () => {
  it('opens an item in the panel it names, marks it while the panel shows it, and says which items go somewhere', () => {
    const { c, nav } = setup();
    c.nodes.add({
      kind: 'collection',
      id: 'acme.host.units',
      label: 'Units',
      for: 'acme.host',
      noun: 'unit',
      show: 'own',
      beside: 'acme.details',
      items: (_q, t) => ['x', 'y'].map((u) => ({ id: u, label: u, ref: { kind: 'acme.unit', id: `${t!.id}/${u}`, label: u } })),
    });
    nav.go('acme.hosts');
    nav.open(host('a'));
    const before = nav.location();
    const units = nav.collection('acme.host.units', host('a'))!;
    const y = units.items()[1]!;
    // A unit has no page of its own, yet it goes somewhere: its collection's panel.
    expect(units.leads(y)).toBe(true);
    expect(nav.collection('acme.host.jobs', host('a'))!.leads({ id: 'n', label: 'n', ref: { kind: 'acme.none', id: 'n' } })).toBe(false);
    units.open(y);
    expect(nav.panel()).toBe('acme.details');
    expect(nav.panelTarget()?.id).toBe('a/y');
    expect(nav.location()).toEqual(before);
    expect(units.current()).toBe('y');
    nav.closePanel();
    expect(units.current()).toBeUndefined();
  });
});

describe('purposes and the workspace', () => {
  it('passes a node purpose to its entry, and makes a thing with something to browse a workspace', () => {
    const { c, nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    // No node of a host is there to browse yet: no workspace.
    expect(nav.workspace()).toBeUndefined();
    c.nodes.add(page('acme.host.shell', 'Shell', { for: 'acme.host', purpose: 'browse', order: 5 }));
    expect(entry(nav, 'acme.host.shell')).toMatchObject({ purpose: 'browse' });
    expect(entry(nav, 'acme.host.notes')).not.toHaveProperty('purpose');
    expect(nav.workspace()).toMatchObject({ key: 'acme.hosts/acme.host:a', depth: 1, title: 'host-a', icon: 'server', ref: { kind: 'acme.host', id: 'a' } });
    // The root is never a workspace.
    nav.home();
    expect(nav.workspace()).toBeUndefined();
  });

  it('keeps the workspace while the location goes into a thing of it with pages of its own', () => {
    const { c, nav } = setup();
    c.nodes.add(page('acme.host.shell', 'Shell', { for: 'acme.host', purpose: 'browse' }));
    c.nodes.add(page('acme.job.log', 'Log', { for: 'acme.job' }));
    nav.go('acme.hosts');
    nav.open(host('a'));
    nav.setPage('acme.host.jobs');
    nav.open(job('a1'));
    expect(nav.level()).toMatchObject({ depth: 2, title: 'Job a1' });
    const s = nav.workspace()!;
    expect([s.depth, s.title]).toEqual([1, 'host-a']);
    expect(flat(s.level.entries).some((e) => e.id === 'acme.host.shell')).toBe(true);
  });

  it('leaves out a browse node that is not listed', () => {
    const { c, nav } = setup();
    c.nodes.add(page('acme.host.shell', 'Shell', { for: 'acme.host', purpose: 'browse', when: () => false }));
    nav.go('acme.hosts');
    nav.open(host('a'));
    expect(nav.workspace()).toBeUndefined();
  });
});

describe('names of things opened from a link', () => {
  const nameOf = (nav: Nav, ref: Ref) => nav.labelAt([{ node: 'acme.hosts', ref }], 0);

  it('names a thing its collection lists by the item, whatever the resolver knows', () => {
    const { c, nav } = setup();
    c.refLabels.add({ id: 'acme.host.name', for: 'acme.host', noun: 'Host', name: () => 'from the resolver' });
    expect(nameOf(nav, host('a'))).toBe('host-a');
  });

  it('names one it does not list by the resolver, else the ref, else the kind, else the id', () => {
    const { c, nav } = setup();
    expect(nameOf(nav, host('zz'))).toBe('zz');
    c.refLabels.add({ id: 'acme.host.noun', for: 'acme.host', noun: 'Host' });
    expect(nameOf(nav, host('zz'))).toBe('Host');
    expect(nameOf(nav, { ...host('zz'), label: 'Opened as' })).toBe('Opened as');
    let known: string | undefined;
    c.refLabels.add({ id: 'acme.host.name', for: 'acme.host', name: () => known });
    expect(nameOf(nav, host('zz'))).toBe('Host');
    known = 'studio-7';
    // Live: the resolver is asked again, and wins over the name the ref was opened with.
    expect(nameOf(nav, { ...host('zz'), label: 'Opened as' })).toBe('studio-7');
    expect(nav.nameOf(host('zz'))).toBe('studio-7');
    expect(nav.nameOf(job('9'), 'Details')).toBe('Details');
  });

  it('asks the next resolver when one has no answer or fails', () => {
    const { c, nav } = setup();
    c.refLabels.add({ id: 'acme.host.a', for: 'acme.host', order: 1, name: () => { throw new Error('not loaded'); } });
    c.refLabels.add({ id: 'acme.host.b', for: 'acme.host', order: 2, name: () => undefined });
    c.refLabels.add({ id: 'acme.host.c', for: 'acme.host', order: 3, name: () => 'third' });
    expect(nameOf(nav, host('zz'))).toBe('third');
  });
});

describe('matchEntries', () => {
  const page = (id: string, label: string, keywords?: string[]): Entry => ({ kind: 'page', id, label, current: false, within: false, open: () => {}, ...(keywords ? { keywords } : {}) });
  const entries: Entry[] = [
    { kind: 'section', id: 'group:This app', label: 'This app', fold: 'closed', current: false, entries: [page('a', 'Appearance', ['theme', 'accent']), page('h', 'Hubs')] },
    page('about', 'About', ['version']),
  ];
  const labels = (es: Entry[]): string[] => es.flatMap((e) => (e.kind === 'section' ? [`[${e.label}]`, ...labels(e.entries)] : [e.label]));

  it('keeps the places whose name or keywords hold every word, in their sections, opened', () => {
    expect(labels(matchEntries(entries, 'accent'))).toEqual(['[This app]', 'Appearance']);
    expect(labels(matchEntries(entries, 'VERSION'))).toEqual(['About']);
    expect(labels(matchEntries(entries, 'theme hubs'))).toEqual([]);
    const s = matchEntries(entries, 'hub')[0]!;
    expect(s.kind === 'section' && s.fold).toBe('open');
  });

  it('keeps all of a section whose name matches, and everything for an empty search', () => {
    expect(labels(matchEntries(entries, 'this app'))).toEqual(['[This app]', 'Appearance', 'Hubs']);
    expect(matchEntries(entries, '  ')).toHaveLength(2);
  });
});

describe('combineBadges', () => {
  it('lets a failing or warning state win, then adds the counts, then takes another state', () => {
    const info = { tone: 'info' as const, label: 'Syncing' };
    const warn = { tone: 'warn' as const, label: 'Low disk' };
    const danger = { tone: 'danger' as const, label: 'A host is offline' };
    expect(combineBadges([])).toBeUndefined();
    expect(combineBadges([undefined, 0])).toBeUndefined();
    expect(combineBadges([2, undefined, 3])).toBe(5);
    expect(combineBadges([info, 2])).toBe(2);
    expect(combineBadges([info])).toBe(info);
    expect(combineBadges([2, warn, info])).toBe(warn);
    expect(combineBadges([warn, danger, 1])).toBe(danger);
    expect(combineBadges([danger, warn])).toBe(danger);
  });
});

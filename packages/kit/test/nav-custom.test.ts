// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  Contributions,
  Nav,
  NAV_PREFS_KEY,
  overAt,
  cleanCustom,
  isDefaultCustom,
  keepCustom,
  mergeOrder,
  placeKey,
  shiftKey,
  withGroup,
  withGroupLabel,
  withoutGroup,
  type Entry,
  type HubPrefs,
  type NavCustom,
  type Ref,
} from '../src/index.js';

const page = (id: string, label: string, more: Record<string, unknown> = {}) => ({ kind: 'page' as const, id, label, render: () => label, ...more });
const host = (id: string): Ref => ({ kind: 'acme.host', id });

/** Home and Settings at the root, Hosts and Keys in apps, Team and Activity groups, and a host with grouped pages. */
function setup() {
  const c = new Contributions();
  const nav = new Nav(c);
  c.nodes.add(page('hub.home', 'Home', { in: 'manage', purpose: 'home', order: -1 }));
  c.nodes.add({ kind: 'subject', id: 'settings', label: 'Settings', in: 'manage', purpose: 'configure' });
  c.nodes.add(page('settings.look', 'Appearance', { in: 'settings' }));
  c.nodes.add(page('settings.hubs', 'Hubs', { in: 'settings' }));
  c.nodes.add({ kind: 'collection', id: 'acme.hosts', label: 'Hosts', noun: 'host', show: 'own', items: () => ['a', 'b'].map((x) => ({ id: x, label: x, ref: host(x) })) });
  c.nodes.add(page('acme.keys', 'Keys', { order: 2 }));
  c.nodes.add(page('acme.people', 'People', { group: 'Team', order: 3 }));
  c.nodes.add(page('acme.roles', 'Roles', { group: 'Team', order: 4 }));
  c.nodes.add(page('acme.audit', 'Audit', { group: 'Activity', order: 5 }));
  c.nodes.add(page('acme.host.overview', 'Overview', { for: 'acme.host', group: 'Run', order: 1 }));
  c.nodes.add(page('acme.host.logs', 'Logs', { for: 'acme.host', group: 'Run', order: 2 }));
  c.nodes.add(page('acme.host.files', 'Files', { for: 'acme.host', group: 'Storage', order: 3 }));
  c.nodes.add(page('acme.host.notes', 'Notes', { for: 'acme.host', order: 4 }));
  return { c, nav };
}

/** A level's entries as text: a section's id with its entries' ids. */
const shape = (entries: readonly Entry[]): unknown[] => entries.map((e) => (e.kind === 'section' ? { [e.id]: shape(e.entries) } : e.id));
const root = (nav: Nav) => shape(nav.rootLevel().entries);

describe('merging an order with what modules contribute', () => {
  it('keeps the saved order, drops what is gone, and puts a new key after its neighbour', () => {
    expect(mergeOrder(['a', 'b', 'c'], undefined)).toEqual(['a', 'b', 'c']);
    expect(mergeOrder(['a', 'b', 'c'], ['c', 'a', 'b', 'gone'])).toEqual(['c', 'a', 'b']);
    // n comes after b in the module's order, so it follows b wherever the person put b.
    expect(mergeOrder(['a', 'b', 'n', 'c'], ['b', 'c', 'a'])).toEqual(['b', 'n', 'c', 'a']);
    // A new key with nothing before it goes first; two new ones keep their order.
    expect(mergeOrder(['n', 'm', 'a', 'b'], ['b', 'a'])).toEqual(['n', 'm', 'b', 'a']);
  });

  it('moves and places keys, and leaves a list alone where it can’t', () => {
    expect(shiftKey(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(shiftKey(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(placeKey(['a', 'b', 'c'], 'c', 'a', false)).toEqual(['c', 'a', 'b']);
    expect(placeKey(['a', 'b', 'c'], 'a', 'c', true)).toEqual(['b', 'c', 'a']);
    expect(placeKey(['a', 'b'], 'a', 'zz', true)).toEqual(['a', 'b']);
  });

  it('reads back only what an arrangement can hold', () => {
    expect(cleanCustom('nope')).toEqual({});
    expect(cleanCustom({ order: { apps: ['a', 3, 'a'] }, hidden: 'x', groups: { 'apps#mine:1': { label: ' Work ' }, 'apps#group:X': { label: 'bad' } }, opens: { n: 'keep', m: 'up' }, shows: { c: 'own' } })).toEqual({
      order: { apps: ['a'] },
      groups: { 'apps#mine:1': { label: 'Work' } },
      opens: { n: 'keep' },
      shows: { c: 'own' },
    });
    expect(isDefaultCustom({ order: {}, hidden: [] })).toBe(true);
  });

});

describe('where a drag would land', () => {
  it('goes into a group over its head or icon, and next to an entry by its half', () => {
    document.body.innerHTML = `<ul data-drop-into="apps"><li data-slot-in="root" data-slot-key="apps">Apps</li>
      <li data-slot-in="apps" data-slot-key="a">A</li></ul><button data-slot-in="root" data-slot-key="nodes" data-drop-into="nodes">M</button>`;
    const [head, a] = Array.from(document.querySelectorAll('li'));
    const icon = document.querySelector('button')!;
    a!.getBoundingClientRect = () => ({ top: 0, height: 20, left: 0, width: 100 }) as DOMRect;
    expect(overAt(head!, { x: 0, y: 0 }, false)).toMatchObject({ in: 'apps' });
    expect(overAt(head!, { x: 0, y: 0 }, false)?.key).toBeUndefined();
    expect(overAt(a!, { x: 0, y: 15 }, false)).toMatchObject({ in: 'apps', key: 'a', after: true });
    expect(overAt(icon, { x: 0, y: 0 }, false)).toMatchObject({ in: 'nodes' });
    // A group dragged goes next to another group, never into one.
    expect(overAt(icon, { x: 0, y: 0 }, true)).toMatchObject({ in: 'root', key: 'nodes' });
    expect(overAt(document.querySelector('ul')!, { x: 0, y: 0 }, true)).toBeUndefined();
    document.body.innerHTML = '';
  });
});

describe('a person’s arrangement of the navigation', () => {
  it('reorders the root’s sections and a section’s entries, keyed by ids', () => {
    const { nav } = setup();
    expect(root(nav)).toEqual([{ manage: ['hub.home', 'settings'] }, { apps: ['acme.hosts', 'acme.keys'] }, { 'group:Team': ['acme.people', 'acme.roles'] }, { 'group:Activity': ['acme.audit'] }]);
    expect(nav.moveSlot('root', 'apps#group:Activity', -1)).toBe(true);
    expect(nav.moveSlot('apps#group:Team', 'acme.roles', -1)).toBe(true);
    expect(nav.moveSlot('apps', 'acme.keys', -1)).toBe(true);
    expect(root(nav)).toEqual([{ manage: ['hub.home', 'settings'] }, { apps: ['acme.keys', 'acme.hosts'] }, { 'group:Activity': ['acme.audit'] }, { 'group:Team': ['acme.roles', 'acme.people'] }]);
    // At the ends it goes no further, so the key is left alone.
    expect(nav.moveSlot('apps', 'acme.keys', -1)).toBe(false);
    // The number keys follow.
    expect(nav.pages().map((p) => p.id).slice(2, 4)).toEqual(['acme.keys', 'acme.hosts']);
    expect(nav.custom().order).toMatchObject({ root: ['manage', 'apps', 'apps#group:Activity', 'apps#group:Team'] });
  });

  it('puts a node a module adds later next to its neighbour, keeping the arrangement', () => {
    const { c, nav } = setup();
    nav.moveSlot('apps', 'acme.keys', -1);
    c.nodes.add(page('acme.builds', 'Builds', { order: 1 }));
    // Builds follows Hosts in the module's order, so it follows Hosts where the person put it.
    expect(root(nav)[1]).toEqual({ apps: ['acme.keys', 'acme.hosts', 'acme.builds'] });
  });

  it('hides entries and groups but keeps them reachable, and never hides the app’s own places', () => {
    const { nav } = setup();
    nav.hide('acme.keys', true);
    nav.hide('apps#group:Activity', true);
    nav.hide('settings', true);
    nav.hide('manage', true);
    expect(root(nav)).toEqual([{ manage: ['hub.home', 'settings'] }, { apps: ['acme.hosts'] }, { 'group:Team': ['acme.people', 'acme.roles'] }]);
    nav.go('acme.keys');
    expect(nav.shown()).toMatchObject({ kind: 'page', node: { id: 'acme.keys' } });
    nav.hide('acme.keys', false);
    expect(root(nav)[1]).toEqual({ apps: ['acme.hosts', 'acme.keys'] });
  });

  it('moves a node to another section of its level, and back, but never to another level', () => {
    const { nav } = setup();
    expect(nav.moveNode('acme.keys', 'apps#group:Team')).toBe(true);
    expect(root(nav)).toContainEqual({ 'group:Team': ['acme.people', 'acme.roles', 'acme.keys'] });
    expect(nav.moveNode('acme.audit', 'manage')).toBe(true);
    expect(root(nav)[0]).toEqual({ manage: ['hub.home', 'settings', 'acme.audit'] });
    // Activity is empty now, so it is not drawn.
    expect(root(nav).some((s) => JSON.stringify(s).includes('Activity'))).toBe(false);
    expect(nav.moveNode('acme.keys', 'settings')).toBe(false);
    expect(nav.moveNode('settings', 'apps')).toBe(false);
    expect(nav.moveNode('acme.host.notes', 'kind:acme.host#group:Run')).toBe(true);
    // Back where its module has it: nothing is kept for it.
    expect(nav.moveNode('acme.keys', 'apps')).toBe(true);
    expect(nav.custom().moved).toEqual({ 'acme.audit': 'manage', 'acme.host.notes': 'kind:acme.host#group:Run' });
  });

  it('arranges a thing’s pages: its order picks the page it opens on, and a hidden page is skipped but still opens', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    expect(shape(nav.level().entries)).toEqual([{ 'group:Run': ['acme.host.overview', 'acme.host.logs'] }, { 'group:Storage': ['acme.host.files'] }, 'acme.host.notes']);
    nav.reorderSlots('kind:acme.host', ['acme.host.notes', 'kind:acme.host#group:Storage', 'kind:acme.host#group:Run']);
    expect(shape(nav.level().entries)).toEqual(['acme.host.notes', { 'group:Storage': ['acme.host.files'] }, { 'group:Run': ['acme.host.overview', 'acme.host.logs'] }]);
    nav.go('acme.hosts');
    nav.open(host('b'));
    expect(nav.here()).toMatchObject({ title: 'Notes' });
    nav.hide('acme.host.notes', true);
    nav.go('acme.hosts');
    nav.open(host('a'));
    expect(nav.here()).toMatchObject({ title: 'Files' });
    nav.open(host('b'), { from: 'acme.hosts', page: 'acme.host.notes' });
    expect(nav.here()).toMatchObject({ title: 'Notes' });
  });

  it('makes, names and removes groups of the person’s, sending their members back', () => {
    const { nav } = setup();
    const [c, key] = withGroup(nav.custom(), 'apps', 'Work');
    nav.setCustom(c);
    expect(key).toBe('apps#mine:1');
    expect(nav.arrangement('root').targets.map((t) => t.label)).toEqual(['Hub', 'Apps', 'Team', 'Activity', 'Work']);
    nav.moveNode('acme.hosts', key);
    nav.moveNode('acme.audit', key);
    expect(root(nav)).toContainEqual({ 'mine:1': ['acme.hosts', 'acme.audit'] });
    nav.setCustom(withGroupLabel(nav.custom(), key, 'Daily'));
    expect(nav.rootLevel().entries.find((e) => e.id === 'mine:1')).toMatchObject({ label: 'Daily' });
    nav.setCustom(withoutGroup(nav.custom(), key));
    expect(root(nav)).toEqual([{ manage: ['hub.home', 'settings'] }, { apps: ['acme.hosts', 'acme.keys'] }, { 'group:Team': ['acme.people', 'acme.roles'] }, { 'group:Activity': ['acme.audit'] }]);
  });

  it('pins tree nodes to the top of the root, where they go to their place', () => {
    const { nav } = setup();
    nav.pin('settings.hubs', true);
    nav.pin('acme.people', true);
    nav.pin('settings', true);
    nav.pin('acme.host.logs', true);
    const pinned = nav.rootLevel().entries[0]!;
    expect(shape([pinned])).toEqual([{ pinned: ['settings.hubs', 'acme.people'] }]);
    expect(nav.pages()[0]).toMatchObject({ id: 'settings.hubs', key: 1 });
    (pinned.kind === 'section' ? pinned.entries[0]! : pinned).kind === 'page' && (pinned as { entries: { open: () => void }[] }).entries[0]!.open();
    expect(nav.location().stack).toEqual([{ node: 'settings', page: 'settings.hubs' }]);
    expect(nav.rootLevel().entries[0]).toMatchObject({ entries: [{ id: 'settings.hubs', current: true }, { id: 'acme.people', current: false }] });
    nav.moveSlot('pinned', 'acme.people', -1);
    expect(nav.custom().pinned).toEqual(['acme.people', 'settings.hubs']);
    nav.pin('acme.people', false);
    expect(nav.pinned('acme.people')).toBe(false);
  });

  it('gives a level’s arrangement with hidden entries, its sections and where entries can go', () => {
    const { nav } = setup();
    nav.hide('acme.keys', true);
    nav.pin('acme.keys', true);
    const a = nav.arrangement('root');
    expect(a.items.map((x) => [x.key, x.kind === 'section' ? x.items.map((i) => i.key) : []])).toEqual([
      ['manage', ['hub.home', 'settings']],
      ['apps', ['acme.hosts', 'acme.keys']],
      ['apps#group:Team', ['acme.people', 'acme.roles']],
      ['apps#group:Activity', ['acme.audit']],
    ]);
    const apps = a.items[1]!;
    expect(apps.kind === 'section' && apps.items[1]).toMatchObject({ key: 'acme.keys', hidden: true, pinned: true, pinnable: true, in: 'apps' });
    const manage = a.items[0]!;
    expect(manage.kind === 'section' && manage.items.map((i) => i.kind === 'entry' && i.fixed)).toEqual([true, true]);
    expect(a.pinned.map((p) => p.key)).toEqual(['acme.keys']);
    const h = nav.arrangement('kind:acme.host');
    expect(h.targets.map((t) => t.key)).toEqual(['kind:acme.host', 'kind:acme.host#group:Run', 'kind:acme.host#group:Storage']);
    expect(nav.levelOfSlot('apps#group:Team')).toBe('root');
    expect(nav.levelOfSlot('kind:acme.host#group:Run')).toBe('kind:acme.host');
  });

  it('says what a group takes, as nodes and sections declare it, and why not', () => {
    const { c, nav } = setup();
    c.nodes.add({ kind: 'section', id: 'acme.tools', label: 'Tools', accepts: ['tool'] });
    c.nodes.add(page('acme.shell', 'Shell', { in: 'acme.tools', fits: ['tool', 'page'] }));
    expect(nav.canPlace('acme.keys', 'apps#group:Team')).toEqual({ ok: true });
    expect(nav.canPlace('acme.keys', 'acme.tools')).toEqual({ ok: false, reason: 'Tools doesn’t take Keys' });
    expect(nav.canPlace('acme.shell', 'apps')).toEqual({ ok: true });
    expect(nav.canPlace('acme.keys', 'kind:acme.host')).toEqual({ ok: false, reason: 'Keys belongs in Navigation' });
    expect(nav.canPlace('acme.host.notes', 'apps')).toMatchObject({ ok: false });
    expect(nav.canPlace('settings', 'apps')).toEqual({ ok: false, reason: 'Settings stays where it is' });
    c.nodes.add(page('acme.fixed', 'Fixed', { fixed: true }));
    expect(nav.canPlace('acme.fixed', 'manage')).toMatchObject({ ok: false });
    // A group moves among groups; an entry dropped on Pinned is pinned.
    expect(nav.canDrop({ in: 'root', key: 'apps#group:Team' }, { in: 'apps' })).toMatchObject({ ok: false });
    expect(nav.canDrop({ in: 'root', key: 'apps#group:Team' }, { in: 'root', key: 'manage' })).toEqual({ ok: true });
    expect(nav.canDrop({ in: 'apps', key: 'acme.keys' }, { in: 'pinned' })).toEqual({ ok: true });
    expect(nav.canDrop({ in: 'pinned', key: 'acme.keys' }, { in: 'apps' })).toMatchObject({ ok: false });
  });

  it('drops an entry next to another in another group, and a group among groups', () => {
    const { nav } = setup();
    expect(nav.drop({ in: 'apps', key: 'acme.keys' }, { in: 'apps#group:Team', key: 'acme.people', after: false })).toBe(true);
    expect(root(nav)).toContainEqual({ 'group:Team': ['acme.keys', 'acme.people', 'acme.roles'] });
    expect(nav.drop({ in: 'root', key: 'apps#group:Activity' }, { in: 'root', key: 'apps', after: false })).toBe(true);
    expect(root(nav).map((x) => Object.keys(x as object)[0])).toEqual(['manage', 'group:Activity', 'apps', 'group:Team']);
    expect(nav.drop({ in: 'apps', key: 'acme.hosts' }, { in: 'pinned' })).toBe(true);
    expect(nav.pinned('acme.hosts')).toBe(true);
    // Refused: nothing changes.
    const before = nav.custom();
    expect(nav.drop({ in: 'manage', key: 'settings' }, { in: 'apps' })).toBe(false);
    expect(nav.custom()).toBe(before);
  });

  it('nudges an entry past its neighbour and over a group’s edge into the next that takes it', () => {
    const { nav } = setup();
    expect(nav.nudge('apps', 'acme.keys', 1)).toBe(true);
    expect(root(nav)).toContainEqual({ 'group:Team': ['acme.keys', 'acme.people', 'acme.roles'] });
    expect(nav.nudge('apps#group:Team', 'acme.keys', 1)).toBe(true);
    expect(root(nav)).toContainEqual({ 'group:Team': ['acme.people', 'acme.keys', 'acme.roles'] });
    expect(nav.nudge('apps#group:Team', 'acme.keys', -1)).toBe(true);
    expect(nav.nudge('apps#group:Team', 'acme.keys', -1)).toBe(true);
    expect(root(nav)[1]).toEqual({ apps: ['acme.hosts', 'acme.keys'] });
    // A group moves past its neighbours.
    expect(nav.nudge('root', 'apps#group:Activity', -1)).toBe(true);
    expect(root(nav).map((x) => Object.keys(x as object)[0])).toEqual(['manage', 'apps', 'group:Activity', 'group:Team']);
  });

  it('offers to a group what it takes and doesn’t hold, adds it, and resets a group', () => {
    const { nav } = setup();
    nav.hide('acme.keys', true);
    expect(nav.candidates('apps').map((n) => n.id)).toEqual(['acme.keys', 'acme.people', 'acme.roles', 'acme.audit']);
    expect(nav.candidates('pinned').map((n) => n.id)).toContain('settings.look');
    nav.addTo('acme.keys', 'apps');
    expect(root(nav)[1]).toEqual({ apps: ['acme.hosts', 'acme.keys'] });
    nav.addTo('acme.audit', 'apps');
    expect(root(nav)[1]).toEqual({ apps: ['acme.hosts', 'acme.keys', 'acme.audit'] });
    nav.moveSlot('apps', 'acme.audit', -2);
    nav.hide('acme.hosts', true);
    nav.resetSlot('apps');
    expect(root(nav)[1]).toEqual({ apps: ['acme.hosts', 'acme.keys'] });
    expect(root(nav)).toContainEqual({ 'group:Activity': ['acme.audit'] });
  });

  it('opens and shows a place as the person picked, of the ways its kind and module allow', () => {
    const { c, nav } = setup();
    c.nodes.add({ kind: 'collection', id: 'acme.chats', label: 'Chats', noun: 'chat', show: 'inline', items: () => [] });
    c.nodes.add(page('acme.desk', 'Desk', { opens: 'split', opensAs: ['split', 'keep'] }));
    expect(nav.opening('acme.keys')).toEqual({ mode: 'tab', modes: ['tab', 'keep', 'split'] });
    expect(nav.opening('acme.chats')).toBeUndefined();
    nav.setOpening('acme.keys', 'keep');
    expect(nav.node('acme.keys')?.opens).toBe('keep');
    nav.setOpening('acme.desk', 'tab');
    expect(nav.opening('acme.desk')).toEqual({ mode: 'split', modes: ['split', 'keep'] });
    expect(nav.showing('acme.chats')).toEqual({ show: 'inline', shows: ['inline', 'own'] });
    nav.setShowing('acme.chats', 'own');
    expect(nav.node('acme.chats')).toMatchObject({ show: 'own' });
    expect(nav.opening('acme.chats')?.modes).toEqual(['tab', 'keep', 'split']);
    nav.setShowing('acme.chats', 'inline');
    expect(nav.custom().shows).toEqual({});
  });
});

/** A hub that keeps settings in memory, answering when told. */
function fakePrefs(initial?: unknown) {
  const kept = new Map<string, unknown>(initial === undefined ? [] : [[NAV_PREFS_KEY, initial]]);
  const pending: (() => void)[] = [];
  const prefs: HubPrefs = {
    has: (k) => k === NAV_PREFS_KEY,
    get: (k) => new Promise((resolve) => pending.push(() => resolve(kept.get(k)))),
    set: async (k, v) => void kept.set(k, v),
  };
  return { prefs, kept, answer: () => pending.splice(0).forEach((f) => f()) };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('keeping the arrangement', () => {
  it('reads the device’s copy at once and writes changes back to it', () => {
    const store = new Map<string, string>([['k', JSON.stringify({ hidden: ['acme.keys'] })]]);
    const { nav } = setup();
    const keep = keepCustom(nav, { key: 'k', store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) } });
    expect(nav.custom()).toEqual({ hidden: ['acme.keys'] });
    nav.pin('acme.people', true);
    expect(JSON.parse(store.get('k')!)).toEqual({ hidden: ['acme.keys'], pinned: ['acme.people'] });
    keep.dispose();
  });

  it('takes the hub’s copy over the device’s, and sends the device’s to a hub that has none', async () => {
    const { nav } = setup();
    const store = new Map<string, string>([['k', JSON.stringify({ hidden: ['acme.keys'] })]]);
    const keep = keepCustom(nav, { key: 'k', store: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) } });
    const a = fakePrefs({ pinned: ['acme.people'] });
    keep.use(a.prefs);
    a.answer();
    await flush();
    expect(nav.custom()).toEqual({ pinned: ['acme.people'] });
    expect(JSON.parse(store.get('k')!)).toEqual({ pinned: ['acme.people'] });
    // A change goes to the hub too.
    nav.hide('acme.roles', true);
    expect(a.kept.get(NAV_PREFS_KEY)).toEqual({ pinned: ['acme.people'], hidden: ['acme.roles'] });

    const b = fakePrefs();
    keep.use(b.prefs);
    b.answer();
    await flush();
    expect(b.kept.get(NAV_PREFS_KEY)).toEqual({ pinned: ['acme.people'], hidden: ['acme.roles'] });
    keep.dispose();
  });

  it('keeps a change made before the hub answered, sending it instead', async () => {
    const { nav } = setup();
    const keep = keepCustom(nav, { key: 'k' });
    const a = fakePrefs({ pinned: ['acme.people'] });
    keep.use(a.prefs);
    nav.hide('acme.keys', true);
    a.answer();
    await flush();
    expect(nav.custom()).toEqual({ hidden: ['acme.keys'] });
    expect(a.kept.get(NAV_PREFS_KEY)).toEqual({ hidden: ['acme.keys'] });
    keep.dispose();
  });

  it('ignores a hub that doesn’t keep the key, and an answer after the hub went', async () => {
    const { nav } = setup();
    const keep = keepCustom(nav, { key: 'k' });
    const none: HubPrefs = { has: () => false, get: async () => ({ hidden: ['x'] }), set: async () => {} };
    keep.use(none);
    await flush();
    expect(nav.custom()).toEqual({});
    const a = fakePrefs({ hidden: ['acme.keys'] });
    keep.use(a.prefs);
    keep.use(undefined);
    a.answer();
    await flush();
    expect(nav.custom()).toEqual({});
    keep.dispose();
  });
});

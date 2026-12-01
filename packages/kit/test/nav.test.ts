// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Contributions, Nav, bindNavKeys, keyTaken, typingIn, decodeLocation, encodeLocation, type PlaceRecord, type Ref } from '../src/index.js';

const host = (id: string): Ref => ({ kind: 'acme.host', id });
const job = (id: string): Ref => ({ kind: 'acme.job', id });
const rec = (ref: Ref, label = ref.id): PlaceRecord => ({ id: ref.id, label, ref });

/** Hosts enter as scopes with Overview, Jobs and Files views in two lenses; a host's jobs drill in under Jobs. */
function setup(store?: Map<string, string>) {
  const c = new Contributions();
  const nav = new Nav(c, store && { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) });
  c.places.add({ id: 'acme.hosts', label: 'Hosts', icon: 'server', view: () => 'hosts', enters: true, noun: 'host', records: () => ['a', 'b', 'c'].map((x) => rec(host(x), `host-${x}`)) });
  c.places.add({ id: 'acme.keys', label: 'Keys', group: 'Access', view: () => 'keys' });
  c.places.add({ id: 'acme.recent', label: 'Recent', view: () => 'recent', entries: { limit: 2 }, records: () => [rec(job('9'), 'Job 9')] });
  c.places.add({ id: 'acme.audit', label: 'Audit', section: 'manage', view: () => 'audit' });
  c.places.add({ id: 'acme.extra', label: 'Extra', extends: 'settings', view: () => 'extra' });
  c.views.add({ id: 'acme.host.overview', for: 'acme.host', label: 'Overview', order: 1, render: () => 'o' });
  c.views.add({
    id: 'acme.host.jobs',
    for: 'acme.host',
    label: 'Jobs',
    order: 2,
    noun: 'job',
    entries: true,
    records: (t) => ['1', '2'].map((x) => rec(job(`${t.id}${x}`))),
    covers: ['acme.activity'],
    render: () => 'j',
  });
  c.views.add({ id: 'acme.host.files', for: 'acme.host', label: 'Files', order: 3, render: () => 'f' });
  c.views.add({ id: 'acme.host.notes', for: 'acme.host', label: 'Notes', order: 4, render: () => 'n' });
  c.views.add({ id: 'acme.job.main', for: 'acme.job', label: 'Job', render: () => 'job' });
  c.lenses.add({ id: 'acme.run', for: 'acme.host', label: 'Run', order: 1, views: ['acme.host.overview', 'acme.host.jobs'] });
  c.lenses.add({ id: 'acme.store', for: 'acme.host', label: 'Storage', order: 2, views: ['acme.host.files'] });
  c.panels.add({ id: 'acme.activity', label: 'Activity', render: () => 'a' });
  c.panels.add({ id: 'acme.details', label: 'Details', render: () => 'd' });
  return { c, nav };
}

const ids = (nav: Nav) => nav.location().stack.map((s) => s.ref?.id ?? s.place);

describe('scopes and the sidebar', () => {
  it('lists places by group, entries as sections, and manage last', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    const sb = nav.sidebar();
    expect(sb.key).toBe('places');
    expect(sb.sections.map((s) => s.id)).toEqual(['places', 'group:Access', 'place:acme.recent', 'manage']);
    expect(sb.sections[1]!.rows[0]).toMatchObject({ id: 'acme.keys', current: true });
    expect(sb.sections[2]).toMatchObject({ title: 'Recent', limit: 2 });
    sb.sections[2]!.rows[0]!.open();
    expect(ids(nav)).toEqual(['acme.recent', '9']);
    expect(nav.sidebar().sections[2]!.rows[0]!.current).toBe(true);
  });

  it('gives a place row its actions as its menu, going to the place first from elsewhere', async () => {
    const { c, nav } = setup();
    const ran: string[] = [];
    c.places.add({ id: 'acme.builds', label: 'Builds', view: () => 'builds', actions: () => [{ label: 'New build', run: () => ran.push(nav.location().stack[0]!.place) }] });
    nav.go('acme.keys');
    const row = () => nav.sidebar().sections[0]!.rows.find((r) => r.id === 'acme.builds')!;
    expect(row().menu!.map((m) => m.label)).toEqual(['New build']);
    expect(nav.sidebar().sections[1]!.rows[0]!.menu).toBeUndefined();
    row().menu![0]!.run();
    expect(ids(nav)).toEqual(['acme.builds']);
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toEqual(['acme.builds']);
  });

  it('enters a record as a scope: up, switcher, lens views and entries', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('b'));
    let sb = nav.sidebar();
    expect(nav.scopeIndex()).toBe(1);
    expect(sb).toMatchObject({ title: 'host-b', icon: 'server', up: { label: 'Hosts' } });
    expect(sb.switcher!.noun).toBe('host');
    expect(sb.switcher!.rows.map((r) => [r.id, r.current])).toEqual([['a', false], ['b', true], ['c', false]]);
    // One section per lens, headed by its name, then the view in no lens: the sidebar groups the views, so no lens
    // switch sits beside it.
    expect(sb.sections.map((x) => [x.id, x.title ?? '', !!x.current])).toEqual([
      ['lens:acme.run', 'Run', true],
      ['lens:acme.store', 'Storage', false],
      ['views', '', false],
    ]);
    expect(sb.sections.map((x) => x.rows.map((r) => r.id))).toEqual([['acme.host.overview', 'acme.host.jobs'], ['acme.host.files'], ['acme.host.notes']]);
    expect(sb.sections[0]!.rows[0]!.current).toBe(true);
    const jobs = sb.sections[0]!.rows[1]!;
    expect(jobs.entries!.map((r) => r.id)).toEqual(['b1', 'b2']);
    jobs.entries![1]!.open();
    expect(ids(nav)).toEqual(['acme.hosts', 'b', 'b2']);
    sb = nav.sidebar();
    expect(sb.title).toBe('host-b');
    expect(sb.sections[0]!.rows[1]).toMatchObject({ current: false, within: true });
    expect(sb.sections[0]!.rows[1]!.entries![1]!.current).toBe(true);
    // A view of another lens puts that lens on.
    sb.sections[1]!.rows[0]!.open();
    expect(nav.current()).toMatchObject({ view: 'acme.host.files', lens: 'acme.store' });
    expect(nav.lenses().find((l) => l.current)?.id).toBe('acme.store');
    expect(nav.sidebar().sections[1]).toMatchObject({ current: true, rows: [{ id: 'acme.host.files', current: true }] });
    nav.sidebar().switcher!.rows[2]!.open();
    expect(ids(nav)).toEqual(['acme.hosts', 'c']);
    nav.sidebar().up!.go();
    expect(ids(nav)).toEqual(['acme.hosts']);
  });

  it('offers the panels the shown view does not cover, and drills a panel', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'), { view: 'acme.host.jobs' });
    expect(nav.panelsFor().map((p) => p.id)).toEqual(['acme.details']);
    nav.openPanel('acme.details', host('a'));
    nav.drillPanel(job('a1'));
    nav.drillPanel(job('a1'));
    expect(nav.panelTrail().map((r) => r.id)).toEqual(['a', 'a1']);
    expect(nav.panelTarget()?.id).toBe('a1');
    nav.panelBack();
    expect(nav.panelTarget()?.id).toBe('a');
    nav.closePanel();
    expect(nav.panelTrail()).toEqual([]);
    nav.drillPanel(job('x'));
    expect(nav.panelTrail()).toEqual([]);
  });
});

describe('lenses', () => {
  it('switches lens without a new stop and remembers each lens view and drill', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    nav.setView('acme.host.jobs');
    nav.open(job('a2'), { as: 'push' });
    expect(nav.lenses().map((l) => [l.id, l.current, l.key])).toEqual([['acme.run', true, 1], ['acme.store', false, 2]]);
    expect(nav.putLens(2)).toBe(true);
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
    expect(nav.current()?.view).toBe('acme.host.files');
    expect(nav.viewsFor(nav.current()).map((v) => v.id)).toEqual(['acme.host.files', 'acme.host.notes']);
    expect(nav.putLens(3)).toBe(false);
    nav.setLens('acme.run');
    expect(ids(nav)).toEqual(['acme.hosts', 'a', 'a2']);
    expect(nav.location().stack[1]!.view).toBe('acme.host.jobs');
    nav.back();
    expect(ids(nav)).toEqual(['acme.hosts', 'a']);
  });

  it('follows the view: a view of another lens puts that lens on', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    nav.setView('acme.host.files');
    expect(nav.lensOf(nav.current())?.id).toBe('acme.store');
  });

  it('orders and hides lenses by the kept prefs', () => {
    const store = new Map<string, string>();
    const { nav } = setup(store);
    nav.setLensPrefs('acme.host', { order: ['acme.store', 'acme.run'], hidden: ['acme.run'] });
    expect(JSON.parse(store.get('sparrow.ui.lenses.acme.host')!)).toEqual({ order: ['acme.store', 'acme.run'], hidden: ['acme.run'] });
    nav.go('acme.hosts');
    nav.open(host('a'));
    expect(nav.lenses().map((l) => [l.id, l.hidden, l.key ?? 0])).toEqual([['acme.store', false, 1], ['acme.run', true, 0]]);
    expect(setup(store).nav.lensPrefs('acme.host').hidden).toEqual(['acme.run']);
  });
});

describe('trail and stops', () => {
  it('names each crumb and switches siblings', () => {
    const { nav } = setup();
    nav.go('acme.hosts');
    nav.open(host('a'));
    nav.setView('acme.host.jobs');
    nav.open(job('a1'), { as: 'push' });
    const t = nav.trail();
    expect(t.map((c) => [c.label, c.current, c.noun ?? ''])).toEqual([['Hosts', false, ''], ['host-a', false, 'host'], ['a1', true, 'job']]);
    expect(t[2]!.siblings!().map((r) => r.id)).toEqual(['a1', 'a2']);
    t[2]!.siblings!()[1]!.open();
    expect(ids(nav)).toEqual(['acme.hosts', 'a', 'a2']);
    nav.trail()[1]!.siblings!()[1]!.open();
    expect(ids(nav)).toEqual(['acme.hosts', 'b']);
    expect(nav.current()?.view).toBe('acme.host.jobs');
    nav.trail()[0]!.go!();
    expect(ids(nav)).toEqual(['acme.hosts']);
  });

  it('lists stops behind and ahead, jumps, and saves and loads the history', () => {
    const { c, nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.open(host('a'));
    nav.setView('acme.host.files');
    expect(nav.stops().behind.map((s) => s.label)).toEqual(['Hosts', 'Keys']);
    nav.stops().behind[1]!.go();
    expect(ids(nav)).toEqual(['acme.keys']);
    expect(nav.stops().ahead.map((s) => s.label)).toEqual(['Hosts', 'host-a']);
    const saved = nav.save();
    const other = new Nav(c);
    expect(other.load(saved)).toBe(true);
    expect(ids(other)).toEqual(['acme.keys']);
    other.forward();
    other.forward();
    expect(other.current()?.view).toBe('acme.host.files');
    expect(other.load('{"entries":[],"index":0}')).toBe(false);
    expect(other.load('nope')).toBe(false);
  });

  it('keeps the lens in an encoded location', () => {
    const loc = { stack: [{ place: 'acme.hosts' }, { place: 'acme.hosts', ref: host('a'), lens: 'acme.store', view: 'acme.host.files' }] };
    expect(decodeLocation(encodeLocation(loc))).toEqual(loc);
  });

  it('binds the history and lens keys', () => {
    const { nav } = setup();
    nav.go('acme.keys');
    nav.go('acme.hosts');
    nav.open(host('a'));
    const off = bindNavKeys(nav, window);
    const key = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent('keydown', { ...init, cancelable: true }));
    key({ key: '2', ctrlKey: true });
    expect(nav.current()?.view).toBe('acme.host.files');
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
    expect(nav.current()?.view).not.toBe('acme.host.files');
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

describe('place-root lenses', () => {
  /** Activity's root has Jobs and Audit; jobs drill in. A third view shows only while `on` is set. */
  function places(store?: Map<string, string>) {
    const { c, nav } = setup(store);
    let on = false;
    c.places.add({
      id: 'acme.activity',
      label: 'Activity',
      icon: 'activity',
      views: [
        { id: 'acme.activity.jobs', label: 'Jobs', icon: 'play', noun: 'job', records: () => ['1', '2', '3'].map((x) => rec(job(x), `Job ${x}`)), render: () => 'jobs' },
        { id: 'acme.activity.audit', label: 'Audit', render: () => 'audit' },
        { id: 'acme.activity.later', label: 'Later', when: () => on, render: () => 'later' },
      ],
    });
    return { c, nav, show: (v: boolean) => (on = v) };
  }
  const lensRow = (nav: Nav) => nav.lenses().map((l) => [l.id.split('.').pop(), l.current, l.key]);

  it('draws a place root through one of its views, offered as lenses with keys', () => {
    const { nav, show } = places();
    nav.go('acme.activity');
    expect(nav.current()).toEqual({ place: 'acme.activity', view: 'acme.activity.jobs' });
    expect(nav.viewsFor(nav.current()).map((v) => v.id)).toEqual(['acme.activity.jobs']);
    expect(lensRow(nav)).toEqual([['jobs', true, 1], ['audit', false, 2]]);
    show(true);
    expect(lensRow(nav).map((l) => l[0])).toEqual(['jobs', 'audit', 'later']);
    expect(nav.putLens(4)).toBe(false);
    expect(nav.putLens(2)).toBe(true);
    expect(nav.viewFor(nav.current())?.id).toBe('acme.activity.audit');
  });

  it('lists a place root’s views under its row in the sidebar while it is open', () => {
    const { nav } = places();
    const row = () => nav.sidebar().sections.flatMap((x) => x.rows).find((r) => r.id === 'acme.activity')!;
    nav.go('acme.keys');
    expect(row().entries).toBeUndefined();
    nav.go('acme.activity');
    expect(row().entries!.map((r) => [r.id.split('.').pop(), r.current])).toEqual([['jobs', true], ['audit', false]]);
    row().entries![1]!.open();
    expect(nav.current()).toEqual({ place: 'acme.activity', view: 'acme.activity.audit' });
    // Switching is a lens switch: back leaves the place.
    expect(nav.stops().behind.map((s) => s.label)).toEqual(['Keys']);
    nav.setLens('acme.activity.jobs');
    nav.open(job('2'));
    expect(row().entries![0]).toMatchObject({ current: false, within: true });
    row().entries![0]!.open();
    expect(ids(nav)).toEqual(['acme.activity']);
  });

  it('leaves Ctrl+1 to 9 in an editable to it, deep inside one too, and takes them elsewhere', () => {
    const { nav } = places();
    nav.go('acme.activity');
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
    expect(nav.viewFor(nav.current())?.id).toBe('acme.activity.jobs');
    const ev = new KeyboardEvent('keydown', { key: '2', metaKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(nav.viewFor(nav.current())?.id).toBe('acme.activity.audit');
    off();
    document.body.innerHTML = '';
  });

  it('switches lenses in place: back leaves the place, not the lens', () => {
    const { nav } = places();
    nav.go('acme.keys');
    nav.go('acme.activity');
    nav.setLens('acme.activity.audit');
    expect(nav.stops().behind.map((s) => s.label)).toEqual(['Keys']);
    nav.back();
    expect(ids(nav)).toEqual(['acme.keys']);
    nav.forward();
    expect(nav.current()?.view).toBe('acme.activity.audit');
  });

  it('puts the view in the trail and the history, and drills from its own records', () => {
    const { nav } = places();
    nav.go('acme.activity');
    expect(nav.trail()).toMatchObject([{ label: 'Activity', view: 'Jobs', current: true }]);
    nav.open(job('2'));
    expect(nav.trail()).toMatchObject([{ label: 'Activity', view: 'Jobs' }, { label: 'Job 2', noun: 'job' }]);
    expect(nav.stops().behind[0]).toMatchObject({ label: 'Activity', view: 'Jobs' });
    // The place's lenses stay on while drilled in; each lens keeps the drill under it.
    expect(lensRow(nav)).toEqual([['jobs', true, 1], ['audit', false, 2]]);
    nav.setLens('acme.activity.audit');
    expect(ids(nav)).toEqual(['acme.activity']);
    nav.setLens('acme.activity.jobs');
    expect(ids(nav)).toEqual(['acme.activity', '2']);
    nav.trail()[0]!.go!();
    expect(nav.current()).toEqual({ place: 'acme.activity', view: 'acme.activity.jobs' });
  });

  it('remembers the view last shown, across a reload too, and opens one by name', () => {
    const store = new Map<string, string>();
    const { nav } = places(store);
    nav.go('acme.activity');
    nav.setLens('acme.activity.audit');
    nav.go('acme.keys');
    nav.go('acme.activity');
    expect(nav.current()?.view).toBe('acme.activity.audit');
    const again = places(store).nav;
    again.go('acme.activity');
    expect(again.current()?.view).toBe('acme.activity.audit');
    again.go('acme.activity', { view: 'acme.activity.jobs' });
    expect(again.current()?.view).toBe('acme.activity.jobs');
    // A view that is not shown is not opened.
    again.go('acme.activity', { view: 'acme.activity.later' });
    expect(again.current()?.view).toBe('acme.activity.jobs');
  });

  it('keeps a place without views as it was', () => {
    const { nav } = places();
    nav.go('acme.keys');
    expect(nav.lenses()).toEqual([]);
    expect(nav.trail()[0]!.view).toBeUndefined();
    expect(nav.viewsFor(nav.current()).map((v) => v.id)).toEqual(['acme.keys']);
  });
});

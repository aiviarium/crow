// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { act } from 'react';
import {
  type HubPrefs,
  type Widget,
  type WidgetArea,
  type WidgetBoardState,
  type WidgetPlacement,
  type WidgetZoneDef,
  WidgetBoard,
  WidgetBoardActions,
  WidgetDashboard,
  WidgetRows,
  WidgetZone,
  cell,
  createWidgetBoard,
  keepWidgetLayout,
  moveWidget,
  newWidgetId,
  parseWidgetLayout,
  root,
  stepWidget,
  useCell,
  widgetLayoutJson,
  widgetVerdict,
} from '../src/index.js';
import { closeMenu } from '../src/menus.js';
import { mount, press, tick, until } from './widget-util.js';

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanup) c();
  cleanup = [];
  document.body.innerHTML = '';
});

const one = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];

const TYPES: Widget<string>[] = [
  { id: 'context', label: 'Context', icon: 'activity', heights: [160, 240], fits: ['chat'], needs: ['conversation'], render: (p) => <b data-form={p.form}>{p.context}</b> },
  { id: 'alerts', label: 'Alerts', icon: 'bell', fits: ['chat'], live: () => false, render: () => <b>alerts</b> },
  { id: 'screen', label: 'Screen', icon: 'monitor', fits: ['chat'], multiple: true, settings: [{ key: 'fps', kind: 'number', title: 'Frames', default: 30 }], render: (p) => <b>screen {String(p.config.fps)}</b> },
  { id: 'tiny', label: 'Tiny', icon: 'circle', fits: ['chat'], forms: ['tile'], render: () => <b>tiny</b> },
  { id: 'hosts', label: 'Hosts', icon: 'server', render: () => <b>hosts</b> },
];
const ZONES: WidgetZoneDef[] = [
  { id: 'side', label: 'Side', forms: ['card', 'line'], layout: 'column' },
  { id: 'bar', label: 'Bar', forms: ['chip', 'line'], layout: 'row' },
];
const AREA: WidgetArea = { id: 'chat', label: 'Chat', accepts: ['chat'], provides: ['conversation'], zones: ZONES };
const INITIAL: WidgetPlacement[] = [
  { id: 'context', zone: 'side' },
  { id: 'alerts', zone: 'side' },
];

function memory() {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), m };
}

function board(opts: { fit?: (z: string, w: number) => string; watch?: () => void } = {}) {
  const storage = memory();
  const store = keepWidgetLayout({ key: 'widgets', prefsKey: 'chat', device: storage });
  const b: WidgetBoardState<string> = createWidgetBoard<string>({
    area: AREA,
    widgets: () => TYPES,
    initial: INITIAL,
    store,
    context: () => 'c-1',
    hideEmpty: true,
    ...(opts.fit ? { fit: opts.fit } : {}),
  });
  const m = mount(() => {
    opts.watch?.();
    return (
      <WidgetBoard board={b}>
        <WidgetBoardActions board={b} />
        <WidgetZone board={b} zone="side" />
        <WidgetZone board={b} zone="bar" />
      </WidgetBoard>
    );
  });
  cleanup.push(m.dispose);
  return { b, storage };
}

const ids = (zone: string) => all(`[data-part=widget-zone][data-zone=${zone}] > [data-part=widget-item]`).map((e) => e.dataset.widgetId);

describe('the widget model', () => {
  test('moves a placement to the end of a zone or before another, and steps it by one', () => {
    const l: WidgetPlacement[] = [
      { id: 'a', zone: 'x' },
      { id: 'b', zone: 'y' },
      { id: 'c', zone: 'y' },
    ];
    expect(moveWidget(l, 'a', 'y').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(moveWidget(l, 'a', 'y', 'c').map((p) => `${p.id}:${p.zone}`)).toEqual(['b:y', 'a:y', 'c:y']);
    expect(stepWidget(l, [l[1]!, l[2]!], 'c', -1).map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });

  test('names a new instance after its type, numbered when the type is there already', () => {
    expect(newWidgetId([], 'screen')).toBe('screen');
    expect(newWidgetId([{ id: 'screen', zone: 'x' }], 'screen')).toBe('screen-2');
  });

  test('reads a stored layout back, keeping only well-formed placements', () => {
    const layout: WidgetPlacement[] = [{ id: 'a', zone: 'x', x: 1, y: 2, w: 3, h: 4, form: 'line', cfg: { on: true, mode: 'fast' } }];
    expect(parseWidgetLayout(JSON.stringify(widgetLayoutJson(layout)))).toEqual(layout);
    expect(parseWidgetLayout(layout)).toEqual(layout);
    expect(parseWidgetLayout('not json')).toBeUndefined();
    expect(parseWidgetLayout('{"id":"a"}')).toBeUndefined();
    expect(
      parseWidgetLayout(JSON.stringify([{ id: 'a', zone: 'x', form: 'huge', x: '1', cfg: [3] }, { id: 'a', zone: 'y' }, { zone: 'x' }, null])),
    ).toEqual([{ id: 'a', zone: 'x' }]);
  });

  test('says whether a widget goes in an area and a zone, by what it fits, needs and the forms it draws', () => {
    const [context, , , tiny, hosts] = TYPES as [Widget, Widget, Widget, Widget, Widget];
    expect(widgetVerdict(context, AREA)).toEqual({ ok: true });
    expect(widgetVerdict(hosts, AREA)).toEqual({ ok: false, reason: 'Hosts isn’t for Chat' });
    expect(widgetVerdict(context, { ...AREA, provides: [] })).toEqual({ ok: false, reason: 'Context needs a conversation' });
    expect(widgetVerdict(tiny, AREA, ZONES[0])).toEqual({ ok: false, reason: 'Tiny doesn’t fit in Side' });
    expect(widgetVerdict(tiny, AREA)).toEqual({ ok: false, reason: 'Tiny fits nowhere in Chat' });
    expect(widgetVerdict(hosts, { id: 'home', label: 'Home', zones: [{ id: 'g', label: 'Grid', forms: ['card'], layout: 'grid' }] })).toEqual({ ok: true });
  });
});

describe('sparrow.widget-board@1', () => {
  test("draws each zone's widgets in their zone's form, and leaves out an empty one outside editing", async () => {
    expect(root.parts.list().some((l) => l.name === 'sparrow.widget-board@1')).toBe(true);
    board();
    await tick();
    expect(one('[data-part=widget-board]')).toBeTruthy();
    expect(ids('side')).toEqual(['context']);
    expect(one('[data-widget-id=context] b').getAttribute('data-form')).toBe('card');
    // An empty bar takes no room until editing.
    expect(one('[data-zone=bar]').hasAttribute('data-empty')).toBe(true);
  });

  test('Edit widgets shows the empty widget too; a zone’s Add offers what fits it; reset and done end it', async () => {
    const { b } = board();
    await tick();
    expect(b.actions().map((a) => a.id)).toEqual(['widgets-edit']);
    expect(all('[data-part=widget-zone-add]')).toHaveLength(0);
    press(all('[data-part=widget-board-actions] button').find((x) => x.textContent?.includes('Edit widgets')));
    await tick();
    expect(b.editing()).toBe(true);
    expect(ids('side')).toEqual(['context', 'alerts']);
    expect(b.actions().map((a) => a.id)).toEqual(['widgets-reset', 'widgets-done']);
    // Each zone's Add offers what fits it, not placed yet or placed more than once: never what the area doesn't take.
    expect(b.addable('side').map((t) => t.id)).toEqual(['screen']);
    expect(b.addable('bar').map((t) => t.id)).toEqual(['screen']);
    press(one('[data-zone=bar] [data-part=widget-zone-add] button'));
    await tick();
    expect(all('[role=menuitem]').map((m) => m.textContent?.trim())).toEqual(['Screen']);
    press(all('[role=menuitem]')[0]);
    await until(() => b.settingsOf() === 'screen');
    expect(b.layout().map((p) => `${p.id}:${p.zone}`)).toEqual(['context:side', 'alerts:side', 'screen:bar']);
    // Its settings are the kit's form, and a change is the placement's.
    const fps = one('[data-part=widget-settings] input[type=number], [data-part=widget-settings] input');
    expect(fps).toBeTruthy();
    act(() => b.setConfig('screen', { fps: 60 }));
    await tick();
    expect(one('[data-widget-id=screen] b').textContent).toBe('screen 60');
    act(() =>
      b
        .actions()
        .find((a) => a.id === 'widgets-reset')!
        .run(),
    );
    expect(b.layout().map((p) => p.id)).toEqual(['context', 'alerts']);
    act(() => {
      press(all('[data-part=widget-board-actions] button').find((x) => x.textContent === 'Done'));
    });
    expect(b.editing()).toBe(false);
  });

  test('removing a widget from its menu takes it out of the layout', async () => {
    const { b } = board();
    await tick();
    act(() => {
      b.setEditing(true);
    });
    await tick();
    press(one('[data-widget-id=alerts] [data-part=menu]'));
    await tick();
    const remove = all('[role=menuitem]').find((m) => m.textContent?.includes('Remove'));
    expect(remove).toBeTruthy();
    press(remove);
    await tick(5);
    expect(b.layout().map((p) => p.id)).toEqual(['context']);
    expect(ids('side')).toEqual(['context']);
  });

  test("a widget moved to another zone takes that zone's form, and the layout is kept", async () => {
    const { b, storage } = board();
    await tick();
    act(() => {
      b.moveTo('context', 'bar');
    });
    await tick();
    expect(ids('bar')).toEqual(['context']);
    expect(one('[data-widget-id=context] b').getAttribute('data-form')).toBe('chip');
    // A chip opens its card: it's a button.
    expect(one('[data-widget-id=context] .sp-witem__press').tagName).toBe('BUTTON');
    const kept = parseWidgetLayout(storage.m.get('widgets') ?? null)!;
    expect(kept.find((p) => p.id === 'context')?.zone).toBe('bar');
  });

  test('while editing a click on a widget opens its settings, which move it', async () => {
    const { b } = board();
    await tick();
    act(() => {
      b.setEditing(true);
    });
    await tick();
    act(() => {
      one('[data-widget-id=context]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await tick(4);
    expect(b.settingsOf()).toBe('context');
    const settings = one('[data-part=widget-settings]');
    expect(settings.textContent).toContain('Context');
    expect(settings.textContent).toContain('Place');
  });

  test("a right click opens the widget's menu: settings, order, removal and Edit widgets", async () => {
    const { b } = board();
    await tick();
    act(() => {
      one('[data-widget-id=context]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    });
    await tick();
    const labels = all('[role=menuitem]').map((m) => m.textContent?.trim());
    expect(labels).toEqual(['Settings', 'Move earlier', 'Move later', 'Move to Bar', 'Edit widgets', 'Remove']);
    press(all('[role=menuitem]').find((m) => m.textContent?.includes('Settings')));
    await until(() => b.settingsOf() === 'context');
    expect(b.editing()).toBe(true);
  });

  test("fit shows a zone's widgets in another zone at a width, without changing the layout", async () => {
    const narrow = cell(false);
    const { b } = board({ fit: (z) => (narrow.peek() && z === 'side' ? 'bar' : z), watch: () => useCell(narrow) });
    await tick();
    act(() => narrow.set(true));
    await tick();
    expect(all('[data-zone=side]').length).toBe(0);
    expect(ids('bar')).toEqual(['context']);
    expect(b.layout()[0]!.zone).toBe('side');
  });

  test('a grid zone places new widgets in the first free cell and writes moves back', async () => {
    const b: WidgetBoardState<string> = createWidgetBoard<string>({
      area: { ...AREA, zones: [{ id: 'grid', label: 'Dashboard', forms: ['card'], layout: 'grid' }] },
      widgets: () => TYPES.map((w) => (w.id === 'screen' ? { ...w, size: { w: 6, h: 2 } } : w)),
      initial: [{ id: 'context', zone: 'grid', x: 0, y: 0, w: 6, h: 2 }],
      context: () => 'c-1',
    });
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetZone board={b} zone="grid" />
      </WidgetBoard>
    ));
    cleanup.push(m.dispose);
    await tick();
    act(() => {
      b.setEditing(true);
      b.add('screen');
    });
    await tick();
    expect(one('[data-part=widget-grid] [data-widget-id=screen]').getAttribute('data-grid')).toBe('6,0,6,2');
    act(() => {
      one('[data-part=widget-grid-item][data-widget-id=screen]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    act(() => {
      one('[data-part=widget-grid-item][data-widget-id=context]').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, shiftKey: true }),
      );
    });
    const ctx = b.layout().find((p) => p.id === 'context')!;
    expect([ctx.w, ctx.h]).toEqual([7, 2]);
  });
  test('while editing, a right click on a widget opens what its menu button does, in a column and on the grid', async () => {
    const b: WidgetBoardState<string> = createWidgetBoard<string>({
      area: { ...AREA, zones: [...ZONES, { id: 'grid', label: 'Dashboard', forms: ['card'], layout: 'grid' }] },
      widgets: () => TYPES,
      initial: [
        { id: 'context', zone: 'side' },
        { id: 'screen', zone: 'grid', x: 0, y: 0, w: 6, h: 2 },
      ],
      context: () => 'c-1',
    });
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetZone board={b} zone="side" />
        <WidgetZone board={b} zone="grid" />
      </WidgetBoard>
    ));
    cleanup.push(m.dispose);
    act(() => b.setEditing(true));
    await tick();
    const labels = () => all('[role=menuitem]').map((x) => x.textContent?.trim());
    // A card's menu sits in the row of tools under it, a grid widget's in the grid's: neither over the widget.
    expect(one('[data-zone=side] [data-widget-id=context] [data-part=widget-item-tools] [data-part=menu]')).toBeTruthy();
    expect(one('[data-part=widget-grid-item][data-widget-id=screen] > [data-part=widget-grid-tools] [data-part=menu]')).toBeTruthy();
    for (const [at, id] of [
      ['[data-zone=side] [data-widget-id=context] .sp-witem__body', 'context'],
      // The grid's veil takes the pointer while editing, so the click lands on it, not on the widget.
      ['[data-widget-id=screen] > .sp-wgrid__veil', 'screen'],
    ] as const) {
      act(() => {
        one(at).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
      });
      await tick();
      const context = labels();
      expect(context[0]).toBe('Settings');
      expect(context.at(-1)).toBe('Remove');
      act(() => closeMenu());
      await tick();
      press(one(`[data-widget-id=${id}] [data-part=menu]`));
      await tick();
      expect(labels()).toEqual(context);
      act(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await until(() => all('[role=menuitem]').length === 0);
    }
  });
});

describe('sparrow.widget-rows@1 and resizing', () => {
  test('a widget grown to a row draws in WidgetRows, and its zone keeps its place', async () => {
    const b: WidgetBoardState<string> = createWidgetBoard<string>({
      area: { id: 'chat', label: 'Chat', zones: [{ id: 'above', label: 'Above', forms: ['chip'], layout: 'row', grow: true }] },
      widgets: () => [{ id: 'approval', label: 'Approval', icon: 'bell', expands: () => true, render: (p) => <b data-form={p.form}>approve</b> }],
      initial: [{ id: 'approval', zone: 'above' }],
      context: () => 'c-1',
    });
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetRows board={b} zones={['above']} />
        <WidgetZone board={b} zone="above" />
      </WidgetBoard>
    ));
    cleanup.push(m.dispose);
    await tick();
    expect(one('[data-part=widget-rows] [data-widget-id=approval] b').getAttribute('data-form')).toBe('row');
    expect(ids('above')).toEqual([]);
  });

  test('resizing steps through the forms and the heights the type declares, and nothing else', async () => {
    const { b } = board();
    await tick();
    act(() => {
      b.setEditing(true);
    });
    await tick();
    expect(one('[data-widget-id=context] [data-part=widget-item-resize]')).toBeTruthy();
    act(() => {
      b.setSize('context', 'card', 160);
    });
    await tick();
    const item = one('[data-widget-id=context]');
    expect(item.style.height).toBe('160px');
    act(() => {
      b.setSize('context', 'card', 190);
    });
    await tick();
    expect(item.style.height).toBe('');
    act(() => {
      b.setSize('context', 'line');
    });
    await tick();
    expect(item.getAttribute('data-form')).toBe('line');
  });
});

describe('sparrow.widget-dashboard@1 and keeping a layout', () => {
  test('draws an area whole, its empty state until something is placed, and the edit bar while editing', async () => {
    const b = createWidgetBoard<string>({
      area: { id: 'home', label: 'Home', zones: [{ id: 'grid', label: 'Dashboard', forms: ['card'], layout: 'grid' }] },
      widgets: () => TYPES,
      initial: [],
      context: () => 'x',
    });
    const m = mount(() => <WidgetDashboard board={b} empty={<p data-empty="">Nothing yet</p>} />);
    cleanup.push(m.dispose);
    await tick();
    expect(one('[data-empty]').textContent).toBe('Nothing yet');
    act(() => b.setEditing(true));
    await tick();
    expect(one('[data-part=widget-edit-bar]').textContent).toContain('Done');
    // The grid's Add offers what Home takes: Hosts, a dashboard widget, and nothing of a chat's.
    expect(b.addable('grid').map((w) => w.id)).toEqual(['hosts']);
    act(() => void b.add('hosts', 'grid'));
    act(() => b.actions().find((a) => a.id === 'widgets-done')!.run());
    await tick();
    expect(one('[data-widget-id=hosts] b').textContent).toBe('hosts');
    expect(all('[data-part=widget-edit-bar]')).toHaveLength(0);
  });

  test('keeps a layout on the device and the hub, follows the hub’s, and shares it with a space', async () => {
    const kept = new Map<string, unknown>();
    const at = (a?: { space?: string; shared?: boolean }) => `${a?.space ?? ''}:${a?.shared ? 'shared' : 'mine'}`;
    kept.set(at({ space: 's1', shared: true }), [{ id: 'hosts', zone: 'grid' }]);
    const prefs: HubPrefs = {
      has: () => true,
      get: async (_k, a) => kept.get(at(a)),
      set: async (_k, v, a) => void kept.set(at(a), v),
      reset: async (_k, a) => void kept.delete(at(a)),
    };
    const device = memory();
    const store = keepWidgetLayout({ key: 'd', prefsKey: 'project', device, space: { id: 's1', label: 'Website' } });
    const b = createWidgetBoard<string>({
      area: { id: 'p', label: 'Project', zones: [{ id: 'grid', label: 'Dashboard', forms: ['card'], layout: 'grid' }] },
      widgets: () => TYPES,
      initial: [],
      context: () => 'x',
      store,
    });
    // The person has no layout of their own in the space: the shared one shows.
    store.use(prefs);
    await until(() => b.layout().length === 1);
    expect(b.layout()[0]!.id).toBe('hosts');
    act(() => b.setLayout([]));
    expect(kept.get(at({ space: 's1' }))).toEqual([]);
    expect(store.share?.differs()).toBe(true);
    expect(b.actions().length).toBe(1);
    act(() => b.setEditing(true));
    expect(b.actions().map((a) => a.label)).toEqual(['Reset', 'Share with Website', 'Use Website’s', 'Done']);
    await store.share!.use();
    await tick();
    expect(b.layout().map((p) => p.id)).toEqual(['hosts']);
    expect(kept.has(at({ space: 's1' }))).toBe(false);
    act(() => b.setLayout([{ id: 'hosts', zone: 'grid', x: 2 }]));
    await store.share!.set(b.layout());
    expect(kept.get(at({ space: 's1', shared: true }))).toEqual([{ id: 'hosts', zone: 'grid', x: 2 }]);
    expect(JSON.parse(device.m.get('d')!)).toEqual([{ id: 'hosts', zone: 'grid', x: 2 }]);
    store.dispose();
  });
});

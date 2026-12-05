// @vitest-environment happy-dom
// Containment: a widget that throws shows its own failure with a retry, and the others keep drawing.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import { type Widget, type WidgetArea, Guarded, WidgetBoard, WidgetZone, createWidgetBoard, keepWidgetLayout } from '../src/index.js';
import { mount, press, tick } from './widget-util.js';

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanup) c();
  cleanup = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const one = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('Guarded', () => {
  test('draws the failure in a box with a retry, and draws again after it', async () => {
    quiet();
    let broken = true;
    const Part = () => {
      if (broken) throw new Error('boom');
      return <b>fine</b>;
    };
    const m = mount(() => (
      <div>
        <Guarded component={Part} props={{}} what="The part" />
        <span id="beside">beside</span>
      </div>
    ));
    cleanup.push(m.dispose);
    expect(document.body.textContent).toContain('The part failed');
    expect(document.body.textContent).toContain('boom');
    expect(one('#beside').textContent).toBe('beside');
    broken = false;
    press(one('button[aria-label="Try again"]'));
    await tick();
    expect(document.body.textContent).toContain('fine');
    expect(document.body.textContent).not.toContain('failed');
  });

  test('inline: one line with the name and a retry, for a bar', () => {
    quiet();
    const Part = () => {
      throw new Error('boom');
    };
    const m = mount(() => <Guarded component={Part} props={{}} what="Sync" look="inline" />);
    cleanup.push(m.dispose);
    expect(one('[data-part=guard]').textContent).toContain('Sync failed');
    expect(one('[data-part=guard] button[aria-label="Try again"]')).toBeTruthy();
  });
});

describe('a widget board', () => {
  const AREA: WidgetArea = { id: 'a', label: 'A', accepts: ['a'], provides: [], zones: [{ id: 'side', label: 'Side', forms: ['card', 'line'], layout: 'column' }] };

  function board(types: Widget<string>[], open?: boolean) {
    const mem = new Map<string, string>();
    const b = createWidgetBoard<string>({
      area: AREA,
      widgets: () => types,
      initial: types.map((t) => ({ id: t.id, zone: 'side', ...(open ? { open: true } : {}) })),
      store: keepWidgetLayout({ key: 'w', prefsKey: 'a', device: { get: (k) => mem.get(k) ?? null, set: (k, v) => void mem.set(k, v) } }),
      context: () => 'ctx',
    });
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetZone board={b} zone="side" />
      </WidgetBoard>
    ));
    cleanup.push(m.dispose);
    return b;
  }

  test('one widget that throws fails in its own place; the others stay, and its retry draws it again', async () => {
    quiet();
    let broken = true;
    const types: Widget<string>[] = [
      {
        id: 'bad',
        label: 'Bad',
        icon: 'bell',
        fits: ['a'],
        render: () => {
          if (broken) throw new Error('no data');
          return <b>recovered</b>;
        },
      },
      { id: 'good', label: 'Good', icon: 'activity', fits: ['a'], render: () => <b>good</b> },
    ];
    board(types);
    await tick();
    expect(one('[data-widget-id=bad]').textContent).toContain('Bad failed');
    expect(one('[data-widget-id=bad]').textContent).toContain('no data');
    expect(one('[data-widget-id=good]').textContent).toBe('good');
    broken = false;
    press(one('[data-widget-id=bad] button[aria-label="Try again"]'));
    await tick();
    expect(one('[data-widget-id=bad]').textContent).toContain('recovered');
    expect(one('[data-widget-id=good]').textContent).toBe('good');
  });

  test('a failed chip, which opens a popover from a trigger button, has its retry outside that button', async () => {
    quiet();
    const bar: WidgetArea = { id: 'b', label: 'B', accepts: ['a'], provides: [], zones: [{ id: 'side', label: 'Side', forms: ['chip'], layout: 'row' }] };
    let broken = false;
    const types: Widget<string>[] = [
      {
        id: 'chip',
        label: 'Chip',
        icon: 'bell',
        fits: ['a'],
        render: () => {
          if (broken) throw new Error('no data');
          return <b>ok</b>;
        },
      },
    ];
    const mem = new Map<string, string>();
    const b = createWidgetBoard<string>({
      area: bar,
      widgets: () => types,
      initial: [{ id: 'chip', zone: 'side' }],
      store: keepWidgetLayout({ key: 'w', prefsKey: 'b', device: { get: (k) => mem.get(k) ?? null, set: (k, v) => void mem.set(k, v) } }),
      context: () => 'ctx',
    });
    const m = mount(() => (
      <WidgetBoard board={b}>
        <WidgetZone board={b} zone="side" />
      </WidgetBoard>
    ));
    cleanup.push(m.dispose);
    await tick();
    expect(one('[data-widget-id=chip] button.sp-witem__press')).toBeTruthy(); // a working chip is its own trigger
    broken = true;
    // It fails on its next draw.
    act(() => b.setConfig('chip', { n: 1 }));
    await tick();
    expect(one('[data-widget-id=chip]').textContent).toContain('Chip failed');
    expect(one('[data-widget-id=chip] button.sp-witem__press')).toBeNull();
    broken = false;
    press(one('[data-widget-id=chip] button[aria-label="Try again"]'));
    await tick();
    expect(one('[data-widget-id=chip]').textContent).toContain('ok');
    expect(one('[data-widget-id=chip] button.sp-witem__press')).toBeTruthy();
  });
});

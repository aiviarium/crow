// @vitest-environment happy-dom
// Text, code and widgets (kit/text.tsx, kit/widgets.tsx, kit/highlight.ts).
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { CodeBlock, CopyBlock, Gauge, JsonView, LogViewer, Meters, Ring, Sparkline, Uptime, WidgetCard, logTime } from '../src/index.js';
import * as kit from '../src/index.js';
import { applyErrors, highlight } from '../src/highlight.js';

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

describe('highlight', () => {
  it('is part of the kit, for modules that colour code themselves', () => {
    expect(kit.highlight).toBe(highlight);
    const lines: kit.CodeToken[][] = kit.highlight('fn main() {}', 'rust');
    expect(lines[0]!.find((t) => t.text === 'fn')?.kind).toBe('k');
    expect(kit.knownLanguage('tsx')).toBe(true);
    expect(kit.knownLanguage('klingon')).toBe(false);
    expect(kit.knownLanguage(undefined)).toBe(false);
  });

  it('colours keywords, strings, numbers, functions, types and comments, a line at a time', () => {
    const lines = highlight('const n = 4; // four\nfoo("x", Bar)', 'ts');
    expect(lines.length).toBe(2);
    const kinds = (i: number) => lines[i]!.filter((t) => t.kind).map((t) => `${t.kind}:${t.text.trim()}`);
    expect(kinds(0)).toEqual(expect.arrayContaining(['k:const', 'n:4', 'c:// four']));
    expect(kinds(1)).toEqual(expect.arrayContaining(['f:foo', 's:"x"', 't:Bar']));
    expect(highlight('anything at all', 'klingon').flat().every((t) => !t.kind)).toBe(true);
  });

  it('cuts a block comment at its line ends and marks an error range across tokens', () => {
    expect(highlight('/* a\nb */ x', 'ts').map((l) => l[0]?.kind)).toEqual(['c', 'c']);
    const marked = applyErrors(highlight('let abc = 1', 'ts'), [{ line: 0, from: 5, to: 7 }]);
    expect(marked[0]!.filter((t) => t.error).map((t) => t.text).join('')).toBe('bc');
  });
});

describe('text', () => {
  it('draws a code block with line numbers, the current line and a problem under its line', () => {
    const el = mount(part(CodeBlock, { code: 'a\nb\nc\n', language: 'ts', title: 'x.ts', startLine: 10, currentLine: 11, errors: [{ line: 12, from: 0, to: 1, message: 'bad c' }] }));
    expect(Array.from(el.querySelectorAll('.sp-code__num')).map((n) => n.textContent)).toEqual(['10', '11', '12']);
    expect(el.querySelector('.sp-code__line--current .sp-code__text')!.textContent).toBe('b');
    expect(el.querySelector('.sp-syn-err')!.textContent).toBe('c');
    expect(el.querySelector('.sp-code__error')!.textContent).toContain('bad c');
    expect(el.querySelector('.sp-code-block__title')!.textContent).toBe('x.ts');
  });

  it('shows log lines with their level and time, and draws only those in view of a long log', () => {
    const el = mount(
      part(LogViewer, {
        entries: [
          { id: 1, text: 'hello', at: new Date(2026, 0, 1, 9, 5, 7) },
          { id: 2, text: 'oops', level: 'error' },
        ],
        timestamps: true,
      }),
    );
    const lines = el.querySelectorAll('.sp-log__line');
    expect(lines.length).toBe(2);
    expect(lines[0]!.querySelector('.sp-log__time')!.textContent).toBe('09:05:07');
    expect(lines[1]!.getAttribute('data-level')).toBe('error');
    expect(el.querySelector('[role="log"]')!.getAttribute('aria-label')).toBe('Log');
    expect(logTime('not a time')).toBe('not a time');
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: i, text: `line ${i}` }));
    const long = mount(part(LogViewer, { entries: many, height: '200px' }));
    expect(long.querySelectorAll('.sp-log__line').length).toBeLessThan(200);
  });

  it('draws JSON as a tree, with the first level open and branches summarised', () => {
    const el = mount(part(JsonView, { value: { a: 1, b: 'x', c: { d: [1, 2] } } }));
    const tree = el.querySelector('[role="tree"]')!;
    expect(tree.getAttribute('aria-label')).toBe('JSON');
    const keys = Array.from(tree.querySelectorAll('.sp-json__key')).map((k) => k.textContent);
    expect(keys.slice(0, 3)).toEqual(['a:', 'b:', 'c:']);
    expect(tree.querySelector('.sp-json__value.sp-syn-s')!.textContent).toBe('"x"');
    expect(tree.querySelector('.sp-json__summary')!.textContent).toBe('{1}');
  });

  it('hides a secret until shown and copies the text', async () => {
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const el = mount(part(CopyBlock, { label: 'Token', text: 'abc123', secret: true }));
    expect(el.querySelector('.sp-copy-block__text')!.textContent).not.toContain('abc123');
    act(() => {
      el.querySelector<HTMLButtonElement>('button[aria-label="Show"]')!.click();
    });
    await flush();
    expect(el.querySelector('.sp-copy-block__text')!.textContent).toBe('abc123');
    act(() => {
      el.querySelector<HTMLButtonElement>('button[aria-label="Copy Token"]')!.click();
    });
    await tick();
    expect(write).toHaveBeenCalledWith('abc123');
  });
});

describe('widgets', () => {
  it('draws a widget with a figure, its unit and a live part, named when asked', () => {
    const el = mount(part(WidgetCard, { title: 'Throughput', figure: '48', unit: 'req/s', label: 'Throughput', children: <span className="live" /> }));
    const w = el.querySelector('[data-part="widget"]')!;
    expect(w.getAttribute('role')).toBe('group');
    expect(w.querySelector('.sp-widget__figure')!.textContent).toBe('48req/s');
    expect(w.querySelector('.sp-widget__eyebrow')!.textContent).toBe('Throughput');
    expect(w.querySelector('.live')).toBeTruthy();
  });

  it('gives gauges, rings and meters a meter role and their value', () => {
    const el = mount(() => (
      <>
        {part(Gauge, { value: 38, label: 'CPU' })()}
        {part(Ring, { value: 140, label: 'Quota' })()}
        {part(Meters, { label: 'Host', items: [{ label: 'Disk', value: 72, display: '29 GiB' }] })()}
      </>
    ));
    const meters = el.querySelectorAll('[role="meter"]');
    expect(meters.length).toBe(3);
    expect(meters[0]!.getAttribute('aria-valuenow')).toBe('38');
    expect(meters[1]!.getAttribute('aria-valuenow')).toBe('100');
    expect(el.querySelector('.sp-meters__value')!.textContent).toBe('29 GiB');
  });

  it('draws sparklines and uptime strips as named images', () => {
    const el = mount(() => (
      <>
        {part(Sparkline, { values: [1, 2, 4], label: 'Requests' })()}
        {part(Uptime, { days: ['up', 'down', 'none'], label: 'Uptime' })()}
      </>
    ));
    const imgs = el.querySelectorAll('[role="img"]');
    expect(Array.from(imgs).map((i) => i.getAttribute('aria-label'))).toEqual(['Requests', 'Uptime']);
    expect(el.querySelectorAll('.sp-spark__bar')[2]!.getAttribute('style')).toContain('100%');
    expect(Array.from(el.querySelectorAll('.sp-uptime__cell')).map((c) => c.getAttribute('data-state'))).toEqual(['up', 'down', 'none']);
  });
});

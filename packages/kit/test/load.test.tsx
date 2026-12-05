// @vitest-environment happy-dom
// The one loading pattern: a store that keeps its value when a refresh fails, and the component that draws it.
import { afterEach, describe, expect, test } from 'vitest';
import { act } from 'react';
import { LoadState, Loading, createLoaded, load, type Loaded } from '../src/index.js';
import { mount, press, tick } from './widget-util.js';

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanup) c();
  cleanup = [];
  document.body.innerHTML = '';
});

/** A fetch the test answers by hand, one call at a time. */
function fetcher<T>() {
  const calls: Array<{ ok: (v: T) => void; fail: (e: unknown) => void }> = [];
  return {
    calls,
    fetch: () => new Promise<T>((ok, fail) => calls.push({ ok, fail })),
  };
}

const settle = () => act(async () => void (await Promise.resolve()));

describe('load', () => {
  test('is loading until the first answer, then holds its value', async () => {
    const f = fetcher<number>();
    const l = load(f.fetch);
    expect(l.loading()).toBe(true);
    expect(l.value()).toBeUndefined();
    f.calls[0]!.ok(1);
    await settle();
    expect([l.loading(), l.value(), l.error(), l.refreshError()]).toEqual([false, 1, undefined, undefined]);
  });

  test('a first load that fails is an error with no value', async () => {
    const f = fetcher<number>();
    const l = load(f.fetch);
    f.calls[0]!.fail(new Error('nope'));
    await settle();
    expect([l.loading(), l.value(), l.error(), l.refreshError()]).toEqual([false, undefined, 'nope', undefined]);
  });

  test('a refresh that fails keeps the value and reports why apart from the error', async () => {
    const f = fetcher<number>();
    const l = load(f.fetch);
    f.calls[0]!.ok(1);
    await settle();
    const again = l.reload();
    expect(l.loading()).toBe(false); // the value stays, nothing flashes to loading
    f.calls[1]!.fail(new Error('blip'));
    await again;
    expect([l.value(), l.error(), l.refreshError()]).toEqual([1, undefined, 'blip']);
    // The next good answer clears it.
    const third = l.reload();
    f.calls[2]!.ok(2);
    await third;
    expect([l.value(), l.refreshError()]).toEqual([2, undefined]);
  });

  test('a value given at the start counts as held: a failing first load is a refresh error', async () => {
    const f = fetcher<number>();
    const l = load(f.fetch, 7);
    f.calls[0]!.fail(new Error('down'));
    await settle();
    expect([l.value(), l.error(), l.refreshError()]).toEqual([7, undefined, 'down']);
  });

  test('describes an error with the words it is given', async () => {
    const f = fetcher<number>();
    const l = load(f.fetch, undefined, { describe: (e) => `told: ${String(e)}` });
    f.calls[0]!.fail('x');
    await settle();
    expect(l.error()).toBe('told: x');
  });
});

describe('createLoaded', () => {
  test('a store a watch drives: the first list, a failure that keeps it, a list again', () => {
    const d = createLoaded<string[]>(async () => {});
    expect(d.store.loading()).toBe(true);
    d.fail('no hub');
    expect([d.store.loading(), d.store.error(), d.store.refreshError()]).toEqual([false, 'no hub', undefined]);
    d.begin();
    expect(d.store.loading()).toBe(true);
    d.ok(['a']);
    expect([d.store.loading(), d.store.value(), d.store.error()]).toEqual([false, ['a'], undefined]);
    d.begin();
    expect(d.store.loading()).toBe(false); // the list stays up while it loads again
    d.fail('blip');
    expect([d.store.value(), d.store.error(), d.store.refreshError()]).toEqual([['a'], undefined, 'blip']);
    d.ok(['a', 'b']);
    expect(d.store.refreshError()).toBeUndefined();
  });
});

describe('Loading', () => {
  const text = () => document.body.textContent ?? '';
  function draw(data: Loaded<number[]>, extra: { isEmpty?: (v: number[]) => boolean; empty?: string } = {}) {
    const m = mount(() => (
      <Loading data={data} what="the numbers" {...extra}>
        {(v) => <ul>{v.map((n) => <li key={n}>{n}</li>)}</ul>}
      </Loading>
    ));
    cleanup.push(m.dispose);
  }

  test('draws loading, then the content', async () => {
    const f = fetcher<number[]>();
    const l = load(f.fetch);
    draw(l);
    expect(text()).toContain('Loading the numbers…');
    f.calls[0]!.ok([1, 2]);
    await tick();
    expect(document.querySelectorAll('li')).toHaveLength(2);
  });

  test('a failed first load is an error with a retry that loads again', async () => {
    const f = fetcher<number[]>();
    const l = load(f.fetch);
    draw(l);
    f.calls[0]!.fail(new Error('refused'));
    await tick();
    expect(text()).toContain('Could not load the numbers');
    expect(text()).toContain('refused');
    press(document.querySelector('button[aria-label="Try again"]'));
    await tick();
    expect(f.calls).toHaveLength(2);
    f.calls[1]!.ok([3]);
    await tick();
    expect(document.querySelectorAll('li')).toHaveLength(1);
    expect(text()).not.toContain('refused');
  });

  test('a failed refresh leaves the content up with a retry above it', async () => {
    const f = fetcher<number[]>();
    const l = load(f.fetch);
    draw(l);
    f.calls[0]!.ok([1, 2]);
    await tick();
    const marker = document.querySelector('li')!;
    void l.reload();
    f.calls[1]!.fail(new Error('blip'));
    await tick();
    expect(text()).toContain('Could not refresh the numbers');
    expect(document.querySelectorAll('li')).toHaveLength(2);
    expect(document.querySelector('li')).toBe(marker); // the same elements: nothing unmounted
    press(document.querySelector('button[aria-label="Try again"]'));
    await tick();
    f.calls[2]!.ok([1, 2, 3]);
    await tick();
    expect(text()).not.toContain('Could not refresh');
    expect(document.querySelectorAll('li')).toHaveLength(3);
  });

  test('an empty value draws the empty state, not the content or an error', async () => {
    const f = fetcher<number[]>();
    const l = load(f.fetch);
    draw(l, { isEmpty: (v) => v.length === 0, empty: 'No numbers' });
    f.calls[0]!.ok([]);
    await tick();
    expect(text()).toContain('No numbers');
    expect(document.querySelector('ul')).toBeNull();
    expect(text()).not.toContain('Could not');
  });
});

describe('LoadState', () => {
  const text = () => document.body.textContent ?? '';
  const draw = (props: Parameters<typeof LoadState>[0]) => {
    const m = mount(() => <LoadState what="the pages" {...props}>{props.children}</LoadState>);
    cleanup.push(m.dispose);
  };

  test('is a line while loading, with nothing else', () => {
    draw({ loading: true, children: <p id="content">content</p> });
    expect(text()).toBe('Loading the pages…');
  });

  test('a failure has a retry only when it is given one, and hides the content', () => {
    let tries = 0;
    draw({ error: 'refused', retry: () => tries++, children: <p id="content">content</p> });
    expect(text()).toContain('Could not load the pages');
    expect(text()).toContain('refused');
    expect(document.getElementById('content')).toBeNull();
    press(document.querySelector('button[aria-label="Try again"]'));
    expect(tries).toBe(1);
  });

  test('a failure without a retry offers none', () => {
    draw({ error: 'gone' });
    expect(document.querySelector('button[aria-label="Try again"]')).toBeNull();
  });

  test('a refresh error is a warning over the content, which stays', () => {
    draw({ refreshError: 'blip', retry: () => {}, children: <p id="content">content</p> });
    expect(text()).toContain('Could not refresh the pages');
    expect(document.getElementById('content')).not.toBeNull();
  });
});

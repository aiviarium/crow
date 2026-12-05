// The developer page's recorder: what it keeps of the calls made on a session and of the schema's changes.

import { describe, expect, test } from 'bun:test';
import type { Session } from '@aiviarium/sparrow';
import { createRecorder } from '../src/devtools.js';

/** A session as far as the recorder uses it: open answers from `answers`, by method; a stream's items are arrays. */
function fakeSession(answers: Record<string, unknown>) {
  return {
    peerSchema: { facets: [{ id: 16, name: 'demo.things', services: [{ methods: [{ id: 1, name: 'Things.get' }] }] }] },
    open(_facet: string | number, method: string | number) {
      const a = answers[String(method)];
      return {
        result: () => (a instanceof Error ? Promise.reject(a) : Promise.resolve(a)),
        async *[Symbol.asyncIterator]() {
          if (a instanceof Error) throw a;
          yield* a as unknown[];
        },
      };
    },
    notify() {},
  } as unknown as Session;
}

describe('the recorder', () => {
  test('a call that answers, one that fails, and a stream, with names from the schema', async () => {
    let t = 1000;
    const r = createRecorder(10, () => t++);
    const s = fakeSession({ 1: 'ok', 'Things.fail': Object.assign(new Error('x'), { status: 5, rawMessage: 'no such thing' }), 'Things.watch': [1, 2] });
    r.instrument(s);
    await s.open(16, 1).result();
    await s.open('demo.things', 'Things.fail').result().catch(() => {});
    for await (const _ of s.open('demo.things', 'Things.watch')) {
      // each item counts
    }
    const [a, b, c] = r.calls();
    expect(a).toMatchObject({ facet: 'demo.things', method: 'Things.get', kind: 'call', state: 'ok' });
    expect(b).toMatchObject({ method: 'Things.fail', state: 'error', code: 5, error: 'no such thing' });
    expect(c).toMatchObject({ method: 'Things.watch', kind: 'stream', state: 'ok', items: 2 });
  });

  test('keeps only the newest calls, and stops recording when told', async () => {
    const r = createRecorder(2);
    const s = fakeSession({ 'A.a': 1 });
    const stop = r.instrument(s);
    for (let i = 0; i < 3; i++) await s.open('demo.things', 'A.a').result();
    expect(r.calls().map((c) => c.id)).toEqual([2, 3]);
    stop();
    await s.open('demo.things', 'A.a').result();
    expect(r.calls()).toHaveLength(2);
  });

  test('a schema change lists the facets added and removed, after the first schema', () => {
    const r = createRecorder();
    r.noteSchema(['a', 'b']);
    expect(r.schemaChanges()).toEqual([]);
    r.noteSchema(['b', 'c']);
    expect(r.schemaChanges()).toMatchObject([{ added: ['c'], removed: ['a'] }]);
  });
});

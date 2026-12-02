// The immersive rail's groups fold least recently used first when they do not all fit (kit/rail-fold.ts).
import { describe, expect, it } from 'vitest';
import { RAIL, foldToFit, railLength } from '../src/rail-fold.js';

const runs = [
  { group: '', count: 1 },
  { group: 'Use', count: 4 },
  { group: 'Run', count: 5 },
  { group: 'Set up', count: 3 },
];
const used = new Map([['Use', 3], ['Run', 1], ['Set up', 2]]);

describe('rail folding', () => {
  it('changes nothing when everything fits, or when the room is unknown', () => {
    const all = railLength(runs, new Set());
    expect([...foldToFit(runs, new Set(), all, used)]).toEqual([]);
    expect([...foldToFit(runs, new Set(), 0, used)]).toEqual([]);
  });

  it('folds the least recently used group first, and only as many as it takes', () => {
    const all = railLength(runs, new Set());
    expect([...foldToFit(runs, new Set(), all - 1, used)]).toEqual(['Run']);
    const tight = railLength(runs, new Set(['Run', 'Set up']));
    expect([...foldToFit(runs, new Set(), tight, used)].sort()).toEqual(['Run', 'Set up']);
  });

  it('never folds a group it must keep open, and keeps what was folded', () => {
    expect([...foldToFit(runs, new Set(['Set up']), RAIL.tile, used, new Set(['Run']))].sort()).toEqual(['Set up', 'Use']);
  });

  it('measures a folded group as one tile and loose views as tiles', () => {
    expect(railLength([{ group: 'Use', count: 4 }], new Set(['Use']))).toBe(RAIL.tile);
    expect(railLength([{ group: '', count: 2 }], new Set())).toBe(2 * RAIL.tile + RAIL.gap);
  });
});

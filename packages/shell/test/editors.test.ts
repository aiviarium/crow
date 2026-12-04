// The editor area's model: preview tabs, pinning, closing, moving, splitting and joining groups.
import { describe, expect, it } from 'vitest';
import {
  close,
  closeAll,
  closeOthers,
  closeRight,
  emptyEditors,
  focused,
  groupOrder,
  joinGroup,
  keep,
  move,
  pin,
  readEditors,
  relabel,
  split,
  visit,
  activate,
  type Editors,
  type Tab,
} from '../src/editors.js';

const place = (key: string, page?: string): Tab => ({ key, label: key.toUpperCase(), stack: [{ node: key, ...(page ? { page } : {}) }] });
const keys = (e: Editors, g = e.focus) => e.groups[g]!.tabs.map((t) => t.key);

/** Opens places in turn, keeping each, so they are normal tabs. */
function opened(...ks: string[]): Editors {
  let e = emptyEditors();
  for (const k of ks) e = keep(visit(e, place(k)), e.focus, k);
  return e;
}

describe('editors', () => {
  it('opens a place as a preview that the next place replaces, until it is kept', () => {
    let e = visit(emptyEditors(), place('a'));
    expect(e.groups.g1!.tabs[0]!.preview).toBe(true);
    e = visit(e, place('b'));
    expect(keys(e)).toEqual(['b']);
    e = keep(e, 'g1', 'b');
    e = visit(e, place('c'));
    expect(keys(e)).toEqual(['b', 'c']);
    expect(focused(e)?.key).toBe('c');
  });

  it('goes back to an open tab instead of opening another, and keeps its page', () => {
    let e = opened('a', 'b');
    e = visit(e, place('a', 'logs'));
    expect(keys(e)).toEqual(['a', 'b']);
    expect(focused(e)?.stack[0]!.page).toBe('logs');
    // Home keeps the tabs, and the next place opened gets a tab of its own.
    expect(focused(visit(e, undefined))).toBeUndefined();
    expect(keys(visit(visit(e, undefined), place('c')))).toEqual(['a', 'c', 'b']);
  });

  it('opens a new place after the active tab', () => {
    let e = opened('a', 'b', 'c');
    e = activate(e, 'g1', 'a');
    e = visit(e, place('d'));
    expect(keys(e)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('keeps pinned tabs first and spares them from Close others and Close to the right', () => {
    let e = opened('a', 'b', 'c', 'd');
    e = pin(e, 'g1', 'c', true);
    expect(keys(e)).toEqual(['c', 'a', 'b', 'd']);
    expect(keys(closeOthers(e, 'g1', 'b'))).toEqual(['c', 'b']);
    expect(keys(closeRight(e, 'g1', 'a'))).toEqual(['c', 'a']);
    // Unpinned, it stays where it was: first of the rest.
    expect(keys(pin(e, 'g1', 'c', false))).toEqual(['c', 'a', 'b', 'd']);
  });

  it('moves to the right neighbour when the active tab closes, else the left', () => {
    let e = opened('a', 'b', 'c');
    e = activate(e, 'g1', 'b');
    expect(close(e, 'g1', 'b').groups.g1!.active).toBe('c');
    e = activate(e, 'g1', 'c');
    expect(close(e, 'g1', 'c').groups.g1!.active).toBe('b');
    expect(closeAll(e, 'g1').groups.g1!.active).toBeUndefined();
  });

  it('reorders within a group', () => {
    const e = opened('a', 'b', 'c');
    expect(keys(move(e, 'g1', 'a', 'g1', 3))).toEqual(['b', 'c', 'a']);
    expect(keys(move(e, 'g1', 'c', 'g1', 0))).toEqual(['c', 'a', 'b']);
    expect(keys(move(e, 'g1', 'a', 'g1', 2))).toEqual(['b', 'a', 'c']);
  });

  it('splits a tab into a new group beside, a copy or a move, and closes a group left empty', () => {
    let e = opened('a', 'b');
    e = split(e, 'g1', 'b', 'right', true);
    expect(groupOrder(e.tile)).toEqual(['g1', 'g2']);
    expect(e.focus).toBe('g2');
    expect(keys(e, 'g1')).toEqual(['a', 'b']);
    expect(keys(e, 'g2')).toEqual(['b']);
    e = split(e, 'g1', 'a', 'down', false);
    expect(groupOrder(e.tile)).toEqual(['g1', 'g3', 'g2']);
    expect(keys(e, 'g1')).toEqual(['b']);
    // The last tab of a group moving away closes the group, and its sibling takes the split's place.
    e = move(e, 'g3', 'a', 'g2', 0);
    expect(groupOrder(e.tile)).toEqual(['g1', 'g2']);
    expect(keys(e, 'g2')).toEqual(['a', 'b']);
    expect(e.focus).toBe('g2');
    expect(e.tile).toMatchObject({ dir: 'row' });
  });

  it('does not split the only tab of the only group away from itself', () => {
    const e = opened('a');
    expect(split(e, 'g1', 'a', 'right', false)).toBe(e);
  });

  it('joins a group into its neighbour', () => {
    let e = opened('a', 'b');
    e = split(e, 'g1', 'b', 'right', false);
    e = visit(e, place('c'));
    e = joinGroup(e, 'g2');
    expect(groupOrder(e.tile)).toEqual(['g1']);
    expect(keys(e, 'g1')).toEqual(['a', 'b', 'c']);
  });

  it('reads back what it saved and drops anything malformed', () => {
    const e = split(opened('a', 'b'), 'g1', 'a', 'right', true);
    expect(readEditors(JSON.stringify(e))).toEqual(e);
    expect(readEditors('nope')).toEqual(emptyEditors());
    expect(readEditors(JSON.stringify({ ...e, tile: { group: 'gx' } }))).toEqual(emptyEditors());
  });
});

describe('editors across groups', () => {
  it('moves a tab to the edge of another group, closing the group it leaves when empty', () => {
    let e = split(opened('a', 'b'), 'g1', 'b', 'right', false);
    expect(groupOrder(e.tile)).toEqual(['g1', 'g2']);
    e = split(e, 'g2', 'b', 'down', false, 'g1');
    expect(groupOrder(e.tile)).toEqual(['g1', 'g3']);
    expect(e.tile).toMatchObject({ dir: 'col' });
    expect(keys(e, 'g3')).toEqual(['b']);
  });
});

describe('editor layout', () => {
  it('places groups and lines from the tiling, and keeps a moved line in bounds', async () => {
    const { boxes, resize } = await import('../src/editors.js');
    let e = split(split(opened('a', 'b'), 'g1', 'b', 'right', true), 'g2', 'b', 'down', true);
    const first = boxes(e.tile);
    expect(first.groups.map((g) => g.id)).toEqual(['g1', 'g2', 'g3']);
    expect(first.groups[1]!.box).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
    expect(first.lines.length).toBe(2);
    e = resize(e, first.lines[0]!.split.id, 0.99);
    expect(boxes(e.tile).groups[0]!.box.w).toBeCloseTo(0.85);
  });
});

describe('opening as a tab', () => {
  it('opens a place as a kept tab, keeps an open preview asked for as a tab, and opens beside in a new group', () => {
    let e = visit(emptyEditors(), place('a'));
    e = visit(e, place('b'), 'tab');
    expect(keys(e)).toEqual(['a', 'b']);
    expect(e.groups.g1!.tabs.map((t) => !!t.preview)).toEqual([true, false]);
    e = visit(e, place('a'), 'tab');
    expect(e.groups.g1!.tabs[0]!.preview).toBe(false);
    e = visit(e, place('c'), 'side');
    expect(groupOrder(e.tile)).toEqual(['g1', 'g2']);
    expect(keys(e, 'g2')).toEqual(['c']);
  });
});

describe('opening from a side', () => {
  it('replaces only the preview opened from the same side', () => {
    let e = visit(emptyEditors(), place('a'));
    e = visit(e, place('r'), 'preview', 'right');
    expect(keys(e)).toEqual(['a', 'r']);
    e = visit(e, place('b'));
    expect(keys(e)).toEqual(['b', 'r']);
    e = visit(e, place('s'), 'preview', 'right');
    expect(keys(e)).toEqual(['b', 's']);
    e = keep(e, 'g1', 's');
    expect(e.groups.g1!.tabs[1]).not.toHaveProperty('from');
  });

  it('opens a place that prefers a split in the group docked at its side, made at the edge once', () => {
    let e = opened('a');
    e = split(e, 'g1', 'a', 'right', true);
    e = visit(e, place('t'), 'split', 'right');
    const [, , dock] = groupOrder(e.tile);
    expect(groupOrder(e.tile)).toHaveLength(3);
    expect(e.groups[dock!]!.dock).toBe('right');
    expect(e.focus).toBe(dock);
    e = visit({ ...e, focus: 'g1' }, place('u'), 'split', 'right');
    expect(groupOrder(e.tile)).toHaveLength(3);
    expect(keys(e, dock)).toEqual(['u']);
    e = visit(e, place('l'), 'split', 'left');
    expect(groupOrder(e.tile)[0]).toBe(e.focus);
    expect(e.groups[e.focus]!.dock).toBe('left');
    // Open somewhere already, it is shown there.
    e = visit(e, place('a'), 'split', 'left');
    expect(e.focus).toBe('g1');
    // From the left, a place doesn't go into the group docked at the right.
    e = visit({ ...e, focus: dock! }, place('b'), 'preview', 'left');
    expect(e.focus).not.toBe(dock);
    expect(keys(e, dock)).toEqual(['u']);
  });

  it('docks nothing once the docked group is all that is left', () => {
    let e = visit(opened('a'), place('t'), 'split', 'right');
    e = close(e, 'g1', 'a');
    expect(groupOrder(e.tile)).toHaveLength(1);
    expect(e.groups[e.focus]!.dock).toBeUndefined();
  });
});

describe('relabel', () => {
  it('names each tab as its place is named now, and keeps the state when nothing changed', () => {
    const e = split(opened('a', 'b'), 'g1', 'b', 'right', true);
    const live = (t: Tab) => (t.key === 'b' ? { label: 'Bee', icon: 'file' } : t.key === 'a' ? { label: 'A' } : undefined);
    const next = relabel(e, live);
    const all = Object.values(next.groups).flatMap((g) => g.tabs);
    expect(all.find((t) => t.key === 'b')).toMatchObject({ label: 'Bee', icon: 'file' });
    expect(all.find((t) => t.key === 'a')!.label).toBe('A');
    expect(relabel(next, live)).toBe(next);
    // Where the place can't be told, the tab keeps its name.
    expect(relabel(next, () => undefined)).toBe(next);
  });
});

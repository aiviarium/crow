// @vitest-environment happy-dom
// What the command palette finds in the navigation tree: the pages and collections of a thing (a project's Issues)
// next to the things themselves, without reading any thing's data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rankPalette } from '@crow/kit/shell.js';
import type { PaletteSection } from '@crow/kit/types.js';
import { root } from '@crow/kit/root.js';
import { FAKE_CONTEXT } from '../src/playground/fake-hub.js';
import { paletteSearch } from '../src/palette-sources.js';

const nav = root.nav;
const c = root.contributions;
const space = (id: string) => ({ kind: 't.space', id, label: id });
const undo: (() => void)[] = [];

afterEach(() => {
  nav.home();
  nav.setCustom({});
  undo.splice(0).forEach((u) => u());
});

/** Two projects in a list, each with Overview, Issues and Members; a doc has one page. */
function contribute(issues = vi.fn((): { id: string; label: string }[] => [])) {
  const items = (kind: string, names: string[]) => names.map((n) => ({ id: n, label: n, ref: { kind, id: n } }));
  undo.push(
    c.nodes.add({ kind: 'collection', id: 't.spaces', label: 'Projects', in: 'apps', noun: 'project', show: 'own', items: () => items('t.space', ['Launch Pad', 'Studio']) }),
    c.nodes.add({ kind: 'collection', id: 't.pinned', label: 'Pinned', in: 'apps', noun: 'project', show: 'own', items: () => items('t.space', ['Launch Pad']) }),
    c.nodes.add({ kind: 'collection', id: 't.notes', label: 'Notes', in: 'apps', noun: 'note', show: 'own', items: () => items('t.note', ['Launch notes']) }),
    c.nodes.add({ kind: 'page', id: 't.space.overview', for: 't.space', label: 'Overview', icon: 'activity', purpose: 'home', order: 0, render: () => 'o' }),
    c.nodes.add({ kind: 'collection', id: 't.space.issues', for: 't.space', label: 'Issues', icon: 'ticket', purpose: 'browse', order: 1, noun: 'issue', show: 'own', items: issues }),
    c.nodes.add({ kind: 'page', id: 't.space.members', for: 't.space', label: 'Members', icon: 'users', purpose: 'browse', order: 2, render: () => 'm' }),
    c.nodes.add({ kind: 'page', id: 't.note.page', for: 't.note', label: 'Note', render: () => 'n' }),
  );
}

const search = (q: string): PaletteSection[] => rankPalette(q, paletteSearch({ ctx: FAKE_CONTEXT })(q), 8);
const pages = (q: string) => search(q).find((s) => s.title === 'Pages')?.commands ?? [];

describe('the palette finds the pages of a thing', () => {
  it('lists each project’s pages with the project, and opens the one picked', () => {
    contribute();
    expect(pages('issues').map((x) => x.label)).toEqual(['Issues — Launch Pad', 'Issues — Studio']);
    // The words in either order, the project's name among them.
    expect(pages('studio issues').map((x) => x.label)).toEqual(['Issues — Studio']);
    expect(pages('launch pad members').map((x) => x.label)).toEqual(['Members — Launch Pad']);
    pages('issues')[1]!.run();
    const here = nav.location().stack;
    // Under the list it came from, as the list's own item opens.
    expect(here.map((s) => [s.node, s.ref?.id, s.page])).toEqual([['t.spaces', undefined, undefined], ['t.spaces', 'Studio', 't.space.issues']]);
    const shown = nav.shown();
    expect(shown.kind === 'collection' && shown.node.id).toBe('t.space.issues');
  });

  it('shows them only once something is typed', () => {
    contribute();
    expect(search('').map((s) => s.title)).not.toContain('Pages');
    expect(search('overview').map((s) => s.title)).toContain('Pages');
  });

  it('lists a thing once however many lists hold it, and leaves a thing with one page to its item', () => {
    contribute();
    const labels = pages('launch').map((x) => x.label);
    expect(labels).toEqual(['Overview — Launch Pad', 'Issues — Launch Pad', 'Members — Launch Pad']);
    expect(new Set(search('launch').flatMap((s) => s.commands.map((x) => x.id))).size).toBe(search('launch').flatMap((s) => s.commands).length);
    expect(pages('notes')).toEqual([]);
  });

  it('keeps a page the person removed reachable', () => {
    contribute();
    nav.hide('t.space.issues', true);
    expect(pages('issues').map((x) => x.label)).toEqual(['Issues — Launch Pad', 'Issues — Studio']);
    pages('issues')[0]!.run();
    const shown = nav.shown();
    expect(shown.kind === 'collection' && shown.node.id).toBe('t.space.issues');
  });

  it('lists the pages of the thing open, once, among those of the others', () => {
    contribute();
    nav.open(space('Studio'), { from: 't.spaces' });
    const ids = pages('members').map((x) => x.id);
    expect(pages('members').map((x) => x.label).sort()).toEqual(['Members — Launch Pad', 'Members — Studio']);
    expect(new Set(ids).size).toBe(2);
    pages('members').find((x) => x.label.endsWith('Launch Pad'))!.run();
    expect(nav.location().stack.map((s) => [s.ref?.id, s.page]).at(-1)).toEqual(['Launch Pad', 't.space.members']);
  });

  it('reads no thing’s data to list them', () => {
    const issues = vi.fn(() => [{ id: 'i1', label: 'Fix the gantry' }]);
    contribute(issues);
    pages('issues');
    expect(issues).not.toHaveBeenCalled();
  });
});

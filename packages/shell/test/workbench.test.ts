// @vitest-environment happy-dom
// The workbench layout: screens, the navigation, the head, the hubs in Settings and the pill.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { run, tick, type, until } from './react.js';
import { forcePhone, mountShell, mountSwitcher, root } from '../src/hub-ui.js';
import { FAKE_CONTEXT, machinesLayerDrawn, registerFakeHub } from '../src/playground/fake-hub.js';
import { resetEditors } from '../src/editor-area.js';
import { paneFor } from '../src/workbench.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  run(() => {
    root.nav.home();
    cleanups.splice(0).forEach((c) => c());
    forcePhone(null);
    resetEditors();
  });
  document.body.innerHTML = '';
  // What the workbench keeps on the device (the view shown, a hidden side bar) starts afresh in each test. Node 25's own
  // localStorage, which shadows happy-dom's there, throws without a file and keeps nothing anyway.
  try {
    localStorage.clear();
  } catch {}
});

const row = (el: ParentNode, label: string) =>
  [...el.querySelectorAll<HTMLElement>('.sp-side__label')].find((s) => s.textContent?.trim() === label)?.closest('button') ?? undefined;
const sideBar = (el: ParentNode) => el.querySelector<HTMLElement>('.sp-bench__side .sp-sidebar')!;
/** A button on the activity bar. */
const act = (el: ParentNode, label: string) => el.querySelector<HTMLButtonElement>(`.sp-bench__activity:not(.sp-bench__activity--right) [aria-label="${label}"]`)!;
const appBar = (el: ParentNode) => el.querySelector<HTMLElement>('.sp-bench [data-part="app-bar"]')!;
const head = (el: ParentNode) => el.querySelector('.sp-bench__side .sp-bench__vhead')!;
const crumb = (el: ParentNode, label: string) => [...head(el).querySelectorAll<HTMLButtonElement>('.sp-trail__link')].find((b) => b.textContent === label);
/** Opens a pane's view options menu and picks an item. */
async function viewOption(pane: ParentNode, label: string, item: string): Promise<void> {
  run(() => pane.querySelector<HTMLButtonElement>(`[aria-label="${label} view options"], [aria-label="${label} actions"]`)!.click());
  await tick();
  const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((m) => m.textContent?.trim() === item).at(-1)!;
  run(() => entry.click());
  await tick();
}
const title = (el: HTMLElement) => el.querySelector('.sp-egroup[data-focused] .sp-egroup__bar h1')?.textContent;

function mounted() {
  const el = document.createElement('div');
  document.body.append(el);
  run(() => forcePhone(false));
  const ws = run(() => mountShell(el, FAKE_CONTEXT, { layout: 'workbench' }));
  cleanups.push(() => ws.dispose());
  return { el, ws };
}

describe('workbench', () => {
  it('opens on Home, a dashboard of the widgets, and going home empties the editors', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    expect(root.nav.location().stack[0]?.node).toBe('hub.home');
    expect(title(el)).toBe('Home');
    const board = el.querySelector('.sp-egroup[data-focused] [data-part="home"]')!;
    expect(Array.from(board.querySelectorAll('[data-part="widget-item"]')).map((s) => s.getAttribute('aria-label'))).toEqual(['Hosts online', 'Machines']);
    expect(act(el, 'Home').hasAttribute('data-here')).toBe(true);
    run(() => root.nav.home());
    await tick();
    await tick();
    expect(root.nav.location().stack).toEqual([]);
    // An empty group is empty: no list of apps.
    expect(el.querySelector('.sp-main [data-part="nav-level"]')).toBeNull();
    expect(el.querySelector('.sp-egroup[data-focused] .sp-area__main')!.textContent).toBe('');
  });

  it("marks a view's icon with its entries' badge, and says it after its name", async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    // Hosts says one is offline; Mesh, which holds it, shows that.
    const mesh = act(el, 'Mesh');
    expect(mesh.querySelector('.sp-bench__act-badge .sp-dot--error')).not.toBeNull();
    expect(mesh.getAttribute('aria-description')).toBe('A host is offline');
    expect(mesh.dataset.tip).toBe('Mesh · A host is offline');
    expect(act(el, 'Team').querySelector('.sp-bench__act-badge')).toBeNull();
  });

  it('has Home, then a view per group on the activity bar, and Settings only on the gear', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const views = Array.from(el.querySelectorAll('.sp-bench__activity .sp-bench__act')).map((b) => b.getAttribute('aria-label'));
    // Projects lead; a top-level collection in no group is a view of its own; Mesh holds the machines, peers and hosts.
    expect(views).toEqual(['Home', 'Projects', 'Chats', 'Mesh', 'Team', 'Settings']);
    // The app's mark over the activity bar goes nowhere.
    expect(el.querySelector('.sp-appbar__mark')!.tagName).toBe('SPAN');
    run(() => act(el, 'Mesh').click());
    await tick();
    expect(['Peers', 'Machines', 'Hosts'].map((l) => !!row(sideBar(el), l))).toEqual([true, true, true]);
    // The hub's details and its access rules are pages of Settings, not screens of their own.
    expect(row(sideBar(el), 'Overview')).toBeUndefined();
    for (const v of ['Mesh', 'Projects', 'Team']) {
      if (act(el, v).getAttribute('aria-pressed') !== 'true') run(() => act(el, v).click());
      await tick();
      expect(row(sideBar(el), 'Settings')).toBeUndefined();
    }
    // Settings is a window over the workbench: the place under it stays.
    const before = root.nav.location();
    run(() => act(el, 'Settings').click());
    await tick();
    expect(root.nav.location()).toBe(before);
    expect(act(el, 'Settings').getAttribute('aria-pressed')).toBe('true');
    const win = () => document.querySelector<HTMLElement>('.sp-settings-win');
    const labels = () => Array.from(win()!.querySelectorAll('.sp-side__label')).map((l) => l.textContent?.trim());
    expect(labels()).toEqual(['Appearance', 'Hubs', 'Sign-in', 'Storage', 'Hub access', 'Health', 'About', 'Developer']);
    expect(row(win()!, 'Appearance')!.getAttribute('aria-current')).toBe('page');
    expect(win()!.querySelector('.sp-settings-win__name')?.textContent).toBe('Appearance');
    // The search keeps the pages whose names or settings match.
    const find = win()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    type(find, 'accent');
    await tick();
    expect(labels()).toEqual(['Appearance']);
    type(find, '');
    await tick();
    expect(labels().length).toBe(8);
    run(() => row(win()!, 'About')!.click());
    await tick();
    expect(win()!.querySelector('[data-screen="overview"]')).not.toBeNull();
    expect(row(win()!, 'About')!.getAttribute('aria-current')).toBe('page');
    expect(root.nav.location()).toBe(before);
    // Any way into Settings opens the window at that page.
    run(() => document.querySelector<HTMLButtonElement>('.sp-dialog [aria-label="Close"]')!.click());
    await tick();
    expect(win()).toBeNull();
    run(() => root.nav.go('hub.hubs'));
    await tick();
    expect(row(win()!, 'Hubs')!.getAttribute('aria-current')).toBe('page');
    expect(root.nav.location()).toBe(before);
    // A move elsewhere closes it.
    run(() => root.nav.home());
    await tick();
    expect(win()).toBeNull();
  });

  it('lists a top-level collection’s items as its view, searches it from its head, and opens a project as a workspace', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    // Projects is the first view, shown from the start.
    expect(act(el, 'Projects').getAttribute('aria-pressed')).toBe('true');
    // The list is the side bar, its search behind an icon in the head; the place shown stays.
    expect(head(el).textContent).toContain('Projects');
    expect(sideBar(el).querySelector('input[type="search"]')).toBeNull();
    expect(title(el)).toBe('Home');
    // Ctrl+F in the pane opens its search on a row under the head, which keeps its name; Escape clears and closes it.
    run(() => row(sideBar(el), 'Website')!.focus());
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true })));
    await tick();
    const find = () => sideBar(el).querySelector<HTMLInputElement>('.sp-bench__vrow input[type="search"]');
    expect(find()).not.toBeNull();
    expect(head(el).textContent).toContain('Projects');
    type(find()!, 'zzz');
    await tick();
    expect(row(sideBar(el), 'Website')).toBeUndefined();
    run(() => find()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await tick();
    expect(find()).toBeNull();
    expect(row(sideBar(el), 'Website')).toBeDefined();
    // Its table opens as a tab from the view options.
    await viewOption(head(el), 'Projects', 'Open Projects as a tab');
    expect(title(el)).toBe('Projects');
    // A project is a workspace: the activity bar becomes its own, Home first, and the side bar what it has to browse.
    run(() => row(sideBar(el), 'Website')!.click());
    await tick();
    expect(root.nav.workspace()?.title).toBe('Website');
    // Home is the root's: a workspace has none on its activity bar.
    expect(Array.from(el.querySelectorAll('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act')).map((b) => b.getAttribute('aria-label'))).toEqual(['Files', 'Settings']);
    expect(row(sideBar(el), 'README.md')).toBeDefined();
    // The trail's leading slash leaves it for the hub's own places, at the dashboard.
    run(() => appBar(el).querySelector<HTMLButtonElement>('[aria-label="Go to Home"]')!.click());
    await tick();
    expect(root.nav.workspace()).toBeUndefined();
    expect(root.nav.location().stack[0]?.node).toBe('hub.home');
  });

  it('folds a collection’s items out under its row, and opens a thing with pages under a strip of them, never drilling', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => act(el, 'Team').click());
    await tick();
    const fold = (label: string) => sideBar(el).querySelector<HTMLButtonElement>(`.sp-side__twist[aria-label$="${label}"]`)!;
    // Folded, until it is shown or folded out.
    expect(fold('Groups').getAttribute('aria-expanded')).toBe('false');
    expect(row(sideBar(el), 'Operations')).toBeUndefined();
    run(() => fold('Groups').click());
    await tick();
    expect(row(sideBar(el), 'Operations')).toBeDefined();
    expect(title(el)).toBe('Home');
    run(() => fold('Groups').click());
    await tick();
    expect(row(sideBar(el), 'Operations')).toBeUndefined();
    // Opening it shows its table in the tab, keeps the side bar where it is and folds it out.
    run(() => row(sideBar(el), 'Groups')!.click());
    await tick();
    expect(title(el)).toBe('Groups');
    expect(head(el).textContent).toBe('Team');
    expect(row(sideBar(el), 'People')).toBeDefined();
    expect(fold('Groups').getAttribute('aria-expanded')).toBe('true');
    // A thing with pages of its own opens with them as a strip over the editor; the side bar stays the view's tree.
    run(() => row(sideBar(el), 'Operations')!.click());
    await tick();
    expect(head(el).textContent).toBe('Team');
    expect(row(sideBar(el), 'Operations')!.closest('.sp-side__row')!.hasAttribute('data-current')).toBe(true);
    const strip = () => Array.from(el.querySelectorAll('.sp-bench__tabs--pages [role="tab"]')).map((t) => t.textContent?.trim());
    expect(strip()).toEqual(['Members', 'Settings']);
  });

  it('folds a subject’s pages out under its row as a tree, and a collection in it only when its items go somewhere', async () => {
    registerFakeHub();
    const c = root.contributions;
    const undo = [
      c.nodes.add({ kind: 'subject', id: 't.rook', label: 'Rook', icon: 'box', in: 'apps' }),
      c.nodes.add({ kind: 'page', id: 't.rook.about', label: 'About', in: 't.rook', render: () => 'about' }),
      c.nodes.add({
        kind: 'collection',
        id: 't.rook.boxes',
        label: 'Boxes',
        in: 't.rook',
        show: 'own',
        noun: 'box',
        search: true,
        items: (q) => [{ id: 'b1', label: 'Box one' }, { id: 'b2', label: 'Box two' }].filter((b) => !q.text || b.label.toLowerCase().includes(q.text.toLowerCase())).map((b) => ({ ...b, ref: { kind: 't.box', ...b } })),
      }),
    ];
    cleanups.push(() => undo.forEach((u) => u()));
    const { el } = mounted();
    await tick();
    run(() => act(el, 'Apps').click());
    await tick();
    const twist = (label: string) => row(sideBar(el), label)!.closest('.sp-side__row')!.querySelector<HTMLButtonElement>('.sp-side__twist');
    // Folded until it is opened or folded out; then its pages are rows under it, and the side bar stays the view's.
    expect(row(sideBar(el), 'About')).toBeUndefined();
    run(() => twist('Rook')!.click());
    await tick();
    expect(row(sideBar(el), 'About')).toBeDefined();
    run(() => row(sideBar(el), 'About')!.click());
    await tick();
    expect(head(el).textContent).toBe('Apps');
    expect(title(el)).toBe('About');
    run(() => row(sideBar(el), 'Boxes')!.click());
    await tick();
    // A box has no page, so its items go nowhere: the row opens the list, and nothing folds out.
    expect(head(el).textContent).toBe('Apps');
    expect(row(sideBar(el), 'Boxes')!.getAttribute('aria-current')).toBe('page');
    expect(twist('Boxes')).toBeNull();
    expect(row(sideBar(el), 'Box one')).toBeUndefined();
    // With a page, they go somewhere: the collection folds out in the tree.
    undo.push(c.nodes.add({ kind: 'page', id: 't.box.about', for: 't.box', label: 'Box', render: () => 'box' }));
    run(() => root.nav.go('t.rook.boxes'));
    await tick();
    expect(row(sideBar(el), 'About')).toBeDefined();
    expect(twist('Boxes')).not.toBeNull();
    expect(row(sideBar(el), 'Box one')).toBeDefined();
    expect(row(sideBar(el), 'Box two')).toBeDefined();
  });

  it('puts the history in the app bar and what can be done here in the tab bar, with no trail over the page', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const bar = () => el.querySelector('.sp-egroup[data-focused] .sp-egroup__bar')!;
    run(() => root.nav.go('machines'));
    await tick();
    expect(el.querySelector('[data-part="trail"], .sp-main__head')).toBeNull();
    expect(el.querySelector('.sp-area [aria-label="Back"], .sp-area [aria-label="Commands"]')).toBeNull();
    expect(appBar(el).querySelector('[aria-label="Back"]')).not.toBeNull();
    expect(head(el).querySelector('[aria-label="Back"]')).toBeNull();
    expect(bar().querySelector('[aria-label="Back"]')).toBeNull();
    expect(bar().querySelector('[data-part="stepper"], [aria-label="Refresh"]')).toBeNull();
    expect(bar().textContent).not.toContain('Switch hub');
    expect(appBar(el).querySelector('[aria-label="Immersive layout"]')).toBeNull();

    // People, Groups and Grants are the Team view.
    run(() => act(el, 'Team').click());
    await tick();
    run(() => row(sideBar(el), 'Groups')!.click());
    await tick();
    expect(title(el)).toBe('Groups');

    // A group drills in; back returns to Groups, forward to the group.
    run(() => root.nav.open({ kind: 'group', id: 'ops', label: 'Operations' }));
    await tick();
    expect(root.nav.location().stack.at(-1)?.ref?.id).toBe('ops');
    run(() => (appBar(el).querySelector('[aria-label="Back"]') as HTMLButtonElement).click());
    await tick();
    expect(title(el)).toBe('Groups');
    run(() => (appBar(el).querySelector('[aria-label="Forward"]') as HTMLButtonElement).click());
    await tick();
    expect(root.nav.location().stack.at(-1)?.ref?.id).toBe('ops');
    // With the side bar hidden, the history stays in the app bar.
    run(() => act(el, 'Team').click());
    await tick();
    expect(el.querySelector('.sp-sidebar')).toBeNull();
    expect(appBar(el).querySelector('[aria-label="Back"]')).not.toBeNull();
  });

  it('cuts a workspace by purpose: its home and lists on the activity bar, what runs and sets it up on the right rail', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const left = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act'));
    const rail = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.sp-bench__activity--right .sp-bench__act'));
    const named = (list: HTMLButtonElement[], label: string) => list.find((b) => b.getAttribute('aria-label') === label)!;
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    // The app bar has the way here; the side bar's head names what it lists, once the workspace's side bar is up.
    await until(() => expect(head(el).textContent).toBe('Sessions'));
    expect(appBar(el).querySelector('nav[aria-label="Where this is"]')?.textContent).toBe('/Hosts/atelier');
    // Home leads and the foot stays; the middle of the activity bar is the workspace's local navigation, what there is
    // to browse. It only changes the side bar.
    expect(left().map((b) => b.getAttribute('aria-label'))).toEqual(['Sessions', 'Settings']);
    expect(named(left(), 'Sessions').getAttribute('aria-pressed')).toBe('true');
    expect(row(sideBar(el), 'shell')).toBeDefined();
    expect(sideBar(el).querySelector('.sp-side__heading')).toBeNull();
    // Its icon again hides the side bar and shows it.
    run(() => named(left(), 'Sessions').click());
    await tick();
    expect(el.querySelector('.sp-bench__side')).toBeNull();
    run(() => named(left(), 'Sessions').click());
    await tick();
    expect(row(sideBar(el), 'shell')).toBeDefined();
    // The right rail's top is the local side bar, the home page first, in the module's order; its foot the local
    // actions: a desktop, which can't be drawn in a side bar, then what sets it up.
    expect(rail().map((b) => b.getAttribute('aria-label'))).toEqual(['Overview', 'Logs', 'Units', 'Remote desktop', 'Settings']);
    // It shows the first that is not the home page until one is picked.
    expect(named(rail(), 'Logs').getAttribute('aria-pressed')).toBe('true');
    run(() => named(rail(), 'Overview').click());
    await tick();
    expect(root.nav.current()?.page).toBeUndefined();
    expect(named(rail(), 'Overview').getAttribute('aria-pressed')).toBe('true');
    run(() => named(rail(), 'Logs').click());
    await tick();
    expect(named(rail(), 'Logs').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.sp-bench__right')!.textContent).toContain('session opened for user root');
    await viewOption(el.querySelector('.sp-bench__right')!, 'Logs', 'Open Logs as a tab');
    expect(root.nav.current()?.page).toBe('host.logs');
    run(() => named(rail(), 'Remote desktop').click());
    await tick();
    expect(root.nav.current()?.page).toBe('host.desktop');
    expect(named(rail(), 'Remote desktop').getAttribute('aria-current')).toBe('page');
    // A page that is one surface fills its group, without the page margins; others keep them.
    expect(el.querySelector('.sp-egroup[data-focused] .sp-egroup__body')!.hasAttribute('data-fill')).toBe(true);
    run(() => named(rail(), 'Settings').click());
    await tick();
    expect(root.nav.current()?.page).toBe('host.settings');
    expect(el.querySelector('.sp-egroup[data-focused] .sp-egroup__body')!.hasAttribute('data-fill')).toBe(false);
    // The app bar's trail leads out to the list it came from, and the views come back.
    run(() => [...appBar(el).querySelectorAll<HTMLButtonElement>('.sp-trail__link')].find((b) => b.textContent === 'Hosts')!.click());
    await tick();
    expect(row(sideBar(el), 'basement-nas')).toBeDefined();
    expect(left().map((b) => b.getAttribute('aria-label'))).toContain('Team');
  });

  it('opens what a list in a page opens as a tab after the list, never beside it in the page', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const tabs = () => Array.from(el.querySelectorAll('.sp-egroup[data-focused] .sp-etab')).map((t) => `${t.hasAttribute('data-preview') ? '~' : ''}${t.querySelector('.sp-etab__label')!.textContent}`);
    run(() => root.nav.go('groups'));
    await tick();
    expect(tabs()).toEqual(['~Groups']);
    const item = await until(() => Array.from(el.querySelectorAll<HTMLElement>('.sp-egroup__body :is(tr[data-key], [data-part="list-row"])')).find((r) => r.textContent!.includes('Developers'))!);
    run(() => (item.querySelector<HTMLElement>('td, .sp-list__open, button') ?? item).click());
    await tick();
    expect(root.nav.side()).toBeUndefined();
    expect(tabs()).toEqual(['Groups', '~Developers']);
  });

  it('opens Settings over a workspace: the workspace keeps its place, rails and tabs', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const tabs = () => Array.from(el.querySelectorAll('.sp-egroup[data-focused] .sp-egroup__tabs .sp-etab__label')).map((t) => t.textContent);
    const left = () => Array.from(el.querySelectorAll('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act')).map((b) => b.getAttribute('aria-label'));
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    expect(tabs()).toEqual(['atelier']);
    run(() => act(el, 'Settings').click());
    await tick();
    expect(document.querySelector('.sp-settings-win')).not.toBeNull();
    expect(root.nav.workspace()?.title).toBe('atelier');
    expect(tabs()).toEqual(['atelier']);
    expect(left()).toEqual(['Sessions', 'Settings']);
    expect(appBar(el).querySelector('nav[aria-label="Where this is"]')?.textContent).toBe('/Hosts/atelier');
    // Closing it leaves the workspace as it was.
    // to the workspace as it was.
    run(() => document.querySelector<HTMLButtonElement>('.sp-dialog [aria-label="Close"]')!.click());
    await tick();
    expect(document.querySelector('.sp-settings-win')).toBeNull();
    expect(tabs()).toEqual(['atelier']);
    expect(root.nav.workspace()?.title).toBe('atelier');
  });

  it('leaves a workspace from the trail’s root, back to the hub’s own places and tabs', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const left = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act')).map((b) => b.getAttribute('aria-label'));
    run(() => root.nav.go('machines'));
    await tick();
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    expect(left()).toContain('Sessions');
    expect(left()).not.toContain('Home');
    run(() => appBar(el).querySelector<HTMLButtonElement>('[aria-label="Go to Home"]')!.click());
    await tick();
    expect(root.nav.workspace()).toBeUndefined();
    expect(left()).toContain('Team');
    expect(left()).not.toContain('Sessions');
    expect(act(el, 'Home').hasAttribute('data-here')).toBe(true);
  });

  it('keeps a workspace whose last tab closes, showing nothing, and leaves its tabs behind when it is left', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const tabs = () => Array.from(el.querySelectorAll('.sp-egroup[data-focused] .sp-egroup__tabs .sp-etab__label')).map((t) => t.textContent);
    const left = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act')).map((b) => b.getAttribute('aria-label'));
    run(() => root.nav.go('machines'));
    await tick();
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    expect(tabs()).toEqual(['atelier']);
    run(() => el.querySelector<HTMLButtonElement>('.sp-etab__btn[aria-label="Close atelier"]')!.click());
    await tick();
    await tick();
    // Still in the host: its rails stay, no tab, and the editors are empty.
    expect(root.nav.workspace()?.title).toBe('atelier');
    expect(left()).toContain('Sessions');
    expect(tabs()).toEqual([]);
    expect(el.querySelector('.sp-egroup[data-focused] .sp-area__main')!.textContent).toBe('');
    // A place of it opened from there gets a tab again.
    run(() => el.querySelector<HTMLButtonElement>('.sp-bench__activity--right [aria-label="Settings"]')!.click());
    await tick();
    expect(tabs()).toEqual(['Settings']);
    // Leaving it leaves its tabs with it.
    run(() => root.nav.go('machines'));
    await tick();
    expect(tabs()).not.toContain('Settings');
    expect(tabs()).not.toContain('atelier');
  });

  it('keeps tabs per workspace, so one host never shows another’s', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const tabs = () => Array.from(el.querySelectorAll('.sp-egroup[data-focused] .sp-egroup__tabs .sp-etab__label')).map((t) => t.textContent);
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    run(() => root.nav.setPage('host.logs'));
    await tick();
    expect(tabs()).toEqual(['Logs']);
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h2', label: 'basement-nas' }));
    await tick();
    expect(tabs()).toEqual(['basement-nas']);
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }, { page: 'host.settings' }));
    await tick();
    expect(tabs()).toEqual(['Settings']);
    // Out of every workspace, the tabs are the hub's own again.
    run(() => root.nav.go('machines'));
    await tick();
    expect(tabs()).not.toContain('Settings');
    expect(tabs()).not.toContain('basement-nas');
  });

  it('lists the scope’s tools in the right side bar, opens their items there, and leaves them off the left', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const rail = () => Array.from(el.querySelectorAll('.sp-bench__activity--right .sp-bench__act')).map((b) => b.getAttribute('aria-label'));
    const right = () => el.querySelector<HTMLElement>('.sp-bench__right');
    // The views are global, on the left only: no menu moves them, and the right rail has nothing at the root.
    expect(rail()).toEqual([]);
    run(() => root.nav.go('hosts'));
    run(() => root.nav.open({ kind: 'host', id: 'h1', label: 'atelier' }));
    await tick();
    // In a host, its units open beside it: they are on the right rail, not in the left side bar, before its places.
    expect(rail()).toEqual(['Overview', 'Logs', 'Units', 'Remote desktop', 'Settings']);
    expect(row(sideBar(el), 'Units')).toBeUndefined();
    expect(right()!.closest('.sp-bench__frame')).toBe(el.querySelector('.sp-egroup')!.closest('.sp-bench__frame'));
    run(() => el.querySelector<HTMLButtonElement>('.sp-bench__activity--right [aria-label="Units"]')!.click());
    await tick();
    expect(right()!.querySelector('.sp-bench__vtitle')?.textContent).toBe('Units');
    run(() => right()!.querySelector<HTMLButtonElement>('[aria-label="Search Units"]')!.click());
    await tick();
    type(right()!.querySelector<HTMLInputElement>('input[type="search"]')!, 'cups');
    await tick();
    expect(row(right()!, 'nginx.service')).toBeUndefined();
    run(() => row(right()!, 'cups.service')!.click());
    await tick();
    // The unit opens in the panel, in the same side bar, and goes back to the list.
    expect(root.nav.panel()).toBe('playground.unit');
    expect(rail()).toEqual(['Overview', 'Logs', 'Units', 'Remote desktop', 'Settings']);
    expect(right()!.querySelector('.sp-bench__vtitle')?.textContent).toBe('cups.service');
    expect(right()!.textContent).toContain('h1');
    run(() => right()!.querySelector<HTMLButtonElement>('[aria-label="Back to Units"]')!.click());
    await tick();
    expect(root.nav.panel()).toBeUndefined();
    expect(row(right()!, 'cups.service')).toBeDefined();
    // Ctrl+Alt+B and the rail's icon hide and show it.
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', ctrlKey: true, altKey: true, cancelable: true })));
    await tick();
    expect(right()).toBeNull();
    expect(rail()).toEqual(['Overview', 'Logs', 'Units', 'Remote desktop', 'Settings']);
    run(() => el.querySelector<HTMLButtonElement>('.sp-bench__activity--right [aria-label="Units"]')!.click());
    await tick();
    expect(right()).not.toBeNull();
    // Out of the host, its tools go.
    run(() => root.nav.go('machines'));
    await tick();
    expect(rail()).toEqual([]);
    expect(right()).toBeNull();
  });

  it('shows the hub and its status, and switches hubs only in Settings', async () => {
    const { el } = mounted();
    await tick();
    expect(el.querySelector('.sp-sidebar__hub')).toBeNull();
    // A connection that is up says nothing; the hub is named in Settings.
    expect(appBar(el).querySelector('.sp-dot')).toBeNull();
    expect(appBar(el).textContent).not.toContain('Playground');
    expect(el.querySelector('nav[aria-label="Hubs"]')).toBeNull();
    expect(el.textContent).not.toContain('Connect a hub');
    // Ctrl+Shift+K does not switch hubs.
    const ev = new KeyboardEvent('keydown', { key: 'K', ctrlKey: true, shiftKey: true, cancelable: true });
    run(() => window.dispatchEvent(ev));
    await tick();
    expect(ev.defaultPrevented).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    run(() => act(el, 'Settings').click());
    await tick();
    const win = document.querySelector<HTMLElement>('.sp-settings-win')!;
    run(() => row(win, 'Hubs')!.click());
    await tick();
    await tick();
    const hubs = win.querySelector('[data-screen="settings"]')!;
    expect(hubs.textContent).toContain('cloud');
    expect(win.textContent).toContain('Add a hub');
  });

  it('a status item that throws fails in its own place, with a retry, and the rest of the bar stays', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const Item = () => {
      if (broken) throw new Error('no reading');
      return createElement('span', { 'data-status': 'fine' }, 'reading');
    };
    cleanups.push(root.contributions.status.add({ id: 'test.reading', label: 'Reading', render: Item }));
    cleanups.push(root.contributions.status.add({ id: 'test.other', render: () => createElement('span', { 'data-status': 'other' }, 'other') }));
    const { el } = mounted();
    await tick();
    expect(appBar(el).textContent).toContain('Reading failed');
    expect(appBar(el).querySelector('[data-status=other]')).not.toBeNull();
    expect(el.querySelector('.sp-bench__side')).not.toBeNull();
    // Without a label it is named by its id.
    const drop = root.contributions.status.add({
      id: 'test.unlabelled',
      render: () => {
        throw new Error('no reading');
      },
    });
    await tick();
    expect(appBar(el).textContent).toContain('test.unlabelled failed');
    run(drop);
    await tick();
    broken = false;
    run(() => appBar(el).querySelector<HTMLButtonElement>('[data-part=guard] button[aria-label="Try again"]')!.click());
    await tick();
    expect(appBar(el).querySelector('[data-status=fine]')).not.toBeNull();
    expect(appBar(el).querySelector('[data-part=guard]')).toBeNull();
    quiet.mockRestore();
  });

  it('opens the palette with Ctrl+K and goes where it is told', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true })));
    await tick();
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    type(input, 'peers');
    await tick();
    run(() => (document.querySelector('.sp-palette__item') as HTMLElement).click());
    await tick();
    expect(title(el)).toBe('Peers');
    expect(document.querySelector('.sp-palette__input')).toBeNull();
  });

  it('opens a panel from Ctrl+Shift+P beside the place, about the thing shown', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => root.nav.go('machines'));
    await tick();
    run(() => root.nav.open({ kind: 'machine', id: 'm1', label: 'build-01' }));
    await tick();
    const ev = new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, cancelable: true });
    run(() => window.dispatchEvent(ev));
    await tick();
    expect(ev.defaultPrevented).toBe(true);
    const input = document.querySelector<HTMLInputElement>('.sp-palette__input')!;
    expect(input).not.toBeNull();
    type(input, '>Notes');
    await tick();
    run(() => [...document.querySelectorAll<HTMLElement>('.sp-palette__item')].find((i) => i.textContent?.includes('Notes'))!.click());
    await tick();
    // A panel has a region of its own, outside the editors.
    expect(el.querySelector('.sp-egroup [data-panel]')).toBeNull();
    expect(el.querySelector('.sp-bench__region .sp-bench__aux')?.textContent).toContain('About build-01');
    expect(el.querySelector('.sp-bench__activity--right [aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Notes');
    run(() => root.nav.closePanel());
    run(() => root.nav.go('hub.nodes'));
    await tick();
  });

  it('shows the pill, and the shell over the app with Ctrl+.', async () => {
    const stop = run(() => mountSwitcher(FAKE_CONTEXT, { name: 'Notes' }));
    cleanups.push(stop);
    await tick();
    const pill = document.querySelector<HTMLButtonElement>('.sp-fab')!;
    expect(pill.textContent).toContain('Crow');
    run(() => pill.click());
    await tick();
    expect(pill.hidden).toBe(true);
    expect(document.querySelector('.sp-tabout .sp-bench')).not.toBeNull();
    run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true })));
    await tick();
    expect(pill.hidden).toBe(false);
  });
});

describe('workbench editor groups', () => {
  const strip = (el: ParentNode) => Array.from(el.querySelectorAll<HTMLElement>('.sp-egroup__tabs [role="tab"]'));
  const tab = (el: ParentNode, label: string) => strip(el).find((t) => t.textContent?.trim() === label);
  const groups = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.sp-egroup'));
  // The menu open now: one that is closing may still be in the page.
  const menuItem = (label: string) =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-part="context-menu"][role="menu"]:not([data-ending-style]) [role="menuitem"]'))
      .filter((i) => i.textContent?.trim() === label)
      .at(-1);
  const rightClick = (target: Element) =>
    run(() => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
  const key = (init: KeyboardEventInit) => run(() => window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));

  async function twoKept() {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    for (const id of ['machines', 'hub.nodes']) {
      run(() => root.nav.go(id));
      await tick();
      run(() => strip(el).find((t) => t.getAttribute('aria-selected') === 'true')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    }
    await tick();
    return el;
  }

  it('searches and filters a collection from a row under the tab bar, with no query bar in the page', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => root.nav.go('machines'));
    await tick();
    const group = () => el.querySelector<HTMLElement>('.sp-egroup[data-focused]')!;
    // The list draws no search or folders of its own: they are the bar's.
    expect(group().querySelector('.sp-egroup__stage [data-part="collection-query"]')).toBeNull();
    expect(group().querySelector('.sp-head-row')).toBeNull();
    const search = group().querySelector<HTMLButtonElement>('.sp-egroup__bar [aria-label="Search Machines"]')!;
    run(() => search.click());
    await tick();
    // The open search fills the row under the bar.
    const field = group().querySelector<HTMLInputElement>('.sp-head-row input[type="search"]')!;
    expect(field.getAttribute('placeholder')).toBe('Find a machine');
    type(field, 'gpu');
    await tick();
    expect(root.nav.collection('machines')!.items().map((i) => i.label)).toEqual(['gpu-lab']);
    // The folders, the sort and the grouping are view options in the bar's menu.
    run(() => group().querySelector<HTMLButtonElement>('.sp-egroup__bar [aria-label="More actions"]')!.click());
    await tick();
    expect([...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent?.trim())).toContain('Running');
    run(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await tick();
    // While the search narrows the list the row stays; Escape in it clears it and folds it away.
    run(() => group().querySelector<HTMLInputElement>('.sp-head-row input[type="search"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await tick();
    expect(root.nav.collection('machines')!.query().text ?? '').toBe('');
    expect(group().querySelector('.sp-head-row')).toBeNull();
  });

  it('takes a page’s search and tools into the bar, and its search behind the bar’s icon', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => root.nav.go('people'));
    await tick();
    const group = () => el.querySelector<HTMLElement>('.sp-egroup[data-focused]')!;
    // happy-dom lays nothing out, so every tool fits the bar.
    expect(group().querySelector('.sp-egroup__bar [data-tool="role"]')?.textContent).toContain('Admins');
    expect(group().querySelector('.sp-egroup__stage [data-part="page-head"], .sp-egroup__stage input[type="search"]')).toBeNull();
    const icons = [...group().querySelectorAll('.sp-egroup__bar .sp-head-acts > button')].map((b) => b.getAttribute('aria-label'));
    // Invite keeps its icon first by its priority; Export follows by its order.
    expect(icons.slice(0, 2)).toEqual(['Invite someone', 'Export']);
    run(() => group().querySelector<HTMLButtonElement>('[aria-label="Search People"]')!.click());
    await tick();
    type(group().querySelector<HTMLInputElement>('.sp-head-row input[type="search"]')!, 'grace');
    await tick();
    expect(group().querySelector('.sp-egroup__stage')!.textContent).toContain('Grace Hopper');
    expect(group().querySelector('.sp-egroup__stage')!.textContent).not.toContain('Ada Lovelace');
  });

  it('names a tab as its thing is named now, shown or not', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => root.nav.go('machines'));
    await tick();
    run(() => root.nav.open({ kind: 'machine', id: 'm1', label: 'build-01' }, { from: 'machines' }));
    await tick();
    run(() => strip(el).find((t) => t.getAttribute('aria-selected') === 'true')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await tick();
    expect(tab(el, 'build-01')).toBeDefined();
    const rename = (label: string) => {
      const c = root.nav.collection('machines')!;
      run(() => void c.node().ops!.rename!(c.all().find((i) => i.id === 'm1')!, label));
    };
    // Renamed while it shows: its tab follows.
    rename('build-renamed');
    await tick();
    expect(tab(el, 'build-renamed')).toBeDefined();
    // Renamed while another tab shows: its tab follows too.
    run(() => root.nav.go('hub.nodes'));
    await tick();
    rename('build-final');
    await tick();
    expect(tab(el, 'build-final')).toBeDefined();
    expect(tab(el, 'build-renamed')).toBeUndefined();
    rename('build-01');
    await tick();
  });

  it('pins a tab to the front and spares it from Close others', async () => {
    const el = await twoKept();
    rightClick(tab(el, 'Peers')!);
    await tick();
    run(() => menuItem('Pin')!.click());
    await tick();
    expect(strip(el)[0]!.closest('.sp-etab')!.hasAttribute('data-pinned')).toBe(true);
    rightClick(tab(el, 'Machines')!);
    await tick();
    run(() => menuItem('Close others')!.click());
    await tick();
    expect(strip(el).length).toBe(2);
  });
  it('opens a tab’s menu on a right-click, and splits it off to the right', async () => {
    const el = await twoKept();
    rightClick(tab(el, 'Peers')!);
    await tick();
    expect(menuItem('Close others')).toBeDefined();
    expect(menuItem('Pin')).toBeDefined();
    run(() => menuItem('Split right')!.click());
    await tick();
    expect(groups(el).length).toBe(2);
    // The new group has the copy, focused; the old one still has both.
    expect(strip(groups(el)[1]!).map((t) => t.textContent?.trim())).toEqual(['Peers']);
    expect(strip(groups(el)[0]!).length).toBe(2);
    expect(groups(el)[1]!.hasAttribute('data-focused')).toBe(true);
    expect(el.querySelectorAll('.sp-editors__line').length).toBe(1);
  });

  it('focuses a group on a pointer down in it, and moves the location to what it shows', async () => {
    const el = await twoKept();
    run(() => tab(el, 'Machines')!.click());
    await tick();
    key({ key: '\\', ctrlKey: true });
    await tick();
    expect(groups(el).length).toBe(2);
    run(() => tab(groups(el)[0]!, 'Peers')!.click());
    await tick();
    expect(root.nav.location().stack[0]?.node).toBe('hub.nodes');
    run(() => groups(el)[1]!.querySelector('.sp-egroup__stage')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' })));
    await tick();
    expect(root.nav.location().stack[0]?.node).toBe('machines');
    expect(groups(el)[1]!.hasAttribute('data-focused')).toBe(true);
    // The group not focused still shows what its tab is on.
    expect(groups(el)[0]!.querySelector('.sp-etab[data-current]')?.textContent).toContain('Peers');
    expect(groups(el)[0]!.querySelector('.sp-area')?.textContent).toContain('Linked hubs');
  });

  it('closes with Alt+W, steps with Alt+] and joins a group back into its neighbour', async () => {
    const el = await twoKept();
    key({ key: ']', code: 'BracketRight', altKey: true });
    await tick();
    expect(root.nav.location().stack[0]?.node).toBe('machines');
    key({ key: 'w', code: 'KeyW', altKey: true });
    await tick();
    expect(strip(el).map((t) => t.textContent?.trim())).toEqual(['Peers']);
    expect(root.nav.location().stack[0]?.node).toBe('hub.nodes');
    key({ key: '\\', ctrlKey: true });
    await tick();
    expect(groups(el).length).toBe(2);
    await viewOption(groups(el)[1]!.querySelector('.sp-egroup__bar')!, 'More', 'Join with the neighbouring group');
    expect(groups(el).length).toBe(1);
    expect(strip(el).map((t) => t.textContent?.trim())).toEqual(['Peers']);
  });



  it('opens a place as a tab of its own: the + button, Alt+T, a middle-click, a Ctrl+click and the context menu', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    const names = () => strip(el).map((t) => t.textContent?.trim());
    // Machines is a list in Mesh: its items fold out under its row once it is shown.
    const toList = async () => {
      if (!row(sideBar(el), 'db-primary')) run(() => row(sideBar(el), 'Machines')!.click());
      await tick();
    };
    run(() => root.nav.go('machines'));
    await tick();
    expect(names()).toEqual(['Machines']);
    // The + is a menu: an empty tab, or a place, a list's items in a submenu of their own.
    const plus = async (...path: string[]) => {
      run(() => el.querySelector<HTMLButtonElement>('.sp-egroup__new [aria-label="New tab"]')!.click());
      await tick();
      for (const label of path) {
        const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((m) => m.textContent?.trim() === label).at(-1)!;
        expect(entry).toBeDefined();
        run(() => entry.click());
        await tick();
      }
      await tick();
    };
    await plus('Mesh', 'Peers');
    expect(names()).toEqual(['Machines', 'Peers']);
    run(() => el.querySelector<HTMLButtonElement>('.sp-etab__btn[aria-label="Close Peers"]')!.click());
    await tick();
    // An empty tab: what is opened from it gets its own tab; the preview stays.
    await plus('New tab');
    expect(names()).toEqual(['Machines', 'New tab']);
    expect(root.nav.location().stack).toEqual([]);
    run(() => act(el, 'Team').click());
    await tick();
    run(() => row(sideBar(el), 'Groups')!.click());
    await tick();
    expect(names()).toEqual(['Machines', 'Groups']);
    // Closing a new tab goes back to the tab it was opened from.
    key({ key: 't', code: 'KeyT', altKey: true });
    await tick();
    expect(names()).toContain('New tab');
    run(() => el.querySelector<HTMLButtonElement>('[aria-label="Close the new tab"]')!.click());
    await tick();
    expect(names()).toEqual(['Machines', 'Groups']);
    expect(root.nav.location().stack[0]?.node).toBe('groups');

    // A middle-click on a row opens it in a new tab, keeping the others.
    const keepAll = () => strip(el).filter((t) => t.closest('.sp-etab')!.hasAttribute('data-preview')).forEach((t) => t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    run(keepAll);
    run(() => act(el, 'Mesh').click());
    await tick();
    await toList();
    run(() => row(sideBar(el), 'db-primary')!.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })));
    await tick();
    expect(names()).toEqual(expect.arrayContaining(['Machines', 'Groups', 'db-primary']));
    // So does a Ctrl+click in the side bar.
    await toList();
    run(() => row(sideBar(el), 'staging-web')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })));
    await tick();
    expect(names()).toContain('staging-web');
    // The context menu opens a row to the side, in a group of its own.
    await toList();
    rightClick(row(sideBar(el), 'gpu-lab')!);
    await tick();
    expect(menuItem('Open in new tab')).toBeDefined();
    run(() => menuItem('Open to the side')!.click());
    await tick();
    expect(groups(el).length).toBe(2);
    expect(strip(groups(el)[1]!).map((t) => t.textContent?.trim())).toEqual(['gpu-lab']);
  });

  it('never drills from the side bar: subjects and collections fold out with a toggle of their own', async () => {
    registerFakeHub();
    const { el } = mounted();
    await tick();
    run(() => act(el, 'Team').click());
    await tick();
    expect(sideBar(el).querySelector('.sp-side__drill')).toBeNull();
    expect(row(sideBar(el), 'Groups')!.closest('.sp-side__row')!.querySelector('.sp-side__twist')).not.toBeNull();
  });
});

describe('the desktop app’s window', () => {
  it('makes the app bar the title bar, with no window controls drawn over it', async () => {
    (window as { sparrowElectron?: object }).sparrowElectron = {};
    try {
      registerFakeHub();
      const { el } = mounted();
      await tick();
      expect(appBar(el).hasAttribute('data-window')).toBe(true);
    } finally {
      delete (window as { sparrowElectron?: object }).sparrowElectron;
    }
  });
});

describe('paneFor', () => {
  it('takes the pane focus is in, else the one under the pointer, else the one last pressed in', () => {
    document.body.innerHTML = '<aside class="sp-sidebar"><button id="a"></button></aside><section class="sp-egroup"><p id="b"></p></section><p id="out"></p>';
    const [a, b, out] = ['a', 'b', 'out'].map((id) => document.getElementById(id)!);
    expect(paneFor(a, b, null)?.className).toBe('sp-sidebar');
    expect(paneFor(document.body, b, a)?.className).toBe('sp-egroup');
    expect(paneFor(out, null, a)?.className).toBe('sp-sidebar');
    expect(paneFor(out, out, null)).toBeUndefined();
    document.body.innerHTML = '';
  });
});

// Navigation in the shells: the shells draw the trail, the levels and the history from the navigation
// tree; a module's page draws none of it. The fake hub's People, Groups and Grants are in one section, its Hosts
// collection opens hosts, whose pages sit in three groups, and its Chats are an inline collection.
import { expect, test, type Page } from '@playwright/test';

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page, hash: string) => {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.pg')).toBeVisible();
};

/** One step up in the immersive shell: back on a phone, Escape on a desktop, which has no back button. */
const up = async (page: Page) => {
  const back = page.locator('.pg-shell .sp-imm__back');
  if (await back.isVisible()) await back.click();
  else await page.keyboard.press('Escape');
};

/** Goes back to the immersive shell's home: the first slash of the trail, or back on a phone. */
const home = async (page: Page) => {
  const slash = page.locator('.pg-shell .sp-imm__crumbs [aria-label="Go to Home"]');
  if (await slash.isVisible()) await slash.click();
  const back = page.locator('.pg-shell .sp-imm__back');
  while (await back.isVisible()) await back.click();
};

/** Shows a view of the workbench's activity bar (or the hub's, from the app bar's mark) in the side bar, unless it shows already. */
const view = async (page: Page, name: string) => {
  const act = page.locator(`.pg-shell .sp-bench__activity [aria-label="${name}"]`);
  if ((await act.getAttribute('aria-pressed')) !== 'true') await act.click();
};

test('the workbench: a view per group, the history in the app bar, the trail in the side bar’s head, actions in the tab bar', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/workbench');
  const shell = page.locator('.pg-shell');
  const bar = shell.locator('.sp-egroup[data-focused] .sp-egroup__bar');
  const current = bar.locator('.sp-etab[data-current]');
  const side = shell.locator('.sp-bench__side .sp-sidebar');
  const head = shell.locator('.sp-bench__side .sp-bench__vhead');
  // A pane's search opens on a row under its head, which keeps its name.
  const searchRow = shell.locator('.sp-bench__side .sp-bench__vrow');
  const appBar = shell.locator('.sp-bench [data-part="app-bar"]');

  // Home, then a view per group and one per top-level collection in no group, Settings at the foot; the app bar's mark
  // over them goes nowhere, the search is its middle.
  await expect(shell.locator('.sp-bench__activity .sp-bench__act')).toHaveCount(6);
  await expect(appBar.locator('.sp-appbar__mark')).not.toHaveAttribute('href');
  await expect(appBar.locator('.sp-appbar__search')).toBeVisible();
  // The side bars and the editors are panes of one frame.
  await expect(shell.locator('.sp-bench__frame .sp-bench__side')).toHaveCount(1);
  await expect(shell.locator('.sp-bench__frame .sp-egroup')).toHaveCount(1);
  // A collection's view is its items, its head one line with the search behind Ctrl+F. Projects lead, shown from the
  // start.
  await view(page, 'Projects');
  await expect(head).toContainText('Projects');
  await expect(side.locator('.sp-side__label')).toHaveText(['Website', 'Data pipeline', 'Mobile app']);
  await expect(side.getByRole('searchbox')).toHaveCount(0);
  await side.locator('.sp-side__open', { hasText: 'Website' }).focus();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(searchRow.getByRole('searchbox')).toBeFocused();
  await page.keyboard.type('mob');
  await expect(side.locator('.sp-side__label')).toHaveText(['Mobile app']);
  await page.keyboard.press('Escape');
  await expect(side.getByRole('searchbox')).toHaveCount(0);
  await expect(side.locator('.sp-side__label')).toHaveCount(3);
  // With focus in no pane, the key goes to the pane under the pointer.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await side.locator('.sp-side__label', { hasText: 'Mobile app' }).hover();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(searchRow.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(side.getByRole('searchbox')).toHaveCount(0);
  await head.getByRole('button', { name: 'Projects view options' }).click();
  await page.getByRole('menuitem', { name: 'Open Projects as a tab' }).click();
  await expect(current).toContainText('Projects');
  // No trail and no bar of the page's own.
  await expect(shell.locator('[data-part="trail"], .sp-main__head')).toHaveCount(0);
  await expect(shell.locator('.sp-area [aria-label="Commands"], .sp-area [aria-label="Back"]')).toHaveCount(0);
  await expect(bar.locator('[data-part="stepper"], [aria-label="Refresh"]')).toHaveCount(0);
  await expect(appBar.getByRole('button', { name: 'Immersive layout' })).toHaveCount(0);
  // The app's menu is behind the mark.
  await appBar.getByRole('button', { name: 'Crow menu' }).click();
  await expect(page.getByRole('menuitem', { name: /^Search/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // Mesh is a tree: Machines folds its items out under its row, and a machine opens under a strip of its pages, the side
  // bar staying where it is.
  await view(page, 'Mesh');
  await side.locator('.sp-side__label', { hasText: /^Machines$/ }).click();
  await expect(current).toContainText('Machines');
  await side.locator('.sp-side__label', { hasText: 'build-01' }).click();
  await expect(head).toHaveText('Mesh');
  await expect(shell.locator('.sp-bench__tabs--pages [role="tab"]')).toHaveText(['Console', 'Details']);

  // A collection in a group folds out under its row.
  await view(page, 'Team');
  const fold = side.locator('.sp-side__twist[aria-label$="Groups"]');
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await fold.click();
  await expect(side.locator('.sp-side__fold-out .sp-side__label')).toHaveText(['Operations', 'Developers', 'Guests']);
  await fold.click();
  await expect(side.locator('.sp-side__fold-out')).toHaveCount(0);

  // A group opens under a strip of its pages, never drilling the side bar, and the app bar's arrows walk the history.
  await side.locator('.sp-side__label', { hasText: 'Groups' }).click();
  await expect(current).toContainText('Groups');
  await shell.locator('.sp-area').getByText('Operations').click();
  const pages = shell.locator('.sp-bench__tabs--pages [role="tab"]');
  await expect(pages).toHaveText(['Members', 'Settings']);
  await expect(head).toHaveText('Team');
  await appBar.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(current).toContainText('Groups');
  await expect(pages).toHaveCount(0);
  await page.keyboard.press('Control+]');
  await expect(pages).toHaveText(['Members', 'Settings']);
});

test('the workbench opens Settings from the gear as a window, with the hub’s details as a page of it', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/workbench');
  const shell = page.locator('.pg-shell');
  const side = shell.locator('.sp-bench__side .sp-sidebar');
  await view(page, 'Mesh');
  await expect(side.locator('.sp-side__label', { hasText: /^(Settings|Overview)$/ })).toHaveCount(0);
  const tabs = await shell.locator('.sp-egroup__tabs [role="tab"]').allTextContents();
  await shell.locator('.sp-bench__activity [aria-label="Settings"]').click();
  // A window over the workbench: the tabs and the side bar under it stay as they were.
  const win = page.locator('.sp-settings-win');
  await expect(win).toBeVisible();
  await expect(win.locator('.sp-side__label')).toHaveText(['Appearance', 'Hubs', 'Sign-in', 'Storage', 'Hub access', 'Health', 'About', 'Developer']);
  expect(await shell.locator('.sp-egroup__tabs [role="tab"]').allTextContents()).toEqual(tabs);
  await win.locator('.sp-side__label', { hasText: /^Storage$/ }).click();
  await expect(win.locator('[aria-current="page"]')).toContainText('Storage');
  await expect(win.locator('.sp-settings-win__name')).toHaveText('Storage');
  await win.locator('.sp-side__label', { hasText: /^About$/ }).click();
  await expect(win.locator('[data-screen="overview"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);
});

test('the workbench cuts a workspace by purpose: its lists on the activity bar, its tools, places and panels on the right', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/workbench');
  const shell = page.locator('.pg-shell');
  const side = shell.locator('.sp-bench__side .sp-sidebar');
  const right = shell.locator('.sp-bench__right');
  await view(page, 'Mesh');
  await side.locator('.sp-side__label', { hasText: /^Hosts$/ }).click();
  await side.locator('.sp-side__label', { hasText: 'atelier' }).click();
  // The app bar has the way here; the side bar's head names what it lists.
  await expect(shell.locator('.sp-bench [data-part="app-bar"] nav[aria-label="Where this is"]')).toHaveText('/Hosts/atelier');
  await expect(shell.locator('.sp-bench__side .sp-bench__vhead')).toHaveText('Sessions');
  // Settings stays at the foot; the middle of the activity bar is the host's local navigation, what there is to browse.
  const acts = shell.locator('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act');
  expect(await acts.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Sessions', 'Settings']);
  await expect(side.locator('.sp-side__heading')).toHaveCount(0);
  await expect(side.locator('.sp-side__label', { hasText: /^shell$/ })).toBeVisible();
  // The right rail's top shows in the right side bar, the first after the home page until one is picked; its foot
  // opens in the editors.
  const icons = shell.locator('.sp-bench__activity--right .sp-bench__act');
  expect(await icons.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Overview', 'Logs', 'Units', 'Remote desktop', 'Settings']);
  // The host's journal fills the right side bar.
  await expect(right).toContainText('session opened for user root');
  await shell.locator('.sp-bench__activity--right [aria-label="Settings"]').click();
  await expect(shell.locator('.sp-egroup__tabs [role="tab"]')).toContainText(['Settings']);

  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('>Notes');
  await page.locator('[data-part="command-palette"] .sp-palette__item', { hasText: 'Notes' }).click();
  // A panel opens in the right side bar, with an icon on the right rail, not as a place in the editors.
  await expect(icons).toHaveCount(6);
  await expect(icons.nth(3)).toHaveAttribute('aria-label', 'Notes');
  await expect(icons.nth(3)).toHaveAttribute('aria-pressed', 'true');
  await expect(right).toContainText('About atelier');
  await expect(shell.locator('.sp-egroup [data-panel]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(icons).toHaveCount(5);
  const rail = shell.locator('.sp-bench__activity--right [aria-label="Units"]');
  await rail.click();

  // The host's units open beside it: a tool on the right rail, listed in the right side bar, not on the left.
  await expect(side.locator('.sp-side__label', { hasText: /^Units$/ })).toHaveCount(0);
  await expect(right.locator('.sp-bench__vtitle')).toHaveText('Units');
  await right.locator('.sp-side__label', { hasText: 'cups.service' }).click();
  await expect(right.locator('.sp-bench__vtitle')).toHaveText('cups.service');
  await right.getByRole('button', { name: 'Back to Units' }).click();
  await expect(right.locator('.sp-side__label', { hasText: 'nginx.service' })).toBeVisible();
  await page.keyboard.press('Control+Alt+B');
  await expect(right).toHaveCount(0);
  await rail.click();
  await expect(right.locator('.sp-bench__vtitle')).toHaveText('Units');
});

test('the immersive shell: the way here and the title in the bar, the pages on one rail, actions in the record head', async ({ page }, info) => {
  await open(page, '#/shell/immersive');
  await home(page);
  const top = page.locator('.pg-shell .sp-imm__top');
  await page.locator('.sp-imm-tile', { has: page.locator('.sp-imm-tile__label', { hasText: /^Hosts$/ }) }).click();
  // A collection: its name in the middle of the bar, its items as tiles, and no heading of its own.
  await expect(top.locator('.sp-imm__name')).toHaveText('Hosts');
  await expect(page.locator('.sp-imm-place, .sp-imm-sheet__head')).toHaveCount(0);
  // A desktop opens the collection's search and filters from the icon after the name, as the title's second line,
  // not over the tiles; Escape with nothing set folds it away. A phone keeps them in the page.
  if (!isPhone(info.project.name)) {
    await expect(page.locator('.sp-imm__stage [data-part="filter-bar"]')).toHaveCount(0);
    await expect(top.locator('.sp-imm__query')).toHaveCount(0);
    await expect(top.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0);
    // The line is a row of its own: the trail, the title and the bar's end stay where they were.
    const boxes = () => Promise.all(['.sp-imm__logo', '.sp-imm__crumbs', '.sp-imm__name', '.sp-appbar__end'].map((q) => top.locator(q).boundingBox()));
    const before = await boxes();
    await top.getByRole('button', { name: 'Search Hosts' }).click();
    const find = top.locator('.sp-imm__query input[type="search"]');
    await expect(find).toBeFocused();
    expect(await boxes()).toEqual(before);
    await find.fill('atel');
    await expect(page.locator('.sp-imm-tile', { hasText: 'basement-nas' })).toHaveCount(0);
    await find.fill('');
    await page.keyboard.press('Escape');
    await expect(top.locator('.sp-imm__query')).toHaveCount(0);
    await expect(top.locator('.sp-imm__name')).toHaveText('Hosts');
  }
  await page.locator('.sp-imm-tile', { hasText: 'atelier' }).click();
  // A phone goes up by back; a desktop by its trail, which starts at the app's menu.
  if (isPhone(info.project.name)) await expect(top.locator('.sp-imm__back')).toBeVisible();
  else {
    await expect(top.locator('.sp-imm__back')).toHaveCount(0);
    await expect(top.getByRole('button', { name: 'Crow menu' })).toBeVisible();
  }
  // On a desktop the trail ends with the host and its switcher, then a slash; a phone has no trail, so its title keeps them.
  if (!isPhone(info.project.name)) {
    await expect(top.locator('.sp-imm__crumbs')).toHaveText('/Hosts/atelier/');
    await expect(top.locator('.sp-imm__crumbs').getByRole('button', { name: 'Switch host' })).toBeVisible();
  }
  // No panel buttons or second way out, and the title opens nothing but the switcher.
  await expect(top.getByRole('button', { name: 'Notes' })).toHaveCount(0);
  await expect(top.getByRole('button', { name: 'Workbench' })).toHaveCount(0);
  await expect(top.locator('.sp-imm__title button')).toHaveCount(isPhone(info.project.name) ? 1 : 0);
  await expect(top.locator('.sp-imm__title')).toContainText('Overview');
  await expect(page.locator('.sp-imm-rail--end')).toBeHidden();
  // The record's actions are in its head, not in the shell's chrome.
  await expect(page.locator('.sp-imm-view [data-part="actions"]')).toBeVisible();

  const rail = page.getByRole('navigation', { name: 'Pages' });
  const tabs = rail.locator('.sp-imm-tab');
  await expect(tabs).toHaveCount(6);
  await expect(rail.locator('[role="group"]')).toHaveCount(3);
  await expect(rail.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'true');
  for (const t of await tabs.all()) {
    const box = (await t.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(43.5);
    expect(box.height).toBeGreaterThanOrEqual(43.5);
  }
  if (!isPhone(info.project.name)) {
    await rail.getByRole('button', { name: 'Sessions' }).hover();
    await expect(page.locator('[data-part="tooltip"]', { hasText: 'Sessions' })).toBeVisible();
  }
  // One tap each.
  if (isPhone(info.project.name)) {
    // A phone has no hover, so a tap leaves no tooltip over the content.
    await rail.getByRole('button', { name: 'Sessions' }).tap();
    await expect(rail.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-current', 'true');
    await page.waitForTimeout(800);
    await expect(page.locator('[data-part="tooltip"][data-open]')).toHaveCount(0);
    await rail.getByRole('button', { name: 'Overview' }).click();
    await page.waitForTimeout(800);
    await expect(page.locator('[data-part="tooltip"][data-open]')).toHaveCount(0);
  }
  await rail.getByRole('button', { name: 'Remote desktop' }).click();
  await expect(page.getByTestId('remote-desktop')).toBeVisible();
  await expect(rail.getByRole('button', { name: 'Remote desktop' })).toHaveAttribute('aria-current', 'true');
  await expect(top.locator('.sp-imm__title')).toContainText('Remote desktop');
  const tools = page.locator('.sp-imm-rail--end');
  await expect(tools).toBeVisible();
  await expect(tools.getByRole('button')).toHaveCount(2);

  await rail.getByRole('button', { name: 'Logs' }).click();
  await expect(page.getByText('session opened for user root').first()).toBeVisible();

  await up(page);
  await expect(page.getByText('basement-nas')).toBeVisible();
});

test('immersive home shows an inline collection as a shelf of its own, with its New action', async ({ page }) => {
  await open(page, '#/shell/immersive');
  await home(page);
  const shelf = page.locator('.sp-imm-shelf[data-section="chats"]');
  await expect(shelf.locator('h2')).toHaveText('Chats');
  await expect(shelf.locator('.sp-imm-tile').first()).toContainText('Why is the mesh slow');
  await shelf.locator('.sp-imm-tile--add').click();
  await expect(page.locator('.pg-shell .sp-imm__title')).toContainText('New chat');
});

test('the immersive rail follows the keys: arrows move along it and pick, a number picks', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'keys are for desktops');
  await open(page, '#/shell/immersive');
  await home(page);
  await page.locator('.sp-imm-tile', { has: page.locator('.sp-imm-tile__label', { hasText: /^Hosts$/ }) }).click();
  await page.getByText('atelier', { exact: true }).click();
  const rail = page.getByRole('navigation', { name: 'Pages' });
  await rail.getByRole('button', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(rail.getByRole('button', { name: 'Remote desktop' })).toBeFocused();
  await expect(rail.getByRole('button', { name: 'Remote desktop' })).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('3');
  await expect(rail.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-current', 'true');
});

test('on a phone a drill goes back with the back button', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phones only');
  await open(page, '#/shell/immersive');
  await home(page);
  await page.locator('.sp-imm-tile', { hasText: 'Groups' }).click();
  await expect(page.locator('.sp-imm__title')).toContainText('Groups');
  await page.getByText('Operations').click();
  await expect(page.locator('.sp-imm__title')).toContainText('Operations');
  await up(page);
  await expect(page.locator('.sp-imm__title')).toContainText('Groups');
  await expect(page.getByText('Operations')).toBeVisible();
});

test('the immersive bar: each slash of the trail goes to what is before it, and the app menu starts it', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone has no trail');
  await open(page, '#/shell/immersive');
  await home(page);
  const top = page.locator('.pg-shell .sp-imm__top');
  await page.locator('.sp-imm-tile', { has: page.locator('.sp-imm-tile__label', { hasText: /^Hosts$/ }) }).click();
  await page.locator('.sp-imm-tile', { hasText: 'atelier' }).click();
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: 'Logs' }).click();
  await expect(top.locator('.sp-imm__name')).toHaveText('Logs');
  // The slash after the host leads to the host, the one after Hosts to the list, the first one home.
  await top.getByRole('button', { name: 'Go to atelier' }).click();
  await expect(top.locator('.sp-imm__name')).toHaveText('Overview');
  await top.getByRole('button', { name: 'Go to Hosts' }).click();
  await expect(top.locator('.sp-imm__name')).toHaveText('Hosts');
  await top.getByRole('button', { name: 'Go to Home' }).click();
  await expect(page.locator('.sp-imm-tile', { hasText: 'Machines' })).toBeVisible();
  // The app's mark is a menu on every screen.
  await top.getByRole('button', { name: 'Crow menu' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Settings', 'Switch theme', 'Customise navigation', 'Edit widgets', 'Keys']);
});

test('the workbench’s tabs are dragged to reorder them, to an edge to split a group off, and into another group', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/workbench');
  const shell = page.locator('.pg-shell');
  const names = (scope = shell) => scope.locator('.sp-egroup__tabs [role="tab"]');
  await view(page, 'Mesh');
  await shell.locator('.sp-bench__side .sp-side__label', { hasText: /^Machines$/ }).click();
  await names().filter({ hasText: 'Machines' }).dblclick();
  await shell.locator('.sp-bench__side .sp-side__label', { hasText: /^Peers$/ }).click();
  await names().filter({ hasText: 'Peers' }).dblclick();
  // The place it started on was a preview, so Machines took its place.
  await expect(names()).toHaveText(['Machines', 'Peers']);
  // Along the strip: Peers before Machines.
  await names().filter({ hasText: 'Peers' }).dragTo(names().filter({ hasText: 'Machines' }), { targetPosition: { x: 4, y: 10 } });
  await expect(names()).toHaveText(['Peers', 'Machines']);
  // To the right edge of the group: a group of its own beside it.
  const stage = shell.locator('.sp-egroup__stage').first();
  const box = (await stage.boundingBox())!;
  await names().filter({ hasText: 'Machines' }).dragTo(stage, { targetPosition: { x: box.width - 12, y: box.height / 2 } });
  const groups = shell.locator('.sp-egroup');
  await expect(groups).toHaveCount(2);
  await expect(names(groups.nth(1))).toHaveText(['Machines']);
  // Into the middle of the other group: the group it left closes when empty.
  await names(groups.nth(1)).first().dragTo(groups.nth(0).locator('.sp-egroup__stage'));
  await expect(groups).toHaveCount(1);
  await expect(names()).toHaveText(['Peers', 'Machines']);
});

test('immersive: a page that fills takes the stage’s height with no rail beside it, so its foot stays on the screen', async ({ page }, info) => {
  if (isPhone(info.project.name)) await page.setViewportSize({ width: 375, height: 812 });
  await open(page, '#/shell/immersive');
  await home(page);
  // A chat is a thing with one page that fills: it shows with no rail, in the root's level.
  await page.locator('.sp-imm-shelf[data-section="chats"] .sp-imm-tile', { hasText: 'Why is the mesh slow' }).click();
  const stage = page.locator('.pg-shell .sp-imm__stage');
  await expect(stage).toHaveClass(/sp-imm__stage--fill/);
  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0);
  const composer = (await page.getByTestId('composer').boundingBox())!;
  const s = (await stage.boundingBox())!;
  expect(composer.y + composer.height).toBeLessThanOrEqual(s.y + s.height + 0.5);
  expect(composer.y + composer.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  // The transcript scrolls inside the page; the stage itself doesn't.
  expect(await stage.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  expect(await page.getByRole('log').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
});

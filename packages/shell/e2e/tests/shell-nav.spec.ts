// Navigation in the shells (docs/ui.md 5): the shells draw the trail, the levels and the history from the navigation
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

test('the console head holds the history, the trail and Search and Immersive; destinations are listed by section', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/console');
  const shell = page.locator('.pg-shell');
  const head = shell.locator('.sp-main__head');
  const trail = head.locator('[data-part="trail"]');
  const side = shell.locator('[data-part="nav-level"]');

  await side.locator('.sp-side__label', { hasText: 'Machines' }).click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Machines');
  // No bar of the page's own, and nothing in the head beyond the history, the trail, what can be done here, Search and
  // Immersive.
  await expect(shell.locator('.sp-area .sp-trail, .sp-area [aria-label="Commands"], .sp-area [aria-label="Back"]')).toHaveCount(0);
  await expect(head.locator('[data-part="stepper"], [aria-label="Refresh"]')).toHaveCount(0);
  await expect(head.locator('.sp-main__end > button').last()).toHaveAccessibleName('Immersive');
  await expect(shell.locator('[data-part="panel-rail"], .sp-rail')).toHaveCount(0);

  // Team heads People, Groups and Grants.
  await expect(side.locator('.sp-side__heading', { hasText: 'Team' })).toBeVisible();
  await side.locator('.sp-side__label', { hasText: 'Groups' }).click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Groups');

  // A group drills in; back and forward walk the history, and Alt+Down is no longer a key.
  await shell.locator('.sp-area').getByText('Operations').click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  await head.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Groups');
  await page.keyboard.press('Control+]');
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
});

test('the console enters a screen with several pages and lists them, with no tabs', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/console');
  const shell = page.locator('.pg-shell');
  const side = shell.locator('[data-part="nav-level"]');
  await expect(side.locator('.sp-side__label', { hasText: /^Storage$/ })).toHaveCount(0);
  await side.locator('.sp-side__label', { hasText: /^Settings$/ }).click();
  await expect(side.locator('.sp-side__name')).toHaveText('Settings');
  await expect(side.locator('.sp-side__label')).toHaveText(['This app', 'Storage']);
  await expect(shell.locator('[role="tab"]')).toHaveCount(0);
  await side.locator('.sp-side__label', { hasText: /^Storage$/ }).click();
  await expect(side.locator('[aria-current="page"]')).toContainText('Storage');
  await expect(shell.locator('.sp-main__head [data-part="trail"]')).toContainText('Settings');
  await side.locator('.sp-side__up').click();
  await expect(side.locator('.sp-side__label', { hasText: 'Nodes & peers' })).toBeVisible();
});

test('the console sidebar heads a scope’s pages with their groups, and a panel opens from the palette', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/console');
  const shell = page.locator('.pg-shell');
  const side = shell.locator('[data-part="nav-level"]');
  await side.locator('.sp-side__label', { hasText: /^Hosts$/ }).click();
  await shell.locator('.sp-area').getByText('atelier').click();
  await expect(side.locator('.sp-side__name')).toHaveText('atelier');
  // The sections, and the host's Sessions as a collection in Use.
  await expect(side.locator('.sp-side__section:not(.sp-nav-coll) > .sp-side__heading')).toHaveText(['Use', 'Run', 'Set up']);
  await expect(side.locator('[data-part="nav-collection"] .sp-nav-coll__head')).toContainText('Sessions');
  await expect(side.locator('.sp-side__label', { hasText: 'Nodes & peers' })).toHaveCount(0);
  await side.locator('.sp-side__label', { hasText: /^Logs$/ }).click();
  await expect(shell.locator('.sp-area')).toContainText('No logs yet');

  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('>Notes');
  await page.locator('[data-part="command-palette"] .sp-palette__item', { hasText: 'Notes' }).click();
  await expect(shell.locator('.sp-area__side')).toContainText('About atelier');
  await page.keyboard.press('Escape');
  await expect(shell.locator('.sp-area__side')).toHaveCount(0);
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
    const boxes = () => Promise.all(['.sp-imm__logo', '.sp-imm__crumbs', '.sp-imm__name', '.sp-imm__corner--end'].map((q) => top.locator(q).boundingBox()));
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
  await expect(top.getByRole('button', { name: 'Console' })).toHaveCount(0);
  await expect(top.locator('.sp-imm__title button')).toHaveCount(isPhone(info.project.name) ? 1 : 0);
  await expect(top.locator('.sp-imm__title')).toContainText('Overview');
  await expect(page.locator('.sp-imm-rail--end')).toBeHidden();
  // The record's actions are in its head, not in the shell's chrome.
  await expect(page.locator('.sp-imm-view [data-part="actions"]')).toBeVisible();

  const rail = page.getByRole('navigation', { name: 'Pages' });
  const tabs = rail.locator('.sp-imm-tab');
  await expect(tabs).toHaveCount(5);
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
  await expect(page.getByText('No logs yet')).toBeVisible();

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
  await expect(page.getByRole('menuitem')).toHaveText(['Settings', 'Switch theme', 'Console', 'Keys']);
});

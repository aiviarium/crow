// Navigation in the shells (spec/ui.md 5): the shell draws the trail, the lenses and the history for every module
// place, from the nav model; a module's view draws none of it. The fake hub's People place has three root views and
// its Hosts place enters hosts, whose views sit under three lenses.
import { expect, test, type Page } from '@playwright/test';

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page, hash: string) => {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.pg')).toBeVisible();
};

test('the console head holds the history, the trail and two buttons; a root’s views are sidebar entries', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/console');
  const shell = page.locator('.pg-shell');
  const head = shell.locator('.sp-main__head');
  const trail = head.locator('[data-part="trail"]');
  const side = shell.locator('[data-part="nav-sidebar"]');
  const people = side.locator('li', { has: page.locator('.sp-side__label', { hasText: /^People$/ }) }).first();
  const entry = (label: string) => people.locator('.sp-side__rows[data-depth="1"] .sp-side__row', { hasText: label });

  await side.locator('.sp-side__label', { hasText: 'Machines' }).click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Machines');
  // No bar of the place's own, and nothing in the head beyond the history, the trail, Search and Immersive.
  await expect(shell.locator('.sp-area .sp-trail, .sp-area [aria-label="Commands"], .sp-area [aria-label="Back"]')).toHaveCount(0);
  await expect(head.locator('[data-part="lens-switch"], [data-part="stepper"], [aria-label="Refresh"]')).toHaveCount(0);
  await expect(head.locator('.sp-main__end button')).toHaveCount(2);
  await expect(shell.locator('[data-part="panel-rail"], .sp-rail')).toHaveCount(0);

  await side.locator('.sp-side__label', { hasText: 'People' }).click();
  await expect(entry('Groups')).toBeVisible();
  await expect(entry('People')).toHaveAttribute('data-current', '');

  // Ctrl+2 puts the second view on.
  await page.locator('body').click({ position: { x: 700, y: 400 } });
  await page.keyboard.press('Control+2');
  await expect(entry('Groups')).toHaveAttribute('data-current', '');
  await expect(trail.locator('.sp-trail__view')).toHaveText('Groups');

  // A group drills in under the view; back and forward walk the history, and Alt+Down is no longer a key.
  await shell.locator('.sp-area').getByText('Operations').click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  await expect(shell.locator('.sp-area__tabs [role="tab"]')).toHaveCount(2);
  await page.keyboard.press('Alt+ArrowDown');
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  await head.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('People');
  await page.keyboard.press('Control+]');
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');

  // Each view keeps the drill under it: Grants and back to Groups returns to the group.
  await page.keyboard.press('Control+3');
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('People');
  await expect(trail.locator('.sp-trail__view')).toHaveText('Grants');
  await entry('Groups').click();
  await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');

  // The palette lists the views under ":".
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type(':');
  const palette = page.locator('[data-part="command-palette"]');
  await expect(palette.getByText('Grants')).toBeVisible();
  await palette.getByText('People', { exact: true }).click();
  await expect(entry('People')).toHaveAttribute('data-current', '');

  // The choice is remembered: leaving the place and coming back opens the same view.
  await page.keyboard.press('Control+2');
  await side.locator('.sp-side__label', { hasText: 'Machines' }).click();
  await side.locator('.sp-side__label', { hasText: 'People' }).click();
  await expect(entry('Groups')).toHaveAttribute('data-current', '');
});

test('the console sidebar heads a scope’s views with their lenses, and a panel opens from the palette', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/console');
  const shell = page.locator('.pg-shell');
  const side = shell.locator('[data-part="nav-sidebar"]');
  await side.locator('.sp-side__label', { hasText: 'Hosts' }).click();
  await shell.locator('.sp-area').getByText('atelier').click();
  await expect(side.locator('.sp-side__name')).toHaveText('atelier');
  await expect(side.locator('.sp-side__heading')).toHaveText(['Use', 'Run', 'Set up']);
  await expect(side.locator('.sp-side__label', { hasText: 'Nodes & peers' })).toHaveCount(0);
  await side.locator('.sp-side__label', { hasText: 'Logs' }).click();
  await expect(shell.locator('.sp-area')).toContainText('No logs yet');

  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('>Notes');
  await page.locator('[data-part="command-palette"] .sp-palette__item', { hasText: 'Notes' }).click();
  await expect(shell.locator('.sp-area__side')).toContainText('About atelier');
  await page.keyboard.press('Escape');
  await expect(shell.locator('.sp-area__side')).toHaveCount(0);
});

test('the immersive shell: back, the views on a rail with the rest under more, actions only in the record head', async ({ page }, info) => {
  await open(page, '#/shell/immersive');
  const top = page.locator('.pg-shell .sp-imm__top');
  await page.locator('.sp-imm-tile', { hasText: 'Hosts' }).click();
  await page.getByText('atelier', { exact: true }).click();
  await expect(top.locator('.sp-imm__back')).toBeVisible();
  // No lens strip, panel buttons or second way out, and the title opens nothing.
  await expect(page.locator('[data-part="lens-switch"]')).toHaveCount(0);
  await expect(top.getByRole('button', { name: 'Notes' })).toHaveCount(0);
  await expect(top.getByRole('button', { name: 'Console' })).toHaveCount(0);
  await expect(top.locator('.sp-imm__pick')).toHaveCount(0);
  await expect(top.locator('.sp-imm__title')).toContainText('Overview');
  await expect(page.locator('.sp-imm-rail--end')).toBeHidden();
  // The record's actions are in its head, not in the shell's chrome.
  await expect(page.locator('.sp-imm-view [data-part="actions"]')).toBeVisible();

  const rail = page.getByRole('navigation', { name: 'Views' });
  const tabs = rail.locator('.sp-imm-tab:not(.sp-imm-tab--more)');
  await expect(tabs).toHaveCount(3);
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

  // The other lenses' views are under more, by lens, with no actions.
  await rail.getByRole('button', { name: 'More views' }).click();
  const menu = page.locator('.sp-pick');
  await expect(menu.locator('.sp-menu__label')).toHaveText(['Use', 'Run', 'Set up']);
  await expect(menu.locator('.sp-menu__item', { hasText: 'Remove' })).toHaveCount(0);
  // On a phone the menu is a sheet: wait for it to slide in.
  await expect(menu.locator('.sp-menu__item').last()).toBeInViewport({ ratio: 1 });
  await menu.locator('.sp-menu__item', { hasText: 'Logs' }).click();
  await expect(page.getByText('No logs yet')).toBeVisible();
  await expect(rail.getByRole('button', { name: 'Logs' })).toHaveAttribute('aria-current', 'true');

  await top.locator('.sp-imm__back').click();
  await expect(page.getByText('basement-nas')).toBeVisible();
});

test('the immersive rail follows the keys: arrows move along it and pick, a number picks', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'keys are for desktops');
  await open(page, '#/shell/immersive');
  await page.locator('.sp-imm-tile', { hasText: 'Hosts' }).click();
  await page.getByText('atelier', { exact: true }).click();
  const rail = page.getByRole('navigation', { name: 'Views' });
  await rail.getByRole('button', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(rail.getByRole('button', { name: 'Remote desktop' })).toBeFocused();
  await expect(rail.getByRole('button', { name: 'Remote desktop' })).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('3');
  await expect(rail.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-current', 'true');
});

test('on a phone the title lists a root’s views, and a drill goes back with the back button', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phones only');
  await open(page, '#/shell/immersive');
  await page.locator('.sp-imm-tile', { hasText: 'People' }).click();
  const pick = page.locator('.sp-imm__pick');
  await expect(pick).toContainText('People');
  expect((await pick.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await pick.click();
  const groups = page.locator('.sp-pick .sp-menu__item', { hasText: 'Groups' });
  await expect(page.locator('.sp-pick .sp-menu__item').last()).toBeInViewport({ ratio: 1 });
  await groups.click();
  await expect(pick).toContainText('Groups');
  await page.getByText('Operations').click();
  await expect(page.locator('.sp-imm__title')).toContainText('Operations');
  await page.locator('.sp-imm__back').click();
  await expect(pick).toContainText('Groups');
  await expect(page.getByText('Operations')).toBeVisible();
});

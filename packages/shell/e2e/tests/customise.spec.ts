// Customising the navigation in place, in a real browser: nothing drags in normal use; in customise mode entries drag
// across groups with a mouse (and onto the activity bar's views), a group that doesn't take an entry refuses it and
// says why, and on a phone a finger drags tiles on home and the per-entry menu is a sheet.
import { expect, test, type Locator, type Page } from '@playwright/test';

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page, hash: string) => {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.pg')).toBeVisible();
};

/** Drags with the mouse from one element to a spot on another (`at` from 0 to 1 down its height), in steps. */
async function drag(page: Page, from: Locator, to: Locator, at = 0.25, hold?: () => Promise<void>): Promise<void> {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 6, { steps: 2 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * at, { steps: 8 });
  await hold?.();
  await page.mouse.up();
}

/** The same with a finger, through the browser's touch input. */
async function touchDrag(page: Page, from: Locator, to: Locator, atX = 0.25): Promise<void> {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const end = { x: b.x + b.width * atX, y: b.y + b.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(start.x), y: Math.round(start.y) }] });
  for (let i = 1; i <= 10; i++) {
    const x = start.x + ((end.x - start.x) * i) / 10;
    const y = start.y + ((end.y - start.y) * i) / 10;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x), y: Math.round(y) }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('the workbench: entries drag across groups and onto a view only while customising, and a refusal says why', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/workbench');
  const shell = page.locator('.pg-shell');
  const acts = shell.locator('.sp-bench__activity:not(.sp-bench__activity--right) .sp-bench__act');
  await expect(acts).toHaveCount(6);
  const labels = () => acts.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const act = (name: string) => acts.and(page.locator(`[aria-label="${name}"]`));

  // Normal use: a drag on the activity bar moves nothing, and nothing shows a grip.
  await drag(page, act('Team'), act('Projects'));
  expect(await labels()).toEqual(['Home', 'Projects', 'Chats', 'Mesh', 'Team', 'Settings']);
  await expect(shell.locator('.sp-arrange__grip')).toHaveCount(0);

  // In: the app's menu. The side bar is the arrangement, every group a box that takes drops.
  await shell.locator('.sp-appbar__mark button').click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Customise navigation' }).click();
  const side = shell.locator('.sp-bench__side');
  const group = (key: string) => side.locator(`.sp-arrange__section[data-drop-into="${key}"]`);
  const entries = (key: string) => group(key).locator(':scope > .sp-arrange__list > .sp-arrange__item [data-arrange-label]');
  await expect(group('apps#group:Team')).toBeVisible();

  // Grants dragged up into Mesh, above Hosts.
  await drag(page, entries('apps#group:Team').filter({ hasText: 'Grants' }), entries('nodes').filter({ hasText: 'Hosts' }));
  await expect(entries('nodes')).toHaveText(['Peers', 'Machines', 'Grants', 'Hosts']);
  await expect(entries('apps#group:Team')).toHaveText(['People', 'Groups']);

  // Onto a view's icon: into that view's group, last.
  await drag(page, entries('nodes').filter({ hasText: 'Grants' }), act('Team'), 0.5);
  await expect(entries('apps#group:Team')).toHaveText(['People', 'Groups', 'Grants']);

  // Home stays where it is: it doesn't drag.
  await drag(page, entries('manage').filter({ hasText: 'Home' }), group('apps#group:Team'), 0.5, async () => {
    await expect(page.locator('.sp-arrange-ghost')).toHaveCount(0);
  });

  // A group dragged above another moves on the activity bar too.
  await drag(page, group('apps#group:Team').locator(':scope > .sp-arrange__head'), group('nodes').locator(':scope > .sp-arrange__head'));
  await expect.poll(labels).toEqual(['Home', 'Projects', 'Chats', 'Team', 'Mesh', 'Settings']);

  // Kept across a reload, out of customise mode; Done and Reset all.
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(shell.locator('.sp-arrange')).toHaveCount(0);
  await page.reload();
  await expect.poll(labels).toEqual(['Home', 'Projects', 'Chats', 'Team', 'Mesh', 'Settings']);
  await page.keyboard.press('ControlOrMeta+Shift+P');
  const palette = page.locator('[data-part="command-palette"]');
  await expect(palette).toBeVisible();
  await page.keyboard.type('>Customise navigation');
  // Pick the command once the palette lists it: Enter on a list still filling picks nothing.
  await palette.locator('.sp-palette__item', { hasText: 'Customise navigation' }).first().click();
  await page.getByRole('button', { name: 'Reset all' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click();
  await expect.poll(labels).toEqual(['Home', 'Projects', 'Chats', 'Mesh', 'Team', 'Settings']);
});

test('the workbench: a group that doesn’t take an entry refuses the drop and says why', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a mouse');
  await open(page, '#/shell/workbench');
  const shell = page.locator('.pg-shell');
  await shell.locator('.sp-appbar__mark button').click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Customise navigation' }).click();
  const side = shell.locator('.sp-bench__side');
  // Hosts belongs to the root; a host's pages are another level, so no group here refuses it, but Pinned takes only
  // places that can be pinned: an inline list (Chats) can't be.
  const chats = side.locator('.sp-arrange__item[data-slot-key="chats"]');
  const pinned = side.locator('.sp-arrange__section[data-drop-into="pinned"]');
  await drag(page, chats, pinned.locator(':scope > .sp-arrange__head'), 0.5, async () => {
    await expect(pinned).toHaveAttribute('data-takes', 'no');
    await expect(page.locator('.sp-arrange-ghost')).toHaveAttribute('data-refused', '');
    await expect(page.locator('.sp-arrange-ghost')).toContainText('can’t be pinned');
  });
  await expect(pinned.locator('.sp-arrange__item')).toHaveCount(0);
});

test('a phone: home’s tiles drag with a finger, and an entry’s menu is a sheet', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'a phone');
  test.skip(info.project.name === 'mobile-webkit', 'touch input goes through Chromium’s DevTools protocol');
  await open(page, '#/shell/immersive');
  const shell = page.locator('.pg-shell');
  await shell.getByRole('button', { name: 'Crow menu' }).click();
  await page.getByRole('menuitem', { name: 'Customise navigation' }).click();
  const shelf = shell.locator('.sp-arrange__shelf[data-drop-into="apps#group:Team"]');
  const tiles = shelf.locator('.sp-arrange__tile');
  await expect(tiles).toHaveText(['People', 'Groups', 'Grants']);
  // A press opens a tile's menu as a sheet: how it opens, where it goes, Remove. (A click: a tap held long on a busy
  // machine is a long press, which opens the context menu by the finger.)
  await tiles.filter({ hasText: 'People' }).click();
  await expect(page.getByRole('menu', { name: 'Arrange People' })).toHaveAttribute('data-presentation', 'sheet');
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(tiles).toHaveText(['Groups', 'Grants']);
  // Team's Add offers it back.
  await shelf.getByRole('button', { name: 'Add to Team' }).click();
  await expect(page.getByRole('menu', { name: 'Add to Team' })).toHaveAttribute('data-presentation', 'sheet');
  await page.getByRole('menuitem', { name: 'People' }).click();
  await expect(tiles).toHaveText(['Groups', 'Grants', 'People']);
  // A finger drags a tile.
  await touchDrag(page, tiles.filter({ hasText: 'People' }), tiles.filter({ hasText: 'Groups' }));
  await expect(tiles).toHaveText(['People', 'Groups', 'Grants']);
  await page.getByRole('button', { name: 'Done' }).click();
  // In normal use the shelf is the home's again, in the arranged order.
  const home = shell.locator('.sp-imm-shelf', { has: page.getByRole('heading', { name: 'Team' }) });
  await expect(home.locator('.sp-imm-tile__label')).toHaveText(['People', 'Groups', 'Grants']);
});

import { expect, test, type Page } from '@playwright/test';

const isPhone = (name: string) => name.startsWith('mobile');

/** Goes back to the immersive shell's home: the first slash of the trail, or back on a phone. */
const home = async (page: Page) => {
  const slash = page.locator('.pg-shell .sp-imm__crumbs [aria-label="Go to Home"]');
  if (await slash.isVisible()) await slash.click();
  const back = page.locator('.pg-shell .sp-imm__back');
  while (await back.isVisible()) await back.click();
};

const open = async (page: Page, hash: string) => {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.pg')).toBeVisible();
};

test('every part page draws its demos and props', async ({ page }) => {
  await open(page, '#/');
  const hrefs = await page.locator('a.pg-tile').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(hrefs.length).toBeGreaterThan(20);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const href of hrefs) {
    await page.evaluate((h) => (location.hash = h), href);
    const name = decodeURIComponent(href.replace('#/part/', ''));
    await expect(page.locator(`[data-page="${name}"] .pg-demo`).first(), name).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('a phone gets data-phone, and a desktop window does not', async ({ page }, info) => {
  await open(page, '#/');
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-phone'))).toBe(isPhone(info.project.name));
});

test('menus and dialogs are bottom sheets on a phone', async ({ page }, info) => {
  await open(page, '#/part/sparrow.menu%401');
  await page.locator('[data-page="sparrow.menu@1"] [data-part="menu"]').first().click();
  const menu = page.locator('.sp-menu');
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('data-presentation', isPhone(info.project.name) ? 'sheet' : /^(?!sheet$).*/);
  await page.keyboard.press('Escape');

  await open(page, '#/part/sparrow.dialog%401');
  await page.getByRole('button', { name: 'Open md' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  if (isPhone(info.project.name)) {
    await expect(dialog).toHaveAttribute('data-presentation', 'sheet');
    const box = (await dialog.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(vp.height - 1);
    expect(Math.round(box.width)).toBe(vp.width);
  }
});

test('fields use 16px text on a phone, so Safari does not zoom', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phones only');
  await open(page, '#/part/sparrow.field.text%401');
  const size = await page.locator('[data-page] [data-part="text-field"] input').first().evaluate((el) => getComputedStyle(el).fontSize);
  expect(parseFloat(size)).toBeGreaterThanOrEqual(16);
});

test('the immersive shell on a phone: no bottom bar, a back button, and room for content', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phones only');
  await open(page, '#/shell/immersive');
  await expect(page.locator('.sp-imm-tabbar')).toHaveCount(0);
  await expect(page.locator('.sp-imm__back')).toHaveCount(0);

  await page.locator('.sp-imm-tile', { hasText: 'Machines' }).click();
  await expect(page.locator('.sp-imm__back')).toBeVisible();
  await expect(page.locator('.sp-imm__title', { hasText: 'Machines' })).toBeVisible();

  // The bar at the top leaves most of the screen to the content (kit/phone.ts PHONE_BOUNDS).
  const vp = page.viewportSize()!;
  const top = (await page.locator('.sp-imm__top').boundingBox())!.height;
  expect(top / vp.height).toBeLessThanOrEqual(0.1);

  await page.locator('.sp-imm__back').click();
  await expect(page.locator('.sp-imm-tile', { hasText: 'Machines' })).toBeVisible();
});

test('the phone shell: the sidebar as a drawer, full-screen search, a panel as a sheet', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phones only');
  await open(page, '#/shell/immersive');
  await page.getByRole('button', { name: 'Crow menu' }).click();
  await page.getByRole('menuitem', { name: 'Browse' }).click();
  const drawer = page.locator('[data-part="sheet"]');
  await expect(drawer.getByText('Peers')).toBeVisible();
  await drawer.locator('.sp-side__label', { hasText: 'Machines' }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.locator('.sp-imm__title', { hasText: 'Machines' })).toBeVisible();
  // Panels open from the palette, not from buttons in the bar.
  await expect(page.locator('.sp-imm__top').getByRole('button', { name: 'Notes' })).toHaveCount(0);
  await page.locator('.sp-imm__top').getByRole('button', { name: 'Search' }).click();
  const palette = page.locator('[data-part="command-palette"]');
  await page.keyboard.type('>Notes');
  await palette.locator('.sp-palette__item', { hasText: 'Notes' }).click();
  await expect(page.locator('[data-part="sheet"]', { hasText: 'A panel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-part="sheet"]', { hasText: 'A panel' })).toHaveCount(0);
  await page.locator('.sp-imm__top').getByRole('button', { name: 'Search' }).click();
  const box = (await palette.boundingBox())!;
  expect(box.width).toBe(page.viewportSize()!.width);
  await page.keyboard.type('db');
  await expect(palette.getByText('db-primary', { exact: true })).toBeVisible();
});

test('the theme and the accent change the parts', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'the settings bar is the same on a phone');
  await open(page, '#/part/sparrow.button%401');
  await page.getByRole('radio', { name: 'Light', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  // The accent is a colour field: its picker takes a hex code.
  await page.locator('.pg-knob .sp-color').click();
  await page.getByRole('textbox', { name: 'Hex code' }).fill('#3366ff');
  await page.keyboard.press('Escape');
  // toHaveCSS waits out the button's colour transition.
  await expect(page.locator('[data-part="button"][data-variant="primary"]').first()).toHaveCSS('background-color', 'rgb(51, 102, 255)');
});

test('both shells run on the fake hub, and a phone gets the immersive one', async ({ page }, info) => {
  await open(page, '#/shell/workbench');
  if (isPhone(info.project.name)) await expect(page.locator('.pg-shell .sp-imm-tile', { hasText: 'Machines' })).toBeVisible();
  else await expect(page.locator('.pg-shell .sp-side__label', { hasText: 'Website' }).first()).toBeAttached();
  await open(page, '#/shell/immersive');
  // Both shells show the same location; home is a step back from it.
  await home(page);
  await expect(page.locator('.sp-imm-tile', { hasText: 'Projects' })).toBeVisible();
});

test('a tag typed and entered becomes a chip, and its list is a sheet on a phone', async ({ page }, info) => {
  await open(page, '#/part/sparrow.tag-input%401');
  const field = page.getByRole('combobox', { name: 'Labels' });
  await field.click();
  await page.keyboard.type('edge');
  const list = page.locator('[data-slot="combobox-content"][data-open]');
  await expect(list).toBeVisible();
  if (isPhone(info.project.name)) await expect(list).toHaveAttribute('data-presentation', 'sheet');
  else await expect(list).not.toHaveAttribute('data-presentation', 'sheet');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-page="sparrow.tag-input@1"] .sp-chip', { hasText: 'edge' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove edge' })).toBeAttached();
});

test('switches and the calendar grow on a phone', async ({ page }, info) => {
  await open(page, '#/part/sparrow.switch%401');
  const sw = (await page.getByRole('switch', { name: 'Start with the host' }).boundingBox())!;
  expect(Math.round(sw.width)).toBe(isPhone(info.project.name) ? 44 : 28);

  await open(page, '#/part/sparrow.date-picker%401');
  await page.getByRole('button', { name: 'Choose a date' }).click();
  const calendar = page.locator('.sp-calendar');
  await expect(calendar).toBeVisible();
  if (isPhone(info.project.name)) await expect(calendar).toHaveAttribute('data-presentation', 'sheet');
  else await expect(calendar).not.toHaveAttribute('data-presentation', 'sheet');
});

test('a toast shows in the corner, and its action closes it', async ({ page }) => {
  await open(page, '#/part/sparrow.toasts%401');
  await page.getByRole('button', { name: 'With an action' }).click();
  const toast = page.locator('[data-part="toast"]', { hasText: 'Machine deleted' });
  await expect(toast).toHaveCSS('opacity', '1');
  const box = (await toast.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toHaveCount(0);
});

test('a confirm waits for an answer: a click outside does not close it', async ({ page }) => {
  await open(page, '#/part/sparrow.confirm%401');
  await page.getByRole('button', { name: 'Delete machine' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete build-01?' });
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-part="toast"]', { hasText: 'Kept' })).toBeVisible();
});

test('a context menu opens on a right-click at the pointer, destructive actions last', async ({ page }) => {
  await open(page, '#/part/sparrow.context-menu%401');
  await page.locator('[data-page="sparrow.context-menu@1"] [data-part="menu"][data-trigger="context"]').click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Machine actions' });
  await expect(menu).toBeVisible();
  // A context menu stays a popover by the finger, on a phone too.
  await expect(menu).toHaveAttribute('data-presentation', 'popover');
  await expect(menu.getByRole('menuitem')).toHaveText(['Open', 'Restart', 'Copy name', 'Delete']);
  await menu.getByRole('menuitem', { name: 'Restart' }).click();
  await expect(page.locator('[data-part="toast"]', { hasText: 'Restarting' })).toBeVisible();
});

test('a menu opens from its item on a right-click and from the keyboard, with lines between groups', async ({ page }) => {
  await open(page, '#/part/sparrow.menu%401');
  const row = page.locator('[data-page="sparrow.menu@1"] [data-part="menu"][data-trigger="context"]', { hasText: 'build-02' });
  await row.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'build-02 actions' });
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('data-presentation', 'popover');
  await expect(menu.getByRole('menuitem')).toHaveText(['Open', 'Rename', 'Disabled', 'Delete']);
  await expect(menu.getByRole('separator')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await row.focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.locator('[data-part="toast"]', { hasText: 'Rename' })).toBeVisible();

  await page.getByRole('button', { name: 'File actions' }).click();
  const grouped = page.getByRole('menu', { name: 'File actions' });
  await expect(grouped.getByRole('separator')).toHaveCount(2);
});

test('a long press opens a menu from its item on a touch screen', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'touch only');
  await open(page, '#/part/sparrow.menu%401');
  const row = page.locator('[data-page="sparrow.menu@1"] [data-part="menu"][data-trigger="context"]', { hasText: 'build-01' });
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  const press = async (ms: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await page.waitForTimeout(ms);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const menu = page.getByRole('menu', { name: 'build-01 actions' });
  await press(60);
  await page.waitForTimeout(300);
  await expect(menu).toHaveCount(0);
  await press(900);
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Open' }).click();
  await expect(page.locator('[data-part="toast"]', { hasText: 'Open' })).toBeVisible();
});

test('a sheet opens from the bottom and closes on Escape', async ({ page }) => {
  await open(page, '#/part/sparrow.sheet%401');
  await page.getByRole('button', { name: 'Show logs' }).click();
  const sheet = page.getByRole('dialog', { name: 'Logs' });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(600);
  const box = (await sheet.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(vp.height - 2);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('the omnibox finds a place and opens it with Enter; Escape clears it', async ({ page }) => {
  await open(page, '#/shell/immersive');
  const search = page.getByRole('combobox', { name: 'Search' });
  await search.click();
  await search.fill('Proj');
  const list = page.locator('.sp-imm-omni__results');
  await expect(list).toBeVisible();
  await expect(page.locator('.sp-imm-omni__item[data-selected="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(list).toBeHidden();
  await search.fill('Machines');
  await page.keyboard.press('Enter');
  await expect(page.locator('.sp-imm__title', { hasText: 'Machines' })).toBeVisible();
});

test('a record row opens its actions menu on a right-click', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone opens it with a long press');
  await open(page, '#/shell/immersive');
  await home(page);
  await page.locator('.sp-imm-tile', { hasText: 'Machines' }).click();
  await page.locator('.sp-imm-col [role="list"] .sp-imm-tile').first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: /^Actions for/ });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').last()).toHaveText('Remove');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

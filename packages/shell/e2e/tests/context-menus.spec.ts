// Context menus in a real browser: right-click, Shift+F10 and long press open an item's menu, text fields get the
// kit's text menu, and the browser's own menu stays hidden in the shell.
import { expect, test, type Locator, type Page } from '@playwright/test';

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page, hash: string) => {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.pg')).toBeVisible();
};
const openPage = (page: Page) => open(page, '#/part/sparrow.context-menu%401');
const demo = (page: Page, title: string) => page.locator('.pg-demo', { has: page.getByRole('heading', { name: title, exact: true }) });
const menu = (page: Page) => page.locator('[data-part="context-menu"][role="menu"]');

/** Holds a finger on the middle of an element for `ms`; returns where the finger was. */
async function longPress(page: Page, el: Locator, ms = 800): Promise<{ x: number; y: number }> {
  // In the middle of the screen, clear of a toast at its foot (a short press before leaves one there).
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const box = (await el.boundingBox())!;
  const point = { x: Math.round(box.x + Math.min(box.width / 2, 60)), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return point;
}

/** Whether the next contextmenu event at the element was claimed, so the browser draws no menu of its own. */
async function browserMenuSuppressed(el: Locator): Promise<boolean> {
  await el.evaluate((node) => {
    (window as unknown as { __claimed?: boolean }).__claimed = undefined;
    window.addEventListener('contextmenu', (e) => ((window as unknown as { __claimed?: boolean }).__claimed = e.defaultPrevented), { once: true });
    void node;
  });
  await el.click({ button: 'right' });
  return el.evaluate(() => (window as unknown as { __claimed?: boolean }).__claimed === true);
}

test('a right-click on a table row opens its menu by the pointer; Escape closes it', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone opens it with a long press');
  await openPage(page);
  const row = demo(page, 'Table rows').locator('tr[data-key="db-01"]');
  await row.locator('td').nth(1).click({ button: 'right' });
  const m = menu(page);
  await expect(m).toBeVisible();
  await expect(m).toHaveAttribute('aria-label', 'Row actions');
  await expect(m.getByRole('menuitem')).toHaveText(['Open', 'Restart', 'Copy name', 'Delete']);
  // By the pointer: the menu's corner is near where the row was clicked.
  const rb = (await row.locator('td').nth(1).boundingBox())!;
  const mb = (await m.boundingBox())!;
  expect(Math.abs(mb.y - (rb.y + rb.height / 2))).toBeLessThan(40);
  await page.keyboard.press('Escape');
  await expect(m).toHaveCount(0);
  await row.locator('td').nth(1).click({ button: 'right' });
  await m.getByRole('menuitem', { name: 'Restart' }).click();
  await expect(page.locator('[data-part="toast"]', { hasText: 'Restarting db-01' })).toBeVisible();
});

test('Shift+F10 and the menu key open a focused row’s menu', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'keyboard');
  await openPage(page);
  const row = demo(page, 'Table rows').locator('tr[data-key="build-02"]');
  const btn = row.getByRole('button', { name: 'Row actions' });
  await btn.focus();
  await page.keyboard.press('Shift+F10');
  const m = menu(page);
  await expect(m).toBeVisible();
  await expect(m.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(m).toHaveCount(0);
  await expect(btn).toBeFocused();
  await page.keyboard.press('ContextMenu');
  await expect(m).toBeVisible();
  // One menu: the browser's contextmenu event after the key opens no second one.
  await expect(page.getByRole('menu')).toHaveCount(1);
});

test('a right-click on a tab opens its actions with Close and Close others', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone opens it with a long press');
  await openPage(page);
  const d = demo(page, 'Tabs');
  await d.getByRole('tab', { name: 'kit.tsx' }).click({ button: 'right' });
  const m = menu(page);
  await expect(m.getByRole('menuitem')).toHaveText(['Copy path', 'Close', 'Close others']);
  await m.getByRole('menuitem', { name: 'Close others' }).click();
  await expect(d.getByRole('tab')).toHaveText(['kit.tsx']);
});

test('a right-click on a collection’s icon in the workbench opens its actions', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  await open(page, '#/shell/workbench');
  await page.locator('.pg-shell .sp-bench__activity [aria-label="Projects"]').click({ button: 'right' });
  const m = menu(page);
  await expect(m).toHaveAttribute('aria-label', 'Projects view');
  // Its own actions, then the way to its table and to hide the side bar, and the way into customising.
  await expect(m.getByRole('menuitem')).toHaveText(['New project', 'Open Projects as a tab', 'Hide the side bar', 'Customise navigation']);
  await m.getByRole('menuitem', { name: 'New project' }).click();
  await expect(page.locator('[data-part="toast"]', { hasText: 'makes no projects' })).toBeVisible();
});

test('a text field gets Cut, Copy, Paste and Select all', async ({ page, context }, info) => {
  test.skip(isPhone(info.project.name), 'a phone keeps the system’s text menu');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPage(page);
  const d = demo(page, 'Text');
  const field = d.getByRole('textbox', { name: 'Name', exact: true });
  await field.click();
  // The whole value, so the right-click lands on the selection (off it, the browser moves the caret first).
  await field.selectText();
  await field.click({ button: 'right' });
  const m = menu(page);
  await expect(m).toHaveAttribute('aria-label', 'Edit');
  await expect(m.getByRole('menuitem')).toHaveText(['Cut', 'Copy', 'Paste', 'Select all']);
  await m.getByRole('menuitem', { name: 'Copy' }).click();
  await expect(m).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('build-01');

  // Paste at the caret, after the text.
  await field.evaluate((el: HTMLInputElement) => el.setSelectionRange(el.value.length, el.value.length));
  await field.click({ button: 'right', position: { x: 300, y: 10 } });
  await expect(m.getByRole('menuitem', { name: 'Copy' })).toBeDisabled();
  await m.getByRole('menuitem', { name: 'Paste' }).click();
  await expect(field).toHaveValue('build-01build-01');

  await field.click({ button: 'right' });
  await m.getByRole('menuitem', { name: 'Select all' }).click();
  await expect.poll(() => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 16]);

  // A read-only field has nothing to cut or paste.
  await d.getByRole('textbox', { name: 'Read only' }).click({ button: 'right' });
  await expect(m.getByRole('menuitem')).toHaveText(['Copy', 'Select all']);
  await page.keyboard.press('Escape');

  // Selected prose gets Copy.
  const prose = d.locator('[data-demo="prose"]');
  await prose.evaluate((p) => {
    const r = document.createRange();
    r.setStart(p.firstChild!, 0);
    r.setEnd(p.firstChild!, 10);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await prose.click({ button: 'right', position: { x: 10, y: 8 } });
  await expect(m.getByRole('menuitem')).toHaveText(['Copy', 'Select all']);
  await m.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Plain text');
});

test('the browser’s own menu never shows in the shell', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a mouse');
  await openPage(page);
  const about = page.locator('[data-page="sparrow.context-menu@1"] .pg-demo').first().getByRole('heading');
  expect(await browserMenuSuppressed(about)).toBe(true);
  await expect(menu(page)).toHaveCount(0);
  await open(page, '#/shell/workbench');
  expect(await browserMenuSuppressed(page.locator('.pg-shell .sp-egroup__bar'))).toBe(true);
  await open(page, '#/shell/immersive');
  expect(await browserMenuSuppressed(page.locator('.pg-shell .sp-imm__top'))).toBe(true);
});

test('a long press on a row opens its menu by the finger; a short one opens the row', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'touch only');
  await openPage(page);
  const row = demo(page, 'Table rows').locator('[role="listitem"][data-key="db-01"]');
  await longPress(page, row, 80);
  await page.waitForTimeout(300);
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator('[data-part="toast"]', { hasText: 'Opened db-01' })).toBeVisible();
  const finger = await longPress(page, row);
  const m = menu(page);
  await expect(m).toBeVisible();
  await expect(m).toHaveAttribute('data-presentation', 'popover');
  // By the finger, not a sheet at the foot of the screen: the menu is anchored at the press, below it or, where
  // there is no room below, flipped above it, so one of its edges meets the finger and it spans the finger's x.
  await expect
    .poll(async () => {
      const mb = (await m.boundingBox())!;
      const edge = Math.min(Math.abs(mb.y - finger.y), Math.abs(mb.y + mb.height - finger.y));
      const across = finger.x >= mb.x - 8 && finger.x <= mb.x + mb.width + 8;
      return edge <= 12 && across;
    })
    .toBe(true);
  await m.getByRole('menuitem', { name: 'Restart' }).click();
  await expect(page.locator('[data-part="toast"]', { hasText: 'Restarting db-01' })).toBeVisible();
});

test('a long press on a tab and on a nav entry opens their menus', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'touch only');
  await openPage(page);
  await longPress(page, demo(page, 'Tabs').getByRole('tab', { name: 'kit.tsx' }));
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Copy path', 'Close', 'Close others']);
  await page.keyboard.press('Escape');
  await open(page, '#/shell/immersive');
  const back = page.locator('.pg-shell .sp-imm__back');
  while (await back.isVisible()) await back.click();
  await longPress(page, page.locator('.pg-shell .sp-imm-tile', { hasText: 'Machines' }));
  await expect(menu(page).getByRole('menuitem')).toHaveText(['New machine', 'Customise navigation']);
});

test('a long press in a text field leaves the system its own selection', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'touch only');
  await openPage(page);
  const field = demo(page, 'Text').getByRole('textbox', { name: 'Name', exact: true });
  await longPress(page, field);
  await page.waitForTimeout(200);
  await expect(menu(page)).toHaveCount(0);
});

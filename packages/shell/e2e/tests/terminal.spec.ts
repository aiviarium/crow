import { expect, test, type Page } from '@playwright/test';

// sparrow.terminal@1 on its playground page, over the page's stand-in shell: typing, keys kept from the page, the
// find bar from the context menu, and the key row on a phone. Headless Chromium draws with xterm's DOM renderer, so
// the screen's text can be read.

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page) => {
  await page.goto('/playground/#/part/sparrow.terminal%401');
  await expect(page.locator('[data-part="terminal"][data-ready]').first()).toBeVisible();
};
const demo = (page: Page, title: string) => page.locator('.pg-demo', { has: page.getByRole('heading', { name: title, exact: true }) });
const screenText = (page: Page, title: string) => demo(page, title).locator('.xterm-rows');

test('typed keys reach the program and its output is drawn', async ({ page }) => {
  await open(page);
  await expect(screenText(page, 'Shell')).toContainText('Commands: colors, box, unicode, link.');
  await demo(page, 'Shell').getByRole('region', { name: 'Demo terminal' }).click();
  await page.keyboard.type('box');
  await page.keyboard.press('Enter');
  await expect(screenText(page, 'Shell')).toContainText('│ Sparrow  │');
});

test('Escape stays in the terminal, and Find from its menu takes focus', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'the context menu by right-click is a desktop check');
  await open(page);
  const term = demo(page, 'Shell').getByRole('region', { name: 'Demo terminal' });
  await term.click();
  const reached = await page.evaluate(() => new Promise<boolean>((resolve) => {
    let seen = false;
    document.addEventListener('keydown', () => { seen = true; }, { once: true });
    setTimeout(() => resolve(seen), 300);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }));
  expect(reached).toBe(false);
  await term.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Find' }).click();
  await expect(demo(page, 'Shell').getByRole('searchbox', { name: 'Find in terminal' })).toBeFocused();
});

test('an observer sends nothing back', async ({ page }) => {
  await open(page);
  await demo(page, 'Observer').getByRole('region', { name: 'Watched terminal' }).click();
  await page.keyboard.type('box');
  await page.keyboard.press('Enter');
  await expect(screenText(page, 'Observer')).not.toContainText('Sparrow');
});

test('a phone gets the key row, with 44px keys', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phone only');
  await open(page);
  const keys = demo(page, 'Shell').locator('[data-slot="keys"]');
  await expect(keys).toBeVisible();
  const box = await keys.getByRole('button', { name: 'Escape' }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

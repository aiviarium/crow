import { expect, test, type Locator, type Page } from '@playwright/test';

// sparrow.tabs@1 on its playground page: the keys (and right to left), overflow with the menu of hidden tabs as the
// box's width changes, and the strip on a phone.

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page) => {
  await page.goto('/playground/#/part/sparrow.tabs%401');
  await expect(page.locator('[data-page="sparrow.tabs@1"] .pg-demo').first()).toBeVisible();
};
const demo = (page: Page, title: string) => page.locator('.pg-demo', { has: page.getByRole('heading', { name: title, exact: true }) });

/** Whether a tab lies wholly inside its strip's visible box. */
const inView = (tab: Locator) =>
  tab.evaluate((el) => {
    const list = el.closest('[role="tablist"]')!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return r.left >= list.left - 1 && r.right <= list.right + 1;
  });

test('the arrow keys, Home and End move between tabs and choose them', async ({ page }, info) => {
  await open(page);
  const d = demo(page, 'With panels');
  await d.getByRole('tab', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(d.getByRole('tab', { name: /Disks/ })).toHaveAttribute('aria-selected', 'true');
  await expect(d.getByRole('tabpanel')).toHaveText('root, data and scratch.');
  await page.keyboard.press('End');
  await expect(d.getByRole('tab', { name: 'Snapshots' })).toBeFocused();
  await expect(d.getByRole('tab', { name: /Disks/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(d.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  // Five tabs fit a desktop window, so there is no menu of hidden ones.
  if (!isPhone(info.project.name)) await expect(d.getByRole('button', { name: 'More tabs' })).toHaveCount(0);
});

test('right to left: the arrow keys follow the reading direction', async ({ page }) => {
  await open(page);
  const d = demo(page, 'Right to left');
  const first = d.getByRole('tab', { name: 'Amsterdam' });
  const second = d.getByRole('tab', { name: 'Frankfurt' });
  expect((await first.boundingBox())!.x).toBeGreaterThan((await second.boundingBox())!.x);
  await first.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(first).toHaveAttribute('aria-selected', 'true');
});

test('tabs that do not fit scroll, the chosen one stays in view, and the menu lists the hidden ones', async ({ page }, info) => {
  await open(page);
  const d = demo(page, 'More tabs than fit');
  const tokyo = d.getByRole('tab', { name: 'Tokyo' });
  await expect(tokyo).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => inView(tokyo)).toBe(true);

  // The hidden tabs are in the menu; the ones in view are not.
  await d.getByRole('button', { name: 'More tabs' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Amsterdam' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Tokyo' })).toHaveCount(0);
  // A phone's menu is a sheet: wait until it has slid in, then tap.
  if (isPhone(info.project.name)) await expect.poll(() => menu.evaluate((el) => Math.round(el.getBoundingClientRect().bottom) - innerHeight)).toBe(0);
  const item = menu.getByRole('menuitem', { name: 'Amsterdam' });
  if (isPhone(info.project.name)) await item.tap();
  else await item.click();
  const amsterdam = d.getByRole('tab', { name: 'Amsterdam' });
  await expect(amsterdam).toHaveAttribute('aria-selected', 'true');
  await expect(d.getByRole('tabpanel')).toHaveText('Machines in Amsterdam.');
  await expect.poll(() => inView(amsterdam)).toBe(true);

  // Narrow the box: the ResizeObserver keeps the chosen tab in view.
  await d.getByRole('tab', { name: 'Madrid' }).click();
  await d.getByRole('slider').focus();
  await page.keyboard.press('Home');
  await expect(d.locator('[data-demo="overflow"]')).toHaveCSS('width', '160px');
  await expect.poll(() => inView(d.getByRole('tab', { name: 'Madrid' }))).toBe(true);
});

test('a wheel turned over the strip scrolls it sideways', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'no wheel on a phone');
  await open(page);
  const list = demo(page, 'More tabs than fit').getByRole('tablist');
  await list.evaluate((el) => (el.scrollLeft = 0));
  await list.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test('on a phone the strip scrolls with no scrollbar, 44px tabs, and the menu follows the scroll', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'phones only');
  await open(page);
  const d = demo(page, 'With panels');
  const list = d.getByRole('tablist');
  const box = await list.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, bar: el.offsetHeight - el.clientHeight, page: document.documentElement.scrollWidth, vw: innerWidth }));
  expect(box.scroll).toBeGreaterThan(box.client);
  expect(box.bar).toBe(0);
  expect(box.page).toBeLessThanOrEqual(box.vw);
  expect((await d.getByRole('tab', { name: 'Overview' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Swipe to the end: the menu now lists the tabs at the start.
  await list.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await d.getByRole('button', { name: 'More tabs' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toHaveAttribute('data-presentation', 'sheet');
  await expect(menu.getByRole('menuitem', { name: 'Overview' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Snapshots' })).toHaveCount(0);
});

// Widgets in a real browser: the grid moved and resized by mouse and keys and stacked on a phone, and a board edited
// in place: a zone's Add offers what fits, a widget drags between zones (a finger by its grip), a zone that can't take
// it says so, and its settings and menu are sheets on a phone.
import { expect, test, type Locator, type Page } from '@playwright/test';

const isPhone = (name: string) => name.startsWith('mobile');
const open = async (page: Page, part: string) => {
  await page.goto(`/playground/#/part/${encodeURIComponent(part)}`);
  await expect(page.locator('.pg')).toBeVisible();
};
const grid = (page: Page, demo: string) => page.locator(`[data-demo=${demo}] [data-part=widget-grid]`);
const cellOf = (page: Page, demo: string, id: string) => grid(page, demo).locator(`[data-widget-id=${id}]`).getAttribute('data-grid');
const order = (page: Page, demo: string) =>
  page.evaluate(
    (d) =>
      Array.from(document.querySelectorAll<HTMLElement>(`[data-demo=${d}] [data-part=widget-grid-item]`))
        .map((el) => ({ id: el.dataset.widgetId!, top: el.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top)
        .map((x) => x.id),
    demo,
  );
async function edit(page: Page, demo: string) {
  await page.locator(`[data-demo=${demo}]`).getByRole('button', { name: 'Edit widgets' }).click();
}

/** A drag with the mouse from the middle of one element to a point, in steps. */
async function drag(page: Page, from: Locator, to: { x: number; y: number }) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

test('the grid moves and resizes a widget with the mouse, and with the keys', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a mouse');
  await open(page, 'sparrow.widget-grid@1');
  await edit(page, 'grid');
  const item = grid(page, 'grid').locator('[data-widget-id=context]');
  const box = (await item.boundingBox())!;
  const cols = (await grid(page, 'grid').boundingBox())!.width / 12;
  // Context four columns right, onto Cost: Cost is pushed below it.
  await drag(page, item, { x: box.x + box.width / 2 + cols * 4, y: box.y + box.height / 2 });
  await page.mouse.up();
  await expect.poll(() => cellOf(page, 'grid', 'context')).toBe('4,0,4,2');
  expect((await cellOf(page, 'grid', 'cost'))?.split(',')[1]).toBe('2');
  const handle = item.locator('[data-part=widget-grid-resize]');
  const h = (await handle.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + cols * 2, h.y + 84, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await cellOf(page, 'grid', 'context'))?.split(',').slice(2).join(',')).toBe('6,3');
  // The keys move and resize, and focus stays on the item.
  const uptime = grid(page, 'grid').locator('[data-widget-id=uptime]');
  await uptime.focus();
  const before = (await cellOf(page, 'grid', 'uptime'))!.split(',').map(Number);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const after = (await cellOf(page, 'grid', 'uptime'))!.split(',').map(Number);
  expect([after[0]! - before[0]!, after[3]! - before[3]!]).toEqual([1, 1]);
  expect(await uptime.evaluate((el) => el === document.activeElement)).toBe(true);
});

test('the grid stacks in one column and reorders without a drag', async ({ page }, info) => {
  await open(page, 'sparrow.widget-grid@1');
  const demo = isPhone(info.project.name) ? 'grid' : 'stacked';
  const g = grid(page, demo);
  await expect(g).toHaveAttribute('data-stacked', '');
  if (demo === 'grid') await edit(page, 'grid');
  expect(await order(page, demo)).toEqual(['context', 'cost', 'tests', 'uptime']);
  const later = page.locator(`[data-demo=${demo}]`).getByRole('button', { name: 'Move Context later' });
  if (isPhone(info.project.name)) expect((await later.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await later.click();
  await expect.poll(() => order(page, demo)).toEqual(['cost', 'context', 'tests', 'uptime']);
});

test('a dashboard is edited in place: its Add offers what fits, settings are the kit’s form, Remove takes it away', async ({ page }, info) => {
  await open(page, 'sparrow.widget-dashboard@1');
  const demo = page.locator('[data-demo=dashboard]');
  await edit(page, 'dashboard');
  await expect(page.locator('[data-part=widget-edit-bar]')).toBeVisible();
  // The grid is a well of cells; its Add offers only what a dashboard takes and isn't there: Uptime, not the chat's.
  await demo.getByRole('button', { name: 'Add to Dashboard' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Uptime']);
  await page.getByRole('menuitem', { name: 'Uptime' }).click();
  await demo.locator('[data-part=widget-grid-item][data-widget-id=uptime]').waitFor();
  const settings = page.locator('[data-part=widget-settings]');
  await expect(settings).toHaveAttribute('data-presentation', isPhone(info.project.name) ? 'sheet' : 'popover');
  await expect(settings.locator('[data-part=form]')).toBeVisible();
  await settings.getByRole('button', { name: 'Remove Uptime' }).click();
  await expect(demo.locator('[data-widget-id=uptime]')).toHaveCount(0);
  await page.locator('[data-part=widget-edit-bar]').getByRole('button', { name: 'Done' }).click();
  await expect(demo.locator('[data-part=widget-grid-item]')).toHaveCount(3);
});

test('a widget drags from the column to the bar, and a zone that can’t take one says why', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a mouse');
  await open(page, 'sparrow.widget-board@1');
  const demo = page.locator('[data-demo=column-bar]');
  await edit(page, 'column-bar');
  // Outside editing nothing drags; now each zone is a well.
  const cost = demo.locator('[data-zone=side] [data-widget-id=cost]');
  const bar = (await demo.locator('[data-zone=bar]').boundingBox())!;
  await drag(page, cost, { x: bar.x + bar.width - 20, y: bar.y + bar.height / 2 });
  await expect(page.locator('.sp-wboard__ghost')).toBeVisible();
  await page.mouse.up();
  await demo.locator('[data-zone=bar] [data-widget-id=cost][data-form=chip]').waitFor();
  await expect(page.locator('[data-part=widget-settings]:visible')).toHaveCount(0);
  // Build is only a pill: the column doesn't take it, fades while it is held over it, and the ghost says why.
  const build = demo.locator('[data-zone=bar] [data-widget-id=build]');
  const side = (await demo.locator('[data-zone=side]').boundingBox())!;
  await drag(page, build, { x: side.x + side.width / 2, y: side.y + 30 });
  await expect(demo.locator('[data-zone=side]')).toHaveAttribute('data-takes', 'no');
  await expect(page.locator('.sp-wboard__refused')).toHaveText('Build doesn’t fit in Column');
  await page.mouse.up();
  await expect(demo.locator('[data-zone=bar] [data-widget-id=build]')).toHaveCount(1);
});

test('a phone: a widget drags by its grip with a finger, and moves from its menu, a sheet', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'a phone');
  test.skip(info.project.name === 'mobile-webkit', 'touch input goes through Chromium’s DevTools protocol');
  await open(page, 'sparrow.widget-board@1');
  const demo = page.locator('[data-demo=column-bar]');
  await edit(page, 'column-bar');
  const more = demo.locator('[data-widget-id=context] [data-part=menu]');
  expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await more.click();
  await expect(page.getByRole('menu', { name: 'Context widget' })).toHaveAttribute('data-presentation', 'sheet');
  await page.getByRole('menuitem', { name: 'Move to Bar' }).click();
  await demo.locator('[data-zone=bar] [data-widget-id=context]').waitFor();
  // A finger drags Cost by its grip into the bar.
  const grip = demo.locator('[data-zone=side] [data-widget-id=cost] [data-widget-grip]');
  await grip.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!;
  const bar = (await demo.locator('[data-zone=bar]').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y) }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(g.x + g.width / 2, g.y + g.height / 2) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(g.x + ((bar.x + bar.width - 10 - g.x) * i) / 10, g.y + ((bar.y + bar.height / 2 - g.y) * i) / 10) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await demo.locator('[data-zone=bar] [data-widget-id=cost]').waitFor();
});

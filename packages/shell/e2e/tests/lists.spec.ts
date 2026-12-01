import { expect, test, type Locator, type Page } from '@playwright/test';

// Lists and tables as one system (spec/ui.md 3.5), on their playground pages: a ten-thousand-row list keeps focus
// while it scrolls, the sort and column widths are kept across a reload, the keys move and select, and a table is
// the kit's list layout on a phone.

const isPhone = (name: string) => name.startsWith('mobile');

const open = async (page: Page, part: string) => {
  await page.goto(`/playground/#/part/${encodeURIComponent(part)}`);
  await expect(page.locator(`[data-page="${part}"] .pg-demo`).first()).toBeVisible();
};
const demo = (page: Page, title: string) => page.locator('.pg-demo', { has: page.getByRole('heading', { name: title, exact: true }) });

/** Whether an element lies wholly inside the window. */
const inWindow = (el: Locator) =>
  el.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight + 1;
  });

/** The row focus is on, by its key. */
const focusedKey = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.rowKey ?? null);

test('a ten-thousand-row list draws a window of rows and keeps focus as it scrolls', async ({ page }) => {
  await open(page, 'sparrow.rows@1');
  const d = demo(page, 'Ten thousand rows');
  const list = d.locator('[data-part="rows"]');
  await expect(list).toHaveAttribute('data-virtual', '');
  expect(await list.locator('[data-part="list-row"]').count()).toBeLessThan(120);
  const first = list.locator('[data-part="list-row"]').first();
  await expect(first).toHaveAttribute('aria-setsize', '10000');
  await first.focus();
  await page.keyboard.press('End');
  expect(await focusedKey(page)).toBe('x9999');
  const last = list.locator('[data-row-key="x9999"]');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-posinset', '10000');
  await expect.poll(() => inWindow(last)).toBe(true);
  await page.keyboard.press('PageUp');
  const afterPage = await focusedKey(page);
  expect(afterPage).not.toBe('x9999');
  expect(Number(afterPage!.slice(1))).toBeLessThan(9999);
  // Scroll far away with the wheel: the focused row leaves the window, focus stays in the list, and an arrow brings
  // the row back.
  await list.evaluate((el) => {
    let s: HTMLElement | null = el.parentElement;
    while (s && !(getComputedStyle(s).overflowY === 'auto' && s.scrollHeight > s.clientHeight)) s = s.parentElement;
    if (s) s.scrollTop -= 100_000;
    else window.scrollBy(0, -100_000);
  });
  await expect(page.locator(`[data-row-key="${afterPage}"]`)).toHaveCount(0);
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-part="rows"]'))).toBe(true);
  await page.keyboard.press('ArrowDown');
  const back = page.locator(`[data-row-key="${afterPage}"]`);
  await expect(back).toBeFocused();
  await expect.poll(() => inWindow(back)).toBe(true);
  await page.keyboard.press('ArrowDown');
  expect(await focusedKey(page)).toBe(`x${Number(afterPage!.slice(1)) + 1}`);
  await page.keyboard.press('Home');
  await expect(list.locator('[data-row-key="x0"]')).toBeFocused();
  // Typing jumps to the next row that starts with it.
  await page.keyboard.press('d');
  expect(await focusedKey(page)).toBe('x1');
});

test('the sort is kept across a reload', async ({ page }, info) => {
  const phone = isPhone(info.project.name);
  await open(page, 'sparrow.table@1');
  const d = () => demo(page, 'Ten thousand rows');
  const firstRow = () => d().locator('[data-row-key]').first();
  // On a desktop the column title sorts; the phone's list layout has the same choices in a menu over it.
  const byName = async () => {
    if (!phone) return d().locator('th[data-col="name"]').getByRole('button').click();
    await d().locator('[data-slot="sort"]').getByRole('button', { name: 'Sort' }).click();
    // The sheet sits over a page six hundred thousand pixels tall; press the item where it is.
    const item = page.getByRole('menuitem', { name: 'Name' });
    await expect(item).toBeVisible();
    await item.evaluate((el: HTMLElement) => el.click());
  };
  const sorted = async (dir: string | null) => {
    if (phone) await expect(d().locator('.sp-list-sort__label')).toHaveText(dir ? `Name, ${dir}` : 'Own order');
    else if (dir) await expect(d().locator('th[data-col="name"]')).toHaveAttribute('aria-sort', dir);
    else await expect(d().locator('th[data-col="name"]')).not.toHaveAttribute('aria-sort', /./);
  };
  await byName();
  await sorted('ascending');
  await byName();
  await sorted('descending');
  await expect(firstRow()).toContainText('staging-web-09998');
  await page.reload();
  await sorted('descending');
  await expect(firstRow()).toContainText('staging-web-09998');
  // A third press goes back to the rows' own order, and that is kept too.
  await byName();
  await sorted(null);
  await page.reload();
  await sorted(null);
  await expect(firstRow()).toContainText('build-01-00000');
});

test('a column edge drags to a new width, kept across a reload, and a double click puts it back', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'a phone shows the list layout, without column edges');
  await open(page, 'sparrow.table@1');
  const d = demo(page, 'In a box of its own');
  const th = d.locator('th[data-col="name"]');
  await th.scrollIntoViewIfNeeded();
  const before = (await th.boundingBox())!.width;
  const edge = th.locator('.sp-table__resize');
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const after = (await th.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 70);
  expect(after).toBeLessThan(before + 90);
  // The others stayed put while it grew.
  await expect(d.locator('table')).toHaveAttribute('data-fixed', '');
  await page.reload();
  const kept = demo(page, 'In a box of its own').locator('th[data-col="name"]');
  expect(Math.abs((await kept.boundingBox())!.width - after)).toBeLessThan(2);
  // The arrow keys move the focused edge.
  await kept.locator('.sp-table__resize').focus();
  await page.keyboard.press('ArrowRight');
  expect((await kept.boundingBox())!.width).toBeGreaterThan(after + 10);
  await kept.locator('.sp-table__resize').dblclick();
  await expect(demo(page, 'In a box of its own').locator('table')).not.toHaveAttribute('data-fixed', /.*/);
});

test('the keys move through a table and select rows; Escape clears', async ({ page }) => {
  await open(page, 'sparrow.table@1');
  const d = demo(page, 'Sort, select and open');
  const out = d.locator('.pg-out');
  const rows = d.locator('[data-row-key]');
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(out).toHaveText(/selected: \["m2","m4"\]|selected: \[".*",".*"\]/);
  await expect(rows.nth(2)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute('data-selected', '');
  await expect(rows.nth(2)).toHaveAttribute('data-selected', '');
  await page.keyboard.press('Escape');
  await expect(out).toHaveText('selected: []');
  // Enter opens the focused row.
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-part="toast"]', { hasText: /^Open / }).first()).toBeVisible();
  // Tab leaves the rows in one step: they are one tab stop.
  const tabStops = await rows.evaluateAll((rs) => rs.filter((r) => (r as HTMLElement).tabIndex === 0).length);
  expect(tabStops).toBe(1);
});

test('a table is the kit list layout on a phone: lead, title, meta, end and the menu, 44px rows', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'the list layout is the phone’s');
  await open(page, 'sparrow.table@1');
  const d = demo(page, 'On a phone');
  const list = d.locator('[data-layout="list"]');
  await expect(list).toHaveAttribute('role', 'list');
  const row = list.locator('[data-part="list-row"]').first();
  await expect(row).toHaveAttribute('role', 'listitem');
  await expect(row.locator('.sp-list__lead [data-part="icon"], .sp-list__lead svg').first()).toBeVisible();
  await expect(row.locator('.sp-list__name')).toHaveText('build-01');
  await expect(row.locator('.sp-list__sub')).toContainText('4 cores');
  await expect(row.locator('.sp-list__actions')).toContainText('running');
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // No column titles and no sideways scroll.
  await expect(d.locator('table')).toHaveCount(0);
  expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await row.locator('.sp-list__name').tap();
  await expect(page.locator('[data-part="toast"]', { hasText: 'Open build-01' })).toBeVisible();
});

// One focus mark per text field: the box around a text entry marks focus, the input inside it draws none. The mark is
// a plain border in the focus line's colour (--sp-line-focus), or a ring where a box has no border of its own.
import { expect, test, type Locator, type Page } from '@playwright/test';

const open = async (page: Page, hash: string) => {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.pg')).toBeVisible();
};

const BOX = '.sp-input, .sp-palette__field, .sp-imm-omni__box';
const ENTRY = `:is(${BOX}) :is(input, textarea, [contenteditable]):not([type="checkbox"], [type="radio"], [type="hidden"])`;

/** Whether an element marks focus: a ring, or its border in the focus line's colour. */
const marksFocus = (e: Element): boolean => {
  const cs = getComputedStyle(e);
  if (cs.boxShadow !== 'none') return true;
  // The token's colour as the browser resolves it, to compare with the border's. The probe goes beside the element,
  // since an input or text area resolves no style for children.
  const probe = document.createElement('span');
  probe.style.color = cs.getPropertyValue('--sp-line-focus');
  e.after(probe);
  const focus = getComputedStyle(probe).color;
  probe.remove();
  return parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor === focus;
};

/** The focused entry's own ring and outline, and whether its box marks focus. */
const rings = (el: Locator) =>
  el.evaluate(
    (e, [box, marks]) => {
      const own = getComputedStyle(e);
      const wrap = e.parentElement!.closest(box)!;
      return {
        focused: document.activeElement === e,
        shadow: own.boxShadow,
        outline: own.outlineStyle === 'none' || parseFloat(own.outlineWidth) === 0 ? 'none' : `${own.outlineStyle} ${own.outlineWidth}`,
        border: own.borderTopWidth,
        boxMarks: (new Function(`return ${marks}`)() as (x: Element) => boolean)(wrap),
      };
    },
    [BOX, marksFocus.toString()] as const,
  );

/** Whether a focused element marks its own focus. */
const marksOwnFocus = (el: Locator) => el.evaluate((e, marks) => (new Function(`return ${marks}`)() as (x: Element) => boolean)(e), marksFocus.toString());

/** Clicks an element where it is, once a sheet that holds it has stopped moving. */
const clickIn = async (page: Page, el: Locator) => {
  await page.waitForTimeout(400);
  const b = (await el.boundingBox())!;
  await page.mouse.click(b.x + Math.min(8, b.width / 2), b.y + b.height / 2);
};

/** The entry draws no ring, outline or border; its box marks focus (unless it has no mark by design). */
const expectOneRing = async (el: Locator, what: string, boxRing = true) => {
  const r = await rings(el);
  expect(r.focused, `${what} focused`).toBe(true);
  expect(r.shadow, `${what}: input ring`).toBe('none');
  expect(r.outline, `${what}: input outline`).toBe('none');
  expect(r.border, `${what}: input border`).toBe('0px');
  if (boxRing) expect(r.boxMarks, `${what}: box marks focus`).toBe(true);
};

/** Focuses every enabled text entry inside a box on the page, by keyboard and by click, and checks its rings. */
const checkPage = async (page: Page, part: string) => {
  await open(page, `#/part/${encodeURIComponent(part)}`);
  const entries = page.locator(`[data-page] ${ENTRY}`).filter({ visible: true });
  const n = await entries.count();
  expect(n, `${part} has text entries in boxes`).toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < n; i++) {
    const el = entries.nth(i);
    if (await el.isDisabled()) continue;
    await page.keyboard.press('Shift');
    await el.focus();
    await expectOneRing(el, `${part} #${i} (keyboard)`);
    await el.blur();
    await clickIn(page, el);
    await page.keyboard.press('Escape');
    if (await el.evaluate((e) => document.activeElement !== e)) await el.focus();
    await expectOneRing(el, `${part} #${i} (click)`);
    await el.blur();
    checked++;
  }
  expect(checked, `${part} checked entries`).toBeGreaterThan(0);
};

for (const part of [
  'sparrow.text-field@1',
  'sparrow.search-field@1',
  'sparrow.number-field@1',
  'sparrow.password-input@1',
  'sparrow.combobox@1',
  'sparrow.tag-input@1',
  'sparrow.date-picker@1',
  'sparrow.time-input@1',
  'sparrow.schema-form@1',
  'sparrow.row-editor@1',
  'sparrow.filter-bar@1',
  'sparrow.table@1',
]) {
  test(`one focus ring: ${part}`, async ({ page }) => {
    await checkPage(page, part);
  });
}

test('one focus ring: a text field in a dialog', async ({ page }) => {
  await open(page, '#/part/sparrow.dialog%401');
  await page.getByRole('button', { name: 'Open md' }).click();
  const input = page.getByRole('dialog').locator('[data-part="text-field"] input');
  await clickIn(page, input);
  await expectOneRing(input, 'dialog name');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expectOneRing(input, 'dialog name (keyboard)');
});

test('one focus ring: the command palette', async ({ page }) => {
  await open(page, '#/shell/workbench');
  await page.locator('.sp-ui').first().waitFor();
  await page.keyboard.press('ControlOrMeta+Shift+P');
  const input = page.locator('.sp-palette__input');
  await expect(input).toBeFocused();
  // The palette's field is set off by a line under it, not a ring.
  await expectOneRing(input, 'palette', false);
});

test('one focus ring: the omnibox', async ({ page }) => {
  await open(page, '#/shell/immersive');
  const input = page.locator('.sp-imm-omni__box input');
  await clickIn(page, input);
  await page.keyboard.press('Escape');
  await input.focus();
  await expectOneRing(input, 'omnibox');
});

test('a bare text box and a text area mark their own focus', async ({ page }) => {
  for (const [part, sel] of [
    ['sparrow.field@1', 'input.sp-input'],
    ['sparrow.text-area@1', 'textarea.sp-input'],
  ] as const) {
    await open(page, `#/part/${encodeURIComponent(part)}`);
    const el = page.locator(`[data-page] ${sel}`).first();
    await clickIn(page, el);
    expect(await marksOwnFocus(el), part).toBe(true);
  }
});

test('a combobox on a phone: the input in the sheet marks its own focus', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'phones only');
  await open(page, '#/part/sparrow.combobox%401');
  await clickIn(page, page.locator('[data-page] [data-part="combobox"] input').first());
  const input = page.locator('.sp-menu[data-presentation="sheet"] input[data-slot="combobox-input"]');
  await expect(input).toBeFocused();
  expect(await input.evaluate((e) => !!e.closest('.sp-input'))).toBe(false);
  expect(await marksOwnFocus(input)).toBe(true);
});

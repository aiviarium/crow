# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: shell-nav.spec.ts >> the immersive shell: the way here and the title in the bar, the pages on one rail, actions in the record head
- Location: e2e/tests/shell-nav.spec.ts:101:1

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: locator.boundingBox: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('.pg-shell .sp-imm__top').locator('.sp-imm__actions')

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e3]:
    - navigation "Parts" [ref=e4]:
      - link "Playground" [ref=e5] [cursor=pointer]:
        - /url: "#/"
      - searchbox "Filter parts" [ref=e11]
      - generic [ref=e12]: In context
      - link "Immersive shell" [ref=e13] [cursor=pointer]:
        - /url: "#/shell/immersive"
      - link "Console" [ref=e14] [cursor=pointer]:
        - /url: "#/shell/console"
      - generic [ref=e15]: Basics
      - link "icon" [ref=e16] [cursor=pointer]:
        - /url: "#/part/sparrow.icon%401"
      - link "button" [ref=e17] [cursor=pointer]:
        - /url: "#/part/sparrow.button%401"
      - link "icon-button" [ref=e18] [cursor=pointer]:
        - /url: "#/part/sparrow.icon-button%401"
      - link "actions" [ref=e19] [cursor=pointer]:
        - /url: "#/part/sparrow.actions%401"
      - link "badge" [ref=e20] [cursor=pointer]:
        - /url: "#/part/sparrow.badge%401"
      - link "state" [ref=e21] [cursor=pointer]:
        - /url: "#/part/sparrow.state%401"
      - link "callout" [ref=e22] [cursor=pointer]:
        - /url: "#/part/sparrow.callout%401"
      - link "empty" [ref=e23] [cursor=pointer]:
        - /url: "#/part/sparrow.empty%401"
      - link "tooltip" [ref=e24] [cursor=pointer]:
        - /url: "#/part/sparrow.tooltip%401"
      - link "info-tip" [ref=e25] [cursor=pointer]:
        - /url: "#/part/sparrow.info-tip%401"
      - link "avatar" [ref=e26] [cursor=pointer]:
        - /url: "#/part/sparrow.avatar%401"
      - link "avatar-stack" [ref=e27] [cursor=pointer]:
        - /url: "#/part/sparrow.avatar-stack%401"
      - link "identicon" [ref=e28] [cursor=pointer]:
        - /url: "#/part/sparrow.identicon%401"
      - link "count" [ref=e29] [cursor=pointer]:
        - /url: "#/part/sparrow.count%401"
      - link "chip" [ref=e30] [cursor=pointer]:
        - /url: "#/part/sparrow.chip%401"
      - link "status-dot" [ref=e31] [cursor=pointer]:
        - /url: "#/part/sparrow.status-dot%401"
      - link "kbd" [ref=e32] [cursor=pointer]:
        - /url: "#/part/sparrow.kbd%401"
      - link "truncate" [ref=e33] [cursor=pointer]:
        - /url: "#/part/sparrow.truncate%401"
      - link "skeleton" [ref=e34] [cursor=pointer]:
        - /url: "#/part/sparrow.skeleton%401"
      - link "spinner" [ref=e35] [cursor=pointer]:
        - /url: "#/part/sparrow.spinner%401"
      - link "progress" [ref=e36] [cursor=pointer]:
        - /url: "#/part/sparrow.progress%401"
      - generic [ref=e37]: Controls
      - link "text-field" [ref=e38] [cursor=pointer]:
        - /url: "#/part/sparrow.text-field%401"
      - link "search-field" [ref=e39] [cursor=pointer]:
        - /url: "#/part/sparrow.search-field%401"
      - link "text-area" [ref=e40] [cursor=pointer]:
        - /url: "#/part/sparrow.text-area%401"
      - link "number-field" [ref=e41] [cursor=pointer]:
        - /url: "#/part/sparrow.number-field%401"
      - link "password-input" [ref=e42] [cursor=pointer]:
        - /url: "#/part/sparrow.password-input%401"
      - link "switch" [ref=e43] [cursor=pointer]:
        - /url: "#/part/sparrow.switch%401"
      - link "checkbox" [ref=e44] [cursor=pointer]:
        - /url: "#/part/sparrow.checkbox%401"
      - link "radio-group" [ref=e45] [cursor=pointer]:
        - /url: "#/part/sparrow.radio-group%401"
      - link "segmented" [ref=e46] [cursor=pointer]:
        - /url: "#/part/sparrow.segmented%401"
      - link "slider" [ref=e47] [cursor=pointer]:
        - /url: "#/part/sparrow.slider%401"
      - link "select" [ref=e48] [cursor=pointer]:
        - /url: "#/part/sparrow.select%401"
      - link "combobox" [ref=e49] [cursor=pointer]:
        - /url: "#/part/sparrow.combobox%401"
      - link "tag-input" [ref=e50] [cursor=pointer]:
        - /url: "#/part/sparrow.tag-input%401"
      - link "date-picker" [ref=e51] [cursor=pointer]:
        - /url: "#/part/sparrow.date-picker%401"
      - link "time-input" [ref=e52] [cursor=pointer]:
        - /url: "#/part/sparrow.time-input%401"
      - link "inline-field" [ref=e53] [cursor=pointer]:
        - /url: "#/part/sparrow.inline-field%401"
      - generic [ref=e54]: Fields
      - link "field" [ref=e55] [cursor=pointer]:
        - /url: "#/part/sparrow.field%401"
      - link "form" [ref=e56] [cursor=pointer]:
        - /url: "#/part/sparrow.form%401"
      - link "schema-form" [ref=e57] [cursor=pointer]:
        - /url: "#/part/sparrow.schema-form%401"
      - link "row-editor" [ref=e58] [cursor=pointer]:
        - /url: "#/part/sparrow.row-editor%401"
      - link "setting-row" [ref=e59] [cursor=pointer]:
        - /url: "#/part/sparrow.setting-row%401"
      - link "field.text" [ref=e60] [cursor=pointer]:
        - /url: "#/part/sparrow.field.text%401"
      - link "field.longtext" [ref=e61] [cursor=pointer]:
        - /url: "#/part/sparrow.field.longtext%401"
      - link "field.number" [ref=e62] [cursor=pointer]:
        - /url: "#/part/sparrow.field.number%401"
      - link "field.boolean" [ref=e63] [cursor=pointer]:
        - /url: "#/part/sparrow.field.boolean%401"
      - link "field.enum" [ref=e64] [cursor=pointer]:
        - /url: "#/part/sparrow.field.enum%401"
      - link "field.secret" [ref=e65] [cursor=pointer]:
        - /url: "#/part/sparrow.field.secret%401"
      - link "field.date" [ref=e66] [cursor=pointer]:
        - /url: "#/part/sparrow.field.date%401"
      - link "field.datetime" [ref=e67] [cursor=pointer]:
        - /url: "#/part/sparrow.field.datetime%401"
      - link "field.bytes" [ref=e68] [cursor=pointer]:
        - /url: "#/part/sparrow.field.bytes%401"
      - link "field.tags" [ref=e69] [cursor=pointer]:
        - /url: "#/part/sparrow.field.tags%401"
      - link "field.json" [ref=e70] [cursor=pointer]:
        - /url: "#/part/sparrow.field.json%401"
      - link "field.richtext" [ref=e71] [cursor=pointer]:
        - /url: "#/part/sparrow.field.richtext%401"
      - link "field.currency" [ref=e72] [cursor=pointer]:
        - /url: "#/part/sparrow.field.currency%401"
      - link "field.ref" [ref=e73] [cursor=pointer]:
        - /url: "#/part/sparrow.field.ref%401"
      - link "field.blob" [ref=e74] [cursor=pointer]:
        - /url: "#/part/sparrow.field.blob%401"
      - link "field.vector" [ref=e75] [cursor=pointer]:
        - /url: "#/part/sparrow.field.vector%401"
      - generic [ref=e76]: Data
      - link "stat" [ref=e77] [cursor=pointer]:
        - /url: "#/part/sparrow.stat%401"
      - link "props" [ref=e78] [cursor=pointer]:
        - /url: "#/part/sparrow.props%401"
      - link "list-row" [ref=e79] [cursor=pointer]:
        - /url: "#/part/sparrow.list-row%401"
      - link "rows" [ref=e80] [cursor=pointer]:
        - /url: "#/part/sparrow.rows%401"
      - link "table" [ref=e81] [cursor=pointer]:
        - /url: "#/part/sparrow.table%401"
      - link "filter-bar" [ref=e82] [cursor=pointer]:
        - /url: "#/part/sparrow.filter-bar%401"
      - link "selection-bar" [ref=e83] [cursor=pointer]:
        - /url: "#/part/sparrow.selection-bar%401"
      - link "tree" [ref=e84] [cursor=pointer]:
        - /url: "#/part/sparrow.tree%401"
      - link "value" [ref=e85] [cursor=pointer]:
        - /url: "#/part/sparrow.value%401"
      - generic [ref=e86]: Text
      - link "code-block" [ref=e87] [cursor=pointer]:
        - /url: "#/part/sparrow.code-block%401"
      - link "log-viewer" [ref=e88] [cursor=pointer]:
        - /url: "#/part/sparrow.log-viewer%401"
      - link "json-view" [ref=e89] [cursor=pointer]:
        - /url: "#/part/sparrow.json-view%401"
      - link "copy-block" [ref=e90] [cursor=pointer]:
        - /url: "#/part/sparrow.copy-block%401"
      - link "terminal" [ref=e91] [cursor=pointer]:
        - /url: "#/part/sparrow.terminal%401"
      - generic [ref=e92]: Widgets
      - link "widget" [ref=e93] [cursor=pointer]:
        - /url: "#/part/sparrow.widget%401"
      - link "sparkline" [ref=e94] [cursor=pointer]:
        - /url: "#/part/sparrow.sparkline%401"
      - link "gauge" [ref=e95] [cursor=pointer]:
        - /url: "#/part/sparrow.gauge%401"
      - link "ring" [ref=e96] [cursor=pointer]:
        - /url: "#/part/sparrow.ring%401"
      - link "uptime" [ref=e97] [cursor=pointer]:
        - /url: "#/part/sparrow.uptime%401"
      - link "meters" [ref=e98] [cursor=pointer]:
        - /url: "#/part/sparrow.meters%401"
      - generic [ref=e99]: Overlays
      - link "menu" [ref=e100] [cursor=pointer]:
        - /url: "#/part/sparrow.menu%401"
      - link "dialog" [ref=e101] [cursor=pointer]:
        - /url: "#/part/sparrow.dialog%401"
      - link "flow" [ref=e102] [cursor=pointer]:
        - /url: "#/part/sparrow.flow%401"
      - link "confirm" [ref=e103] [cursor=pointer]:
        - /url: "#/part/sparrow.confirm%401"
      - link "prompt" [ref=e104] [cursor=pointer]:
        - /url: "#/part/sparrow.prompt%401"
      - link "toasts" [ref=e105] [cursor=pointer]:
        - /url: "#/part/sparrow.toasts%401"
      - link "popover" [ref=e106] [cursor=pointer]:
        - /url: "#/part/sparrow.popover%401"
      - link "hover-card" [ref=e107] [cursor=pointer]:
        - /url: "#/part/sparrow.hover-card%401"
      - link "context-menu" [ref=e108] [cursor=pointer]:
        - /url: "#/part/sparrow.context-menu%401"
      - link "sheet" [ref=e109] [cursor=pointer]:
        - /url: "#/part/sparrow.sheet%401"
      - generic [ref=e110]: Navigation
      - link "trail" [ref=e111] [cursor=pointer]:
        - /url: "#/part/sparrow.trail%401"
      - link "history-arrows" [ref=e112] [cursor=pointer]:
        - /url: "#/part/sparrow.history-arrows%401"
      - link "nav-level" [ref=e113] [cursor=pointer]:
        - /url: "#/part/sparrow.nav-level%401"
      - link "nav-section" [ref=e114] [cursor=pointer]:
        - /url: "#/part/sparrow.nav-section%401"
      - link "nav-entry" [ref=e115] [cursor=pointer]:
        - /url: "#/part/sparrow.nav-entry%401"
      - link "nav-collection" [ref=e116] [cursor=pointer]:
        - /url: "#/part/sparrow.nav-collection%401"
      - link "nav-item" [ref=e117] [cursor=pointer]:
        - /url: "#/part/sparrow.nav-item%401"
      - link "nav-set" [ref=e118] [cursor=pointer]:
        - /url: "#/part/sparrow.nav-set%401"
      - link "collection" [ref=e119] [cursor=pointer]:
        - /url: "#/part/sparrow.collection%401"
      - link "collection-query" [ref=e120] [cursor=pointer]:
        - /url: "#/part/sparrow.collection-query%401"
      - link "tabs" [ref=e121] [cursor=pointer]:
        - /url: "#/part/sparrow.tabs%401"
      - link "command-palette" [ref=e122] [cursor=pointer]:
        - /url: "#/part/sparrow.command-palette%401"
      - link "split" [ref=e123] [cursor=pointer]:
        - /url: "#/part/sparrow.split%401"
      - link "appearance-settings" [ref=e124] [cursor=pointer]:
        - /url: "#/part/sparrow.appearance-settings%401"
    - generic [ref=e125]:
      - banner [ref=e126]:
        - radiogroup "Theme" [ref=e127]:
          - radio "Dark" [checked] [ref=e129] [cursor=pointer]
          - radio [checked] [aria-hidden] [ref=e131]
          - radio "Light" [ref=e132] [cursor=pointer]
          - radio [aria-hidden] [ref=e134]
        - generic [ref=e135]:
          - text: Accent
          - textbox "Accent" [ref=e136]: "#8f8ffa"
        - generic [ref=e137]:
          - text: Radius
          - group [ref=e138]:
            - slider "Radius 1" [ref=e143]: "1"
        - generic [ref=e144]:
          - text: Density
          - group [ref=e145]:
            - slider "Density 1" [ref=e150]: "1"
        - button "Reset" [ref=e151] [cursor=pointer]
        - button "Phone frame" [ref=e152] [cursor=pointer]
      - main [ref=e156]:
        - generic [ref=e159]:
          - generic [ref=e160]:
            - generic [ref=e161]:
              - button "Crow menu" [ref=e162] [cursor=pointer]
              - navigation "Location" [ref=e163]:
                - button "Go to Home" [ref=e164] [cursor=pointer]: /
                - list
            - generic [ref=e166]:
              - heading "Hosts" [level=1] [ref=e167]
              - button "Search Hosts" [ref=e169] [cursor=pointer]
          - main [ref=e173]:
            - list "Hosts" [ref=e177]:
              - button "atelier online" [ref=e178] [cursor=pointer]:
                - generic [ref=e182]: atelier
                - generic [ref=e183]: online
              - button "basement-nas online" [ref=e184] [cursor=pointer]:
                - generic [ref=e188]: basement-nas
                - generic [ref=e189]: online
              - button "travel-laptop offline" [ref=e190] [cursor=pointer]:
                - generic [ref=e194]: travel-laptop
                - generic [ref=e195]: offline
  - generic:
    - region "Notifications":
      - list
```

# Test source

```ts
  16  |   if (await back.isVisible()) await back.click();
  17  |   else await page.keyboard.press('Escape');
  18  | };
  19  | 
  20  | /** Goes back to the immersive shell's home: the first slash of the trail, or back on a phone. */
  21  | const home = async (page: Page) => {
  22  |   const slash = page.locator('.pg-shell .sp-imm__crumbs [aria-label="Go to Home"]');
  23  |   if (await slash.isVisible()) await slash.click();
  24  |   const back = page.locator('.pg-shell .sp-imm__back');
  25  |   while (await back.isVisible()) await back.click();
  26  | };
  27  | 
  28  | test('the console head holds the history, the trail and Search and Immersive; destinations are listed by section', async ({ page }, info) => {
  29  |   test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  30  |   await open(page, '#/shell/console');
  31  |   const shell = page.locator('.pg-shell');
  32  |   const head = shell.locator('.sp-main__head');
  33  |   const trail = head.locator('[data-part="trail"]');
  34  |   const side = shell.locator('[data-part="nav-level"]');
  35  | 
  36  |   await side.locator('.sp-side__label', { hasText: 'Machines' }).click();
  37  |   await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Machines');
  38  |   // No bar of the page's own, and nothing in the head beyond the history, the trail, what can be done here, Search and
  39  |   // Immersive.
  40  |   await expect(shell.locator('.sp-area .sp-trail, .sp-area [aria-label="Commands"], .sp-area [aria-label="Back"]')).toHaveCount(0);
  41  |   await expect(head.locator('[data-part="stepper"], [aria-label="Refresh"]')).toHaveCount(0);
  42  |   await expect(head.locator('.sp-main__end > button').last()).toHaveAccessibleName('Immersive');
  43  |   await expect(shell.locator('[data-part="panel-rail"], .sp-rail')).toHaveCount(0);
  44  | 
  45  |   // Team heads People, Groups and Grants.
  46  |   await expect(side.locator('.sp-side__heading', { hasText: 'Team' })).toBeVisible();
  47  |   await side.locator('.sp-side__label', { hasText: 'Groups' }).click();
  48  |   await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Groups');
  49  | 
  50  |   // A group drills in; back and forward walk the history, and Alt+Down is no longer a key.
  51  |   await shell.locator('.sp-area').getByText('Operations').click();
  52  |   await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  53  |   await page.keyboard.press('Alt+ArrowDown');
  54  |   await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  55  |   await head.getByRole('button', { name: 'Back', exact: true }).click();
  56  |   await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Groups');
  57  |   await page.keyboard.press('Control+]');
  58  |   await expect(trail.locator('.sp-trail__here .sp-trail__label')).toHaveText('Operations');
  59  | });
  60  | 
  61  | test('the console enters a screen with several pages and lists them, with no tabs', async ({ page }, info) => {
  62  |   test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  63  |   await open(page, '#/shell/console');
  64  |   const shell = page.locator('.pg-shell');
  65  |   const side = shell.locator('[data-part="nav-level"]');
  66  |   await expect(side.locator('.sp-side__label', { hasText: /^Storage$/ })).toHaveCount(0);
  67  |   await side.locator('.sp-side__label', { hasText: /^Settings$/ }).click();
  68  |   await expect(side.locator('.sp-side__name')).toHaveText('Settings');
  69  |   await expect(side.locator('.sp-side__label')).toHaveText(['This app', 'Storage']);
  70  |   await expect(shell.locator('[role="tab"]')).toHaveCount(0);
  71  |   await side.locator('.sp-side__label', { hasText: /^Storage$/ }).click();
  72  |   await expect(side.locator('[aria-current="page"]')).toContainText('Storage');
  73  |   await expect(shell.locator('.sp-main__head [data-part="trail"]')).toContainText('Settings');
  74  |   await side.locator('.sp-side__up').click();
  75  |   await expect(side.locator('.sp-side__label', { hasText: 'Nodes & peers' })).toBeVisible();
  76  | });
  77  | 
  78  | test('the console sidebar heads a scope’s pages with their groups, and a panel opens from the palette', async ({ page }, info) => {
  79  |   test.skip(isPhone(info.project.name), 'a phone gets the immersive shell');
  80  |   await open(page, '#/shell/console');
  81  |   const shell = page.locator('.pg-shell');
  82  |   const side = shell.locator('[data-part="nav-level"]');
  83  |   await side.locator('.sp-side__label', { hasText: /^Hosts$/ }).click();
  84  |   await shell.locator('.sp-area').getByText('atelier').click();
  85  |   await expect(side.locator('.sp-side__name')).toHaveText('atelier');
  86  |   // The sections, and the host's Sessions as a collection in Use.
  87  |   await expect(side.locator('.sp-side__section:not(.sp-nav-coll) > .sp-side__heading')).toHaveText(['Use', 'Run', 'Set up']);
  88  |   await expect(side.locator('[data-part="nav-collection"] .sp-nav-coll__head')).toContainText('Sessions');
  89  |   await expect(side.locator('.sp-side__label', { hasText: 'Nodes & peers' })).toHaveCount(0);
  90  |   await side.locator('.sp-side__label', { hasText: /^Logs$/ }).click();
  91  |   await expect(shell.locator('.sp-area')).toContainText('No logs yet');
  92  | 
  93  |   await page.keyboard.press('Control+Shift+P');
  94  |   await page.keyboard.type('>Notes');
  95  |   await page.locator('[data-part="command-palette"] .sp-palette__item', { hasText: 'Notes' }).click();
  96  |   await expect(shell.locator('.sp-area__side')).toContainText('About atelier');
  97  |   await page.keyboard.press('Escape');
  98  |   await expect(shell.locator('.sp-area__side')).toHaveCount(0);
  99  | });
  100 | 
  101 | test('the immersive shell: the way here and the title in the bar, the pages on one rail, actions in the record head', async ({ page }, info) => {
  102 |   await open(page, '#/shell/immersive');
  103 |   await home(page);
  104 |   const top = page.locator('.pg-shell .sp-imm__top');
  105 |   await page.locator('.sp-imm-tile', { has: page.locator('.sp-imm-tile__label', { hasText: /^Hosts$/ }) }).click();
  106 |   // A collection: its name in the middle of the bar, its items as tiles, and no heading of its own.
  107 |   await expect(top.locator('.sp-imm__name')).toHaveText('Hosts');
  108 |   await expect(page.locator('.sp-imm-place, .sp-imm-sheet__head')).toHaveCount(0);
  109 |   // A desktop opens the collection's search and filters from the icon after the name, as the title's second line,
  110 |   // not over the tiles; Escape with nothing set folds it away. A phone keeps them in the page.
  111 |   if (!isPhone(info.project.name)) {
  112 |     await expect(page.locator('.sp-imm__stage [data-part="filter-bar"]')).toHaveCount(0);
  113 |     await expect(top.locator('.sp-imm__query')).toHaveCount(0);
  114 |     await expect(top.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0);
  115 |     // The line is a row of its own: the trail, the title and the bar's end stay where they were.
> 116 |     const boxes = () => Promise.all(['.sp-imm__logo', '.sp-imm__crumbs', '.sp-imm__name', '.sp-imm__actions'].map((q) => top.locator(q).boundingBox()));
      |                                                                                                                                         ^ Error: locator.boundingBox: Test timeout of 30000ms exceeded.
  117 |     const before = await boxes();
  118 |     await top.getByRole('button', { name: 'Search Hosts' }).click();
  119 |     const find = top.locator('.sp-imm__query input[type="search"]');
  120 |     await expect(find).toBeFocused();
  121 |     expect(await boxes()).toEqual(before);
  122 |     await find.fill('atel');
  123 |     await expect(page.locator('.sp-imm-tile', { hasText: 'basement-nas' })).toHaveCount(0);
  124 |     await find.fill('');
  125 |     await page.keyboard.press('Escape');
  126 |     await expect(top.locator('.sp-imm__query')).toHaveCount(0);
  127 |     await expect(top.locator('.sp-imm__name')).toHaveText('Hosts');
  128 |   }
  129 |   await page.locator('.sp-imm-tile', { hasText: 'atelier' }).click();
  130 |   // A phone goes up by back; a desktop by its trail, which starts at the app's menu.
  131 |   if (isPhone(info.project.name)) await expect(top.locator('.sp-imm__back')).toBeVisible();
  132 |   else {
  133 |     await expect(top.locator('.sp-imm__back')).toHaveCount(0);
  134 |     await expect(top.getByRole('button', { name: 'Crow menu' })).toBeVisible();
  135 |   }
  136 |   // On a desktop the trail ends with the host and its switcher, then a slash; a phone has no trail, so its title keeps them.
  137 |   if (!isPhone(info.project.name)) {
  138 |     await expect(top.locator('.sp-imm__crumbs')).toHaveText('/Hosts/atelier/');
  139 |     await expect(top.locator('.sp-imm__crumbs').getByRole('button', { name: 'Switch host' })).toBeVisible();
  140 |   }
  141 |   // No panel buttons or second way out, and the title opens nothing but the switcher.
  142 |   await expect(top.getByRole('button', { name: 'Notes' })).toHaveCount(0);
  143 |   await expect(top.getByRole('button', { name: 'Console' })).toHaveCount(0);
  144 |   await expect(top.locator('.sp-imm__title button')).toHaveCount(isPhone(info.project.name) ? 1 : 0);
  145 |   await expect(top.locator('.sp-imm__title')).toContainText('Overview');
  146 |   await expect(page.locator('.sp-imm-rail--end')).toBeHidden();
  147 |   // The record's actions are in its head, not in the shell's chrome.
  148 |   await expect(page.locator('.sp-imm-view [data-part="actions"]')).toBeVisible();
  149 | 
  150 |   const rail = page.getByRole('navigation', { name: 'Pages' });
  151 |   const tabs = rail.locator('.sp-imm-tab');
  152 |   await expect(tabs).toHaveCount(5);
  153 |   await expect(rail.locator('[role="group"]')).toHaveCount(3);
  154 |   await expect(rail.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'true');
  155 |   for (const t of await tabs.all()) {
  156 |     const box = (await t.boundingBox())!;
  157 |     expect(box.width).toBeGreaterThanOrEqual(43.5);
  158 |     expect(box.height).toBeGreaterThanOrEqual(43.5);
  159 |   }
  160 |   if (!isPhone(info.project.name)) {
  161 |     await rail.getByRole('button', { name: 'Sessions' }).hover();
  162 |     await expect(page.locator('[data-part="tooltip"]', { hasText: 'Sessions' })).toBeVisible();
  163 |   }
  164 |   // One tap each.
  165 |   if (isPhone(info.project.name)) {
  166 |     // A phone has no hover, so a tap leaves no tooltip over the content.
  167 |     await rail.getByRole('button', { name: 'Sessions' }).tap();
  168 |     await expect(rail.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-current', 'true');
  169 |     await page.waitForTimeout(800);
  170 |     await expect(page.locator('[data-part="tooltip"][data-open]')).toHaveCount(0);
  171 |     await rail.getByRole('button', { name: 'Overview' }).click();
  172 |     await page.waitForTimeout(800);
  173 |     await expect(page.locator('[data-part="tooltip"][data-open]')).toHaveCount(0);
  174 |   }
  175 |   await rail.getByRole('button', { name: 'Remote desktop' }).click();
  176 |   await expect(page.getByTestId('remote-desktop')).toBeVisible();
  177 |   await expect(rail.getByRole('button', { name: 'Remote desktop' })).toHaveAttribute('aria-current', 'true');
  178 |   await expect(top.locator('.sp-imm__title')).toContainText('Remote desktop');
  179 |   const tools = page.locator('.sp-imm-rail--end');
  180 |   await expect(tools).toBeVisible();
  181 |   await expect(tools.getByRole('button')).toHaveCount(2);
  182 | 
  183 |   await rail.getByRole('button', { name: 'Logs' }).click();
  184 |   await expect(page.getByText('No logs yet')).toBeVisible();
  185 | 
  186 |   await up(page);
  187 |   await expect(page.getByText('basement-nas')).toBeVisible();
  188 | });
  189 | 
  190 | test('immersive home shows an inline collection as a shelf of its own, with its New action', async ({ page }) => {
  191 |   await open(page, '#/shell/immersive');
  192 |   await home(page);
  193 |   const shelf = page.locator('.sp-imm-shelf[data-section="chats"]');
  194 |   await expect(shelf.locator('h2')).toHaveText('Chats');
  195 |   await expect(shelf.locator('.sp-imm-tile').first()).toContainText('Why is the mesh slow');
  196 |   await shelf.locator('.sp-imm-tile--add').click();
  197 |   await expect(page.locator('.pg-shell .sp-imm__title')).toContainText('New chat');
  198 | });
  199 | 
  200 | test('the immersive rail follows the keys: arrows move along it and pick, a number picks', async ({ page }, info) => {
  201 |   test.skip(isPhone(info.project.name), 'keys are for desktops');
  202 |   await open(page, '#/shell/immersive');
  203 |   await home(page);
  204 |   await page.locator('.sp-imm-tile', { has: page.locator('.sp-imm-tile__label', { hasText: /^Hosts$/ }) }).click();
  205 |   await page.getByText('atelier', { exact: true }).click();
  206 |   const rail = page.getByRole('navigation', { name: 'Pages' });
  207 |   await rail.getByRole('button', { name: 'Overview' }).focus();
  208 |   await page.keyboard.press('ArrowDown');
  209 |   await expect(rail.getByRole('button', { name: 'Remote desktop' })).toBeFocused();
  210 |   await expect(rail.getByRole('button', { name: 'Remote desktop' })).toHaveAttribute('aria-current', 'true');
  211 |   await page.keyboard.press('3');
  212 |   await expect(rail.getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-current', 'true');
  213 | });
  214 | 
  215 | test('on a phone a drill goes back with the back button', async ({ page }, info) => {
  216 |   test.skip(!isPhone(info.project.name), 'phones only');
```
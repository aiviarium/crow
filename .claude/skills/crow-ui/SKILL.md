---
name: crow-ui
description: Builds and changes Crow's UI package (@crow/ui, packages/ui): the crow.*@1 parts on Sparrow's kit (chat messages, tool steps, approvals, media, the composer and its pickers, dictation, diffs, the code editor, the board, widget boards and the editor's writing assistant), their playground pages, tests and browser tests. Covers getting the kit from Sparrow, where each part lives, the CSS and token rules, phones, and the commands. Use whenever a change touches packages/ui in Crow, or another module wants one of Crow's parts.
---

# Build UI in Crow

Crow's parts sit on Sparrow's UI kit. Sparrow's own skill, `sparrow-ui` (in Sparrow's `.claude/skills/`), is the
base: its design rules, Solid 2 pitfalls, phone rules and "use a part, don't build one" table all hold here. Read
it first; this skill only adds what is Crow's.

## Getting the kit

- The kit is not a package. `tools/solid.ts` copies Sparrow's `client/src/ui/kit`, `common.ts`, `icon-data.ts`,
  `sparrow-ui.css` and `tokens.css` into `packages/ui/.kit/` (as Rookery's web module does) and writes
  `.kit/tsconfig.json`, which `tsconfig.json` extends, so `@aiviarium/sparrow-client/ui` resolves to the copy.
  The copy is redone when Sparrow's sources change.
- Sparrow's checkout is `$SPARROW_DIR`, else a `sparrow` directory next to Crow's checkout (found by walking up,
  so worktrees work). Point `SPARROW_DIR` at a Sparrow branch to try kit changes before they merge.
- Bundles keep `solid-js`, `@solidjs/web`, `@aiviarium/sparrow-client*`, `@ui-sdk/*` and `prosemirror-*` as
  imports: the page serves one copy of each.
- Imports from the kit go through `@aiviarium/sparrow-client/ui` only. Never import Nocturne; it is a reference
  to port from.

## Parts

- Define every part with `part(name, impl)` from `src/part.ts`: it registers the default layer of
  `crow.<name>@1` on the page's UI root, and the returned component draws whatever layer is on top, so a shell can
  `ui.override` it. Export the props interface next to it.
- A part calls `ensureCrowStyles()` when it draws. A change to a part's props that breaks callers is `@2`.
- Pure logic (diffing, grid maths, card moves, editor segments, triggers) lives in plain `.ts` modules beside the
  parts, exported and unit-tested. Exported names carry their area's word (`moveBoardCard`, `moveGridItem`,
  `DiffSegment`) because `src/index.ts` re-exports every area with `export *`.
- Use kit parts first. Where a kit part can't take what is needed (a custom trigger, a radio menu), use ui-sdk
  directly drawn with the kit's `sp-*` classes, as `src/lib/choice-menu.tsx` does. Don't hand-roll a role ui-sdk
  ships.

| Area | Folder | Parts |
|---|---|---|
| Chat | `src/chat` | chat-message, tool-step, tool-steps, approval-card, token, chat-media, media-viewer, context-widget, rate-widget, effort-menu, composer-choice |
| Composer | `src/composer` | composer, composer-attachments (editor with atomic chips in `editor.ts`, trigger menus on ui-sdk's trigger-menu) |
| Dictation | `src/dictation` | dictation, plus `Transcriber`, `TranscriberProvider`, `useDictation` |
| Code | `src/code` | diff-view, diff-files, code-editor (`diff.ts`: parsePatch, diffStrings, diffWords) |
| Board | `src/board` | board, board-lane, board-card (`move.ts`) |
| Widgets | `src/widgets` | widget-grid, widget-board, widget-zone, widget-rows, widget-board-actions (`grid.ts`, `model.ts`); the widget contents are the kit's WidgetCard, Gauge, Ring, Sparkline, Meters, Uptime |
| Writing assistant | `src/assistant` | writing-assistant, writing-assistant-panel, writing-suggestion |

## The writing assistant and Rookery's editor

The assistant is a ProseMirror plugin for Rookery's rich-text field, exported as `@crow/ui/editor-assistant`:

```ts
import { assistantPlugin } from "@crow/ui/editor-assistant"
editor.createField(el, { features: { markdown: true }, plugins: [assistantPlugin({ handler })] })
```

`handler` is an `AiHandler` (`(req) => AsyncIterable<string>`). The plugin must use the editor module's
ProseMirror: either bundle it with `prosemirror-*` pointed at the editor's shared copy, or call
`makeAssistantPlugin(pm, opts)` from `@crow/ui` with that copy. A toolbar button calls `openAssistant(view)`.

## Styles

- One CSS file per area (`src/<area>/<area>.css`), imported as text by `src/styles.ts`, all inside
  `@layer components`. Classes are `cr-<area>__*`; state comes from `data-*` and `aria-*` attributes.
- Only `--sp-*` tokens from Sparrow's `tokens.css`: no literal colours, radii or font sizes.
  `bun run lint:tokens` (Sparrow's lint over `src/`) fails otherwise; a line that must hold a literal (sample
  images) says `lint-tokens-ignore`.
- Kit CSS is scoped under `.sp-ui`; parts are drawn inside an `.sp-ui` element.
- Check dark and light.

## Phones

Every part works at 375px when it lands: 44px targets (`--sp-phone-hit`), nothing hover-only, menus and pickers
as sheets (`sheetOr`), long-press for an item's menu, and wide content (diffs) scrolling sideways rather than
squeezing. `:root[data-phone]` is set by the kit.

## Playground

- Every part has a page: `page({ id, title, about, demos })` from `src/playground/demo.tsx` registers
  `crow.playground.<id>@1`, which Sparrow's playground lists under Modules. Pages live in `src/<area>/pages.tsx`
  and are imported by `src/playground/index.ts`.
- `bun run playground` (repo root or `packages/ui`) serves Sparrow's built playground with Crow's bundle loaded,
  on port 7947, rebuilding on change. It builds Sparrow's client once if it has no playground yet (Sparrow's
  `ts/` must be built). It also serves ProseMirror for the writing assistant's page.

## Testing

From `packages/ui`, with `SPARROW_DIR` set if Sparrow isn't next to Crow:

- `bun run test`: bun test with happy-dom (`test/setup.ts`). `test/util.tsx` has `mount` (inside `.sp-ui`),
  `press` and `tick`. Every part gets a test that renders it and exercises its main interaction; find elements
  by role, `data-part` and accessible name.
- `bun run typecheck`, and `bun run lint` at the repo root (biome and the token lint).
- `bun run e2e [filter]`: headless Chromium (playwright-core) against the playground, at desktop and phone size.
  Specs are `e2e/specs/<area>.ts` exporting `specs`; use `openPage(c, id)`. Carets, selections, drags, sheets and
  long-presses belong here. A failure leaves a screenshot in `e2e/out/`.
- Look at a page at 1280 wide and at 375x812, dark and light, before calling a part done.

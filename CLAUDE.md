# Crow

Crow is the UI on top of Sparrow: a kit of overridable parts, a navigation model, the shells that draw them, and
integrations such as Rookery's console. This repo is worked on by agents. This file is the one place for how we
build; the skills in `.claude/skills/` add the specifics of each package.

## How to read what's here

- **The code is the source of truth.** Docs, skills and comments explain intent and help you find your way, but they
  go stale. When they disagree with the code, work out which one is right and fix the other. Neither wins by default.
- **Guidance is defaults, not law.** The rules below say what we prefer and why. If a rule gets in the way of
  something that is clearly better, do the better thing and update the rule in the same change.
- **Absolutes are for hard constraints only**: things that break the build, the bundle, security or the module
  contract. Everything else is "prefer" or "avoid", with the reason.

## Design philosophy

1. **Modules say what, shells say how.** A module contributes navigation nodes, collections, items and actions as
   data. The shell decides how they look and where they go. That's why a module doesn't draw its own sidebar, back
   button, trail or page tabs: the shell already does, and the keys, history and palette only see what the shell draws.
2. **Three levels, dependencies point down.** The kit (`packages/kit`) holds generic parts and the nav model.
   Integrations (`integrations/*`) and Crow's parts (`packages/ui`) build domain UI on it. Shells (`packages/shell`)
   arrange everything. A generic widget a module needs belongs in the kit.
3. **Parts are the extension seam.** A part is a named, versioned (`ns.name@major`), overridable component. Make
   something a part when a shell or another module should be able to reuse or replace it. Internal pieces can stay
   plain components. Breaking a part's props means a new major.
4. **Behaviour from libraries, look from tokens.** Interaction (focus, dismissal, positioning, ARIA) comes from Base UI,
   cmdk and react-resizable-panels. Appearance comes from the `--sp-*` tokens and `sp-*` classes, styled through
   `data-part` and state attributes. Don't hand-roll a widget role Base UI already ships.
5. **Quiet UI.** Labels, titles, values and errors carry the meaning; avoid explanatory prose. Indicators show the
   unusual (a count above zero, a failing state). A selection is a fill. The accent is for the primary action, focus
   and checked state.
6. **Phones are first-class.** A part works at 375px when it lands: 44px targets, nothing that only hover reveals,
   overlays as sheets.
7. **React is the renderer.** Shared state lives in cells (`kit/src/cell.ts`) read through `useSyncExternalStore`, so
   plain code can drive the UI. Keep fast-changing data (streams, terminal output, drags) out of React state.

## Comments

- Comment the why: a constraint, a workaround, a non-obvious decision. Don't restate the code.
- Exported types and part props get a short doc comment (one or two lines). The playground's props tables are
  generated from them (`bun run gen:props` in `packages/shell`).
- No history ("ported from", "moved from", "used to"), no references to doc sections, no plans or TODO essays in code.
  Git keeps the history. Plans go into the spec in aiviarium/specs or an issue, never into a plan file here; CI
  fails on one.

## Specs first

What Crow does is specified in [aiviarium/specs](https://github.com/aiviarium/specs), `crow/spec/`. This repository imports that spec as a sealed package in `index.heron`, at the commit `heron.lock` pins, and `scripts/spec-check.sh` installs it and checks the tree with `heron`, as CI does.

- A new feature, or a change in behaviour, starts as a spec change, merged in aiviarium/specs (or in its planning tree while questions are open), and is implemented after.
- Before writing code, find the spec sections the change touches. When they don't say what the change does, change the spec first.
- Before opening a pull request, check the implementation against those sections, and name them in the pull request, as `crow.<section>.<rule>`.
- A pull request that changes behaviour without a matching spec change is incomplete.
- Once the spec change is merged, move the pin with `heron run setup --update` (the heron `scripts/spec-check.sh` pins) and commit `heron.lock` with the code.

## Working on it

```sh
bun install
bun run build && bun run test && bun run typecheck && bun run lint
```

Look at UI changes in a browser at desktop width and at 375x812, in dark and light (`bun run playground`).

CI (`.github/workflows/ci.yml`) keeps a pull request under 5 minutes from push to result: each job runs only for
the paths it covers, and the jobs run side by side. A new job keeps to that budget, or runs nightly and on main instead,
as the macOS and Windows builds do (the `platforms` label asks for them on a pull request).

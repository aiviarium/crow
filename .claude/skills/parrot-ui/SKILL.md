---
name: parrot-ui
description: "Use when building or changing Crow's Parrot integration (integrations/parrot): the coding agents of every machine with a parrot.agents facet, their sessions list, a project's agents, starting a session, and a session's chat with its composer settings, queue and steer, approvals and questions, drawn with @crow/kit and @crow/ui against @aiviarium/parrot-api. Covers how it is mounted, its stores, its navigation nodes, and how it is tested in happy-dom against real Parrot services and in Chromium against a hub."
---

# Parrot's UI

Parrot runs coding agents (Claude Code, Codex, pi, opencode, ACP agents) on the machines where the code is, and serves each machine's as one facet that implements `parrot.agents@1`. It has no UI: this integration, `@crow/parrot` in `integrations/parrot`, draws it. The `crow-kit` and `crow-ui` skills hold the design rules; this one adds what is Parrot's.

## How it is mounted

Many facets implement the interface, one per machine, each under its node's name (`host.web-1.parrot`, `lab/host.web-1.parrot`). So the integration names the interface's hash as `interface` in `dist/index.js` (written by `tools/bundle.ts`) and `packages/web/page/integrations.js` mounts it once, under `parrot.agents` as its namespace, while any facet implements it. It finds the facets itself with `host.implementationsOf(agentsHash)`.

The types and the client come from `@aiviarium/parrot-api` (`deps/parrot/packages/parrot-api`). Inside version 1 the interface only grows: read unknown enum values as "unknown" and draw an unknown item kind as a generic step.

## Where things are

| File | What it is |
| --- | --- |
| `src/index.tsx`, `src/app.tsx` | The entry, and `registerAgents`: the nodes and the stores behind them |
| `src/hub.ts` | `Hub`, what the integration needs of the page (the machines, a client for each, changes), and errors as people read them |
| `src/sessions.ts` | `Directory`: every machine's sessions from `Sessions.watchList`, kept current |
| `src/providers.ts` | `Providers`: each machine's agents from `Providers.list`, read when first asked for; `effortsFor`, `pick`, `can` |
| `src/conversation.ts` | `Conversation`: one session's items, turns and requests from `Sessions.watch`, resumed from the last `seq`; prompts with a delivery, unqueue, configure, answer |
| `src/follow.ts` | `Follow`: a watch started again a while after it ends, and at once when the hub changes |
| `src/names.ts` | Ids and ref kinds; a session's ref carries its machine's facet in `params.facet` |
| `src/views/sessions.tsx` | Sessions as collection items: state, where they work, their menu (Rename, Stop, Remove) |
| `src/views/start.tsx` | The New session dialog: machine, folder, agent, model, effort, mode and a first message |
| `src/views/chat.tsx` | A session's chat: the transcript, following its end, the open requests, and the composer with the session's settings and what a message does while a turn runs |
| `src/views/requests.tsx` | What the agent asks: approvals as `ApprovalCard`, questions, text and sign-in |
| `src/views/transcript.tsx` | Items as Crow's chat parts: prompts as bubbles, steps as tool steps, changed files as `DiffFiles` |
| `src/markdown.tsx` | An agent's Markdown as React elements (never set as HTML; only web and mail links) |
| `src/style.ts` | The `pa-*` classes, on tokens only |

## Navigation

- **Agents** (`parrot.agents.sessions`): every machine's sessions, an inline collection at the root, so the workbench gives it a view of its own on the activity bar. Its badge counts the sessions that wait for someone.
- **A project's Agents** (`parrot.agents.project.sessions`): a collection `for` Rookery's project kind (`rookery.console.space`) with `purpose: "browse"`, so it is part of a project's workbench. A session belongs to a project by its `project` label, the project's id.
- **Chat** (`parrot.agents.session.chat`): the one page `for` a session, `fill`.

The collections read the directory; `registerAgents` refreshes them when it changes, a project's for each project read.

## Starting a session

Both collections have `ops.create`, so the kit gives them New session. It sets the `starting` cell, and the collection's `layer` draws `StartDialog`. A list can be drawn twice at once (the side bar and an editor), so `Drawn` lets only the first layer drawn for the ask open the dialog. The dialog starts in what was picked last (kept per device in `localStorage` under `parrot.agents.start`, read and written in try/catch), else the folder the project's or the machine's sessions worked in, else the agent's defaults. Settings fit each other: a model that takes fewer efforts moves the effort to one it takes (`settingsFor`). Inside a project the session gets the `project` label; Start opens its chat with `ui.nav.open`.

## The chat's composer

- The session's model, effort and mode are `ComposerChoice`s in `tools`; a change is `Sessions.configure`. Without the agent's `liveModel`, `liveEffort` or `liveMode` feature the change applies when the CLI starts again, and a toast says so.
- While a turn runs, a choice in `toolsEnd` says what a message does: Steer (where the agent can), Queue, or Interrupt (where it can). Until the agent's features are read there is no choice and the service picks (`auto`).
- Queued messages carry Take out of the queue (`Sessions.unqueue`). When an interrupt paused the queue, the composer's notice says so.
- The agent's commands and skills fill the `/` menu: a prompt that starts with `/name` runs one.

## What the agent asks

Open requests sit at the end of the conversation, oldest first. An approval is an `ApprovalCard`: Allow is the choice that allows once, the quieter third button the one that allows for longer, Deny the denial, and any other choice a button under the card. Questions are a form: one option each, several where `multiple`, and a text field where `free`. Input and sign-in take text; a sign-in links to its page (web links only) and shows its code. A request kind the client doesn't know takes free text.

## Tests

| What | Where | Run |
| --- | --- | --- |
| Logic: the transcript's blocks and steps, names, states, links | `test/logic.test.ts` | `bun run test` |
| Logic: settings, deliveries, commands, approval buttons, answers | `test/start-logic.test.ts` | `bun run test` |
| The stores against real Parrot services on the fake provider, over Sparrow's in-memory binding | `test/stores.test.ts`, `test/machines.ts` | `bun run test` |
| The nodes and the chat in happy-dom against the same | `test/views.test.tsx`, `test/render.ts` | `bun run test` |
| End to end in Chromium, desktop and phone | `e2e/chat.ts`, `e2e/hub.ts` | `bun run e2e` |

Every test drives `parrot serve`'s runtime with the fake provider: its directives (`[[text:…]]`, `[[command:ls]]`, `[[edit:a.ts]]`, `[[approve:make]]`, `[[ask:Which?|a|b]]`, `[[hold]]`) script what the agent does, with no model and no timers. A held turn ends when it is steered or interrupted. Every wait has a deadline.

The e2e builds Sparrow's reference hub from `deps/sparrow` (or takes `SPARROW`), serves Crow's page from `packages/web/dist` (run `bun run build` at the root first), registers `parrot serve --provider fake` as a node (only the fake agent, so the CLIs installed on the machine don't matter) and opens the page as a person. A failure leaves a screenshot in `e2e/out/`; `--shots` keeps one per step, and of the approval, the question and the start dialog before they are answered.

```sh
cd integrations/parrot && bun run typecheck && bun run test && bun run lint:tokens && bun run build && bun run e2e
```

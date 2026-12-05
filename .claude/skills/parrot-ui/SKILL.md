---
name: parrot-ui
description: "Use when building or changing Crow's Parrot integration (integrations/parrot): the coding agents of every machine with a parrot.agents facet, their sessions list, a project's agents, starting a session, and a session's chat with its composer settings, queue and steer, approvals and questions, drawn with @crow/kit and @crow/ui against @aiviarium/parrot-api. Covers how it is mounted, its stores, its navigation nodes, and how it is tested in happy-dom against real Parrot services and in Chromium against a hub."
---

# Parrot's UI

Parrot runs coding agents (Claude Code, Codex, pi, opencode, ACP agents) on the machines where the code is, and serves each machine's as one facet that implements `parrot.agents@1`. It has no UI: this integration, `@crow/parrot` in `integrations/parrot`, draws it. The `crow-kit` and `crow-ui` skills hold the design rules; this one adds what is Parrot's.

## How it is mounted

Many facets implement the interface, one per machine, each under its node's name (`host.web-1.parrot`, `lab/host.web-1.parrot`). So the integration names the interface's hash as `interface` in `dist/index.js` (written by `tools/bundle.ts`) and `packages/web/page/integrations.js` mounts it once, under `parrot.agents` as its namespace, while any facet implements it. It finds the facets itself with `host.implementationsOf(agentsHash)`.

A second module, the agents' setup (`src/setup/`, `dist/setup.js`), is mounted once for every `rookery.console` facet, beside the Rookery console and under its namespace: a host's Agents page is one of the console's host pages (`rookery.console.host.agents`). It builds the page from `@crow/rookery/console`. The two modules reach each other through the capabilities in `src/caps.ts`: the agents offer `START_SESSION`, the setup offers `OPEN_AGENTS` (opens a host's Agents page) and `MANAGES_HOST` (whether the person manages a host, read from its access level when asked). The console offers `PERSON_NAME` (`@crow/rookery/caps`).

The types and the client come from `@aiviarium/parrot-api` (the pinned Parrot release tarball). Inside version 1 the interface only grows: read unknown enum values as "unknown" and draw an unknown item kind as a generic step.

## Where things are

| File | What it is |
| --- | --- |
| `src/index.tsx`, `src/app.tsx` | The entry, and `registerAgents`: the nodes and the stores behind them |
| `src/hub.ts` | `Hub`, what the integration needs of the page (the machines, a client for each, changes), and errors as people read them |
| `src/sessions.ts` | `Directory`: every machine's sessions from `Sessions.watchList`, kept current |
| `src/accounts.ts` | Pure: whose account an agent runs on (`onAccount`, `ownerOf`, `accountOf`), and what its terms let unattended sessions do (`automationFor`, `automationTerms`, `chosenBy`) |
| `src/providers.ts` | `Providers`: each machine's agents from `Providers.list`, read when first asked for; `effortsFor`, `pick`, `can` |
| `src/conversation.ts` | `Conversation`: one session's items, turns and requests from `Sessions.watch`, resumed from the last `seq`; prompts with a delivery, the queue (`queued()` in `Session.queue`'s order, unqueue, edit, move, promote, resume), configure, answer |
| `src/follow.ts` | `Follow`: a watch started again a while after it ends, and at once when the hub changes |
| `src/host.ts` | `HostAccess`: what a machine's Rookery host offers beside the service, found from the schema (`host.<id>` and `host.<id>.vcs`): terminals (`Sessions.list`, `Terminals.run`, `Sessions.attach`) and version control (`rookery.vcs@1`). Absent where the machine has no host |
| `src/checkout.ts` | `Checkouts`: a checkout's branch and changed paths through the provider, read when first asked for and after a turn ends |
| `src/widgets.tsx`, `src/rate.ts` | The chat's widget area and its widgets (context, output rate, usage, checkout, queue). A new chat's layout has no queue widget, since the `Queue` panel is over the composer; Add offers it, and a saved layout that has it keeps it; `Rate` turns usage totals into tokens per second |
| `src/composer.ts` | What a prompt carries beyond text: `@` mentions read through the provider, attached files, `promptOf` |
| `src/views/terminal.tsx` | The terminal pane: the host terminal labelled with the session, joined live |
| `src/names.ts` | Ids and ref kinds; a session's ref carries its machine's facet in `params.facet` |
| `src/views/sessions.tsx` | Sessions as collection items: state, where they work, their menu (Rename, Stop, Remove) |
| `src/views/start.tsx` | The New session dialog: machine, folder, agent, model, effort, mode and a first message |
| `src/views/chat.tsx` | A session's chat: the transcript, following its end, the open requests, and the composer with the session's settings and what a message does while a turn runs |
| `src/views/queue.tsx` | `Queue`: the queued prompts over the composer, in the order they run |
| `src/views/requests.tsx` | What the agent asks: approvals as `ApprovalCard`, questions, text and sign-in |
| `src/views/transcript.tsx` | Items as Crow's chat parts: prompts as bubbles, steps as tool steps, changed files as `DiffFiles` |
| `src/markdown.tsx` | An agent's Markdown as React elements (never set as HTML; only web and mail links) |
| `src/style.ts` | The `pa-*` classes, on tokens only |
| `src/setup/app.tsx`, `src/setup/agents.tsx` | `registerSetup` and a host's Agents page: the agent CLIs the host's profile installs through the `parrot/agents` feature, with the status the host's Parrot service reports; adding and removing one saves the profile and applies it |
| `src/setup/signin.tsx` | Signing an agent in through `Providers.signIn`, one step at a time. A ready agent on a person's account says whose (`Provider.owner`); a sign-in over another person's account fails with `failed_precondition`, and the dialog, which only managers reach, then offers Sign in anyway (`replace: true`) |

## Navigation

- **Agents** (`parrot.agents.sessions`): every machine's sessions, an inline collection at the root, so the workbench gives it a view of its own on the activity bar. Its badge counts the sessions that wait for someone.
- **A project's Agents** (`parrot.agents.project.sessions`): a collection `for` Rookery's project kind (`rookery.console.space`) with `purpose: "browse"`, so it is part of a project's workbench. A session belongs to a project by its `project` label, the project's id.
- **Chat** (`parrot.agents.session.chat`): the one page `for` a session, `fill`.

The collections read the directory; `registerAgents` refreshes them when it changes, a project's for each project read.

## Starting a session

Both collections have `ops.create`, so the kit gives them New session. It sets the `starting` cell, and the collection's `layer` draws `StartDialog`. A list can be drawn twice at once (the side bar and an editor), so `Drawn` lets only the first layer drawn for the ask open the dialog. The dialog starts in what was picked last (kept per device in `localStorage` under `parrot.agents.start`, read and written in try/catch), else the folder the project's or the machine's sessions worked in, else the agent's defaults. Settings fit each other: a model that takes fewer efforts moves the effort to one it takes (`settingsFor`). Inside a project the session gets the `project` label; Start opens its chat with `ui.nav.open`.

Where the service reports an owner for an agent (`Provider.owner`, whoever signed in to the account it runs on), it is shown beside the agent: in the start dialog under Agent, in the chat's head beside the machine, and in the sessions list's Agent fact. It reads "your account" for the person's own principal (the `sparrow.hub.user` capability) and "Ada's account" otherwise, by the name the console's `PERSON_NAME` capability gives. The start dialog also has an Unattended switch: no one watches the session and it runs on an API key. On an agent that runs on an account the dialog warns with the provider's terms (`Provider.automation`) and does not start, unless the person is the account's owner and the terms are `accountWithConsent`: then it asks them to turn on Run it on my subscription, which sends `accountChosen`. A session says Unattended in its head, and where it runs on a chosen subscription, who chose it (`Session.accountChosenBy`; empty is the host's own call). The service's refusals (`permission_denied` for another person's account, `failed_precondition` and `resource_exhausted`) are shown as it wrote them, without a prefix. A person who manages the host (the console's `MANAGES_HOST` capability, asked only after a `permission_denied`) also gets Set up an API key, which opens the host's Agents page (`AgentsCtx.fixAccount`, used by `attempt` for toasts and by the start dialog). A session whose prompt waits for a free turn on the account (`Session.waiting`) says Waiting for a free turn over the queue and in its list status, keeps Stop, and takes only queued messages meanwhile.

## The chat's composer

- The session's model, effort and mode are one `ComposerOptions` in `tools`: a picker each where there is room, and on a phone one button (the model's name) that opens a sheet with all three, so the bar never outgrows 375px. The delivery choice in `toolsEnd` stays a compact menu button; a change is `Sessions.configure`. Without the agent's `liveModel`, `liveEffort` or `liveMode` feature the change applies when the CLI starts again, and a toast says so.
- While a turn runs, a choice in `toolsEnd` says what a message does: Steer (where the agent can), Queue, or Interrupt (where it can). Until the agent's features are read there is no choice and the service picks (`auto`).
- Queued messages are not in the conversation: they are the `Queue` over the composer, in the order of `Session.queue`. A row has a handle (drag, or the arrow keys; Move up and Move down on a phone), Edit (`Sessions.edit`, in place, Ctrl+Enter saves, Esc leaves; the prompt keeps its context, and one with files isn't edited, since a file can't be sent again), Send now (`Sessions.promote`, only where the agent has `steer`) and Take out of the queue (`Sessions.unqueue`). A queue that an interrupt, a stop, a restart or a failed start paused says Paused and has Resume (`Sessions.resume`). A session's `error` shows under the conversation.
- The agent's commands and skills fill the `/` menu: a prompt that starts with `/name` runs one.

## Beside the chat

- **Terminal.** Where the machine's Rookery host offers terminals, the chat head has Show terminal (a split on desktop, kept per device) and a phone gets a Chat / Terminal switch. The pane joins the running host terminal that carries the label `parrot.session=<session id>` (`TERMINAL_LABEL`), the newest; without one it offers a shell in the session's folder, labelled the same. A Parrot driving an agent in a terminal labels it so, and the pane shows it from the start.
- **Checkout.** The session's branch and its changed paths come from the host's `rookery.vcs@1` provider (`Checkouts`), not from the branch the session started on, and are read again when a turn ends. Offer only what the provider declares: a new branch at start needs `branches` and `workingCopy`; there is no worktree ability, so none is offered. The start dialog asks only about checkouts a session has worked in.
- **Widgets.** One board per chat (`createWidgetBoard`), area `parrot.agents.chat` with a side column and a bar over the composer; the column folds into the bar below `SIDE_MIN_WIDTH`. The widgets are contributed with `ui.widget`, fit only `parrot.agents.chat` and need `parrot.agents.session`, so dashboards never offer them and the chat never offers a dashboard's. They leave the view while they have nothing to say (`hideEmpty`). The layout is kept on the device and on the hub under `chat`.
- **Composer.** `/` runs the agent's commands and skills. `@` lists the checkout's files folder by folder through the provider and sends the picked file's text (or a folder's listing) as `context`; files attach by the Attach button, paste or drop where the agent lists `images` or `files`, and travel as `attachments`. Not wired: `$` skills (Parrot has no syntax for them beyond `/name`) and dictation (Crow has no `TranscriberProvider`).

## What the agent asks

Open requests sit at the end of the conversation, oldest first. An approval is an `ApprovalCard`: Allow is the choice that allows once, the quieter third button the one that allows for longer, Deny the denial, and any other choice a button under the card. Questions are a form: one option each, several where `multiple`, and a text field where `free`. Input and sign-in take text; a sign-in links to its page (web links only) and shows its code. A request kind the client doesn't know takes free text.

## Tests

| What | Where | Run |
| --- | --- | --- |
| Logic: the transcript's blocks and steps, names, states, links | `test/logic.test.ts` | `bun run test` |
| Logic: settings, deliveries, commands, approval buttons, answers | `test/start-logic.test.ts` | `bun run test` |
| The stores against real Parrot services on the fake provider, over Sparrow's in-memory binding | `test/stores.test.ts`, `test/machines.ts` | `bun run test` |
| The nodes and the chat in happy-dom against the same | `test/views.test.tsx`, `test/render.ts` | `bun run test` |
| The host side (terminal pane, checkout, widgets, files in a prompt, start on a branch) against a scripted host | `test/chat-host.test.tsx`, `test/host.test.ts`, `test/hosts.ts` | `bun run test` |
| End to end in Chromium, desktop and phone (the hub has no Rookery host, so no terminal) | `e2e/chat.ts`, `e2e/hub.ts` | `bun run e2e` |
| A host's Agents page in happy-dom, on the Rookery console's fake hub and test helpers | `test/setup.test.tsx` | `bun run test` |
| The Agents page end to end against Rookery's dev hub with the Parrot plugin and Parrot's service on a host (CI runs it in the rookery job, which builds that hub) | `e2e/setup.ts` | `bun run e2e:setup` |

Every test drives `parrot serve`'s runtime with the fake provider: its directives (`[[text:…]]`, `[[command:ls]]`, `[[edit:a.ts]]`, `[[approve:make]]`, `[[ask:Which?|a|b]]`, `[[hold]]`) script what the agent does, with no model and no timers. A held turn ends when it is steered or interrupted. Every wait has a deadline.

The e2e installs the reference hub of the pinned Sparrow release (or takes `SPARROW`), serves Crow's page from `packages/web/dist` (run `bun run build` at the root first), registers `parrot serve --provider fake` as a node (only the fake agent, so the CLIs installed on the machine don't matter) and opens the page as a person. A failure leaves a screenshot in `e2e/out/`; `--shots` keeps one per step, and of the approval, the question and the start dialog before they are answered.

```sh
cd integrations/parrot && bun run typecheck && bun run test && bun run lint:tokens && bun run build && bun run e2e
```

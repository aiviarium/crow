/// <reference lib="dom" />
// The UI playground (plans/design-system.md, "Playground"): a page per part with its states and props table, both
// themes, live token overrides, a phone-width frame, and both shells running on an in-memory hub. Served at
// /playground by the web client, and standalone by npm run playground.
//
// Routes are hashes: #/ (every part), #/part/<part name>, #/shell/immersive and #/shell/console. A hub module adds
// pages of its own by registering parts named <namespace>.playground.<page>@<major>; they are listed under Modules.

import { applyAppearance } from '@crow/kit/appearance.js';
import { For, Show, createMemo, createSignal, onCleanup, onSettled } from 'solid-js';
import { Dynamic, type JSX } from '@solidjs/web';
import { bindContextMenus, ensureOutlet, forcePhone, mount, root, watchPhone, Icon, Segmented, Slider, Table } from '@crow/kit';
import { ensureStyles } from '@crow/kit/common.js';
import { mountShell, type ShellMode } from '../hub-ui.js';
import { FAKE_CONTEXT, registerFakeHub } from './fake-hub.js';
import { PAGES, type Page } from './pages.js';
import { PART_PROPS, type PropDoc } from './props-data.js';

export { PAGES } from './pages.js';

/** A module's playground page: a part named <namespace>.playground.<page>@<major>. */
export const MODULE_PAGE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.playground\.[a-z0-9-]+@[1-9][0-9]*$/;

export interface Settings {
  theme: 'dark' | 'light';
  /** A CSS colour, or '' for the theme's own. */
  accent: string;
  /** Multiplies every radius token. */
  radius: number;
  /** Multiplies the control, input and row heights. */
  density: number;
}

export const DEFAULTS: Settings = { theme: 'dark', accent: '', radius: 1, density: 1 };

/** Applies settings to a document: its theme, and token overrides on its root (kit/appearance.ts). */
export function applySettings(s: Settings, doc: Document = document): void {
  applyAppearance(s, doc);
}

type Route = { kind: 'index' } | { kind: 'part'; name: string } | { kind: 'shell'; mode: ShellMode };

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  if (h.startsWith('part/')) {
    let name = h.slice(5);
    try {
      name = decodeURIComponent(name);
    } catch {}
    return { kind: 'part', name };
  }
  if (h === 'shell/immersive' || h === 'shell/console') return { kind: 'shell', mode: h.slice(6) as ShellMode };
  return { kind: 'index' };
}

/**
 * The part a page address names: a full part name, or a short one (`switch`, `field.boolean`, `switch@1`) for a
 * sparrow part. Undefined when nothing is registered under it.
 */
export function resolvePart(name: string): string | undefined {
  const known = (n: string) => n in PAGES || root.parts.has(n);
  if (known(name)) return name;
  const short = name.replace(/^sparrow\./, '');
  const full = `sparrow.${/@[0-9]+$/.test(short) ? short : `${short}@1`}`;
  return known(full) ? full : undefined;
}

const GROUPS: Page['group'][] = ['Basics', 'Controls', 'Fields', 'Data', 'Text', 'Widgets', 'Overlays', 'Navigation'];
const partHref = (name: string) => `#/part/${encodeURIComponent(name)}`;
const shortName = (name: string) => name.replace(/^sparrow\./, '').replace(/@\d+$/, '');

function PropsTable(p: { props: PropDoc[] }): JSX.Element {
  return (
    <Table
      rows={p.props}
      key={(r: PropDoc) => r.name}
      columns={[
        { key: 'name', title: 'Prop', render: (r: PropDoc) => <code class="pg-code pg-code--name">{r.name}{r.optional ? '?' : ''}</code> },
        { key: 'type', title: 'Type', render: (r: PropDoc) => <code class="pg-code pg-code--type">{r.type}</code> },
        { key: 'doc', title: 'About', render: (r: PropDoc) => r.doc },
      ]}
      empty={<p class="pg-muted">No props.</p>}
    />
  );
}

function NotFound(p: { name: string }): JSX.Element {
  const near = () => {
    const q = p.name.toLowerCase().replace(/^sparrow\./, '').replace(/@.*$/, '');
    const names = Object.keys(PAGES);
    const hits = names.filter((n) => q && n.includes(q));
    const head = q.split('.')[0]!;
    return (hits.length ? hits : names.filter((n) => head && n.includes(head))).slice(0, 8);
  };
  return (
    <article class="pg-page" data-page="not-found">
      <header class="pg-page__head">
        <h1>No such part</h1>
        <code class="pg-code">{p.name}</code>
      </header>
      <Show when={near().length}>
        <p class="pg-muted">Did you mean:</p>
        <ul class="pg-near">
          <For each={near()}>{(n) => <li><a href={partHref(n)}>{n}</a></li>}</For>
        </ul>
      </Show>
      <p>
        <a class="sp-btn" href="#/">All parts</a>
      </p>
    </article>
  );
}

function PartPage(p: { name: string }): JSX.Element {
  const page = () => PAGES[p.name as keyof typeof PAGES] as Page | undefined;
  const doc = () => PART_PROPS[p.name];
  return (
    <article class="pg-page" data-page={p.name}>
      <header class="pg-page__head">
        <h1>{shortName(p.name)}</h1>
        <code class="pg-code">{p.name}</code>
      </header>
      <Show
        when={page()}
        fallback={
          <section class="pg-demo">
            <div class="pg-demo__body">
              <Dynamic component={root.parts.component(p.name)} />
            </div>
          </section>
        }
      >
        {(pg) => (
          <>
            <p class="pg-lead">{pg().about}</p>
            <For each={pg().demos}>
              {(d) => (
                <section class="pg-demo">
                  <h2>{d.title}</h2>
                  <Show when={d.note}>
                    <p class="pg-muted">{d.note}</p>
                  </Show>
                  <div class="pg-demo__body">{d.render()}</div>
                </section>
              )}
            </For>
          </>
        )}
      </Show>
      <Show when={doc()}>
        {(d) => (
          <section class="pg-props">
            <h2>
              Props <code class="pg-code pg-code--type">{d().type}</code>
            </h2>
            <PropsTable props={d().props} />
          </section>
        )}
      </Show>
    </article>
  );
}

function Index(p: { modulePages: string[] }): JSX.Element {
  return (
    <article class="pg-page">
      <header class="pg-page__head">
        <h1>Sparrow UI</h1>
      </header>
      <section class="pg-demo">
        <h2>In context</h2>
        <div class="pg-row">
          <a class="sp-btn" href="#/shell/immersive">Immersive shell</a>
          <a class="sp-btn" href="#/shell/console">Console</a>
        </div>
      </section>
      <For each={GROUPS}>
        {(g) => (
          <section class="pg-demo">
            <h2>{g}</h2>
            <div class="pg-tiles">
              <For each={Object.entries(PAGES).filter(([, pg]) => pg.group === g)}>
                {([name, pg]) => (
                  <a class="pg-tile" href={partHref(name)}>
                    <b>{shortName(name)}</b>
                    <span>{pg.about}</span>
                  </a>
                )}
              </For>
            </div>
          </section>
        )}
      </For>
      <Show when={p.modulePages.length}>
        <section class="pg-demo">
          <h2>Modules</h2>
          <div class="pg-tiles">
            <For each={p.modulePages}>{(name) => <a class="pg-tile" href={partHref(name)}><b>{name}</b></a>}</For>
          </div>
        </section>
      </Show>
    </article>
  );
}

/** Both shells on the fake hub, filling the stage. */
function ShellStage(p: { mode: ShellMode }): JSX.Element {
  let el!: HTMLDivElement;
  onSettled(() => {
    registerFakeHub();
    const shell = mountShell(el, FAKE_CONTEXT, { mode: p.mode });
    return () => shell.dispose();
  });
  return (
    <div class="pg-shell">
      <div class="pg-shell__in" ref={el} />
    </div>
  );
}

function Playground(p: { frame: boolean }): JSX.Element {
  const [hash, setHash] = createSignal(location.hash);
  const [settings, setSettings] = createSignal<Settings>({ ...DEFAULTS });
  const [phoneFrame, setPhoneFrame] = createSignal(false);
  const [filter, setFilter] = createSignal('');
  const route = createMemo(() => parseRoute(hash()));
  const modulePages = createMemo(() => [...new Set(root.parts.list().map((l) => l.name).filter((n) => MODULE_PAGE.test(n)))].sort());
  let frame: HTMLIFrameElement | undefined;

  const send = () => frame?.contentWindow?.postMessage({ playground: settings() }, location.origin);
  const update = (patch: Partial<Settings>) => {
    const next = { ...settings(), ...patch };
    setSettings(next);
    applySettings(next);
    send();
  };
  const onHash = () => {
    setHash(location.hash);
    if (frame?.contentWindow && frame.contentWindow.location.hash !== location.hash) frame.contentWindow.location.hash = location.hash;
  };
  const onMessage = (e: MessageEvent) => {
    if (e.origin !== location.origin || !e.data?.playground) return;
    setSettings(e.data.playground as Settings);
    applySettings(e.data.playground as Settings);
  };
  window.addEventListener('hashchange', onHash);
  window.addEventListener('message', onMessage);
  onCleanup(() => {
    window.removeEventListener('hashchange', onHash);
    window.removeEventListener('message', onMessage);
  });
  applySettings(DEFAULTS);

  const accentValue = () => settings().accent || getComputedStyle(document.documentElement).getPropertyValue('--sp-accent').trim();
  const matches = (name: string) => !filter() || name.includes(filter().toLowerCase());
  const current = (href: string) => (hash() || '#/') === href;

  const content = () => {
    const r = route();
    if (r.kind === 'shell') return <ShellStage mode={r.mode} />;
    if (r.kind === 'part') {
      const name = resolvePart(r.name);
      return name ? <PartPage name={name} /> : <NotFound name={r.name} />;
    }
    return <Index modulePages={modulePages()} />;
  };

  if (p.frame) return <div class="pg pg--frame">{content()}</div>;

  return (
    <div class="pg">
      <nav class="pg-nav" aria-label="Parts">
        <a class="pg-nav__brand" href="#/">
          <Icon name="apps" />
          Playground
        </a>
        <input class="sp-input pg-nav__filter" type="search" placeholder="Filter parts" aria-label="Filter parts" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
        <div class="pg-nav__group">In context</div>
        <a class="pg-nav__item" href="#/shell/immersive" aria-current={current('#/shell/immersive') ? 'page' : undefined}>Immersive shell</a>
        <a class="pg-nav__item" href="#/shell/console" aria-current={current('#/shell/console') ? 'page' : undefined}>Console</a>
        <For each={GROUPS}>
          {(g) => (
            <>
              <div class="pg-nav__group">{g}</div>
              <For each={Object.entries(PAGES).filter(([name, pg]) => pg.group === g && matches(name))}>
                {([name]) => (
                  <a class="pg-nav__item" href={partHref(name)} aria-current={current(partHref(name)) ? 'page' : undefined}>
                    {shortName(name)}
                  </a>
                )}
              </For>
            </>
          )}
        </For>
        <Show when={modulePages().length}>
          <div class="pg-nav__group">Modules</div>
          <For each={modulePages().filter(matches)}>
            {(name) => (
              <a class="pg-nav__item" href={partHref(name)} aria-current={current(partHref(name)) ? 'page' : undefined}>
                {name.replace(/@\d+$/, '')}
              </a>
            )}
          </For>
        </Show>
      </nav>
      <div class="pg-main">
        <header class="pg-bar">
          <Segmented
            label="Theme"
            size="sm"
            value={settings().theme}
            onChange={(theme) => update({ theme: theme as 'dark' | 'light' })}
            options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]}
          />
          <label class="pg-knob">
            Accent
            <input type="color" value={accentValue()} onInput={(e) => update({ accent: e.currentTarget.value })} />
          </label>
          <span class="pg-knob" id="pg-radius-label">
            Radius
            <Slider labelledBy="pg-radius-label" showValue={false} min={0} max={2} step={0.25} value={settings().radius} onChange={(v) => update({ radius: v })} />
          </span>
          <span class="pg-knob" id="pg-density-label">
            Density
            <Slider labelledBy="pg-density-label" showValue={false} min={0.75} max={1.5} step={0.125} value={settings().density} onChange={(v) => update({ density: v })} />
          </span>
          <button type="button" class="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => update({ ...DEFAULTS, theme: settings().theme })}>Reset</button>
          <span class="pg-bar__gap" />
          <button type="button" class="sp-btn sp-btn--sm" aria-pressed={phoneFrame() ? 'true' : 'false'} onClick={() => setPhoneFrame(!phoneFrame())}>
            <Icon name="monitor" size="sm" />
            Phone frame
          </button>
        </header>
        <div class="pg-body">
          <main class={['pg-stage', { 'pg-stage--shell': route().kind === 'shell' }]}>{content()}</main>
          <Show when={phoneFrame()}>
            <div class="pg-phone">
              <iframe ref={frame} class="pg-phone__screen" title="Phone, 375 by 812" src={`${location.pathname}?frame${location.hash}`} onLoad={send} />
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}

/** Mounts the playground in an element; `?frame` in the URL draws only the page, as a phone, for the phone frame. */
export function mountPlayground(el: HTMLElement): () => void {
  ensureStyles();
  ensureOutlet();
  const frame = new URLSearchParams(location.search).has('frame');
  if (frame) forcePhone(true);
  watchPhone();
  // The playground is a shell: the browser's own context menu never shows, as in the console (docs/ui.md 3.4).
  const unbind = bindContextMenus();
  const unmount = mount(el, () => <Playground frame={frame} />);
  return () => {
    unmount();
    unbind();
  };
}

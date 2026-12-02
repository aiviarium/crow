/// <reference lib="dom" />
// The UI playground (plans/design-system.md, "Playground"): a page per part with its states and props table, both
// themes, live token overrides, a phone-width frame, and both shells running on an in-memory hub. Served at
// /playground by the web client, and standalone by npm run playground.
//
// Routes are hashes: #/ (every part), #/part/<part name>, #/shell/immersive and #/shell/console. A hub module adds
// pages of its own by registering parts named <namespace>.playground.<page>@<major>; they are listed under Modules.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyAppearance } from '@crow/kit/appearance.js';
import { bindContextMenus, ensureOutlet, forcePhone, mount, root, watchPhone, Icon, Segmented, Slider, Table } from '@crow/kit';
import { cx, ensureStyles } from '@crow/kit/common.js';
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

function PropsTable(p: { props: PropDoc[] }): ReactNode {
  return (
    <Table
      rows={p.props}
      rowKey={(r: PropDoc) => r.name}
      columns={[
        {
          key: 'name',
          title: 'Prop',
          render: (r: PropDoc) => (
            <code className="pg-code pg-code--name">
              {r.name}
              {r.optional ? '?' : ''}
            </code>
          ),
        },
        { key: 'type', title: 'Type', render: (r: PropDoc) => <code className="pg-code pg-code--type">{r.type}</code> },
        { key: 'doc', title: 'About', render: (r: PropDoc) => r.doc },
      ]}
      empty={<p className="pg-muted">No props.</p>}
    />
  );
}

function NotFound(p: { name: string }): ReactNode {
  const near = useMemo(() => {
    const q = p.name.toLowerCase().replace(/^sparrow\./, '').replace(/@.*$/, '');
    const names = Object.keys(PAGES);
    const hits = names.filter((n) => q && n.includes(q));
    const head = q.split('.')[0]!;
    return (hits.length ? hits : names.filter((n) => head && n.includes(head))).slice(0, 8);
  }, [p.name]);
  return (
    <article className="pg-page" data-page="not-found">
      <header className="pg-page__head">
        <h1>No such part</h1>
        <code className="pg-code">{p.name}</code>
      </header>
      {near.length ? (
        <>
          <p className="pg-muted">Did you mean:</p>
          <ul className="pg-near">
            {near.map((n) => (
              <li key={n}>
                <a href={partHref(n)}>{n}</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p>
        <a className="sp-btn" href="#/">
          All parts
        </a>
      </p>
    </article>
  );
}

function DemoBody({ render }: { render: () => ReactNode }): ReactNode {
  const Comp = render;
  return <Comp />;
}

function PartPage(p: { name: string }): ReactNode {
  const page = PAGES[p.name as keyof typeof PAGES] as Page | undefined;
  const doc = PART_PROPS[p.name];
  const CustomPart = page ? undefined : root.parts.component(p.name);
  return (
    <article className="pg-page" data-page={p.name}>
      <header className="pg-page__head">
        <h1>{shortName(p.name)}</h1>
        <code className="pg-code">{p.name}</code>
      </header>
      {page ? (
        <>
          <p className="pg-lead">{page.about}</p>
          {page.demos.map((d, i) => (
            <section key={`${p.name}:${i}`} className="pg-demo">
              <h2>{d.title}</h2>
              {d.note ? <p className="pg-muted">{d.note}</p> : null}
              <div className="pg-demo__body">
                <DemoBody key={`${p.name}:${i}`} render={d.render} />
              </div>
            </section>
          ))}
        </>
      ) : CustomPart ? (
        <section className="pg-demo">
          <div className="pg-demo__body">
            <CustomPart />
          </div>
        </section>
      ) : null}
      {doc ? (
        <section className="pg-props">
          <h2>
            Props <code className="pg-code pg-code--type">{doc.type}</code>
          </h2>
          <PropsTable props={doc.props} />
        </section>
      ) : null}
    </article>
  );
}

function Index(p: { modulePages: string[] }): ReactNode {
  return (
    <article className="pg-page">
      <header className="pg-page__head">
        <h1>Crow UI</h1>
      </header>
      <section className="pg-demo">
        <h2>In context</h2>
        <div className="pg-row">
          <a className="sp-btn" href="#/shell/immersive">
            Immersive shell
          </a>
          <a className="sp-btn" href="#/shell/console">
            Console
          </a>
        </div>
      </section>
      {GROUPS.map((g) => (
        <section key={g} className="pg-demo">
          <h2>{g}</h2>
          <div className="pg-tiles">
            {Object.entries(PAGES)
              .filter(([, pg]) => pg.group === g)
              .map(([name, pg]) => (
                <a key={name} className="pg-tile" href={partHref(name)}>
                  <b>{shortName(name)}</b>
                  <span>{pg.about}</span>
                </a>
              ))}
          </div>
        </section>
      ))}
      {p.modulePages.length ? (
        <section className="pg-demo">
          <h2>Modules</h2>
          <div className="pg-tiles">
            {p.modulePages.map((name) => (
              <a key={name} className="pg-tile" href={partHref(name)}>
                <b>{name}</b>
              </a>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}

/** Both shells on the fake hub, filling the stage. */
function ShellStage(p: { mode: ShellMode }): ReactNode {
  const elRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    registerFakeHub();
    const shell = mountShell(el, FAKE_CONTEXT, { mode: p.mode });
    return () => shell.dispose();
  }, [p.mode]);
  return (
    <div className="pg-shell">
      <div className="pg-shell__in" ref={elRef} />
    </div>
  );
}

function Playground(p: { frame: boolean }): ReactNode {
  const [hash, setHash] = useState(location.hash);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULTS });
  const [phoneFrame, setPhoneFrame] = useState(false);
  const [filter, setFilter] = useState('');
  const route = useMemo(() => parseRoute(hash), [hash]);
  const modulePages = useMemo(() => [...new Set(root.parts.list().map((l) => l.name).filter((n) => MODULE_PAGE.test(n)))].sort(), []);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  const send = () => frameRef.current?.contentWindow?.postMessage({ playground: settings }, location.origin);
  const update = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    applySettings(next);
    frameRef.current?.contentWindow?.postMessage({ playground: next }, location.origin);
  };

  useEffect(() => {
    const onHash = () => {
      setHash(location.hash);
      if (frameRef.current?.contentWindow && frameRef.current.contentWindow.location.hash !== location.hash) {
        frameRef.current.contentWindow.location.hash = location.hash;
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.data?.playground) return;
      setSettings(e.data.playground as Settings);
      applySettings(e.data.playground as Settings);
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('message', onMessage);
    applySettings(DEFAULTS);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const accentValue = settings.accent || getComputedStyle(document.documentElement).getPropertyValue('--sp-accent').trim();
  const matches = (name: string) => !filter || name.includes(filter.toLowerCase());
  const current = (href: string) => (hash || '#/') === href;

  const content = (() => {
    if (route.kind === 'shell') return <ShellStage mode={route.mode} />;
    if (route.kind === 'part') {
      const name = resolvePart(route.name);
      return name ? <PartPage key={name} name={name} /> : <NotFound name={route.name} />;
    }
    return <Index modulePages={modulePages} />;
  })();

  if (p.frame) return <div className="pg pg--frame">{content}</div>;

  return (
    <div className="pg">
      <nav className="pg-nav" aria-label="Parts">
        <a className="pg-nav__brand" href="#/">
          <Icon name="apps" />
          Playground
        </a>
        <input className="sp-input pg-nav__filter" type="search" placeholder="Filter parts" aria-label="Filter parts" value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
        <div className="pg-nav__group">In context</div>
        <a className="pg-nav__item" href="#/shell/immersive" aria-current={current('#/shell/immersive') ? 'page' : undefined}>
          Immersive shell
        </a>
        <a className="pg-nav__item" href="#/shell/console" aria-current={current('#/shell/console') ? 'page' : undefined}>
          Console
        </a>
        {GROUPS.map((g) => (
          <Fragment key={g}>
            <div className="pg-nav__group">{g}</div>
            {Object.entries(PAGES)
              .filter(([name, pg]) => pg.group === g && matches(name))
              .map(([name]) => (
                <a key={name} className="pg-nav__item" href={partHref(name)} aria-current={current(partHref(name)) ? 'page' : undefined}>
                  {shortName(name)}
                </a>
              ))}
          </Fragment>
        ))}
        {modulePages.length ? (
          <>
            <div className="pg-nav__group">Modules</div>
            {modulePages.filter(matches).map((name) => (
              <a key={name} className="pg-nav__item" href={partHref(name)} aria-current={current(partHref(name)) ? 'page' : undefined}>
                {name.replace(/@\d+$/, '')}
              </a>
            ))}
          </>
        ) : null}
      </nav>
      <div className="pg-main">
        <header className="pg-bar">
          <Segmented
            label="Theme"
            size="sm"
            value={settings.theme}
            onChange={(theme) => update({ theme: theme as 'dark' | 'light' })}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
          />
          <label className="pg-knob">
            Accent
            <input type="color" value={accentValue} onChange={(e) => update({ accent: e.currentTarget.value })} />
          </label>
          <span className="pg-knob" id="pg-radius-label">
            Radius
            <Slider labelledBy="pg-radius-label" showValue={false} min={0} max={2} step={0.25} value={settings.radius} onChange={(v) => update({ radius: v })} />
          </span>
          <span className="pg-knob" id="pg-density-label">
            Density
            <Slider labelledBy="pg-density-label" showValue={false} min={0.75} max={1.5} step={0.125} value={settings.density} onChange={(v) => update({ density: v })} />
          </span>
          <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => update({ ...DEFAULTS, theme: settings.theme })}>
            Reset
          </button>
          <span className="pg-bar__gap" />
          <button type="button" className="sp-btn sp-btn--sm" aria-pressed={phoneFrame ? 'true' : 'false'} onClick={() => setPhoneFrame(!phoneFrame)}>
            <Icon name="monitor" size="sm" />
            Phone frame
          </button>
        </header>
        <div className="pg-body">
          <main className={cx('pg-stage', { 'pg-stage--shell': route.kind === 'shell' })}>{content}</main>
          {phoneFrame ? (
            <div className="pg-phone">
              <iframe ref={frameRef} className="pg-phone__screen" title="Phone, 375 by 812" src={`${location.pathname}?frame${location.hash}`} onLoad={send} />
            </div>
          ) : null}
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

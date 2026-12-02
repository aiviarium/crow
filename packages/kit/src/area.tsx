/// <reference lib="dom" />
// The stage: what the location shows, the layers on its path, the side segment, an open panel and status items.

import { Component, createElement, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { cx } from './common.js';
import { Callout, Empty, Icon, IconButton, Outlet } from './kit.js';
import { refKey, type Ref, type Segment, type Shown } from './nav.js';
import { Collection } from './nav-parts.js';
import { Tabs } from './tabs.js';
import { root, useContributions, useNav, useRailEnd } from './root.js';

const nav = root.nav;
const c = root.contributions;

function labelOf(seg: Segment): string {
  if (!seg.ref) return c.nodes.get(seg.node)?.label ?? seg.node;
  return seg.ref.label ?? seg.ref.id;
}

class ErrorBoundary extends Component<{ what: string; resetKey?: unknown; children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidUpdate(prevProps: { resetKey?: unknown }) {
    if (this.state.error !== null && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  override render() {
    if (this.state.error !== null) {
      const err = this.state.error;
      return (
        <Callout
          tone="danger"
          title={`${this.props.what} failed`}
          actions={<IconButton icon="refresh" label="Try again" size="sm" onClick={() => this.setState({ error: null })} />}
        >
          {String(err instanceof Error ? err.message : err)}
        </Callout>
      );
    }
    return this.props.children;
  }
}

/** Draws something a module registered, so that its failure stays inside its own box. */
export function Guarded<P extends Record<string, any>>(props: { component: ComponentType<P>; props: P; what: string }): ReactNode {
  const C = props.component;
  return (
    <ErrorBoundary what={props.what} resetKey={C}>
      <C {...props.props} />
    </ErrorBoundary>
  );
}

/**
 * Draws what a location shows. The content and its target change together: it is drawn anew for a new key instead of
 * seeing its target change, so a page doesn't run against another thing while the stage switches.
 */
export function ShownView(props: { shown: Shown; collectionForm?: 'table' | 'tiles' | 'list' | 'board'; collectionQuery?: boolean; collectionOpen?: 'side' }): ReactNode {
  const s = props.shown;
  if (s.kind === 'page') {
    return <Guarded key={s.key} component={s.node.render as ComponentType<{ target?: Ref }>} props={{ target: s.target }} what={s.node.label} />;
  }
  if (s.kind === 'collection') {
    return s.node.page ? (
      <Guarded key={s.key} component={s.node.page} props={{ collection: s.state, target: s.target }} what={s.node.label} />
    ) : (
      <Collection
        key={s.key}
        state={s.state}
        form={s.node.layout ?? props.collectionForm ?? 'list'}
        label={s.node.label}
        query={props.collectionQuery}
        {...(props.collectionOpen ? { openAs: props.collectionOpen } : {})}
      />
    );
  }
  return <Empty key={s.key} icon="file" title="Nothing can show this" />;
}

/** The thing beside the collection it was opened from: its pages as tabs, a way to open it whole, and Close. */
function SideView(props: { side: Segment }): ReactNode {
  const side = props.side;
  const pages = nav.sidePages();
  const label = labelOf(side);
  return (
    <aside className={cx('sp-area__side', { 'sp-area__side--thing': !!side.ref })} aria-label={label}>
      <div className="sp-area__side-head">
        <span className="sp-area__side-title">{label}</span>
        {side.ref && <IconButton icon="expand" label="Open whole" size="sm" onClick={() => nav.expandSide()} />}
        <IconButton icon="x" label="Close" size="sm" shortcut="escape" onClick={() => nav.closeSide()} />
      </div>
      {pages.length > 0 && <Tabs tabs={pages} label={`${label} pages`} value={nav.sidePage()} onChange={(id) => nav.setSidePage(id)} />}
      <ShownView shown={nav.shownAt([side], 0)} />
    </aside>
  );
}

/** The layers of what is on the path: the dialogs their actions and menus open. */
export function Layers(): ReactNode {
  useNav();
  return nav.layers().map((l) => <Guarded key={`${l.id}\u0000${refKey(l.target)}`} component={l.layer} props={{ target: l.target }} what="its dialogs" />);
}

/**
 * The current location's content, the side segment, an open panel and the status items. `collectionForm` is how a
 * collection lays out when it doesn't say; `collectionOpen: "side"` opens its items beside it. `home` is drawn while
 * nothing is open.
 */
export function Stage(props: { collectionForm?: 'table' | 'tiles' | 'list' | 'board'; collectionOpen?: 'side'; home?: () => ReactNode }): ReactNode {
  useNav();
  useContributions();
  const panelId = nav.panel();
  const panel = panelId ? c.panels.get(panelId) : undefined;
  const status = c.status.list();
  const side = nav.side();
  const stack = nav.location().stack;
  const leftStatus = status.filter((s) => s.align !== 'end');
  const rightStatus = status.filter((s) => s.align === 'end');

  return (
    <div className="sp-area">
      <div className="sp-area__row">
        <div className="sp-area__main">
          {stack.length > 0 ? (
            <ShownView shown={nav.shown()} collectionForm={props.collectionForm} {...(props.collectionOpen ? { collectionOpen: props.collectionOpen } : {})} />
          ) : props.home ? (
            props.home()
          ) : (
            <Empty title="Nothing is open" />
          )}
          <Layers />
        </div>
        {side && <SideView side={side} />}
        {panel && panel.side !== 'bottom' && (
          <aside className="sp-area__side" aria-label={panel.label}>
            <div className="sp-area__side-head">
              <span className="sp-area__side-title">{panel.label}</span>
              <IconButton icon="x" label="Close" size="sm" onClick={() => nav.closePanel()} />
            </div>
            <Guarded component={panel.render} props={{ target: nav.panelTarget() }} what={panel.label} />
          </aside>
        )}
      </div>
      {panel && panel.side === 'bottom' && (
        <section className="sp-area__bottom" aria-label={panel.label}>
          <div className="sp-area__side-head">
            <span className="sp-area__side-title">{panel.label}</span>
            <IconButton icon="x" label="Close" size="sm" onClick={() => nav.closePanel()} />
          </div>
          <Guarded component={panel.render} props={{ target: nav.panelTarget() }} what={panel.label} />
        </section>
      )}
      {status.length > 0 && (
        <footer className="sp-area__status">
          {leftStatus.map((s) => {
            const C = s.render;
            return <C key={s.id} />;
          })}
          <span className="sp-area__spacer" />
          {rightStatus.map((s) => {
            const C = s.render;
            return <C key={s.id} />;
          })}
        </footer>
      )}
    </div>
  );
}

/** Mounts a React view inside .sp-ui; returns the unmount. */
export function mount(el: HTMLElement, view: ReactNode | (() => ReactNode)): () => void {
  el.classList.add('sp-ui');
  const root_ = createRoot(el);
  const View = typeof view === 'function' ? (view as () => ReactNode) : () => view;
  root_.render(createElement(View));
  return () => root_.unmount();
}

/** Mounts the overlay outlet (toasts, confirm and prompt) at the end of the body, once per page. */
let outletDispose: (() => void) | undefined;
export function ensureOutlet(doc: Document = document): () => void {
  if (outletDispose) return outletDispose;
  const host = doc.createElement('div');
  host.dataset.sparrowOutlet = '';
  doc.body.appendChild(host);
  const dispose = mount(host, () => <Outlet />);
  outletDispose = () => {
    dispose();
    host.remove();
    outletDispose = undefined;
  };
  return outletDispose;
}

/**
 * A view's own controls, as tiles on the immersive renderer's rail at the end of the stage; the rail holds nothing
 * else and is gone when no view fills it. Draws nothing where there is no such rail (the console): a view gives the
 * console its controls itself.
 */
export function ViewRail(props: { children?: ReactNode }): ReactNode {
  const el = useRailEnd();
  return el ? createPortal(props.children, el) : null;
}

/** An icon tile on a rail: the label names it on hover and focus, and to screen readers. */
export function RailButton(props: { icon: string; label: string; onClick?: () => void; disabled?: boolean; danger?: boolean; pressed?: boolean }): ReactNode {
  return (
    <button
      type="button"
      className={cx('sp-imm-tab', { 'sp-imm-tab--danger': !!props.danger })}
      data-nav=""
      aria-label={props.label}
      data-tip={props.label}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? 'true' : 'false'}
      disabled={props.disabled}
      onClick={() => props.onClick?.()}
    >
      <Icon name={props.icon} />
    </button>
  );
}

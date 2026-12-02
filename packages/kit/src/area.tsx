/// <reference lib="dom" />
// The stage (docs/ui.md 5): what the location shows (a page with its target, or a collection's page), the layers of
// everything on the path, the side segment and an open panel next to it, and status items under it. The shell around
// it draws the navigation, the trail and the history.

import { Errored, For, Show, createMemo, type Component } from 'solid-js';
import { Dynamic, Portal, render, type JSX } from '@solidjs/web';
import { Callout, Empty, Icon, IconButton, Outlet } from './kit.js';
import type { Ref, Segment, Shown } from './nav.js';
import { Collection } from './nav-parts.js';
import { root } from './root.js';

const nav = root.nav;
const c = root.contributions;

function labelOf(seg: Segment): string {
  if (!seg.ref) return c.nodes.get(seg.node)?.label ?? seg.node;
  return seg.ref.label ?? seg.ref.id;
}

/** Draws something a module registered, so that its failure stays inside its own box. */
export function Guarded<P extends Record<string, any>>(props: { component: Component<P>; props: P; what: string }): JSX.Element {
  return (
    <Errored
      fallback={(err, reset) => (
        <Callout tone="danger" title={`${props.what} failed`} actions={<IconButton icon="refresh" label="Try again" size="sm" onClick={reset} />}>
          {String(err() instanceof Error ? (err() as Error).message : err())}
        </Callout>
      )}
    >
      <Dynamic component={props.component} {...props.props} />
    </Errored>
  );
}

/**
 * Draws what a location shows. The content and its target change together: it is drawn anew for a new key instead of
 * seeing its target change, so a page never runs against another thing while the stage switches.
 */
export function ShownView(props: { shown: Shown; collectionForm?: 'table' | 'tiles' | 'list' | 'board' }): JSX.Element {
  let last: Shown | undefined;
  const shown = createMemo(() => {
    const s = props.shown;
    if (last?.key !== s.key || last.kind !== s.kind || (s.kind !== 'empty' && last.kind !== 'empty' && last.node !== s.node)) last = s;
    return last;
  });
  return (
    <Show when={shown()} keyed>
      {(s) =>
        s.kind === 'page' ? (
          <Guarded component={s.node.render as Component<{ target?: Ref }>} props={{ target: s.target }} what={s.node.label} />
        ) : s.kind === 'collection' ? (
          s.node.page ? (
            <Guarded component={s.node.page} props={{ collection: s.state, target: s.target }} what={s.node.label} />
          ) : (
            <Collection state={s.state} form={s.node.layout ?? props.collectionForm ?? 'list'} label={s.node.label} />
          )
        ) : (
          <Empty icon="file" title="Nothing can show this" />
        )
      }
    </Show>
  );
}

/** The layers of what is on the path: the dialogs their actions and menus open. */
export function Layers(): JSX.Element {
  return <For each={nav.layers()}>{(l) => <Guarded component={l.layer} props={{}} what="its dialogs" />}</For>;
}

/**
 * The current location's content, the side segment, an open panel and the status items. `collectionForm` is how a
 * collection shown is laid out, when the collection does not say: the console's tables, the immersive tiles.
 */
/** The shown node with its panels. `home` is drawn while nothing is open (default: an empty state). */
export function Stage(props: { collectionForm?: 'table' | 'tiles' | 'list' | 'board'; home?: () => JSX.Element }): JSX.Element {
  const panel = createMemo(() => {
    const id = nav.panel();
    return id ? c.panels.get(id) : undefined;
  });
  const status = () => c.status.list();
  return (
    <div class="sp-area">
      <div class="sp-area__row">
        <div class="sp-area__main">
          <Show when={nav.location().stack.length > 0} fallback={props.home ? props.home() : <Empty title="Nothing is open" />}>
            <ShownView shown={nav.shown()} collectionForm={props.collectionForm} />
          </Show>
          <Layers />
        </div>
        <Show when={nav.side()}>
          {(side) => (
            <aside class="sp-area__side" aria-label={labelOf(side())}>
              <div class="sp-area__side-head">
                <span class="sp-area__side-title">{labelOf(side())}</span>
                <IconButton icon="x" label="Close" size="sm" onClick={() => nav.closeSide()} />
              </div>
              <ShownView shown={nav.shownAt([side()], 0)} />
            </aside>
          )}
        </Show>
        <Show when={panel()?.side !== 'bottom' ? panel() : undefined}>
          {(p) => (
            <aside class="sp-area__side" aria-label={p().label}>
              <div class="sp-area__side-head">
                <span class="sp-area__side-title">{p().label}</span>
                <IconButton icon="x" label="Close" size="sm" onClick={() => nav.closePanel()} />
              </div>
              <Guarded component={p().render} props={{ target: nav.panelTarget() }} what={p().label} />
            </aside>
          )}
        </Show>
      </div>
      <Show when={panel()?.side === 'bottom' ? panel() : undefined}>
        {(p) => (
          <section class="sp-area__bottom" aria-label={p().label}>
            <div class="sp-area__side-head">
              <span class="sp-area__side-title">{p().label}</span>
              <IconButton icon="x" label="Close" size="sm" onClick={() => nav.closePanel()} />
            </div>
            <Guarded component={p().render} props={{ target: nav.panelTarget() }} what={p().label} />
          </section>
        )}
      </Show>
      <Show when={status().length > 0}>
        <footer class="sp-area__status">
          <For each={status().filter((s) => s.align !== 'end')}>{(s) => <Dynamic component={s.render} />}</For>
          <span class="sp-area__spacer" />
          <For each={status().filter((s) => s.align === 'end')}>{(s) => <Dynamic component={s.render} />}</For>
        </footer>
      </Show>
    </div>
  );
}

/** Mounts a Solid tree inside .sp-ui; returns the unmount. */
export function mount(el: HTMLElement, view: () => JSX.Element): () => void {
  el.classList.add('sp-ui');
  return render(view, el);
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
export function ViewRail(props: { children?: JSX.Element }): JSX.Element {
  return (
    <Show when={root.railEnd.get()} keyed>
      {(el) => <Portal mount={el}>{props.children}</Portal>}
    </Show>
  );
}

/** An icon tile on a rail: the label names it on hover and focus, and to screen readers. */
export function RailButton(props: { icon: string; label: string; onClick?: () => void; disabled?: boolean; danger?: boolean; pressed?: boolean }): JSX.Element {
  return (
    <button
      type="button"
      class={['sp-imm-tab', { 'sp-imm-tab--danger': !!props.danger }]}
      data-nav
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

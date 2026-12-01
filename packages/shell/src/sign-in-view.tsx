/// <reference lib="dom" />
// The sign-in flow's drawing: each step of sign-in.ts as a page of a full-window flow (sparrow.flow@1). The steps
// and what the buttons do live in createSignInFlow; this only draws the step it is given.

import { For, Match, Show, Switch, createSignal, onSettled } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { BRAND } from '@crow/kit/common.js';
import { Badge, Button, Flow, Icon, IconButton, PasswordInput, Spinner, TextField } from '@crow/kit';
import { showDialog } from './settings-screens.js';
import type { HubContext } from './hub-ui.js';
import { forgetHub, hubProfiles, openConnectDialog } from './hub-ui.js';
import { createSignInFlow, hostOf, type Friendly, type SignInFlow, type SignInOptions, type Step, type Target } from './sign-in.js';

let closeOpen: (() => void) | undefined;

/** Opens the flow over the whole window. Returns a function that closes it. */
export function openSignInView(ctx: HubContext, opts: SignInOptions): () => void {
  closeOpen?.();
  let flow!: SignInFlow;
  void showDialog<void>((done) => {
    const [open, setOpen] = createSignal(true);
    const [step, setStep] = createSignal<Step>({ kind: 'address' });
    const leave = () => {
      if (!open()) return;
      setOpen(false);
      if (closeOpen === flow.close) closeOpen = undefined;
      done();
    };
    flow = createSignInFlow(ctx.connections!, opts, { onStep: setStep, onClose: leave });
    closeOpen = flow.close;
    queueMicrotask(() => flow.start());
    return <SignIn ctx={ctx} opts={opts} flow={flow} step={step()} open={open()} />;
  });
  return () => flow.close();
}

function HubTile(p: { target: { name: string; host: string } }): JSX.Element {
  return (
    <div class="sp-immersive__hub">
      <span class="sp-immersive__avatar" aria-hidden="true">
        {p.target.name.trim().charAt(0).toUpperCase() || '?'}
      </span>
      <span class="sp-immersive__hub-text">
        <span class="sp-immersive__hub-name">{p.target.name}</span>
        <Show when={p.target.host && p.target.host !== p.target.name}>
          <span class="sp-immersive__hub-host">{p.target.host}</span>
        </Show>
      </span>
    </div>
  );
}

function Details(p: { error: Friendly }): JSX.Element {
  return (
    <Show when={p.error.detail && p.error.detail !== p.error.title}>
      <details class="sp-immersive__details">
        <summary>Show details</summary>
        <pre>{p.error.detail}</pre>
      </details>
    </Show>
  );
}

/** Focuses the step's field, else its main button, when the step shows. */
function Focus(p: { children: JSX.Element }): JSX.Element {
  let el!: HTMLDivElement;
  onSettled(() => queueMicrotask(() => (el.querySelector<HTMLElement>('input') ?? el.querySelector<HTMLElement>('.sp-btn--primary') ?? el.querySelector<HTMLElement>('button'))?.focus()));
  return (
    <div class="sp-immersive__card" ref={el}>
      {p.children}
    </div>
  );
}

function Address(p: { ctx: HubContext; flow: SignInFlow; step: Extract<Step, { kind: 'address' }> }): JSX.Element {
  const [value, setValue] = createSignal(p.step.value ?? '');
  const [ver, bump] = createSignal(0);
  const recent = () => (ver(), hubProfiles(p.ctx.connections!.profiles));
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (value().trim()) p.flow.begin(value());
  };
  return (
    <Focus>
      <img class="sp-immersive__mark" src={BRAND.icon} alt="" />
      <form class="sp-immersive__form" onSubmit={submit} novalidate>
        <TextField value={value()} onChange={setValue} label="Invite link or address" placeholder="Invite link or address, e.g. hub.example.com" invalid={!!p.step.error} autoComplete="off" />
        <Show when={p.step.error}>
          {(err) => (
            <div class="sp-immersive__error" role="alert">
              <strong>{err().title}</strong> {err().text}
            </div>
          )}
        </Show>
        <Button variant="primary" type="submit">
          Continue
        </Button>
      </form>
      <Show when={recent().length}>
        <div class="sp-immersive__recent">
          <div class="sp-immersive__label">Recent</div>
          <For each={recent()}>
            {(h) => (
              <div class="sp-immersive__recent-row">
                <button type="button" class="sp-immersive__recent-item" onClick={() => p.flow.openSaved(h)}>
                  <span class="sp-immersive__avatar sp-immersive__avatar--sm" aria-hidden="true">
                    {(h.name || '?').charAt(0).toUpperCase()}
                  </span>
                  <span class="sp-immersive__hub-text">
                    <span class="sp-immersive__hub-name">{h.name}</span>
                    <span class="sp-immersive__hub-host">
                      {hostOf(h.baseUrl ?? h.peer?.url ?? '')}
                      {h.signedIn === false ? ' · signed out' : ''}
                    </span>
                  </span>
                </button>
                <span class="sp-immersive__forget">
                  <IconButton icon="x" size="sm" label={`Forget ${h.name}`} onClick={() => void forgetHub(p.ctx, h).then((ok) => ok && bump((n) => n + 1))} />
                </span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </Focus>
  );
}

function Key(p: { flow: SignInFlow; step: Extract<Step, { kind: 'key' }> }): JSX.Element {
  const [key, setKey] = createSignal('');
  return (
    <Focus>
      <HubTile target={p.step.target} />
      <form
        class="sp-immersive__form"
        novalidate
        onSubmit={(e) => {
          e.preventDefault();
          p.flow.useKey(p.step.target, key().trim());
        }}
      >
        <PasswordInput value={key()} onChange={setKey} label="Access key" placeholder="Access key" invalid={!!p.step.error} />
        <Show when={p.step.error}>
          {(e) => (
            <div class="sp-immersive__error" role="alert">
              {e()}
            </div>
          )}
        </Show>
        <Button variant="primary" type="submit">
          Continue
        </Button>
      </form>
      <button type="button" class="sp-link" onClick={() => p.flow.withoutKey(p.step.target)}>
        Continue without a key
      </button>
    </Focus>
  );
}

/** What each step says at its top. */
function words(step: Step, opts: SignInOptions): { heading: string; text?: string } {
  const expired = (t: Target) => opts.reason === 'expired' && t.url === opts.hub?.url;
  switch (step.kind) {
    case 'address':
      return { heading: 'Connect to your workspace' };
    case 'busy':
      return { heading: step.title, text: step.text };
    case 'signin':
      return expired(step.target)
        ? { heading: 'Your session has ended' }
        : { heading: `Sign in to ${step.target.name}` };
    case 'trust':
      return { heading: `Trust apps from ${step.publisher}?`, text: 'For this hub only' };
    case 'key':
      return { heading: 'Enter your access key' };
    case 'waiting':
      return { heading: 'Finish signing in in your browser', text: 'Sparrow continues when you’re done' };
    case 'route':
      return { heading: 'How should Sparrow connect?' };
    case 'link':
      return { heading: 'Link this hub to your computer?' };
    case 'done':
      return { heading: 'You’re connected', text: `${step.name} is ready.` };
    case 'error':
      return { heading: step.error.title, text: step.error.text };
  }
}

const BACK: ReadonlySet<Step['kind']> = new Set(['signin', 'key', 'trust', 'route', 'link']);

function SignIn(p: { ctx: HubContext; opts: SignInOptions; flow: SignInFlow; step: Step; open: boolean }): JSX.Element {
  const conn = p.ctx.connections!;
  const w = () => words(p.step, p.opts);
  const canBack = () => BACK.has(p.step.kind) || (p.step.kind === 'error' && !!p.step.back);
  const footer = () => (
    <Show when={p.step.kind === 'address'}>
      <Show when={!p.opts.required}>
        <button type="button" class="sp-link" onClick={() => p.flow.close()}>
          Skip for now
        </button>
      </Show>
      <button
        type="button"
        class="sp-link"
        onClick={() => {
          p.flow.close();
          openConnectDialog(p.ctx);
        }}
      >
        <Icon name="sliders" size="sm" />
        Advanced setup
      </button>
    </Show>
  );
  return (
    <Flow
      open={p.open}
      onClose={() => p.flow.close()}
      required={p.opts.required}
      closeLabel="Close"
      title={<img class="sp-immersive__brand" src={BRAND.lockup} alt="Sparrow" />}
      heading={w().heading}
      description={w().text}
      size="sm"
      onBack={canBack() ? () => p.flow.back() : undefined}
      footer={footer()}
    >
      <div class="sp-signin" data-step={p.step.kind} aria-live="polite">
        <Switch>
          <Match when={p.step.kind === 'address' && p.step} keyed>
            {(s) => <Address ctx={p.ctx} flow={p.flow} step={s} />}
          </Match>
          <Match when={p.step.kind === 'busy'}>
            <div class="sp-immersive__card">
              <Spinner label={w().heading} />
            </div>
          </Match>
          <Match when={p.step.kind === 'signin' && p.step} keyed>
            {(s) => (
              <Focus>
                <HubTile target={s.target} />
                <div class="sp-immersive__actions">
                  <Button variant="primary" icon="external" onClick={() => p.flow.signIn(s.target, 'system')}>
                    Continue in browser
                  </Button>
                  <button type="button" class="sp-link" onClick={() => p.flow.signIn(s.target, 'local')}>
                    Sign in inside Sparrow instead
                  </button>
                  <Show when={s.keyAllowed}>
                    <button type="button" class="sp-link" onClick={() => p.flow.askKey(s.target)}>
                      I have an access key
                    </button>
                  </Show>
                </div>
                <p class="sp-immersive__fine">Signing in with {hostOf(s.issuer)}</p>
              </Focus>
            )}
          </Match>
          <Match when={p.step.kind === 'trust' && p.step} keyed>
            {(s) => (
              <Focus>
                <HubTile target={s.target} />
                <div class="sp-immersive__trust">
                  <div class="sp-immersive__label">Publisher</div>
                  <div class="sp-immersive__hub-name">{s.publisher}</div>
                  <div class="sp-immersive__label">Key fingerprint</div>
                  <code class="sp-immersive__fingerprint" data-fingerprint>{s.fingerprint}</code>
                </div>
                <div class="sp-immersive__actions">
                  <Button variant="primary" icon="shield" onClick={() => p.flow.trust(s, true)}>
                    Trust and continue
                  </Button>
                  <button type="button" class="sp-link" onClick={() => p.flow.trust(s, false)}>
                    Continue without its apps
                  </button>
                </div>
              </Focus>
            )}
          </Match>
          <Match when={p.step.kind === 'key' && p.step} keyed>
            {(s) => <Key flow={p.flow} step={s} />}
          </Match>
          <Match when={p.step.kind === 'waiting' && p.step} keyed>
            {(s) => (
              <Focus>
                <div class="sp-immersive__pulse">
                  <img src={BRAND.icon} alt="" />
                </div>
                <div class="sp-immersive__actions">
                  <Show when={conn.reopenSignIn}>
                    <Button icon="external" onClick={() => void conn.reopenSignIn?.()}>
                      Open the sign-in page again
                    </Button>
                  </Show>
                  <button type="button" class="sp-link" onClick={() => p.flow.cancelWaiting(s.target)}>
                    Cancel
                  </button>
                </div>
              </Focus>
            )}
          </Match>
          <Match when={p.step.kind === 'route' && p.step} keyed>
            {(s) => (
              <Focus>
                <HubTile target={s.target} />
                <div class="sp-immersive__choices">
                  <button type="button" class="sp-immersive__choice" onClick={() => p.flow.link(s.target)}>
                    <span class="sp-immersive__choice-title">
                      Through this computer <Badge tone="info">Recommended</Badge>
                    </span>
                    <span class="sp-immersive__choice-text">Next to your local apps, and offline</span>
                  </button>
                  <button type="button" class="sp-immersive__choice" onClick={() => p.flow.connect(s.target, s.viaKey)}>
                    <span class="sp-immersive__choice-title">Directly</span>
                    <span class="sp-immersive__choice-text">This window only</span>
                  </button>
                </div>
              </Focus>
            )}
          </Match>
          <Match when={p.step.kind === 'link' && p.step} keyed>
            {(s) => (
              <Focus>
                <HubTile target={s.target} />
                <div class="sp-immersive__actions">
                  <Button variant="primary" onClick={() => p.flow.link(s.target)}>
                    Link hub
                  </Button>
                </div>
              </Focus>
            )}
          </Match>
          <Match when={p.step.kind === 'done'}>
            <div class="sp-immersive__card">
              <div class="sp-immersive__check">
                <Icon name="check" />
              </div>
            </div>
          </Match>
          <Match when={p.step.kind === 'error' && p.step} keyed>
            {(s) => (
              <Focus>
                <div class="sp-immersive__alert">
                  <Icon name="alert" />
                </div>
                <div class="sp-immersive__actions">
                  <Button variant="primary" onClick={() => s.retry()}>
                    Try again
                  </Button>
                </div>
                <Details error={s.error} />
              </Focus>
            )}
          </Match>
        </Switch>
      </div>
    </Flow>
  );
}

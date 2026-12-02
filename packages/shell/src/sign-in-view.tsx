/// <reference lib="dom" />
// The sign-in flow's drawing: each step of sign-in.ts as a page of a full-window flow (sparrow.flow@1). The steps
// and what the buttons do live in createSignInFlow; this only draws the step it is given.

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
  let closedBeforeMount = false;
  let flow: SignInFlow | undefined;
  const close = () => {
    closedBeforeMount = true;
    flow?.close();
  };
  closeOpen = close;
  void showDialog<void>((done) => {
    const [open, setOpen] = useState(!closedBeforeMount);
    const [step, setStep] = useState<Step>({ kind: 'address' });
    const closedRef = useRef(closedBeforeMount);
    const leave = useCallback(() => {
      if (closedRef.current) return;
      closedRef.current = true;
      setOpen(false);
      if (closeOpen === close) closeOpen = undefined;
      done();
    }, [done]);
    const flowRef = useRef<SignInFlow | null>(null);
    if (!flowRef.current) {
      flowRef.current = createSignInFlow(ctx.connections!, opts, { onStep: setStep, onClose: leave });
    }
    flow = flowRef.current;
    useEffect(() => {
      if (closedBeforeMount) {
        done();
        return;
      }
      flowRef.current!.start();
    }, [done]);
    return <SignIn ctx={ctx} opts={opts} flow={flow} step={step} open={open} />;
  });
  return close;
}

function HubTile(p: { target: { name: string; host: string } }): ReactNode {
  return (
    <div className="sp-immersive__hub">
      <span className="sp-immersive__avatar" aria-hidden="true">
        {p.target.name.trim().charAt(0).toUpperCase() || '?'}
      </span>
      <span className="sp-immersive__hub-text">
        <span className="sp-immersive__hub-name">{p.target.name}</span>
        {p.target.host && p.target.host !== p.target.name ? <span className="sp-immersive__hub-host">{p.target.host}</span> : null}
      </span>
    </div>
  );
}

function Details(p: { error: Friendly }): ReactNode {
  if (!p.error.detail || p.error.detail === p.error.title) return null;
  return (
    <details className="sp-immersive__details">
      <summary>Show details</summary>
      <pre>{p.error.detail}</pre>
    </details>
  );
}

/** Focuses the step's field, else its main button, when the step shows. */
function Focus(p: { children: ReactNode }): ReactNode {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const el = ref.current;
      if (!el) return;
      (el.querySelector<HTMLElement>('input') ?? el.querySelector<HTMLElement>('.sp-btn--primary') ?? el.querySelector<HTMLElement>('button'))?.focus();
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <div className="sp-immersive__card" ref={ref}>
      {p.children}
    </div>
  );
}

function Address(p: { ctx: HubContext; flow: SignInFlow; step: Extract<Step, { kind: 'address' }> }): ReactNode {
  const [value, setValue] = useState(p.step.value ?? '');
  const [, bump] = useState(0);
  useEffect(() => {
    setValue(p.step.value ?? '');
  }, [p.step]);
  const recent = hubProfiles(p.ctx.connections!.profiles);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) p.flow.begin(value);
  };
  return (
    <Focus>
      <img className="sp-immersive__mark" src={BRAND.icon} alt="" />
      <form className="sp-immersive__form" onSubmit={submit} noValidate>
        <TextField value={value} onChange={setValue} label="Invite link or address" placeholder="Invite link or address, e.g. hub.example.com" invalid={!!p.step.error} autoComplete="off" />
        {p.step.error ? (
          <div className="sp-immersive__error" role="alert">
            <strong>{p.step.error.title}</strong> {p.step.error.text}
          </div>
        ) : null}
        <Button variant="primary" type="submit">
          Continue
        </Button>
      </form>
      {recent.length ? (
        <div className="sp-immersive__recent">
          <div className="sp-immersive__label">Recent</div>
          {recent.map((h) => (
            <div key={h.id} className="sp-immersive__recent-row">
              <button type="button" className="sp-immersive__recent-item" onClick={() => p.flow.openSaved(h)}>
                <span className="sp-immersive__avatar sp-immersive__avatar--sm" aria-hidden="true">
                  {(h.name || '?').charAt(0).toUpperCase()}
                </span>
                <span className="sp-immersive__hub-text">
                  <span className="sp-immersive__hub-name">{h.name}</span>
                  <span className="sp-immersive__hub-host">
                    {hostOf(h.baseUrl ?? h.peer?.url ?? '')}
                    {h.signedIn === false ? ' · signed out' : ''}
                  </span>
                </span>
              </button>
              <span className="sp-immersive__forget">
                <IconButton icon="x" size="sm" label={`Forget ${h.name}`} onClick={() => void forgetHub(p.ctx, h).then((ok) => ok && bump((n) => n + 1))} />
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Focus>
  );
}

function Key(p: { flow: SignInFlow; step: Extract<Step, { kind: 'key' }> }): ReactNode {
  const [key, setKey] = useState('');
  return (
    <Focus>
      <HubTile target={p.step.target} />
      <form
        className="sp-immersive__form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          p.flow.useKey(p.step.target, key.trim());
        }}
      >
        <PasswordInput value={key} onChange={setKey} label="Access key" placeholder="Access key" invalid={!!p.step.error} />
        {p.step.error ? (
          <div className="sp-immersive__error" role="alert">
            {p.step.error}
          </div>
        ) : null}
        <Button variant="primary" type="submit">
          Continue
        </Button>
      </form>
      <button type="button" className="sp-link" onClick={() => p.flow.withoutKey(p.step.target)}>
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
      return { heading: 'Finish signing in in your browser', text: 'Crow continues when you’re done' };
    case 'route':
      return { heading: 'How should Crow connect?' };
    case 'link':
      return { heading: 'Link this hub to your computer?' };
    case 'done':
      return { heading: 'You’re connected', text: `${step.name} is ready.` };
    case 'error':
      return { heading: step.error.title, text: step.error.text };
  }
}

const BACK: ReadonlySet<Step['kind']> = new Set(['signin', 'key', 'trust', 'route', 'link']);

function SignIn(p: { ctx: HubContext; opts: SignInOptions; flow: SignInFlow; step: Step; open: boolean }): ReactNode {
  const conn = p.ctx.connections!;
  const w = words(p.step, p.opts);
  const canBack = BACK.has(p.step.kind) || (p.step.kind === 'error' && !!p.step.back);
  const footer =
    p.step.kind === 'address' ? (
      <>
        {!p.opts.required ? (
          <button type="button" className="sp-link" onClick={() => p.flow.close()}>
            Skip for now
          </button>
        ) : null}
        <button
          type="button"
          className="sp-link"
          onClick={() => {
            p.flow.close();
            openConnectDialog(p.ctx);
          }}
        >
          <Icon name="sliders" size="sm" />
          Advanced setup
        </button>
      </>
    ) : null;

  const renderStep = () => {
    const s = p.step;
    switch (s.kind) {
      case 'address':
        return <Address key="address" ctx={p.ctx} flow={p.flow} step={s} />;
      case 'busy':
        return (
          <div className="sp-immersive__card">
            <Spinner label={w.heading} />
          </div>
        );
      case 'signin':
        return (
          <Focus key="signin">
            <HubTile target={s.target} />
            <div className="sp-immersive__actions">
              <Button variant="primary" icon="external" onClick={() => p.flow.signIn(s.target, 'system')}>
                Continue in browser
              </Button>
              <button type="button" className="sp-link" onClick={() => p.flow.signIn(s.target, 'local')}>
                Sign in inside Crow instead
              </button>
              {s.keyAllowed ? (
                <button type="button" className="sp-link" onClick={() => p.flow.askKey(s.target)}>
                  I have an access key
                </button>
              ) : null}
            </div>
            <p className="sp-immersive__fine">Signing in with {hostOf(s.issuer)}</p>
          </Focus>
        );
      case 'trust':
        return (
          <Focus key="trust">
            <HubTile target={s.target} />
            <div className="sp-immersive__trust">
              <div className="sp-immersive__label">Publisher</div>
              <div className="sp-immersive__hub-name">{s.publisher}</div>
              <div className="sp-immersive__label">Key fingerprint</div>
              <code className="sp-immersive__fingerprint" data-fingerprint="">
                {s.fingerprint}
              </code>
            </div>
            <div className="sp-immersive__actions">
              <Button variant="primary" icon="shield" onClick={() => p.flow.trust(s, true)}>
                Trust and continue
              </Button>
              <button type="button" className="sp-link" onClick={() => p.flow.trust(s, false)}>
                Continue without its apps
              </button>
            </div>
          </Focus>
        );
      case 'key':
        return <Key key="key" flow={p.flow} step={s} />;
      case 'waiting':
        return (
          <Focus key="waiting">
            <div className="sp-immersive__pulse">
              <img src={BRAND.icon} alt="" />
            </div>
            <div className="sp-immersive__actions">
              {conn.reopenSignIn ? (
                <Button icon="external" onClick={() => void conn.reopenSignIn?.()}>
                  Open the sign-in page again
                </Button>
              ) : null}
              <button type="button" className="sp-link" onClick={() => p.flow.cancelWaiting(s.target)}>
                Cancel
              </button>
            </div>
          </Focus>
        );
      case 'route':
        return (
          <Focus key="route">
            <HubTile target={s.target} />
            <div className="sp-immersive__choices">
              <button type="button" className="sp-immersive__choice" onClick={() => p.flow.link(s.target)}>
                <span className="sp-immersive__choice-title">
                  Through this computer <Badge tone="info">Recommended</Badge>
                </span>
                <span className="sp-immersive__choice-text">Next to your local apps, and offline</span>
              </button>
              <button type="button" className="sp-immersive__choice" onClick={() => p.flow.connect(s.target, s.viaKey)}>
                <span className="sp-immersive__choice-title">Directly</span>
                <span className="sp-immersive__choice-text">This window only</span>
              </button>
            </div>
          </Focus>
        );
      case 'link':
        return (
          <Focus key="link">
            <HubTile target={s.target} />
            <div className="sp-immersive__actions">
              <Button variant="primary" onClick={() => p.flow.link(s.target)}>
                Link hub
              </Button>
            </div>
          </Focus>
        );
      case 'done':
        return (
          <div className="sp-immersive__card">
            <div className="sp-immersive__check">
              <Icon name="check" />
            </div>
          </div>
        );
      case 'error':
        return (
          <Focus key="error">
            <div className="sp-immersive__alert">
              <Icon name="alert" />
            </div>
            <div className="sp-immersive__actions">
              <Button variant="primary" onClick={() => s.retry()}>
                Try again
              </Button>
            </div>
            <Details error={s.error} />
          </Focus>
        );
    }
  };

  return (
    <Flow
      open={p.open}
      onClose={() => p.flow.close()}
      required={p.opts.required}
      closeLabel="Close"
      title={<img className="sp-immersive__brand" src={BRAND.lockup} alt="Crow" />}
      heading={w.heading}
      description={w.text}
      size="sm"
      onBack={canBack ? () => p.flow.back() : undefined}
      footer={footer}
    >
      <div className="sp-signin" data-step={p.step.kind} aria-live="polite">
        {renderStep()}
      </div>
    </Flow>
  );
}

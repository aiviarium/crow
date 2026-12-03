/// <reference lib="dom" />
// The connect dialog as a React component: paste a sparrow:// string, enter a hub by hand, or pick a saved hub.

import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { errText } from '@crow/kit/common.js';
import { Badge, Button, Callout, Dialog, Field, Kbd, PasswordInput, Rows, Segmented, StatusDot, TextArea, TextField } from '@crow/kit';
import { showDialog } from './settings-screens.js';
import type { Connections, ConnectDialogOptions, HubContext, ParsedConnectString, SavedHub } from './hub-ui.js';
import { forgetHub, hubProfiles, kindLabel } from './hub-ui.js';

type Status = { tone: 'info' | 'ok' | 'danger'; text: string } | undefined;
type Mode = 'system' | 'local';

let closeOpen: (() => void) | undefined;

/** Opens the connect dialog. Needs ctx.connections. Returns a function that closes it. */
export function openConnect(ctx: HubContext, opts: ConnectDialogOptions = {}): () => void {
  if (!ctx.connections) throw new Error('openConnectDialog needs ctx.connections');
  closeOpen?.();
  let closeFn = () => {};
  let closedBeforeMount = false;
  const close = () => {
    closedBeforeMount = true;
    closeFn();
  };
  closeOpen = close;
  void showDialog<void>((done) => {
    const [open, setOpen] = useState(!closedBeforeMount);
    const closedRef = useRef(closedBeforeMount);
    const doClose = useCallback(() => {
      if (closedRef.current) return;
      closedRef.current = true;
      setOpen(false);
      if (closeOpen === close) closeOpen = undefined;
      done();
    }, [done]);
    closeFn = doClose;
    useEffect(() => {
      if (closedBeforeMount) done();
    }, [done]);
    return <ConnectDialog ctx={ctx} conn={ctx.connections!} opts={opts} open={open} onClose={doClose} />;
  });
  return close;
}

function Note(p: { status: Status }): ReactNode {
  return p.status ? <Callout tone={p.status.tone}>{p.status.text}</Callout> : null;
}

/** The OIDC sign-in block: where the page opens, and a button that signs in and hands back the token. */
function Oidc(p: { conn: Connections; url: string; issuer: string; mode: Mode; onMode: (m: Mode) => void; meta: () => { name: string; rootKey: string }; onToken: (t: string) => void; onStatus: (s: Status) => void }): ReactNode {
  const signIn = async () => {
    p.onStatus({ tone: 'info', text: p.mode === 'local' ? 'Opening sign-in in this window…' : 'Finish signing in in your browser…' });
    try {
      const token = await p.conn.signIn(p.url, p.mode, p.meta());
      if (token) {
        p.onStatus({ tone: 'ok', text: 'Signed in.' });
        p.onToken(token);
      }
    } catch (e) {
      p.onStatus({ tone: 'danger', text: errText(e) });
    }
  };
  return (
    <div className="sp-auth">
      <Callout title="This hub signs in with OIDC">
        <span className="sp-auth__issuer">{p.issuer}</span>
      </Callout>
      <div className="sp-form__row">
        <Segmented
          value={p.mode}
          onChange={(v) => p.onMode(v as Mode)}
          label="Where to sign in"
          size="sm"
          options={[
            { value: 'system', label: 'System browser' },
            { value: 'local', label: 'In this window' },
          ]}
        />
        <Button variant="primary" onClick={() => void signIn()}>
          Sign in
        </Button>
      </div>
    </div>
  );
}

function ConnectDialog(p: { ctx: HubContext; conn: Connections; opts: ConnectDialogOptions; open: boolean; onClose: () => void }): ReactNode {
  const [tab, setTab] = useState<'quick' | 'manual' | 'saved'>(p.opts.tab ?? 'quick');
  const [mode, setMode] = useState<Mode>(p.conn.oidcBrowser ?? 'system');
  const [status, setStatus] = useState<Status>();
  const [, setRefresh] = useState(0);
  const profiles = hubProfiles(p.conn.profiles);

  /** Runs a connect action and closes once it succeeds; a failure stays in the dialog. */
  const go = async (fn: () => Promise<void>) => {
    setStatus({ tone: 'info', text: 'Connecting…' });
    try {
      await fn();
      p.onClose();
    } catch (e) {
      setStatus({ tone: 'danger', text: errText(e) });
    }
  };
  const pick = (t: string) => {
    setStatus(undefined);
    setTab(t as 'quick' | 'manual' | 'saved');
  };

  // ---------- connection string ----------
  const [raw, setRaw] = useState('');
  const [parsed, setParsed] = useState<ParsedConnectString>();
  const [parseErr, setParseErr] = useState('');
  const [issuer, setIssuer] = useState('');
  const tokenRef = useRef('');
  const seqRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const onRaw = async (v: string) => {
    setRaw(v);
    const text = v.trim();
    const mine = ++seqRef.current;
    setParsed(undefined);
    setParseErr('');
    setIssuer('');
    setStatus(undefined);
    tokenRef.current = '';
    if (!text) return;
    try {
      const got = await p.conn.parse(text);
      if (mine !== seqRef.current) return;
      setParsed(got);
      if (got.kind === 'connect') {
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(async () => {
          try {
            const disc = await p.conn.discoverAuth(got.url);
            if (mine !== seqRef.current) return;
            if (disc?.url) setParsed({ ...got, url: disc.url });
            if (disc?.oidc?.issuer) setIssuer(disc.oidc.issuer);
          } catch {
            // No auth discovery: the hub takes a bearer token or none.
          }
        }, 200);
      }
    } catch (e) {
      if (mine === seqRef.current) setParseErr(errText(e));
    }
  };
  const preview = (x: ParsedConnectString): [string, string][] =>
    (x.kind === 'connect'
      ? [['Kind', 'Direct hub'], ['URL', x.url], ['Name', x.name], ['Auth', x.auth], ['Root keys', x.rootKeys?.length ? String(x.rootKeys.length) : undefined]]
      : [['Kind', 'Federated peer'], ['Peer ID', x.id], ['URL', x.url], ['SPKI pin', x.pin ? `${x.pin.slice(0, 16)}…` : undefined]]
    ).filter((r): r is [string, string] => !!r[1]);
  const connectQuick = () => {
    const x = parsed;
    if (!x) return;
    void go(() =>
      x.kind === 'connect'
        ? p.conn.connectRemote({ name: x.name ?? '', url: x.url, token: tokenRef.current || x.token || '', rootKey: x.rootKeys?.[0] ?? '' })
        : p.conn.addPeer!({ id: x.id ?? '', url: x.url, credential: x.credential ?? '', pin: x.pin ?? '', webBaseUrl: x.webBaseUrl ?? '' }, x.rootKeys?.[0] ?? ''),
    );
  };

  // ---------- manual ----------
  const r = p.conn.remote ?? {};
  const [kind, setKind] = useState<'direct' | 'peer'>(p.opts.kind ?? 'direct');
  const [m, setM] = useState({ url: r.baseUrl ?? '', name: r.name ?? '', token: r.token ?? '', rootKey: p.conn.rootKey ?? '', id: 'remote', credential: '', pin: '', webBaseUrl: '' });
  const [manualIssuer, setManualIssuer] = useState('');
  const set = (k: keyof typeof m) => (v: string) => setM((prev) => ({ ...prev, [k]: v }));
  const check = async () => {
    const url = m.url.trim();
    if (!url) return;
    setStatus({ tone: 'info', text: 'Asking the hub how to sign in…' });
    try {
      const disc = await p.conn.discoverAuth(url);
      if (disc.url) set('url')(disc.url);
      setStatus({ tone: 'info', text: `Sign-in methods: ${(disc.modes ?? []).join(', ') || 'none'}` });
      setManualIssuer(disc?.oidc?.issuer ?? '');
    } catch (e) {
      setStatus({ tone: 'danger', text: errText(e) });
    }
  };
  const connectManual = () => {
    const v = m;
    void go(() =>
      kind === 'direct'
        ? p.conn.connectRemote({ name: v.name, url: v.url, token: v.token, rootKey: v.rootKey })
        : p.conn.addPeer!({ id: v.id, url: v.url, credential: v.credential, pin: v.pin, webBaseUrl: v.webBaseUrl }, v.rootKey),
    );
  };

  // ---------- saved ----------
  const onRemote = Boolean(p.ctx.hub?.remote);
  const forget = async (h: SavedHub) => {
    try {
      if (await forgetHub(p.ctx, h)) setRefresh((n) => n + 1);
    } catch (e) {
      setStatus({ tone: 'danger', text: errText(e) });
    }
  };

  const footer =
    tab === 'quick' ? (
      <>
        <span className="sp-dialog__hint">
          <Kbd>Esc</Kbd> to close
        </span>
        <Button variant="primary" disabled={!parsed} onClick={connectQuick}>
          Connect
        </Button>
      </>
    ) : tab === 'manual' ? (
      <>
        <Button variant="ghost" onClick={p.onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={connectManual}>
          {kind === 'direct' ? 'Connect and save' : 'Add peer hub'}
        </Button>
      </>
    ) : (
      <Button icon="plus" onClick={() => pick('quick')}>
        New connection
      </Button>
    );

  return (
    <Dialog open={p.open} onClose={p.onClose} title="Connect a hub" size="lg" footer={footer}>
      <div className="sp-form" data-connect-tab={tab}>
        <Segmented
          value={tab}
          onChange={pick}
          label="How to connect"
          options={[
            { value: 'quick', label: 'Connection string' },
            { value: 'manual', label: 'Manual' },
            { value: 'saved', label: `Saved (${profiles.length})` },
          ]}
        />
        {tab === 'quick' ? (
          <>
            <Field label="Connection string" for="sp-connect-uri">
              <TextArea id="sp-connect-uri" value={raw} onChange={(v) => void onRaw(v)} rows={3} mono invalid={!!parseErr} placeholder="sparrow://connect?url=https://hub.example.com&name=Prod&auth=oidc" />
            </Field>
            {parseErr ? <Callout tone="danger">{parseErr}</Callout> : null}
            {parsed ? (
              <div className="sp-card">
                <dl className="sp-props">
                  {preview(parsed).map(([k, v]) => (
                    <Fragment key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </Fragment>
                  ))}
                </dl>
              </div>
            ) : null}
            {issuer && parsed ? (
              <Oidc
                conn={p.conn}
                url={parsed.url}
                issuer={issuer}
                mode={mode}
                onMode={setMode}
                meta={() => ({ name: parsed.name ?? '', rootKey: parsed.rootKeys?.[0] ?? '' })}
                onToken={(t) => {
                  tokenRef.current = t;
                }}
                onStatus={setStatus}
              />
            ) : null}
          </>
        ) : null}
        {tab === 'manual' ? (
          <>
            {p.conn.addPeer ? (
              <Segmented
                value={kind}
                onChange={(v) => setKind(v as 'direct' | 'peer')}
                label="Kind of hub"
                size="sm"
                options={[
                  { value: 'direct', label: 'Direct hub' },
                  { value: 'peer', label: 'Federated peer' },
                ]}
              />
            ) : null}
            <form
              className="sp-form"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                connectManual();
              }}
            >
              {kind === 'direct' ? (
                <>
                  <Field label="Hub URL" for="sp-hub-url">
                    <div className="sp-form__row">
                      <TextField id="sp-hub-url" value={m.url} onChange={set('url')} placeholder="https://hub.example.com" mono />
                      <Button onClick={() => void check()}>Check sign-in</Button>
                    </div>
                  </Field>
                  <Field label="Name" for="sp-hub-name">
                    <TextField id="sp-hub-name" value={m.name} onChange={set('name')} placeholder="Optional" />
                  </Field>
                  {manualIssuer ? (
                    <Oidc
                      conn={p.conn}
                      url={m.url.trim()}
                      issuer={manualIssuer}
                      mode={mode}
                      onMode={setMode}
                      meta={() => ({ name: m.name, rootKey: m.rootKey })}
                      onToken={set('token')}
                      onStatus={setStatus}
                    />
                  ) : null}
                  <Field label="Bearer token" for="sp-hub-token">
                    <PasswordInput id="sp-hub-token" value={m.token} onChange={set('token')} placeholder="Optional" />
                  </Field>
                  <Field label="Root key" for="sp-hub-key">
                    <TextField id="sp-hub-key" value={m.rootKey} onChange={set('rootKey')} placeholder="64 hex characters" mono />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Peer ID" for="sp-peer-id">
                    <TextField id="sp-peer-id" value={m.id} onChange={set('id')} mono />
                  </Field>
                  <Field label="Endpoint" for="sp-peer-url">
                    <TextField id="sp-peer-url" value={m.url} onChange={set('url')} placeholder="https://hub.example.com:4433/sparrow/wt" mono />
                  </Field>
                  <Field label="Link credential" for="sp-peer-cred">
                    <PasswordInput id="sp-peer-cred" value={m.credential} onChange={set('credential')} />
                  </Field>
                  <Field label="SPKI pin" for="sp-peer-pin">
                    <TextField id="sp-peer-pin" value={m.pin} onChange={set('pin')} placeholder="Optional, 64 hex characters" mono />
                  </Field>
                  <Field label="Web base URL" for="sp-peer-web">
                    <TextField id="sp-peer-web" value={m.webBaseUrl} onChange={set('webBaseUrl')} placeholder="Optional, https://hub.example.com" mono />
                  </Field>
                  <Field label="Root key" for="sp-peer-key">
                    <TextField id="sp-peer-key" value={m.rootKey} onChange={set('rootKey')} placeholder="Optional, 64 hex characters" mono />
                  </Field>
                </>
              )}
            </form>
          </>
        ) : null}
        {tab === 'saved' ? (
          <>
            <Rows
              label="Saved hubs"
              items={[
                ...(p.ctx.local
                  ? [
                      {
                        id: 'local',
                        text: 'This computer',
                        label: (
                          <>
                            This computer <Badge>embedded</Badge>
                          </>
                        ),
                        sub: p.ctx.local.baseUrl ?? '',
                        lead: <StatusDot tone={onRemote ? 'neutral' : 'ok'} label={onRemote ? 'Not in use' : 'In use'} />,
                        end: onRemote ? (
                          <Button size="sm" onClick={() => void go(() => p.conn.useLocal())}>
                            Connect
                          </Button>
                        ) : (
                          <Badge tone="info">connected</Badge>
                        ),
                      },
                    ]
                  : []),
                ...profiles.map((h) => {
                  const current = onRemote && h.id === p.conn.activeProfileId;
                  return {
                    id: h.id,
                    text: h.name,
                    label: (
                      <>
                        {h.name} <Badge>{kindLabel(h.kind)}</Badge>
                      </>
                    ),
                    sub: h.baseUrl ?? h.peer?.url ?? '',
                    lead: <StatusDot tone={current ? 'ok' : 'neutral'} label={current ? 'In use' : 'Not in use'} />,
                    end: current ? (
                      <Badge tone="info">connected</Badge>
                    ) : (
                      <Button size="sm" onClick={() => void go(() => p.conn.selectProfile(h.id))}>
                        Connect
                      </Button>
                    ),
                    menu: [{ label: `Forget ${h.name}`, icon: 'trash', danger: true, run: () => void forget(h) }],
                  };
                }),
              ]}
            />
            {profiles.length === 0 ? <span className="sp-field__help">No saved hubs</span> : null}
          </>
        ) : null}
        <Note status={status} />
      </div>
    </Dialog>
  );
}

/// <reference lib="dom" />
// The notice about web modules the window refused because nobody trusts their publisher (unknown_key): "N modules
// from <hub> are blocked: unknown publisher <fingerprint>", with a Trust action. Trusting goes through
// Connections.trustHubKeys, scoped to that hub. When the hub advertises the key (its publisher changed and waits
// for the person), Trust takes it in one click; otherwise the person pastes the publisher's key, which has to be
// the key the modules name.

import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ModuleRejection } from '@aiviarium/sparrow-client';
import { cell, useCell } from '@crow/kit/cell.js';
import { ensureStyles, errText } from '@crow/kit/common.js';
import { Button, Dialog, Field, IconButton, TextField } from '@crow/kit';
import type { HubContext } from './hub-ui.js';
import { showDialog } from './settings-screens.js';
import { blockedModules, formatFingerprint, keyIdOf } from './trust.js';

export interface TrustQuestion {
  /** The saved hub to trust the key for; '' for this computer's own hub (the keys in settings). */
  profileId: string;
  hub: string;
  count: number;
  keyId: string;
  fingerprint: string;
  publisher?: string;
  /** Keys the hub advertises that sign these modules; empty when the person has to paste the key. */
  keys: string[];
}

/** What to ask about: the refused modules grouped by hub and key, matched to the saved hubs. */
export async function trustQuestions(ctx: HubContext, rejected: readonly ModuleRejection[]): Promise<TrustQuestion[]> {
  const conn = ctx.connections;
  if (!conn?.trustHubKeys) return [];
  const profiles = conn.profiles;
  const linkIds = profiles.flatMap((p) => (p.linkId ? [p.linkId] : []));
  const out: TrustQuestion[] = [];
  for (const g of blockedModules(rejected, linkIds)) {
    const prof = g.prefix ? profiles.find((p) => p.linkId && p.linkId + '/' === g.prefix) : ctx.hub?.remote ? profiles.find((p) => p.id === conn.activeProfileId) : undefined;
    const keys: string[] = [];
    for (const k of prof?.pendingKeys ?? []) if ((await keyIdOf(k)) === g.keyId) keys.push(k);
    out.push({
      profileId: prof?.id ?? '',
      hub: prof?.name || (g.prefix ? g.prefix.slice(0, -1) : ctx.hub?.name || 'this hub'),
      count: g.count,
      keyId: g.keyId,
      fingerprint: formatFingerprint(g.keyId),
      publisher: prof?.publisher,
      keys,
    });
  }
  return out;
}

export function noticeText(q: TrustQuestion): string {
  const n = q.count === 1 ? '1 module' : `${q.count} modules`;
  return `${n} from ${q.hub} ${q.count === 1 ? 'is' : 'are'} blocked: unknown publisher ${q.fingerprint}`;
}

/** Trusts the key of q: the advertised one in one go, else the one the person pastes. Resolves true once trusted. */
export async function trustFor(ctx: HubContext, q: TrustQuestion): Promise<boolean> {
  const conn = ctx.connections!;
  if (q.keys.length) {
    await conn.trustHubKeys!(q.profileId, q.keys.join(','), q.keyId);
    return true;
  }
  return showDialog<boolean>((done) => <PasteKey ctx={ctx} q={q} done={done} />);
}

function PasteKey(p: { ctx: HubContext; q: TrustQuestion; done: (ok: boolean) => void }): ReactNode {
  const [open, setOpen] = useState(true);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const close = (ok: boolean) => {
    setOpen(false);
    p.done(ok);
  };
  const save = async () => {
    setError('');
    setBusy(true);
    try {
      await p.ctx.connections!.trustHubKeys!(p.q.profileId, key.trim(), p.q.keyId);
      close(true);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={() => close(false)}
      title={`Trust apps from ${p.q.hub}?`}
      description={`Fingerprint ${p.q.fingerprint}`}
      size="md"
      footer={
        <>
          <Button onClick={() => close(false)}>Cancel</Button>
          <Button variant="primary" busy={busy} onClick={() => void save()}>
            Trust
          </Button>
        </>
      }
    >
      <form
        className="sp-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Publisher key" for="sp-trust-key" error={error || undefined}>
          <TextField id="sp-trust-key" value={key} onChange={setKey} mono autoComplete="off" invalid={!!error} placeholder="64 hex characters" />
        </Field>
      </form>
    </Dialog>
  );
}

function Notice(p: { ctx: HubContext; questions: TrustQuestion[]; onDismiss: (q: TrustQuestion) => void; onTrusted: () => void }): ReactNode {
  const [error, setError] = useState('');
  return (
    <div className="sp-trust-notices" data-trust-notice="">
      {p.questions.map((q) => (
        <div key={`${q.profileId}:${q.keyId}`} className="sp-toast sp-trust-notice" role="status">
          <div className="sp-toast__text">
            <div className="sp-toast__title">{noticeText(q)}</div>
            {q.publisher ? <div className="sp-toast__desc">Publisher: {q.publisher}</div> : null}
            {error ? (
              <div className="sp-toast__desc" role="alert">
                {error}
              </div>
            ) : null}
          </div>
          <Button
            size="sm"
            variant="primary"
            icon="shield"
            onClick={() =>
              void trustFor(p.ctx, q).then(
                (ok) => ok && p.onTrusted(),
                (e) => setError(errText(e)),
              )
            }
          >
            Trust
          </Button>
          <IconButton icon="x" size="sm" label="Dismiss" onClick={() => p.onDismiss(q)} />
        </div>
      ))}
    </div>
  );
}

/**
 * Shows the notice for the modules rejected() gives, over the window. Call refresh() when they or the saved hubs
 * change. A dismissed notice stays away until other modules are blocked.
 */
export function mountTrustNotice(ctx: HubContext, rejected: () => readonly ModuleRejection[]): { refresh(): void; dispose(): void } {
  ensureStyles();
  const host = document.createElement('div');
  host.className = 'sp-ui sp-trust-host';
  document.body.appendChild(host);
  const questions = cell<TrustQuestion[]>([]);
  const dismissed = new Set<string>();
  const keyOf = (q: TrustQuestion) => `${q.profileId}\u0000${q.keyId}\u0000${q.count}`;
  let gen = 0;
  const refresh = () => {
    const mine = ++gen;
    void trustQuestions(ctx, rejected()).then((qs) => {
      if (mine === gen) questions.set(qs.filter((q) => !dismissed.has(keyOf(q))));
    });
  };
  const r = createRoot(host);
  function TrustHost(): ReactNode {
    const qs = useCell(questions);
    if (!qs.length) return null;
    return (
      <Notice
        ctx={ctx}
        questions={qs}
        onDismiss={(q) => {
          dismissed.add(keyOf(q));
          questions.set(questions.peek().filter((x) => x !== q));
        }}
        onTrusted={refresh}
      />
    );
  }
  r.render(<TrustHost />);
  refresh();
  return {
    refresh,
    dispose: () => {
      gen++;
      r.unmount();
      host.remove();
    },
  };
}

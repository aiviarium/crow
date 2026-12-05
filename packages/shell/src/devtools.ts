// What the developer page shows of the hub's session: every call the page makes on it with how it ended, the errors
// among them, and the schema's changes. The page instruments its session once it has one; nothing is recorded
// without a recorder, and each list keeps only its newest entries.

import type { ClientCall, Session } from '@aiviarium/sparrow';

/** A call the page made on the hub's session. */
export interface CallRecord {
  id: number;
  facet: string;
  method: string;
  /** A call answered once, one whose output streams, or a notification (no answer). */
  kind: 'call' | 'stream' | 'notify';
  started: number;
  ended?: number;
  state: 'open' | 'ok' | 'error' | 'cancelled';
  /** The status code of a failed call, and what it said. */
  code?: number;
  error?: string;
  /** The items a stream has given so far. */
  items: number;
}

/** A change of the hub's schema: the facets it added and removed. */
export interface SchemaChange {
  at: number;
  added: string[];
  removed: string[];
}

export interface Recorder {
  calls(): readonly CallRecord[];
  schemaChanges(): readonly SchemaChange[];
  /** Calls fn on every change; the result stops. */
  subscribe(fn: () => void): () => void;
  /** Records the calls made on a session from now on; the result stops recording them. */
  instrument(session: Session): () => void;
  /** Records the facets a schema has, against the last one it was given. */
  noteSchema(facets: readonly string[]): void;
  clear(): void;
}

const CANCELLED = 1;

function failure(e: unknown): { code?: number; error: string } {
  const o = e as { status?: unknown; rawMessage?: unknown; message?: unknown };
  const code = typeof o?.status === 'number' ? o.status : undefined;
  const error = typeof o?.rawMessage === 'string' && o.rawMessage ? o.rawMessage : typeof o?.message === 'string' ? o.message : String(e);
  return { code, error };
}

/** A recorder that keeps the newest `limit` calls and schema changes. */
export function createRecorder(limit = 300, now: () => number = Date.now): Recorder {
  let calls: CallRecord[] = [];
  let changes: SchemaChange[] = [];
  let last: Set<string> | undefined;
  let seq = 0;
  const subs = new Set<() => void>();
  const changed = () => {
    for (const f of subs) f();
  };
  const push = (r: CallRecord) => {
    calls = [...calls.slice(-(limit - 1)), r];
    changed();
  };
  const update = (r: CallRecord, patch: Partial<CallRecord>) => {
    if (r.state !== 'open' && patch.state) return;
    Object.assign(r, patch);
    calls = [...calls];
    changed();
  };
  const settle = (r: CallRecord, e?: unknown) => {
    if (e === undefined) return update(r, { state: 'ok', ended: now() });
    const f = failure(e);
    update(r, { state: f.code === CANCELLED ? 'cancelled' : 'error', ended: now(), ...f });
  };
  const names = (s: Session, facet: string | number, method: string | number) => {
    const f = typeof facet === 'number' ? s.peerSchema?.facets.find((x) => x.id === facet) : undefined;
    const m = typeof method === 'number' ? f?.services.flatMap((x) => x.methods).find((x) => x.id === method) : undefined;
    return { facet: f?.name ?? String(facet), method: m?.name ?? String(method) };
  };

  return {
    calls: () => calls,
    schemaChanges: () => changes,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    clear() {
      calls = [];
      changes = [];
      changed();
    },
    noteSchema(facets) {
      const next = new Set(facets);
      if (last) {
        const added = [...next].filter((f) => !last!.has(f)).sort();
        const removed = [...last].filter((f) => !next.has(f)).sort();
        if (added.length || removed.length) {
          changes = [...changes.slice(-(limit - 1)), { at: now(), added, removed }];
          changed();
        }
      }
      last = next;
    },
    instrument(s) {
      const open = s.open.bind(s);
      const notify = s.notify.bind(s);
      s.open = ((facet: string | number, method: string | number, input?: unknown, opts?: object) => {
        const r: CallRecord = { id: ++seq, ...names(s, facet, method), kind: 'call', started: now(), state: 'open', items: 0 };
        push(r);
        let cc: ClientCall;
        try {
          cc = open(facet, method, input, opts);
        } catch (e) {
          settle(r, e);
          throw e;
        }
        const result = cc.result.bind(cc);
        cc.result = () =>
          result().then(
            (v) => {
              settle(r);
              return v;
            },
            (e) => {
              settle(r, e);
              throw e;
            },
          );
        const iterate = cc[Symbol.asyncIterator].bind(cc);
        cc[Symbol.asyncIterator] = () => {
          update(r, { kind: 'stream' });
          const it = iterate();
          return {
            next: () =>
              it.next().then(
                (x) => {
                  if (x.done) settle(r);
                  else update(r, { items: r.items + 1 });
                  return x;
                },
                (e) => {
                  settle(r, e);
                  throw e;
                },
              ),
            return: (v?: unknown) => {
              settle(r, { status: CANCELLED, message: 'stopped' });
              return it.return ? it.return(v) : Promise.resolve({ done: true as const, value: v });
            },
          };
        };
        return cc;
      }) as Session['open'];
      s.notify = ((facet: string | number, method: string | number, input?: unknown, opts?: object) => {
        const r: CallRecord = { id: ++seq, ...names(s, facet, method), kind: 'notify', started: now(), state: 'open', items: 0 };
        push(r);
        try {
          notify(facet, method, input, opts);
          settle(r);
        } catch (e) {
          settle(r, e);
          throw e;
        }
      }) as Session['notify'];
      return () => {
        s.open = open;
        s.notify = notify;
      };
    },
  };
}

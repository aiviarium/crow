// The developer page: the hub's session, the calls the page makes on it as they happen, the errors among them, and
// the schema's changes, for finding out what the page and the hub said to each other.

import { Badge, Button, Empty, Stat, State, Table, type Column } from '@crow/kit';
import { useSyncExternalStore, type ReactNode } from 'react';
import type { CallRecord, Recorder, SchemaChange } from './devtools.js';
import { Section, type ScreenProps } from './hub-screens.js';

const STATE_TONE = { open: 'info', ok: 'ok', error: 'danger', cancelled: 'neutral' } as const;
const NO_RECORDER: Recorder = {
  calls: () => [],
  schemaChanges: () => [],
  subscribe: () => () => {},
  instrument: () => () => {},
  noteSchema: () => {},
  clear: () => {},
};

const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour12: false }) + `.${String(t % 1000).padStart(3, '0')}`;
const took = (c: CallRecord) => (c.ended === undefined ? '' : `${c.ended - c.started} ms`);

/** The calls of a recorder, newest first, kept current. */
function useCalls(r: Recorder): readonly CallRecord[] {
  return useSyncExternalStore(r.subscribe, r.calls, r.calls);
}

export function DeveloperScreen(props: ScreenProps): ReactNode {
  const r = props.ctx.devtools ?? NO_RECORDER;
  const calls = useCalls(r);
  const changes = useSyncExternalStore(r.subscribe, r.schemaChanges, r.schemaChanges);
  const newest = [...calls].reverse();
  const errors = newest.filter((c) => c.state === 'error');
  const open = calls.filter((c) => c.state === 'open').length;
  const sess = props.ctx.session;
  const facets = sess?.peerSchema?.facets.length ?? 0;

  const callCols: Column<CallRecord>[] = [
    { key: 'started', title: 'At', render: (c) => <span className="sp-mono sp-muted">{time(c.started)}</span> },
    { key: 'call', title: 'Call', render: (c) => <span className="sp-mono">{`${c.facet} ${c.method}`}</span> },
    { key: 'kind', title: 'Kind', render: (c) => <span className="sp-muted">{c.kind === 'stream' ? `stream · ${c.items}` : c.kind}</span> },
    { key: 'state', title: 'State', render: (c) => <Badge tone={STATE_TONE[c.state]}>{c.state}</Badge> },
    { key: 'took', title: 'Took', render: (c) => <span className="sp-mono sp-muted">{took(c)}</span> },
  ];
  const errorCols: Column<CallRecord>[] = [
    { key: 'started', title: 'At', render: (c) => <span className="sp-mono sp-muted">{time(c.started)}</span> },
    { key: 'call', title: 'Call', render: (c) => <span className="sp-mono">{`${c.facet} ${c.method}`}</span> },
    { key: 'code', title: 'Code', render: (c) => <span className="sp-mono">{c.code ?? ''}</span> },
    { key: 'error', title: 'Error', render: (c) => <span>{c.error}</span> },
  ];
  const changeCols: Column<SchemaChange>[] = [
    { key: 'at', title: 'At', render: (c) => <span className="sp-mono sp-muted">{time(c.at)}</span> },
    { key: 'added', title: 'Added', render: (c) => <span className="sp-mono">{c.added.join(', ')}</span> },
    { key: 'removed', title: 'Removed', render: (c) => <span className="sp-mono">{c.removed.join(', ')}</span> },
  ];

  return (
    <div className="sp-view-stack" data-screen="developer">
      <div className="sp-stats">
        <Stat label="Session" value={<State tone={props.ctx.status === 'connected' ? 'ok' : 'warn'}>{props.ctx.status}</State>} />
        <Stat label="Transport" value={props.ctx.transport} />
        <Stat label="Facets" value={facets} />
        <Stat label="Calls open" value={open} />
        <Stat label="Errors" value={errors.length ? <Badge tone="danger">{errors.length}</Badge> : 0} />
      </div>
      <Section title="Session">
        <dl className="sp-props">
          <dt>Endpoint</dt>
          <dd className="sp-mono">{props.ctx.endpoint || props.ctx.hub?.url || ''}</dd>
          <dt>Principal</dt>
          <dd className="sp-mono">{props.ctx.hub?.principal ?? ''}</dd>
          {props.ctx.error ? (
            <>
              <dt>Last error</dt>
              <dd>{props.ctx.error}</dd>
            </>
          ) : null}
        </dl>
      </Section>
      <Section
        title="Calls"
        count={calls.length}
        end={
          <Button size="sm" onClick={() => r.clear()} disabled={!calls.length && !changes.length}>
            Clear
          </Button>
        }
      >
        <Table label="Calls" rows={newest} rowKey={(c) => String(c.id)} columns={callCols} empty={<Empty title="No calls yet" />} />
      </Section>
      <Section title="Errors" count={errors.length}>
        <Table label="Errors" rows={errors} rowKey={(c) => String(c.id)} columns={errorCols} empty={<Empty title="No errors" />} />
      </Section>
      <Section title="Schema changes" count={changes.length}>
        <Table
          label="Schema changes"
          rows={[...changes].reverse()}
          rowKey={(c) => String(c.at) + c.added.join() + c.removed.join()}
          columns={changeCols}
          empty={<Empty title="No changes since the page started" />}
        />
      </Section>
    </div>
  );
}

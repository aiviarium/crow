// The health page: what is wrong with the hub and what runs on it, causes first, from every integration that offers a
// health source, and the diagnostics bundle to attach to an issue or a support request.

import { Badge, Button, Callout, Empty, Table, type Column } from '@crow/kit';
import { useEffect, useState, type ReactNode } from 'react';
import { diagnosticsBundle, readHealth, type Health, type HealthTable } from './health.js';
import { Section, type ScreenProps } from './hub-screens.js';

type Finding = Health['findings'][number];

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function TableOf(p: { t: HealthTable }): ReactNode {
  const cols: Column<string[]>[] = p.t.columns.map((title, i) => ({ key: String(i), title, render: (r) => <span className={i ? undefined : 'sp-mono'}>{r[i]}</span> }));
  return <Table label={p.t.title} rows={p.t.rows} rowKey={(r) => r.join('\u0000')} columns={cols} empty={<Empty title={`No ${p.t.title.toLowerCase()}`} />} />;
}

export function HealthScreen(props: ScreenProps): ReactNode {
  const ctx = props.ctx;
  const [health, setHealth] = useState<Health>();
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      setHealth(await readHealth(ctx.health?.() ?? [], ctx.devtools));
    } finally {
      setBusy(false);
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per open and per connection
  useEffect(() => {
    void refresh();
  }, [ctx.status]);

  const bundle = () => {
    if (!health) return;
    const facets = (ctx.session?.peerSchema?.facets ?? []).map((f) => ({ name: f.name, version: f.version }));
    const text = diagnosticsBundle(health, { endpoint: ctx.endpoint || ctx.hub?.url, transport: ctx.transport, facets, recorder: ctx.devtools });
    save(`diagnostics-${new Date(health.at).toISOString().replace(/[:.]/g, '-')}.json`, text);
  };

  const cols: Column<Finding>[] = [
    { key: 'level', title: '', render: (f) => <Badge tone={f.level === 'error' ? 'danger' : 'warn'}>{f.level}</Badge> },
    { key: 'subject', title: 'What', render: (f) => <span className="sp-mono">{f.subject}</span> },
    { key: 'message', title: 'Problem', render: (f) => <span>{f.message}</span> },
    { key: 'source', title: 'From', render: (f) => <span className="sp-muted">{f.source}</span> },
  ];
  const sources = health?.sources ?? [];

  return (
    <div className="sp-view-stack" data-screen="health">
      <Section
        title="Problems"
        count={health ? health.findings.length : null}
        end={
          <>
            <Button size="sm" onClick={() => void refresh()} disabled={busy}>
              Refresh
            </Button>
            <Button size="sm" onClick={bundle} disabled={!health}>
              Diagnostics bundle
            </Button>
          </>
        }
      >
        {!ctx.health ? <Callout tone="info">No integration on this hub reports its health.</Callout> : null}
        <Table
          label="Problems"
          rows={health?.findings ?? []}
          rowKey={(f) => `${f.source}\u0000${f.subject}\u0000${f.message}`}
          columns={cols}
          empty={<Empty title={health ? 'Nothing is wrong' : 'Reading…'} />}
        />
      </Section>
      {sources.flatMap((s) =>
        (s.report?.tables ?? []).map((t) => (
          <Section key={`${s.title}\u0000${t.title}`} title={`${s.title} · ${t.title}`} count={t.rows.length}>
            <TableOf t={t} />
          </Section>
        )),
      )}
    </div>
  );
}

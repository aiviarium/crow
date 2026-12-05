// The health page's model. Integrations offer what they know of the hub as health sources, under the capability
// `crow.health:<facet>` of the facet they mount for; the page reads every source, puts the findings that are errors
// first, so the cause of a failure reads before what follows from it, and collects a diagnostics bundle with every
// value whose key may name a secret redacted.

import type { CallRecord, Recorder } from './devtools.js';

/** One thing wrong. */
export interface HealthFinding {
  level: 'error' | 'warn';
  /** What it is about, such as "host studio" or "plugin docker". */
  subject: string;
  message: string;
}

/** A table a source shows under its title. */
export interface HealthTable {
  title: string;
  columns: string[];
  rows: string[][];
}

/** What a source read. */
export interface HealthReport {
  findings: HealthFinding[];
  tables: HealthTable[];
  /** Everything it read, for the diagnostics bundle. */
  raw: unknown;
}

/** What an integration offers under `crow.health:<facet>`. */
export interface HealthSource {
  title: string;
  read(): Promise<HealthReport>;
}

/** The capability a source is offered under, for the facet an integration mounts for. */
export const healthKey = (facet: string) => `crow.health:${facet}`;

/** A source's report, or why it could not be read. */
export interface SourceReport {
  title: string;
  report?: HealthReport;
  error?: string;
}

export interface Health {
  at: number;
  findings: (HealthFinding & { source: string })[];
  sources: SourceReport[];
  /** The page's own calls that failed lately, newest first. */
  calls: CallRecord[];
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Reads every source at once, errors first, then the page's failed calls. */
export async function readHealth(sources: readonly HealthSource[], recorder?: Recorder, now = Date.now): Promise<Health> {
  const reports = await Promise.all(
    sources.map(async (s): Promise<SourceReport> => {
      try {
        return { title: s.title, report: await s.read() };
      } catch (e) {
        return { title: s.title, error: messageOf(e) };
      }
    }),
  );
  const findings: Health['findings'] = [];
  for (const r of reports) {
    if (r.error) findings.push({ level: 'error', subject: r.title, message: `could not be read: ${r.error}`, source: r.title });
    for (const f of r.report?.findings ?? []) findings.push({ ...f, source: r.title });
  }
  const calls = [...(recorder?.calls() ?? [])].filter((c) => c.state === 'error').reverse().slice(0, 20);
  for (const c of calls.slice(0, 5)) findings.push({ level: 'warn', subject: `${c.facet} ${c.method}`, message: c.error ?? 'failed', source: 'This app' });
  findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return { at: now(), findings, sources: reports, calls };
}

const SECRET = /secret|token|password|passwd|credential|cookie|authorization|key/i;

/** v with the value of every key that may name a secret replaced by [redacted]. */
export function redact(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(redact);
  if (v instanceof Uint8Array) return Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('');
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'bigint') return v.toString();
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = SECRET.test(k) ? '[redacted]' : redact(x);
    return out;
  }
  return v;
}

/** What else the bundle holds beside the health: the app, the session and the schema. */
export interface BundleContext {
  app?: string;
  endpoint?: string;
  transport?: string;
  facets: { name: string; version?: string }[];
  recorder?: Recorder;
}

/** The diagnostics bundle, as JSON: versions, recent errors, facet and schema state and what each source read. */
export function diagnosticsBundle(h: Health, c: BundleContext): string {
  const bundle = {
    at: new Date(h.at).toISOString(),
    app: c.app,
    endpoint: c.endpoint,
    transport: c.transport,
    findings: h.findings,
    facets: c.facets,
    schemaChanges: c.recorder?.schemaChanges() ?? [],
    failedCalls: h.calls,
    sources: h.sources.map((s) => ({ title: s.title, error: s.error, read: s.report?.raw })),
  };
  return JSON.stringify(redact(bundle), null, 2);
}

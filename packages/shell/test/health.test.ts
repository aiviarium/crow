// The health page's model: sources read at once, errors first, and a bundle with secrets redacted.

import { describe, expect, test } from 'bun:test';
import { diagnosticsBundle, readHealth, redact, type HealthSource } from '../src/health.js';

const source = (title: string, findings: HealthSource extends { read(): Promise<infer R> } ? R : never): HealthSource => ({
  title,
  read: async () => findings,
});

describe('readHealth', () => {
  test('puts errors first, whatever source they come from, and reports a source that fails', async () => {
    const h = await readHealth(
      [
        source('Rookery', {
          findings: [
            { level: 'warn', subject: 'host studio', message: 'its rookeryd is behind' },
            { level: 'error', subject: 'host studio', message: 'the hub quarantined host.studio.x: no interface' },
          ],
          tables: [],
          raw: {},
        }),
        { title: 'Parrot', read: () => Promise.reject(new Error('unavailable')) },
      ],
      undefined,
      () => 1_000,
    );
    expect(h.findings.map((f) => [f.level, f.source, f.message])).toEqual([
      ['error', 'Rookery', 'the hub quarantined host.studio.x: no interface'],
      ['error', 'Parrot', 'could not be read: unavailable'],
      ['warn', 'Rookery', 'its rookeryd is behind'],
    ]);
  });
});

describe('the diagnostics bundle', () => {
  test('redacts every value whose key may name a secret, at any depth', () => {
    expect(redact({ host: 'studio', apiKey: 'made-up', nested: [{ token: 'x', address: '192.0.2.7' }] })).toEqual({
      host: 'studio',
      apiKey: '[redacted]',
      nested: [{ token: '[redacted]', address: '192.0.2.7' }],
    });
  });

  test('holds the findings, the facets and what each source read', async () => {
    const h = await readHealth([source('Rookery', { findings: [], tables: [], raw: { server: { version: '0.9.0', password: 'p' } } })], undefined, () => 0);
    const b = JSON.parse(diagnosticsBundle(h, { facets: [{ name: 'rookery.hosts', version: '1.0.0' }] }));
    expect(b.at).toBe('1970-01-01T00:00:00.000Z');
    expect(b.facets).toEqual([{ name: 'rookery.hosts', version: '1.0.0' }]);
    expect(b.sources).toEqual([{ title: 'Rookery', read: { server: { version: '0.9.0', password: '[redacted]' } } }]);
  });
});

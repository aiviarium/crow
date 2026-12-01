// @vitest-environment happy-dom
// The notice about modules blocked for an unknown publisher, and its Trust action.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import type { Connections, HubContext } from '../src/hub-ui.js';
import type { ModuleRejection } from '@aiviarium/sparrow-client';
import { mountTrustNotice, noticeText, trustQuestions } from '../src/trust-notice.js';
import { blockedModules, formatFingerprint, keyIdOf } from '../src/trust.js';

const KEY = 'ab'.repeat(32);
const settle = () => new Promise((r) => setTimeout(r, 0));

function ctxWith(over: Partial<Connections> = {}, remote = false): HubContext {
  const conn = {
    profiles: [
      { id: 'user:https://cloud.example', name: 'Cloud', kind: 'user-link', baseUrl: 'https://cloud.example', linkId: 'cloud' },
    ],
    peers: [],
    trustHubKeys: vi.fn(async () => {}),
    ...over,
  } as unknown as Connections;
  return { session: null, status: 'connected', transport: 'WT', hub: { name: 'Sparrow', remote }, connections: conn };
}

describe('blocked modules', () => {
  it('groups unknown_key rejections by hub and key', () => {
    const rej: ModuleRejection[] = [
      { facet: 'cloud/a', id: 'a.ui', version: '1', reason: 'unknown_key', keyId: 'k1' },
      { facet: 'cloud/b', id: 'b.ui', version: '1', reason: 'unknown_key', keyId: 'k1' },
      { facet: 'local.c', id: 'c.ui', version: '1', reason: 'unknown_key', keyId: 'k2' },
      { facet: 'cloud/d', id: 'd.ui', version: '1', reason: 'host_api_mismatch' },
    ];
    expect(blockedModules(rej, ['cloud'])).toEqual([
      { prefix: 'cloud/', keyId: 'k1', count: 2 },
      { prefix: '', keyId: 'k2', count: 1 },
    ]);
  });
});

describe('trust notice', () => {
  const disposers: (() => void)[] = [];
  afterEach(() => disposers.splice(0).forEach((d) => d()));

  it('names the hub and the fingerprint, and trusts the advertised key in one click', async () => {
    const id = await keyIdOf(KEY);
    const ctx = ctxWith({
      profiles: [{ id: 'user:https://cloud.example', name: 'Cloud', kind: 'user-link', baseUrl: 'https://cloud.example', linkId: 'cloud', pendingKeys: [KEY], publisher: 'Acme' }],
    });
    const rejected: ModuleRejection[] = [
      { facet: 'cloud/a', id: 'a.ui', version: '1', reason: 'unknown_key', keyId: id },
      { facet: 'cloud/b', id: 'b.ui', version: '1', reason: 'unknown_key', keyId: id },
    ];
    const qs = await trustQuestions(ctx, rejected);
    expect(qs).toEqual([expect.objectContaining({ profileId: 'user:https://cloud.example', hub: 'Cloud', count: 2, keys: [KEY], publisher: 'Acme' })]);
    expect(noticeText(qs[0]!)).toBe(`2 modules from Cloud are blocked: unknown publisher ${formatFingerprint(id)}`);

    let list = rejected;
    const n = mountTrustNotice(ctx, () => list);
    disposers.push(n.dispose);
    await vi.waitFor(() => {
      flush();
      expect(document.querySelector('[data-trust-notice]')?.textContent).toContain('2 modules from Cloud are blocked');
    });
    const trust = [...document.querySelectorAll<HTMLButtonElement>('[data-trust-notice] button')].find((b) => b.textContent?.includes('Trust'))!;
    list = [];
    trust.click();
    await settle();
    expect(ctx.connections!.trustHubKeys).toHaveBeenCalledWith('user:https://cloud.example', KEY, id);
    await vi.waitFor(() => {
      flush();
      expect(document.querySelector('[data-trust-notice]')).toBeNull();
    });
  });

  it('asks for the key when the hub advertises none, and passes the key id along for checking', async () => {
    const id = await keyIdOf(KEY);
    const trustHubKeys = vi.fn(async (_p: string, k: string) => {
      if (k !== KEY) throw new Error('that key does not sign these modules');
    });
    const ctx = ctxWith({ activeProfileId: 'direct:https://hub.example', profiles: [{ id: 'direct:https://hub.example', name: 'Hub', kind: 'direct', baseUrl: 'https://hub.example' }], trustHubKeys }, true);
    const n = mountTrustNotice(ctx, () => [{ facet: 'acme.a', id: 'a.ui', version: '1', reason: 'unknown_key', keyId: id }]);
    disposers.push(n.dispose);
    await vi.waitFor(() => {
      flush();
      expect(document.querySelector('[data-trust-notice]')?.textContent).toContain('1 module from Hub is blocked');
    });
    [...document.querySelectorAll<HTMLButtonElement>('[data-trust-notice] button')].find((b) => b.textContent?.includes('Trust'))!.click();
    await vi.waitFor(() => {
      flush();
      expect(document.querySelector<HTMLInputElement>('#sp-trust-key')).not.toBeNull();
    });
    const input = document.querySelector<HTMLInputElement>('#sp-trust-key')!;
    const submit = () => input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    input.value = 'cd'.repeat(32);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    submit();
    await vi.waitFor(() => {
      flush();
      expect(document.body.textContent).toContain('that key does not sign these modules');
    });
    input.value = KEY;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    submit();
    await settle();
    expect(trustHubKeys).toHaveBeenLastCalledWith('direct:https://hub.example', KEY, id);
  });
});

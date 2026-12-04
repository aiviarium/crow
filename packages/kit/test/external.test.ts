// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { openWeb, webUrl } from '../src/external.js';

afterEach(() => vi.restoreAllMocks());

describe('web addresses', () => {
  test('http and https are kept, anything else is not', () => {
    expect(webUrl('https://example.test/run/1')).toBe('https://example.test/run/1');
    expect(webUrl(' http://example.test ')).toBe('http://example.test/');
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'blob:https://example.test/1', '//example.test', '/run/1', 'example.test', '', undefined, null])
      expect(webUrl(bad)).toBeUndefined();
  });

  test('only a web address is opened', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(openWeb('javascript:alert(1)')).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(openWeb('https://example.test/run/1')).toBe(true);
    expect(open).toHaveBeenCalledWith('https://example.test/run/1', '_blank', 'noopener,noreferrer');
  });
});

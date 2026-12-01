// The icon table: Lucide icons generated into src/icon-data.ts (scripts/gen-icons.mjs).
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as lucide from 'lucide';
import { describe, expect, it } from 'vitest';
import { ICONS } from '../src/common.js';
import { ICON_ALIASES, ICON_SVG } from '../src/icon-data.js';
import { ALIASES, NAMES } from '../scripts/icons.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const pascal = (name: string) => name.replace(/(^|-)([a-z0-9])/g, (_m, _d, c: string) => c.toUpperCase());

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.(ts|tsx)$/.test(e.name) && e.name !== 'icon-data.ts') yield p;
  }
}

describe('icons', () => {
  it('is generated from the current list', () => {
    expect(Object.keys(ICON_SVG).sort()).toEqual([...new Set(NAMES as string[])].sort());
    expect(ICON_ALIASES).toEqual(ALIASES);
  });

  it('draws each icon as Lucide does', () => {
    const lib = lucide as unknown as Record<string, [string, Record<string, string>][]>;
    for (const name of Object.keys(ICON_SVG)) {
      const node = lib[pascal(name)]!;
      expect(ICON_SVG[name]).toBe(node.map(([tag, a]) => `<${tag} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join(''));
    }
  });

  it('keeps the older names, drawing the Lucide icon they stand for', () => {
    expect(ICONS.logout).toBe(ICON_SVG['log-out']);
    expect(ICONS.overview).toBe(ICON_SVG['layout-dashboard']);
    expect(ICONS.more).toBe(ICON_SVG.ellipsis);
  });

  it('has every icon the client names', () => {
    const named = new Set<string>();
    const patterns = [/\bicon\(\s*'([a-z0-9-]+)'/g, /\bicon[=:]\s*["']([a-z0-9-]+)["']/g, /<(?:Ic|Icon) name="([a-z0-9-]+)"/g, /icon \?\? '([a-z0-9-]+)'/g];
    for (const file of files(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const re of patterns) for (const m of text.matchAll(re)) for (const g of m.slice(1)) if (g) named.add(g);
    }
    expect(named.size).toBeGreaterThan(20);
    expect([...named].filter((n) => !ICONS[n])).toEqual([]);
  });
});

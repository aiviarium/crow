// The token lint (scripts/lint-tokens.mjs) and the token sets in src/tokens.css.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lintGreys, lintPaths, lintSource } from '../scripts/lint-tokens.mjs';

const UI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const rules = (file: string, text: string) => lintSource(file, text).map((f) => f.rule);

describe('lint-tokens', () => {
  it('flags hex, rgb and hsl colours in CSS and TSX', () => {
    expect(rules('a.css', '.a { color: #fff; background: rgba(0,0,0,.5); border-color: hsl(10 20% 30%) }')).toEqual(['colour', 'colour', 'colour']);
    expect(rules('a.tsx', `<svg fill="#A1A1AA" style={{ background: "rgb(1,2,3)" }} />`)).toEqual(['colour', 'colour']);
  });

  it('flags named colours only where a colour is expected', () => {
    expect(rules('a.css', '.a { color: white; border: 1px solid red; background: none }')).toEqual(['colour', 'colour']);
    expect(rules('a.css', ".a { content: 'white'; font-family: black-sans; white-space: nowrap }")).toEqual([]);
    expect(rules('a.tsx', `<div style={{ color: "gray" }} />`)).toEqual(['colour']);
  });

  it('allows tokens, transparent, currentColor and color-mix of tokens', () => {
    expect(rules('a.css', '.a { color: var(--sp-text); background: color-mix(in srgb, var(--sp-accent) 20%, transparent); fill: none; stroke: currentColor }')).toEqual([]);
  });

  it('flags literal radii and accepts tokens, zero and calc of tokens', () => {
    expect(rules('a.css', '.a { border-radius: 6px }')).toEqual(['radius']);
    expect(rules('a.css', '.a { border-top-left-radius: 50%; border-radius: 999px }')).toEqual(['radius', 'radius']);
    expect(rules('a.css', '.a { border-radius: var(--sp-radius); border-radius: 0; border-radius: calc(var(--sp-radius-md) - 1px) }')).toEqual([]);
    expect(rules('a.tsx', `<div style={{ "border-radius": "4px", borderRadius: 8 }} />`)).toEqual(['radius', 'radius']);
  });

  it('flags literal font sizes and the font shorthand, and accepts tokens and inherit', () => {
    expect(rules('a.css', '.a { font-size: 12px; font: 500 13px/16px var(--sp-font) }')).toEqual(['font-size', 'font-size']);
    expect(rules('a.tsx', `<span style={{ fontSize: 12 }} /><span style="font-size: 0.8rem" />`)).toEqual(['font-size', 'font-size']);
    expect(rules('a.css', '.a { font-size: inherit; font: inherit; font-size: var(--sp-fs-body); font-weight: 600; line-height: 20px }')).toEqual([]);
  });

  it('ignores comments, ids and issue numbers, and respects the ignore markers', () => {
    expect(rules('a.css', '/* color: #fff; border-radius: 4px */\n#header { top: 0 }\n.a { color: var(--sp-text) }')).toEqual([]);
    expect(rules('a.tsx', `// fill="#fff"\n<a href="#" />`)).toEqual([]);
    expect(rules('a.tsx', `<Rows label="Merged PR #418" sub="#418 fixes the runner" />`)).toEqual([]);
    expect(rules('a.css', '.a { color: #123 }')).toEqual(['colour']);
    expect(rules('a.css', '.a { color: #fff } /* lint-tokens-ignore */')).toEqual([]);
    expect(rules('a.css', '/* lint-tokens-ignore-next-line */\n.a { color: #fff }')).toEqual([]);
  });

  it('flags native title tooltips on elements, not component props', () => {
    expect(rules('a.tsx', '<span className="x" title={name}>{name}</span>')).toEqual(['title']);
    expect(rules('a.tsx', '<button\n  type="button"\n  title="Close"\n/>')).toEqual(['title']);
    expect(rules('a.ts', 'el.title = label;\nb.setAttribute("title", label);')).toEqual(['title', 'title']);
    expect(rules('a.tsx', '<Dialog title="Rename" />\n<Empty icon={<Icon name="x" />} title="Nothing" />')).toEqual([]);
    expect(rules('a.tsx', '<iframe title="Preview" />\nconst a = { title: "x" };\ndocument.title = name;\nif (a.title === b) {}')).toEqual([]);
  });

  it('reports the line of the finding', () => {
    const [f] = lintSource('a.css', '.a {}\n.b {}\n.c { color: #abcdef }');
    expect(f).toMatchObject({ line: 3, rule: 'colour' });
  });

  it('fails a tinted grey in tokens.css', () => {
    expect(lintGreys('tokens.css', '  --sp-bg: #0c0c0d;\n  --sp-text: #ededed;\n  --sp-line: rgba(255, 250, 255, 0.1);\n  --sp-ok: #3fcf8e;').map((f) => f.line)).toEqual([1, 3]);
  });

  it('finds nothing in the client UI', () => {
    const findings = lintPaths([UI]);
    expect(findings.map((f) => `${f.file}:${f.line} ${f.message}`)).toEqual([]);
  });
});

describe('tokens', () => {
  const tokens = readFileSync(join(UI, 'tokens.css'), 'utf8');
  const block = (selector: string): Map<string, string> => {
    const start = tokens.indexOf(`${selector} {`);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = tokens.slice(start, tokens.indexOf('}', start));
    return new Map([...body.matchAll(/(--sp-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  };

  it('gives the light theme a value for every token the dark one sets', () => {
    const dark = block(':root, [data-theme="dark"]');
    const light = block('[data-theme="light"]');
    expect([...light.keys()].sort()).toEqual([...dark.keys()].sort());
    expect(dark.get('--sp-scheme')).toBe('dark');
    expect(light.get('--sp-scheme')).toBe('light');
  });

  it('keeps the accent out of the theme sets, so an override survives a theme change', () => {
    expect(block(':root, [data-theme="dark"]').has('--sp-accent')).toBe(false);
    expect(block('[data-theme="light"]').has('--sp-accent')).toBe(false);
    expect(block(':root').get('--sp-accent')).toBe('#8f8ffa');
  });

  it('makes accent text readable on the light theme, for the default accent and light ones a user might pick', () => {
    // --sp-accent-text is the accent with --sp-accent-ink of black mixed in (sRGB), on the light backgrounds.
    const light = block('[data-theme="light"]');
    const dark = block(':root, [data-theme="dark"]');
    expect(block(':where(.sp-ui), [data-theme]').get('--sp-accent-text')).toBe('color-mix(in srgb, var(--sp-accent), black var(--sp-accent-ink))');
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: number[], b: number[]) => {
      const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    const inked = (accent: string, ink: string) => rgb(accent).map((v) => Math.round(v * (1 - parseFloat(ink) / 100)));
    for (const accent of [block(':root').get('--sp-accent')!, '#ffd60a', '#22d3ee', '#4ade80', '#ffffff']) {
      for (const bg of ['--sp-bg', '--sp-surface', '--sp-field']) {
        expect(contrast(inked(accent, light.get('--sp-accent-ink')!), rgb(light.get(bg)!)), `${accent} on light ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    const def = block(':root').get('--sp-accent')!;
    for (const bg of ['--sp-bg', '--sp-surface', '--sp-raised']) {
      expect(contrast(inked(def, dark.get('--sp-accent-ink')!), rgb(dark.get(bg)!)), `default accent on dark ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps code colours readable on every background code sits on, in both themes', () => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string) => {
      const [lo, hi] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => x - y);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    for (const [name, theme] of [['dark', block(':root, [data-theme="dark"]')], ['light', block('[data-theme="light"]')]] as const) {
      for (const k of ['k', 's', 'f', 't', 'n', 'c', 'p']) {
        const fg = theme.get(`--sp-syn-${k}`);
        expect(fg, `--sp-syn-${k} in ${name}`).toMatch(/^#[0-9a-f]{6}$/);
        for (const bg of ['--sp-bg', '--sp-surface', '--sp-field']) {
          expect(contrast(fg!, theme.get(bg)!), `--sp-syn-${k} on ${name} ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('works out the accent family on every part root, from whatever accent is in effect there', () => {
    const derived = block(':where(.sp-ui), [data-theme]');
    expect(derived.get('--sp-focus')).toContain('var(--sp-accent-text)');
    expect(derived.get('--sp-accent-soft')).toContain('var(--sp-accent)');
  });

  const readStyles = () =>
    readdirSync(join(UI, 'styles'))
      .filter((f) => f.endsWith('.css'))
      .sort()
      .map((f) => readFileSync(join(UI, 'styles', f), 'utf8'))
      .join('\n');

  it('declares the layer order before anything else and imports the tokens into their layer', () => {
    const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, '').trim();
    expect(css.startsWith('@layer base-ui, reset, tokens, components, app, theme, user;')).toBe(true);
    expect(css).toContain('@import "./tokens.css" layer(tokens);');
  });

  it('uses only tokens that exist', () => {
    const css = readStyles();
    const defined = new Set([...tokens.matchAll(/(--sp-[a-z0-9-]+):/g), ...css.matchAll(/(--sp-[a-z0-9-]+):/g)].map((m) => m[1]));
    const used = new Set([...css.matchAll(/var\((--sp-[a-z0-9-]+)/g)].map((m) => m[1]));
    expect([...used].filter((t) => !defined.has(t))).toEqual([]);
  });
});

describe('stylesheets', () => {
  // :where() takes a forgiving list: a pseudo-element inside it is dropped without a word, and with it the whole rule
  // when it was the only selector. The pseudo-element goes after the :where(), as in `:where(.a)::placeholder`.
  it('put no pseudo-element inside :where()', () => {
    const dir = join(UI, 'styles');
    const bad = readdirSync(dir)
      .filter((f) => f.endsWith('.css'))
      .flatMap((f) =>
        readFileSync(join(dir, f), 'utf8')
          .split('\n')
          .flatMap((line, i) => (/:where\([^)]*::/.test(line) ? [`${f}:${i + 1}`] : [])),
      );
    expect(bad).toEqual([]);
  });
});

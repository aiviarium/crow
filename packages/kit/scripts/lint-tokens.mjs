#!/usr/bin/env node
// Fails when a .css, .ts or .tsx file has a hard-coded colour, radius or font size instead of a --sp-* token, when
// a grey in tokens.css is tinted (red, green and blue not equal), or when an element gets a native `title` tooltip,
// which opens late, on its own side and in the browser's look; the kit's tips (data-tip, tip()) replace it.
//
//   node scripts/lint-tokens.mjs [path ...] [--exclude name,name]
//
// Paths may be files or folders (default: src). A hub module can run it on its own folders. tokens.css is where
// the literals live and is skipped by name, as are tests and .d.ts files. A line opts out with
// `lint-tokens-ignore`, or the next line with `lint-tokens-ignore-next-line`.
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @typedef {{ file: string, line: number, column: number, rule: 'colour' | 'radius' | 'font-size' | 'tint' | 'title', message: string, snippet: string }} Finding */

const EXTENSIONS = new Set(['.css', '.tsx', '.jsx', '.ts']);
export const DEFAULT_EXCLUDES = ['tokens.css'];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage']);

const NAMED_COLOURS = new Set(
  'white black red green blue yellow orange purple pink gray grey silver gold cyan magenta lime navy teal maroon olive aqua fuchsia brown coral crimson indigo violet salmon tan khaki beige ivory lavender orchid plum tomato turquoise azure bisque chocolate firebrick gainsboro honeydew linen moccasin peru sienna snow wheat'.split(
    ' ',
  ),
);
const COLOUR_PROP = /(^|-)color$|^background|^fill$|^stroke$|^border|^outline|shadow|^column-rule/;
const COLOUR_FN = /(?<![\w-])(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|device-cmyk)\(/g;
const HEX = /(?<![\w&#-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g;
const NUMBER_UNIT = /(?<![\w.-])(?:\d+\.?\d*|\.\d+)(px|rem|em|pt|vw|vh|ch|%)(?![\w-])/;
const RADIUS_PROP = /^border(-(top|bottom)-(left|right)|-(start|end)-(start|end))?-radius$/;
const CSS_WIDE = /^(inherit|initial|unset|revert|revert-layer|none|transparent|currentcolor)$/i;

/** An issue or pull request number in prose ("PR #418"), not a colour. */
function issueNumber(line, at, hex) {
  if (!/^#\d{3,4}$/.test(hex)) return false;
  return /\w\s+$/.test(line.slice(0, at)) || /^\s+\w/.test(line.slice(at + hex.length));
}

const kebab = (prop) => prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Blanks out comments but keeps line breaks, so reported line numbers stay right. */
function stripComments(text, css) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  if (!css) out = out.replace(/(^|[\s;,{(])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));
  return out;
}

const zeroOrKeyword = (value) =>
  value
    .trim()
    .split(/[\s/]+/)
    .every((part) => part === '' || part === '0' || /^0(px|rem|em|%)$/.test(part) || CSS_WIDE.test(part));

const TITLE_MESSAGE = 'native title tooltip; use data-tip or tip() (a control named by aria-label gets its tip by itself)';
// Elements whose title is their accessible name rather than a tooltip.
const TITLE_NAMED = new Set(['iframe', 'abbr']);

/** Native title attributes on DOM elements: `<span title=...>` in JSX, `el.title = ...`, `setAttribute('title', ...)`. */
function titles(text) {
  /** @type {{ at: number }[]} */
  const out = [];
  for (const m of text.matchAll(/(?<=\s)title=(?=["'{])/g)) {
    const at = m.index ?? 0;
    const before = text.slice(0, at);
    const open = before.lastIndexOf('<');
    const tag = before.slice(open).match(/^<([A-Za-z][\w.]*)/);
    // A nested element closed in between means title belongs to an outer component's props.
    if (!tag || /\/>|<\//.test(before.slice(open)) || !/^[a-z]/.test(tag[1]) || TITLE_NAMED.has(tag[1])) continue;
    out.push({ at });
  }
  for (const m of text.matchAll(/(?<![\w$])(?!document\b)[\w$]+\.title\s*=(?!=)|setAttribute\(\s*["']title["']/g)) out.push({ at: m.index ?? 0 });
  return out;
}

/** @returns {Finding[]} */
export function lintSource(file, text) {
  const css = extname(file) === '.css';
  const original = text.split('\n');
  const lines = stripComments(text, css).split('\n');
  /** @type {Finding[]} */
  const findings = [];
  const ignored = (index) =>
    /lint-tokens-ignore(?!-next-line)/.test(original[index] ?? '') || /lint-tokens-ignore-next-line/.test(original[index - 1] ?? '');
  const add = (index, column, rule, message) => {
    if (ignored(index)) return;
    findings.push({ file, line: index + 1, column: column + 1, rule, message, snippet: (original[index] ?? '').trim().slice(0, 140) });
  };

  lines.forEach((line, index) => {
    for (const m of line.matchAll(HEX)) {
      if (issueNumber(line, m.index ?? 0, m[0])) continue;
      add(index, m.index ?? 0, 'colour', `hard-coded colour ${m[0]}; use a colour token (var(--sp-...))`);
    }
    for (const m of line.matchAll(COLOUR_FN)) add(index, m.index ?? 0, 'colour', `${m[1]}() colour; use a colour token (var(--sp-...))`);
    // Declarations: CSS `prop: value;` and TS/TSX `prop: "value"`, `prop="value"`, `prop={...}`.
    const cssDecl = /()([A-Za-z][A-Za-z-]*)\s*:\s*()()()([^;}"'`\n]+)/g;
    const tsxDecl = /(["']?)([A-Za-z][A-Za-z-]*)\1\s*[:=]\s*(?:\{\s*)?(?:"([^"]*)"|'([^']*)'|`([^`]*)`|((?![{"'`])[^;},\n]+))/g;
    const seen = new Set();
    const matches = css ? [...line.matchAll(cssDecl)] : [...line.matchAll(tsxDecl), ...line.matchAll(cssDecl)];
    for (const m of matches) {
      const prop = kebab(m[2]);
      const value = (m[3] || m[4] || m[5] || m[6] || '').trim();
      const at = m.index ?? 0;
      if (seen.has(`${prop}|${value}`)) continue;
      seen.add(`${prop}|${value}`);
      if (RADIUS_PROP.test(prop)) {
        if (!value.includes('var(') && !zeroOrKeyword(value) && /\d/.test(value))
          add(index, at, 'radius', `hard-coded radius ${value}; use var(--sp-radius-xs|sm|md|lg|xl|2xl|full) or var(--sp-radius)`);
      } else if (prop === 'font-size') {
        if (!value.includes('var(') && !CSS_WIDE.test(value) && (NUMBER_UNIT.test(value) || /^\d+\.?\d*$/.test(value)))
          add(index, at, 'font-size', `hard-coded font size ${value}; use a type token (var(--sp-fs-...))`);
      } else if (prop === 'font') {
        const literal = value.replace(/var\([^)]*\)/g, '');
        if (!CSS_WIDE.test(value) && /(?<![\w.-])\d+\.?\d*(px|rem|em|pt)(?![\w-])/.test(literal))
          add(index, at, 'font-size', `hard-coded font size in the font shorthand "${value}"; use font-size: var(--sp-fs-...)`);
      } else if (COLOUR_PROP.test(prop)) {
        for (const word of value.split(/[\s,()/]+/)) {
          if (NAMED_COLOURS.has(word.toLowerCase())) add(index, at, 'colour', `named colour ${word}; use a colour token (var(--sp-...))`);
        }
      }
    }
  });
  if (!css) {
    const stripped = stripComments(text, false);
    for (const { at } of titles(stripped)) {
      const before = stripped.slice(0, at);
      const index = before.split('\n').length - 1;
      add(index, at - before.lastIndexOf('\n') - 1, 'title', TITLE_MESSAGE);
    }
  }
  return findings;
}

/** The greys of tokens.css: every surface, line and text token is neutral, red = green = blue. */
const GREY_TOKEN = /^\s*(--sp-(?:bg|surface|raised(?:-hover)?|field|hover|active|fill-faint|line(?:-[a-z]+)?|text(?:-\d)?|selection))\s*:\s*([^;]+);/;

/** @returns {Finding[]} */
export function lintGreys(file, text) {
  /** @type {Finding[]} */
  const out = [];
  text.split('\n').forEach((line, index) => {
    const m = line.match(GREY_TOKEN);
    if (!m) return;
    const value = m[2].trim();
    let rgb;
    const hex = value.match(/^#([0-9a-fA-F]{6})$/);
    if (hex) rgb = [0, 2, 4].map((i) => Number.parseInt(hex[1].slice(i, i + 2), 16));
    const fn = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (fn) rgb = [fn[1], fn[2], fn[3]].map(Number);
    if (!rgb || (rgb[0] === rgb[1] && rgb[1] === rgb[2])) return;
    out.push({ file, line: index + 1, column: 1, rule: 'tint', message: `${m[1]} is ${value}, a tinted grey; the greys are neutral (red = green = blue)`, snippet: line.trim().slice(0, 140) });
  });
  return out;
}

function collect(path, excludes, checked, all) {
  if (statSync(path).isDirectory()) {
    for (const entry of readdirSync(path)) if (!SKIP_DIRS.has(entry)) collect(join(path, entry), excludes, checked, all);
    return;
  }
  const name = basename(path);
  if (!EXTENSIONS.has(extname(path)) || name.endsWith('.d.ts') || /\.(test|spec)\.[tj]sx?$/.test(name)) return;
  all.push(path);
  if (!excludes.has(name)) checked.push(path);
}

/** @returns {Finding[]} */
export function lintPaths(paths, exclude = DEFAULT_EXCLUDES) {
  const checked = [];
  const all = [];
  for (const p of paths) collect(resolve(p), new Set(exclude), checked, all);
  const set = new Set(checked);
  return all.sort().flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return [...(set.has(file) ? lintSource(file, text) : []), ...(basename(file) === 'tokens.css' ? lintGreys(file, text) : [])];
  });
}

// Run directly or through the package's sparrow-lint-tokens bin (a symlink).
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const paths = [];
  let exclude = DEFAULT_EXCLUDES;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--exclude') exclude = [...DEFAULT_EXCLUDES, ...(args[++i] ?? '').split(',').filter(Boolean)];
    else paths.push(args[i]);
  }
  if (paths.length === 0) paths.push('src');
  const findings = lintPaths(paths, exclude);
  for (const f of findings) console.error(`${f.file.replace(`${process.cwd()}/`, '')}:${f.line}:${f.column}  ${f.rule}  ${f.message}\n    ${f.snippet}`);
  if (findings.length > 0) {
    const values = findings.filter((f) => f.rule !== 'title').length;
    if (values > 0) console.error(`\n${values} hard-coded value${values === 1 ? '' : 's'}. Use the --sp-* tokens (packages/kit/src/tokens.css).`);
    if (values < findings.length) console.error(`\n${findings.length - values} native title${findings.length - values === 1 ? '' : 's'}. Use data-tip or tip() from @crow/kit.`);
    process.exit(1);
  }
  console.log(`lint-tokens ok (${paths.join(', ')})`);
}

// After tsc: concatenates the stylesheets, copies tokens, marks and xterm's stylesheet next to the compiled modules
// (they load them by URL), and bundles the shared runtime (React 19, Base UI, cmdk, resizable-panels,
// xterm) into dist/runtime with the import map a page needs to serve it (docs/ui.md section 1).
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');
const runtime = join(dist, 'runtime');
const require = createRequire(import.meta.url);

mkdirSync(dist, { recursive: true });

const stylesDir = join(src, 'styles');
if (existsSync(stylesDir)) {
  const cssFiles = readdirSync(stylesDir)
    .filter((f) => f.endsWith('.css'))
    .sort();
  const combined = cssFiles.map((f) => readFileSync(join(stylesDir, f), 'utf8')).join('\n');
  writeFileSync(join(dist, 'sparrow-ui.css'), combined);
} else if (existsSync(join(src, 'sparrow-ui.css'))) {
  cpSync(join(src, 'sparrow-ui.css'), join(dist, 'sparrow-ui.css'));
}

cpSync(join(src, 'tokens.css'), join(dist, 'tokens.css'));
cpSync(join(src, 'brand'), join(dist, 'brand'), { recursive: true });
cpSync(join(dirname(require.resolve('@xterm/xterm/package.json')), 'css', 'xterm.css'), join(dist, 'xterm.css'));

// The runtime: one build with code splitting, so every entry shares one copy of React.
const baseUi = require('@base-ui/react/package.json');
const entries = {
  react: 'react',
  'react/jsx-runtime': 'react/jsx-runtime',
  'react-dom': 'react-dom',
  'react-dom/client': 'react-dom/client',
  'base-ui/index': '@base-ui/react',
  cmdk: 'cmdk',
  'react-resizable-panels': 'react-resizable-panels',
};
for (const sub of Object.keys(baseUi.exports)) {
  if (
    sub === '.' ||
    sub.includes('*') ||
    sub.endsWith('.json') ||
    sub.endsWith('.css') ||
    sub.startsWith('./internals') ||
    sub.startsWith('./unstable-')
  ) {
    continue;
  }
  entries[`base-ui/${sub.slice(2)}`] = `@base-ui/react/${sub.slice(2)}`;
}
// sparrow.terminal@1's emulator, loaded only when a terminal mounts.
for (const m of ['xterm', 'addon-fit', 'addon-search', 'addon-unicode-graphemes', 'addon-webgl']) {
  entries[`xterm/${m}`] = `@xterm/${m}`;
}

// React and react-dom ship as CommonJS, and esbuild turns a CommonJS entry into an ES module with only a default
// export, so `import { useState } from 'react'` would fail in the browser. Each of them gets a small ES entry that
// names every export it has.
const commonJs = new Set(['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client']);
const esEntries = {
  name: 'es-entries',
  setup(b) {
    b.onResolve({ filter: /^es-entry:/ }, (args) => ({ path: args.path.slice('es-entry:'.length), namespace: 'es-entry' }));
    b.onLoad({ filter: /.*/, namespace: 'es-entry' }, (args) => {
      const names = Object.keys(require(args.path)).filter((n) => n !== 'default' && /^[A-Za-z_$][\w$]*$/.test(n));
      return {
        contents: `import m from ${JSON.stringify(args.path)};\nexport const { ${names.join(', ')} } = m;\nexport default m;\n`,
        resolveDir: root,
        loader: 'js',
      };
    });
  },
};

rmSync(runtime, { recursive: true, force: true });
await build({
  absWorkingDir: root,
  entryPoints: Object.fromEntries(Object.entries(entries).map(([out, spec]) => [out, commonJs.has(spec) ? `es-entry:${spec}` : spec])),
  plugins: [esEntries],
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['browser', 'production'],
  target: 'es2022',
  minify: true,
  legalComments: 'linked',
  outdir: runtime,
  chunkNames: 'chunks/[name]-[hash]',
  logLevel: 'warning',
});

const map = {};
for (const [out, spec] of Object.entries(entries)) map[spec] = `./${out}.js`;
writeFileSync(join(runtime, 'importmap.json'), `${JSON.stringify({ imports: map }, null, 2)}\n`);
console.log(`kit: runtime: ${Object.keys(entries).length} entries in dist/runtime`);

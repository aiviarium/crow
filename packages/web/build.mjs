// Builds the web client into dist/. Build the packages first (bun run build at the repository root).
//
//   node build.mjs              into dist/
//   node build.mjs --out <dir>  into <dir> instead
//
// The build says which release it is, and what it provides and requires of a hub, in version.json: Crow's release
// manifest (manifest.mjs), which the release also publishes as release.json.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { importMap, integrationsModule, libTree, webDir, withImportMap } from './lib.mjs';
import { manifest } from './manifest.mjs';

const outArg = process.argv.indexOf('--out');
if (outArg > 0 && !process.argv[outArg + 1]) {
  console.error('--out needs a directory.');
  process.exit(1);
}
const out = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(webDir, 'dist');

const tree = libTree();
for (const [prefix, dir] of tree) {
  if (!existsSync(dir)) {
    console.error(`${dir} (for ${prefix}) is missing: bun run build at the repository root first.`);
    process.exit(1);
  }
}

// The packages go into lib.next and take lib's place at the end, so a page served from `out` while it builds (the
// desktop app's dev mode) finds the old files or the new ones, never none.
mkdirSync(out, { recursive: true });
const next = join(out, 'lib.next');
rmSync(next, { recursive: true, force: true });
const shipped = (src) => !src.endsWith('.map') && !src.endsWith('.d.ts');
// Most specific first in libTree, so a directory inside another (the kit's runtime) is left out of its parent.
const nested = new Set(tree.map(([, dir]) => dir));
for (const [prefix, dir] of tree) {
  const inner = [...nested].filter((d) => d !== dir && d.startsWith(dir + '/'));
  cpSync(dir, join(next, prefix.replace(/^\/lib\//, '')), { recursive: true, filter: (src) => shipped(src) && !inner.some((d) => src === d || src.startsWith(d + '/')) });
}

rmSync(join(out, 'lib.old'), { recursive: true, force: true });
if (existsSync(join(out, 'lib'))) renameSync(join(out, 'lib'), join(out, 'lib.old'));
renameSync(next, join(out, 'lib'));
rmSync(join(out, 'lib.old'), { recursive: true, force: true });

const map = importMap();
writeFileSync(join(out, 'index.html'), withImportMap(readFileSync(join(webDir, 'page', 'index.html'), 'utf8'), map));
for (const f of ['host.js', 'integrations.js']) cpSync(join(webDir, 'page', f), join(out, f));
writeFileSync(join(out, 'integrations.gen.js'), integrationsModule());
mkdirSync(join(out, 'playground'), { recursive: true });
writeFileSync(join(out, 'playground', 'index.html'), withImportMap(readFileSync(join(out, 'lib', 'crow', 'shell', 'playground', 'index.html'), 'utf8'), map));
writeFileSync(join(out, 'version.json'), `${JSON.stringify(manifest(), null, 2)}\n`);
console.log(`web: built ${out}`);

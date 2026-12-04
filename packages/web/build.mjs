// Builds the web client into dist/. Build the packages first (bun run build at the repository root).
//
//   node build.mjs              into dist/
//   node build.mjs --out <dir>  into <dir> instead
//
// The build says which release it is in version.json: $CROW_VERSION, which the release sets from its tag, or the
// version in package.json. A hub shows it, and a client compares it with the one it ships.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { importMap, integrations, integrationsModule, libTree, webDir, withImportMap } from './lib.mjs';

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
// The documents of the interfaces integrations are mounted for (interface.cbor beside an integration's index.js). The
// desktop app's local hub loads them, so the claims of facets it passes on from a remote hub reach the page.
rmSync(join(out, 'interfaces'), { recursive: true, force: true });
mkdirSync(join(out, 'interfaces'), { recursive: true });
for (const i of integrations()) {
  const doc = join(i.dir, 'interface.cbor');
  if (existsSync(doc)) cpSync(doc, join(out, 'interfaces', `${i.short}.cbor`));
}
mkdirSync(join(out, 'playground'), { recursive: true });
writeFileSync(join(out, 'playground', 'index.html'), withImportMap(readFileSync(join(out, 'lib', 'crow', 'shell', 'playground', 'index.html'), 'utf8'), map));
const version = process.env.CROW_VERSION || JSON.parse(readFileSync(join(webDir, 'package.json'), 'utf8')).version;
writeFileSync(join(out, 'version.json'), `${JSON.stringify({ name: 'crow-web', version })}\n`);
console.log(`web: built ${out}`);

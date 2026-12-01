// After tsc: compiles the .jsx tsc leaves for .tsx sources with Solid's compiler, and copies the playground's page
// and stylesheet (whoever serves the page fills in its import map).
import { transform } from '@solidjs/compiler';
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

let compiled = 0;
for (const file of [...walk(dist)]) {
  if (!file.endsWith('.jsx')) continue;
  const source = readFileSync(file, 'utf8').replace(/\n\/\/# sourceMappingURL=.*\n?$/, '\n');
  writeFileSync(file.replace(/\.jsx$/, '.js'), transform(source, { filename: file, generate: 'dom', moduleName: '@solidjs/web' }).code);
  rmSync(file);
  rmSync(`${file}.map`, { force: true });
  compiled++;
}
for (const f of ['index.html', 'playground.css']) cpSync(join(root, 'src', 'playground', f), join(dist, 'playground', f));
console.log(`shell: compiled ${compiled} Solid files`);

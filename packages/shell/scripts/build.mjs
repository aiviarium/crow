// After tsc: copies the playground's page and stylesheet (whoever serves the page fills in its import map).
import { cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

for (const f of ['index.html', 'playground.css', 'wallpaper.svg']) cpSync(join(root, 'src', 'playground', f), join(dist, 'playground', f));
console.log('shell: copied playground assets');

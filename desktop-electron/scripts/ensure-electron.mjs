// Downloads Electron's binary when node_modules/electron has none. npm skips the package's install script when a
// user-level `allow-scripts` setting replaces the approval in package.json, and a fresh worktree or remote checkout
// then has an electron package without its binary. Runs on postinstall and before start and dev.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = path.join(here, 'node_modules', 'electron');

if (!existsSync(path.join(pkg, 'install.js'))) {
  console.error('electron is not installed: run npm ci in desktop-electron first.');
  process.exit(1);
}

const pathTxt = path.join(pkg, 'path.txt');
const binary = existsSync(pathTxt) ? path.join(pkg, 'dist', readFileSync(pathTxt, 'utf8').trim()) : '';
if (!binary || !existsSync(binary)) {
  console.log('electron: downloading the binary');
  execFileSync(process.execPath, ['install.js'], { cwd: pkg, stdio: 'inherit' });
}

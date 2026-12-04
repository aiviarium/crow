// Packs the web build for a release: a hub names it as its web source by the archive's URL and checksum.
//
//   node pack.mjs <version> [--dist <dir>] [--out <dir>]
//
// writes crow-web-<version>.tar.gz and crow-web-<version>.tar.gz.sha256 into <dir> (the current folder). The archive
// holds the build's files at its root, so index.html is the first thing a hub finds once it unpacks it. The same build
// packs to the same bytes: files in name order, no owner, no times.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { webDir } from './lib.mjs';

/** The archive's name for a release. */
export const archiveName = (version) => `crow-web-${version}.tar.gz`;

/** Packs a build folder into `out`; returns the archive's path and its SHA-256 as hex. */
export function pack(version, dist, out) {
  if (!/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`${version} is not a version such as 1.2.3`);
  const archive = join(out, archiveName(version));
  // gzip -n leaves its own name and time out of the stream, which would make the bytes depend on the run.
  const tar = execFileSync(
    'tar',
    ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '--mode=u+rw,go+r,go-w', '-C', dist, '-cf', '-', '.'],
    { maxBuffer: 1 << 30 },
  );
  writeFileSync(archive, execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 1 << 30 }));
  const sum = createHash('sha256').update(readFileSync(archive)).digest('hex');
  // The format sha256sum -c reads.
  writeFileSync(`${archive}.sha256`, `${sum}  ${archiveName(version)}\n`);
  return { archive, sum };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => {
    const i = args.indexOf(name);
    if (i < 0) return fallback;
    const v = args.splice(i, 2)[1];
    if (!v) throw new Error(`${name} needs a value.`);
    return v;
  };
  const dist = resolve(flag('--dist', join(webDir, 'dist')));
  const out = resolve(flag('--out', '.'));
  const version = args[0];
  if (!version) {
    console.error('usage: node pack.mjs <version> [--dist <dir>] [--out <dir>]');
    process.exit(1);
  }
  const { archive, sum } = pack(version, dist, out);
  console.log(`${archive}\nsha256 ${sum}`);
}

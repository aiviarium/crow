// Crow's release manifest: what the web build provides and requires, in the format of Sparrow's compat (release.json).
// The build writes it as version.json, and the release publishes the same file as release.json.
//
//   provides  sparrow.host-api: the host API the page gives web modules (page/index.html)
//   requires  every interface an integration is built against (its dist/requires.json), as ^<that version>
//
// The version is $CROW_VERSION, which the release sets from its tag, and otherwise 0.0.0-dev+<commit>: a build that
// is no release says so. The commit is $CROW_COMMIT, else the checkout's HEAD.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compat } from '@aiviarium/sparrow';
import { integrations, webDir } from './lib.mjs';

/** The host API the page gives web modules, as page/index.html passes it to the hull. */
export function hostApi(html = readFileSync(join(webDir, 'page', 'index.html'), 'utf8')) {
  const m = /\bhostApi:\s*'([^']+)'/.exec(html);
  if (!m || !compat.parseExact(m[1])) throw new Error('page/index.html passes the hull no hostApi of three numbers');
  return m[1];
}

/** The ranges the integrations require, merged; two that differ for one contract are an error. */
export function requiresOf(list = integrations()) {
  const out = {};
  for (const i of list) {
    const file = join(i.dir, 'requires.json');
    if (!existsSync(file)) continue;
    const req = JSON.parse(readFileSync(file, 'utf8'));
    for (const [name, range] of Object.entries(req)) {
      if (out[name] !== undefined && out[name] !== range) throw new Error(`${i.name} requires ${name} ${range}, and another integration ${out[name]}`);
      out[name] = range;
    }
  }
  return Object.fromEntries(Object.keys(out).sort(compat.compareBytes).map((k) => [k, out[k]]));
}

/** The commit the build is of: $CROW_COMMIT, the checkout's HEAD, or 40 zeros outside a checkout. */
export function commitOf(env = process.env) {
  if (env.CROW_COMMIT) return env.CROW_COMMIT;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: webDir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '0'.repeat(40);
  }
}

/** The build's version: $CROW_VERSION, or 0.0.0-dev+<the commit's first 12 digits>. */
export function versionOf(commit, env = process.env) {
  return env.CROW_VERSION || `0.0.0-dev+${commit.slice(0, 12)}`;
}

/** The manifest of this build, validated: compat.validateManifest throws a ManifestError naming the field that fails. */
export function manifest({ env = process.env, list = integrations(), html } = {}) {
  const commit = commitOf(env);
  const m = {
    schema: compat.SCHEMA_VERSION,
    component: 'crow',
    version: versionOf(commit, env),
    commit,
    provides: { 'sparrow.host-api': hostApi(html) },
    requires: requiresOf(list),
  };
  compat.validateManifest(m);
  return m;
}

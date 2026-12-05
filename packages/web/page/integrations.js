// Crow's integrations: each names the facet it works for, and is mounted once for every facet of that name the hub
// offers, including ones under a peer prefix ("peer/rookery.console"). It goes when the facet goes.
//
// An integration for an interface that many facets implement, one per machine (parrot.agents), names the interface
// instead, as `interface: { name, range, known }`: the range it needs ("^1.7.0") and the versions it ships, each with
// its hash in hex. It is mounted once, under its `facet` as its namespace, while the hub has a facet of that interface
// in any version, and finds those facets itself. Sparrow's compat matches them by name and range: a version it ships
// by its hash, a newer one by what the hub verified (the sparrow.interfaces annotation). One of another major version
// mounts it too, so that it can say why it cannot use the facet.
import { compat } from '@aiviarium/sparrow';

/** Whether a schema facet's name is `facet` or `facet` under a peer prefix. */
export const matches = (name, facet) => name === facet || name.endsWith('/' + facet);

const bytes = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
const knownDocs = new WeakMap();

/** Whether the schema has a facet of the interface an integration names, in a version it can use or not. */
export function hasInterface(schema, iface) {
  let known = knownDocs.get(iface);
  if (!known) {
    known = (iface.known ?? []).map((k) => ({ hash: bytes(k.hash), name: k.name, version: k.version }));
    knownDocs.set(iface, known);
  }
  const found = compat.facetsImplementing(schema, iface.name, iface.range, known);
  return found.matches.length > 0 || found.problems.some((p) => p.kind !== 'missing');
}

/**
 * The modules the page runs, the hub's and its integrations' (hull.loadedModules()), each integration that names an
 * interface with it as `mounts` ("parrot.agents ^1.7.0"), for the hub's overview.
 */
export function listModules(loaded, integrations) {
  const byId = new Map(integrations.map((m) => [m.id, m]));
  return loaded.map((m) => {
    const i = m.source === 'local' ? byId.get(m.id) : undefined;
    return i?.interface ? { ...m, mounts: `${i.interface.name} ${i.interface.range}` } : m;
  });
}

/**
 * Keeps the integrations mounted for the hull's facets: now, and after every schema. Returns a function that
 * unmounts them all and stops following the schema, with `ready` (the first sync) and `idle()` (every sync so far).
 * onError gets an integration that failed to mount or unmount.
 */
export function followIntegrations(hull, integrations, onError = (err) => console.error(err)) {
  const mounted = new Map();
  let stopped = false;
  let chain = Promise.resolve();

  const sync = () => {
    chain = chain.then(async () => {
      const want = new Map();
      if (!stopped) {
        for (const m of integrations) {
          if (m.interface) {
            if (hasInterface(hull.schema, m.interface)) want.set(`${m.facet}\u0000${m.id}`, { m, facet: m.facet });
            continue;
          }
          for (const f of hull.schema.facets) {
            if (matches(f.name, m.facet)) want.set(`${f.name}\u0000${m.id}`, { m, facet: f.name });
          }
        }
      }
      for (const [key, unmount] of [...mounted]) {
        if (want.has(key)) continue;
        mounted.delete(key);
        try { await unmount(); } catch (err) { onError({ id: key.split('\u0000')[1], reason: 'unmount_failed', error: err }); }
      }
      for (const [key, { m, facet }] of want) {
        if (mounted.has(key)) continue;
        try {
          mounted.set(key, await hull.mountLocal({ id: m.id, version: m.version, facet, register: m.register, lazy: m.lazy }));
        } catch (err) {
          onError({ id: m.id, version: m.version, reason: 'mount_failed', error: err });
        }
      }
    });
    return chain;
  };

  const off = hull.onSchemaChange(() => { void sync(); });
  const ready = sync();
  const stop = async () => {
    stopped = true;
    off();
    await sync();
  };
  stop.ready = ready;
  // Settles once every sync asked for so far has run: what the hull's schema wants is mounted.
  stop.idle = () => chain;
  return stop;
}

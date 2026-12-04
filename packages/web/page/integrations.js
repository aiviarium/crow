// Crow's integrations: each names the facet it works for, and is mounted once for every facet of that name the hub
// offers, including ones under a peer prefix ("peer/rookery.console"). It goes when the facet goes.
//
// An integration for an interface that many facets implement, one per machine (parrot.agents), names the interface's
// hash in hex as `interface` instead: it is mounted once, under its `facet` as its namespace, while any facet the hub
// offers implements it, and finds those facets itself.

/** Whether a schema facet's name is `facet` or `facet` under a peer prefix. */
export const matches = (name, facet) => name === facet || name.endsWith('/' + facet);

/** Whether a schema facet implements the interface whose hash is `hex`. */
export const implementsHex = (f, hex) =>
  f.implements != null && f.implements.length * 2 === hex.length && [...f.implements].every((b, i) => b === parseInt(hex.slice(i * 2, i * 2 + 2), 16));

/**
 * Keeps the integrations mounted for the hull's facets: now, and after every schema. Returns a function that
 * unmounts them all and stops following the schema. onError gets an integration that failed to mount or unmount.
 */
export function followIntegrations(hull, integrations, onError = (err) => console.error(err)) {
  const mounted = new Map();
  let stopped = false;
  let chain = Promise.resolve();

  const sync = () => {
    chain = chain.then(async () => {
      const want = new Map();
      if (!stopped) {
        for (const f of hull.schema.facets) {
          for (const m of integrations) {
            if (m.interface) {
              if (implementsHex(f, m.interface)) want.set(`${m.facet}\u0000${m.id}`, { m, facet: m.facet });
            } else if (matches(f.name, m.facet)) want.set(`${f.name}\u0000${m.id}`, { m, facet: f.name });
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
  return stop;
}

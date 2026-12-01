# vendor/sparrow

Sparrow's JavaScript packages, packed from a Sparrow commit (`SOURCE` says which):

- `@aiviarium/sparrow`: the protocol
- `@aiviarium/sparrow-client`: the Web Profile client and the hull

Every package here installs these tarballs, so nothing in Crow reads a Sparrow checkout. To move to a newer Sparrow,
run `bun run sparrow-update` (`SPARROW_DIR` picks the checkout, `../sparrow` by default) and commit this directory
with `bun.lock`. The desktop app's Go side takes Sparrow from its Go module.

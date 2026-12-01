# vendor/rookery

Rookery's client API, `@rookery/api`: the types and method descriptors of every interface Rookery publishes,
packed from a Rookery commit (`SOURCE` says which). The Rookery integration (`integrations/rookery`) builds against
it. To move to a newer Rookery, run `bun run rookery-update` (`ROOKERY_DIR` picks the checkout, `../rookery` by
default) and commit this directory with `bun.lock`.

The integration's end-to-end tests also need a Rookery checkout for its dev hub (`rookery/cmd/webdev`); CI checks
out the commit in `SOURCE`.

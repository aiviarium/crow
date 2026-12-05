// A project's sources need the platform's projects, which `rookery serve` no longer runs (Magpie does), so the dev hub has
// none. Their journeys (registering a checkout, files, history, change requests and checks) come back here against
// Magpie under #136; the views' unit tests stay.
//
// This suite checks that the console offers no sources, and shows no error for their missing facets.
//
// bun e2e/sources.ts [--keep], after bun run build at the root.

import { absentSuite } from "./absent"

await absentSuite("sources", ["Sources"])

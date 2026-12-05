// Issues need the platform's projects and issues, which `rookery serve` no longer runs (Magpie does), so the dev hub has
// none. Their journeys (new issues, the board, an issue's page) come back here against Magpie under #136; the views'
// unit tests stay.
//
// This suite checks that the console offers no projects or issues, and shows no error for their missing facets.
//
// bun e2e/issues.ts [--keep], after bun run build at the root.

import { absentSuite } from "./absent"

await absentSuite("issues", ["Projects", "My issues", "Issues"])

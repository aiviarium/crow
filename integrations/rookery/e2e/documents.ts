// Documents need the platform's documents, which `rookery serve` no longer runs (Magpie does), so the dev hub has none.
// Their journeys (two windows editing one page, offline edits, versions, links back, moving pages) come back here
// against Magpie under #136; the views' unit tests stay.
//
// This suite checks that the console offers no documents, and shows no error for their missing facet.
//
// bun e2e/documents.ts [--keep], after bun run build at the root.

import { absentSuite } from "./absent"

await absentSuite("documents", ["Documents"])

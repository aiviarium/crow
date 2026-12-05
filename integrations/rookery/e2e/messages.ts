// Messages need the platform's rookery.messages and rookery.users, which `rookery serve` does not run until mono#136, so
// the dev hub has neither. Their journeys (the conversation with oneself, the timeline, reactions, threads, mentions
// and their notifications, the member's view of people, the phone layout) come back here against Magpie under #136;
// the views' unit tests (test/messages.test.tsx) stay.
//
// This suite checks that the console offers no Messages, Channels or People, and shows no error for their missing
// facets.
//
// bun e2e/messages.ts [--keep], after bun run build at the root.

import { absentSuite } from "./absent"

await absentSuite("messages", ["Messages", "Channels", "People", "You"])

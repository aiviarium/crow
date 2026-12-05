// Notifications and the inbox need the platform's rookery.notify, which `rookery serve` does not run until mono#136, so
// the dev hub has neither. Their journeys (toasts, the unread count, answering, muting kinds, the phone layout) come
// back here against Magpie under #136; the views' unit tests (test/notify.test.tsx) stay.
//
// This suite checks that the console offers no inbox and no notifications, and shows no error for their missing facet.
//
// bun e2e/notify.ts [--keep], after bun run build at the root.

import { absentSuite } from "./absent"

await absentSuite("notify", ["Inbox", "Notifications"])

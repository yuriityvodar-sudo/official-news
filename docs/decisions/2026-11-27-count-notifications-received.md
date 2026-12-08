# Count the notifications phones receive, anonymously

**Decision (27 Nov 2026, Yurii).** Each phone tells the server when a notification arrives, with only its language and the platform (`POST /v1/push/delivered`), and the server counts it in Workers Analytics Engine (dataset `push_received`), one data point per report, read on the admin page per day and platform. No id, token or article is sent, so nobody can be told apart. Android reports from the app's message handlers; iPhone from a notification service extension, in a following pull request. The privacy policy says so in one sentence (`privacyNotificationsCount`, five languages, app and website), dated 27 Nov 2026.

**Why.** The server sends to FCM topics, so it never knew how many phones a notification reached; Analytics counts only readers who allow it (30 people in 28 days). A count with no id is not personal data, so it needs no consent, unlike per-reader tracking.

**Where the count lives (3 Dec 2026, Roman's review of #359).** Not in D1: the path is open to anyone and every notification on every phone is a report, while D1's free 100,000 rows written a day already carry about 40,000 (`wrangler d1 info`, 2–3 Dec) and the fetcher needs them. Workers Analytics Engine is made for event counts and has its own free allowance (100,000 data points a day, 10,000 reads; kept 3 months); past it, counts are lost and nothing else stops. No tighter per-address limit than the API's 300 a minute: a topic's notification reaches every phone at the same moment, and phones behind one mobile carrier address would be cut off.

**Switch and measure.** `PUSH_RECEIVED_COUNT` in `server/wrangler.jsonc`: `on` counts, `off` (and a deploy) stops. The numbers are on the admin page's report, "Notifications received", per UTC day and platform.

**Status.** Android and the server in this pull request, merged on 8 Dec 2026 on Yurii's word while approvals are paused (Roman's one requested change, out of D1, was made on 3 Dec); iPhone next. Apple's App Privacy and Google Play's Data safety: anonymous counts that are not linked to anyone are not "collected" data in their sense; to be checked when the forms are next updated.

**Checked (8 Dec 2026).** A release build of `main` in the Android emulator, notifications sent to that emulator only: the app open, and the app closed, each reported within a second and got `204` from the live API. These tests are 4 of the Android count of 8 Dec. Readers' phones report from the first Android build after 1.0.1 (3); not tried on a real phone.

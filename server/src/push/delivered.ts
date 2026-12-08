// Notifications received (Yurii, 27 Nov 2026): the server sends to FCM topics,
// so it never knows how many phones a notification reached. Each phone says
// "one arrived" when it does (Android: the app's message handler; iPhone: its
// notification service extension), with the notification's language and the
// platform only: no id or token, so the count is anonymous (privacy policy,
// privacyNotificationsCount).
//
// Counted in Workers Analytics Engine (dataset push_received), not D1 (Roman's
// review of #359): the path is open to anyone and every notification on every
// phone is a report, so in D1 a script or our own growth could use up the
// 100,000 rows written a day that the fetcher needs. Analytics Engine has its
// own free allowance (100,000 data points a day); past it, counts are lost and
// nothing else. One data point per report: blob1 the language, blob2 the
// platform; the day is the data point's timestamp. The admin page's report
// shows the counts (src/admin/cloudflare.ts). The switch is PUSH_RECEIVED_COUNT
// in wrangler.jsonc: anything but "on" counts nothing, and phones still get 204.
import type { Env } from "../env";
import { LANGS } from "../translator/languages";

const PLATFORMS = ["ios", "android"];
const PUSH_LANGS: readonly string[] = ["en", ...LANGS];

/** `POST /v1/push/delivered` with `{ lang, platform }`: 204, or 400 for anything else. */
export function pushDelivered(body: unknown, env: Env): { status: number; body?: unknown } {
  const b = body as { lang?: unknown; platform?: unknown } | null;
  if (!b || typeof b.lang !== "string" || !PUSH_LANGS.includes(b.lang) || typeof b.platform !== "string" || !PLATFORMS.includes(b.platform)) {
    return { status: 400, body: { error: "Expected { lang, platform }" } };
  }
  if (env.PUSH_RECEIVED_COUNT === "on") env.PUSH_RECEIVED?.writeDataPoint({ blobs: [b.lang, b.platform], indexes: [b.platform] });
  return { status: 204 };
}

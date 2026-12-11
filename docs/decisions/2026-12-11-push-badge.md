# Push: a "1" on the app's icon with each breaking-news notification

**Decision (11 Dec 2026, #153).** Each breaking-news notification puts a "1" on the app's icon on iPhone (`"badge": 1` in the APNs payload). The app clears it whenever it comes to the front, and a visit that began while it showed is counted when it ends (the analytics event `badge_open`, "Opened with the icon's 1" on the admin page), with `via`: `icon` when the reader came back by the icon or the app switcher (what the badge is for), `tap` when a notification was tapped during the visit. An open app shows a notification's banner without the badge. Our reply to a reader's message has no badge. Switch: `PUSH_BADGE` in `server/wrangler.jsonc` (`on`; anything else sends none). On Android nothing changes: its launcher shows its own dot while a notification waits.

**Why.** Yurii, 22 Oct 2026: a counter on the app's icon brings readers back to news they did not tap. A "1", not an unread count: pushes go to one topic per language, so the server cannot know what each phone has read, and the app has no accounts.

**How we measure it.** `badge_open` with `via` `icon` against app sessions, in the admin page's events (Firebase Analytics: the app has no accounts and the server never sees an app open, so this is the app's only record of opens). It counts visits that began while the 1 showed, not visits it caused: someone may open the app anyway. iPhone only, from the app version that has it.

**Known side effect.** On iPhones below iOS 16 (the app runs from iOS 15) clearing the badge also removes the app's unread notifications from Notification Center; from iOS 16 they stay (`setBadgeCount`, checked on the iOS 27 simulator by the review). Accepted for the small iOS 15 share.

**Who decided.** Yurii, 22 Oct 2026 (#153), and "yes lets try" on 11 Dec 2026. 

**Status.** Built. `PUSH_BADGE` is `off` until the app version that clears the badge (the next one after 1.0.2) is live in the App Store: an older version cannot clear it, so its readers would keep the 1 on the icon for good. Then it is turned on in a small pull request; readers who have not updated yet see a 1 that stays until they update.

# The admin page opens fast, and Apple's days are counted once

**Decision (8 Dec 2026, after Yurii: "something is wrong with it", "it slow and lags").**

1. **Apple's days.** A day comes from the newest daily instance of each report that has it; instances are no longer added up. Apple sends a day again until it is complete (downloads within 2 days, engagement within 3), whole each time, and says the newer instance overwrites the earlier one ([Data completeness and corrections](https://developer.apple.com/documentation/analytics-reports/data-completeness-corrections)). Until now the page showed about twice the downloads and three times the page views and impressions: 18 first-time downloads from 16 Nov to 6 Dec were summed from repeated days.
2. **One KV value** (`asc-instances`) holds every instance read. Before, each page view asked KV about every instance, one after another, so the Daily tab took 12.8 s (measured 8 Dec) and grew every day; and two views at the same moment could add one instance twice. The old `asc-day:` and `asc-done:` keys are no longer read.
3. **Apple is asked at most once an hour** once there is nothing new: its reports come once a day.
4. **Side by side:** one Google sign-in, then Google, Apple, Cloudflare and D1 at the same time.
5. **Kept 5 minutes:** each tab's numbers stay in ADMIN_KV for 5 minutes, behind the same sign-in, unless a source failed or Apple's files are not all read yet (6 a view; the page says how many are left). The page says when they were read and how long it took, with a link to read them again. Messages are never kept.
6. The tabs show at once; the numbers follow.

**Measure and switch.** The page's last line shows how many seconds the reading took. "Read them again now" (`fresh=1`) goes past the 5 minutes.

**Apple keeps an instance for 35 days**, so the page must be opened at least once in that time, or days are lost.

**Status.** Agreed (Yurii, 8 Dec 2026).

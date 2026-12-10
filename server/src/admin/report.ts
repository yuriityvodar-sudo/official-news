// The daily report (#60, Yurii 3 Nov), after LyFi's: the funnel from Google
// and the website to the App Store and the app, each number for yesterday
// against the day before, the last 7 days against the 7 before and the last 30
// against the 30 before. Days end yesterday in Kyiv time. Numbers come from
// Google Analytics (the website and the app, one property), Search Console
// (Google Search) and, once there is a key, App Store Connect (the store).
import type { AdminEnv } from "./env";
import { type AppleDay, appleDays, appleLeft, fromWebsites, sumDays, syncApple } from "./appstore";
import { cloudflareDays, pushReceivedDays, sumCloudflare } from "./cloudflare";
import { type Request as Report, type Rows, accessToken, batch, googlePost, realtime, single } from "./ga";
import { esc } from "./page";

/** The three windows, each ending yesterday: its length in days. */
export const WINDOWS = [
  { id: "day", days: 1, label: "Yesterday" },
  { id: "week", days: 7, label: "Last 7 days" },
  { id: "month", days: 30, label: "Last 30 days" },
] as const;
type WindowId = (typeof WINDOWS)[number]["id"];

const DAY_MS = 86_400_000;

/** Kyiv's date `back` days before `now`, as YYYY-MM-DD. */
export function kyivDate(now: Date, back = 0): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(Date.parse(`${today}T00:00:00Z`) - back * DAY_MS).toISOString().slice(0, 10);
}

/** Each window's dates: `now` ends yesterday; `before` is as long, just before it. */
export function windowDates(now: Date) {
  return Object.fromEntries(
    WINDOWS.map((w) => [
      w.id,
      { now: { start: kyivDate(now, w.days), end: kyivDate(now, 1) }, before: { start: kyivDate(now, 2 * w.days), end: kyivDate(now, w.days + 1) } },
    ]),
  ) as Record<WindowId, { now: { start: string; end: string }; before: { start: string; end: string } }>;
}

/** A window's two numbers. */
type Pair = { now: number; before: number };
/** Each window's pairs, per metric. */
type Block = Record<WindowId, Pair[]>;

const filter = (...pairs: [string, string | string[]][]) => ({
  andGroup: {
    expressions: pairs.map(([fieldName, value]) => ({
      filter: Array.isArray(value) ? { fieldName, inListFilter: { values: value } } : { fieldName, stringFilter: { value } },
    })),
  },
});
const WEB = filter(["platform", "web"]);
const CLICKS = filter(["platform", "web"], ["eventName", "app_store_click"]);
const APP = filter(["platform", ["iOS", "Android"]]);
const STORE = filter(["platform", ["iOS", "Android"]], ["customUser:build", "store"]);

/**
 * The two reports of one block (GA takes at most 4 date ranges a report):
 * yesterday and the week with the days before them, then the month. Users
 * are counted per range by Google, never summed from days.
 */
function reports(dates: ReturnType<typeof windowDates>, where: object, metrics: string[]): [Report, Report] {
  const r = (id: WindowId) => [
    { startDate: dates[id].now.start, endDate: dates[id].now.end, name: `${id}_now` },
    { startDate: dates[id].before.start, endDate: dates[id].before.end, name: `${id}_before` },
  ];
  const report = (ranges: object[]): Report => ({ dateRanges: ranges, metrics: metrics.map((name) => ({ name })), dimensionFilter: where });
  return [report([...r("day"), ...r("week")]), report(r("month"))];
}

/** A block from its two reports: each window's now and before, per metric; zeros where Google has no row. */
function block(a: Rows | null, b: Rows | null, metrics: number): Block {
  const value = (name: string, i: number) => [...(a?.rows ?? []), ...(b?.rows ?? [])].find((row) => row.key[0] === name)?.values[i] ?? 0;
  return Object.fromEntries(
    WINDOWS.map((w) => [w.id, Array.from({ length: metrics }, (_, i) => ({ now: value(`${w.id}_now`, i), before: value(`${w.id}_before`, i) }))]),
  ) as Block;
}

const SEARCH = "https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aouternews.app/searchAnalytics/query";
type SearchRow = { keys?: string[]; clicks: number; impressions: number; position: number };

/** Google Search per window from one query by date: clicks, impressions, click rate and position (weighted by impressions). */
function searchBlock(rows: SearchRow[], dates: ReturnType<typeof windowDates>): Block {
  const sum = (range: { start: string; end: string }) => {
    const inRange = rows.filter((r) => r.keys![0] >= range.start && r.keys![0] <= range.end);
    const clicks = inRange.reduce((s, r) => s + r.clicks, 0);
    const impressions = inRange.reduce((s, r) => s + r.impressions, 0);
    const position = impressions ? inRange.reduce((s, r) => s + r.position * r.impressions, 0) / impressions : 0;
    return [clicks, impressions, impressions ? (100 * clicks) / impressions : 0, position];
  };
  return Object.fromEntries(
    WINDOWS.map((w) => {
      const now = sum(dates[w.id].now);
      const before = sum(dates[w.id].before);
      return [w.id, now.map((n, i) => ({ now: n, before: before[i] }))];
    }),
  ) as Block;
}

const num = (n: number, digits = 0) => (digits ? n.toFixed(digits) : Math.round(n).toLocaleString("en-US"));

/** The change against before, coloured by whether it is better (`lowerIsBetter` for a search position). */
function delta(p: Pair, lowerIsBetter = false): string {
  if (!p.before) return p.now ? '<span class="muted">new</span>' : "";
  const pct = Math.round(((p.now - p.before) / p.before) * 100);
  const better = lowerIsBetter ? pct <= 0 : pct >= 0;
  return `<span class="${better ? "up" : "down"}">${pct >= 0 ? "+" : ""}${pct}%</span>`;
}

interface Line {
  label: string;
  /** Index into the block's metrics, or a value worked out from them. */
  value: number | ((m: Pair[], side: "now" | "before") => number);
  digits?: number;
  lowerIsBetter?: boolean;
}

/** A table: one row per line, then each window with its change. */
function table(title: string, b: Block | null, lines: Line[], note = ""): string {
  if (!b) return `<section><h2>${esc(title)}</h2><p class="muted">${note || "Not available yet."}</p></section>`;
  const head = WINDOWS.map((w) => `<th>${w.label}</th><th></th>`).join("");
  const body = lines
    .map((line) => {
      const cells = WINDOWS.map((w) => {
        const m = b[w.id];
        const p = typeof line.value === "number" ? m[line.value] : { now: line.value(m, "now"), before: line.value(m, "before") };
        return `<td class="n">${num(p.now, line.digits)}</td><td class="n">${delta(p, line.lowerIsBetter)}</td>`;
      }).join("");
      return `<tr><td>${esc(line.label)}</td>${cells}</tr>`;
    })
    .join("");
  return `<section class="wide"><h2>${esc(title)}</h2><table><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table>${note ? `<p class="note">${note}</p>` : ""}</section>`;
}

const ratio = (a: number, b: number) => (b ? (100 * a) / b : 0);

/** A ranked list of a few rows; `digits` gives a column's decimals (none by default). */
function list(title: string, rows: { label: string; values: number[] }[], columns: string[], digits: number[] = []): string {
  if (!rows.length) return `<section><h2>${esc(title)}</h2><p class="muted">No data yet.</p></section>`;
  return `<section><h2>${esc(title)}</h2><table><thead><tr><th></th>${columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.label || "(not set)")}</td>${r.values.map((v, i) => `<td class="n">${num(v, digits[i])}</td>`).join("")}</tr>`)
    .join("")}</tbody></table></section>`;
}

/** The daily report's sections, as HTML; calls `notWhole` when a source failed or Apple's days are not all read. */
export async function dailyReport(env: AdminEnv, fetcher: typeof fetch = fetch, now = new Date(), notWhole: () => void = () => {}): Promise<string> {
  const dates = windowDates(now);
  const [web, clicks, app, store] = [
    reports(dates, WEB, ["totalUsers", "newUsers", "sessions", "screenPageViews"]),
    reports(dates, CLICKS, ["eventCount", "totalUsers"]),
    reports(dates, APP, ["activeUsers", "newUsers", "sessions", "userEngagementDuration"]),
    reports(dates, STORE, ["activeUsers", "newUsers", "sessions", "userEngagementDuration"]),
  ];
  const sources: Report = {
    dateRanges: [{ startDate: dates.week.now.start, endDate: dates.week.now.end }],
    dimensions: [{ name: "firstUserSourceMedium" }],
    metrics: [{ name: "newUsers" }],
    orderBys: [{ metric: { metricName: "newUsers" }, desc: true }],
    limit: 8,
    dimensionFilter: WEB,
  };
  const today = kyivDate(now);
  const week = { startDate: dates.week.now.start, endDate: dates.week.now.end };
  const ranked = (dimension: string, metric: string, range: object, where: object, limit = 8): Report => ({
    dateRanges: [range],
    dimensions: [{ name: dimension }],
    metrics: [{ name: metric }],
    orderBys: [{ metric: { metricName: metric }, desc: true }],
    limit,
    dimensionFilter: where,
  });
  // Today so far against the whole of yesterday (LyFi's live strip), and the extras of the day and the week.
  const todayRanges = [
    { startDate: today, endDate: today, name: "today" },
    { startDate: dates.day.now.start, endDate: dates.day.now.end, name: "yesterday" },
  ];
  const extras: Report[] = [
    { dateRanges: todayRanges, metrics: ["totalUsers", "newUsers", "sessions", "screenPageViews"].map((name) => ({ name })), dimensionFilter: WEB },
    { dateRanges: todayRanges, metrics: ["activeUsers", "newUsers", "sessions"].map((name) => ({ name })), dimensionFilter: APP },
    { dateRanges: [{ startDate: dates.day.now.start, endDate: dates.day.now.end }], dimensions: [{ name: "hour" }], metrics: [{ name: "totalUsers" }], orderBys: [{ dimension: { dimensionName: "hour" } }], dimensionFilter: WEB },
    ranked("deviceCategory", "totalUsers", week, WEB),
    ranked("landingPagePlusQueryString", "sessions", week, WEB, 10),
  ];
  const search = (body: object) => googlePost(env, SEARCH, body, fetcher).then((r) => ((r as { rows?: SearchRow[] }).rows ?? []) as SearchRow[]);
  const nothing = () => {
    notWhole();
    return null;
  };
  const failure = (error: unknown) => ({ days: nothing(), error: String(error instanceof Error ? error.message : error) });
  // One sign-in first, then every source side by side: the page waits for the slowest, not for their sum.
  await accessToken(env, fetcher);
  const [ga, storeA, storeB, byDate, queries, pages, more, live, lastWeekQueries, [appA, appB], { status: apple, store: appleStore }, cf, pushes, calls, wait] = await Promise.all([
    batch(env, [web[0], web[1], clicks[0], clicks[1], sources], fetcher),
    // The build is a custom dimension: Google refuses it until it has data, so apart.
    single(env, store[0], fetcher),
    single(env, store[1], fetcher),
    search({ startDate: dates.month.before.start, endDate: dates.day.now.end, dimensions: ["date"], rowLimit: 100 }).catch(nothing),
    search({ startDate: dates.week.now.start, endDate: dates.week.now.end, dimensions: ["query"], rowLimit: 250 }).catch(nothing),
    search({ startDate: dates.week.now.start, endDate: dates.week.now.end, dimensions: ["page"], rowLimit: 10 }).catch(nothing),
    batch(env, extras, fetcher).catch(nothing),
    // Right now: people active in the last 30 minutes, by platform.
    realtime(env, { dimensions: [{ name: "platform" }], metrics: [{ name: "activeUsers" }] }, fetcher).catch(nothing),
    search({ startDate: dates.week.before.start, endDate: dates.week.before.end, dimensions: ["query"], rowLimit: 250 }).catch(nothing),
    batch(env, [app[0], app[1]], fetcher),
    // Apple's days (UTC), read from App Store Connect into ADMIN_KV.
    syncApple(env, fetcher, now),
    // Every visitor, cookies or not: Cloudflare Web Analytics (UTC days).
    cloudflareDays(env, dates.month.before.start, dates.day.now.end, fetcher).then((days) => ({ days, error: null as string | null }), failure),
    // Notifications received on phones, the last 7 UTC days (#359): anonymous counts from the API.
    pushReceivedDays(env, dates.week.now.start, fetcher).then((days) => ({ days, error: null as string | null }), failure),
    translatorCalls(env, now, notWhole),
    translationWait(env, now, notWhole),
  ]);
  if (apple.error || apple.left) notWhole();
  const stored = appleDays(appleStore, dates.month.before.start, dates.day.now.end);
  const appleWindow = (w: WindowId, side: "now" | "before") => sumDays(stored, dates[w][side].start, dates[w][side].end);
  const applePair = (w: WindowId, pick: (d: AppleDay) => number): Pair => {
    const a = appleWindow(w, "now");
    const b = appleWindow(w, "before");
    return { now: a ? pick(a) : 0, before: b ? pick(b) : 0 };
  };
  const haveApple = stored.size > 0;
  const cfPair = (w: WindowId, i: 0 | 1): Pair => {
    if (!cf.days) return { now: 0, before: 0 };
    const now = sumCloudflare(cf.days, dates[w].now.start, dates[w].now.end);
    const before = sumCloudflare(cf.days, dates[w].before.start, dates[w].before.end);
    return i === 0 ? { now: now.visits, before: before.visits } : { now: now.pageViews, before: before.pageViews };
  };
  const pushRows = [...(pushes.days ?? new Map())].reverse().map(([day, n]) => ({ label: day, values: [n.android + n.ios, n.android, n.ios] }));
  const clickB = block(ga[2], ga[3], 2);
  // The website's four numbers and its App Store clicks (times) as a fifth.
  const webOnly = block(ga[0], ga[1], 4);
  // The website: GA's four numbers, its App Store clicks (times), then Cloudflare's visits and page views of everyone.
  const webB = Object.fromEntries(WINDOWS.map((w) => [w.id, [...webOnly[w.id], clickB[w.id][0], cfPair(w.id, 0), cfPair(w.id, 1)]])) as Block;
  const appAll = block(appA, appB, 4);
  const storeB2 = storeA || storeB ? block(storeA, storeB, 4) : null;
  const searchB = byDate ? searchBlock(byDate, dates) : null;

  // The funnel: visitors → App Store clicks → (Apple: page views, downloads) → new App Store users.
  const funnel: Block = Object.fromEntries(
    WINDOWS.map((w) => [
      w.id,
      [
        webB[w.id][0],
        clickB[w.id][1],
        storeB2 ? storeB2[w.id][1] : { now: 0, before: 0 },
        applePair(w.id, (d) => fromWebsites(d.pageViewsBySource)),
        applePair(w.id, (d) => fromWebsites(d.downloadsBySource)),
        applePair(w.id, (d) => d.downloads),
        cfPair(w.id, 0),
      ],
    ]),
  ) as Block;

  const appLines = (label: string): Line[] => [
    { label: `Active ${label} (people)`, value: 0 },
    { label: "New users (first opens)", value: 1 },
    { label: "Sessions", value: 2 },
    { label: "Sessions per active user", value: (m, s) => (m[0][s] ? m[2][s] / m[0][s] : 0), digits: 1 },
    { label: "Minutes per active user", value: (m, s) => (m[0][s] ? m[3][s] / m[0][s] / 60 : 0), digits: 1 },
  ];

  const pick = (r: Rows | undefined, name: string, i: number) => r?.rows.find((x) => x.key[0] === name)?.values[i] ?? 0;
  const liveWeb = live?.rows.filter((r) => r.key[0] === "web").reduce((s, r) => s + r.values[0], 0) ?? null;
  const liveApp = live?.rows.filter((r) => r.key[0] !== "web").reduce((s, r) => s + r.values[0], 0) ?? null;
  const card = (label: string, value: number | null, yesterday?: number) =>
    `<div class="card"><p>${label}</p><b>${value === null ? "–" : num(value)}</b>${yesterday === undefined ? "" : `<span class="muted">yesterday ${num(yesterday)}</span>`}</div>`;
  const strip = `<div class="cards">
${card("On the website now", liveWeb)}${card("In the app now", liveApp)}
${card("Visitors today", pick(more?.[0], "today", 0), pick(more?.[0], "yesterday", 0))}${card("New visitors today", pick(more?.[0], "today", 1), pick(more?.[0], "yesterday", 1))}
${card("Website sessions today", pick(more?.[0], "today", 2), pick(more?.[0], "yesterday", 2))}${card("App users today", pick(more?.[1], "today", 0), pick(more?.[1], "yesterday", 0))}
</div>`;
  // Google searches new this week (not in the week before) and lost (in the week before, not this week).
  const thisWeek = new Map((queries ?? []).map((r) => [r.keys![0], r]));
  const lastWeek = new Map((lastWeekQueries ?? []).map((r) => [r.keys![0], r]));
  const gained = [...thisWeek.values()].filter((r) => !lastWeek.has(r.keys![0])).sort((a, b) => b.impressions - a.impressions).slice(0, 10);
  const lost = [...lastWeek.values()].filter((r) => !thisWeek.has(r.keys![0])).sort((a, b) => b.impressions - a.impressions).slice(0, 10);
  const hours = more?.[2].rows ?? [];
  return `${strip}
<p class="note">"Now" is the last 30 minutes; "today" is Kyiv's day so far, next to the whole of yesterday.</p>
<p class="note">Days end yesterday, ${dates.day.now.end}, Kyiv time. Google Analytics counts website visitors who accepted cookies; Search Console is 2–3 days late and counts in Pacific time.</p>
<div class="stack">
${table("Funnel: Google and the website to the app", funnel, [
    { label: "Website visits, everyone (Cloudflare, no cookies)", value: 6 },
    { label: "Website visitors who accepted cookies (people)", value: 0 },
    { label: "Clicked App Store (people)", value: 1 },
    { label: "Clicked, % of visitors", value: (m, s) => ratio(m[1][s], m[0][s]), digits: 1 },
    { label: "App Store page views from websites (Apple)", value: 3 },
    { label: "Downloads from websites (Apple)", value: 4 },
    { label: "All first-time downloads (Apple)", value: 5 },
    { label: "New App Store users (first opens)", value: 2 },
  ], `${haveApple ? `Apple's numbers count UTC days, a day or two late, and never say who, or which website.${apple.error ? ` Apple did not answer just now: ${apple.error}` : ""}${appleLeft(apple)}` : `Apple's numbers: ${apple.error ?? "no day reported yet; Apple's first reports come a day or two after the request, and the app's numbers start at its release."}`}`)}
${table("Google Search", searchB, [
    { label: "Clicks to the site", value: 0 },
    { label: "Impressions in results", value: 1 },
    { label: "Click rate, %", value: 2, digits: 1 },
    { label: "Average position", value: 3, digits: 1, lowerIsBetter: true },
  ], searchB ? "" : "Search Console did not answer.")}
${table("Website", webB, [
    { label: "Visitors (people)", value: 0 },
    { label: "New visitors (people)", value: 1 },
    { label: "Sessions", value: 2 },
    { label: "Page views", value: 3 },
    { label: "App Store clicks (times)", value: 4 },
    { label: "Visits, everyone (Cloudflare, no cookies)", value: 5 },
    { label: "Page views, everyone (Cloudflare)", value: 6 },
  ], cf.error ? `Cloudflare: ${cf.error}` : "Google Analytics counts those who accept cookies; Cloudflare counts every visit without cookies (UTC days).")}
${table("App: App Store build", storeB2, appLines("users"), storeB2 ? "Only readers of the App Store build (build = store): the release." : "No App Store build in use yet: it counts from the release.")}
${table("App: every build (TestFlight included)", appAll, appLines("users"))}
</div>
<div class="grid" style="margin-top:12px">
${list("Google searches, last 7 days", (queries ?? []).slice(0, 10).map((r) => ({ label: r.keys![0], values: [r.clicks, r.impressions] })), ["Clicks", "Impressions"])}
${list("Pages from Google, last 7 days", (pages ?? []).map((r) => ({ label: r.keys![0].replace(/^https:\/\/outernews\.app/, ""), values: [r.clicks, r.impressions] })), ["Clicks", "Impressions"])}
${list("Where new visitors came from, last 7 days", ga[4].rows.map((r) => ({ label: r.key[0], values: r.values })), ["New visitors"])}
${list("New Google searches this week", gained.map((r) => ({ label: r.keys![0], values: [r.clicks, r.impressions] })), ["Clicks", "Impressions"])}
${list("Google searches lost since last week", lost.map((r) => ({ label: r.keys![0], values: [r.clicks, r.impressions] })), ["Clicks", "Impressions"])}
${list("Landing pages, last 7 days", (more?.[4].rows ?? []).map((r) => ({ label: r.key[0], values: r.values })), ["Sessions"])}
${list("Devices, last 7 days", (more?.[3].rows ?? []).map((r) => ({ label: r.key[0], values: r.values })), ["Visitors"])}
${pushes.error ? `<section><h2>Notifications received</h2><p class="muted">${esc(pushes.error)}</p></section>` : list("Notifications received (phones, UTC days)", pushRows, ["All", "Android", "iPhone"])}
${list("Visitors by hour yesterday (Analytics' time zone)", hours.map((r) => ({ label: `${r.key[0]}:00`, values: r.values })), ["Visitors"])}
${list("Translation AI calls, last 7 days (UTC)", calls, ["Calls", "Stories", "Refused", "Fewest left", "Limit"])}
${list("Minutes from English summary to the feed, last 7 days (UTC)", wait, ["News", "Half within", "9 in 10 within"], [0, 1, 1])}
</div>
<p class="note">Translation calls: each Groq model's calls a day, the news summaries in them (two a call since 5 Dec 2026; one before; a lone article waits up to 10 minutes for a second one since 10 Dec 2026), those Groq refused for its limit, the fewest requests it said were left that day, and its requests a day (Groq's free plan: 100 a day per model from 14 Dec 2026). Minutes to the feed: from an article's English summary to its release in every language at once.</p>`;
}

/**
 * The translator's calls per UTC day and model, the last 7 days, newest first
 * (`translator_calls`, migrations 0034 and 0035, #46): calls, stories,
 * refused, the fewest requests left that day (the day's last word on days
 * before 10 Dec 2026), and the requests a day; -1 when the provider did not
 * say. Empty when the table cannot be read.
 */
export async function translatorCalls(env: Pick<AdminEnv, "DB">, now: Date, notWhole: () => void = () => {}): Promise<{ label: string; values: number[] }[]> {
  const from = new Date(now.getTime() - 6 * DAY_MS).toISOString().slice(0, 10);
  const rows = await env.DB.prepare(
    "SELECT day, model, calls, stories, limited, remaining, min_remaining, limit_requests FROM translator_calls WHERE day >= ? ORDER BY day DESC, model",
  )
    .bind(from)
    .all<{
      day: string;
      model: string;
      calls: number;
      stories: number;
      limited: number;
      remaining: number | null;
      min_remaining: number | null;
      limit_requests: number | null;
    }>()
    .then((r) => r.results)
    .catch(() => {
      notWhole();
      return [];
    });
  return rows.map((r) => ({
    label: `${r.day} ${r.model.replace(/^groq:(?:openai\/|qwen\/)?/, "")}`,
    values: [r.calls, r.stories, r.limited, r.min_remaining ?? r.remaining ?? -1, r.limit_requests ?? -1],
  }));
}

/**
 * How long news took from its English summary to the feed (released in
 * English and every language at once, release.ts), per UTC day of release,
 * the last 7 days, newest first: the articles, and the minutes within which
 * half and 9 in 10 of them came (#46: the wait for a pair, 10 Dec 2026, should
 * add about 2 minutes to the half and at most about 10). An article whose
 * English was summarized again after its release is left out. Empty when it
 * cannot be read.
 */
export async function translationWait(env: Pick<AdminEnv, "DB">, now: Date, notWhole: () => void = () => {}): Promise<{ label: string; values: number[] }[]> {
  const from = new Date(now.getTime() - 6 * DAY_MS).toISOString().slice(0, 10);
  const rows = await env.DB.prepare(
    `SELECT substr(added_at, 1, 10) AS day, (julianday(added_at) - julianday(summarized_at)) * 1440 AS minutes
     FROM articles WHERE feed_seq IS NOT NULL AND added_at >= ? AND is_news = 1 AND summarized_at IS NOT NULL AND added_at >= summarized_at`,
  )
    .bind(from)
    .all<{ day: string; minutes: number }>()
    .then((r) => r.results)
    .catch(() => {
      notWhole();
      return [];
    });
  const days = new Map<string, number[]>();
  for (const r of rows) days.set(r.day, [...(days.get(r.day) ?? []), r.minutes]);
  const within = (sorted: number[], share: number) => Math.round(sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] * 10) / 10;
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, minutes]) => {
      const sorted = minutes.sort((a, b) => a - b);
      return { label: day, values: [sorted.length, within(sorted, 0.5), within(sorted, 0.9)] };
    });
}

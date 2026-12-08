// Apple's own numbers for the funnel (#60, Yurii 3 Nov): App Store Connect's
// Analytics Reports, read with the key "Outer News Reports" (docs/setup.md).
// Apple never tells the app who installed from where; these reports count, per
// day, the App Store page views and the first-time downloads by where they came
// from: the website's campaign (`ct=web-…`, site/stores.ts), a web referrer,
// search, browse. One ongoing report request for the app (made once, then
// kept), Apple builds its daily instances a day or two late; each instance is
// read once and kept in ADMIN_KV, and a day's numbers are its newest instance's.
import { base64url, pemToDer } from "../push/fcm";
import type { AdminEnv } from "./env";

/** Outer News in the App Store (docs/setup.md). */
export const APP_ID = "6822820350";
const API = "https://api.appstoreconnect.apple.com/v1";

/** The two daily reports read: downloads by source and campaign, and page views and impressions. */
export const REPORTS = { downloads: "App Downloads Standard", engagement: "App Store Discovery and Engagement Standard" } as const;
type ReportKind = keyof typeof REPORTS;

/** One day's numbers from Apple. */
export interface AppleDay {
  /** First-time downloads: all, by source type, by campaign, by referring website. */
  downloads: number;
  downloadsBySource: Record<string, number>;
  downloadsByCampaign: Record<string, number>;
  downloadsByWeb: Record<string, number>;
  /** Product page views and impressions: all, and page views by source type and campaign (when the report gives one). */
  pageViews: number;
  impressions: number;
  pageViewsBySource: Record<string, number>;
  pageViewsByCampaign: Record<string, number>;
}

const emptyDay = (): AppleDay => ({
  downloads: 0,
  downloadsBySource: {},
  downloadsByCampaign: {},
  downloadsByWeb: {},
  pageViews: 0,
  impressions: 0,
  pageViewsBySource: {},
  pageViewsByCampaign: {},
});

let signingKey: { pem: string; key: CryptoKey } | undefined;

/** A token for App Store Connect's API: ES256, the key's id, our issuer, 15 minutes. */
async function token(env: AdminEnv, now: Date): Promise<string> {
  if (!env.ASC_PRIVATE_KEY) throw new Error("No App Store Connect key yet (ASC_PRIVATE_KEY)");
  if (signingKey?.pem !== env.ASC_PRIVATE_KEY) {
    signingKey = {
      pem: env.ASC_PRIVATE_KEY,
      key: await crypto.subtle.importKey("pkcs8", pemToDer(env.ASC_PRIVATE_KEY), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]),
    };
  }
  const iat = Math.floor(now.getTime() / 1000);
  const text = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const head = `${text({ alg: "ES256", kid: env.ASC_KEY_ID, typ: "JWT" })}.${text({ iss: env.ASC_ISSUER_ID, iat, exp: iat + 900, aud: "appstoreconnect-v1" })}`;
  // WebCrypto's ECDSA signature is r‖s, as JWT's ES256 wants.
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey.key, new TextEncoder().encode(head));
  return `${head}.${base64url(new Uint8Array(signature))}`;
}

type Doc = { data: { id: string; attributes?: Record<string, unknown> }[] | { id: string } };

async function asc(env: AdminEnv, fetcher: typeof fetch, path: string, jwt: string, body?: unknown): Promise<Doc> {
  const response = await fetcher(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${jwt}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await response.json().catch(() => null)) as (Doc & { errors?: { detail?: string; title?: string }[] }) | null;
  if (!response.ok || !json) throw new Error(`App Store Connect: HTTP ${response.status} ${json?.errors?.[0]?.detail ?? json?.errors?.[0]?.title ?? ""}`.trim());
  return json;
}
const list = (doc: Doc) => (Array.isArray(doc.data) ? doc.data : []);

const KV = { request: "asc-request", reports: "asc-reports", instances: "asc-instances" };

/** One daily instance of a report, as read: the day Apple made it, and our app's numbers for each day in it. */
export interface Instance {
  kind: ReportKind;
  processed: string;
  days: Record<string, AppleDay>;
}

/**
 * Every instance read so far, in one KV value: opening the page costs one read
 * however many days there are (until 8 Dec 2026 it was one read after another
 * per instance, 12 seconds), and an instance read twice, by two page views at
 * the same moment, replaces itself instead of counting twice.
 */
export interface AppleStore {
  /** When Apple last had nothing new for us. */
  checked: string | null;
  instances: Record<string, Instance>;
  /** The column names of the last file read of each report, to see what Apple gives. */
  columns?: Partial<Record<ReportKind, string[]>>;
}

/** Apple makes its reports once a day, so it is asked at most this often. */
const CHECK_MS = 60 * 60_000;

/** Gzipped TSV to rows of named columns. */
async function tsvRows(gzipped: ArrayBuffer): Promise<Record<string, string>[]> {
  const text = await new Response(new Blob([gzipped]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
  const names = (head ?? "").split("\t").map((n) => n.trim().toLowerCase());
  return lines.map((line) => Object.fromEntries(line.split("\t").map((v, i) => [names[i], v.trim()])));
}

const add = (map: Record<string, number>, key: string | undefined, n: number) => {
  const k = key && key !== "" ? key : "(none)";
  map[k] = (map[k] ?? 0) + n;
};

/**
 * Sums one instance's rows into its days: only our app's rows, and for
 * downloads only first-time ones (not redownloads or updates). Column names as
 * Apple's reports have them, matched without case.
 */
export function sumRows(kind: ReportKind, rows: Record<string, string>[], days: Map<string, AppleDay>): void {
  for (const row of rows) {
    const app = row["app apple identifier"];
    if (app && app !== APP_ID) continue;
    const date = row["date"];
    if (!date) continue;
    const day = days.get(date) ?? emptyDay();
    days.set(date, day);
    const n = Number(row["counts"]) || 0;
    if (kind === "downloads") {
      if (!/first[- ]time/i.test(row["download type"] ?? "")) continue;
      day.downloads += n;
      add(day.downloadsBySource, row["source type"], n);
      if (row["campaign"]) add(day.downloadsByCampaign, row["campaign"], n);
      if (/web/i.test(row["source type"] ?? "")) add(day.downloadsByWeb, row["source info"], n);
    } else {
      const event = (row["event"] ?? "").toLowerCase();
      if (event.includes("impression")) day.impressions += n;
      else if (event.includes("page view")) {
        day.pageViews += n;
        add(day.pageViewsBySource, row["source type"], n);
        if (row["campaign"]) add(day.pageViewsByCampaign, row["campaign"], n);
      }
    }
  }
}

/** What reading Apple's reports found: for the Downloads tab. */
export interface AppleStatus {
  request: string | null;
  reports: Partial<Record<ReportKind, string>>;
  instancesRead: number;
  /** Instances waiting for the next view: above 0, the days are not complete yet. */
  left: number;
  error: string | null;
}

/** Said next to Apple's numbers while some of its files are still to be read; empty when none are. */
export const appleLeft = (status: AppleStatus) =>
  status.left ? ` Not complete yet: ${status.left} of Apple's daily files are still to be read, 6 each time the page is opened.` : "";

/**
 * Makes sure the ongoing report request exists, then reads up to `max` daily
 * instances not read yet, side by side, and keeps them in ADMIN_KV. Asks Apple
 * nothing within an hour of finding nothing new. Never throws: the report
 * shows the error instead, with the days it already has.
 */
export async function syncApple(env: AdminEnv, fetcher: typeof fetch = fetch, now = new Date(), max = 6): Promise<{ status: AppleStatus; store: AppleStore }> {
  const status: AppleStatus = { request: null, reports: {}, instancesRead: 0, left: 0, error: null };
  let store: AppleStore = { checked: null, instances: {} };
  try {
    const [kept, knownRequest, knownReports] = await Promise.all([
      env.ADMIN_KV.get<AppleStore>(KV.instances, "json"),
      env.ADMIN_KV.get(KV.request),
      env.ADMIN_KV.get<Partial<Record<ReportKind, string>>>(KV.reports, "json"),
    ]);
    store = kept ?? store;
    status.request = knownRequest;
    status.reports = knownReports ?? {};
    if (store.checked && now.getTime() - Date.parse(store.checked) < CHECK_MS) return { status, store };
    if (!env.ASC_PRIVATE_KEY) return { status: { ...status, error: "No App Store Connect key yet." }, store };
    const jwt = await token(env, now);
    if (!status.request) {
      const found = list(await asc(env, fetcher, `/apps/${APP_ID}/analyticsReportRequests?filter[accessType]=ONGOING`, jwt));
      status.request =
        found[0]?.id ??
        ((
          await asc(env, fetcher, "/analyticsReportRequests", jwt, {
            data: { type: "analyticsReportRequests", attributes: { accessType: "ONGOING" }, relationships: { app: { data: { type: "apps", id: APP_ID } } } },
          })
        ).data as { id: string }).id;
      await env.ADMIN_KV.put(KV.request, status.request);
    }
    const missing = (Object.keys(REPORTS) as ReportKind[]).filter((kind) => !status.reports[kind]);
    for (const kind of missing) {
      const found = list(await asc(env, fetcher, `/analyticsReportRequests/${status.request}/reports?filter[name]=${encodeURIComponent(REPORTS[kind])}`, jwt));
      if (found[0]) status.reports[kind] = found[0].id;
    }
    if (missing.length) await env.ADMIN_KV.put(KV.reports, JSON.stringify(status.reports));
    const listed = await Promise.all(
      (Object.keys(status.reports) as ReportKind[]).map(async (kind) =>
        list(await asc(env, fetcher, `/analyticsReports/${status.reports[kind]}/instances?filter[granularity]=DAILY&limit=200`, jwt)).map((i) => ({
          id: i.id,
          kind,
          processed: String(i.attributes?.processingDate ?? ""),
        })),
      ),
    );
    // The newest first, both reports together, so a part read is the latest days of each.
    const unread = listed
      .flat()
      .filter((i) => !store.instances[i.id])
      .sort((a, b) => b.processed.localeCompare(a.processed));
    const columns = { ...store.columns };
    const tried = await Promise.allSettled(
      unread.slice(0, max).map(async ({ id, kind, processed }): Promise<[string, Instance][]> => {
        let files = 0;
        const days = new Map<string, AppleDay>();
        for (const segment of list(await asc(env, fetcher, `/analyticsReportInstances/${id}/segments`, jwt))) {
          const url = segment.attributes?.url;
          if (typeof url !== "string") continue;
          const file = await fetcher(url);
          if (!file.ok) throw new Error(`App Store Connect: a report file answered HTTP ${file.status}`);
          const rows = await tsvRows(await file.arrayBuffer());
          if (rows[0]) columns[kind] = Object.keys(rows[0]);
          sumRows(kind, rows, days);
          files++;
        }
        // Listed before its files are there: left unread, for the next check.
        return files ? [[id, { kind, processed, days: Object.fromEntries(days) }]] : [];
      }),
    );
    // Each file on its own: one that fails is tried again, the others are kept.
    const read = tried.flatMap((t) => (t.status === "fulfilled" ? t.value : []));
    const refused = tried.find((t) => t.status === "rejected");
    status.instancesRead = read.length;
    status.left = Math.max(0, unread.length - max);
    store = { checked: status.left || refused ? null : now.toISOString(), instances: { ...store.instances, ...Object.fromEntries(read) }, columns };
    await env.ADMIN_KV.put(KV.instances, JSON.stringify(store));
    if (refused) throw refused.reason;
  } catch (error) {
    status.error = String(error instanceof Error ? error.message : error).replace(/[<>&]/g, "");
  }
  return { status, store };
}

function merge(a: AppleDay, b: AppleDay): AppleDay {
  const maps = (x: Record<string, number>, y: Record<string, number>) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) out[k] = (out[k] ?? 0) + v;
    return out;
  };
  return {
    downloads: a.downloads + b.downloads,
    downloadsBySource: maps(a.downloadsBySource, b.downloadsBySource),
    downloadsByCampaign: maps(a.downloadsByCampaign, b.downloadsByCampaign),
    downloadsByWeb: maps(a.downloadsByWeb, b.downloadsByWeb),
    pageViews: a.pageViews + b.pageViews,
    impressions: a.impressions + b.impressions,
    pageViewsBySource: maps(a.pageViewsBySource, b.pageViewsBySource),
    pageViewsByCampaign: maps(a.pageViewsByCampaign, b.pageViewsByCampaign),
  };
}

/**
 * Each day from `start` to `end` (UTC, as Apple's), from the newest instance of
 * each report that has it. Apple sends a day again in the next instances until
 * it is complete (downloads 2 days, engagement 3), each time whole, and "more
 * recent" replaces "earlier" (Apple, Analytics Reports, data completeness and
 * corrections). Until 8 Dec 2026 they were added up here: downloads showed
 * about twice, page views and impressions about three times what they were.
 */
export function appleDays(store: AppleStore, start: string, end: string): Map<string, AppleDay> {
  const newest = new Map<string, Instance>();
  for (const instance of Object.values(store.instances)) {
    for (const date of Object.keys(instance.days)) {
      if (date < start || date > end) continue;
      const key = `${date} ${instance.kind}`;
      const best = newest.get(key);
      if (!best || instance.processed > best.processed) newest.set(key, instance);
    }
  }
  const days = new Map<string, AppleDay>();
  for (const [key, instance] of [...newest].sort((a, b) => a[0].localeCompare(b[0]))) {
    const date = key.slice(0, 10);
    days.set(date, merge(days.get(date) ?? emptyDay(), instance.days[date]));
  }
  return days;
}

/** The days of a range summed; null when none is stored. */
export function sumDays(days: Map<string, AppleDay>, start: string, end: string): AppleDay | null {
  let total: AppleDay | null = null;
  for (const [date, day] of days) if (date >= start && date <= end) total = merge(total ?? emptyDay(), day);
  return total;
}

/** From the website: the campaigns of our buttons (`web…`) and Safari's or any site's referral from outernews.app. */
export const fromWebsite = (map: Record<string, number>) => Object.entries(map).reduce((s, [k, v]) => s + (/^web/.test(k) || /outernews\.app/.test(k) ? v : 0), 0);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const top = (map: Record<string, number>) =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

/** The Downloads tab: what Apple reported for the last 30 days, with where downloads and page views came from. */
export async function downloadsTab(env: AdminEnv, fetcher: typeof fetch = fetch, now = new Date(), notWhole: () => void = () => {}): Promise<string> {
  const { status, store } = await syncApple(env, fetcher, now);
  if (status.error || status.left) notWhole();
  const end = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const start = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const days = appleDays(store, start, end);
  const total = sumDays(days, start, end);
  const state = `<p class="note">Report request ${status.request ? esc(status.request) : "not made yet"}; reports found: ${
    Object.keys(status.reports).length ? Object.keys(status.reports).map((k) => REPORTS[k as ReportKind]).join(", ") : "none yet"
  }; read now: ${status.instancesRead} new.${status.error ? ` Apple said: ${status.error}` : ""}${appleLeft(status)} Days are UTC; Apple reports a day or two late.</p>`;
  if (!total) return `<section style="margin-top:20px"><h2>Downloads</h2><p class="muted">No day reported by Apple yet: the first reports come a day or two after the request, and Outer News's numbers start at its release.</p>${state}</section>`;
  const table = (title: string, rows: [string, number][]) =>
    `<section><h2>${esc(title)}</h2>${
      rows.length
        ? `<table><tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table>`
        : '<p class="muted">None.</p>'
    }</section>`;
  const byDay = [...days.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  return `<div class="cards"><div class="card"><p>First-time downloads, 30 days</p><b>${total.downloads.toLocaleString("en-US")}</b></div><div class="card"><p>Product page views</p><b>${total.pageViews.toLocaleString("en-US")}</b></div><div class="card"><p>Impressions</p><b>${total.impressions.toLocaleString("en-US")}</b></div><div class="card"><p>Downloads from the website</p><b>${(fromWebsite(total.downloadsByCampaign) + fromWebsite(total.downloadsByWeb)).toLocaleString("en-US")}</b></div></div>
<div class="grid">
${table("Downloads by source", top(total.downloadsBySource))}
${table("Downloads by campaign (website buttons: web-…)", top(total.downloadsByCampaign))}
${table("Downloads by referring website", top(total.downloadsByWeb))}
${table("Page views by source", top(total.pageViewsBySource))}
<section><h2>By day</h2><table><thead><tr><th></th><th>Downloads</th><th>Page views</th></tr></thead><tbody>${byDay
    .map(([d, v]) => `<tr><td>${d}</td><td class="n">${v.downloads}</td><td class="n">${v.pageViews}</td></tr>`)
    .join("")}</tbody></table></section>
</div>${state}`;
}

// Every visitor from Cloudflare Web Analytics (#60): visits and page views per
// day from Cloudflare's GraphQL, and its reason when it refuses.
import { describe, expect, it } from "vitest";
import { cloudflareDays, pushReceivedDays, sumCloudflare } from "../src/admin/cloudflare";
import type { AdminEnv } from "../src/admin/env";

const env = { CF_ACCOUNT_ID: "acct", CF_ANALYTICS_TOKEN: "t" } as AdminEnv;

describe("Cloudflare's visits", () => {
  it("reads each day's visits and page views, and sums a range", async () => {
    const fetcher = (async () =>
      Response.json({
        data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: [
          { count: 12, sum: { visits: 5 }, dimensions: { date: "2026-11-01" } },
          { count: 30, sum: { visits: 9 }, dimensions: { date: "2026-11-02" } },
        ] }] } },
        errors: null,
      })) as unknown as typeof fetch;
    const days = await cloudflareDays(env, "2026-11-01", "2026-11-02", fetcher);
    expect(sumCloudflare(days, "2026-11-01", "2026-11-02")).toEqual({ visits: 14, pageViews: 42 });
    expect(sumCloudflare(days, "2026-11-02", "2026-11-02")).toEqual({ visits: 9, pageViews: 30 });
  });

  it("says what is missing, or what Cloudflare said", async () => {
    await expect(cloudflareDays({ CF_ACCOUNT_ID: "acct" } as AdminEnv, "a", "b")).rejects.toThrow("No Cloudflare analytics token yet");
    const refused = (async () => Response.json({ data: null, errors: [{ message: "not authorized for that account" }] })) as unknown as typeof fetch;
    await expect(cloudflareDays(env, "2026-11-01", "2026-11-02", refused)).rejects.toThrow("Cloudflare: HTTP 200 not authorized for that account");
  });
});

describe("Notifications received (#359)", () => {
  it("asks Analytics Engine's SQL API for each UTC day's count by platform", async () => {
    let asked: { url: string; body: string } | null = null;
    const fetcher = (async (url: string, init: RequestInit) => {
      asked = { url, body: String(init.body) };
      return Response.json({ data: [
        { day: "2026-12-01", platform: "android", received: "7" },
        { day: "2026-12-01", platform: "ios", received: 3 },
        { day: "2026-12-02", platform: "android", received: 2 },
        { day: "2026-12-02", platform: "web", received: 99 },
      ] });
    }) as unknown as typeof fetch;
    const days = await pushReceivedDays(env, "2026-11-26", fetcher);
    expect(asked!.url).toBe("https://api.cloudflare.com/client/v4/accounts/acct/analytics_engine/sql");
    expect(asked!.body).toContain("FROM push_received WHERE timestamp >= toDateTime('2026-11-26 00:00:00')");
    expect([...days]).toEqual([
      ["2026-12-01", { android: 7, ios: 3 }],
      ["2026-12-02", { android: 2, ios: 0 }],
    ]);
  });

  it("says what Cloudflare said, and takes only a date", async () => {
    const refused = (async () => new Response("table push_received not found", { status: 422 })) as unknown as typeof fetch;
    await expect(pushReceivedDays(env, "2026-11-26", refused)).rejects.toThrow("Cloudflare: HTTP 422 table push_received not found");
    await expect(pushReceivedDays(env, "2026-11-26'; DROP", refused)).rejects.toThrow("Bad start date");
  });
});

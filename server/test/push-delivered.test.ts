// Notifications received, counted with no id (Yurii, 27 Nov 2026), in Workers
// Analytics Engine, not D1 (Roman's review of #359).
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { pushDelivered } from "../src/push/delivered";

function counted() {
  const points: AnalyticsEngineDataPoint[] = [];
  const dataset = { writeDataPoint: (p?: AnalyticsEngineDataPoint) => void points.push(p ?? {}) } as AnalyticsEngineDataset;
  return { env: { ...(env as Env), PUSH_RECEIVED: dataset, PUSH_RECEIVED_COUNT: "on" }, points };
}

describe("POST /v1/push/delivered", () => {
  it("writes one data point per notification received: its language and platform, nothing else", () => {
    const { env: e, points } = counted();
    expect(pushDelivered({ lang: "uk", platform: "android" }, e).status).toBe(204);
    expect(pushDelivered({ lang: "en", platform: "ios", token: "abc", id: 7 }, e).status).toBe(204);
    expect(points).toEqual([
      { blobs: ["uk", "android"], indexes: ["android"] },
      { blobs: ["en", "ios"], indexes: ["ios"] },
    ]);
  });

  it("takes only a language and a platform it knows", () => {
    const { env: e, points } = counted();
    for (const body of [null, {}, { lang: "xx", platform: "ios" }, { lang: "en", platform: "web" }, { lang: "en" }]) {
      expect(pushDelivered(body, e).status).toBe(400);
    }
    expect(points).toEqual([]);
  });

  it("counts nothing with its switch off, and the phone still gets 204", () => {
    const { env: e, points } = counted();
    for (const off of ["off", "", undefined]) {
      expect(pushDelivered({ lang: "uk", platform: "android" }, { ...e, PUSH_RECEIVED_COUNT: off }).status).toBe(204);
    }
    expect(points).toEqual([]);
  });

  it("never touches D1", () => {
    const { env: e, points } = counted();
    const noDb = { ...e, DB: { prepare: () => { throw new Error("D1 used"); } } as unknown as D1Database };
    expect(pushDelivered({ lang: "es", platform: "android" }, noDb).status).toBe(204);
    expect(points).toHaveLength(1);
  });

  it("answers 204 through the API, and 405 to a GET", async () => {
    const post = await exports.default.fetch("https://api.test/v1/push/delivered", { method: "POST", body: JSON.stringify({ lang: "es", platform: "android" }) });
    expect(post.status).toBe(204);
    expect((await exports.default.fetch("https://api.test/v1/push/delivered")).status).toBe(405);
  });
});

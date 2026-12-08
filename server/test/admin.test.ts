// The admin page (#60): its second lock (Cloudflare Access's sign-in token,
// checked by the Worker) and what it shows from Google Analytics.
import { env as workers } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handleAdmin } from "../src/admin/index";
import type { AdminEnv } from "../src/admin/env";
import { dayTable, eventLabel } from "../src/admin/page";
import { lastDays } from "../src/admin/index";
import { postSupportMessage } from "../src/support";

const TEAM = "test-team";
/** A KV namespace in memory, as the Worker's ADMIN_KV. */
function memoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (key: string, type?: string) => {
      const v = store.get(key);
      return v === undefined ? null : type === "json" ? JSON.parse(v) : v;
    },
    put: async (key: string, value: string) => void store.set(key, value),
  } as unknown as KVNamespace;
}

const baseEnv = () => ({ DB: workers.DB, GA_PROPERTY: "123", ACCESS_TEAM: TEAM, ACCESS_AUD: "aud-admin", ADMIN_EMAILS: "yurii@example.com, roman@example.com", GA_CLIENT_EMAIL: "reader@x.iam.gserviceaccount.com", ASC_KEY_ID: "K", ASC_ISSUER_ID: "I", CF_ACCOUNT_ID: "acct" });
const env: AdminEnv = { ...baseEnv(), ADMIN_KV: memoryKv() };

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (text: string) => b64url(new TextEncoder().encode(text));

async function keyPair() {
  return (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
}

async function token(privateKey: CryptoKey, claims: Record<string, unknown>, kid = "k1") {
  const head = b64urlText(JSON.stringify({ alg: "RS256", kid }));
  const body = b64urlText(JSON.stringify(claims));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** Access's keys, and Google's sign-in and reports, all answered here. */
function fakeFetch(publicJwk: JsonWebKey, reports: unknown[] = [], kid = "k1"): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `https://${TEAM}.cloudflareaccess.com/cdn-cgi/access/certs`) return Response.json({ keys: [{ ...publicJwk, kid }] });
    if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "t", expires_in: 3600 });
    if (url.includes(":batchRunReports")) return Response.json({ reports });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
}

const claims = (email: string, minutes = 60) => ({ iss: `https://${TEAM}.cloudflareaccess.com`, aud: ["aud-admin"], email, exp: Math.floor(Date.now() / 1000) + minutes * 60 });

describe("the admin page's lock", () => {
  it("answers 403 without Access's token, for anyone not on the list, for an expired or forged token", async () => {
    const { publicKey, privateKey } = await keyPair();
    const other = await keyPair();
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
    const go = async (t?: string) =>
      (await handleAdmin(new Request("https://admin.test/", { headers: t ? { "cf-access-jwt-assertion": t } : {} }), env, fakeFetch(jwk))).status;
    expect(await go()).toBe(403);
    expect(await go(await token(privateKey, claims("stranger@example.com")))).toBe(403);
    expect(await go(await token(privateKey, claims("yurii@example.com", -5)))).toBe(403);
    expect(await go(await token(other.privateKey, claims("yurii@example.com")))).toBe(403);
    expect(await go(await token(privateKey, { ...claims("yurii@example.com"), iss: "https://evil.cloudflareaccess.com" }))).toBe(403);
    expect(await go(await token(privateKey, { ...claims("yurii@example.com"), aud: ["another-app"] }))).toBe(403);
    expect(await go(await token(privateKey, { ...claims("yurii@example.com"), aud: undefined }))).toBe(403);
    expect(await go(await token(privateKey, claims("Yurii@Example.com")))).toBe(200);
  });

  it("is never cached or indexed, offers to connect Google when there is no key, and takes a rotated Access key", async () => {
    const { publicKey, privateKey } = await keyPair();
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
    const response = await handleAdmin(
      new Request("https://admin.test/?tab=app", { headers: { "cf-access-jwt-assertion": await token(privateKey, claims("roman@example.com"), "k2") } }),
      env,
      fakeFetch(jwk, [], "k2"),
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await response.text()).toContain("Connect Google Analytics");
  });
});

describe("the website tab", () => {
  it("shows the totals against the period before, and the tables", async () => {
    const { publicKey, privateKey } = await keyPair();
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
    // A real-looking key: generated here, never one of ours.
    const pk = (await crypto.subtle.exportKey("pkcs8", privateKey)) as ArrayBuffer;
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(pk)))}\n-----END PRIVATE KEY-----\n`;
    const withKey = { ...env, GA_SERVICE_ACCOUNT: JSON.stringify({ client_email: "r@x.iam.gserviceaccount.com", private_key: pem, project_id: "x" }) };
    const row = (key: string[], values: number[]) => ({ dimensionValues: key.map((value) => ({ value })), metricValues: values.map((v) => ({ value: String(v) })) });
    const reports = [
      { rows: [row(["now"], [120, 80, 150, 400, 6000]), row(["before"], [100, 70, 120, 300, 4000])] },
      { rows: [row(["google / organic"], [90, 70])] },
      { rows: [row(["/uk"], [200, 60])] },
      { rows: [row(["Ukraine"], [50])] },
      { rows: [row(["new"], [80, 90]), row(["returning"], [55, 60])] },
    ];
    const html = await (
      await handleAdmin(
        new Request("https://admin.test/?tab=website&days=7", { headers: { "cf-access-jwt-assertion": await token(privateKey, claims("yurii@example.com"), "k3") } }),
        withKey,
        fakeFetch(jwk, reports, "k3"),
      )
    ).text();
    expect(html).toContain("<b>120</b><span class=\"up\">+20%</span>");
    // Returning users come from Google's new/returning split, not users less new users.
    expect(html).toContain("Returning users</p><b>55</b>");
    expect(html).toContain("google / organic");
    expect(html).toContain("/uk");
    expect(html).toContain('aria-current="page">7 days');
  });
});

describe("the page's speed (8 Dec 2026: Daily took 12 seconds)", () => {
  /** The page for one view, with how often Google's reports were asked for. */
  async function setup(kid: string, ga: () => Response | Promise<Response>, cloudflare?: () => Response) {
    const { publicKey, privateKey } = await keyPair();
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
    const pk = (await crypto.subtle.exportKey("pkcs8", privateKey)) as ArrayBuffer;
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(pk)))}\n-----END PRIVATE KEY-----\n`;
    const e: AdminEnv = { ...baseEnv(), ADMIN_KV: memoryKv(), CF_ANALYTICS_TOKEN: "cf-test", GA_SERVICE_ACCOUNT: JSON.stringify({ client_email: `${kid}@x.iam.gserviceaccount.com`, private_key: pem, project_id: "x" }) };
    const asked = { signIns: 0, reports: 0 };
    const others = fakeFetch(jwk, [], kid);
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://oauth2.googleapis.com/token") asked.signIns++;
      if (String(input).includes(":batchRunReports")) {
        asked.reports++;
        return ga();
      }
      if (cloudflare && String(input).includes("api.cloudflare.com")) return cloudflare();
      // Apple: 10 daily instances of one report, each with one file.
      if (String(input).includes("/reports?")) return Response.json({ data: [] });
      if (String(input).includes("/instances?")) return Response.json({ data: Array.from({ length: 10 }, (_, i) => ({ id: `I${i}`, attributes: { processingDate: `2026-11-${10 + i}` } })) });
      if (String(input).endsWith("/segments")) return Response.json({ data: [{ id: "S", attributes: { url: "https://files.test/x.gz" } }] });
      if (String(input) === "https://files.test/x.gz") return new Response(new Blob(["Date\tCounts\n"]).stream().pipeThrough(new CompressionStream("gzip")));
      return others(input, init);
    }) as typeof fetch;
    const open = async (query: string, email = "yurii@example.com") =>
      handleAdmin(new Request(`https://admin.test/${query}`, { headers: { "cf-access-jwt-assertion": await token(privateKey, claims(email), kid) } }), e, fetcher);
    return { open, asked, e };
  }
  const answer = () => Response.json({ reports: Array.from({ length: 5 }, () => ({ rows: [] })) });

  it("signs in to Google once a view, and keeps a tab's numbers for 5 minutes, each period apart, unless asked again", async () => {
    const { open, asked } = await setup("k-speed", answer);
    const first = await (await open("?tab=app&days=7")).text();
    expect(asked).toEqual({ signIns: 1, reports: 5 });
    const again = await (await open("?tab=app&days=7", "roman@example.com")).text();
    expect(asked.reports).toBe(5);
    expect(again).toContain("roman@example.com");
    expect(again).not.toContain("yurii@example.com");
    // The same sections, with nothing to wait for.
    expect(first).toContain('<p class="wait"');
    expect(again).not.toContain('<p class="wait"');
    expect(again.slice(again.indexOf('<div class="cards">'))).toBe(first.slice(first.indexOf('<div class="cards">')));
    expect(again).toContain('href="?tab=app&amp;days=7&amp;fresh=1"');
    await (await open("?tab=app&days=28")).text();
    expect(asked.reports).toBe(10);
    await (await open("?tab=app&days=7&fresh=1")).text();
    expect(asked.reports).toBe(15);
  });

  it("does not keep numbers read while a source was failing", async () => {
    const { open, asked } = await setup("k-fail", () => Response.json({ error: { message: "quota" } }, { status: 429 }));
    expect(await (await open("?tab=app&days=7")).text()).toContain("Google Analytics did not answer");
    const before = asked.reports;
    await (await open("?tab=app&days=7")).text();
    expect(asked.reports).toBeGreaterThan(before);
  });

  it("does not keep a tab whose source failed behind an HTTP 200", async () => {
    let ok = false;
    const { open, asked } = await setup("k-200", answer, () => Response.json(ok ? { data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: [] }] } } } : { data: null, errors: [{ message: "rate limited" }] }));
    const failing = await (await open("?tab=website&days=7")).text();
    expect(failing).toContain("not available right now");
    expect(failing).not.toContain("kept for 5 minutes");
    ok = true;
    const before = asked.reports;
    expect(await (await open("?tab=website&days=7")).text()).toContain("kept for 5 minutes");
    expect(asked.reports).toBeGreaterThan(before);
  });

  it("goes on reading Apple's files at each view, and says so, until all are read", async () => {
    const { open, e } = await setup("k-apple", answer);
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const pk = (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer;
    e.ASC_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(pk)))}\n-----END PRIVATE KEY-----\n`;
    await e.ADMIN_KV.put("asc-request", "REQ1");
    await e.ADMIN_KV.put("asc-reports", JSON.stringify({ downloads: "R-DL" }));
    const views: string[] = [];
    for (let i = 0; i < 3; i++) views.push(await (await open("?tab=downloads")).text());
    expect(views[0]).toContain("Not complete yet: 4 of Apple's daily files");
    expect(views[1]).not.toContain("Not complete yet");
    expect(views[1]).toContain("read now: 4 new");
    // Complete, so kept: the third view is the second's.
    expect(views[2]).toContain("read now: 4 new");
  });

  it("sends the tabs before the numbers are there, and stays behind the lock when they are kept", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const { open } = await setup("k-stream", async () => (await held, answer()));
    const reader = (await open("?tab=app&days=7")).body!.pipeThrough(new TextDecoderStream()).getReader();
    const top = (await reader.read()).value!;
    expect(top).toContain("Getting the numbers");
    expect(top).toContain(">Downloads</a>");
    expect(top).not.toContain('<div class="cards">');
    release();
    let rest = "";
    for (let r = await reader.read(); !r.done; r = await reader.read()) rest += r.value;
    expect(rest).toContain('<div class="cards">');
    expect(rest).toContain("</html>");
    expect((await open("?tab=app&days=7", "stranger@example.com")).status).toBe(403);
  });
});

describe("the website tab, day by day", () => {
  // Yurii, 5 Nov: "new versus returning, for each day".
  it("lists every day of the period, today first, with new and returning visitors, sessions and Cloudflare's visits", () => {
    expect(lastDays(3, new Date("2026-11-05T09:00:00Z"))).toEqual(["2026-11-05", "2026-11-04", "2026-11-03"]);
    const perDay = {
      rows: [
        { key: ["20261105", "new"], values: [1, 1] },
        { key: ["20261104", "new"], values: [2, 2] },
        { key: ["20261104", "returning"], values: [1, 3] },
      ],
    };
    const cf = new Map([["2026-11-04", { visits: 9, pageViews: 14 }]]);
    const html = dayTable(["2026-11-05", "2026-11-04", "2026-11-03"], perDay, cf);
    const rows = html.match(/<tr><td>[^<]+<\/td>(<td class="n">[^<]+<\/td>){4}<\/tr>/g) ?? [];
    expect(rows).toEqual([
      '<tr><td>Thu 5 Nov</td><td class="n">1</td><td class="n">0</td><td class="n">1</td><td class="n">0</td></tr>',
      '<tr><td>Wed 4 Nov</td><td class="n">2</td><td class="n">1</td><td class="n">5</td><td class="n">9</td></tr>',
      '<tr><td>Tue 3 Nov</td><td class="n">0</td><td class="n">0</td><td class="n">0</td><td class="n">0</td></tr>',
    ]);
    // Without Cloudflare's numbers the column says so instead of showing zeros.
    expect(dayTable(["2026-11-04"], perDay, null)).toContain('<td class="n">–</td></tr>');
    expect(dayTable(["2026-11-04"], null, cf)).toContain('<td class="n">0</td><td class="n">0</td><td class="n">0</td><td class="n">9</td>');
  });
});

describe("event names in words", () => {
  it("names the app's events, and the design and scroll ones by their value", () => {
    expect(eventLabel("open_article")).toBe("Articles opened");
    expect(eventLabel("design_garnet")).toBe("Design chosen: garnet");
    expect(eventLabel("feed_scroll_20")).toBe("Scrolled 20 rows");
    expect(eventLabel("something_new")).toBe("something_new");
  });
});

describe("Connect Google Analytics (the page's own key)", () => {
  it("makes the key once, only from the page itself, keeps the private part, and shows only the certificate", async () => {
    const { publicKey, privateKey } = await keyPair();
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
    const kv = memoryKv();
    const e: AdminEnv = { ...baseEnv(), ADMIN_KV: kv };
    const signed = async (init: RequestInit = {}) => ({ ...init, headers: { ...(init.headers as Record<string, string>), "cf-access-jwt-assertion": await token(privateKey, claims("yurii@example.com"), "k4") } });
    // From another site: refused, and no key is made.
    const foreign = await handleAdmin(new Request("https://admin.test/connect", await signed({ method: "POST", headers: { origin: "https://evil.test" } })), e, fakeFetch(jwk, [], "k4"));
    expect(foreign.status).toBe(403);
    expect(await kv.get("google-key")).toBeNull();
    // From the page: a key is made and the page shows its certificate once Google refuses the unknown key.
    const made = await handleAdmin(new Request("https://admin.test/connect", await signed({ method: "POST", headers: { origin: "https://admin.test" } })), e, fakeFetch(jwk, [], "k4"));
    expect(made.status).toBe(303);
    // As Chrome sends it under the page's no-referrer policy: Origin "null", Sec-Fetch-Site same-origin.
    const viaChrome = await handleAdmin(new Request("https://admin.test/connect", await signed({ method: "POST", headers: { origin: "null", "sec-fetch-site": "same-origin" } })), e, fakeFetch(jwk, [], "k4"));
    expect(viaChrome.status).toBe(303);
    const crossSite = await handleAdmin(new Request("https://admin.test/connect", await signed({ method: "POST", headers: { origin: "null", "sec-fetch-site": "cross-site" } })), e, fakeFetch(jwk, [], "k4"));
    expect(crossSite.status).toBe(403);
    const stored = (await kv.get("google-key", "json")) as { privateKeyPem: string; certificatePem: string };
    expect(stored.privateKeyPem).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
    expect(stored.certificatePem).toMatch(/^-----BEGIN CERTIFICATE-----\n/);
    // A second press keeps the same key.
    await handleAdmin(new Request("https://admin.test/connect", await signed({ method: "POST", headers: { origin: "https://admin.test" } })), e, fakeFetch(jwk, [], "k4"));
    expect(((await kv.get("google-key", "json")) as { certificatePem: string }).certificatePem).toBe(stored.certificatePem);
    const refusing = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("cloudflareaccess.com")) return Response.json({ keys: [{ ...jwk, kid: "k4" }] });
      if (url === "https://oauth2.googleapis.com/token") return Response.json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, { status: 400 });
      return new Response("unexpected", { status: 500 });
    }) as typeof fetch;
    const html = await (await handleAdmin(new Request("https://admin.test/?tab=website", await signed()), e, refusing)).text();
    expect(html).toContain("upload this certificate to Google");
    expect(html).toContain(stored.certificatePem);
    expect(html).not.toContain("PRIVATE KEY");
  });

  it("makes a certificate that verifies with its own public key", async () => {
    const { makeSelfKey } = await import("../src/admin/selfkey");
    const key = await makeSelfKey("Test", new Date("2026-10-29T00:00:00Z"));
    const der = Uint8Array.from(atob(key.certificatePem.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
    expect(der[0]).toBe(0x30);
    // The certificate's TBS part, its signature, and the SPKI inside it: the signature checks out.
    const len = (at: number): [number, number] => (der[at] < 0x80 ? [der[at], at + 1] : [[...der.slice(at + 1, at + 1 + (der[at] & 0x7f))].reduce((n, b) => n * 256 + b, 0), at + 1 + (der[at] & 0x7f)]);
    const [, outerBody] = len(1);
    const tbsStart = outerBody;
    const [tbsLen, tbsBody] = len(tbsStart + 1);
    const tbs = der.slice(tbsStart, tbsBody + tbsLen);
    const sigStart = der.lastIndexOf(0x03, der.length - 256);
    const sig = der.slice(der.length - 256);
    expect(sigStart).toBeGreaterThan(0);
    const priv = key.privateKeyPem.replace(/-----[^-]+-----|\s/g, "");
    const pk = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(priv), (c) => c.charCodeAt(0)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, true, ["sign"]);
    const pubJwk = (await crypto.subtle.exportKey("jwk", pk)) as JsonWebKey;
    const pub = await crypto.subtle.importKey("jwk", { kty: "RSA", n: pubJwk.n, e: pubJwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pub, sig, tbs)).toBe(true);
  });
});

describe("the Messages tab (#220)", () => {
  const device = "device-0123456789abcdef0123456789abcdef";
  const at = new Date("2026-10-29T10:00:00Z");
  const write = (text: string, lang = "en", app = "1.0.0 (47)") => postSupportMessage({ device, text, lang, app }, "203.0.113.1", workers, at);
  const threadId = async () => (await workers.DB.prepare("SELECT id FROM support_threads").first<string>("id"))!;
  /** Requests to the page as Yurii, signed in through Access (or without the token, `withLock` false). */
  const signedIn = async (kid: string) => {
    const { publicKey, privateKey } = await keyPair();
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
    const lock = await token(privateKey, claims("yurii@example.com"), kid);
    return (path: string, init: { method?: string; headers?: Record<string, string>; form?: Record<string, string> } = {}, withLock = true) =>
      handleAdmin(
        new Request(`https://admin.test${path}`, {
          method: init.method ?? "GET",
          headers: { ...(withLock ? { "cf-access-jwt-assertion": lock } : {}), ...init.headers },
          body: init.form ? new URLSearchParams(init.form) : undefined,
        }),
        env,
        fakeFetch(jwk, [], kid),
      );
  };

  it("shows each conversation, waiting ones first, with everything escaped and no Google needed", async () => {
    await write('<script>alert("x")</script> & more', "uk", "1.0.0 <47>");
    const go = await signedIn("m1");
    const response = await go("/?tab=messages");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("form-action 'self'");
    const html = await response.text();
    expect(html).toContain('aria-current="page">Messages');
    expect(html).toContain("Waiting for us");
    expect(html).toContain("Ukrainian · app 1.0.0 &lt;47&gt; · started 2026-10-29 10:00 UTC");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; more");
    expect(html).not.toContain("<script>");
    expect(html).toContain('action="/messages/reply"');
    expect(html).not.toContain("Connect Google Analytics");
    expect(html).not.toContain('aria-label="Period"');
  });

  it("replies and closes only from the page itself and behind the lock, then goes back to the tab", async () => {
    await write("Hello");
    const thread = await threadId();
    const go = await signedIn("m2");
    const count = async () => workers.DB.prepare("SELECT COUNT(*) AS n FROM support_messages WHERE sender = 'team'").first("n");
    const post = (path: string, headers: Record<string, string>, form: Record<string, string>, withLock = true) => go(path, { method: "POST", headers, form }, withLock);

    // From another site, or without Access's token: refused, nothing written.
    expect((await post("/messages/reply", { origin: "https://evil.test" }, { thread, text: "Hi" })).status).toBe(403);
    expect((await post("/messages/reply", { origin: "null", "sec-fetch-site": "cross-site" }, { thread, text: "Hi" })).status).toBe(403);
    expect((await post("/messages/reply", { "sec-fetch-site": "same-origin" }, { thread, text: "Hi" }, false)).status).toBe(403);
    expect((await post("/messages/close", { origin: "https://evil.test" }, { thread })).status).toBe(403);
    expect((await post("/messages/close", { "sec-fetch-site": "same-origin" }, { thread }, false)).status).toBe(403);
    expect(await count()).toBe(0);
    expect(await workers.DB.prepare("SELECT status FROM support_threads").first("status")).toBe("waiting");

    // An empty reply: an error, nothing written.
    expect((await post("/messages/reply", { "sec-fetch-site": "same-origin" }, { thread, text: "  " })).status).toBe(400);

    const sent = await post("/messages/reply", { origin: "null", "sec-fetch-site": "same-origin" }, { thread, text: "Thanks for writing." });
    expect(sent.status).toBe(303);
    expect(sent.headers.get("location")).toBe("/?tab=messages");
    expect(await count()).toBe(1);
    expect(await workers.DB.prepare("SELECT status, reply_push_pending FROM support_threads").first()).toEqual({ status: "answered", reply_push_pending: 1 });

    const closed = await post("/messages/close", { origin: "https://admin.test" }, { thread });
    expect(closed.status).toBe(303);
    expect(await workers.DB.prepare("SELECT status, closed_at IS NOT NULL AS c FROM support_threads").first()).toEqual({ status: "closed", c: 1 });
    // No reply into a closed conversation, and the page offers none.
    await post("/messages/reply", { "sec-fetch-site": "same-origin" }, { thread, text: "Late" });
    expect(await count()).toBe(1);
    const html = await (await go("/?tab=messages")).text();
    expect(html).toContain("Closed");
    expect(html).not.toContain('action="/messages/reply"');
  });
});

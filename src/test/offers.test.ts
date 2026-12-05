// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON responses in tests */
// Referral codes, offers and campaign banners: model rules, the Admin API against the real migrations (auth, drafts,
// publish workflow, audit, gate markers), the public reader, the static gate's scheduling, discovery, and the rollback.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminApi } from "@/lib/admin/api";
import type { JwksProvider } from "@/lib/admin/jwt";
import { createD1Reader } from "@/lib/catalog/d1-reader";
import {
  benefitLines,
  displayStatus,
  formatUtc,
  isLive,
  MAX_OFFERS_PER_PAGE,
  offerChangeDue,
  offerChangeTimes,
  offersForTool,
  vendorOf,
  type LiveOffer,
  type OfferData,
} from "@/lib/offers/model";
import { extractFindings, runDiscovery } from "@/lib/offers/discovery";
import { changesSince, decide } from "@/static/freshness";
import {
  goodClaims,
  goodEnv,
  makeKey,
  signJwt,
  staticJwks,
  type TestKey,
} from "./helpers/access-jwt";
import { assertSqliteAvailable, createTestDb, type TestDb } from "./helpers/sqlite-d1";

const NOW = 1_800_000_000;
const ORIGIN = "https://admin.test";
const CLOCK = "2026-10-26T12:00:00.000Z";

const data = (o: Partial<OfferData> = {}): OfferData => ({
  title: "Test offer",
  description: null,
  bannerText: null,
  imageUrl: null,
  campaignType: null,
  types: [],
  code: null,
  percentOff: null,
  maxDiscount: null,
  minPurchase: null,
  amountOff: null,
  currency: null,
  bonusAmount: null,
  bonusUnit: null,
  eligiblePlans: null,
  eligibility: null,
  instructions: null,
  url: null,
  ctaLabel: null,
  sourceUrl: null,
  startsAt: null,
  expiresAt: null,
  priority: 0,
  targets: [],
  ...o,
});
const live = (
  id: string,
  o: Partial<OfferData>,
  kind: "offer" | "campaign" = "offer",
): LiveOffer => ({
  id,
  kind,
  publishedAt: "2026-10-01T00:00:00.000Z",
  data: data(o),
});
const TOOL = { id: "t1", categoryIds: ["cat-a"], url: "https://www.alpha.example.com/app" };

describe("offer model", () => {
  it("states each benefit type only from recorded values, always with an explicit currency", () => {
    expect(benefitLines(data({ types: ["percent"], percentOff: 20 }))).toEqual(["20% off"]);
    expect(
      benefitLines(
        data({
          types: ["percent"],
          percentOff: 20,
          maxDiscount: 50,
          currency: "EUR",
          minPurchase: 10,
        }),
      ),
    ).toEqual(["20% off (up to 50 EUR)", "Minimum purchase 10 EUR"]);
    expect(benefitLines(data({ types: ["fixed"], amountOff: 15, currency: "INR" }))).toEqual([
      "15 INR off",
    ]);
    // never assumes a currency: no currency, no amount line
    expect(benefitLines(data({ types: ["fixed"], amountOff: 15 }))).toEqual([]);
    expect(
      benefitLines(data({ types: ["bonus"], bonusAmount: "500", bonusUnit: "credits" })),
    ).toEqual(["500 credits"]);
    expect(benefitLines(data({ types: ["referral"], code: "ALPHA20" }))).toEqual([]);
    // combined
    expect(
      benefitLines(
        data({
          types: ["referral", "percent", "bonus"],
          code: "A1B2",
          percentOff: 10,
          bonusAmount: "1 month",
          bonusUnit: "of Pro",
        }),
      ),
    ).toEqual(["10% off", "1 month of Pro"]);
  });

  it("derives Scheduled / Active / Expired from the published dates; draft and disabled are never live", () => {
    const d = { startsAt: "2026-11-01T00:00:00.000Z", expiresAt: "2026-12-01T00:00:00.000Z" };
    expect(displayStatus("published", d, "2026-10-31T23:59:59.000Z")).toBe("scheduled");
    expect(displayStatus("published", d, "2026-11-01T00:00:00.000Z")).toBe("active");
    expect(displayStatus("published", d, "2026-12-01T00:00:00.000Z")).toBe("expired");
    expect(displayStatus("draft", null, CLOCK)).toBe("draft");
    expect(displayStatus("disabled", null, CLOCK)).toBe("disabled");
    expect(displayStatus("pending_review", null, CLOCK)).toBe("pending_review");
    expect(isLive({ startsAt: null, expiresAt: null }, CLOCK)).toBe(true);
  });

  it("targets one tool, several tools, a vendor (official URL domain), a category, or every tool", () => {
    const at = (targets: OfferData["targets"]) =>
      offersForTool([live("o", { targets })], TOOL, CLOCK).length;
    expect(at([{ scope: "tool", id: "t1" }])).toBe(1);
    expect(
      at([
        { scope: "tool", id: "t2" },
        { scope: "tool", id: "t1" },
      ]),
    ).toBe(1);
    expect(at([{ scope: "tool", id: "t2" }])).toBe(0);
    expect(vendorOf(TOOL.url)).toBe("alpha.example.com");
    expect(at([{ scope: "vendor", domain: "example.com" }])).toBe(1); // subdomain of the vendor domain
    expect(at([{ scope: "vendor", domain: "other.com" }])).toBe(0);
    expect(at([{ scope: "category", id: "cat-a" }])).toBe(1);
    expect(at([{ scope: "category", id: "cat-b" }])).toBe(0);
    expect(at([{ scope: "all" }])).toBe(1);
    expect(at([])).toBe(0);
  });

  it("shows at most one campaign and three offers, by priority, without duplicate codes; skips scheduled and expired", () => {
    const all = [{ scope: "all" as const }];
    const out = offersForTool(
      [
        live("c-low", { targets: all, priority: 1 }, "campaign"),
        live("c-high", { targets: all, priority: 9 }, "campaign"),
        live("o1", { targets: all, code: "SAME", priority: 5 }),
        live("o1-dup", { targets: all, code: "same", priority: 4 }),
        live("o2", { targets: all, priority: 3 }),
        live("o3", { targets: all, priority: 2 }),
        live("o4", { targets: all, priority: 1 }),
        live("later", { targets: all, priority: 99, startsAt: "2027-01-01T00:00:00.000Z" }),
        live("gone", { targets: all, priority: 99, expiresAt: "2026-01-01T00:00:00.000Z" }),
      ],
      TOOL,
      CLOCK,
    );
    expect(out.map((o) => o.id)).toEqual(["c-high", "o1", "o2", "o3"]);
    expect(out.filter((o) => o.kind === "offer")).toHaveLength(MAX_OFFERS_PER_PAGE);
    // the public shape has no Admin-only fields
    expect(Object.keys(out[0]!)).not.toEqual(expect.arrayContaining(["sourceUrl"]));
    expect(out[0]).not.toHaveProperty("targets");
    expect(out[0]).not.toHaveProperty("priority");
  });

  it("schedules re-rendering only at the next START per tool page ('*' for site-wide); an expiry never forces a live render", () => {
    const tools = [
      { ...TOOL, slug: "alpha" },
      { id: "t9", slug: "beta", categoryIds: ["cat-b"], url: "https://beta.test" },
    ];
    const times = offerChangeTimes(
      [
        live("a", {
          targets: [{ scope: "tool", id: "t1" }],
          expiresAt: "2026-11-05T00:00:00.000Z",
        }),
        live("b", {
          targets: [{ scope: "category", id: "cat-a" }],
          startsAt: "2026-11-02T00:00:00.000Z",
        }),
        live("c", { targets: [{ scope: "tool", id: "t9" }] }), // no dates: nothing to schedule
      ],
      tools,
      CLOCK,
    );
    expect(times).toEqual({ alpha: "2026-11-02T00:00:00.000Z" });
    expect(offerChangeDue(times, "alpha", "2026-11-01T23:59:59.000Z")).toBe(false);
    expect(offerChangeDue(times, "alpha", "2026-11-02T00:00:00.000Z")).toBe(true);
    expect(offerChangeDue(times, "beta", "2030-01-01T00:00:00.000Z")).toBe(false);
    // expiry only (site-wide or one tool): nothing for the gate to do; the card hides itself and the next build drops it
    expect(
      offerChangeTimes(
        [
          live("s", { targets: [{ scope: "all" }], expiresAt: "2026-12-01T00:00:00.000Z" }),
          live("e", { targets: [{ scope: "tool", id: "t1" }], expiresAt: CLOCK }),
        ],
        tools,
        CLOCK,
      ),
    ).toEqual({});
    expect(
      offerChangeTimes(
        [live("s", { targets: [{ scope: "all" }], startsAt: "2026-12-01T00:00:00.000Z" })],
        tools,
        CLOCK,
      ),
    ).toEqual({ "*": "2026-12-01T00:00:00.000Z" });
    // a start already past at build time was rendered into the page: nothing to schedule
    expect(
      offerChangeTimes(
        [
          live("p", {
            targets: [{ scope: "tool", id: "t1" }],
            startsAt: "2026-10-01T00:00:00.000Z",
          }),
        ],
        tools,
        CLOCK,
      ),
    ).toEqual({});
    expect(
      offerChangeDue({ "*": "2026-12-01T00:00:00.000Z" }, "any", "2026-12-02T00:00:00.000Z"),
    ).toBe(true);
    expect(offerChangeDue(undefined, "alpha", CLOCK)).toBe(false);
  });

  it("formats expiry in UTC, identically on server and browser", () =>
    expect(formatUtc("2026-12-31T23:59:00.000Z")).toBe("31 Dec 2026, 23:59 UTC"));
});

// ------------------------------------------------------------------ Admin API + public reader + gate markers
const SEED = [
  "INSERT INTO categories (id,slug,name,subcategories,sort_order,status) VALUES ('cat-a','cat-a','Category A','[]',1,'published')",
  "INSERT INTO categories (id,slug,name,subcategories,sort_order,status) VALUES ('cat-b','cat-b','Category B','[]',2,'published')",
  "INSERT INTO tools (id,slug,name,url,category_id,status,indexing,needs_review,updated_at) VALUES ('t1','alpha','Alpha','https://alpha.example.com/?ref=aff1','cat-a','published','index',0,'2026-01-01T00:00:00.000Z')",
  "INSERT INTO tools (id,slug,name,url,category_id,status,indexing,needs_review,updated_at) VALUES ('t2','beta','Beta','https://beta.example.com','cat-a','published','index',0,'2026-01-01T00:00:00.000Z')",
  "INSERT INTO tools (id,slug,name,url,category_id,status,indexing,needs_review,updated_at) VALUES ('t3','gamma','Gamma','https://gamma.other.org','cat-b','published','index',0,'2026-01-01T00:00:00.000Z')",
  "INSERT INTO meta (key,value) VALUES ('catalog_version','v0')",
];
const validOffer = (o: Partial<OfferData> = {}) => ({
  kind: "offer",
  data: {
    title: "Alpha referral",
    types: ["referral", "percent"],
    code: "ALPHA20",
    percentOff: 20,
    url: "https://alpha.example.com/signup?ref=tryaitools",
    instructions: "Enter the code at checkout.",
    targets: [{ scope: "tool", id: "t1" }],
    ...o,
  },
});

describe("offers: Admin API, public pages and the static gate", () => {
  it("a SQLite engine is available, so these tests really run", () => assertSqliteAvailable());

  let key!: TestKey;
  let jwks!: JwksProvider;
  let owner = "";
  let db: TestDb;
  let tick = 0;
  beforeAll(async () => {
    key = await makeKey("k1");
    jwks = staticJwks(key);
    owner = await signJwt(key, goodClaims(NOW));
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(CLOCK));
    db = createTestDb({ seed: SEED });
    tick = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const call = async (
    method: string,
    path: string,
    o: { body?: unknown; token?: string | null; csrf?: boolean; fetch?: typeof fetch } = {},
  ) => {
    const headers: Record<string, string> = {};
    const token = o.token === undefined ? owner : o.token;
    if (token) headers["cf-access-jwt-assertion"] = token;
    if (method !== "GET" && o.csrf !== false)
      Object.assign(headers, {
        "x-requested-with": "tryaitools-admin",
        origin: ORIGIN,
        "content-type": "application/json",
      });
    const res = await handleAdminApi(
      new Request(`${ORIGIN}/api/admin/${path}`, {
        method,
        headers,
        ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
      }),
      {
        env: async () => goodEnv,
        db: async () => db,
        now: () => `2026-10-26T10:00:${String(++tick).padStart(2, "0")}.000Z`,
        auth: { jwks, nowSeconds: NOW },
        ...(o.fetch ? { offersFetch: o.fetch } : {}),
      },
    );
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const publicOffers = async (slug: string) => {
    const page = (await createD1Reader(db).toolPage(slug)) as any;
    return page?.offers as any[] | undefined;
  };
  const create = async (body: unknown = validOffer()) => {
    const r = await call("POST", "offers", { body });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json as { id: string; updated_at: string };
  };
  const act = (id: string, action: string, updated_at: string) =>
    call("POST", `offers/${id}/action`, { body: { action, updated_at } });
  const markers = () =>
    db.raw
      .prepare("SELECT entity_id FROM audit_events WHERE action = 'offer.page' ORDER BY entity_id")
      .all()
      .map((r: any) => r.entity_id);

  it("rejects unauthenticated, non-owner and CSRF-less requests on every offers endpoint, and writes nothing", async () => {
    const stranger = await signJwt(key, goodClaims(NOW, { email: "stranger@example.test" }));
    const id = "00000000-0000-4000-8000-000000000001";
    const endpoints: [string, string, unknown?][] = [
      ["GET", "offers"],
      ["GET", `offers/${id}`],
      ["POST", "offers", validOffer()],
      ["PUT", `offers/${id}`, {}],
      ["POST", `offers/${id}/action`, { action: "publish", updated_at: "x" }],
      ["DELETE", `offers/${id}`, {}],
      ["GET", "offers/discovery"],
      ["PUT", "offers/discovery", { enabled: true }],
      ["POST", "offers/discovery/run", {}],
      ["POST", "offers/sources", { url: "https://x.test" }],
    ];
    for (const [m, p, b] of endpoints) {
      expect((await call(m, p, { body: b, token: null })).status, `${m} ${p}`).toBe(401);
      expect((await call(m, p, { body: b, token: stranger })).status, `${m} ${p}`).toBe(403);
      if (m !== "GET")
        expect((await call(m, p, { body: b, csrf: false })).status, `${m} ${p}`).toBe(403);
    }
    expect(db.raw.prepare("SELECT count(*) AS n FROM offers").get().n).toBe(0);
  });

  it("validates input: placeholder codes, missing currency, http links, foreign images, unknown targets, mixed 'all'", async () => {
    const bad = async (o: Partial<OfferData>) =>
      (await call("POST", "offers", { body: validOffer(o) })).json;
    expect((await bad({ code: "XXXX" })).error.fields["data.code"]).toMatch(/placeholder/);
    expect((await bad({ code: "PROMOCODE" })).error.fields["data.code"]).toMatch(/placeholder/);
    expect((await bad({ code: "<script>" })).error.fields["data.code"]).toBeTruthy();
    expect(
      (await bad({ types: ["fixed"], amountOff: 10 } as any)).error.fields["data.currency"],
    ).toMatch(/never assumed/);
    expect((await bad({ url: "http://alpha.example.com" })).error.fields["data.url"]).toMatch(
      /https/,
    );
    expect((await bad({ url: "javascript:alert(1)" })).error.fields["data.url"]).toBeTruthy();
    expect(
      (await bad({ imageUrl: "https://evil.test/a.png" })).error.fields["data.imageUrl"],
    ).toBeTruthy();
    expect(
      (await bad({ targets: [{ scope: "all" }, { scope: "tool", id: "t1" }] })).error.fields[
        "data.targets"
      ],
    ).toBeTruthy();
    expect(
      (await bad({ startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2026-11-01T00:00:00.000Z" }))
        .error.fields["data.expiresAt"],
    ).toBeTruthy();
    expect((await bad({ title: "bad\u0007title" })).error.fields["data.title"]).toBeTruthy();
    const unknown = await call("POST", "offers", {
      body: validOffer({ targets: [{ scope: "tool", id: "nope" }] }),
    });
    expect(unknown.status).toBe(422);
    expect(db.raw.prepare("SELECT count(*) AS n FROM offers").get().n).toBe(0);
  });

  it("create and edit save a draft only: nothing public, no gate markers, no catalogue version change", async () => {
    const { id, updated_at } = await create();
    expect(db.raw.prepare("SELECT status, published FROM offers").get()).toEqual({
      status: "draft",
      published: null,
    });
    const edit = await call("PUT", `offers/${id}`, {
      body: { ...validOffer({ title: "Alpha referral v2" }), updated_at },
    });
    expect(edit.status).toBe(200);
    // stale copy: 409, nothing changes
    const stale = await call("PUT", `offers/${id}`, {
      body: { ...validOffer({ title: "Lost" }), updated_at },
    });
    expect(stale.status).toBe(409);
    expect(db.raw.prepare("SELECT title FROM offers").get().title).toBe("Alpha referral v2");
    expect(await publicOffers("alpha")).toBeUndefined();
    expect(markers()).toEqual([]);
    expect(db.raw.prepare("SELECT value FROM meta WHERE key='catalog_version'").get().value).toBe(
      "v0",
    );
    const audit = db.raw
      .prepare("SELECT action FROM audit_events WHERE entity_type='offer' ORDER BY id")
      .all();
    expect(audit.map((a: any) => a.action)).toEqual(["offer.create", "offer.update"]);
  });

  it("publish puts the saved copy on the page; later edits stay in the preview until republished; unpublish removes it", async () => {
    const { id, updated_at } = await create();
    const pub = await act(id, "publish", updated_at);
    expect(pub.status, JSON.stringify(pub.json)).toBe(200);
    let shown = await publicOffers("alpha");
    expect(shown).toHaveLength(1);
    expect(shown![0]).toMatchObject({ code: "ALPHA20", percentOff: 20, title: "Alpha referral" });
    expect(shown![0]).not.toHaveProperty("sourceUrl");
    expect(await publicOffers("beta")).toBeUndefined(); // other tools unchanged
    expect(markers()).toEqual(["alpha"]); // only the targeted page renders fresh until the next build
    expect(
      db.raw.prepare("SELECT value FROM meta WHERE key='catalog_version'").get().value,
    ).not.toBe("v0");
    // the tool's own official/affiliate URL is untouched
    expect(db.raw.prepare("SELECT url FROM tools WHERE id='t1'").get().url).toBe(
      "https://alpha.example.com/?ref=aff1",
    );

    // preview vs production: an edit after publishing is the Admin preview only
    const edited = await call("PUT", `offers/${id}`, {
      body: { ...validOffer({ code: "NEWCODE1" }), updated_at: pub.json.updated_at },
    });
    const detail = (await call("GET", `offers/${id}`)).json.offer;
    expect(detail.preview.code).toBe("NEWCODE1");
    expect(detail.unpublished_changes).toBe(true);
    expect(detail.display_status).toBe("active");
    expect(detail.shown_on).toMatchObject({ count: 1, tools: [{ slug: "alpha" }] });
    expect((await publicOffers("alpha"))![0].code).toBe("ALPHA20");

    const un = await act(id, "unpublish", edited.json.updated_at);
    expect(un.status).toBe(200);
    expect(await publicOffers("alpha")).toBeUndefined();
    expect(db.raw.prepare("SELECT status, published FROM offers").get()).toEqual({
      status: "draft",
      published: null,
    });
    shown = await publicOffers("alpha");
    expect(shown).toBeUndefined();
  });

  it("refuses to publish an incomplete offer and says why", async () => {
    const { id, updated_at } = await create(
      validOffer({ types: ["fixed"], code: null, targets: [] }),
    );
    const r = await act(id, "publish", updated_at);
    expect(r.status).toBe(422);
    expect(r.json.error.fields).toMatchObject({
      amountOff: expect.any(String),
      targets: expect.any(String),
    });
    expect(await publicOffers("alpha")).toBeUndefined();
  });

  it("disable takes it off the page and blocks publishing until enabled; delete needs the typed confirmation", async () => {
    const { id, updated_at } = await create();
    const p = await act(id, "publish", updated_at);
    const d = await act(id, "disable", p.json.updated_at);
    expect(d.status).toBe(200);
    expect(await publicOffers("alpha")).toBeUndefined();
    expect((await act(id, "publish", d.json.updated_at)).status).toBe(409);
    const e = await act(id, "enable", d.json.updated_at);
    expect(db.raw.prepare("SELECT status FROM offers").get().status).toBe("draft");
    expect(
      (
        await call("DELETE", `offers/${id}`, {
          body: { updated_at: e.json.updated_at, confirm: "yes" },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call("DELETE", `offers/${id}`, {
          body: { updated_at: e.json.updated_at, confirm: "delete" },
        })
      ).status,
    ).toBe(200);
    expect(db.raw.prepare("SELECT count(*) AS n FROM offers").get().n).toBe(0);
    expect(
      db.raw.prepare("SELECT count(*) AS n FROM audit_events WHERE action='offer.delete'").get().n,
    ).toBe(1);
  });

  it("vendor-wide, category and site-wide offers reach the right pages and mark exactly those for re-rendering", async () => {
    const v = await create(
      validOffer({
        title: "Vendor",
        code: "VEND1",
        targets: [{ scope: "vendor", domain: "example.com" }],
      }),
    );
    await act(v.id, "publish", v.updated_at);
    expect(markers()).toEqual(["alpha", "beta"]);
    expect(await publicOffers("gamma")).toBeUndefined();
    const c = await create(
      validOffer({
        title: "Cat B",
        code: "CATB1",
        url: "https://gamma.other.org/deal",
        targets: [{ scope: "category", id: "cat-b" }],
      }),
    );
    await act(c.id, "publish", c.updated_at);
    expect((await publicOffers("gamma"))!.map((o) => o.code)).toEqual(["CATB1"]);
    const all = await create({
      kind: "campaign",
      data: {
        title: "Black Friday",
        bannerText: "Deals on every tool",
        campaignType: "black_friday",
        types: [],
        targets: [{ scope: "all" }],
      },
    });
    await act(all.id, "publish", all.updated_at);
    expect(markers()).toContain("*");
    const alpha = await publicOffers("alpha");
    expect(alpha!.map((o) => o.kind)).toEqual(["campaign", "offer"]);
    // dashboard: where each is shown now, filters
    const list = (await call("GET", "offers")).json;
    expect(list.items.find((o: any) => o.title === "Black Friday").shown_on).toMatchObject({
      all: true,
      count: 3,
    });
    expect(list.items.find((o: any) => o.title === "Vendor").shown_on.count).toBe(2);
    expect((await call("GET", "offers?type=campaign")).json.items.map((o: any) => o.title)).toEqual(
      ["Black Friday"],
    );
    expect(
      (await call("GET", "offers?vendor=example.com")).json.items.map((o: any) => o.title),
    ).toEqual(["Vendor"]);
    expect(
      (await call("GET", "offers?tool=gamma")).json.items.map((o: any) => o.title).sort(),
    ).toEqual(["Black Friday", "Cat B"]);
    expect((await call("GET", "offers?q=catb1")).json.items).toHaveLength(1);
    expect((await call("GET", "offers?status=active")).json.total).toBe(3);
  });

  it("scheduled offers are not on the page before their start; expired ones never show", async () => {
    const s = await create(
      validOffer({
        code: "SOON1",
        startsAt: "2026-11-01T00:00:00.000Z",
        expiresAt: "2026-11-10T00:00:00.000Z",
      }),
    );
    await act(s.id, "publish", s.updated_at);
    expect(await publicOffers("alpha")).toBeUndefined();
    expect((await call("GET", "offers?status=scheduled")).json.total).toBe(1);
    vi.setSystemTime(new Date("2026-11-02T00:00:00.000Z"));
    expect((await publicOffers("alpha"))!.map((o) => o.code)).toEqual(["SOON1"]);
    vi.setSystemTime(new Date("2026-11-10T00:00:00.000Z"));
    expect(await publicOffers("alpha")).toBeUndefined();
  });

  it("Dashboard 'Recent activity' shows the owner's offer actions, never the per-page gate markers", async () => {
    const o = await create(validOffer({ targets: [{ scope: "category", id: "cat-a" }] }));
    expect((await act(o.id, "publish", o.updated_at)).status).toBe(200);
    expect(markers()).toEqual(["alpha", "beta"]); // the markers exist...
    const recent = (await call("GET", "stats")).json.recent.map((r: any) => r.action);
    expect(recent).not.toContain("offer.page"); // ...but are not "activity"
    expect(recent.slice(0, 2)).toEqual(["offer.publish", "offer.create"]);
  });

  it("the gate renders marked tool pages fresh (one slug, or all for '*') with no extra query", async () => {
    const snapshotAt = "2026-10-26T09:00:00.000Z";
    const { id, updated_at } = await create();
    await act(id, "publish", updated_at);
    const c = await changesSince(db, snapshotAt);
    expect([...c.changedTools]).toContain("alpha");
    expect(c.allToolsChanged).toBeUndefined();
    const base = {
      version: "x",
      unchanged: false,
      contentUnchanged: true,
      affected: new Set<string>(),
      ...c,
    };
    expect(decide({ kind: "tool", slug: "alpha", path: "/tools/alpha" }, base)).toBe("dynamic");
    expect(decide({ kind: "tool", slug: "beta", path: "/tools/beta" }, base)).toBe("static");
    const all = await create({
      kind: "campaign",
      data: { title: "Sale", bannerText: "x", types: [], targets: [{ scope: "all" }] },
    });
    await act(all.id, "publish", all.updated_at);
    const c2 = await changesSince(db, snapshotAt);
    expect(c2.allToolsChanged).toBe(true);
    expect(decide({ kind: "tool", slug: "beta", path: "/tools/beta" }, { ...base, ...c2 })).toBe(
      "dynamic",
    );
    expect(decide({ kind: "page", path: "/about" }, { ...base, ...c2 })).toBe("static");
  });

  it("a page without offers has exactly the same data as before (no offers key at all)", async () => {
    const page = (await createD1Reader(db).toolPage("alpha")) as any;
    expect("offers" in page).toBe(false);
  });

  it("discovery: only configured sources, robots/403 respected, nothing invented, Pending Review only, deduplicated", async () => {
    const page = `<html><body><h1>Partner offer</h1><p>Use code SAVE25 for 25% off your first month.</p>
      <p>Get 500 free credits when you sign up.</p><p>$10 off annual plans.</p><p>Enter your code here.</p></body></html>`;
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/robots.txt"))
        return new Response(u.includes("blocked") ? "User-agent: *\nDisallow: /" : "", {
          status: 200,
        });
      if (u.includes("denied")) return new Response("no", { status: 403 });
      return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
    }) as unknown as typeof fetch;
    for (const url of [
      "https://alpha.example.com/partners",
      "https://blocked.test/p",
      "https://denied.test/p",
    ])
      expect((await call("POST", "offers/sources", { body: { url, tool_id: "t1" } })).status).toBe(
        201,
      );
    expect(
      (await call("POST", "offers/sources", { body: { url: "http://insecure.test" } })).status,
    ).toBe(422);

    // cron: off by default, so nothing is fetched
    expect((await runDiscovery({ db, trigger: "cron", fetch: fetcher, now: CLOCK })).status).toBe(
      "disabled",
    );
    expect(fetcher).not.toHaveBeenCalled();

    const r1 = (await call("POST", "offers/discovery/run", { body: {}, fetch: fetcher })).json;
    expect(r1).toMatchObject({ checked: 3, created: 3 });
    expect(r1.skipped.join(" ")).toMatch(/robots\.txt/);
    expect(r1.skipped.join(" ")).toMatch(/403/);
    const offers = db.raw.prepare("SELECT status, origin, data, source_url FROM offers").all();
    expect(
      offers.every((o: any) => o.status === "pending_review" && o.origin === "discovered"),
    ).toBe(true);
    const found = offers.map((o: any) => JSON.parse(o.data));
    expect(found.find((d: any) => d.code === "SAVE25")).toMatchObject({
      percentOff: 25,
      types: ["referral", "percent"],
    });
    expect(found.find((d: any) => d.bonusAmount === "500")).toMatchObject({ bonusUnit: "credits" });
    // "$10 off": which dollar is unknown, so no amount/currency was recorded (and no offer from it)
    expect(found.some((d: any) => d.amountOff !== null || d.currency !== null)).toBe(false);
    expect(found.some((d: any) => d.code === "here" || d.code === "HERE")).toBe(false);
    expect(await publicOffers("alpha")).toBeUndefined(); // never auto-published

    const r2 = (await call("POST", "offers/discovery/run", { body: {}, fetch: fetcher })).json;
    expect(r2).toMatchObject({ created: 0 });
    expect(r2.repeated).toBeGreaterThan(0);
    expect(db.raw.prepare("SELECT count(*) AS n FROM offers").get().n).toBe(3);
    expect(db.raw.prepare("SELECT max(seen_count) AS n FROM offer_discoveries").get().n).toBe(2);
    const disc = (await call("GET", "offers/discovery")).json;
    expect(disc.enabled).toBe(false);
    expect(disc.findings.length).toBeGreaterThan(0);
    expect((await call("GET", "offers?status=discovered")).json.total).toBe(3);

    // approve -> draft (still not public); then publish works like any offer
    const row = db.raw
      .prepare("SELECT id, updated_at FROM offers WHERE data LIKE '%SAVE25%'")
      .get();
    const ap = await act(row.id, "approve", row.updated_at);
    expect(ap.status).toBe(200);
    expect(await publicOffers("alpha")).toBeUndefined();
    expect((await act(row.id, "publish", ap.json.updated_at)).status).toBe(200);
    expect((await publicOffers("alpha"))!.map((o) => o.code)).toEqual(["SAVE25"]);

    // switched on: the cron checks sources not checked within the last day only
    expect((await call("PUT", "offers/discovery", { body: { enabled: true } })).status).toBe(200);
    const cron = await runDiscovery({
      db,
      trigger: "cron",
      fetch: fetcher,
      now: "2026-10-26T12:00:00.000Z",
    });
    expect(cron).toMatchObject({ status: "ok", checked: 0 });
  });

  it("discovery checks robots.txt for every redirect hop BEFORE fetching it; unsafe or endless redirects are skipped", async () => {
    const page = `<html><body><p>Use code HOPPED30 for 30% off.</p></body></html>`;
    const fetched: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/robots.txt"))
        return new Response(u.includes("private.test") ? "User-agent: *\nDisallow: /deal" : "", {
          status: 200,
        });
      fetched.push(u);
      expect(init?.redirect).toBe("manual");
      const to = (location: string) => new Response(null, { status: 302, headers: { location } });
      if (u === "https://one.test/p") return to("https://private.test/deal"); // destination disallowed
      if (u === "https://two.test/p") return to("/landing"); // relative, same host, allowed
      if (u === "https://three.test/p") return to("http://three.test/plain"); // downgrade
      if (u.startsWith("https://loop.test/")) return to(`https://loop.test/${fetched.length}`);
      return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
    }) as unknown as typeof fetch;
    for (const url of [
      "https://one.test/p",
      "https://two.test/p",
      "https://three.test/p",
      "https://loop.test/p",
    ])
      expect((await call("POST", "offers/sources", { body: { url, tool_id: "t1" } })).status).toBe(
        201,
      );

    const r = (await call("POST", "offers/discovery/run", { body: {}, fetch: fetcher })).json;
    expect(r).toMatchObject({ checked: 4, created: 1 });
    expect(fetched).not.toContain("https://private.test/deal"); // robots said no: never requested
    expect(fetched).toContain("https://two.test/landing");
    expect(fetched).not.toContain("http://three.test/plain");
    const skipped = r.skipped.join("\n");
    expect(skipped).toContain(
      "https://one.test/p: disallowed by robots.txt (redirect to https://private.test/deal)",
    );
    expect(skipped).toContain("https://three.test/p: redirect to a non-https");
    expect(skipped).toContain("https://loop.test/p: too many redirects");
    expect(fetched.filter((u) => u.startsWith("https://loop.test/"))).toHaveLength(4); // 1 + 3 redirects, then stop
  });

  it("concurrent discovery runs (cron + Run now) create one draft per finding, never duplicates", async () => {
    const page = `<html><body><p>Use code TWICE20 for 20% off.</p><p>Get 300 free credits.</p></body></html>`;
    const fetcher = (async (url: string | URL | Request) => {
      await new Promise((r) => setTimeout(r, 0)); // let the two runs interleave at every request
      return String(url).endsWith("/robots.txt")
        ? new Response("", { status: 200 })
        : new Response(page, { status: 200, headers: { "content-type": "text/html" } });
    }) as unknown as typeof fetch;
    expect((await call("PUT", "offers/discovery", { body: { enabled: true } })).status).toBe(200);
    expect(
      (
        await call("POST", "offers/sources", {
          body: { url: "https://alpha.example.com/deals", tool_id: "t1" },
        })
      ).status,
    ).toBe(201);
    // Like real D1, every query yields to the event loop, so the two runs really interleave between their statements.
    const later = () => new Promise((r) => setTimeout(r, 0));
    const wrap = (st: any): any => ({
      ...st,
      bind: (...p: unknown[]) => wrap(st.bind(...p)),
      first: async () => (await later(), st.first()),
      all: async () => (await later(), st.all()),
      run: async () => (await later(), st.run()),
    });
    const remote: any = {
      prepare: (sql: string) => wrap(db.prepare(sql)),
      batch: async (s: any[]) => (await later(), db.batch(s)),
    };
    const [a, b] = await Promise.all([
      runDiscovery({ db: remote, trigger: "cron", fetch: fetcher, now: CLOCK }),
      runDiscovery({ db: remote, trigger: "manual", fetch: fetcher, now: CLOCK }),
    ]);
    expect(a.created + b.created).toBe(2);
    expect(a.repeated + b.repeated).toBe(2);
    expect(db.raw.prepare("SELECT count(*) AS n FROM offers").get().n).toBe(2);
    const rows = db.raw
      .prepare("SELECT offer_id, seen_count FROM offer_discoveries ORDER BY excerpt")
      .all();
    expect(rows).toHaveLength(2);
    expect(rows.every((x: any) => x.offer_id && x.seen_count === 2)).toBe(true);
  });

  it("the target picker's tool search treats % and _ as literal characters", async () => {
    db.raw.prepare("UPDATE tools SET name = 'Beta_Pro' WHERE id = 't2'").run();
    db.raw.prepare("UPDATE tools SET name = 'Gamma 50%' WHERE id = 't3'").run();
    const names = async (q: string) =>
      (await call("GET", `offers/targets?q=${encodeURIComponent(q)}`)).json.tools.map(
        (t: any) => t.name,
      );
    expect(await names("a_p")).toEqual(["Beta_Pro"]); // unescaped, "_" would also match "Alpha" (a-l-p)
    expect(await names("%")).toEqual(["Gamma 50%"]);
    expect(await names("_")).toEqual(["Beta_Pro"]);
    expect(await names("alpha")).toEqual(["Alpha"]);
  });

  it("extracts only literal values from page text", () => {
    expect(
      extractFindings(
        "Use code SPRING10 for 10% off. Get EUR 15 off yearly plans. Nothing else here.",
      ),
    ).toEqual([
      expect.objectContaining({ code: "SPRING10", percentOff: 10, amountOff: null }),
      expect.objectContaining({ amountOff: 15, currency: "EUR", code: null }),
    ]);
    expect(extractFindings("Our pricing is simple. Contact sales.")).toEqual([]);
  });

  it("migration 0020 rolls back cleanly, keeping tools and affiliate links; the reader then shows no offers", async () => {
    const { id, updated_at } = await create();
    await act(id, "publish", updated_at);
    db.raw.exec(
      "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)",
    );
    db.raw.exec(readFileSync(resolve(process.cwd(), "db/rollback/0020_offers.down.sql"), "utf8"));
    const tables = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((t: any) => t.name);
    for (const t of ["offers", "offer_sources", "offer_discoveries"])
      expect(tables).not.toContain(t);
    expect(db.raw.prepare("SELECT count(*) AS n FROM tools").get().n).toBe(3);
    expect(db.raw.prepare("SELECT url FROM tools WHERE id='t1'").get().url).toBe(
      "https://alpha.example.com/?ref=aff1",
    );
    expect(await publicOffers("alpha")).toBeUndefined();
    expect((await call("GET", "offers")).status).toBe(503);
    // and it applies again
    db.raw.exec(readFileSync(resolve(process.cwd(), "migrations/0020_offers.sql"), "utf8"));
    expect((await call("GET", "offers")).json.total).toBe(0);
  });
});

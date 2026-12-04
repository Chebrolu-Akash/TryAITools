// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON responses in tests */
// AI Agents directory: the researched seed loads through the real migrations, the public reader shows only published
// entries, Admin enforces the publish rule (sources + verification date), filters/collections, sitemap and the gate.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handleAdminApi } from "@/lib/admin/api";
import {
  activeFilterChips,
  AGENT_COLLECTIONS,
  filterAgents,
  filtersFromQuery,
  NO_FILTERS,
  queryFromFilters,
} from "@/lib/content/agents";
import type { AgentCard } from "@/lib/content/model";
import { createContentReader } from "@/lib/content/reader";
import { classify } from "@/static/freshness";
import { contentEntries } from "@/static/sitemap";
// @ts-expect-error -- plain .mjs script without type declarations
import { seedSql } from "../../scripts/db/agents-seed.mjs";
import {
  goodClaims,
  goodEnv,
  makeKey,
  signJwt,
  staticJwks,
  type TestKey,
} from "./helpers/access-jwt";
import { createTestDb, type TestDb } from "./helpers/sqlite-d1";

const NOW = 1_800_000_000;
const ORIGIN = "https://admin.test";
const seedEntries = () =>
  JSON.parse(readFileSync(resolve(process.cwd(), "db/content/agents.json"), "utf8")).agents;

describe("agents seed", () => {
  it("every researched entry passes Admin validation and the publish rule", () => {
    const { errors } = seedSql(seedEntries(), "2026-11-25T00:00:00.000Z");
    expect(errors).toEqual([]);
  });

  it("loads into the migrated database; the reader shows published entries only", async () => {
    const entries = seedEntries();
    const db = createTestDb({ seed: [seedSql(entries, "2026-11-25T00:00:00.000Z").sql] });
    const r = createContentReader(db);
    const list = await r.list("agents");
    const published = entries.filter((e: any) => e.status === "published");
    expect(list).toHaveLength(published.length);
    expect(list.every((a) => a.sources.length > 0 && a.verifiedAt && a.url)).toBe(true);
    expect(list[0]!.featured).toBe(true); // featured first
    expect(await r.item("agents", "windsurf")).toBeNull(); // draft: not public
    const devin = await r.item("agents", "devin");
    expect(devin).toMatchObject({ category: "coding", indexable: false, hasFreePlan: true });
    const related = await r.related("agents", "devin", { category: "coding", limit: 6 });
    expect(related.length).toBeGreaterThan(0);
    expect(related.every((a) => a.category === "coding" && a.slug !== "devin")).toBe(true);
    // idempotent: running the seed again changes nothing
    db.raw.exec(seedSql(entries, "2026-11-26T00:00:00.000Z").sql);
    expect(db.raw.prepare("SELECT count(*) AS n FROM agents").get().n).toBe(entries.length);

    // sitemap: /agents once published; entries only when indexable (all seeds start noindex)
    let paths = (await contentEntries(db)).map((e) => e.path);
    expect(paths).toContain("/agents");
    expect(paths).not.toContain("/agents/devin");
    db.raw.exec("UPDATE agents SET indexing = 'index' WHERE slug = 'devin'");
    paths = (await contentEntries(db)).map((e) => e.path);
    expect(paths).toContain("/agents/devin");
  });
});

describe("directory filters", () => {
  const a = (o: Partial<AgentCard>): AgentCard =>
    ({
      slug: "x",
      title: "X",
      vendor: null,
      agentType: "dedicated",
      category: "coding",
      subcategory: null,
      summary: null,
      capabilities: [],
      useCases: [],
      audience: [],
      integrations: [],
      platforms: [],
      languages: [],
      pros: [],
      limitations: [],
      pricingModel: "paid",
      price: null,
      hasFreePlan: false,
      isOpenSource: false,
      isNoCode: false,
      license: null,
      url: null,
      docsUrl: null,
      pricingUrl: null,
      repoUrl: null,
      sources: [],
      verifiedAt: null,
      featured: false,
      image: null,
      publishedAt: "",
      updatedAt: "",
      ...o,
    }) as AgentCard;
  const items = [
    a({ slug: "b", title: "Beta", integrations: ["Slack"], verifiedAt: "2026-01-01" }),
    a({
      slug: "a",
      title: "Alpha",
      agentType: "framework",
      category: "frameworks",
      isOpenSource: true,
      pricingModel: "open-source",
      languages: ["Python"],
    }),
    a({
      slug: "c",
      title: "Gamma",
      category: "support",
      hasFreePlan: true,
      isNoCode: true,
      verifiedAt: "2026-02-01",
    }),
  ];

  it("searches every word across name, integrations and languages", () => {
    expect(filterAgents(items, { ...NO_FILTERS, q: "slack" }).map((x) => x.slug)).toEqual(["b"]);
    expect(filterAgents(items, { ...NO_FILTERS, q: "python alpha" }).map((x) => x.slug)).toEqual([
      "a",
    ]);
    expect(filterAgents(items, { ...NO_FILTERS, q: "python beta" })).toEqual([]);
  });
  it("filters and sorts", () => {
    expect(filterAgents(items, { ...NO_FILTERS, openSource: true }).map((x) => x.slug)).toEqual([
      "a",
    ]);
    expect(filterAgents(items, { ...NO_FILTERS, freePlan: true }).map((x) => x.slug)).toEqual([
      "a",
      "c",
    ]);
    expect(filterAgents(items, { ...NO_FILTERS, sort: "az" }).map((x) => x.slug)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(filterAgents(items, { ...NO_FILTERS, sort: "updated" })[0]!.slug).toBe("c");
    expect(filterAgents(items, { ...NO_FILTERS, sort: "free" })[2]!.slug).toBe("b");
    expect(filterAgents(items, NO_FILTERS).map((x) => x.slug)).toEqual(["b", "a", "c"]); // server order kept
  });
  it("round-trips the URL query and ignores unknown sorts", () => {
    const f = {
      ...NO_FILTERS,
      q: "browser",
      category: "general",
      noCode: true,
      sort: "az" as const,
    };
    expect(filtersFromQuery(queryFromFilters(f))).toEqual(f);
    expect(filtersFromQuery("?sort=popular").sort).toBe("recommended");
    // unknown values are dropped instead of filtering to nothing behind menus that say "All"
    expect(filtersFromQuery("?category=bogus&subcategory=x&type=robot&pricing=cheap")).toEqual(
      NO_FILTERS,
    );
    expect(queryFromFilters(NO_FILTERS)).toBe("");
  });
  it("the no-code collection only holds builders the vendor describes as visual/no-code", () => {
    const noCode = seedEntries()
      .filter((e: any) => e.status === "published" && e.is_no_code)
      .map((e: any) => e.agent_type);
    expect(noCode.every((t: string) => t === "platform" || t === "workflow")).toBe(true);
  });
  it("lists active panel filters as removable chips (search text excluded)", () => {
    expect(activeFilterChips({ ...NO_FILTERS, q: "slack" })).toEqual([]);
    const f = {
      ...NO_FILTERS,
      category: "frameworks",
      subcategory: "Agent SDK",
      type: "framework",
      openSource: true,
      sort: "az" as const,
    };
    const chips = activeFilterChips(f);
    expect(chips.map((c) => c.label)).toEqual([
      "Category: Frameworks & SDKs",
      "Agent SDK",
      "Type: Developer framework / SDK",
      "Open source",
    ]);
    // removing the category also drops its subcategory; sort is kept
    const after = { ...f, ...chips[0]!.clear };
    expect(after).toMatchObject({ category: "", subcategory: "", type: "framework", sort: "az" });
    expect(queryFromFilters(after)).toBe("?type=framework&open-source=1&sort=az");
  });
  it("every collection is a stated rule", () => {
    for (const c of AGENT_COLLECTIONS) expect(c.rule.length).toBeGreaterThan(20);
  });
});

describe("gate and admin", () => {
  it("classifies /agents pages as content (follows content_version)", () => {
    expect(classify("/agents")).toEqual({
      kind: "content",
      section: "agents",
      slug: null,
      path: "/agents",
    });
    expect(classify("/agents/devin/")).toMatchObject({
      kind: "content",
      slug: "devin",
      path: "/agents/devin",
    });
  });

  let key!: TestKey;
  let db: TestDb;
  let tick = 0;
  beforeAll(async () => {
    key = await makeKey("k1");
  });
  beforeEach(() => {
    db = createTestDb();
    tick = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  const call = async (method: string, path: string, body?: unknown) => {
    const token = await signJwt(key, goodClaims(NOW));
    const headers: Record<string, string> = { "cf-access-jwt-assertion": token };
    if (method !== "GET")
      Object.assign(headers, {
        "x-requested-with": "tryaitools-admin",
        origin: ORIGIN,
        "content-type": "application/json",
      });
    const res = await handleAdminApi(
      new Request(`${ORIGIN}/api/admin/${path}`, {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
      }),
      {
        env: async () => goodEnv,
        db: async () => db,
        now: () => `2026-11-26T10:00:${String(++tick).padStart(2, "0")}.000Z`,
        auth: { jwks: staticJwks(key), nowSeconds: NOW },
      },
    );
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const agent = (o: Record<string, unknown> = {}) => ({
    client_id: "00000000-0000-4000-8000-000000000009",
    slug: "test-agent",
    title: "Test Agent",
    vendor: "Example",
    agent_type: "dedicated",
    category: "coding",
    subcategory: null,
    summary: "Does things.",
    review_md: "",
    capabilities: ["One"],
    use_cases: [],
    audience: [],
    integrations: [],
    platforms: [],
    languages: [],
    pros: [],
    limitations: [],
    pricing_model: "freemium",
    price_text: "Not publicly specified",
    has_free_plan: true,
    is_open_source: false,
    is_no_code: false,
    license: null,
    official_url: "https://agent.example.com",
    docs_url: null,
    pricing_url: null,
    repo_url: null,
    sources: [],
    verified_at: "",
    image_id: null,
    featured: false,
    sort_order: 0,
    indexing: "noindex",
    seo_title: null,
    seo_description: null,
    ...o,
  });

  it("creates a draft and publishes only with sources and a verification date", async () => {
    const c = await call("POST", "agents", agent());
    expect(c.status).toBe(201);
    expect(c.json.item).toMatchObject({
      status: "draft",
      capabilities: ["One"],
      has_free_plan: true,
    });
    const blocked = await call("POST", "agents/test-agent/action", {
      action: "publish",
      updated_at: c.json.item.updated_at,
    });
    expect(blocked.status).toBe(422);
    const {
      client_id: _c,
      slug: _s,
      ...rest
    } = agent({
      sources: ["https://agent.example.com/pricing"],
      verified_at: "2026-11-26",
    });
    const u = await call("PUT", "agents/test-agent", {
      ...rest,
      updated_at: c.json.item.updated_at,
    });
    expect(u.status).toBe(200);
    const pub = await call("POST", "agents/test-agent/action", {
      action: "publish",
      updated_at: u.json.item.updated_at,
    });
    expect(pub.status).toBe(200);
    expect((await createContentReader(db).list("agents")).map((x) => x.slug)).toEqual([
      "test-agent",
    ]);
  });

  it("rejects non-https sources, bad dates and indexing without an overview", async () => {
    expect(
      (await call("POST", "agents", agent({ sources: ["http://x.example.com"] }))).status,
    ).toBe(422);
    expect((await call("POST", "agents", agent({ verified_at: "26/11/2026" }))).status).toBe(422);
    expect((await call("POST", "agents", agent({ indexing: "index" }))).status).toBe(422);
  });
});

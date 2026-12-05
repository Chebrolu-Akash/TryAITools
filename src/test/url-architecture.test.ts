// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON-LD and loader data in tests */
// The hierarchical URL scheme (docs/url-architecture.md): slugs, uniqueness, reserved segments, and that the canonical
// URL, the visible breadcrumb trail and the JSON-LD BreadcrumbList all describe the same page.
import { describe, expect, it } from "vitest";

import { categoryHead } from "@/components/site/CategoryPageView";
import { categoryCreateSchema, categoryUpdateSchema } from "@/lib/admin/validation";
import { createJsonReader } from "@/lib/catalog/json-reader";
import { subcategoriesOf, subcategoryIndexable } from "@/lib/catalog/views";
import { absoluteUrl } from "@/lib/site";
import {
  categoryPath,
  MIN_INDEXABLE_SUBCATEGORY_TOOLS,
  RESERVED_SEGMENTS,
  subcategoryCollisions,
  subcategoryPath,
  subcategorySlug,
  toolPath,
} from "@/lib/urls";
import { Route as ToolRoute } from "@/routes/$category.$sub.$tool";

type Head = {
  meta: Record<string, string>[];
  links: Record<string, string>[];
  scripts?: { children: string }[];
};
const graph = (h: Head): any[] => JSON.parse(h.scripts![0]!.children)["@graph"];
const canonical = (h: Head) => h.links.find((l) => l["rel"] === "canonical")?.["href"];
const robots = (h: Head) => h.meta.find((m) => m["name"] === "robots")?.["content"];
const trail = (h: Head) =>
  graph(h)
    .find((n) => n["@type"] === "BreadcrumbList")
    .itemListElement.map((i: any) => [i.position, i.name, i.item]);

describe("slugs and paths", () => {
  it("derives a stable, lowercase, hyphenated subcategory slug from the stored name", () => {
    for (const [name, slug] of [
      ["AI Writing Assistants", "writing-assistants"],
      ["AI Grammar & Editing Tools", "grammar-and-editing-tools"],
      ["Café Tools", "cafe-tools"],
      ["  Spaces--and__Symbols!! ", "spaces-and-symbols"],
      ["AI", "ai"], // nothing left to drop
      ["", "other"],
    ] as const)
      expect(subcategorySlug(name), name).toBe(slug);
  });

  it("builds category, subcategory and tool paths; a secondary listing links to the tool's one primary URL", () => {
    expect(categoryPath("ai-writing-tools")).toBe("/ai-writing-tools");
    expect(subcategoryPath("ai-writing-tools", "AI Writing Assistants")).toBe(
      "/ai-writing-tools/writing-assistants",
    );
    const chatgpt = {
      slug: "chatgpt",
      categorySlug: "ai-writing-tools",
      subcategory: "AI Writing Assistants",
    };
    expect(toolPath(chatgpt)).toBe("/ai-writing-tools/writing-assistants/chatgpt");
    expect(
      toolPath({
        slug: "chatgpt",
        categorySlug: "ai-chatbots-assistants",
        subcategory: "General Assistants",
        home: { categorySlug: "ai-writing-tools", subcategory: "AI Writing Assistants" },
      }),
    ).toBe("/ai-writing-tools/writing-assistants/chatgpt");
  });

  it("detects two subcategory names that would share one URL", () => {
    expect(
      subcategoryCollisions(["AI Writing Assistants", "Writing Assistants", "Copywriting"]),
    ).toEqual([["AI Writing Assistants", "Writing Assistants"]]);
    expect(subcategoryCollisions(["", "Other"])).toEqual([["", "Other"]]);
    expect(subcategoryCollisions(["Copywriting", "SEO & Blogging"])).toEqual([]);
  });

  it("the shipped catalogue: no reserved or malformed category slug, no collisions, one unique URL per tool", async () => {
    const json = createJsonReader();
    const browse = await json.browse();
    const seen = new Set<string>();
    for (const { slug } of browse.categories) {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(RESERVED_SEGMENTS.has(slug), slug).toBe(false);
      const page = (await json.categoryPage(slug))!;
      const subs = subcategoriesOf(page.category, page.tools);
      expect(subcategoryCollisions(subs.map((s) => s.name)), slug).toEqual([]);
      for (const t of page.tools) {
        if (t.home) continue; // listed here, lives on its primary category's page
        const p = toolPath(t);
        expect(p).toMatch(/^(\/[a-z0-9-]+){3}$/);
        expect(seen.has(p), p).toBe(false);
        seen.add(p);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });
});

describe("Admin keeps URLs unique", () => {
  const fields = {
    name: "New Category",
    description: "",
    subcategories: ["Copywriting"],
    sort_order: 1,
    status: "draft",
    indexing: "index",
    seo_title: "",
    seo_description: "",
  };
  it("refuses a category slug that another section owns", () => {
    for (const slug of [
      "news",
      "admin",
      "tools",
      "categories",
      "blog",
      "learn",
      "agents",
      "gadgets",
    ])
      expect(categoryCreateSchema.safeParse({ slug, ...fields }).success, slug).toBe(false);
    expect(categoryCreateSchema.safeParse({ slug: "ai-music-tools", ...fields }).success).toBe(
      true,
    );
  });
  it("refuses subcategory names that would share one URL, on create and on update", () => {
    const subcategories = ["AI Writing Assistants", "Writing Assistants"];
    expect(categoryCreateSchema.safeParse({ slug: "ai-x", ...fields, subcategories }).success).toBe(
      false,
    );
    expect(
      categoryUpdateSchema.safeParse({
        updated_at: "2026-12-05T00:00:00.000Z",
        ...fields,
        subcategories,
      }).success,
    ).toBe(false);
  });
});

describe("canonical, breadcrumb and structured data agree", () => {
  it("tool page: canonical = its hierarchical URL; BreadcrumbList Home › AI Tools › Category › Subcategory › Tool", async () => {
    const data = (await createJsonReader().toolPage("chatgpt")) as any;
    const t = data.tool;
    const h = (ToolRoute.options.head as (c: unknown) => Head)({
      loaderData: data,
      params: { category: t.categorySlug, sub: subcategorySlug(t.subcategory), tool: t.slug },
    });
    const path = toolPath(t);
    expect(canonical(h)).toBe(absoluteUrl(path));
    const crumbs = trail(h);
    expect(crumbs.map((c: any[]) => c[0])).toEqual([1, 2, 3, 4, 5]);
    expect(crumbs.map((c: any[]) => c[1]).slice(0, 2)).toEqual(["Home", "AI Tools"]);
    expect(crumbs.map((c: any[]) => c[2])).toEqual([
      absoluteUrl("/"),
      absoluteUrl("/tools"),
      absoluteUrl(categoryPath(t.categorySlug)),
      absoluteUrl(subcategoryPath(t.categorySlug, t.subcategory)),
      absoluteUrl(path),
    ]);
    // each ancestor in the trail is the URL prefix of the page itself
    expect(path.startsWith(`${subcategoryPath(t.categorySlug, t.subcategory)}/`)).toBe(true);
    // no invented ratings, reviews or prices: a price appears only as a recorded free plan ("0")
    const text = JSON.stringify(graph(h));
    expect(text).not.toMatch(/aggregateRating|ratingValue|"review"/);
    for (const m of text.matchAll(/"price":"([^"]*)"/g)) expect(m[1]).toBe("0");
    const app = graph(h).find((n) => n["@type"] === "SoftwareApplication");
    if (app) expect(app.url).toBe(absoluteUrl(path));
  });

  it("category and subcategory pages: self-canonical, matching breadcrumbs, item URLs are canonical tool URLs", async () => {
    const json = createJsonReader();
    const page = (await json.categoryPage("ai-writing-tools"))!;
    const cat = categoryHead(page, null, "/ai-writing-tools") as Head;
    expect(canonical(cat)).toBe(absoluteUrl("/ai-writing-tools"));
    expect(trail(cat).map((c: any[]) => c[2])).toEqual([
      absoluteUrl("/"),
      absoluteUrl("/tools"),
      absoluteUrl("/ai-writing-tools"),
    ]);

    const subs = subcategoriesOf(page.category, page.tools);
    const big = subs.find((s) => s.count >= MIN_INDEXABLE_SUBCATEGORY_TOOLS)!;
    const subPath = subcategoryPath("ai-writing-tools", big.name);
    const sub = categoryHead(
      page,
      { ...big, indexable: subcategoryIndexable(page, big.count) },
      subPath,
    ) as Head;
    expect(canonical(sub)).toBe(absoluteUrl(subPath));
    expect(robots(sub)).toBeUndefined();
    expect(trail(sub).map((c: any[]) => c[2])).toEqual([
      absoluteUrl("/"),
      absoluteUrl("/tools"),
      absoluteUrl("/ai-writing-tools"),
      absoluteUrl(subPath),
    ]);
    const list = graph(sub).find((n) => n["@type"] === "CollectionPage")?.mainEntity;
    const urls: string[] = (list?.itemListElement ?? []).map((i: any) => i.url);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u).toMatch(/^https:\/\/tryaitools\.io(\/[a-z0-9-]+){3}$/);

    // a thin subcategory (below the minimum) keeps its self-canonical but is noindex, follow
    const thin = categoryHead(page, { ...big, count: 1, indexable: false }, subPath) as Head;
    expect(canonical(thin)).toBe(absoluteUrl(subPath));
    expect(robots(thin)).toBe("noindex, follow");
  });

  it("old URLs resolve in one step to the canonical path; unknown ones resolve to nothing (404)", async () => {
    const json = createJsonReader();
    const data = (await json.toolPage("chatgpt")) as any;
    expect(await json.toolPlace("chatgpt")).toBe(toolPath(data.tool));
    expect(await json.toolPlace("no-such-tool")).toBeNull();
    const page = (await json.categoryPage("ai-writing-tools"))!;
    const name = subcategoriesOf(page.category, page.tools)[0]!.name;
    expect(await json.categoryPlace("ai-writing-tools")).toBe("/ai-writing-tools");
    expect(await json.categoryPlace("ai-writing-tools", name)).toBe(
      subcategoryPath("ai-writing-tools", name),
    );
    expect(await json.categoryPlace("ai-writing-tools", "No Such Sub")).toBe("/ai-writing-tools");
    expect(await json.categoryPlace("no-such-category")).toBeNull();
  });
});

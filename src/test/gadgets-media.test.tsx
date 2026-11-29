// AI Gadgets with self-hosted product images and key specs (migrations/0018): the verified dataset, Admin validation,
// the seed (refreshing only rows nobody edited in Admin), the reader, the static routing of /gadget-images, the card
// (AVIF/WebP picture, fallback, list price only) and the directory's grouped navigation and availability filter.
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GadgetsLanding } from "@/components/site/DirectoryLandings";
import { GADGET_GROUPS, GadgetCardItem } from "@/components/site/GadgetCards";
import { gadgetCreateSchema } from "@/lib/admin/validation";
import { GADGET_TYPES, type GadgetCard } from "@/lib/content/model";
import { createContentReader } from "@/lib/content/reader";
// @ts-expect-error -- plain .mjs script without type declarations
import { loadContent, seedSql } from "../../scripts/db/content-seed.mjs";
import { createTestDb } from "./helpers/sqlite-d1";

vi.mock("@/components/site/Layout", () => ({
  Page: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useNavigate: () => () => Promise.resolve(),
}));
afterEach(cleanup);

type Entry = {
  slug: string;
  status?: string;
  title: string;
  gadget_type: string;
  price_text?: string | null;
  official_url?: string | null;
  sources?: string[];
  verified_at?: string | null;
  image_url?: string | null;
  image_source_url?: string | null;
};
const content = loadContent();
const gadgets = content.gadgets as Entry[];
const published = gadgets.filter((g) => !g.status || g.status === "published");

describe("the verified gadget dataset", () => {
  it("publishes about 70 products across the categories, with no duplicates", () => {
    expect(published.length).toBeGreaterThanOrEqual(60);
    expect(new Set(gadgets.map((g) => g.slug)).size).toBe(gadgets.length);
    expect(new Set(published.map((g) => String(g.title).toLowerCase())).size).toBe(
      published.length,
    );
    const types = new Set(published.map((g) => g.gadget_type));
    expect(types.size).toBeGreaterThanOrEqual(15);
    // every category the sidebar can show belongs to exactly one group
    const grouped = GADGET_GROUPS.flatMap(([, ts]) => ts);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(Object.keys(GADGET_TYPES).sort());
  });

  it("shows list prices only (never a sale price) and links product pages", () => {
    for (const g of published) {
      const p = String(g.price_text ?? "");
      expect(p, g.slug).not.toMatch(/\b(sale|was|off|deal|black friday|save)\b/i);
      expect(String(g.official_url), g.slug).toMatch(/^https:\/\//);
      expect(g.sources, g.slug).toContain(g.official_url);
      expect(g.verified_at, g.slug).toBe("2026-11-28");
    }
    // discontinued or replaced entries are off the site
    for (const s of ["humane-ai-pin", "meta-ai-glasses", "enabot-ebo-max"])
      expect(gadgets.find((g) => g.slug === s)?.status, s).toBe("archived");
  });

  it("every image is a self-hosted WebP with an AVIF twin, and records where it came from", () => {
    const withImage = published.filter((g) => g.image_url);
    expect(withImage.length).toBeGreaterThanOrEqual(55);
    for (const g of withImage) {
      expect(g.image_url, g.slug).toBe(`/gadget-images/${g.slug}.webp`);
      expect(existsSync(`public${String(g.image_url)}`), g.slug).toBe(true);
      expect(existsSync(`public${String(g.image_url).replace(/\.webp$/, ".avif")}`), g.slug).toBe(
        true,
      );
      expect(String(g.image_source_url), g.slug).toMatch(/^https:\/\//);
    }
    for (const g of published.filter((x) => !x.image_url)) expect(g.image_source_url).toBeNull();
  });

  it("the gate leaves /gadget-images to the static file server", () => {
    // build-gate.mjs builds when imported, so its rule list is checked in the source
    const rules = readFileSync("scripts/static/build-gate.mjs", "utf8");
    const list = rules.slice(rules.indexOf("export const runWorkerFirst"), rules.indexOf("];"));
    expect(list).toContain('"!/assets/*"');
    expect(list).toContain('"!/gadget-images/*"');
  });
});

describe("Admin validation", () => {
  const base = {
    client_id: "8f0e2a6c-1b2d-4c3e-9f4a-5b6c7d8e9f0a",
    slug: "a-gadget",
    title: "A gadget",
    brand: null,
    gadget_type: "robots",
    subcategory: null,
    region: null,
    summary: null,
    features: [],
    review_md: "",
    price_text: null,
    retailer: null,
    affiliate_url: null,
    alt_retailers: [],
    official_url: null,
    availability: "available",
    capabilities: [],
    use_cases: [],
    sources: [],
    verified_at: null,
    image_id: null,
    featured: false,
    sort_order: 0,
    indexing: "noindex",
    seo_title: null,
    seo_description: null,
  };
  const ok = (o: Record<string, unknown>) =>
    gadgetCreateSchema.safeParse({ ...base, ...o }).success;

  it("accepts the site's own image path and Label: value specs", () => {
    expect(
      ok({
        image_url: "/gadget-images/a-gadget.webp",
        image_source_url: "https://maker.example/p.png",
        specs: ["Weight: 15 kg", "Battery: up to 2 hours"],
      }),
    ).toBe(true);
    expect(ok({ image_url: "", specs: [] })).toBe(true);
  });

  it("refuses other image paths, http sources and specs without a label", () => {
    for (const p of [
      "https://maker.example/p.webp",
      "/gadget-images/../admin.webp",
      "/gadget-images/A.webp",
      "/media/x.webp",
      "/gadget-images/x.png",
    ])
      expect(ok({ image_url: p }), p).toBe(false);
    expect(ok({ image_source_url: "http://maker.example/p.png" })).toBe(false);
    expect(ok({ specs: ["just a value"] })).toBe(false);
  });
});

describe("seed and reader", () => {
  it("reads images and specs, refreshes untouched rows and leaves Admin-edited rows alone", async () => {
    const db = createTestDb({ seed: [seedSql(content).sql] });
    const r = createContentReader(db);
    const cards = (await r.list("gadgets")) as GadgetCard[];
    expect(cards.length).toBe(published.length);
    const spot = cards.find((c) => c.slug === "boston-dynamics-spot")!;
    expect(spot.imageUrl).toBe("/gadget-images/boston-dynamics-spot.webp");
    expect(spot.imageSource).toMatch(/^https:\/\/bostondynamics\.com\//);
    expect(spot.specs).toContainEqual({ label: "Weight", value: "33.8 kg (74.5 lb)" });

    // an old row with a stale sale price: refreshed. A row edited in Admin (audit row): only empty new columns filled.
    db.raw.exec(`
      UPDATE gadgets SET price_text = '$299 (on sale for $199)', image_url = NULL WHERE slug = 'miko-3';
      UPDATE gadgets SET price_text = 'Owner price', image_url = NULL WHERE slug = 'looi-robot';
      INSERT INTO audit_events (actor_email, action, entity_type, entity_id, summary)
        VALUES ('owner@example.com', 'gadget.update', 'gadget', 'looi-robot', 'Edited');`);
    db.raw.exec(seedSql(content).sql);
    const row = (slug: string) =>
      db.raw.prepare("SELECT price_text, image_url, status FROM gadgets WHERE slug = ?").get(slug);
    expect(row("miko-3")).toMatchObject({
      price_text: "$299",
      image_url: "/gadget-images/miko-3.webp",
    });
    expect(row("looi-robot")).toMatchObject({
      price_text: "Owner price",
      image_url: "/gadget-images/looi-robot.webp",
    });
    expect(row("humane-ai-pin").status).toBe("archived");
    // the database refuses an image that is not the site's own copy, and specs that are not JSON
    expect(() =>
      db.raw.exec("UPDATE gadgets SET image_url = 'https://evil.example/x.webp'"),
    ).toThrow();
    expect(() => db.raw.exec("UPDATE gadgets SET specs = 'nope'")).toThrow();
  });
});

const gadget = (slug: string, o: Partial<GadgetCard> = {}): GadgetCard => ({
  slug,
  title: `Gadget ${slug}`,
  image: null,
  publishedAt: "2026-11-28T00:00:00Z",
  updatedAt: "2026-11-28T00:00:00Z",
  brand: "Maker",
  type: "robots",
  summary: "Summary",
  features: [],
  price: null,
  retailer: null,
  url: null,
  otherRetailers: [],
  featured: false,
  officialUrl: "https://maker.example/p",
  availability: "available",
  subcategory: "Humanoid robots",
  region: null,
  capabilities: ["Walks"],
  useCases: [],
  sources: ["https://maker.example/p"],
  verifiedAt: "2026-11-28",
  imageUrl: null,
  imageSource: null,
  specs: [],
  ...o,
});

describe("cards and the directory", () => {
  it("shows the product photo as AVIF with a WebP fallback, lazily, and the list price with its check date", () => {
    const { container, getByText } = render(
      <GadgetCardItem
        g={gadget("a", {
          imageUrl: "/gadget-images/a.webp",
          price: "$199",
          specs: [{ label: "Weight", value: "1 kg" }],
        })}
      />,
    );
    expect(container.querySelector("source")?.getAttribute("srcset")).toBe("/gadget-images/a.avif");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/gadget-images/a.webp");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("alt")).toBe("Gadget a by Maker");
    getByText("$199");
    getByText("Price last checked Nov 2026");
    getByText("1 kg");
  });

  it("falls back to the designed tile with no photo or a broken one, and says where to find the price", () => {
    const { container, getByRole, getByText } = render(<GadgetCardItem g={gadget("b")} />);
    expect(container.querySelector("img")).toBeNull();
    getByRole("img", { name: "Gadget b by Maker (no product photo)" });
    getByText("See official site");
    cleanup();
    const broken = render(
      <GadgetCardItem g={gadget("c", { imageUrl: "/gadget-images/c.webp" })} />,
    );
    fireEvent.error(broken.container.querySelector("img")!);
    broken.getByRole("img", { name: "Gadget c by Maker (no product photo)" });
  });

  it("groups the sidebar and filters by availability", () => {
    const items = [
      gadget("r1"),
      gadget("r2", { availability: "preorder" }),
      gadget("g1", { type: "smart-glasses", subcategory: "Display glasses" }),
    ];
    const { getAllByText, getByRole, queryByText } = render(<GadgetsLanding items={items} />);
    expect(getAllByText("Robots").length).toBeGreaterThan(0);
    expect(getAllByText("On you").length).toBeGreaterThan(0);
    fireEvent.click(getByRole("button", { name: /Pre-order/ }));
    expect(queryByText("Gadget r1")).toBeNull();
    expect(getAllByText("Gadget r2").length).toBe(1);
  });
});

// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createD1Reader } from "@/lib/catalog/d1-reader";
import { resetVersionedCache } from "@/lib/catalog/versioned-cache";
import { createTestDb } from "./helpers/sqlite-d1";

const ID = "5fad10da-9a67-4118-a4ba-d1e559d58250";
const page = async (og: string | null) => {
  resetVersionedCache();
  const db = createTestDb();
  db.raw.exec(`
    INSERT INTO categories (id, slug, name, subcategories, sort_order, status) VALUES
      ('writing', 'writing', 'Writing', '["Assistants"]', 1, 'published');
    INSERT INTO media (id, r2_key, mime, bytes, width, height, alt, created_by, created_at) VALUES
      ('${ID}', 'media/${ID}.webp', 'image/webp', 10, 1200, 630, 'Alpha editor', 'x', '2026-12-11T00:00:00.000Z');
    INSERT INTO tools (id, slug, name, url, category_id, subcategory, status, indexing, sort_order, og_image_url) VALUES
      ('a', 'alpha', 'Alpha', 'https://a.example.com', 'writing', 'Assistants', 'published', 'index', 1, ${og ? `'${og}'` : "NULL"})`);
  const p = await createD1Reader(db).toolPage("alpha");
  return p && "tool" in p ? p.image : "no page";
};

describe("tool page image", () => {
  beforeEach(() => resetVersionedCache());
  it("is the uploaded image, with its size and alt text", async () => {
    const path = `/media/${ID}.webp`;
    expect(await page(path)).toEqual({ path, alt: "Alpha editor", width: 1200, height: 630 });
  });
  it("is absent without one, for another host's image and for an image that does not exist", async () => {
    expect(await page(null)).toBeUndefined();
    expect(await page("https://cdn.example.com/a.png")).toBeUndefined();
    expect(await page("/media/5fad10da-9a67-4118-a4ba-d1e559d58251.webp")).toBeUndefined();
  });
});

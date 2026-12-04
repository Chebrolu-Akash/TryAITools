// The AI News listing's featured story, category rail, Latest list, freshness line and pagination. Only real stories from
// the listing are used; nothing is hard-coded.
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewsListing, pickFeatured } from "@/components/site/NewsViews";
import type { NewsCard } from "@/lib/news/model";

vi.mock("@/components/site/Layout", () => ({
  Page: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const story = (i: number, o: Partial<NewsCard> = {}): NewsCard => ({
  slug: `story-${i}`,
  title: `Story number ${i}`,
  description: `Description ${i}.`,
  category: "research",
  sourceName: "NVIDIA",
  imageUrl: `https://blogs.nvidia.com/${i}.jpg`,
  publishedAt: new Date(Date.UTC(2026, 10, 18, 12 - i)).toISOString(),
  sourcePublishedAt: null,
  featured: false,
  readMinutes: 1,
  ...o,
});
const stories = (n: number, o: Partial<NewsCard> = {}) =>
  Array.from({ length: n }, (_, i) => story(i, o));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const page = (o: Partial<Parameters<typeof NewsListing>[0]> = {}) =>
  render(
    <NewsListing category={null} items={stories(12)} trending={[]} page={1} hasMore q="" {...o} />,
  ).container;
const latestLinks = (c: Element) =>
  [...c.querySelector("#latest-heading")!.closest("section")!.querySelectorAll("article h3 a")].map(
    (a) => a.getAttribute("href"),
  );

describe("pickFeatured", () => {
  it("editor's pick first, then the newest story with an image among the newest eight, else the old rule", () => {
    const items = stories(12);
    items[6] = story(6, { featured: true });
    expect(pickFeatured(items)).toBe(6);
    const noImages = stories(10, { imageUrl: null });
    noImages[9] = story(9);
    expect(pickFeatured(noImages)).toBe(0); // the image is outside the newest eight: pickHero's fallback
    expect(pickFeatured([])).toBe(-1);
  });
});

describe("featured story", () => {
  it("is one clearly labelled card with image, headline, summary, source, date and a CTA", () => {
    const c = page();
    const f = c.querySelector('[aria-labelledby="top-story"]')!;
    expect(c.querySelector("#top-story")!.textContent).toBe("Featured story");
    expect(f.querySelectorAll("article")).toHaveLength(1);
    expect(f.querySelector("h3 a")!.getAttribute("href")).toBe("/news/story-0");
    expect(f.textContent).toContain("Description 0.");
    expect(f.textContent).toContain("NVIDIA");
    expect(f.querySelector("time")).not.toBeNull();
    expect(f.textContent).toContain("Read article");
    expect(c.querySelector('[aria-roledescription="carousel"]')).toBeNull();
  });

  it("comes from this week's Trending on the all-news page and is not repeated in Latest", () => {
    const trending = [story(3, { featured: true, title: "Picked story" })];
    const c = page({ trending });
    expect(c.querySelector('[aria-labelledby="top-story"]')!.textContent).toContain("Picked story");
    expect(c.textContent).toContain("Editor's pick");
    const latest = latestLinks(c);
    expect(latest).toHaveLength(11);
    expect(latest).not.toContain("/news/story-3");
  });

  it("a category page features one of its own stories, never site-wide Trending", () => {
    const c = page({ category: "research", trending: [story(99, { title: "Elsewhere" })] });
    const f = c.querySelector('[aria-labelledby="top-story"]')!;
    expect(f.textContent).not.toContain("Elsewhere");
    expect(c.textContent).toContain("Top story in Research");
  });

  it("no featured story on page 2 or in search results", () => {
    expect(page({ page: 2 }).querySelector('[aria-labelledby="top-story"]')).toBeNull();
    cleanup();
    expect(page({ q: "story" }).querySelector('[aria-labelledby="top-story"]')).toBeNull();
  });
});

describe("category rail", () => {
  it("lists every category with its count and marks the active one", () => {
    const c = page({
      category: "research",
      counts: { research: 18, "model-releases": 3 },
    });
    const nav = c.querySelector('nav[aria-label="News categories"]')!;
    const links = [...nav.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/news",
      "/news/category/model-releases",
      "/news/category/tool-launches",
      "/news/category/company-news",
      "/news/category/research",
      "/news/category/business-funding",
      "/news/category/regulation-policy",
    ]);
    expect(links[0]!.textContent).toBe("All news21");
    expect(links[4]!.textContent).toBe("Research18");
    expect(links[2]!.textContent).toBe("Tool Launches0"); // shown, never hidden
    expect(nav.querySelectorAll('a[aria-current="page"]')).toHaveLength(1);
    expect(nav.querySelector('a[aria-current="page"]')!.getAttribute("href")).toBe(
      "/news/category/research",
    );
  });
});

describe("freshness and pagination", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 18, h)).toISOString();

  it("the status line shows the newest story's own date and turns amber when it is over a day old", () => {
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 21)));
    const stale = page({ latest: [story(0, { sourcePublishedAt: at(10) })] });
    expect(stale.textContent).toContain("Newest story");
    expect(stale.textContent).not.toContain("Updated every few hours");
    expect(stale.querySelector('[class*="d97706"]')).not.toBeNull();
    cleanup();
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 18, 14)));
    const fresh = page({ latest: [story(0, { sourcePublishedAt: at(10) })] });
    expect(fresh.querySelector('[class*="16a34a"]')).not.toBeNull();
  });

  it("Older news links to page 2; page 2 lists its 12 stories and links back", () => {
    expect(page().querySelector('a[rel="next"]')!.textContent).toContain("Older news");
    cleanup();
    const p2 = page({
      page: 2,
      hasMore: false,
      items: stories(12).map((n) => ({ ...n, slug: `p2-${n.slug}` })),
    });
    expect(p2.querySelector('a[rel="prev"]')!.getAttribute("href")).toBe("/news");
    expect(latestLinks(p2)).toHaveLength(12);
  });
});

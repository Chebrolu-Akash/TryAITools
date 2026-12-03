// Regression tests for the responsive audit (2026-12-04):
//  - article pages (blog, guest articles, AI News) keep their own typography inside one centred frame (title and body
//    share it, so both side margins are equal), and long URLs wrap on phones;
//  - the directory category selector never truncates a category name, uses the compact picker below xl (phones,
//    tablets, tablets in landscape) and the sidebar from xl only, with tap targets of at least 44px; filter chips are
//    at least 40px tall below xl.
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ARTICLE_FRAME } from "@/components/site/article-layout";
import { ContentDetailPage } from "@/components/site/ContentViews";
import { DirectoryNavMobile, DirectorySidebar, type NavItem } from "@/components/site/DirectoryNav";
import { Footer, Header } from "@/components/site/Layout";
import { chipClass } from "@/components/site/LandingViews";
import { NewsArticleView } from "@/components/site/NewsViews";
import type { NewsDetail } from "@/lib/news/model";

vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useRouterState: () => "/",
  useNavigate: () => () => Promise.resolve(),
}));
// The page shell needs a full router; the article tests only look at the page body.
vi.mock("@/components/site/Layout", async (orig) => ({
  ...(await orig<typeof import("@/components/site/Layout")>()),
  Page: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/catalog/use-site", () => ({
  useSiteSummary: () => ({
    toolCount: 1,
    categories: [{ name: "Writing Tools", slug: "writing" }],
  }),
}));
afterEach(cleanup);

const classes = (el: Element | null) => new Set((el?.getAttribute("class") ?? "").split(/\s+/));
const hasAll = (el: Element | null, cls: string) =>
  cls.split(/\s+/).every((c) => classes(el).has(c));
const LONG_URL =
  "https://developers.google.com/search/blog/2026/12/a-very-long-path-without-spaces";

describe("article reading layout", () => {
  const blog = (article: boolean) =>
    render(
      <ContentDetailPage
        article={article}
        section={{ label: "Blog", href: "/blog" }}
        title="A post"
        image={null}
        sponsored={false}
        body={`Intro paragraph.\n\n- Source: ${LONG_URL}`}
      />,
    ).container;

  it("blog/guest articles: title and body share the centred frame; body keeps its own type size and wraps long URLs", () => {
    const c = blog(true);
    const article = c.querySelector("article");
    expect(article!.getAttribute("class")).toBe("break-words"); // no added font size or narrower column
    expect(hasAll(article!.parentElement, ARTICLE_FRAME)).toBe(true);
    expect(hasAll(c.querySelector("h1")!.parentElement, ARTICLE_FRAME)).toBe(true);
    expect(article!.textContent).toContain(LONG_URL);
  });

  it("non-article detail pages (gadgets, Learning Hub) keep their layout but also wrap long URLs", () => {
    const article = blog(false).querySelector("article");
    expect(hasAll(article, "max-w-3xl break-words")).toBe(true);
    expect(classes(article).has("mx-auto")).toBe(false);
  });

  it("AI News articles use the same centred frame, keep their original text style and fill the frame", () => {
    const a: NewsDetail = {
      slug: "a-story-abc123",
      title: "A story",
      description: "A short description.",
      category: "research",
      sourceName: "NVIDIA",
      imageUrl: null,
      publishedAt: "2026-11-01T00:00:00.000Z",
      sourcePublishedAt: null,
      featured: false,
      summary: `First paragraph.\n\nSecond paragraph with ${LONG_URL}.`,
      takeaways: ["One"],
      tags: [],
      companies: [],
      products: [],
      canonicalUrl: "https://example.com/story",
      sourceSiteUrl: null,
      collectedAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    };
    const c = render(<NewsArticleView a={a} related={[]} />).container;
    const article = c.querySelector("article");
    expect(hasAll(article, "space-y-5 break-words text-lg leading-[1.75] text-foreground/90")).toBe(
      true,
    );
    expect(hasAll(article!.parentElement, ARTICLE_FRAME)).toBe(true);
    expect(hasAll(c.querySelector("h1")!.parentElement, ARTICLE_FRAME)).toBe(true);
    // the body no longer stops short of the frame's right edge (the old left-aligned 48rem column)
    expect(article!.parentElement!.querySelector(".max-w-3xl")).toBeNull();
  });
});

describe("directory category selector", () => {
  const items: NavItem[] = [
    { key: "", label: "All Tools", count: 1435, href: "/tools" },
    { key: "edu", label: "Education & Learning Tools", count: 184, href: "/categories/edu" },
    { key: "code", label: "Coding & Developer Tools", count: 131, href: "/categories/code" },
  ];

  it("never truncates a category name, in the sidebar or the picker", () => {
    const c = render(
      <>
        <DirectorySidebar title="Categories" items={items} current="edu" />
        <DirectoryNavMobile title="Category" items={items} current="edu" />
      </>,
    ).container;
    expect(c.querySelector(".truncate")).toBeNull();
    const labels = [...c.querySelectorAll("nav a span.break-words")].map((s) => s.textContent);
    expect(labels).toContain("Education & Learning Tools");
    expect(labels).toContain("Coding & Developer Tools");
    expect(c.querySelector("summary")!.textContent).toContain("Education & Learning Tools (184)");
  });

  it("shows the picker below xl and the sidebar from xl (tablets in landscape get the picker)", () => {
    const c = render(
      <>
        <DirectorySidebar title="Categories" items={items} current="" />
        <DirectoryNavMobile title="Category" items={items} current="" />
      </>,
    ).container;
    const aside = c.querySelector("aside");
    expect(hasAll(aside, "hidden xl:block")).toBe(true);
    expect([...classes(aside)].some((x) => x.startsWith("lg:"))).toBe(false);
    const details = c.querySelector("details");
    expect(classes(details).has("xl:hidden")).toBe(true);
    expect(classes(details).has("lg:hidden")).toBe(false);
  });

  it("every option and the picker toggle are at least 44px tall, and the current one is marked", () => {
    const c = render(
      <DirectoryNavMobile title="Category" items={items} current="code" />,
    ).container;
    expect(classes(c.querySelector("summary")).has("min-h-11")).toBe(true);
    const links = [...c.querySelectorAll("nav a")];
    expect(links).toHaveLength(3);
    for (const a of links) expect(classes(a).has("min-h-11")).toBe(true);
    expect(c.querySelector('[aria-current="page"]')!.textContent).toContain(
      "Coding & Developer Tools",
    );
  });
});

describe("site header and footer", () => {
  it("centres the main nav only from xl, so at lg (1024px) it cannot overlap the logo", () => {
    const c = render(<Header />).container;
    const row = c.querySelector("nav[aria-label='Main']")!.parentElement;
    expect(classes(row).has("xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]")).toBe(true);
    expect([...classes(row)].some((x) => x.startsWith("lg:grid-cols"))).toBe(false);
    expect(hasAll(row!.lastElementChild!.previousElementSibling, "hidden xl:block")).toBe(true);
  });

  it("footer links are 44px tap targets below lg", () => {
    const links = [...render(<Footer />).container.querySelectorAll("footer nav a")];
    expect(links.some((a) => a.getAttribute("href") === "/categories/writing")).toBe(true);
    for (const a of links)
      expect(hasAll(a, "inline-flex min-h-11 items-center lg:min-h-8")).toBe(true);
  });
});

describe("filter chips on category pages", () => {
  it("are at least 40px tall on phones and tablets, unchanged from xl", () => {
    for (const on of [true, false])
      expect(chipClass(on).split(" ")).toEqual(expect.arrayContaining(["min-h-10", "xl:min-h-0"]));
  });
});

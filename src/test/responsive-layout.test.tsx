// Regression tests for the responsive audit (2026-12-04):
//  - article pages (blog, guest articles, AI News) keep their own typography inside the AI Tool pages' 72rem frame
//    (title and body share it, so both side margins are equal) with a readable body column and an aside from lg, and
//    long URLs wrap on phones;
//  - the directory category selector never truncates a category name, uses the compact picker below xl (phones,
//    tablets, tablets in landscape) and the sidebar from xl only, with tap targets of at least 44px; filter chips are
//    at least 40px tall below xl; the picker sticks just below the header;
//  - every main nav item has an icon.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { headingOutline } from "@/components/admin/MarkdownView";
import { ARTICLE_FRAME, ARTICLE_GRID } from "@/components/site/article-layout";
import { ContentDetailPage } from "@/components/site/ContentViews";
import { DirectoryNavMobile, DirectorySidebar, type NavItem } from "@/components/site/DirectoryNav";
import { Footer, Header } from "@/components/site/Layout";
import { HeroDecor } from "@/components/site/HeroDecor";
import { CategoryRail, chipClass } from "@/components/site/LandingViews";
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
/** The nearest ancestor (or the element itself) carrying all of these classes. */
const within = (el: Element | null, cls: string) => {
  for (let e = el; e; e = e.parentElement) if (hasAll(e, cls)) return e;
  return null;
};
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
        body={`Intro paragraph.\n\n# First part\n\nText.\n\n# Second part\n\n- Source: ${LONG_URL}`}
      />,
    ).container;

  it("blog/guest articles: title and body share the tool-page frame; body keeps its own type size and wraps long URLs", () => {
    const c = blog(true);
    const article = c.querySelector("article");
    expect(article!.getAttribute("class")).toBe("break-words"); // no added font size
    expect(ARTICLE_FRAME).toContain("max-w-6xl"); // the AI Tool detail pages' width
    expect(within(article, ARTICLE_GRID)).not.toBeNull();
    expect(within(article, ARTICLE_FRAME)).not.toBeNull();
    expect(hasAll(c.querySelector("h1")!.parentElement, ARTICLE_FRAME)).toBe(true);
    expect(article!.textContent).toContain(LONG_URL);
  });

  it("the aside lists the article's sections, linked to anchored headings", () => {
    const c = blog(true);
    const links = [...c.querySelectorAll("aside nav a")];
    expect(links.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["#first-part", "First part"],
      ["#second-part", "Second part"],
    ]);
    for (const a of links) expect(c.querySelector(a.getAttribute("href")!)).not.toBeNull();
    expect(headingOutline("# Same\n\n# Same")).toEqual([
      { id: "same", text: "Same" },
      { id: "same-2", text: "Same" },
    ]);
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
    expect(within(article, ARTICLE_GRID)).not.toBeNull();
    expect(within(article, ARTICLE_FRAME)).not.toBeNull();
    expect(hasAll(c.querySelector("h1")!.parentElement, ARTICLE_FRAME)).toBe(true);
    // key takeaways sit in the aside beside the story
    expect(c.querySelector("aside")!.textContent).toContain("One");
    // the hero blends into the page: the shared hero background, no hard bottom border
    const hero = c.querySelector("section")!;
    expect(classes(hero).has("bg-hero")).toBe(true);
    expect(classes(hero).has("border-b")).toBe(false);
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

describe("sticky category picker", () => {
  const items: NavItem[] = [{ key: "", label: "All", href: "/tools" }];

  it("sticks just below the header bar (68px phones, 80px from sm) above the content, with a frosted background", () => {
    const details = render(
      <DirectoryNavMobile title="Category" items={items} current="" />,
    ).container.querySelector("details");
    expect(
      hasAll(details, "sticky top-[4.75rem] sm:top-[5.5rem] z-30 bg-card/95 backdrop-blur"),
    ).toBe(true);
    // a long open list scrolls inside the screen instead of running off it
    expect(
      hasAll(details!.querySelector("nav"), "max-h-[calc(100dvh-10rem)] overflow-y-auto"),
    ).toBe(true);
  });

  it("closes when the page scrolls while it is open, but not on a tiny nudge", () => {
    const details = render(
      <DirectoryNavMobile title="Category" items={items} current="" />,
    ).container.querySelector("details")!;
    const scrollTo = (y: number) =>
      act(() => {
        Object.defineProperty(window, "scrollY", { value: y, configurable: true });
        window.dispatchEvent(new Event("scroll"));
      });
    scrollTo(0);
    act(() => {
      details.open = true;
      fireEvent(details, new Event("toggle"));
    });
    scrollTo(10);
    expect(details.open).toBe(true);
    scrollTo(200);
    expect(details.open).toBe(false);
    // the open list overlays the page, so opening it never shifts the content
    expect(hasAll(details.querySelector("nav"), "absolute top-full")).toBe(true);
  });

  it("the AI News rail uses the same picker below lg and the sidebar from lg", () => {
    const c = render(
      <CategoryRail
        title="Categories"
        ariaLabel="News categories"
        items={[
          { label: "All news", href: "/news", active: false },
          { label: "Research", href: "/news/category/research", active: true },
        ]}
      />,
    ).container;
    expect(hasAll(c.querySelector("details"), "sticky lg:hidden")).toBe(true);
    expect(c.querySelector("summary")!.textContent).toContain("Research");
    expect(hasAll(c.querySelector('nav[aria-label="News categories"]'), "hidden lg:block")).toBe(
      true,
    );
  });
});

describe("section hero decorations", () => {
  it("are decorative only: hidden from assistive tech, never take clicks, clipped to the hero", () => {
    const root = render(<HeroDecor theme="news" layout="side" />).container.firstElementChild;
    expect(root!.getAttribute("aria-hidden")).toBe("true");
    expect(hasAll(root, "pointer-events-none absolute inset-0 overflow-hidden")).toBe(true);
    // side heroes get two tiles, from xl only; centred heroes four, none on phones
    expect(root!.querySelectorAll(".float-tile")).toHaveLength(2);
    for (const t of root!.querySelectorAll(".float-tile"))
      expect(hasAll(t, "hidden xl:grid")).toBe(true);
    const centred = render(<HeroDecor theme="agents" />).container.querySelectorAll(".float-tile");
    expect(centred).toHaveLength(4);
    for (const t of centred) expect(classes(t).has("hidden")).toBe(true);
  });
});

describe("site header and footer", () => {
  it("is a transparent bar at the top of the page and the floating glass bar once scrolled", () => {
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    const bar = render(<Header />).container.querySelector("header > div");
    expect(classes(bar).has("bg-transparent")).toBe(true);
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
      window.dispatchEvent(new Event("scroll"));
    });
    expect(hasAll(bar, "bg-background/90 backdrop-blur-xl")).toBe(true);
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("every main nav item has an icon", () => {
    const c = render(<Header />).container;
    const links = [...c.querySelectorAll("nav[aria-label='Main'] a")];
    expect(links.length).toBe(7);
    for (const a of links) expect(a.querySelector("svg")).not.toBeNull();
  });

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

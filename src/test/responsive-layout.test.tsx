// Regression tests for the responsive audit (2026-12-04):
//  - article pages (blog, guest articles, AI News) keep their own typography inside the AI Tool pages' 72rem frame
//    (title and body share it, so both side margins are equal) with a readable body column and an aside from lg, and
//    long URLs wrap on phones;
//  - the directory category selector never truncates a category name, uses the compact picker below xl (phones,
//    tablets, tablets in landscape) and the sidebar from xl only, with tap targets of at least 44px; filter chips are
//    at least 40px tall below xl; the picker sticks just below the header;
//  - every main nav item has an icon.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Bot } from "lucide-react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { headingOutline } from "@/components/admin/MarkdownView";
import { ARTICLE_FRAME, ARTICLE_GRID } from "@/components/site/article-layout";
import { ContentDetailPage } from "@/components/site/ContentViews";
import { DirectoryNavMobile, DirectorySidebar, type NavItem } from "@/components/site/DirectoryNav";
import { DRAG_THRESHOLD, Footer, Header, NAV_MOTION_CSS } from "@/components/site/Layout";
import { HeroDecor, SectionAtmosphere } from "@/components/site/HeroDecor";
import {
  CategoryRail,
  chipClass,
  HERO_MIN_H,
  HERO_PAD,
  LandingHero,
} from "@/components/site/LandingViews";
import { NewsArticleView } from "@/components/site/NewsViews";
import { DetailHero, HeroCta, HeroOrb, type OrbVariant } from "@/components/site/ToolHero";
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
        hero={{ type: "Blog", category: "Guides", Icon: Bot, orb: "article" }}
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
    expect(within(c.querySelector("h1"), ARTICLE_FRAME)).not.toBeNull();
    expect(article!.textContent).toContain(LONG_URL);
    // the V5 hero: type label, category and the article composition around the orb
    const hero = c.querySelector("section")!;
    expect(classes(hero).has("rounded-b-[2.5rem]")).toBe(true);
    expect(hero.textContent).toContain("Guides");
    expect(hero.querySelector('[data-orb="article"]')).not.toBeNull();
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
    expect(within(c.querySelector("h1"), ARTICLE_FRAME)).not.toBeNull();
    // key takeaways sit in the aside beside the story
    expect(c.querySelector("aside")!.textContent).toContain("One");
    // the V5 detail hero: rounded bottom, no hard bottom border, a glass breadcrumb and the article's own facts
    const hero = c.querySelector("section")!;
    expect(classes(hero).has("rounded-b-[2.5rem]")).toBe(true);
    expect(classes(hero).has("border-b")).toBe(false);
    expect(hero.querySelector('nav[aria-label="Breadcrumb"]')!.textContent).toContain("AI News");
    expect(hero.textContent).toContain("NVIDIA");
    expect(hero.querySelector('a[href="https://example.com/story"]')).not.toBeNull();
  });
});

describe("V5 hero orb", () => {
  const VARIANTS: OrbVariant[] = [
    "tool",
    "news",
    "article",
    "learn",
    "book",
    "tutorial",
    "gadget",
    "agent",
  ];
  it("each page type gets its own decorative composition with exactly two orbiting dots", () => {
    const markup = new Set<string>();
    for (const v of VARIANTS) {
      const c = render(<HeroOrb Icon={Bot} variant={v} />).container;
      const orb = c.querySelector("[data-orb]")!;
      expect(orb.getAttribute("data-orb")).toBe(v);
      expect(orb.getAttribute("aria-hidden")).toBe("true");
      expect(classes(orb).has("pointer-events-none")).toBe(true);
      expect(classes(orb).has("hidden")).toBe(true); // never on phones/tablets
      expect(orb.querySelectorAll(".orb-dot")).toHaveLength(2);
      expect(orb.querySelectorAll("a, button, input")).toHaveLength(0);
      markup.add(orb.innerHTML);
      cleanup();
    }
    expect(markup.size).toBe(VARIANTS.length); // no two page types share a composition
  });

  it("the orbit and the tutorial path stop for reduced motion and ride the same tilted ring", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.orb-dot,\s*\.orb-path-flow \{\s*animation: none;/,
    );
    expect(css).toContain('offset-path: path("M 55.8 221.3 A 150 50 -16 1 1 344.2 138.7');
  });
});

describe("V5 detail hero", () => {
  it("shows the page type, category and given facts, and hides every optional part that is empty", () => {
    const full = render(
      <DetailHero
        frame="mx-auto max-w-5xl page-x"
        trail={[{ label: "AI Agents", href: "/agents" }, { label: "Agent X" }]}
        type="AI Agent"
        category="Coding agent"
        title="Agent X"
        lead="Writes code."
        meta="By Acme"
        chips={<span>Open source</span>}
        actions={<HeroCta href="https://example.com">Visit example.com</HeroCta>}
        Icon={Bot}
      />,
    ).container;
    expect(full.querySelector("h1")!.textContent).toBe("Agent X");
    expect(full.textContent).toContain("AI Agent");
    expect(full.textContent).toContain("Coding agent");
    expect(full.querySelector('[aria-current="page"]')!.textContent).toBe("Agent X");
    const cta = full.querySelector("a.tool-cta")!;
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(cta.getAttribute("rel")).toContain("noopener");
    // decorative orb: hidden from assistive tech and only from xl
    const orb = full.querySelector('[aria-hidden][class~="xl:block"]');
    expect(orb).not.toBeNull();
    expect(classes(orb).has("pointer-events-none")).toBe(true);

    const bare = render(
      <DetailHero
        frame="mx-auto max-w-5xl page-x"
        trail={[{ label: "T" }]}
        type="AI News"
        title="T"
      />,
    ).container;
    expect(bare.querySelector("a.tool-cta")).toBeNull();
    expect(bare.querySelector('[class~="xl:block"]')).toBeNull();
    expect(bare.querySelectorAll("p").length).toBe(1); // only the type label
  });

  it("long titles step down in size so headlines stay readable", () => {
    const long =
      "A very long headline about a new open model that beats the previous best on many tests";
    const c = render(
      <DetailHero
        frame="mx-auto max-w-6xl page-x"
        trail={[{ label: long }]}
        type="AI News"
        title={long}
      />,
    ).container;
    expect(classes(c.querySelector("h1")!).has("lg:text-[2.75rem]")).toBe(true);
    expect(classes(c.querySelector("h1")!).has("break-words")).toBe(true);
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

describe("section landing heroes", () => {
  const hero = (variant: "discovery" | "compact" | "split") =>
    render(
      <LandingHero
        variant={variant}
        crumbs={[{ label: "Blog" }]}
        title="Title"
        aside={<p>Aside card</p>}
      />,
    ).container;

  it("every variant shares one minimum height and one top/bottom spacing, with the content centred vertically", () => {
    for (const v of ["discovery", "compact", "split"] as const) {
      const c = hero(v);
      const section = c.querySelector("section")!;
      expect(hasAll(section, `${HERO_MIN_H} flex flex-col`)).toBe(true);
      expect(
        hasAll(section.querySelector(".page-container"), `${HERO_PAD} flex-1 justify-center`),
      ).toBe(true);
      cleanup();
    }
  });

  it("the split hero's side cards sit beside it from lg and follow it below lg, so the hero keeps the shared height", () => {
    const c = hero("split");
    const copies = [...c.querySelectorAll("p")].filter((p) => p.textContent === "Aside card");
    expect(copies).toHaveLength(2);
    expect(hasAll(copies[0]!.parentElement, "hidden lg:block")).toBe(true);
    expect(copies[1]!.closest("section")).toBeNull();
    expect(classes(copies[1]!.parentElement).has("lg:hidden")).toBe(true);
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

  it("use the v6 section atmosphere: decorative, fades into the page, and its drift stops for reduced motion", () => {
    const root = render(<SectionAtmosphere theme="blog" />).container.firstElementChild;
    expect(root!.getAttribute("aria-hidden")).toBe("true");
    expect(hasAll(root, "pointer-events-none absolute inset-0 overflow-hidden")).toBe(true);
    expect(root!.className).toContain("mask-image");
    const moving = root!.querySelectorAll('[class*="animate-"]');
    expect(moving.length).toBeGreaterThan(0);
    for (const m of moving) expect(classes(m).has("motion-reduce:animate-none")).toBe(true);
    // inside a panel (All AI Tools) it fills the box instead of fading out
    const panel = render(<SectionAtmosphere theme="tools" fade={false} />).container
      .firstElementChild;
    expect(panel!.className).not.toContain("mask-image");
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

  it("one shared active pill (the view-transition target) slides between items; hover rises from the bottom", () => {
    const c = render(<Header />).container;
    const pills = c.querySelectorAll(".nav-pill-main");
    expect(pills).toHaveLength(1);
    expect(pills[0]!.parentElement!.getAttribute("aria-current")).toBe("page");
    expect(pills[0]!.parentElement!.textContent).toContain("AI Tools");
    expect(hasAll(pills[0]!, "absolute inset-0 -z-10 rounded-full bg-primary/20 ring-1")).toBe(
      true,
    );
    for (const a of c.querySelectorAll("nav[aria-label='Main'] a"))
      expect(hasAll(a, "nav-link relative isolate")).toBe(true);
    expect(NAV_MOTION_CSS).toContain(".nav-pill-main { view-transition-name: nav-pill; }");
    expect(NAV_MOTION_CSS).toContain("clip-path: inset(100% 0 0 0)");
    // the pill moves as one whole shape: the transition group is painted as the pill (same fill as the pill itself),
    // and the stretched snapshots are hidden
    expect(NAV_MOTION_CSS).toMatch(
      /::view-transition-group\(nav-pill\) \{[^}]*border-radius: 9999px;[^}]*var\(--primary\) 20%/,
    );
    expect(NAV_MOTION_CSS).toMatch(
      /::view-transition-old\(nav-pill\),\s*::view-transition-new\(nav-pill\) \{ animation: none; visibility: hidden; \}/,
    );
    // no second shape over or beside it: the active item has no hover wipe, a drop target only changes colour
    expect(NAV_MOTION_CSS).toContain('.nav-link[aria-current="page"]::before { content: none; }');
    expect(NAV_MOTION_CSS).not.toContain(".nav-drop::before");
    // motion is opt-in: no page transition and no hover wipe for prefers-reduced-motion
    expect(NAV_MOTION_CSS).toMatch(
      /prefers-reduced-motion: no-preference\) \{\s*@view-transition \{ navigation: auto; \}/,
    );
    expect(NAV_MOTION_CSS).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.nav-link::before,\s*\.nav-link:hover::before,\s*\.nav-link:focus-visible::before \{ transition: none; \}/,
    );
    // the hover fill rises slowly enough to see (0.6s in) and is opaque from the first frame, so its edge reads clearly
    expect(NAV_MOTION_CSS).toMatch(
      /\.nav-link:focus-visible::before \{\s*clip-path: inset\(0\);[^}]*transition: clip-path 0\.6s/,
    );
    expect(NAV_MOTION_CSS).not.toContain("opacity");
  });

  it("wiggles only the round header logo icon, once per hover or keyboard focus, never for reduced motion", () => {
    const logo = render(<Header />).container.querySelector("a[aria-label='TryAITools home']");
    expect(classes(logo).has("logo-wiggle")).toBe(true);
    // the icon carries the animation; the wordmark has no hook, so it never moves
    expect(classes(logo!.querySelector("img")).has("logo-mark")).toBe(true);
    expect(logo!.querySelectorAll(".logo-mark")).toHaveLength(1);
    expect(NAV_MOTION_CSS).not.toContain(".logo-wiggle:hover");
    // hover on the icon itself (real hover devices only) or keyboard focus; one run each; all inside no-preference
    expect(NAV_MOTION_CSS).toMatch(
      /prefers-reduced-motion: no-preference\) \{\s*header \.logo-wiggle:focus-visible \.logo-mark \{ animation: logo-wiggle [^;]* 1; \}\s*@media \(hover: hover\) and \(pointer: fine\) \{\s*header \.logo-mark:hover \{ animation: logo-wiggle [^;]* 1; \}/,
    );
    // transform only: nothing that moves layout
    const frames = NAV_MOTION_CSS.slice(NAV_MOTION_CSS.indexOf("@keyframes logo-wiggle"));
    // a pure rotation about the icon's centre: turns in place, never slides
    expect(frames.slice(0, frames.indexOf("\n}"))).not.toMatch(/width|margin|left|top|translate/);
    expect(frames).toContain("rotate(-14deg)");
    expect(NAV_MOTION_CSS).toContain("header .logo-mark { transform-origin: 50% 50%; }");
  });

  it("the active pill drags: a short press stays a click, a drag swallows its click, a cancel slides it back", () => {
    const c = render(<Header />).container;
    const active = c.querySelector<HTMLAnchorElement>(
      "nav[aria-label='Main'] a[aria-current='page']",
    )!;
    const pill = active.querySelector<HTMLElement>(".nav-pill-main")!;
    const others = [...c.querySelectorAll("nav[aria-label='Main'] a:not([aria-current])")];
    // only the active item is draggable (and shows the grab cursor); vertical scrolling stays with the browser
    expect(hasAll(active, "cursor-grab touch-pan-y select-none")).toBe(true);
    expect(active.getAttribute("draggable")).toBe("false");
    for (const a of others) expect(classes(a).has("cursor-grab")).toBe(false);
    // jsdom has no PointerEvent: a MouseEvent carrying the pointer fields React reads
    const ptr = (type: string, x: number, y = 20) => {
      const e = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: x,
        clientY: y,
      });
      Object.assign(e, { pointerId: 1, isPrimary: true });
      return fireEvent(active, e);
    };
    const click = () => !fireEvent.click(active); // true when the click was prevented

    ptr("pointerdown", 100);
    ptr("pointermove", 100 + DRAG_THRESHOLD - 1);
    ptr("pointerup", 100 + DRAG_THRESHOLD - 1);
    expect(pill.style.transform).toBe("");
    expect(click()).toBe(false); // below the threshold: a normal click

    ptr("pointerdown", 100);
    ptr("pointermove", 140);
    expect(pill.style.transform).toMatch(/^translateX\(/);
    ptr("pointercancel", 140);
    expect(pill.style.transform).toBe(""); // slides back home

    ptr("pointerdown", 100);
    ptr("pointermove", 140);
    ptr("pointerup", 140, 400); // released far below the nav: no destination, no navigation
    expect(pill.style.transform).toBe("");
    expect(click()).toBe(true); // the click that follows a drag never navigates
    expect(click()).toBe(false); // ...and only that one
  });

  it("centres the main nav only from xl, so at lg (1024px) it cannot overlap the logo", () => {
    const c = render(<Header />).container;
    const row = c.querySelector("nav[aria-label='Main']")!.parentElement;
    expect(classes(row).has("xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]")).toBe(true);
    expect(hasAll(row, "lg:grid-cols-[1fr_auto_auto] lg:gap-2")).toBe(true); // logo, links, search
    const search = row!.lastElementChild!.querySelector("button[aria-label^='Search']");
    expect(search).not.toBeNull();
  });

  it("footer links are 44px tap targets below lg", () => {
    const links = [...render(<Footer />).container.querySelectorAll("footer nav a")];
    expect(links.some((a) => a.getAttribute("href") === "/writing")).toBe(true);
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

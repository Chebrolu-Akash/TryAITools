// The section landing pages: AI Gadgets and the Learning Hub as directories (category sidebar, subcategory chips,
// search, filters, sort, Load more) built only from real fields, and the Blog and Guest Articles landings.
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatGroup,
  GadgetsLanding,
  LEARN_ROADMAPS,
  LearnLanding,
} from "@/components/site/DirectoryLandings";
import { BlogLanding, GuestLanding } from "@/components/site/LandingPages";
import type {
  CourseCard,
  GadgetCard,
  GuestCard,
  PostCard,
  TutorialCard,
} from "@/lib/content/model";

vi.mock("@/components/site/Layout", () => ({
  Page: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
// filters are written to the URL through the router; here only the on-page state matters
vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useNavigate: () => () => Promise.resolve(),
}));
afterEach(cleanup);

const base = {
  image: null,
  publishedAt: "2026-11-20T00:00:00Z",
  updatedAt: "2026-11-20T00:00:00Z",
};
const learnBase = {
  category: null,
  subcategory: null,
  objectives: [],
  prerequisites: [],
  certificate: null,
  handsOn: null,
  sources: [],
  verifiedAt: null,
};
const course = (slug: string, o: Partial<CourseCard> = {}): CourseCard => ({
  ...base,
  ...learnBase,
  slug,
  title: `Course ${slug}`,
  kind: "course",
  provider: "Provider",
  summary: null,
  level: "beginner",
  format: "Video",
  duration: null,
  price: "$49",
  isFree: false,
  url: null,
  topics: [],
  featured: false,
  ...o,
});
const tutorial = (slug: string, o: Partial<TutorialCard> = {}): TutorialCard => ({
  ...base,
  ...learnBase,
  slug,
  title: `Tutorial ${slug}`,
  author: "Author",
  summary: null,
  difficulty: "beginner",
  format: "Guide",
  duration: null,
  url: null,
  isAffiliate: false,
  isFree: true,
  topics: [],
  featured: false,
  ...o,
});
const gadget = (slug: string, type: string, o: Partial<GadgetCard> = {}): GadgetCard => ({
  ...base,
  slug,
  title: `Gadget ${slug}`,
  brand: "Acme",
  type,
  summary: "Summary",
  features: ["One", "Two", "Three", "Four"],
  price: null,
  retailer: "Shop",
  url: "https://shop.example/x",
  otherRetailers: [],
  featured: false,
  officialUrl: "https://maker.example/",
  availability: "available",
  subcategory: null,
  region: null,
  capabilities: ["Cap one", "Cap two", "Cap three", "Cap four"],
  useCases: [],
  sources: ["https://maker.example/"],
  verifiedAt: "2026-11-27",
  imageUrl: null,
  imageSource: null,
  specs: [],
  ...o,
});
const sidebar = (c: HTMLElement) => c.querySelector("aside nav")!;
const sideButtons = (c: HTMLElement) =>
  [...sidebar(c).querySelectorAll("a")].map((b) => b.textContent);
const titles = (c: HTMLElement) =>
  [...c.querySelectorAll("article h3 a")].map((h) => h.textContent);

describe("Gadgets directory", () => {
  it("empty: honest state, no cards, no filters", () => {
    const c = render(<GadgetsLanding items={[]} />).container;
    expect(c.textContent).toContain("Our first gadget picks are being checked");
    expect(c.querySelectorAll("article")).toHaveLength(0);
    expect(c.querySelector('[role="group"], aside')).toBeNull();
  });

  it("sidebar lists only categories present with counts; a category filters at once", () => {
    const c = render(
      <GadgetsLanding items={[gadget("a", "wearables"), gadget("b", "cameras")]} />,
    ).container;
    expect(sideButtons(c)).toEqual(["All gadgets2", "AI wearables1", "AI cameras1"]);
    expect(c.querySelectorAll("article")).toHaveLength(2);
    expect(c.textContent).not.toMatch(/\$/); // no invented price
    expect(c.querySelector("article li:nth-child(4)")).toBeNull(); // at most three capabilities
    const cameras = sidebar(c).querySelectorAll("a")[2]!;
    fireEvent.click(cameras);
    expect(cameras.getAttribute("aria-current")).toBe("true");
    expect(cameras.getAttribute("href")).toBe("/gadgets?category=cameras"); // works before the script loads
    expect(titles(c)).toEqual(["Gadget b"]);
    expect(c.querySelector("h2")!.textContent).toBe("AI cameras");
    // the compact menu below lg offers the same choices and shows the current one
    expect(c.querySelector("details summary")!.textContent).toContain("AI cameras");
  });

  it("subcategory chips appear when a category has several, and narrow the results", () => {
    const items = [
      gadget("a", "robots", { subcategory: "Humanoid robots" }),
      gadget("b", "robots", { subcategory: "Quadruped robots" }),
      gadget("c", "robots", { subcategory: "Quadruped robots" }),
    ];
    const c = render(<GadgetsLanding items={items} />).container;
    fireEvent.click(sidebar(c).querySelectorAll("a")[1]!);
    const chips = c.querySelector('[role="group"][aria-label="Subcategories"]')!;
    expect([...chips.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "All3",
      "Humanoid robots1",
      "Quadruped robots2",
    ]);
    fireEvent.click(chips.querySelectorAll("button")[2]!);
    expect(titles(c)).toEqual(["Gadget b", "Gadget c"]);
  });

  it("search, sort and an official link that is not an affiliate link", () => {
    const items = [
      gadget("a", "wearables", { title: "Ring", capabilities: ["Sleep coaching"] }),
      gadget("b", "drones", { title: "Flyer", capabilities: ["Subject tracking"] }),
    ];
    const c = render(<GadgetsLanding items={items} />).container;
    fireEvent.change(c.querySelector("#gadget-sort")!, { target: { value: "name" } });
    expect(titles(c)).toEqual(["Flyer", "Ring"]);
    fireEvent.change(c.querySelector("#gadget-search")!, { target: { value: "tracking" } });
    expect(titles(c)).toEqual(["Flyer"]);
    const official = [...c.querySelectorAll("article a")].find((a) =>
      a.textContent?.includes("Official site"),
    )!;
    expect(official.getAttribute("href")).toBe("https://maker.example/");
    expect(official.getAttribute("rel")).not.toContain("sponsored");
    fireEvent.change(c.querySelector("#gadget-search")!, { target: { value: "zzz" } });
    expect(c.textContent).toContain("No gadgets match");
  });

  it("shows 12 at a time with Load more", () => {
    const items = Array.from({ length: 14 }, (_, i) => gadget(`g${i}`, "wearables"));
    const c = render(<GadgetsLanding items={items} />).container;
    expect(c.querySelectorAll("article")).toHaveLength(12);
    expect(c.textContent).toContain("Showing 12 of 14 gadgets");
    fireEvent.click([...c.querySelectorAll("button")].find((b) => b.textContent === "Load more")!);
    expect(c.querySelectorAll("article")).toHaveLength(14);
  });
});

describe("Learning Hub directory", () => {
  it("an empty hub keeps its format links and says resources are being checked", () => {
    const c = render(<LearnLanding courses={[]} books={[]} tutorials={[]} />).container;
    expect([...c.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(
      expect.arrayContaining(["/learn/courses", "/learn/books", "/learn/tutorials"]),
    );
    expect(c.textContent).toContain("Our first learning resources are being checked");
  });

  it("resource types come from the kind and the stated format", () => {
    expect(formatGroup({ kind: "book", format: "Paperback" })).toBe("Book");
    expect(formatGroup({ kind: "tutorial", format: "Certification" })).toBe("Certification");
    expect(formatGroup({ kind: "tutorial", format: "Hands-on project" })).toBe("Hands-on project");
    expect(formatGroup({ kind: "tutorial", format: "Research paper" })).toBe("Research paper");
    expect(formatGroup({ kind: "tutorial", format: "Documentation" })).toBe("Documentation");
    expect(formatGroup({ kind: "tutorial", format: null })).toBe("Tutorial");
  });

  it("category sidebar, type and level filters, search; recommended first", () => {
    const c = render(
      <LearnLanding
        courses={[
          course("c1", { category: "fundamentals", featured: true }),
          course("c2", { category: "deep-learning", level: "advanced" }),
        ]}
        books={[course("b1", { kind: "book", category: "fundamentals" })]}
        tutorials={[
          tutorial("t1", {
            category: "fundamentals",
            format: "Certification",
            certificate: "Paid",
          }),
        ]}
      />,
    ).container;
    expect(titles(c)[0]).toBe("Course c1"); // featured first
    expect(sideButtons(c)).toEqual(["All resources4", "AI fundamentals3", "Deep learning1"]);
    fireEvent.click(sidebar(c).querySelectorAll("a")[2]!);
    expect(titles(c)).toEqual(["Course c2"]);
    fireEvent.click(sidebar(c).querySelectorAll("a")[0]!);
    const group = (l: string) => c.querySelector(`[role="group"][aria-label="${l}"]`)!;
    fireEvent.click(
      [...group("Resource type").querySelectorAll("button")].find((b) =>
        b.textContent?.startsWith("Certification"),
      )!,
    );
    expect(titles(c)).toEqual(["Tutorial t1"]);
    expect(c.querySelector("article")!.textContent).toContain("Certificate");
    fireEvent.click(group("Resource type").querySelector("button")!);
    fireEvent.click(
      [...group("Level").querySelectorAll("button")].find((b) => b.textContent === "Advanced")!,
    );
    expect(titles(c)).toEqual(["Course c2"]);
    fireEvent.change(c.querySelector("#learn-search")!, { target: { value: "nothing-like-this" } });
    expect(c.textContent).toContain("Nothing matches yet");
  });

  it("a roadmap shows its published steps in order, and only with three or more", () => {
    const map = LEARN_ROADMAPS[0]!;
    const steps = map.steps.slice(0, 3).map((s) => course(s, { category: "fundamentals" }));
    const c = render(<LearnLanding courses={steps} books={[]} tutorials={[]} />).container;
    const card = [...c.querySelectorAll("#roadmaps-h ~ div article")].find((a) =>
      a.textContent?.includes(map.title),
    )!;
    expect([...card.querySelectorAll("ol a")].map((a) => a.getAttribute("href"))).toEqual(
      map.steps.slice(0, 3).map((s) => `/learn/courses/${s}`),
    );
    cleanup();
    const two = render(
      <LearnLanding courses={steps.slice(0, 2)} books={[]} tutorials={[]} />,
    ).container;
    expect(two.querySelector("#roadmaps-h")).toBeNull();
  });
});

describe("Blog and Guest Articles", () => {
  it("blog: no search box or filter chips; featured post then the rest", () => {
    const post = (slug: string): PostCard => ({
      ...base,
      slug,
      title: `Post ${slug}`,
      excerpt: null,
      author: null,
      tags: ["Guides"],
      minutes: 5,
    });
    const c = render(<BlogLanding items={[post("a"), post("b")]} />).container;
    expect(c.querySelector('input, [role="search"], [role="group"]')).toBeNull();
    expect(c.querySelector("h2 a")!.getAttribute("href")).toBe("/blog/a");
    expect(c.textContent).toContain("TryAITools team");
    expect(render(<BlogLanding items={[]} />).container.textContent).toContain("No posts yet");
  });

  it("guest: submit CTA goes to the process, sponsor shown on cards", () => {
    const a: GuestCard = {
      ...base,
      slug: "g",
      title: "Guest",
      excerpt: null,
      topic: null,
      contributor: "Jo",
      sponsor: "Acme",
      sponsorLabel: "Sponsored",
    };
    const c = render(<GuestLanding items={[a]} />).container;
    const submit = [...c.querySelectorAll("a")].find((x) => x.textContent?.includes("Submit"))!;
    expect(submit.getAttribute("href")).toBe("#how-it-works");
    expect(c.querySelector("#how-it-works")).not.toBeNull();
    expect(
      c.querySelector("#how-it-works")!.closest("section")!.querySelectorAll("ol > li"),
    ).toHaveLength(4);
    expect(c.querySelector("article")!.textContent).toContain("Sponsored by Acme");
    expect(render(<GuestLanding items={[]} />).container.textContent).toContain(
      "No guest articles yet",
    );
  });
});

describe("Blog topics", () => {
  const post = (slug: string, tags: string[]): PostCard => ({
    ...base,
    slug,
    title: `Post ${slug}`,
    excerpt: null,
    author: null,
    tags,
    minutes: 5,
  });
  it("two or more tags bring back wrapping topic chips with counts; a topic shows its posts", () => {
    const c = render(
      <BlogLanding
        items={[post("a", ["Guides"]), post("b", ["Comparisons"]), post("c", ["Guides"])]}
      />,
    ).container;
    const group = c.querySelector('[role="group"][aria-label="Blog topics"]')!;
    expect([...group.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "All topics3",
      "Guides2",
      "Comparisons1",
    ]);
    expect(group.className).toContain("flex-wrap");
    fireEvent.click(group.querySelectorAll("button")[1]!);
    const shown = [...c.querySelectorAll("article h3 a, article h2 a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(shown).toEqual(["/blog/a", "/blog/c"]);
    expect(c.textContent).toContain("Articles on Guides");
  });
});

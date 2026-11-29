// AI Books, AI Courses and AI Tutorials with images and YouTube videos (migrations/0017): the image allowlist and the
// security policy, YouTube links, Admin validation, the seed (new rows and rows seeded before 0017), the section
// directories' filters, image fallbacks, and a player that loads only after Play.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LearnCard, LearnDetailMedia, type LearnCardItem } from "@/components/site/LearnCards";
import { LearnSectionDirectory, tutorialItem } from "@/components/site/LearnSections";
import { tutorialCreateSchema } from "@/lib/admin/validation";
import {
  isAllowedLearnImage,
  LEARN_IMAGE_SOURCES,
  youtubeId,
  youtubeThumb,
} from "@/lib/content/learn-media";
import type { TutorialCard } from "@/lib/content/model";
import { createContentReader } from "@/lib/content/reader";
import { CONTENT_SECURITY_POLICY } from "@/lib/security-headers";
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

describe("YouTube links and the image allowlist", () => {
  it("reads the video ID from every YouTube URL shape, and nothing else", () => {
    for (const u of [
      "https://www.youtube.com/watch?v=aircAruvnKk",
      "https://youtube.com/watch?v=aircAruvnKk&t=30s",
      "https://m.youtube.com/watch?v=aircAruvnKk",
      "https://youtu.be/aircAruvnKk?si=x",
      "https://www.youtube.com/embed/aircAruvnKk",
      "https://www.youtube-nocookie.com/embed/aircAruvnKk",
      "https://www.youtube.com/shorts/aircAruvnKk",
    ])
      expect(youtubeId(u), u).toBe("aircAruvnKk");
    for (const u of [
      "https://www.youtube.com/playlist?list=PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ",
      "https://evil.example/watch?v=aircAruvnKk",
      "https://www.youtube.com/watch?v=short",
      "not a url",
      null,
    ])
      expect(youtubeId(u), String(u)).toBeNull();
    expect(youtubeThumb("aircAruvnKk")).toBe("https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg");
  });

  it("allows only https images under the listed sources", () => {
    expect(isAllowedLearnImage("https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg")).toBe(true);
    expect(isAllowedLearnImage("https://covers.openlibrary.org/b/id/8086288-L.jpg")).toBe(true);
    expect(isAllowedLearnImage("https://docs.n8n.io/~gitbook/image?url=x")).toBe(true); // exact path source
    for (const bad of [
      "http://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg",
      "https://i.ytimg.com.evil.example/vi/x.jpg",
      "https://i.ytimg.com/other/x.jpg",
      "https://docs.n8n.io/~gitbook/image/../../x",
      "https://user:pw@i.ytimg.com/vi/x.jpg",
      "https://i.ibb.co/x.jpg",
      "javascript:alert(1)",
      null,
    ])
      expect(isAllowedLearnImage(bad), String(bad)).toBe(false);
  });

  it("the security policy allows those image sources and the YouTube player only, and public/_headers matches", () => {
    const directive = (name: string) =>
      CONTENT_SECURITY_POLICY.split("; ")
        .find((d) => d.startsWith(`${name} `))!
        .split(" ");
    for (const s of LEARN_IMAGE_SOURCES) expect(directive("img-src")).toContain(s);
    expect(directive("frame-src")).toEqual(["frame-src", "https://www.youtube-nocookie.com"]);
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'"); // nobody may frame us
    expect(readFileSync("public/_headers", "utf8")).toContain(
      `Content-Security-Policy: ${CONTENT_SECURITY_POLICY}`,
    );
  });
});

describe("Admin validation", () => {
  const tut = (o: Record<string, unknown>) =>
    tutorialCreateSchema.safeParse({
      client_id: "8f0e2a6c-1b2d-4c3e-9f4a-5b6c7d8e9f0a",
      slug: "a-video",
      title: "A video",
      author_or_provider: null,
      summary: null,
      body_md: "",
      difficulty: "beginner",
      format: "Video",
      duration: null,
      resource_url: "https://www.youtube.com/watch?v=aircAruvnKk",
      is_affiliate: false,
      is_free: true,
      image_id: null,
      topics: [],
      featured: false,
      sort_order: 0,
      indexing: "noindex",
      seo_title: null,
      seo_description: null,
      category: null,
      subcategory: null,
      objectives: [],
      prerequisites: [],
      certificate: null,
      hands_on: null,
      sources: [],
      verified_at: null,
      ...o,
    });

  it("accepts a video whose ID matches its link, and an empty type from the form", () => {
    expect(tut({ content_type: "video", video_id: "aircAruvnKk" }).success).toBe(true);
    const r = tut({ content_type: "", video_id: "", image_url: "" });
    expect(r.success && [r.data.content_type, r.data.video_id, r.data.image_url]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("rejects a mismatched or malformed video ID, a video ID on a non-video, and an unlisted image host", () => {
    expect(tut({ content_type: "video", video_id: "IHZwWFHWa-w" }).success).toBe(false);
    expect(tut({ content_type: "video", video_id: "bad id!" }).success).toBe(false);
    expect(tut({ content_type: "article", video_id: "aircAruvnKk" }).success).toBe(false);
    expect(tut({ content_type: "podcast" }).success).toBe(false);
    expect(tut({ image_url: "https://example.com/cover.jpg" }).success).toBe(false);
  });
});

describe("seed and reader", () => {
  it("every researched entry passes validation; images and video IDs are allowed and consistent", () => {
    const content = loadContent();
    expect(seedSql(content).errors).toEqual([]);
    const all = [...content.courses, ...content.tutorials] as Record<string, unknown>[];
    for (const e of all.filter((x) => x["image_url"]))
      expect(isAllowedLearnImage(e["image_url"]), String(e["slug"])).toBe(true);
    const videos = (content.tutorials as Record<string, unknown>[]).filter((t) => t["video_id"]);
    expect(videos.length).toBeGreaterThanOrEqual(10);
    for (const v of videos) {
      expect(v["content_type"]).toBe("video");
      expect(youtubeId(v["resource_url"] as string)).toBe(v["video_id"]);
      expect(v["sources"]).toContain(v["resource_url"]);
    }
  });

  it("fills the new columns on rows seeded before 0017, but never overwrites a value set in Admin", async () => {
    const content = loadContent();
    const db = createTestDb({ seed: [seedSql(content).sql] });
    const r = createContentReader(db);
    const tuts = (await r.list("tutorials")) as TutorialCard[];
    const v = tuts.find((t) => t.slug === "3blue1brown-what-is-a-neural-network")!;
    expect(v).toMatchObject({ contentType: "video", videoId: "aircAruvnKk", duration: "19 min" });
    expect(v.imageUrl).toBe("https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg");
    // a row from before 0017 has NULLs: the seed fills them; an Admin edit survives a re-seed
    db.raw.exec(
      "UPDATE tutorials SET content_type = NULL, image_url = NULL WHERE slug = 'roadmap-sh-ai-agents'; UPDATE tutorials SET content_type = 'hands-on' WHERE slug = 'openai-agents-sdk-docs';",
    );
    db.raw.exec(seedSql(content).sql);
    const row = (slug: string) =>
      db.raw.prepare("SELECT content_type, image_url FROM tutorials WHERE slug = ?").get(slug);
    expect(row("roadmap-sh-ai-agents")).toEqual({
      content_type: "article",
      image_url: "https://roadmap.sh/og/roadmap/ai-agents",
    });
    expect(row("openai-agents-sdk-docs").content_type).toBe("hands-on");
    // the database refuses a bad type or video ID even without Admin
    expect(() => db.raw.exec("UPDATE tutorials SET content_type = 'podcast'")).toThrow();
    expect(() => db.raw.exec("UPDATE tutorials SET video_id = 'x'")).toThrow();
  });
});

const tutorial = (slug: string, o: Partial<TutorialCard> = {}): TutorialCard => ({
  slug,
  title: `Tutorial ${slug}`,
  image: null,
  publishedAt: "2026-11-28T00:00:00Z",
  updatedAt: "2026-11-28T00:00:00Z",
  author: "Channel",
  summary: "Summary",
  difficulty: "beginner",
  format: "Guide",
  duration: null,
  url: null,
  isAffiliate: false,
  isFree: true,
  topics: [],
  featured: false,
  category: "llms",
  subcategory: null,
  objectives: [],
  prerequisites: [],
  certificate: null,
  handsOn: null,
  sources: [],
  verifiedAt: null,
  imageUrl: null,
  contentType: "article",
  videoId: null,
  ...o,
});

describe("AI Tutorials directory", () => {
  it("filters by tutorial type (no labs chip without labs) and search covers the channel", () => {
    const items = [
      tutorial("v1", { contentType: "video", videoId: "aircAruvnKk", author: "3Blue1Brown" }),
      tutorial("v2", { contentType: "video", videoId: "IHZwWFHWa-w" }),
      tutorial("g1"),
      tutorial("h1", { contentType: "hands-on" }),
    ].map(tutorialItem);
    const c = render(<LearnSectionDirectory kind="tutorial" items={items} />).container;
    const group = c.querySelector('[role="group"][aria-label="Tutorial type"]')!;
    const chips = [...group.querySelectorAll("button")].map((b) => b.textContent);
    expect(chips).toEqual(["All4", "YouTube videos2", "Written guides1", "Hands-on1"]);
    const cards = () => [...c.querySelectorAll("article h3 a")].map((a) => a.getAttribute("href"));
    fireEvent.click([...group.querySelectorAll("button")][1]!);
    expect(cards()).toEqual(["/learn/tutorials/v1", "/learn/tutorials/v2"]);
    // the video card shows YouTube's thumbnail, a play badge and the "Watch" call to action
    const img = c.querySelector("article img")!;
    expect(img.getAttribute("src")).toBe("https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("alt")).toBe("YouTube thumbnail for Tutorial v1");
    expect(c.querySelector("article")!.textContent).toContain("Watch tutorial");
    fireEvent.click([...group.querySelectorAll("button")][0]!);
    fireEvent.change(c.querySelector("#tutorial-search")!, { target: { value: "3blue1brown" } });
    expect(cards()).toEqual(["/learn/tutorials/v1"]);
  });
});

const item = (o: Partial<LearnCardItem>): LearnCardItem => ({
  kind: "book",
  slug: "a-book",
  title: "A Book",
  by: "An Author",
  summary: null,
  level: "all",
  format: null,
  duration: null,
  price: null,
  isFree: false,
  featured: false,
  category: "llms",
  image: null,
  imageUrl: "https://covers.openlibrary.org/b/id/1-L.jpg",
  ...o,
});

describe("images and the player", () => {
  it("a cover that fails to load becomes the designed fallback; no image at all starts as the fallback", () => {
    const c = render(<LearnCard r={item({})} />).container;
    const img = c.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("Cover of A Book by An Author");
    fireEvent.error(img);
    expect(c.querySelector("img")).toBeNull();
    expect(c.textContent).toContain("A Book"); // the fallback cover carries the title
    cleanup();
    const none = render(<LearnCard r={item({ kind: "course", imageUrl: null })} />).container;
    expect(none.querySelector("img")).toBeNull();
    expect(none.querySelector("article h3 a")!.getAttribute("href")).toBe("/learn/courses/a-book");
  });

  it("the YouTube player loads only after Play is pressed", () => {
    const r = item({
      kind: "tutorial",
      contentType: "video",
      videoId: "aircAruvnKk",
      imageUrl: null,
    });
    const c = render(
      <LearnDetailMedia r={r} url="https://www.youtube.com/watch?v=aircAruvnKk" />,
    ).container;
    expect(c.querySelector("iframe")).toBeNull();
    act(() => {
      fireEvent.click(c.querySelector('button[aria-label="Play video: A Book"]')!);
    });
    const frame = c.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toMatch(
      /^https:\/\/www\.youtube-nocookie\.com\/embed\/aircAruvnKk\?autoplay=1/,
    );
    expect(frame.getAttribute("title")).toBe("YouTube video: A Book");
  });
});

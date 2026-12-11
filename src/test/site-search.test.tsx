// The navbar's site-wide search: what it finds and where each result goes (static/search.ts), and the panel itself.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SiteSearch } from "@/components/site/SiteSearch";
import { normalizeToolsQuery } from "@/lib/catalog/views";
import { searchIndexFromDb, searchPage, siteSearch } from "@/static/search";
import { createTestDb } from "./helpers/sqlite-d1";

const find = async (q: string) => {
  const db = createTestDb();
  db.raw.exec(`
    INSERT INTO categories (id, slug, name, subcategories, sort_order, status) VALUES
      ('w', 'ai-writing-tools', 'AI Writing Tools', '["AI Robot Writers"]', 1, 'published');
    INSERT INTO tools (id, slug, name, url, category_id, subcategory, status, sort_order) VALUES
      ('a', 'alpha-robot', 'Alpha Robot', 'https://a.example', 'w', 'AI Robot Writers', 'published', 1),
      ('b', 'robot', 'Robot', 'https://b.example', 'w', 'AI Robot Writers', 'published', 2),
      ('c', 'robot-draft', 'Robot Draft', 'https://c.example', 'w', 'AI Robot Writers', 'draft', 3);
    INSERT INTO agents (id, slug, title, agent_type, category, official_url, status, published_at) VALUES
      ('g1', 'robo', 'Robot Agent', 'dedicated', 'coding', 'https://robo.example', 'published', '2026-01-01'),
      ('g2', 'hidden', 'Robot Hidden', 'dedicated', 'coding', 'https://h.example', 'draft', NULL);
    INSERT INTO courses (id, slug, title, kind, status, published_at) VALUES
      ('c1', 'c1', 'Robot Course', 'course', 'published', '2026-01-01'), ('c2', 'b1', 'Robot Book', 'book', 'published', '2026-01-01');
    INSERT INTO tutorials (id, slug, title, resource_url, status, published_at) VALUES
      ('t1', 't1', 'Robot Tutorial', 'https://t.example', 'published', '2026-01-01');
    INSERT INTO gadgets (id, slug, title, gadget_type, status, published_at) VALUES
      ('d1', 'd1', 'Robot Gadget', 'robots', 'published', '2026-01-01');
    INSERT INTO blog_posts (id, slug, title, status, published_at) VALUES
      ('p1', 'p1', 'Robot Post', 'published', '2026-01-01'), ('p2', 'p2', 'Robot Post Draft', 'draft', NULL);
    INSERT INTO guest_articles (id, slug, title, contributor_name, contributor_email, sponsor_name, payment_status, status, published_at) VALUES
      ('s1', 's1', 'Robot Guest', 'Ann', 'secret@example.test', 'Acme', 'paid', 'published', '2026-01-01');
    INSERT INTO news_sources (id, name, site_url, feed_url) VALUES ('n', 'Wire', 'https://n.example', 'https://n.example/feed');
    INSERT INTO news_articles (id, slug, source_id, source_name, canonical_url, title_key, original_title, title, summary, card_description, category, status, collected_at, published_at) VALUES
      ('n1', 'n1', 'n', 'Wire', 'https://n.example/1', 'k1', 'o', 'Robot News', 's', 'c', 'research', 'published', '2026-01-01', '2026-01-01'),
      ('n2', 'n2', 'n', 'Wire', 'https://n.example/2', 'k2', 'o', 'Robot Pending', 's', 'c', 'research', 'pending', '2026-01-01', NULL);`);
  const index = await searchIndexFromDb(db);
  return siteSearch(index, index.content!, searchPage(index, normalizeToolsQuery({ q }), 48));
};

describe("site-wide search results", () => {
  it("finds every published type at its canonical URL, best title first, and nothing unpublished", async () => {
    const { hits, total } = await find("robot");
    expect(hits.map((h) => [h.type, h.href])).toEqual([
      ["tool", "/ai-writing-tools/robot-writers/robot"], // the exact name before the one listed first
      ["tool", "/ai-writing-tools/robot-writers/alpha-robot"],
      ["category", "/ai-writing-tools/robot-writers"], // "Robot Writers" without its "AI"
      ["agent", "/agents/robo"],
      ["course", "/learn/courses/c1"],
      ["book", "/learn/books/b1"],
      ["tutorial", "/learn/tutorials/t1"],
      ["gadget", "/gadgets/d1"],
      ["guest article", "/guest-articles/s1"],
      ["blog post", "/blog/p1"],
      ["news", "/news/n1"],
    ]);
    expect(total).toBe(2);
    expect(JSON.stringify(hits)).not.toContain("secret@");
  });

  it("finds categories and whole sections by name; an empty query finds nothing", async () => {
    expect((await find("writing")).hits.map((h) => h.href)).toContain("/ai-writing-tools");
    expect((await find("books")).hits.map((h) => h.href)).toEqual(["/learn/books/b1"]);
    for (const q of ["  ", "+-%"]) expect(await find(q)).toEqual({ hits: [], total: 0 });
  });

  it("finds words in any order, word forms, filler words, other spacing, accents and other names", async () => {
    const first = async (q: string) => (await find(q)).hits[0]?.href;
    const alpha = "/ai-writing-tools/robot-writers/alpha-robot";
    for (const q of [
      "Alpha Robot",
      "robot alpha",
      "  alpha   ROBOT ",
      "best alpha tools",
      "alpharobot",
      "Álpha",
    ])
      expect(await first(q), q).toBe(alpha);
    expect(await first("a.example")).toBe(alpha); // its site
    expect(await first("robot writing")).toBe("/ai-writing-tools/robot-writers");
    expect((await find("robot course author")).hits).toEqual([]); // every word must match
  });

  it("a word inside another matches in titles only, and near misses only show when nothing matches", async () => {
    expect((await find("obo")).hits.length).toBeGreaterThan(0);
    expect((await find("riting")).hits.map((h) => h.type)).toEqual(["category"]);
    const typo = await find("alpah robto");
    expect(typo.close).toBe(true);
    expect(typo.hits.map((h) => h.href)).toEqual(["/ai-writing-tools/robot-writers/alpha-robot"]);
    expect((await find("robot")).close).toBeUndefined();
    expect((await find("zzzz")).hits).toEqual([]);
  });
});

describe("site-wide search panel", () => {
  const hit = (title: string) => ({
    type: "tool",
    title,
    href: `#${title}`,
    by: "",
    text: "",
    image: "",
  });
  const answer = (...titles: string[]) =>
    new Response(JSON.stringify({ hits: titles.map(hit), total: titles.length }));
  beforeAll(() => {
    // jsdom has neither modal dialogs nor layout
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    Element.prototype.scrollIntoView = () => {};
  });
  afterEach(() => vi.unstubAllGlobals());
  const openPanel = () => {
    render(<SiteSearch />);
    fireEvent.click(screen.getByRole("button", { name: "Search the site" }));
    return screen.getByRole("combobox");
  };
  const type = (value: string) =>
    fireEvent.change(screen.getByRole("combobox"), { target: { value } });

  it("Ctrl+K or Cmd+K opens it, but not while typing elsewhere; Escape closes it", () => {
    render(
      <>
        <SiteSearch />
        <input aria-label="other" />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("other"), { key: "k", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "k" });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("combobox")).toBeNull();
    for (const key of [{ ctrlKey: true }, { metaKey: true }]) {
      fireEvent.keyDown(document.body, { key: "k", ...key });
      expect(screen.getByRole("combobox")).toHaveFocus();
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.getByRole("button", { name: "Search the site" })).toHaveFocus();
    }
  });

  it("a press outside the panel closes it, a press inside does not", () => {
    openPanel();
    const press = (down: string, up: string) => {
      fireEvent.mouseDown(screen.getByRole(down));
      fireEvent.click(screen.getByRole(up));
    };
    press("combobox", "combobox");
    press("combobox", "dialog"); // text selected by dragging out of the panel
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    press("dialog", "dialog");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("rapid typing asks once, for the last text; arrows wrap and Enter opens the chosen result", async () => {
    const fetch = vi.fn(async () => answer("One", "Two"));
    vi.stubGlobal("fetch", fetch);
    const input = openPanel();
    type("c");
    type("ch");
    type("chat");
    fireEvent.keyDown(input, { key: "Enter" }); // nothing yet: stays
    const options = await screen.findAllByRole("option");
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith("/api/search?scope=site&q=chat", expect.anything());
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const clicked = vi.fn();
    options[1]!.addEventListener("click", clicked);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(clicked).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("an answer to an older query never replaces a newer one", async () => {
    const answers: Record<string, (r: Response) => void> = {};
    vi.stubGlobal(
      "fetch",
      (url: string) => new Promise((done) => (answers[url.split("q=")[1]!] = done)),
    );
    openPanel();
    type("old");
    await waitFor(() => expect(answers["old"]).toBeDefined());
    type("new");
    await waitFor(() => expect(answers["new"]).toBeDefined());
    answers["new"]!(answer("New"));
    await screen.findByText("New");
    answers["old"]!(answer("Old"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Old")).toBeNull();
  });

  it("gives up on an answer that never comes", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", () => new Promise(() => {}));
      openPanel();
      type("slow");
      await act(() => vi.advanceTimersByTimeAsync(10_500));
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("groups the results by type and names the groups", async () => {
    const agent = { ...hit("Bot"), type: "agent", href: "#bot" };
    vi.stubGlobal("fetch", async () => Response.json({ hits: [hit("One"), agent], total: 1 }));
    openPanel();
    type("b");
    const groups = await screen.findAllByRole("group");
    expect(
      groups.map((g) => [g, screen.getByText(g === groups[0] ? "AI Tools" : "AI Agents").id]),
    ).toEqual(groups.map((g) => [g, g.getAttribute("aria-labelledby")]));
    expect(screen.getAllByRole("option").map((o) => o.getAttribute("href"))).toEqual([
      "#One",
      "#bot",
    ]);
  });

  it("says when nothing was found, and offers a retry when the search fails", async () => {
    vi.stubGlobal("fetch", async () => answer());
    openPanel();
    type("zzz");
    expect(await screen.findByText(/No results for/)).toBeInTheDocument();
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    type("down");
    const retry = await screen.findByRole("button", { name: "Try again" });
    vi.stubGlobal("fetch", async () => answer("Back"));
    fireEvent.click(retry);
    expect(await screen.findByText("Back")).toBeInTheDocument();
  });
});

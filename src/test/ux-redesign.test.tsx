// UX redesign (2026-11-27): the category pages' Top picks strip and the AI Agents directory's Editor's picks and
// category chips.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CategoryPicksStrip, PICKS_MARQUEE_MIN } from "@/components/site/CategoryPicksStrip";
import { AgentsDirectory, PICK_SPIN_MS } from "@/components/site/AgentsViews";
import type { PublicTool } from "@/lib/catalog/model";
import type { AgentCard } from "@/lib/content/model";

import { toolPath } from "@/lib/urls";
vi.mock("@/components/site/Layout", () => ({
  Page: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => Promise.resolve() }));
afterEach(cleanup);

const tool = (i: number): PublicTool => ({
  slug: `tool-${i}`,
  name: `Tool ${i}`,
  url: `https://tool${i}.example.com`,
  category: "AI Writing Tools",
  categorySlug: "ai-writing-tools",
  subcategory: "AI Writing Assistants",
});

const pick = (i: number) => ({ ...tool(i), path: toolPath(tool(i)) });

describe("category Top picks strip", () => {
  it("moves with enough picks: each tool once for keyboards and screen readers, linking to its TryAITools page", () => {
    const c = render(
      <CategoryPicksStrip picks={Array.from({ length: 8 }, (_, i) => pick(i))} label="Writing" />,
    ).container;
    expect(c.querySelector(".picks-strip__track")).not.toBeNull();
    const visible = [...c.querySelectorAll("ul:not([aria-hidden]) a")];
    expect(visible).toHaveLength(8);
    expect(visible[0]!.getAttribute("href")).toBe("/ai-writing-tools/writing-assistants/tool-0");
    expect(visible[0]!.textContent).toContain("Tool 0");
    expect(visible[0]!.textContent).toContain("Writing Assistants");
    // the loop's second copy is hidden and not focusable
    const copy = [...c.querySelectorAll('ul[aria-hidden="true"] a')];
    expect(copy).toHaveLength(8);
    expect(copy.every((a) => a.getAttribute("tabindex") === "-1")).toBe(true);
    expect(c.textContent).toContain("Featured tools");
  });

  it("is a static row when there are few picks, and absent with none", () => {
    const few = render(
      <CategoryPicksStrip
        picks={Array.from({ length: PICKS_MARQUEE_MIN - 1 }, (_, i) => pick(i))}
        label="Writing"
      />,
    ).container;
    expect(few.querySelector(".picks-strip__track")).toBeNull();
    expect(few.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(few.querySelectorAll("a[href^='/ai-writing-tools/writing-assistants/']")).toHaveLength(
      PICKS_MARQUEE_MIN - 1,
    );
    cleanup();
    expect(render(<CategoryPicksStrip picks={[]} label="Writing" />).container.innerHTML).toBe("");
  });
});

const agent = (i: number, o: Partial<AgentCard> = {}): AgentCard => ({
  slug: `agent-${i}`,
  title: `Agent ${i}`,
  image: null,
  publishedAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
  vendor: "Vendor",
  agentType: "dedicated",
  category: i % 2 ? "coding" : "research",
  subcategory: null,
  summary: `Summary ${i}`,
  capabilities: [],
  useCases: [],
  audience: [],
  integrations: [],
  platforms: [],
  languages: [],
  pros: [],
  limitations: [],
  pricingModel: "paid",
  price: null,
  hasFreePlan: false,
  isOpenSource: false,
  isNoCode: false,
  license: null,
  url: null,
  docsUrl: null,
  pricingUrl: null,
  repoUrl: null,
  sources: [],
  verifiedAt: null,
  featured: i < 2,
  ...o,
});

describe("AI Agents directory", () => {
  it("labels the picks as a selection and filters the complete list with category chips", () => {
    const items = Array.from({ length: 6 }, (_, i) => agent(i));
    const c = render(<AgentsDirectory items={items} />).container;
    const picks = c.querySelector('[aria-labelledby="featured-h"]')!;
    expect(picks.textContent).toContain("Editor's Picks");
    expect(picks.textContent).toContain("Hand-picked AI agents worth exploring.");
    expect(picks.textContent).toContain("2 of 6 agents");
    expect(c.querySelector("#dir-h")!.textContent).toBe("Explore All AI Agents");
    // the picks carousel: the front agent's details link to its page; arrows and dots turn the ring
    const details = () =>
      [...picks.querySelectorAll("a")].find((x) => x.textContent?.includes("View agent details"))!;
    expect(details().getAttribute("href")).toBe("/agents/agent-0");
    fireEvent.click(picks.querySelector('[aria-label="Next agent"]')!);
    expect(details().getAttribute("href")).toBe("/agents/agent-1");
    fireEvent.click(picks.querySelector('[aria-label="Previous agent"]')!);
    expect(details().getAttribute("href")).toBe("/agents/agent-0");
    fireEvent.keyDown(picks.querySelector('[aria-roledescription="carousel"]')!, {
      key: "ArrowRight",
    });
    expect(picks.querySelector('[aria-label="Show Agent 1"]')!.getAttribute("aria-current")).toBe(
      "true",
    );
    // screen readers get a plain list; the 3D ring is hidden from them and out of the tab order
    expect([...picks.querySelectorAll("ul.sr-only a")].map((x) => x.getAttribute("href"))).toEqual([
      "/agents/agent-0",
      "/agents/agent-1",
    ]);
    expect(
      [...picks.querySelectorAll("[aria-hidden] a")].every(
        (x) => x.getAttribute("tabindex") === "-1",
      ),
    ).toBe(true);
    // the category sidebar (a compact menu below lg offers the same buttons)
    const group = c.querySelector('aside nav[aria-label="Agent categories"]')!;
    const chips = [...group.querySelectorAll("a")];
    expect(chips.map((b) => b.textContent)).toEqual([
      "All agents6",
      "Coding agents3",
      "Research agents3",
    ]);
    expect(chips[0]!.getAttribute("aria-current")).toBe("true");
    const directory = () => c.querySelectorAll("#directory ul.grid > li");
    expect(directory()).toHaveLength(6);
    fireEvent.click(chips[1]!);
    expect(chips[1]!.getAttribute("aria-current")).toBe("true");
    expect(directory()).toHaveLength(3);
  });
});

describe("Editor's picks carousel autoplay", () => {
  const six = () => Array.from({ length: 6 }, (_, i) => agent(i, { featured: true }));
  const setup = () => {
    const c = render(<AgentsDirectory items={six()} />).container;
    const picks = c.querySelector('[aria-labelledby="featured-h"]')!;
    const front = () =>
      [...picks.querySelectorAll("a")]
        .find((x) => x.textContent?.includes("View agent details"))!
        .getAttribute("href");
    const ring = picks.querySelector('[aria-roledescription="carousel"]')!;
    const tick = () => act(() => void vi.advanceTimersByTime(PICK_SPIN_MS));
    const button = (label: string) => picks.querySelector(`[aria-label="${label}"]`)!;
    return { picks, front, ring, tick, button };
  };
  // jsdom has no PointerEvent: React builds pointer enter/leave from pointerover/pointerout and reads pointerType
  const pointer = (el: Element, type: "pointerover" | "pointerout", pointerType: string) =>
    act(() => {
      el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }));
    });
  // :focus-visible decides whether focus came from the keyboard (true) or a mouse click (false)
  const focusFrom = (keyboard: boolean) => {
    const real = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, q: string) {
      return q === ":focus-visible" ? keyboard : real.call(this, q);
    });
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("advances every 3.5 seconds and loops through all six", () => {
    const { front, tick } = setup();
    const seen = [front()];
    for (let i = 0; i < 6; i++) {
      tick();
      seen.push(front());
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 0].map((i) => `/agents/agent-${i}`));
  });

  it("pauses while a mouse is over the ring and resumes when it leaves; touch never pauses it", () => {
    const { front, ring, tick } = setup();
    pointer(ring, "pointerover", "mouse");
    tick();
    tick();
    expect(front()).toBe("/agents/agent-0");
    pointer(ring, "pointerout", "mouse");
    tick();
    expect(front()).toBe("/agents/agent-1");
    pointer(ring, "pointerover", "touch");
    tick();
    expect(front()).toBe("/agents/agent-2");
  });

  it("pauses for keyboard focus inside, resumes when focus leaves, and ignores focus from a mouse click", () => {
    focusFrom(true);
    const { front, ring, tick, button } = setup();
    fireEvent.focus(ring);
    tick();
    expect(front()).toBe("/agents/agent-0");
    fireEvent.blur(ring);
    tick();
    expect(front()).toBe("/agents/agent-1");
    vi.restoreAllMocks();
    focusFrom(false);
    fireEvent.focus(ring);
    tick();
    expect(front()).toBe("/agents/agent-2");
    // focus on the Pause/Play button itself never pauses it
    vi.restoreAllMocks();
    focusFrom(true);
    fireEvent.focus(button("Pause auto-rotation"));
    tick();
    expect(front()).toBe("/agents/agent-3");
  });

  it("keeps turning after arrows, dots, side cards, keys and swipes, 3.5 s after each manual turn", () => {
    const { picks, front, ring, tick, button } = setup();
    const half = () => act(() => void vi.advanceTimersByTime(PICK_SPIN_MS / 2));
    half(); // half-way through the first countdown
    fireEvent.click(button("Next agent"));
    expect(front()).toBe("/agents/agent-1");
    half();
    expect(front()).toBe("/agents/agent-1"); // the countdown restarted at the click
    half();
    expect(front()).toBe("/agents/agent-2");
    fireEvent.click(button("Show Agent 4"));
    tick();
    expect(front()).toBe("/agents/agent-5");
    // a side card turns to the front, then autoplay carries on
    fireEvent.click(ring.querySelector('a[href="/agents/agent-0"]')!);
    expect(front()).toBe("/agents/agent-0");
    tick();
    expect(front()).toBe("/agents/agent-1");
    fireEvent.keyDown(ring, { key: "ArrowLeft" });
    expect(front()).toBe("/agents/agent-0");
    tick();
    expect(front()).toBe("/agents/agent-1");
    // a swipe to the left (jsdom has no PointerEvent, so send mouse events under the pointer names)
    act(() => {
      ring.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 200 }));
      ring.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 100 }));
    });
    expect(front()).toBe("/agents/agent-2");
    tick();
    expect(front()).toBe("/agents/agent-3");
    expect(picks.querySelector('[aria-label="Pause auto-rotation"]')).not.toBeNull();
  });

  it("Pause stops it until Play, even though the click leaves the button focused", () => {
    const { front, tick, button } = setup();
    fireEvent.click(button("Pause auto-rotation"));
    tick();
    tick();
    expect(front()).toBe("/agents/agent-0");
    focusFrom(true);
    fireEvent.focus(button("Start auto-rotation"));
    fireEvent.click(button("Start auto-rotation"));
    tick();
    expect(front()).toBe("/agents/agent-1");
    tick();
    expect(front()).toBe("/agents/agent-2");
  });

  it("resumes after every hover, again and again", () => {
    const { front, ring, tick } = setup();
    for (let i = 0; i < 3; i++) {
      pointer(ring, "pointerover", "mouse");
      tick();
      tick();
      expect(front()).toBe(`/agents/agent-${i}`);
      pointer(ring, "pointerout", "mouse");
      tick();
      expect(front()).toBe(`/agents/agent-${i + 1}`);
    }
  });

  it("does not turn by itself with prefers-reduced-motion", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const { front, tick, button } = setup();
    tick();
    tick();
    expect(front()).toBe("/agents/agent-0");
    expect(button("Start auto-rotation")).not.toBeNull();
  });
});

// AI Agents cards: the official site icon in the logo tile, decorative for screen readers, and the initial whenever
// there is no logo (no URL, a failed load, or the favicon service's 16px generic placeholder).
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AgentCardView } from "@/components/site/AgentsViews";
import type { AgentCard } from "@/lib/content/model";

afterEach(cleanup);

const agent = (o: Partial<AgentCard> = {}): AgentCard =>
  ({
    slug: "devin",
    title: "Devin",
    vendor: "Cognition",
    agentType: "dedicated",
    category: "coding",
    subcategory: null,
    summary: "A coding agent.",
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
    url: "https://devin.ai",
    docsUrl: null,
    pricingUrl: null,
    repoUrl: null,
    sources: [],
    verifiedAt: null,
    featured: false,
    image: null,
    publishedAt: "",
    updatedAt: "",
    ...o,
  }) as AgentCard;
const tile = (c: HTMLElement) => c.querySelector(".tool-card-logo") as HTMLElement;
const card = (a: AgentCard) =>
  render(
    <ul>
      <AgentCardView a={a} />
    </ul>,
  ).container;

describe("agent card logos", () => {
  it("shows the official site icon, sized, lazy and decorative", () => {
    const img = tile(card(agent())).querySelector("img")!;
    expect(img.getAttribute("src")).toBe(
      "https://www.google.com/s2/favicons?domain=devin.ai&sz=64",
    );
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual(["28", "28"]);
    expect(img.className).toContain("object-contain"); // never stretched
    expect(tile(card(agent())).getAttribute("aria-hidden")).toBe("true");
  });

  it("maps a docs host with a generic icon to its vendor's site", () => {
    const img = tile(
      card(agent({ url: "https://openai.github.io/openai-agents-python/" })),
    ).querySelector("img")!;
    expect(img.getAttribute("src")).toContain("domain=openai.com");
  });

  it("uses a self-hosted icon where the favicon service is outdated", () => {
    const img = tile(card(agent({ url: "https://clickai.in/" }))).querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/agent-logo-clickai.png");
  });

  it("falls back to the initial with no URL, on a load error, and for the 16px placeholder", () => {
    expect(tile(card(agent({ url: null }))).textContent).toBe("D");

    const failed = card(agent());
    fireEvent.error(tile(failed).querySelector("img")!);
    expect(tile(failed).querySelector("img")).toBeNull();
    expect(tile(failed).textContent).toBe("D");

    const generic = card(agent({ slug: "x", title: "Xylo" }));
    const img = tile(generic).querySelector("img")!;
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "naturalWidth", { value: 16 });
    fireEvent.load(img);
    expect(tile(generic).textContent).toBe("X");
  });
});

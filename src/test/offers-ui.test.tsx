/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed API fixtures */
// Public offer cards (copy code, accessibility, client-side expiry, empty data) and the Admin offer editor
// (preview before publishing, save draft, explicit publish with confirmation, tool-editor section).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolOffers } from "@/components/site/ToolOffers";
import { OfferEditor, ToolOffersPanel } from "@/components/admin/OffersView";
import { ToastProvider } from "@/components/admin/ui";
import type { PublicOffer } from "@/lib/offers/model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const offer = (o: Partial<PublicOffer> = {}): PublicOffer => ({
  id: "o1",
  kind: "offer",
  title: "Alpha referral",
  description: null,
  bannerText: null,
  imageUrl: null,
  campaignType: null,
  types: ["referral", "percent"],
  code: "ALPHA20",
  percentOff: 20,
  maxDiscount: null,
  minPurchase: null,
  amountOff: null,
  currency: null,
  bonusAmount: null,
  bonusUnit: null,
  eligiblePlans: null,
  eligibility: null,
  instructions: "Enter the code at checkout.",
  url: "https://alpha.example.com/signup",
  ctaLabel: null,
  startsAt: null,
  expiresAt: null,
  ...o,
});

describe("public offer cards", () => {
  it("shows the badge, the actual benefit, the code, the CTA and instructions; no invented or 'verified' text", () => {
    render(<ToolOffers offers={[offer()]} name="Alpha" />);
    expect(screen.getByText("Referral code")).toBeTruthy();
    expect(screen.getByText("Percentage discount")).toBeTruthy();
    expect(screen.getByText("20% off")).toBeTruthy();
    expect(screen.getByText("ALPHA20")).toBeTruthy();
    expect(screen.getByText("Enter the code at checkout.")).toBeTruthy();
    const cta = screen.getByRole("link", { name: /Claim on Alpha/ });
    expect(cta.getAttribute("href")).toBe("https://alpha.example.com/signup");
    expect(cta.getAttribute("rel")).toContain("sponsored");
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(document.body.textContent).not.toMatch(/verified|ends/i); // no expiry set: no expiry text
  });

  it("each benefit type and combinations; amounts always with their currency; bonus credits", () => {
    render(
      <ToolOffers
        offers={[
          offer({ id: "a", types: ["fixed"], code: null, amountOff: 15, currency: "INR" }),
          offer({
            id: "b",
            types: ["bonus"],
            code: null,
            bonusAmount: "500",
            bonusUnit: "credits",
            url: null,
            instructions: null,
          }),
          offer({
            id: "c",
            types: ["percent", "bonus"],
            code: "COMBO1",
            percentOff: 10,
            maxDiscount: 50,
            currency: "EUR",
            bonusAmount: "1 month",
            bonusUnit: "of Pro",
          }),
        ]}
        name="Alpha"
      />,
    );
    expect(screen.getByText("15 INR off")).toBeTruthy();
    expect(screen.getByText("500 credits")).toBeTruthy();
    expect(screen.getByText("10% off (up to 50 EUR)")).toBeTruthy();
    expect(screen.getByText("1 month of Pro")).toBeTruthy();
  });

  it("Copy Code: a real button (keyboard), copies the exact code and announces it", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<ToolOffers offers={[offer()]} name="Alpha" />);
    const btn = screen.getByRole("button", { name: "Copy code ALPHA20 for Alpha referral" });
    expect(btn.tagName).toBe("BUTTON");
    btn.focus();
    expect(document.activeElement).toBe(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ALPHA20"));
    await screen.findByText("Copied!");
    expect(screen.getByRole("status").textContent).toBe("Code ALPHA20 copied to clipboard");
  });

  it("without clipboard access the code is selected and the visitor is told to press Ctrl+C", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: () => Promise.reject(new Error("denied")) },
    });
    render(<ToolOffers offers={[offer()]} name="Alpha" />);
    fireEvent.click(screen.getByRole("button", { name: /Copy code/ }));
    await screen.findByText("Press Ctrl+C");
    expect(window.getSelection()?.toString()).toBe("ALPHA20");
  });

  it("a campaign banner: type badge, banner text, code, expiry in UTC", () => {
    render(
      <ToolOffers
        offers={[
          offer({
            id: "c",
            kind: "campaign",
            title: "Black Friday",
            campaignType: "black_friday",
            bannerText: "Half price on annual plans",
            types: ["percent"],
            percentOff: 50,
            code: "BF2026",
            expiresAt: "2099-12-01T23:59:00.000Z",
            ctaLabel: "Shop the sale",
          }),
        ]}
        name="Alpha"
      />,
    );
    expect(screen.getByText("Black Friday / Cyber Monday")).toBeTruthy();
    expect(screen.getByText("Half price on annual plans")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Shop the sale/ })).toBeTruthy();
    expect(screen.getByText("1 Dec 2099, 23:59 UTC")).toBeTruthy();
  });

  it("an offer that expired after the static page was built disappears in the browser", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T00:00:00.000Z"));
    const html = renderToString(
      <ToolOffers offers={[offer({ expiresAt: "2026-12-01T00:00:00.000Z" })]} name="Alpha" />,
    );
    expect(html).toContain("ALPHA20"); // what an old static file holds
    const { container } = render(
      <ToolOffers offers={[offer({ expiresAt: "2026-12-01T00:00:00.000Z" })]} name="Alpha" />,
    );
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });

  it("public pages hide scheduled and expired offers in the browser; the Admin preview shows them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T00:00:00.000Z"));
    const offers = [
      offer({ id: "s", code: "SOON11", startsAt: "2026-12-10T00:00:00.000Z" }),
      offer({ id: "e", code: "GONE22", expiresAt: "2026-12-01T00:00:00.000Z" }),
      offer({ id: "l", code: "LIVE33" }),
    ];
    const pubView = render(<ToolOffers offers={offers} name="Alpha" />);
    await waitFor(() => expect(pubView.container.textContent).not.toContain("SOON11"));
    expect(pubView.container.textContent).not.toContain("GONE22");
    expect(pubView.container.textContent).toContain("LIVE33");
    pubView.unmount();
    const adminView = render(<ToolOffers offers={offers} name="Alpha" preview />);
    await act(async () => {}); // after mount: the preview must not filter by date
    for (const code of ["SOON11", "GONE22", "LIVE33"])
      expect(adminView.container.textContent).toContain(code);
  });

  it("no offers: nothing at all is rendered (no empty card, no heading)", () => {
    expect(renderToString(<ToolOffers offers={[]} name="Alpha" />)).toBe("");
  });

  it("responsive: several offers use two columns from lg, one below; the code wraps instead of overflowing", () => {
    const { container } = render(
      <ToolOffers offers={[offer(), offer({ id: "o2", code: "SECOND2" })]} name="Alpha" />,
    );
    const grid = container.querySelector("#offers > div.grid")!;
    expect(grid.className).toContain("lg:grid-cols-2");
    expect(container.querySelector("code")!.className).toContain("break-all");
    expect(screen.getAllByRole("button", { name: /Copy code/ })).toHaveLength(2);
  });
});

// ------------------------------------------------------------------ Admin
function mockAdmin(routes: Record<string, any>) {
  const calls: { method: string; url: string; body: any }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = (init.method ?? "GET").toUpperCase();
      calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : null });
      const key = Object.keys(routes).find((k) => `${method} ${url}`.includes(k));
      const body = key ? routes[key] : {};
      return new Response(JSON.stringify(typeof body === "function" ? body() : body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}
const targets = {
  tools: [],
  selected: [],
  categories: [{ id: "cat-a", slug: "cat-a", name: "Category A", status: "published" }],
};

describe("admin offer editor", () => {
  it("shows a live preview before saving, saves a draft, and publishes only after confirmation", async () => {
    const calls = mockAdmin({
      "offers/targets": targets,
      "POST /api/admin/offers": { id: "00000000-0000-4000-8000-000000000001", updated_at: "x" },
      "GET /api/admin/offers/0000": {
        offer: {
          id: "00000000-0000-4000-8000-000000000001",
          kind: "offer",
          title: "Alpha referral",
          status: "draft",
          display_status: "draft",
          origin: "manual",
          updated_at: "2026-10-26T10:00:01.000Z",
          unpublished_changes: false,
          data: {
            ...offer(),
            sourceUrl: null,
            priority: 0,
            targets: [{ scope: "tool", id: "t1" }],
          },
          published: null,
          preview: offer(),
          reach: { all: false, count: 1, tools: [{ slug: "alpha", name: "Alpha" }] },
          shown_on: null,
          publish_problems: {},
          history: [],
        },
      },
    });
    render(
      <ToastProvider>
        <OfferEditor
          initialTargets={[{ scope: "tool", id: "t1" }]}
          embedded={{ toolName: "Alpha", onClose: () => {} }}
        />
      </ToastProvider>,
    );
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Alpha referral" } });
    fireEvent.click(screen.getByLabelText("Referral code", { selector: "input" }));
    fireEvent.change(screen.getByLabelText(/^Code/), { target: { value: "ALPHA20" } });
    // preview updates from the form, before anything is saved
    expect(screen.getAllByText("ALPHA20").length).toBeGreaterThan(0);
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toContain("/api/admin/offers");
    expect(post.body.data).toMatchObject({
      title: "Alpha referral",
      code: "ALPHA20",
      types: ["referral"],
      targets: [{ scope: "tool", id: "t1" }],
    });
    // after saving: Publish asks for confirmation before calling the API
    const publish = await screen.findByRole("button", { name: "Publish" });
    fireEvent.click(publish);
    expect(await screen.findByText("Publish this offer?")).toBeTruthy();
    expect(calls.some((c) => c.url.includes("/action"))).toBe(false);
  });

  it("the editor preview keeps showing a scheduled or expired offer and says visitors do not see it now", async () => {
    mockAdmin({ "offers/targets": targets });
    render(
      <ToastProvider>
        <OfferEditor
          initialTargets={[{ scope: "tool", id: "t1" }]}
          embedded={{ toolName: "Alpha", onClose: () => {} }}
        />
      </ToastProvider>,
    );
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Later deal" } });
    fireEvent.click(screen.getByLabelText("Referral code", { selector: "input" }));
    fireEvent.change(screen.getByLabelText(/^Code/), { target: { value: "LATER44" } });
    fireEvent.change(screen.getByLabelText(/^Start/), { target: { value: "2099-01-01T09:00" } });
    await act(async () => {});
    expect(screen.getAllByText("LATER44").length).toBeGreaterThan(0);
    expect(screen.getByRole("note").textContent).toBe(
      "Scheduled: visitors see this from 1 Jan 2099, 09:00 UTC.",
    );
    fireEvent.change(screen.getByLabelText(/^Start/), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/^Expiry/), { target: { value: "2001-01-01T00:00" } });
    await act(async () => {});
    expect(screen.getAllByText("LATER44").length).toBeGreaterThan(0);
    expect(screen.getByRole("note").textContent).toMatch(/^Expired: visitors no longer see this/);
  });

  it("the standalone editor preview names the tool when the offer targets exactly one", async () => {
    mockAdmin({
      "offers/targets": targets,
      "GET /api/admin/offers/0000": {
        offer: {
          id: "00000000-0000-4000-8000-000000000001",
          kind: "offer",
          title: "Alpha referral",
          status: "draft",
          display_status: "draft",
          origin: "manual",
          updated_at: "2026-10-26T10:00:01.000Z",
          unpublished_changes: false,
          data: {
            ...offer(),
            sourceUrl: null,
            priority: 0,
            targets: [{ scope: "tool", id: "t1" }],
          },
          published: null,
          preview: offer(),
          reach: { all: false, count: 1, tools: [{ slug: "alpha", name: "Alpha" }] },
          shown_on: null,
          publish_problems: {},
          history: [],
        },
      },
    });
    render(
      <ToastProvider>
        <OfferEditor id="00000000-0000-4000-8000-000000000001" nav={() => {}} />
      </ToastProvider>,
    );
    expect(await screen.findByRole("link", { name: /Claim on Alpha/ })).toBeTruthy();
  });

  it("tool editor section: lists this tool's offers with their status, or says there are none", async () => {
    mockAdmin({
      "GET /api/admin/offers?tool=alpha": { items: [], total: 0, page: 1, pages: 1, counts: {} },
    });
    render(
      <ToastProvider>
        <ToolOffersPanel tool={{ id: "t1", slug: "alpha", name: "Alpha" }} />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: "Referral & Offers" })).toBeTruthy();
    expect(await screen.findByText(/No offers for this tool/)).toBeTruthy();
  });
});

// Referral codes, promotional offers and campaign banners: the shape of an offer and every rule about which offer a
// tool page shows. Pure functions, NO runtime imports: the pre-render (plain Node) and the static gate import this file.
//
// Lifecycle (stored `status`): draft -> (publish) published -> (unpublish) draft | (disable) disabled. Discovery creates
// pending_review rows; the owner approves (-> draft) or publishes. What visitors see is derived from the PUBLISHED copy and
// the clock: Scheduled (before starts_at), Active, Expired (at/after expires_at). Nothing time-based is ever written back.

export const OFFER_TYPES = ["referral", "percent", "fixed", "bonus"] as const;
export type OfferType = (typeof OFFER_TYPES)[number];
export const OFFER_TYPE_LABELS: Record<OfferType, string> = {
  referral: "Referral code",
  percent: "Percentage discount",
  fixed: "Fixed-amount discount",
  bonus: "Bonus credits / benefits",
};
export const CAMPAIGN_TYPES = ["black_friday", "seasonal", "vendor", "launch", "other"] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];
export const CAMPAIGN_TYPE_LABELS: Record<CampaignType, string> = {
  black_friday: "Black Friday / Cyber Monday",
  seasonal: "Seasonal",
  vendor: "Vendor campaign",
  launch: "Launch offer",
  other: "Other",
};
export const OFFER_STATUSES = ["draft", "pending_review", "published", "disabled"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];
/** What the Admin shows: the stored status, with "published" split by the clock. */
export type DisplayStatus =
  "draft" | "pending_review" | "disabled" | "scheduled" | "active" | "expired";

export type OfferTarget =
  | { scope: "tool"; id: string }
  | { scope: "category"; id: string }
  | { scope: "vendor"; domain: string }
  | { scope: "all" };

/** Everything the owner edits. Every field but title, types and targets is optional (null = not set, never guessed). */
export type OfferData = {
  title: string;
  description: string | null;
  /** Campaigns: the short line in the banner. */
  bannerText: string | null;
  imageUrl: string | null;
  campaignType: CampaignType | null;
  types: OfferType[];
  code: string | null;
  percentOff: number | null;
  maxDiscount: number | null;
  minPurchase: number | null;
  amountOff: number | null;
  /** ISO 4217 code for amountOff / maxDiscount / minPurchase. Required with any amount; never defaulted. */
  currency: string | null;
  bonusAmount: string | null;
  bonusUnit: string | null;
  eligiblePlans: string | null;
  eligibility: string | null;
  instructions: string | null;
  /** Landing / destination URL of the CTA. */
  url: string | null;
  ctaLabel: string | null;
  /** Where the owner verified the offer (Admin only, never public). */
  sourceUrl: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  priority: number;
  targets: OfferTarget[];
};

/** What a tool page receives: the published copy without Admin-only fields (source, targets, priority). */
export type PublicOffer = Omit<OfferData, "sourceUrl" | "targets" | "priority"> & {
  id: string;
  kind: "offer" | "campaign";
};

/** A published offer as stored (published copy), for selection. */
export type LiveOffer = {
  id: string;
  kind: "offer" | "campaign";
  publishedAt: string;
  data: OfferData;
};
export type ToolRef = { id: string; slug?: string; categoryIds: string[]; url: string };

/** SQL for the published offers that can still be shown at ? (now). Uses idx_offers_public. */
export const LIVE_OFFERS_SQL =
  "SELECT id, kind, published, published_at FROM offers WHERE status = 'published' AND (live_expires_at IS NULL OR live_expires_at > ?)";
/** A published row from LIVE_OFFERS_SQL, or null when its JSON is unusable (never shown). */
export function parseLiveOffer(row: Record<string, unknown>): LiveOffer | null {
  try {
    const data = JSON.parse(String(row["published"])) as OfferData;
    if (!data || typeof data.title !== "string" || !Array.isArray(data.targets)) return null;
    if (!Array.isArray(data.types)) return null;
    return {
      id: String(row["id"]),
      kind: row["kind"] === "campaign" ? "campaign" : "offer",
      publishedAt: String(row["published_at"] ?? ""),
      data: { ...data, priority: Number(data.priority) || 0 },
    };
  } catch {
    return null;
  }
}
/** A database from before migration 0020 has no offers table: offers are simply none there. */
export const noOffersTable = (e: unknown) =>
  /no such table:? offers/i.test(e instanceof Error ? e.message : String(e));

/** Display limits per tool page, so banners never pile up. */
export const MAX_CAMPAIGNS_PER_PAGE = 1;
export const MAX_OFFERS_PER_PAGE = 3;

/** The vendor of a tool: its official URL's host without "www.". */
export function vendorOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function targetsTool(targets: OfferTarget[], tool: ToolRef): boolean {
  const vendor = vendorOf(tool.url);
  return targets.some((t) =>
    t.scope === "all"
      ? true
      : t.scope === "tool"
        ? t.id === tool.id
        : t.scope === "category"
          ? tool.categoryIds.includes(t.id)
          : !!vendor && (vendor === t.domain || vendor.endsWith(`.${t.domain}`)),
  );
}

/** Live at `now` (ISO): started (or no start) and not yet expired (or no expiry). */
export const isLive = (d: Pick<OfferData, "startsAt" | "expiresAt">, now: string) =>
  (!d.startsAt || d.startsAt <= now) && (!d.expiresAt || d.expiresAt > now);

export function displayStatus(
  status: OfferStatus,
  published: Pick<OfferData, "startsAt" | "expiresAt"> | null,
  now: string,
): DisplayStatus {
  if (status !== "published" || !published) return status === "published" ? "draft" : status;
  if (published.startsAt && published.startsAt > now) return "scheduled";
  if (published.expiresAt && published.expiresAt <= now) return "expired";
  return "active";
}

export function toPublicOffer(o: LiveOffer): PublicOffer {
  const { sourceUrl: _s, targets: _t, priority: _p, ...rest } = o.data;
  return { id: o.id, kind: o.kind, ...rest };
}

/**
 * The offers a tool page shows at `now`: live, targeting this tool, highest priority first (then most recently published),
 * the same code/link only once, at most MAX_CAMPAIGNS_PER_PAGE campaigns and MAX_OFFERS_PER_PAGE offers. Campaigns first.
 */
export function offersForTool(offers: LiveOffer[], tool: ToolRef, now: string): PublicOffer[] {
  const ranked = offers
    .filter((o) => isLive(o.data, now) && targetsTool(o.data.targets, tool))
    .sort(
      (a, b) =>
        b.data.priority - a.data.priority ||
        b.publishedAt.localeCompare(a.publishedAt) ||
        a.id.localeCompare(b.id),
    );
  const seen = new Set<string>();
  const pick = (kind: LiveOffer["kind"], max: number) =>
    ranked
      .filter((o) => o.kind === kind)
      .filter((o) => {
        const key = (o.data.code ?? o.data.url ?? o.id).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, max);
  return [...pick("campaign", MAX_CAMPAIGNS_PER_PAGE), ...pick("offer", MAX_OFFERS_PER_PAGE)].map(
    toPublicOffer,
  );
}

/**
 * For the static build: per tool slug ("*" = every tool page), the earliest moment after `now` at which a published offer
 * on it STARTS. The gate serves the pre-built page until then and renders it fresh afterwards (offers not yet started are
 * NOT in the HTML, so their codes are never exposed early). Expiry is deliberately not scheduled: the card hides itself in
 * the browser once it has expired (ToolOffers) and the next build drops it, so an expiring offer never turns a static
 * page into a live D1 render for every visitor.
 */
export function offerChangeTimes(
  offers: LiveOffer[],
  tools: (ToolRef & { slug: string })[],
  now: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (key: string, at: string) => {
    if (!out[key] || at < out[key]) out[key] = at;
  };
  for (const o of offers) {
    const d = o.data;
    const at = d.startsAt;
    if (!at || at <= now) continue;
    if (d.targets.some((t) => t.scope === "all")) {
      add("*", at);
      continue;
    }
    for (const t of tools) if (targetsTool(d.targets, t)) add(t.slug, at);
  }
  return out;
}

/** Gate side of offerChangeTimes. */
export const offerChangeDue = (
  times: Record<string, string> | undefined,
  slug: string,
  now: string,
) => !!times && ((!!times["*"] && times["*"] <= now) || (!!times[slug] && times[slug] <= now));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "31 Dec 2026, 23:59 UTC": the same text on the server and in every browser (no locale, no local time zone). */
export function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

const num = (n: number) => String(Math.round(n * 100) / 100);
/** The actual benefit in plain words, only from recorded values. Amounts always carry their currency code. */
export function benefitLines(o: Pick<OfferData, OfferBenefitKeys>): string[] {
  const out: string[] = [];
  const money = (n: number | null) => (n !== null && o.currency ? `${num(n)} ${o.currency}` : null);
  if (o.types.includes("percent") && o.percentOff !== null) {
    const cap = money(o.maxDiscount);
    out.push(`${num(o.percentOff)}% off${cap ? ` (up to ${cap})` : ""}`);
  }
  if (o.types.includes("fixed") && money(o.amountOff)) out.push(`${money(o.amountOff)} off`);
  if (o.types.includes("bonus") && o.bonusAmount && o.bonusUnit)
    out.push(`${o.bonusAmount} ${o.bonusUnit}`);
  const min = money(o.minPurchase);
  if (min && (o.types.includes("percent") || o.types.includes("fixed")))
    out.push(`Minimum purchase ${min}`);
  return out;
}
type OfferBenefitKeys =
  | "types"
  | "percentOff"
  | "maxDiscount"
  | "minPurchase"
  | "amountOff"
  | "currency"
  | "bonusAmount"
  | "bonusUnit";

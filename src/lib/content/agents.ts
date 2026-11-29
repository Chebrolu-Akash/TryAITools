// AI Agents directory: search, filters, sort and the curated collections. Pure functions over the published entries
// (at most LIST_LIMIT rows, all sent with the page), so the directory filters in the browser without any further reads.
import { AGENT_CATEGORIES, AGENT_PRICING, AGENT_TYPES, type AgentCard } from "./model";

export const AGENT_SORTS = {
  recommended: "Recommended",
  az: "A–Z",
  updated: "Recently verified",
  free: "Free first",
} as const;
export type AgentSort = keyof typeof AGENT_SORTS;

export type AgentFilters = {
  q: string;
  category: string;
  subcategory: string;
  type: string;
  pricing: string;
  openSource: boolean;
  noCode: boolean;
  freePlan: boolean;
  sort: AgentSort;
};
export const NO_FILTERS: AgentFilters = {
  q: "",
  category: "",
  subcategory: "",
  type: "",
  pricing: "",
  openSource: false,
  noCode: false,
  freePlan: false,
  sort: "recommended",
};
export const hasFilters = (f: AgentFilters) =>
  (Object.keys(NO_FILTERS) as (keyof AgentFilters)[]).some(
    (k) => k !== "sort" && f[k] !== NO_FILTERS[k],
  );

/** A free plan exists: the pricing page shows one, or the product is free / open source. */
export const isFreeToStart = (a: AgentCard) =>
  a.hasFreePlan || a.pricingModel === "free" || a.pricingModel === "open-source";

const haystack = (a: AgentCard) =>
  [
    a.title,
    a.vendor,
    a.summary,
    a.subcategory,
    AGENT_CATEGORIES[a.category],
    ...a.capabilities,
    ...a.useCases,
    ...a.integrations,
    ...a.platforms,
    ...a.languages,
  ]
    .filter(Boolean)
    .join(" \n ")
    .toLowerCase();

export function filterAgents(items: AgentCard[], f: AgentFilters): AgentCard[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = items.filter(
    (a) =>
      (!f.category || a.category === f.category) &&
      (!f.subcategory || a.subcategory === f.subcategory) &&
      (!f.type || a.agentType === f.type) &&
      (!f.pricing || a.pricingModel === f.pricing) &&
      (!f.openSource || a.isOpenSource) &&
      (!f.noCode || a.isNoCode) &&
      (!f.freePlan || isFreeToStart(a)) &&
      (words.length === 0 || words.every((w) => haystack(a).includes(w))),
  );
  const az = (x: AgentCard, y: AgentCard) => x.title.localeCompare(y.title);
  switch (f.sort) {
    case "az":
      return out.sort(az);
    case "updated":
      return out.sort(
        (x, y) =>
          (y.verifiedAt ?? "").localeCompare(x.verifiedAt ?? "") ||
          y.updatedAt.localeCompare(x.updatedAt) ||
          az(x, y),
      );
    case "free":
      return out.sort((x, y) => Number(isFreeToStart(y)) - Number(isFreeToStart(x)) || az(x, y));
    default:
      return out; // the server's order: featured, then the editor's sort order, then name
  }
}

/** Distinct subcategories of a category, A–Z. */
export const subcategoriesOf = (items: AgentCard[], category: string) =>
  [
    ...new Set(
      items
        .filter((a) => a.category === category && a.subcategory)
        .map((a) => a.subcategory as string),
    ),
  ].sort();

/**
 * Curated collections: each is a stated rule over the recorded facts, never a ranking. `filters` is what the directory
 * applies when the collection is opened.
 */
export const AGENT_COLLECTIONS: {
  id: string;
  title: string;
  rule: string;
  filters: Partial<AgentFilters>;
}[] = [
  {
    id: "coding",
    title: "AI coding agents",
    rule: "Agents built to write, test and change code in a repository, as described by their vendors.",
    filters: { category: "coding" },
  },
  {
    id: "open-source-frameworks",
    title: "Open-source agent frameworks",
    rule: "Developer frameworks whose official repository states an open-source license.",
    filters: { type: "framework", openSource: true },
  },
  {
    id: "no-code",
    title: "Build agents without code",
    rule: "Products whose official pages describe a visual builder for people who do not write code.",
    filters: { noCode: true },
  },
  {
    id: "free-to-start",
    title: "Agents you can start free",
    rule: "The official pricing page shows a free plan, or the product is free and open source.",
    filters: { freePlan: true },
  },
  {
    id: "support",
    title: "Customer support agents",
    rule: "Agents that answer and resolve customer requests inside a help desk.",
    filters: { category: "support" },
  },
];

/** The filters in a URL query (?q=&category=&type=&pricing=&open-source=1&no-code=1&free=1&sort=). */
export function filtersFromQuery(search: string): AgentFilters {
  const p = new URLSearchParams(search);
  const v = (k: string, max = 80) => (p.get(k) ?? "").slice(0, max);
  // unknown values are dropped: a hand-edited link must not filter to nothing while the menus show "All"
  const known = (k: string, keys: object) => (Object.hasOwn(keys, v(k)) ? v(k) : "");
  const sort = v("sort");
  const category = known("category", AGENT_CATEGORIES);
  return {
    q: v("q", 100),
    category,
    subcategory: category ? v("subcategory") : "",
    type: known("type", AGENT_TYPES),
    pricing: known("pricing", AGENT_PRICING),
    openSource: p.get("open-source") === "1",
    noCode: p.get("no-code") === "1",
    freePlan: p.get("free") === "1",
    sort: Object.hasOwn(AGENT_SORTS, sort) ? (sort as AgentSort) : "recommended",
  };
}
export function queryFromFilters(f: AgentFilters): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  for (const k of ["category", "subcategory", "type", "pricing"] as const) if (f[k]) p.set(k, f[k]);
  if (f.openSource) p.set("open-source", "1");
  if (f.noCode) p.set("no-code", "1");
  if (f.freePlan) p.set("free", "1");
  if (f.sort !== "recommended") p.set("sort", f.sort);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/**
 * The panel filters that are on, each with what removing it changes. The search text is not listed: its box is always
 * visible. Removing the category also removes its subcategory.
 */
export function activeFilterChips(
  f: AgentFilters,
): { key: string; label: string; clear: Partial<AgentFilters> }[] {
  const out: { key: string; label: string; clear: Partial<AgentFilters> }[] = [];
  if (f.category)
    out.push({
      key: "category",
      label: `Category: ${AGENT_CATEGORIES[f.category as keyof typeof AGENT_CATEGORIES] ?? f.category}`,
      clear: { category: "", subcategory: "" },
    });
  if (f.subcategory)
    out.push({ key: "subcategory", label: f.subcategory, clear: { subcategory: "" } });
  if (f.type)
    out.push({
      key: "type",
      label: `Type: ${AGENT_TYPES[f.type as keyof typeof AGENT_TYPES] ?? f.type}`,
      clear: { type: "" },
    });
  if (f.pricing)
    out.push({
      key: "pricing",
      label: `Pricing: ${AGENT_PRICING[f.pricing as keyof typeof AGENT_PRICING] ?? f.pricing}`,
      clear: { pricing: "" },
    });
  if (f.openSource)
    out.push({ key: "open-source", label: "Open source", clear: { openSource: false } });
  if (f.noCode) out.push({ key: "no-code", label: "No-code", clear: { noCode: false } });
  if (f.freePlan) out.push({ key: "free", label: "Free to start", clear: { freePlan: false } });
  return out;
}

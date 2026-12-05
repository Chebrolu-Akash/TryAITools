// AI Gadgets (/gadgets) and the AI Learning Hub (/learn) as directories with the AI Tools navigation:
//   category sidebar (lg+, a compact menu below) -> subcategory chips -> search / filters / sort -> cards -> Load more.
// Everything shown comes from the published rows the routes load; filters run in the browser and live in the URL.
import {
  ArrowRight,
  Bot,
  Brain,
  Briefcase,
  Code2,
  Cpu,
  Database,
  Eye,
  Film,
  GraduationCap,
  Image as ImageIcon,
  Languages,
  Layers,
  LayoutGrid,
  Lightbulb,
  Map as MapIcon,
  MessageSquareText,
  Microscope,
  Search,
  ShieldCheck,
  Sparkles,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  DirectorySearch,
  LoadMore,
  SortSelect,
  useLoadMore,
  useUrlFilters,
} from "@/components/site/DirectoryKit";
import { DirectoryNavMobile, DirectorySidebar, type NavItem } from "@/components/site/DirectoryNav";
import { GADGET_GROUPS, GADGET_TYPE_INFO, GadgetCardItem } from "@/components/site/GadgetCards";
import { LearnCard } from "@/components/site/LearnCards";
import {
  Band,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD,
  ChipGroup,
  EmptyState,
  LandingHero,
} from "@/components/site/LandingViews";
import { Page } from "@/components/site/Layout";
import { bestFirst } from "@/components/site/SearchSuggest";
import {
  GADGET_AVAILABILITY,
  GADGET_TYPES,
  LEARN_CATEGORIES,
  LEARN_PATH,
  learnPathOf,
  LEVELS,
  type CourseCard,
  type GadgetCard,
  type LearnKind,
  type PublicImage,
  type TutorialCard,
} from "@/lib/content/model";
import type { TutorialType } from "@/lib/content/learn-media";

export const PAGE = 12;
export const featuredFirst = <T extends { featured: boolean }>(xs: T[]) => [
  ...xs.filter((x) => x.featured),
  ...xs.filter((x) => !x.featured),
];
const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
export const icon = (Icon: LucideIcon) => <Icon aria-hidden className="h-4 w-4 opacity-80" />;

/** Subcategories present among `rows`, alphabetically, with counts. */
export function subcategoriesOf<T extends { subcategory: string | null }>(rows: T[]) {
  const m = new Map<string, number>();
  for (const r of rows) if (r.subcategory) m.set(r.subcategory, (m.get(r.subcategory) ?? 0) + 1);
  return [...m.entries()].sort(([a], [b]) => byText(a, b));
}

/** Sidebar + main column: the same frame as /tools and the category pages. */
export function DirectoryFrame({
  title,
  nav,
  current,
  onSelect,
  children,
}: {
  title: string;
  nav: NavItem[];
  current: string;
  onSelect: (k: string) => void;
  children: ReactNode;
}) {
  return (
    <div id="directory" className="scroll-mt-24 lg:flex lg:items-start lg:gap-8">
      <DirectorySidebar title={title} items={nav} current={current} onSelect={onSelect} />
      <div className="min-w-0 flex-1">
        <DirectoryNavMobile
          title={title === "Categories" ? "Category" : title}
          items={nav}
          current={current}
          onSelect={onSelect}
          className="mb-4"
        />
        {children}
      </div>
    </div>
  );
}

export function ResultsHead({
  title,
  text,
  count,
  noun,
}: {
  title: string;
  text?: string | undefined;
  count: number;
  noun: [string, string];
}) {
  return (
    <div>
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      {text && <p className="mt-1 text-sm text-muted-foreground">{text}</p>}
      <p aria-live="polite" className="mt-1 text-sm text-muted-foreground">
        {count} {noun[count === 1 ? 0 : 1]}
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ AI Gadgets

const TYPE_INFO = GADGET_TYPE_INFO;
const AVAILABLE_RANK: Record<string, number> = {
  available: 0,
  limited: 1,
  preorder: 2,
  announced: 3,
  concept: 4,
  discontinued: 5,
};

/** Search text of a gadget: name, brand, category, subcategory, summary, AI capabilities and use cases. */
export const gadgetText = (g: GadgetCard) =>
  [
    g.title,
    g.brand,
    GADGET_TYPES[g.type],
    g.subcategory,
    g.summary,
    ...g.capabilities,
    ...g.useCases,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

const GADGET_SORTS: [string, string][] = [
  ["recommended", "Recommended"],
  ["name", "Name A–Z"],
  ["brand", "Brand A–Z"],
  ["available", "Available now first"],
];
function sortGadgets(xs: GadgetCard[], sort: string) {
  const s = [...xs];
  // Recommended keeps the featured-first order; within it, products with a photo come first
  const photo = (g: GadgetCard) => (g.image || g.imageUrl ? 0 : 1);
  if (sort === "recommended")
    s.sort((a, b) => Number(b.featured) - Number(a.featured) || photo(a) - photo(b));
  else if (sort === "name") s.sort((a, b) => byText(a.title, b.title));
  else if (sort === "brand")
    s.sort((a, b) => byText(a.brand ?? "", b.brand ?? "") || byText(a.title, b.title));
  else if (sort === "available")
    s.sort((a, b) => (AVAILABLE_RANK[a.availability] ?? 9) - (AVAILABLE_RANK[b.availability] ?? 9));
  return s;
}

export function GadgetsLanding({ items }: { items: GadgetCard[] }) {
  const [f, set] = useUrlFilters({ category: "", sub: "", q: "", avail: "", sort: "recommended" });
  const grouped = GADGET_GROUPS.flatMap(([group, ts]) => ts.map((t) => [t, group] as const));
  const groupOf = Object.fromEntries(grouped);
  const types = grouped.map(([t]) => t).filter((t) => items.some((g) => g.type === t));
  const category = types.includes(f.category) ? f.category : "";
  const inCategory = category ? items.filter((g) => g.type === category) : items;
  const subs = subcategoriesOf(inCategory);
  const sub = subs.some(([s]) => s === f.sub) ? f.sub : "";
  const needle = f.q.trim().toLowerCase();
  const inSub = inCategory.filter(
    (g) => (!sub || g.subcategory === sub) && (!needle || gadgetText(g).includes(needle)),
  );
  // availability chips: only states that occur, so there is never an empty choice
  const avails = (Object.keys(GADGET_AVAILABILITY) as (keyof typeof GADGET_AVAILABILITY)[]).filter(
    (a) => inSub.some((g) => g.availability === a),
  );
  const avail = avails.some((a) => a === f.avail) ? f.avail : "";
  const matching = inSub.filter((g) => !avail || g.availability === avail);
  const sorted = sortGadgets(featuredFirst(matching), f.sort);
  const [limit, more] = useLoadMore(PAGE, `${category}|${sub}|${needle}|${avail}|${f.sort}`);
  const nav: NavItem[] = [
    {
      key: "",
      label: "All gadgets",
      count: items.length,
      href: "/gadgets",
      icon: icon(LayoutGrid),
    },
    ...types.map((t) => ({
      key: t,
      href: `/gadgets?category=${t}`,
      label: GADGET_TYPES[t] ?? t,
      count: items.filter((g) => g.type === t).length,
      icon: icon(TYPE_INFO[t]?.Icon ?? Cpu),
      group: groupOf[t],
    })),
  ];
  return (
    <Page>
      <LandingHero
        variant="discovery"
        decor="gadgets"
        crumbs={[{ label: "AI Gadgets" }]}
        title="AI gadgets,"
        accent="explained"
        lead="Robots, drones, wearables, smart glasses, pet tech, AI computers and more, with what the AI actually does, its status and where it is sold."
      />
      <div className="page-container pt-6 lg:pt-8">
        {items.length === 0 ? (
          <>
            <EmptyState
              icon={<Cpu aria-hidden />}
              title="Our first gadget picks are being checked"
              text="We only list a device once we've checked what its AI really does on the maker's own page. Here's what we cover. Until then, explore AI tools and agents."
            >
              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                <a href="/tools" className={BTN_PRIMARY}>
                  Browse AI tools <ArrowRight aria-hidden className="h-4 w-4" />
                </a>
                <a href="/agents" className={BTN_SECONDARY}>
                  <Bot aria-hidden className="h-4 w-4" /> AI agents
                </a>
              </div>
            </EmptyState>
            <ul
              aria-label="Gadget types we cover"
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            >
              {Object.entries(TYPE_INFO).map(([t, { text, Icon }]) => (
                <li key={t} className={`${CARD} flex-row items-center gap-3`}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-lavender text-primary">
                    <Icon aria-hidden className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-display font-semibold">{GADGET_TYPES[t]}</span>
                    <span className="block text-[0.8rem] text-muted-foreground">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <DirectoryFrame
            title="Categories"
            nav={nav}
            current={category}
            onSelect={(k) => set({ category: k, sub: "" }, true)}
          >
            <ResultsHead
              title={category ? (GADGET_TYPES[category] ?? category) : "All AI gadgets"}
              text={
                category
                  ? TYPE_INFO[category]?.text
                  : "Every device we list, featured first. Prices and stock change, so always check the official site."
              }
              count={matching.length}
              noun={["gadget", "gadgets"]}
            />
            {category && subs.length > 1 && (
              <ChipGroup
                label="Subcategories"
                value={sub}
                onChange={(v) => set({ sub: v }, true)}
                className="mt-4"
                options={[
                  ["", "All", inCategory.length],
                  ...subs.map(([s, n]): [string, string, number] => [s, s, n]),
                ]}
              />
            )}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <DirectorySearch
                id="gadget-search"
                label="Search AI gadgets"
                placeholder="Search gadgets, brands or AI features…"
                value={f.q}
                onChange={(v) => set({ q: v })}
                suggest={(s) =>
                  bestFirst(
                    inCategory.filter((g) => gadgetText(g).includes(s)),
                    s,
                    (g) => g.title,
                  ).map((g) => ({
                    id: g.slug,
                    label: g.title,
                    sub: [g.brand, GADGET_TYPES[g.type]].filter(Boolean).join(" · "),
                    href: `/gadgets/${g.slug}`,
                  }))
                }
              />
              <SortSelect
                id="gadget-sort"
                value={f.sort}
                options={GADGET_SORTS}
                onChange={(v) => set({ sort: v })}
              />
            </div>
            {avails.length > 1 && (
              <ChipGroup
                label="Availability"
                value={avail}
                onChange={(v) => set({ avail: v }, true)}
                className="mt-3"
                options={[
                  ["", "Any availability", inSub.length],
                  ...avails.map((a): [string, string, number] => [
                    a,
                    GADGET_AVAILABILITY[a],
                    inSub.filter((g) => g.availability === a).length,
                  ]),
                ]}
              />
            )}
            {sorted.length === 0 ? (
              <div className="mt-6">
                <EmptyState
                  icon={<Search aria-hidden />}
                  title="No gadgets match"
                  text="Try a shorter search, another subcategory or all categories."
                >
                  <button
                    type="button"
                    onClick={() => set({ category: "", sub: "", q: "", avail: "" }, true)}
                    className={`${BTN_SECONDARY} mt-4`}
                  >
                    Show all gadgets
                  </button>
                </EmptyState>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {sorted.slice(0, limit).map((g) => (
                  <GadgetCardItem key={g.slug} g={g} />
                ))}
              </div>
            )}
            <LoadMore
              shown={Math.min(limit, sorted.length)}
              total={sorted.length}
              noun="gadgets"
              onMore={more}
            />
          </DirectoryFrame>
        )}
        <Band
          title="How we choose gadgets"
          text="A device is listed only when its maker describes what its AI does. Each entry links to the official page, shows its availability and names the sources we checked and when. Devices we could not verify stay out until we can. Retailer links, where shown, are labelled as affiliate links."
        >
          <a href="/how-we-review" className={BTN_SECONDARY}>
            How we review <ArrowRight aria-hidden className="h-4 w-4" />
          </a>
        </Band>
      </div>
    </Page>
  );
}

// ------------------------------------------------------------------ AI Learning Hub

type LearnItem = {
  kind: LearnKind;
  slug: string;
  title: string;
  by: string | null;
  summary: string | null;
  level: string;
  format: string | null;
  duration: string | null;
  price: string | null;
  isFree: boolean;
  topics: string[];
  featured: boolean;
  category: string | null;
  subcategory: string | null;
  certificate: string | null;
  handsOn: string | null;
  image: PublicImage | null;
  imageUrl: string | null;
  contentType?: TutorialType | null;
  videoId?: string | null;
};

/** The resource type shown on cards and in the type filter: courses, books, then the tutorial formats. */
export function formatGroup(r: Pick<LearnItem, "kind" | "format">): string {
  if (r.kind === "course") return "Course";
  if (r.kind === "book") return "Book";
  const f = (r.format ?? "").toLowerCase();
  if (f.includes("certif")) return "Certification";
  if (f.includes("project")) return "Hands-on project";
  if (f.includes("recipe") || f.includes("exercise")) return "Code exercises";
  if (f.includes("paper") || f.includes("journal")) return "Research paper";
  if (f.includes("video")) return "Video";
  if (f.includes("documentation") || f.includes("docs")) return "Documentation";
  if (f.includes("roadmap")) return "Roadmap";
  if (f.includes("guide")) return "Guide";
  return "Tutorial";
}
const TYPE_ORDER = [
  "Course",
  "Book",
  "Guide",
  "Documentation",
  "Video",
  "Hands-on project",
  "Code exercises",
  "Certification",
  "Research paper",
  "Roadmap",
  "Tutorial",
];
export const CATEGORY_ICON: Record<string, LucideIcon> = {
  fundamentals: Lightbulb,
  "generative-ai": Sparkles,
  prompting: MessageSquareText,
  llms: Brain,
  agents: Bot,
  automation: Workflow,
  coding: Code2,
  "machine-learning": Layers,
  "deep-learning": Brain,
  nlp: Languages,
  "computer-vision": Eye,
  "image-generation": ImageIcon,
  "video-generation": Film,
  robotics: Cpu,
  "data-science": Database,
  research: Microscope,
  "safety-ethics": ShieldCheck,
  business: Briefcase,
};
const LEVEL_RANK: Record<string, number> = { beginner: 0, intermediate: 1, advanced: 2, all: 3 };
export const LEARN_SORTS: [string, string][] = [
  ["recommended", "Recommended"],
  ["title", "Title A–Z"],
  ["level", "Beginner first"],
  ["free", "Free first"],
];
export function sortLearn<T extends { title: string; level: string; isFree: boolean }>(
  xs: T[],
  sort: string,
) {
  const s = [...xs];
  if (sort === "title") s.sort((a, b) => byText(a.title, b.title));
  else if (sort === "level")
    s.sort((a, b) => (LEVEL_RANK[a.level] ?? 9) - (LEVEL_RANK[b.level] ?? 9));
  else if (sort === "free") s.sort((a, b) => Number(b.isFree) - Number(a.isFree));
  return s;
}
const learnText = (r: LearnItem) =>
  [
    r.title,
    r.by,
    r.summary,
    r.subcategory,
    r.category ? LEARN_CATEGORIES[r.category] : null,
    formatGroup(r),
    ...r.topics,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

/** Curated learning roadmaps: ordered steps by slug. A step that is not published is skipped, and a roadmap with
 *  fewer than three published steps is not shown. */
export const LEARN_ROADMAPS: { title: string; text: string; steps: string[] }[] = [
  {
    title: "AI beginner roadmap",
    text: "No code needed: what AI is, how to use generative AI well, and how to use it responsibly.",
    steps: [
      "elements-of-ai",
      "ai-for-everyone-deeplearning-ai",
      "generative-ai-for-everyone",
      "dair-ai-prompt-engineering-guide",
      "ethics-of-ai-university-of-helsinki",
    ],
  },
  {
    title: "Prompt engineering roadmap",
    text: "From prompting basics to each major model vendor's own guidance.",
    steps: [
      "dair-ai-prompt-engineering-guide",
      "claude-prompt-engineering-overview",
      "openai-prompt-engineering-guide",
      "gemini-prompt-design-strategies",
      "chatgpt-prompt-engineering-for-developers",
      "roadmap-sh-prompt-engineering",
    ],
  },
  {
    title: "AI developer roadmap",
    text: "Python and ML basics, then building applications with language models.",
    steps: [
      "cs50-introduction-to-ai-with-python",
      "google-machine-learning-crash-course",
      "hugging-face-llm-course",
      "microsoft-generative-ai-for-beginners",
      "openai-cookbook",
      "roadmap-sh-ai-engineer",
    ],
  },
  {
    title: "AI agent development roadmap",
    text: "When to use an agent, how agents work, then the main frameworks and SDKs.",
    steps: [
      "anthropic-building-effective-agents",
      "hugging-face-ai-agents-course",
      "microsoft-ai-agents-for-beginners",
      "langchain-academy-intro-to-langgraph",
      "openai-agents-sdk-docs",
      "google-agent-development-kit-docs",
    ],
  },
  {
    title: "Machine learning roadmap",
    text: "Foundations, the Python data stack, then deep learning in practice and in depth.",
    steps: [
      "machine-learning-specialization",
      "python-data-science-handbook",
      "google-machine-learning-crash-course",
      "practical-deep-learning-for-coders",
      "deep-learning-specialization",
      "dive-into-deep-learning",
    ],
  },
  {
    title: "AI automation roadmap",
    text: "Understand generative AI, then build workflows and agents that run on their own.",
    steps: [
      "generative-ai-for-everyone",
      "n8n-ai-workflows-documentation",
      "anthropic-building-effective-agents",
      "langchain-academy-intro-to-langgraph",
    ],
  },
];

function Roadmaps({ items }: { items: LearnItem[] }) {
  const bySlug = new Map(items.map((r) => [r.slug, r]));
  const maps = LEARN_ROADMAPS.map((m) => ({
    ...m,
    picks: m.steps.map((s) => bySlug.get(s)).filter((r): r is LearnItem => !!r),
  })).filter((m) => m.picks.length >= 3);
  if (maps.length === 0) return null;
  return (
    <section aria-labelledby="roadmaps-h" className="pt-12">
      <h2 id="roadmaps-h" className="font-display text-2xl font-bold">
        Learning roadmaps
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Hand-picked sequences from the directory, in the order we suggest taking them.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {maps.map((m) => (
          <article key={m.title} className={CARD}>
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#e0f2fe] px-2.5 py-0.5 text-xs font-semibold text-[#0369a1]">
              <MapIcon aria-hidden className="h-3.5 w-3.5" /> {m.picks.length} steps
            </span>
            <h3 className="mt-2 font-display text-[1.1rem] font-semibold">{m.title}</h3>
            <p className="mt-1 text-sm text-foreground/75">{m.text}</p>
            <ol className="mt-3">
              {m.picks.map((r, i) => (
                <li
                  key={r.slug}
                  className="flex items-start gap-2.5 border-t border-border py-2 text-[0.82rem] first:border-t-0"
                >
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-secondary text-[0.7rem] font-bold text-primary">
                    {i + 1}
                  </span>
                  <a href={learnPathOf(r.kind, r.slug)} className="min-w-0 hover:text-primary">
                    {r.title}
                    <span className="block text-xs text-muted-foreground">
                      {formatGroup(r)} · {LEVELS[r.level] ?? r.level}
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          </article>
        ))}
      </div>
    </section>
  );
}

export function LearnLanding({
  courses,
  books,
  tutorials,
}: {
  courses: CourseCard[];
  books: CourseCard[];
  tutorials: TutorialCard[];
}) {
  const items: LearnItem[] = featuredFirst([
    ...courses.map((c) => ({ ...c, kind: "course" as const, by: c.provider })),
    ...books.map((b) => ({ ...b, kind: "book" as const, by: b.provider })),
    ...tutorials.map((tu) => ({
      ...tu,
      kind: "tutorial" as const,
      by: tu.author,
      level: tu.difficulty,
      price: null,
    })),
  ]);
  const [f, set] = useUrlFilters({
    category: "",
    sub: "",
    q: "",
    type: "",
    level: "",
    sort: "recommended",
  });
  const cats = Object.keys(LEARN_CATEGORIES).filter((c) => items.some((r) => r.category === c));
  const category = cats.includes(f.category) ? f.category : "";
  const inCategory = category ? items.filter((r) => r.category === category) : items;
  const subs = subcategoriesOf(inCategory);
  const sub = subs.some(([s]) => s === f.sub) ? f.sub : "";
  const needle = f.q.trim().toLowerCase();
  const searched = inCategory.filter(
    (r) => (!sub || r.subcategory === sub) && (!needle || learnText(r).includes(needle)),
  );
  const types = TYPE_ORDER.filter((t) => searched.some((r) => formatGroup(r) === t));
  const type = types.includes(f.type) ? f.type : "";
  const byType = type ? searched.filter((r) => formatGroup(r) === type) : searched;
  const level = ["beginner", "intermediate", "advanced"].includes(f.level) ? f.level : "";
  const shown = sortLearn(
    level ? byType.filter((r) => r.level === level || r.level === "all") : byType,
    f.sort,
  );
  const [limit, more] = useLoadMore(
    PAGE,
    `${category}|${sub}|${needle}|${type}|${level}|${f.sort}`,
  );
  const nav: NavItem[] = [
    {
      key: "",
      label: "All resources",
      count: items.length,
      href: "/learn",
      icon: icon(LayoutGrid),
    },
    ...cats.map((c) => ({
      key: c,
      href: `/learn?category=${c}`,
      label: LEARN_CATEGORIES[c] ?? c,
      count: items.filter((r) => r.category === c).length,
      icon: icon(CATEGORY_ICON[c] ?? Lightbulb),
    })),
  ];
  const kinds: [LearnKind, string, number][] = [
    ["course", "Courses", courses.length],
    ["book", "Books", books.length],
    ["tutorial", "Guides, docs & more", tutorials.length],
  ];
  return (
    <Page>
      <LandingHero
        variant="discovery"
        decor="learn"
        crumbs={[{ label: "AI Learning Hub" }]}
        title="Learn AI"
        accent="the practical way"
        lead="Hand-checked courses, books, docs, videos, projects, papers and certifications, organised by topic, from AI fundamentals to robotics, with roadmaps for where to start."
        bottom={
          <nav
            aria-label="Browse by format"
            className="mt-5 flex flex-wrap justify-center gap-2 text-sm"
          >
            {kinds.map(([k, label, n]) => (
              <a
                key={k}
                href={LEARN_PATH[k]}
                className="rounded-full border border-primary/20 bg-background px-3.5 py-1.5 font-semibold text-primary hover:border-primary/50"
              >
                {label} <span className="text-muted-foreground">{n}</span>
              </a>
            ))}
          </nav>
        }
      />
      <div className="page-container pt-6 lg:pt-8">
        {items.length === 0 ? (
          <EmptyState
            icon={<GraduationCap aria-hidden />}
            title="Our first learning resources are being checked"
            text="We only list a course, book or guide once we've checked it on the provider's own page."
          />
        ) : (
          <DirectoryFrame
            title="Categories"
            nav={nav}
            current={category}
            onSelect={(k) => set({ category: k, sub: "" }, true)}
          >
            <ResultsHead
              title={category ? (LEARN_CATEGORIES[category] ?? category) : "All learning resources"}
              text={
                category
                  ? undefined
                  : "Recommended resources first. Narrow by topic, type or level, or search."
              }
              count={shown.length}
              noun={["resource", "resources"]}
            />
            {subs.length > 1 && (
              <ChipGroup
                label="Subcategories"
                value={sub}
                onChange={(v) => set({ sub: v }, true)}
                className="mt-4"
                options={[
                  ["", "All", inCategory.length],
                  ...subs.map(([s, n]): [string, string, number] => [s, s, n]),
                ]}
              />
            )}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <DirectorySearch
                id="learn-search"
                label="Search learning resources"
                placeholder="Search courses, books, docs and more…"
                value={f.q}
                onChange={(v) => set({ q: v })}
                suggest={(s) =>
                  bestFirst(
                    inCategory.filter((r) => learnText(r).includes(s)),
                    s,
                    (r) => r.title,
                  ).map((r) => ({
                    id: `${r.kind}:${r.slug}`,
                    label: r.title,
                    sub: [formatGroup(r), r.by].filter(Boolean).join(" · "),
                    href: learnPathOf(r.kind, r.slug),
                  }))
                }
              />
              <SortSelect
                id="learn-sort"
                value={f.sort}
                options={LEARN_SORTS}
                onChange={(v) => set({ sort: v })}
              />
            </div>
            <div className="mt-3 space-y-2">
              <ChipGroup
                label="Resource type"
                value={type}
                onChange={(v) => set({ type: v })}
                options={[
                  ["", "All types"],
                  ...types.map((t): [string, string, number] => [
                    t,
                    t,
                    searched.filter((r) => formatGroup(r) === t).length,
                  ]),
                ]}
              />
              <ChipGroup
                label="Level"
                value={level}
                onChange={(v) => set({ level: v })}
                options={[
                  ["", "Any level"],
                  ["beginner", LEVELS["beginner"]!],
                  ["intermediate", LEVELS["intermediate"]!],
                  ["advanced", LEVELS["advanced"]!],
                ]}
              />
            </div>
            {shown.length === 0 ? (
              <div className="mt-6">
                <EmptyState
                  icon={<Search aria-hidden />}
                  title="Nothing matches yet"
                  text="Try another type or level, a shorter search, or all categories."
                >
                  <button
                    type="button"
                    onClick={() => set({ category: "", sub: "", q: "", type: "", level: "" }, true)}
                    className={`${BTN_SECONDARY} mt-4`}
                  >
                    Show everything
                  </button>
                </EmptyState>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {shown.slice(0, limit).map((r) => (
                  <LearnCard key={`${r.kind}-${r.slug}`} r={r} />
                ))}
              </div>
            )}
            <LoadMore
              shown={Math.min(limit, shown.length)}
              total={shown.length}
              noun="resources"
              onMore={more}
            />
          </DirectoryFrame>
        )}
        <Roadmaps items={items} />
        <Band
          title="How we pick learning resources"
          text="Each resource is checked on its provider's own page for what it teaches, who it suits, how long it takes, what it costs and whether it offers a certificate or hands-on work. Resources we could not verify stay out until we can. Affiliate links are labelled."
        >
          <a href="/how-we-review" className={BTN_SECONDARY}>
            How we review <ArrowRight aria-hidden className="h-4 w-4" />
          </a>
        </Band>
      </div>
    </Page>
  );
}

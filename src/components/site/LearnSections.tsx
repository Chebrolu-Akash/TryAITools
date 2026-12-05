// AI Books (/learn/books), AI Courses (/learn/courses) and AI Tutorials (/learn/tutorials): the Learning Hub's
// directory layout for one kind of resource. Category sidebar (lg+, a compact menu below) -> subcategory chips ->
// search + sort -> type (tutorials) and level chips -> image cards -> Load more. Filters live in the URL.
import { ArrowRight, BookOpen, GraduationCap, Lightbulb, PlayCircle, Search } from "lucide-react";
import {
  CATEGORY_ICON,
  DirectoryFrame,
  featuredFirst,
  icon,
  LEARN_SORTS,
  PAGE,
  ResultsHead,
  sortLearn,
  subcategoriesOf,
} from "@/components/site/DirectoryLandings";
import {
  DirectorySearch,
  LoadMore,
  SortSelect,
  useLoadMore,
  useUrlFilters,
} from "@/components/site/DirectoryKit";
import { HUB, SECTION_LABEL, SiblingLinks } from "@/components/site/LearnPages";
import { LearnCard, tutorialLook, type LearnCardItem } from "@/components/site/LearnCards";
import {
  Band,
  BTN_SECONDARY,
  ChipGroup,
  EmptyState,
  LandingHero,
} from "@/components/site/LandingViews";
import { Page } from "@/components/site/Layout";
import { bestFirst } from "@/components/site/SearchSuggest";
import { TUTORIAL_TYPES, type TutorialType } from "@/lib/content/learn-media";
import {
  LEARN_CATEGORIES,
  LEARN_PATH,
  learnPathOf,
  LEVELS,
  type CourseCard,
  type LearnKind,
  type TutorialCard,
} from "@/lib/content/model";
import { LayoutGrid } from "lucide-react";

type Item = LearnCardItem & { subcategory: string | null; topics: string[] };

export const courseItem = (c: CourseCard): Item => ({ ...c, kind: c.kind, by: c.provider });
export const tutorialItem = (t: TutorialCard): Item => ({
  ...t,
  kind: "tutorial",
  by: t.author,
  level: t.difficulty,
  price: null,
});

const searchText = (r: Item) =>
  [
    r.title,
    r.by,
    r.summary,
    r.subcategory,
    r.format,
    r.category ? LEARN_CATEGORIES[r.category] : null,
    r.kind === "tutorial" ? tutorialLook(r.contentType).label : null,
    ...r.topics,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

const COPY: Record<
  LearnKind,
  {
    title: string;
    accent: string;
    lead: string;
    noun: [string, string];
    placeholder: string;
  }
> = {
  book: {
    title: "AI books",
    accent: "worth reading",
    lead: "Books that explain how AI works and how to use it, with the real covers, authors and where to read them. Several are free online.",
    noun: ["book", "books"],
    placeholder: "Search books by title, author or topic…",
  },
  course: {
    title: "AI courses",
    accent: "for every level",
    lead: "Hand-checked AI courses, from first prompts to machine learning and building agents, with level, format, length and price from each provider's own page.",
    noun: ["course", "courses"],
    placeholder: "Search courses by title, provider or topic…",
  },
  tutorial: {
    title: "AI tutorials",
    accent: "videos, guides & hands-on",
    lead: "YouTube videos from trusted creators, written guides and hands-on tutorials, each checked at its source. Videos open on their page and play only when you press Play.",
    noun: ["tutorial", "tutorials"],
    placeholder: "Search videos, guides and channels…",
  },
};
const ALL_ICON = { book: BookOpen, course: GraduationCap, tutorial: PlayCircle };

export function LearnSectionDirectory({ kind, items: raw }: { kind: LearnKind; items: Item[] }) {
  const copy = COPY[kind];
  const base = LEARN_PATH[kind];
  const items = featuredFirst(raw);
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
    (r) => (!sub || r.subcategory === sub) && (!needle || searchText(r).includes(needle)),
  );
  // Tutorial types present (labs only once one exists)
  const typeOf = (r: Item) => r.contentType ?? "article";
  const types = (Object.keys(TUTORIAL_TYPES) as TutorialType[]).filter((t) =>
    items.some((r) => typeOf(r) === t),
  );
  const type = kind === "tutorial" && types.includes(f.type as TutorialType) ? f.type : "";
  const byType = type ? searched.filter((r) => typeOf(r) === type) : searched;
  const level = ["beginner", "intermediate", "advanced"].includes(f.level) ? f.level : "";
  const shown = sortLearn(
    level ? byType.filter((r) => r.level === level || r.level === "all") : byType,
    f.sort,
  );
  const [limit, more] = useLoadMore(
    PAGE,
    `${category}|${sub}|${needle}|${type}|${level}|${f.sort}`,
  );
  const nav = [
    {
      key: "",
      label: `All ${copy.noun[1]}`,
      count: items.length,
      href: base,
      icon: icon(LayoutGrid),
    },
    ...cats.map((c) => ({
      key: c,
      href: `${base}?category=${c}`,
      label: LEARN_CATEGORIES[c] ?? c,
      count: items.filter((r) => r.category === c).length,
      icon: icon(CATEGORY_ICON[c] ?? Lightbulb),
    })),
  ];
  const levels = kind !== "book" && items.some((r) => r.level !== "all");
  const AllIcon = ALL_ICON[kind];

  return (
    <Page>
      <LandingHero
        variant="discovery"
        decor="learn"
        crumbs={[{ label: HUB.label, href: HUB.href }, { label: SECTION_LABEL[kind] }]}
        title={copy.title}
        accent={copy.accent}
        lead={copy.lead}
        bottom={
          <span className="mt-2 flex justify-center">
            <SiblingLinks current={kind} />
          </span>
        }
      />
      <div className="page-container pt-6 lg:pt-8">
        {items.length === 0 ? (
          <EmptyState
            icon={<AllIcon aria-hidden />}
            title={`Our first ${copy.noun[1]} are being checked`}
            text="We only list a resource once we've checked it at its source."
          />
        ) : (
          <DirectoryFrame
            title="Categories"
            nav={nav}
            current={category}
            onSelect={(k) => set({ category: k, sub: "" }, true)}
          >
            <ResultsHead
              title={
                category ? (LEARN_CATEGORIES[category] ?? category) : `All ${SECTION_LABEL[kind]}`
              }
              text={category ? undefined : "Recommended first. Narrow by topic or search."}
              count={shown.length}
              noun={copy.noun}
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
                id={`${kind}-search`}
                label={`Search ${SECTION_LABEL[kind]}`}
                placeholder={copy.placeholder}
                value={f.q}
                onChange={(v) => set({ q: v })}
                suggest={(s) =>
                  bestFirst(
                    inCategory.filter((r) => searchText(r).includes(s)),
                    s,
                    (r) => r.title,
                  ).map((r) => ({
                    id: r.slug,
                    label: r.title,
                    sub: r.by,
                    href: learnPathOf(r.kind, r.slug),
                  }))
                }
              />
              <SortSelect
                id={`${kind}-sort`}
                value={f.sort}
                options={kind === "book" ? LEARN_SORTS.filter(([k]) => k !== "level") : LEARN_SORTS}
                onChange={(v) => set({ sort: v })}
              />
            </div>
            {(kind === "tutorial" || levels) && (
              <div className="mt-3 space-y-2">
                {kind === "tutorial" && types.length > 1 && (
                  <ChipGroup
                    label="Tutorial type"
                    value={type}
                    onChange={(v) => set({ type: v }, true)}
                    options={[
                      ["", "All", searched.length],
                      ...types.map((t): [string, string, number] => [
                        t,
                        TUTORIAL_TYPES[t],
                        searched.filter((r) => typeOf(r) === t).length,
                      ]),
                    ]}
                  />
                )}
                {levels && (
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
                )}
              </div>
            )}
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
              <div
                className={`mt-5 grid grid-cols-1 gap-4 ${kind === "book" ? "md:grid-cols-2 2xl:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-3"}`}
              >
                {shown.slice(0, limit).map((r) => (
                  <LearnCard key={r.slug} r={r} />
                ))}
              </div>
            )}
            <LoadMore
              shown={Math.min(limit, shown.length)}
              total={shown.length}
              noun={copy.noun[1]}
              onMore={more}
            />
          </DirectoryFrame>
        )}
        <Band
          title="How we pick learning resources"
          text="Each resource is checked at its source: the provider's page, the publisher, or the video itself. Titles, authors, channels, lengths and prices are as stated there, and images are the sources' own (book covers, course images, YouTube thumbnails). Resources we could not verify stay out until we can."
        >
          <a href="/how-we-review" className={BTN_SECONDARY}>
            How we review <ArrowRight aria-hidden className="h-4 w-4" />
          </a>
        </Band>
      </div>
    </Page>
  );
}

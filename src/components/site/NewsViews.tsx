// Public views of AI News: cards, the listing (landing and category pages) and the article page. Every summary is
// labelled as AI-generated and every article links to the original publisher. Links are plain <a> (full page loads), like
// the rest of the public site, because pages are served as static files by the gate where possible.
//
// Listing layout (newsroom, design board v2): a compact pale hero with a status line, the headline beside the search and
// underline section tabs; the top story beside a numbered list; then a card grid and a compact "river" list, beside a
// sidebar (Trending, categories with counts, latest updates). Search results and later pages skip the top story.
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  FlaskConical,
  Info,
  Landmark,
  Newspaper,
  Rocket,
  Star,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ARTICLE_ASIDE,
  ARTICLE_ASIDE_CARD,
  ARTICLE_FRAME,
  ARTICLE_GRID,
} from "@/components/site/article-layout";
import { Page } from "@/components/site/Layout";
import { Crumbs } from "@/components/site/SectionLanding";
import {
  CARD,
  CARD_HOVER,
  CategoryRail,
  EmptyState,
  PillSearch,
  SectionHead,
} from "@/components/site/LandingViews";
import { formatDate } from "@/components/site/ContentViews";
import { HeroDecor } from "@/components/site/HeroDecor";
import {
  NEWS_CATEGORIES,
  NEWS_PATH,
  categoryLabel,
  relativeAge,
  newsArticlePath,
  newsCategoryPath,
  wordCount,
  type NewsCard,
  type NewsCategory,
  type NewsDetail,
} from "@/lib/news/model";

/**
 * A card's date: the publisher's original publication date, or "Added <date>" when the feed gave none (so the date
 * TryAITools collected it is never passed off as the publication date). The relative age ("3 hours ago", "Yesterday")
 * is added in the browser only: pages are pre-built, so an age rendered on the server would go stale.
 */
export function NewsDate({
  n,
  ageClassName = "text-primary",
}: {
  n: NewsCard;
  ageClassName?: string;
}) {
  const iso = n.sourcePublishedAt ?? n.publishedAt;
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const age = now === null ? null : relativeAge(iso, now);
  return (
    <time
      dateTime={iso}
      title={n.sourcePublishedAt ? "Published by the source" : "Added to TryAITools"}
      className="whitespace-nowrap"
    >
      {n.sourcePublishedAt ? "" : "Added "}
      {formatDate(iso)}
      {age && <span className={`font-semibold ${ageClassName}`}> · {age}</span>}
    </time>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Branded fallback artwork: abstract, never a stock photo, so a story without an image is never shown with an unrelated
// or misleading picture. The palette and icon come from the category; the pattern and glow position from a hash of the
// slug, so neighbouring placeholders differ.

const CATEGORY_ART: Record<NewsCategory, { gradient: string; icon: LucideIcon }> = {
  "model-releases": { gradient: "from-[#2e2690] via-[#4f46e5] to-[#8b7bff]", icon: Cpu },
  "tool-launches": { gradient: "from-[#3b1a7a] via-[#6d3ae0] to-[#b892ff]", icon: Rocket },
  "company-news": { gradient: "from-[#1b2340] via-[#33427e] to-[#6b74e8]", icon: Building2 },
  research: { gradient: "from-[#0e3a4a] via-[#1d5f7f] to-[#6a86f0]", icon: FlaskConical },
  "business-funding": { gradient: "from-[#123a36] via-[#1f6a5c] to-[#6fc4ae]", icon: TrendingUp },
  "regulation-policy": { gradient: "from-[#2c2346] via-[#5d4377] to-[#c991a6]", icon: Landmark },
};

function hashOf(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  // Final mix, so slugs that differ only in their last characters still land on different patterns.
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

const GLOWS = ["18% 22%", "82% 18%", "75% 80%", "25% 78%", "50% 35%"];

function ArtPattern({ variant }: { variant: number }) {
  const common = {
    "aria-hidden": true,
    className: "absolute inset-0 h-full w-full",
    viewBox: "0 0 400 225",
    preserveAspectRatio: "xMidYMid slice",
    fill: "none",
    stroke: "white",
  } as const;
  switch (variant) {
    case 0: // concentric rings
      return (
        <svg {...common} strokeOpacity="0.16">
          {[30, 60, 90, 120, 150, 180, 210].map((r) => (
            <circle key={r} cx="310" cy="60" r={r} />
          ))}
        </svg>
      );
    case 1: // fine grid
      return (
        <svg {...common} strokeOpacity="0.12">
          {Array.from({ length: 14 }, (_, i) => (
            <line key={`v${i}`} x1={i * 30} y1="0" x2={i * 30} y2="225" />
          ))}
          {Array.from({ length: 8 }, (_, i) => (
            <line key={`h${i}`} x1="0" y1={i * 30} x2="400" y2={i * 30} />
          ))}
        </svg>
      );
    case 2: // diagonal hatching
      return (
        <svg {...common} strokeOpacity="0.12">
          {Array.from({ length: 22 }, (_, i) => (
            <line key={i} x1={i * 28 - 225} y1="225" x2={i * 28} y2="0" />
          ))}
        </svg>
      );
    default: // flowing waves
      return (
        <svg {...common} strokeOpacity="0.18">
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={`M0 ${40 + i * 20} C 100 ${10 + i * 20}, 200 ${90 + i * 20}, 400 ${30 + i * 20}`}
            />
          ))}
        </svg>
      );
  }
}

/**
 * An article image in a fixed-ratio frame. The branded artwork (category gradient, pattern, icon) is always drawn first,
 * and the image covers it once loaded. If there is no image, or it fails (blocked, 404, offline), the image is removed
 * and the artwork stays: never a broken-image icon or an empty box. Decorative (alt=""): the headline says it all.
 */
export function NewsImage({
  src,
  className,
  eager = false,
  large = false,
  category = "model-releases",
  seed = "",
  zoom = false,
}: {
  src: string | null;
  className: string;
  eager?: boolean;
  large?: boolean;
  category?: NewsCategory;
  seed?: string;
  /** Scale the image slightly when the surrounding `.group` is hovered. */
  zoom?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // An image that already failed before hydration never fires React's onError: check once on mount.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);
  const art = CATEGORY_ART[category] ?? CATEGORY_ART["model-releases"];
  const h = hashOf(seed || category);
  const Icon = art.icon;
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br ${art.gradient} ${className}`}>
      <div aria-hidden className="absolute inset-0">
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(60% 70% at ${GLOWS[h % GLOWS.length]}, rgb(255 255 255 / 0.22), transparent 70%)`,
          }}
        />
        <ArtPattern variant={(h >> 3) % 4} />
        <div className="absolute inset-0 grid place-items-center">
          <span
            className={`grid place-items-center rounded-xl bg-white/12 text-white ring-1 ring-white/25 backdrop-blur-sm ${
              large ? "h-16 w-16" : "h-11 w-11"
            }`}
          >
            <Icon className={large ? "h-8 w-8" : "h-5 w-5"} strokeWidth={1.75} />
          </span>
        </div>
        {large && (
          <span className="absolute bottom-4 left-4 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-white/70">
            TryAITools · AI News · {categoryLabel(category)}
          </span>
        )}
      </div>
      {src && !failed && (
        <img
          ref={ref}
          src={src}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover ${
            zoom
              ? "transition-transform duration-500 ease-out group-hover:scale-[1.035] motion-reduce:transition-none"
              : ""
          }`}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Small shared pieces

const Dot = () => (
  <span aria-hidden className="text-current opacity-40">
    •
  </span>
);

function Kicker({ n, className = "text-primary" }: { n: NewsCard; className?: string }) {
  return (
    <a
      href={newsCategoryPath(n.category)}
      className={`relative z-10 text-[0.7rem] font-bold uppercase tracking-[0.12em] hover:underline ${className}`}
    >
      {categoryLabel(n.category)}
    </a>
  );
}

function PickBadge() {
  return (
    <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-primary">
      Editor&apos;s pick
    </span>
  );
}

/** Publisher, date and reading time. */
function Meta({
  n,
  dark = false,
  compact = false,
}: {
  n: NewsCard;
  dark?: boolean;
  /** Small cards: publisher and date only, so the line does not wrap. */
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${
        dark ? "text-white/65" : "text-muted-foreground"
      }`}
    >
      <span className={`font-semibold ${dark ? "text-white" : "text-foreground"}`}>
        {n.sourceName}
      </span>
      <Dot />
      <NewsDate n={n} ageClassName={dark ? "text-white/90" : "text-primary"} />
      {n.readMinutes && !compact ? (
        <>
          <Dot />
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Clock aria-hidden className="h-3 w-3" />
            {n.readMinutes} min read
          </span>
        </>
      ) : null}
    </div>
  );
}

function SectionRule({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <h2
        id={id}
        className="shrink-0 text-xs font-bold uppercase tracking-[0.16em] text-foreground"
      >
        {children}
      </h2>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}

const CARD_BASE =
  "group relative overflow-hidden rounded-lg border border-border bg-card shadow-card transition duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_18px_40px_-24px_rgb(40_30_110/0.45)] motion-reduce:transition-none motion-reduce:hover:translate-y-0";

/** The headline link; its ::after covers the whole card so the card is one click target (category link stays on top). */
function HeadlineLink({ n, className = "" }: { n: NewsCard; className?: string }) {
  return (
    <a
      href={newsArticlePath(n.slug)}
      className={`after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-primary ${className}`}
    >
      {n.title}
    </a>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Cards

/**
 * A news card. `feature` makes a larger card (secondary stories). `lead` and `wide` span both grid columns and lay out
 * image and text side by side from md up, so a grid never ends in a half-empty row.
 */
export function NewsCardView({
  n,
  lead = false,
  wide = false,
  feature = false,
}: {
  n: NewsCard;
  lead?: boolean;
  wide?: boolean;
  feature?: boolean;
}) {
  const across = lead || wide;
  const big = lead || feature;
  return (
    <article
      className={`${CARD_BASE} flex flex-col ${across ? "sm:col-span-2 md:grid md:grid-cols-2" : ""}`}
    >
      <NewsImage
        src={n.imageUrl}
        category={n.category}
        seed={n.slug}
        zoom
        className={
          across
            ? "aspect-[16/9] w-full md:aspect-auto md:h-full md:min-h-[16rem]"
            : "aspect-[16/9] w-full"
        }
        eager={lead}
      />
      <div className={`flex flex-1 flex-col ${big ? "gap-3 p-5 sm:p-6" : "gap-2 p-4 sm:p-5"}`}>
        <div className="flex flex-wrap items-center gap-2">
          <Kicker n={n} />
          {n.featured && <PickBadge />}
        </div>
        <h3
          className={`font-bold leading-snug tracking-tight text-foreground transition-colors group-hover:text-primary ${
            lead
              ? "text-2xl sm:text-[1.7rem]"
              : big
                ? "text-xl sm:text-[1.4rem]"
                : wide
                  ? "text-lg"
                  : "text-[1.05rem]"
          }`}
        >
          <HeadlineLink n={n} />
        </h3>
        <p
          className={`text-foreground/70 ${big ? "text-[0.95rem] leading-relaxed" : "line-clamp-3 text-sm leading-relaxed"}`}
        >
          {n.description}
        </p>
        <div className="mt-auto pt-2">
          <Meta n={n} compact={!big && !across} />
        </div>
      </div>
    </article>
  );
}

/** A compact horizontal story for the "river" list and search results. */
function NewsRiverItem({ n }: { n: NewsCard }) {
  return (
    <article className="group relative grid grid-cols-[minmax(0,1fr)_7rem] gap-4 border-b border-border py-5 first:pt-0 last:border-b-0 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <NewsImage
        src={n.imageUrl}
        category={n.category}
        seed={n.slug}
        zoom
        className="order-last aspect-[16/9] w-full self-start rounded-md sm:order-first"
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Kicker n={n} />
          {n.featured && <PickBadge />}
        </div>
        <h3 className="text-base font-bold leading-snug tracking-tight transition-colors group-hover:text-primary sm:text-lg">
          <HeadlineLink n={n} />
        </h3>
        <p className="line-clamp-2 hidden text-sm leading-relaxed text-foreground/70 sm:block">
          {n.description}
        </p>
        <div className="mt-1">
          <Meta n={n} compact />
        </div>
      </div>
    </article>
  );
}

/** Publisher initial and name (the source indicator), optionally with the date. */
function Source({ n, date = true }: { n: NewsCard; date?: boolean }) {
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        className="grid h-[1.15rem] w-[1.15rem] shrink-0 place-items-center rounded-full bg-gradient-primary font-display text-[0.55rem] font-bold text-primary-foreground"
      >
        {n.sourceName.trim().charAt(0).toUpperCase()}
      </span>
      <span className="font-semibold text-foreground">{n.sourceName}</span>
      {date && (
        <>
          <Dot />
          <NewsDate n={n} />
        </>
      )}
    </span>
  );
}

/**
 * The featured story: one clearly labelled card in the style of the homepage's featured section (gradient label, soft
 * panel), so it reads as "the story we picked", not as another feed. Its category appears as a quiet tag only.
 */
function FeaturedStory({ n, why }: { n: NewsCard; why: string }) {
  return (
    <section
      aria-labelledby="top-story"
      className="rounded-3xl border border-primary/15 bg-gradient-to-br from-secondary via-background to-background p-4 shadow-soft sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="top-story"
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-primary px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary-foreground shadow-soft"
        >
          <Star aria-hidden className="h-3.5 w-3.5 fill-current" />
          Featured story
        </h2>
        <span className="text-xs font-medium text-muted-foreground">{why}</span>
      </div>
      <article className="group relative mt-4 grid gap-5 md:grid-cols-2 md:items-center md:gap-8 lg:grid-cols-1 xl:grid-cols-2">
        <a
          href={newsArticlePath(n.slug)}
          tabIndex={-1}
          aria-hidden
          className="block overflow-hidden rounded-2xl"
        >
          <NewsImage
            src={n.imageUrl}
            category={n.category}
            seed={n.slug}
            eager
            large
            zoom
            className="aspect-video w-full"
          />
        </a>
        <div className="min-w-0">
          <a
            href={newsCategoryPath(n.category)}
            className="relative z-10 inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground hover:text-primary"
          >
            {categoryLabel(n.category)}
          </a>
          <h3 className="mt-3 text-balance font-display text-[1.4rem] font-bold leading-[1.2] tracking-[-0.01em] lg:text-[1.75rem]">
            <a href={newsArticlePath(n.slug)} className="hover:text-primary">
              {n.title}
            </a>
          </h3>
          <p className="mt-2 line-clamp-3 text-[0.92rem] leading-relaxed text-foreground/75 lg:line-clamp-4">
            {n.description}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Source n={n} />
            {n.readMinutes ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock aria-hidden className="h-3 w-3" />
                {n.readMinutes} min read
              </span>
            ) : null}
          </div>
          <a
            href={newsArticlePath(n.slug)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
          >
            Read article <ArrowRight aria-hidden className="h-4 w-4" />
            <span className="sr-only">: {n.title}</span>
          </a>
        </div>
      </article>
    </section>
  );
}

/** A compact story card for the section grids. */
function NewsTile({ n }: { n: NewsCard }) {
  return (
    <article className={`group ${CARD} ${CARD_HOVER}`}>
      <NewsImage
        src={n.imageUrl}
        category={n.category}
        seed={n.slug}
        zoom
        className="aspect-[16/9] w-full rounded-xl"
      />
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <Kicker n={n} className="text-primary" />
        {n.featured && <PickBadge />}
      </div>
      <h3 className="mt-2 line-clamp-3 font-display text-base font-semibold leading-snug transition-colors group-hover:text-primary sm:text-[1.02rem]">
        <HeadlineLink n={n} />
      </h3>
      <div className="mt-auto pt-3">
        <Source n={n} />
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Navigation, search, pagination

function Pager({
  base,
  page,
  hasMore,
  q,
}: {
  base: string;
  page: number;
  hasMore: boolean;
  q: string;
}) {
  if (page === 1 && !hasMore) return null;
  const href = (p: number) => {
    const s = new URLSearchParams();
    if (q) s.set("q", q);
    if (p > 1) s.set("page", String(p));
    const qs = s.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const cls =
    "inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-background px-5 py-2.5 text-sm font-bold text-primary transition hover:bg-secondary";
  return (
    <nav
      aria-label="Pagination"
      className="mt-12 flex items-center justify-between gap-3 border-t border-border pt-6"
    >
      {page > 1 ? (
        <a href={href(page - 1)} rel="prev" className={cls}>
          <ChevronLeft aria-hidden className="h-4 w-4" /> Newer news
        </a>
      ) : (
        <span />
      )}
      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Page {page}
      </span>
      {hasMore ? (
        <a href={href(page + 1)} rel="next" className={cls}>
          Older news <ChevronRight aria-hidden className="h-4 w-4" />
        </a>
      ) : (
        <span />
      )}
    </nav>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Sidebar

function SideBox({
  id,
  title,
  icon,
  note,
  children,
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-border bg-card p-5 shadow-card"
    >
      <h2
        id={id}
        className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-foreground"
      >
        {icon}
        {title}
      </h2>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function LatestBox({ items, title }: { items: NewsCard[]; title: string }) {
  return (
    <SideBox id="latest-updates-heading" title={title}>
      <ol className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {items.map((n) => (
          <li key={n.slug} className="group relative border-l border-border pl-4">
            <span
              aria-hidden
              className="absolute -left-[4.5px] top-1.5 h-2 w-2 rounded-full border-2 border-background bg-primary/50 transition-colors group-hover:bg-primary"
            />
            <p className="text-[0.7rem] text-muted-foreground">
              <NewsDate n={n} />
            </p>
            <a
              href={newsArticlePath(n.slug)}
              className="mt-0.5 block text-sm font-semibold leading-snug transition-colors hover:text-primary"
            >
              {n.title}
            </a>
          </li>
        ))}
      </ol>
    </SideBox>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Listing

export const AI_NOTICE =
  "Summaries are written by AI (Google Gemini) from the publisher's own feed and link to the original article. Always check the source for full details.";

/** The top story of a first page: the newest editor's pick, else the newest story with an image among the first few. */
function pickHero(items: NewsCard[]): number {
  const pick = items.findIndex((n) => n.featured);
  if (pick >= 0) return pick;
  const withImage = items.slice(0, 4).findIndex((n) => n.imageUrl);
  return withImage >= 0 ? withImage : 0;
}

/** Age of the newest story, so the page never claims to be fresher than it is. Green within a day, amber after. */
function Freshness({ n }: { n: NewsCard }) {
  const iso = n.sourcePublishedAt ?? n.publishedAt;
  const [fresh, setFresh] = useState<boolean | null>(null);
  useEffect(() => setFresh(Date.now() - new Date(iso).getTime() < 86_400_000), [iso]);
  return (
    <p className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span
        aria-hidden
        className={`h-[7px] w-[7px] rounded-full ${
          fresh === null
            ? "bg-muted-foreground/40"
            : fresh
              ? "bg-[#16a34a] shadow-[0_0_0_3px_#dcfce7]"
              : "bg-[#d97706] shadow-[0_0_0_3px_#fef3c7]"
        }`}
      />
      <span className="font-semibold text-foreground">Newest story</span>
      <NewsDate n={n} ageClassName="text-foreground" />
      <span>· from official sources</span>
    </p>
  );
}

/**
 * The featured story (index into `items`): the newest editor's pick, else the newest story with a real image among the
 * newest eight, else the old top-story rule (`pickHero`); -1 when there is nothing to feature.
 */
export function pickFeatured(items: NewsCard[]): number {
  if (items.length === 0) return -1;
  const pick = items.findIndex((n) => n.featured);
  if (pick >= 0) return pick;
  const withImage = items.slice(0, 8).findIndex((n) => n.imageUrl);
  return withImage >= 0 ? withImage : pickHero(items);
}

export function NewsListing({
  category,
  items,
  trending,
  latest = [],
  counts = {},
  page,
  hasMore,
  q,
}: {
  category: NewsCategory | null;
  items: NewsCard[];
  trending: NewsCard[];
  latest?: NewsCard[];
  counts?: Partial<Record<NewsCategory, number>>;
  page: number;
  hasMore: boolean;
  q: string;
}) {
  const base = category ? newsCategoryPath(category) : NEWS_PATH;
  const label = category ? categoryLabel(category) : null;
  const searching = q !== "";

  // Featured story (first page, no search): picked from this week's Trending on the all-news page, else from this page's
  // own stories. Latest is the page in the reader's order (newest publication first) without the featured story, so it
  // is never shown twice; Older/Newer continue the same order. Search results are a compact list.
  const topSource = category === null && trending.length > 0 ? trending : items;
  const fi = !searching && page === 1 ? pickFeatured(topSource) : -1;
  const featured = fi >= 0 ? topSource[fi]! : null;
  const why = featured?.featured
    ? "Editor's pick"
    : topSource === trending
      ? "Top story this week"
      : `Top story in ${label}`;
  const grid = searching ? [] : items.filter((n) => n.slug !== featured?.slug);
  const river = searching ? items : [];
  const total = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0);
  const rail = [
    {
      label: "All news",
      href: NEWS_PATH,
      active: category === null,
      Icon: Newspaper,
      count: total,
    },
    ...NEWS_CATEGORIES.map((c) => ({
      label: c.label,
      href: newsCategoryPath(c.slug),
      active: category === c.slug,
      Icon: CATEGORY_ART[c.slug].icon,
      count: counts[c.slug] ?? 0,
    })),
  ];

  const newest = latest[0] ?? items[0] ?? null;
  const onPage = new Set(items.map((n) => n.slug));
  const notOnPage = latest.filter((n) => !onPage.has(n.slug));
  // A first page holding a single story (a quiet category) continues with the latest news from every category.
  const fillIn = !searching && page === 1 && items.length === 1 ? notOnPage.slice(0, 4) : [];
  const latestRail = notOnPage.slice(fillIn.length, fillIn.length + 6);
  const latestTitle = category
    ? "Latest across AI News"
    : latest.some((n) => onPage.has(n.slug))
      ? "Earlier updates"
      : "Latest updates";

  return (
    <Page>
      {/* Compact newsroom hero: status line, then the headline beside the search. Categories follow below it. */}
      <section className="agents-hero relative isolate -mt-[5.5rem] overflow-hidden pt-[5.5rem]">
        <div aria-hidden className="agents-glow opacity-50" />
        <HeroDecor theme="news" layout="side" />
        <div className="page-container relative pb-6 pt-[0.4rem] sm:pt-5 lg:pb-8 lg:pt-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <Crumbs
              trail={
                category
                  ? [{ label: "AI News", href: NEWS_PATH }, { label: label! }]
                  : [{ label: "AI News" }]
              }
            />
            {newest && <Freshness n={newest} />}
          </div>
          <div className="mt-2.5 grid items-end gap-[0.9rem] lg:grid-cols-[minmax(0,1fr)_26rem]">
            <div className="min-w-0">
              <h1 className="text-balance font-display text-[1.9rem] font-bold leading-[1.1] tracking-[-0.02em] sm:text-[2.6rem] lg:text-[2.9rem]">
                {category ? (
                  `${label} — AI News`
                ) : (
                  <>
                    AI News <span className="agents-gradient-text">from the source</span>
                  </>
                )}
              </h1>
              <p className="mt-2 max-w-[44rem] text-pretty text-[0.95rem] leading-relaxed text-foreground/75">
                {category ? (
                  `The latest ${label!.toLowerCase()} from official AI company blogs and trusted outlets, summarised.`
                ) : (
                  <>
                    Model releases, tool launches, research and policy from official AI company
                    blogs and trusted outlets
                    <span className="hidden sm:inline">
                      , summarised with a link to every original
                    </span>
                    .
                  </>
                )}
              </p>
            </div>
            <PillSearch
              action={base}
              label="Search AI news"
              placeholder="Search AI news…"
              defaultValue={q}
            />
          </div>
        </div>
      </section>

      <div className="page-container">
        <p className="mt-3.5 flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-primary" />
          <span>{AI_NOTICE}</span>
        </p>

        {/* The category pages' layout: a sticky category rail beside the stories from 1024px;
            below that the sticky category picker (a block wrapper there, so the picker can stick for the whole list). */}
        <div className="mt-5 space-y-6 lg:mt-6 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0">
          <CategoryRail title="Categories" ariaLabel="News categories" items={rail} />
          <div className="min-w-0 space-y-9 lg:space-y-12">
            {featured && <FeaturedStory n={featured} why={why} />}
            <div className="min-w-0">
              {searching && (
                <header className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <h2 className="font-display text-[1.4rem] font-bold tracking-tight sm:text-[1.875rem]">
                      Results for “{q}”
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {items.length === 0
                        ? "No stories match"
                        : `${hasMore || page > 1 ? `Page ${page} · ` : ""}${items.length}${hasMore ? "+" : ""} ${
                            items.length === 1 ? "story" : "stories"
                          }`}
                      {label ? ` in ${label}` : " across all categories"}
                    </p>
                  </div>
                  <div className="flex gap-4 text-sm font-semibold">
                    {category && (
                      <a
                        href={`${NEWS_PATH}?q=${encodeURIComponent(q)}`}
                        className="text-primary hover:underline"
                      >
                        Search all news
                      </a>
                    )}
                    <a href={base} className="text-muted-foreground hover:text-foreground">
                      Clear search
                    </a>
                  </div>
                </header>
              )}

              {items.length === 0 ? (
                <EmptyState
                  icon={<Newspaper aria-hidden />}
                  title={searching ? "No matching news" : "No news here yet"}
                  text={
                    searching
                      ? "Try a shorter search, or browse a category."
                      : "New stories are collected every few hours. Check back soon."
                  }
                />
              ) : (
                <div className="space-y-10 lg:space-y-12">
                  {grid.length > 0 && (
                    <section aria-labelledby="latest-heading">
                      <SectionHead
                        id="latest-heading"
                        title={`${label ? `Latest in ${label}` : "Latest AI news"}${page > 1 ? ` · Page ${page}` : ""}`}
                        text="Newest first by the publisher's own date, each linking to the original."
                      />
                      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {grid.map((n) => (
                          <NewsTile key={n.slug} n={n} />
                        ))}
                      </div>
                    </section>
                  )}
                  {fillIn.length > 0 && (
                    <section aria-labelledby="across-news">
                      <SectionHead
                        id="across-news"
                        title="Latest across AI News"
                        text={`That's the only ${label ? label.toLowerCase() : "AI news"} story so far. More from other categories:`}
                      />
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        {fillIn.map((n) => (
                          <NewsTile key={n.slug} n={n} />
                        ))}
                      </div>
                    </section>
                  )}
                  {river.length > 0 && (
                    <section aria-labelledby={searching ? undefined : "more-news"}>
                      {!searching && <SectionHead id="more-news" title="More stories" />}
                      <div className={searching ? "" : "mt-4"}>
                        {river.map((n) => (
                          <NewsRiverItem key={n.slug} n={n} />
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
              <Pager base={base} page={page} hasMore={hasMore} q={q} />
            </div>
            {latestRail.length > 0 && (
              <aside>
                <LatestBox items={latestRail} title={latestTitle} />
              </aside>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Article page

export function NewsArticleView({ a, related }: { a: NewsDetail; related: NewsCard[] }) {
  const paragraphs = a.summary.split(/\n\s*\n/).filter(Boolean);
  const minutes = Math.max(1, Math.round(wordCount(a.summary) / 220));
  return (
    <Page>
      <section className="bg-hero">
        <div className={`${ARTICLE_FRAME} pb-8 pt-10 sm:pt-12`}>
          <Crumbs
            trail={[
              { label: "AI News", href: NEWS_PATH },
              { label: categoryLabel(a.category), href: newsCategoryPath(a.category) },
              { label: a.title },
            ]}
          />
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <a
              href={newsCategoryPath(a.category)}
              className="text-xs font-bold uppercase tracking-[0.14em] text-primary hover:underline"
            >
              {categoryLabel(a.category)}
            </a>
            {a.featured && <PickBadge />}
          </div>
          <h1 className="mt-3 text-3xl font-bold leading-[1.15] tracking-tight sm:text-4xl lg:text-[2.75rem]">
            {a.title}
          </h1>
          {a.description && (
            <p className="mt-4 max-w-3xl text-lg leading-relaxed text-foreground/70">
              {a.description}
            </p>
          )}
          <div className="mt-6 flex flex-col gap-4 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Source: <span className="font-semibold text-foreground">{a.sourceName}</span>
              {a.sourcePublishedAt ? ` · Published ${formatDate(a.sourcePublishedAt)}` : ""} ·
              Summarised {formatDate(a.publishedAt > a.collectedAt ? a.publishedAt : a.collectedAt)}{" "}
              · {minutes} min read
            </p>
            <a
              href={a.canonicalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
            >
              Read the original on {a.sourceName} <ArrowUpRight aria-hidden className="h-4 w-4" />
            </a>
          </div>
        </div>
      </section>
      <div className={`${ARTICLE_FRAME} pb-20 pt-8`}>
        <NewsImage
          src={a.imageUrl}
          category={a.category}
          seed={a.slug}
          className="mb-8 aspect-[16/9] max-h-[28rem] w-full rounded-lg border border-border"
          eager
          large
        />
        <div className={ARTICLE_GRID}>
          <div className="min-w-0">
            <div
              role="note"
              className="mb-8 flex items-start gap-2 rounded-md border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
            >
              <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                <strong>AI-generated summary.</strong> This summary was written by AI (Google
                Gemini) using only the text {a.sourceName} published in its feed. It may omit
                details; read the{" "}
                <a
                  href={a.canonicalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-primary underline"
                >
                  original article
                </a>{" "}
                for the full story.
              </span>
            </div>
            <article className="space-y-5 break-words text-lg leading-[1.75] text-foreground/90">
              {paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </article>
            <p className="mt-8 text-sm text-muted-foreground">
              Original source:{" "}
              <a
                href={a.canonicalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-primary hover:underline"
              >
                {a.sourceName}
              </a>
              . TryAITools is not affiliated with {a.sourceName}; all trademarks belong to their
              owners.
            </p>
          </div>
          {/* key takeaways and topics: beside the story from lg, after it below lg */}
          <aside className={`mt-10 lg:mt-0 ${ARTICLE_ASIDE}`}>
            {a.takeaways.length > 0 && (
              <section
                aria-labelledby="takeaways"
                className="rounded-3xl border border-primary/10 border-l-4 border-l-primary bg-card/80 p-5 shadow-card backdrop-blur"
              >
                <h2
                  id="takeaways"
                  className="text-xs font-bold uppercase tracking-[0.16em] text-foreground"
                >
                  Key takeaways
                </h2>
                <ul className="mt-4 list-disc space-y-2 pl-5 marker:text-primary">
                  {a.takeaways.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </section>
            )}
            {(a.tags.length > 0 || a.companies.length > 0) && (
              <div aria-label="Topics" className={`flex flex-wrap gap-2 ${ARTICLE_ASIDE_CARD}`}>
                {[...new Set([...a.companies, ...a.products, ...a.tags])].slice(0, 12).map((t) => (
                  <a
                    key={t}
                    href={`${NEWS_PATH}?q=${encodeURIComponent(t)}`}
                    rel="nofollow"
                    className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-semibold text-muted-foreground transition hover:border-primary/40 hover:text-primary"
                  >
                    {t}
                  </a>
                ))}
              </div>
            )}
          </aside>
        </div>
        {related.length > 0 && (
          <section aria-labelledby="related-news" className="mt-14">
            <SectionRule id="related-news">Related news</SectionRule>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((n) => (
                <NewsCardView key={n.slug} n={n} />
              ))}
            </div>
          </section>
        )}
        <a
          href={NEWS_PATH}
          className="mt-10 inline-flex text-sm font-semibold text-primary hover:underline"
        >
          ← All AI News
        </a>
      </div>
    </Page>
  );
}

export function NewsNotFound() {
  return (
    <Page>
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-3xl font-bold">Article not found</h1>
        <p className="mt-3 text-muted-foreground">
          It may have been removed or is no longer available.
        </p>
        <a
          href={NEWS_PATH}
          className="mt-6 inline-flex rounded-md bg-gradient-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-soft"
        >
          Read the latest AI news
        </a>
      </div>
    </Page>
  );
}

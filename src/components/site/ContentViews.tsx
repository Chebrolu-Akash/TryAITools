// Public views of the content sections: listing grids with client-side filters, and the detail page layout. Data comes
// from src/lib/content (public fields only). Every affiliate or sponsor link is rel="sponsored nofollow" and opens in a
// new tab; every sponsored page and card says so in words, not only by colour.
import { ArrowUpRight, Clock, Info } from "lucide-react";
import { useState, type ReactNode } from "react";
import { headingOutline, MarkdownView } from "@/components/admin/MarkdownView";
import {
  ARTICLE_ASIDE,
  ARTICLE_ASIDE_CARD,
  ARTICLE_FRAME,
  ARTICLE_GRID,
} from "@/components/site/article-layout";
import { Page } from "@/components/site/Layout";
import { Crumbs } from "@/components/site/SectionLanding";
import {
  learnPathOf,
  LEVELS,
  type LearnKind,
  type TutorialCard,
  type CourseCard,
  type PublicImage,
} from "@/lib/content/model";

export const SPONSORED_REL = "sponsored nofollow noopener noreferrer";
const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
};

export function Img({
  image,
  className,
  eager,
}: {
  image: PublicImage | null;
  className: string;
  eager?: boolean;
}) {
  if (!image)
    return (
      <div aria-hidden className={`${className} bg-gradient-to-br from-secondary to-primary/20`} />
    );
  return (
    <img
      src={image.url}
      alt={image.alt}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={`${className} object-cover`}
    />
  );
}

export function AffiliateButton({
  href,
  children,
  subtle,
}: {
  href: string;
  children: ReactNode;
  subtle?: boolean;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel={SPONSORED_REL}
      className={
        subtle
          ? "inline-flex items-center gap-1 rounded-full bg-secondary px-4 py-2 text-sm font-bold text-primary transition hover:bg-primary/15"
          : "inline-flex items-center gap-1.5 rounded-full bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
      }
    >
      {children}
      <ArrowUpRight aria-hidden className="h-4 w-4" />
    </a>
  );
}

export function SponsoredBadge({ label = "Sponsored" }: { label?: string }) {
  return (
    <span className="inline-flex rounded-md bg-[#FFF1D6] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#7A4A00]">
      {label}
    </span>
  );
}

const chip = "rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold text-secondary-foreground";

function Toggle({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`inline-flex min-h-10 items-center rounded-full border px-4 py-2 text-sm xl:min-h-0 font-semibold transition ${
            value === v
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-foreground/80 hover:border-primary/40"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const Grid = ({ children, narrow }: { children: ReactNode; narrow?: boolean }) => (
  <div
    className={`grid gap-5 ${narrow ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"}`}
  >
    {children}
  </div>
);
const Wrap = ({ children }: { children: ReactNode }) => (
  <div className="page-container space-y-10 pb-20 pt-10">{children}</div>
);
const NoMatch = () => (
  <p className="rounded-2xl border border-dashed border-primary/25 bg-secondary px-6 py-10 text-center text-muted-foreground">
    Nothing matches this filter yet.
  </p>
);

// ------------------------------------------------------------------ AI Learning Hub (courses, books, tutorials)

const uniq = (xs: (string | null | undefined)[]) =>
  [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
const opts = (all: string, xs: string[]): [string, string][] => [
  ["all", all],
  ...xs.map((x): [string, string] => [x, x]),
];
const priceOk = (price: string, isFree: boolean) =>
  price === "any" || (price === "free" ? isFree : !isFree);
const PRICE_OPTIONS: [string, string][] = [
  ["any", "Free & paid"],
  ["free", "Free"],
  ["paid", "Paid"],
];

/** The filters row: only the groups the data can support (a group with one choice is hidden). */
function FilterBar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-5 gap-y-3">{children}</div>;
}

export function CourseCardView({ c }: { c: CourseCard }) {
  return (
    <article className="tool-card overflow-hidden p-0">
      <Img image={c.image} className="h-36 w-full" />
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex flex-wrap gap-1.5">
          <span className={chip}>{LEVELS[c.level]}</span>
          {c.format && <span className={chip}>{c.format}</span>}
          {c.isFree && <span className={chip}>Free</span>}
        </div>
        <h3 className="text-base font-bold leading-snug">
          <a href={learnPathOf("course", c.slug)} className="hover:text-primary">
            {c.title}
          </a>
        </h3>
        {c.summary && <p className="line-clamp-2 text-sm text-foreground/75">{c.summary}</p>}
        <p className="text-xs text-muted-foreground">
          {[c.provider, c.duration].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="font-bold">{c.price}</span>
          <a
            href={learnPathOf("course", c.slug)}
            className="text-sm font-semibold text-primary hover:underline"
          >
            Details
          </a>
        </div>
      </div>
    </article>
  );
}

export function BookCardView({ b }: { b: CourseCard }) {
  return (
    <article className="flex flex-col gap-2.5">
      <a href={learnPathOf("book", b.slug)} className="block" tabIndex={-1} aria-hidden>
        {b.image ? (
          <Img image={b.image} className="aspect-[2/3] w-full rounded-2xl shadow-soft" />
        ) : (
          <div className="flex aspect-[2/3] flex-col justify-end rounded-2xl bg-gradient-to-br from-[#2E2A6E] to-primary p-4 text-primary-foreground shadow-soft">
            <span className="text-lg font-semibold leading-tight">{b.title}</span>
            {b.provider && <span className="mt-1 text-xs opacity-80">{b.provider}</span>}
          </div>
        )}
      </a>
      <h3 className="text-sm font-bold">
        <a href={learnPathOf("book", b.slug)} className="hover:text-primary">
          {b.title}
        </a>
      </h3>
      <p className="text-xs text-muted-foreground">
        {[b.provider, b.isFree ? "Free" : b.price].filter(Boolean).join(" · ")}
      </p>
      {b.summary && <p className="line-clamp-2 text-xs text-foreground/70">{b.summary}</p>}
    </article>
  );
}

export function TutorialCardView({ t }: { t: TutorialCard }) {
  return (
    <article className="tool-card overflow-hidden p-0">
      <Img image={t.image} className="h-32 w-full" />
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex flex-wrap gap-1.5">
          <span className={chip}>{LEVELS[t.difficulty]}</span>
          {t.format && <span className={chip}>{t.format}</span>}
          {t.isFree && <span className={chip}>Free</span>}
        </div>
        <h3 className="text-base font-bold leading-snug">
          <a href={learnPathOf("tutorial", t.slug)} className="hover:text-primary">
            {t.title}
          </a>
        </h3>
        {t.summary && <p className="line-clamp-2 text-sm text-foreground/75">{t.summary}</p>}
        <p className="mt-auto pt-2 text-xs text-muted-foreground">
          {[t.author, t.duration].filter(Boolean).join(" · ")}
        </p>
      </div>
    </article>
  );
}

export function CoursesList({ items }: { items: CourseCard[] }) {
  const [level, setLevel] = useState("any");
  const [price, setPrice] = useState("any");
  const [topic, setTopic] = useState("all");
  const levels = uniq(items.map((c) => c.level));
  const topics = uniq(items.flatMap((c) => c.topics));
  const hasBoth = items.some((c) => c.isFree) && items.some((c) => !c.isFree);
  const shown = items.filter(
    (c) =>
      (level === "any" || c.level === level) &&
      priceOk(price, c.isFree) &&
      (topic === "all" || c.topics.includes(topic)),
  );
  const filtered = level !== "any" || price !== "any" || topic !== "all";
  const pick = filtered ? undefined : shown.find((c) => c.featured);
  const rest = shown.filter((c) => c !== pick);
  return (
    <Wrap>
      <FilterBar>
        {levels.length > 1 && (
          <Toggle
            label="Level"
            value={level}
            onChange={setLevel}
            options={[
              ["any", "Any level"],
              ...levels.map((l): [string, string] => [l, LEVELS[l] ?? l]),
            ]}
          />
        )}
        {hasBoth && (
          <Toggle label="Price" value={price} onChange={setPrice} options={PRICE_OPTIONS} />
        )}
        {topics.length > 1 && (
          <Toggle
            label="Topic"
            value={topic}
            onChange={setTopic}
            options={opts("All topics", topics)}
          />
        )}
      </FilterBar>
      {shown.length === 0 && <NoMatch />}
      {pick && (
        <article className="flex flex-wrap gap-7 rounded-3xl border border-primary/15 bg-secondary/60 p-6 sm:p-7">
          <Img image={pick.image} className="min-h-52 flex-[1_1_300px] rounded-2xl" eager />
          <div className="flex flex-[2_1_380px] flex-col justify-center gap-2.5">
            <span className="self-start rounded-full bg-background px-3 py-1 text-xs font-bold uppercase tracking-wide text-primary">
              Featured course
            </span>
            <h2 className="text-3xl font-bold">
              <a href={learnPathOf("course", pick.slug)} className="hover:text-primary">
                {pick.title}
              </a>
            </h2>
            <p className="text-sm text-muted-foreground">
              {[pick.provider, pick.format, pick.duration, LEVELS[pick.level]]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {pick.summary && <p className="text-foreground/80">{pick.summary}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <a
                href={learnPathOf("course", pick.slug)}
                className="inline-flex items-center rounded-full bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
              >
                See the course
              </a>
              {pick.price && <span className="text-xl font-bold">{pick.price}</span>}
            </div>
          </div>
        </article>
      )}
      {rest.length > 0 && (
        <Grid>
          {rest.map((c) => (
            <CourseCardView key={c.slug} c={c} />
          ))}
        </Grid>
      )}
    </Wrap>
  );
}

export function BooksList({ items }: { items: CourseCard[] }) {
  const [topic, setTopic] = useState("all");
  const [author, setAuthor] = useState("all");
  const [price, setPrice] = useState("any");
  const topics = uniq(items.flatMap((b) => b.topics));
  const authors = uniq(items.map((b) => b.provider));
  const hasBoth = items.some((b) => b.isFree) && items.some((b) => !b.isFree);
  const shown = items.filter(
    (b) =>
      (topic === "all" || b.topics.includes(topic)) &&
      (author === "all" || b.provider === author) &&
      priceOk(price, b.isFree),
  );
  return (
    <Wrap>
      <FilterBar>
        {topics.length > 1 && (
          <Toggle
            label="Topic"
            value={topic}
            onChange={setTopic}
            options={opts("All topics", topics)}
          />
        )}
        {authors.length > 1 && (
          <label className="text-sm font-semibold">
            <span className="sr-only">Author</span>
            <select
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="rounded-full border border-border bg-background px-4 py-2 text-sm"
            >
              <option value="all">All authors</option>
              {authors.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        )}
        {hasBoth && (
          <Toggle label="Price" value={price} onChange={setPrice} options={PRICE_OPTIONS} />
        )}
      </FilterBar>
      {shown.length === 0 ? (
        <NoMatch />
      ) : (
        <Grid narrow>
          {shown.map((b) => (
            <BookCardView key={b.slug} b={b} />
          ))}
        </Grid>
      )}
    </Wrap>
  );
}

export function TutorialsList({ items }: { items: TutorialCard[] }) {
  const [difficulty, setDifficulty] = useState("any");
  const [topic, setTopic] = useState("all");
  const levels = (["beginner", "intermediate", "advanced"] as const).filter((d) =>
    items.some((t) => t.difficulty === d),
  );
  const topics = uniq(items.flatMap((t) => t.topics));
  const shown = items.filter(
    (t) =>
      (difficulty === "any" || t.difficulty === difficulty) &&
      (topic === "all" || t.topics.includes(topic)),
  );
  return (
    <Wrap>
      <FilterBar>
        {levels.length > 1 && (
          <Toggle
            label="Difficulty"
            value={difficulty}
            onChange={setDifficulty}
            options={[
              ["any", "Any difficulty"],
              ...levels.map((l): [string, string] => [l, LEVELS[l]!]),
            ]}
          />
        )}
        {topics.length > 1 && (
          <Toggle
            label="Topic"
            value={topic}
            onChange={setTopic}
            options={opts("All topics", topics)}
          />
        )}
      </FilterBar>
      {shown.length === 0 ? (
        <NoMatch />
      ) : (
        <Grid>
          {shown.map((t) => (
            <TutorialCardView key={t.slug} t={t} />
          ))}
        </Grid>
      )}
    </Wrap>
  );
}

/** "More …" links at the bottom of a Learning Hub detail page. */
export function RelatedResources({
  title,
  items,
}: {
  title: string;
  items: { kind: LearnKind; slug: string; title: string; meta: string }[];
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title} className="mt-12 border-t border-border pt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-3">
        {items.map((r) => (
          <li key={r.slug}>
            <a
              href={learnPathOf(r.kind, r.slug)}
              className="block h-full rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40 hover:shadow-soft"
            >
              <span className="font-semibold">{r.title}</span>
              {r.meta && <span className="mt-1 block text-xs text-muted-foreground">{r.meta}</span>}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ detail page

export function ContentDetailPage({
  section,
  title,
  badges,
  meta,
  lead,
  actions,
  image,
  notice,
  body,
  sponsored,
  aside,
  parents = [],
  related,
  article = false,
}: {
  /** Article pages (blog, guest articles) use the shared article layout (`article-layout.ts`). */
  article?: boolean;
  section: { label: string; href: string };
  /** breadcrumb levels between the site and `section` (e.g. the Learning Hub) */
  parents?: { label: string; href: string }[];
  related?: ReactNode;
  title: string;
  badges?: ReactNode;
  meta?: ReactNode;
  lead?: string | null;
  actions?: ReactNode;
  image: PublicImage | null;
  notice?: ReactNode;
  body: string;
  sponsored: boolean;
  aside?: ReactNode;
}) {
  // Article pages use the tool pages' frame with a body column and an "On this page" aside; break-words on the body
  // keeps long URLs from widening the page on phones.
  const frame = article ? ARTICLE_FRAME : "mx-auto max-w-5xl page-x";
  const outline = article
    ? headingOutline(body).filter((h) => h.text.toLowerCase() !== title.trim().toLowerCase())
    : [];
  const back = (
    <a
      href={section.href}
      className="mt-10 inline-flex text-sm font-semibold text-primary hover:underline"
    >
      ← All {section.label}
    </a>
  );
  return (
    <Page>
      <section className="bg-hero pb-10 pt-14">
        <div className={frame}>
          <Crumbs trail={[...parents, section, { label: title }]} />
          {badges && <div className="mt-5 flex flex-wrap items-center gap-2">{badges}</div>}
          <h1 className="mt-3 text-4xl font-bold sm:text-5xl">{title}</h1>
          {meta && <div className="mt-3 text-sm text-muted-foreground">{meta}</div>}
          {lead && <p className="mt-4 max-w-3xl text-lg text-foreground/80">{lead}</p>}
          {actions && <div className="mt-6 flex flex-wrap items-center gap-3">{actions}</div>}
          {notice && (
            <p className="mt-5 flex items-start gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
              <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{notice}</span>
            </p>
          )}
        </div>
      </section>
      <div className={`${frame} pb-20 pt-8`}>
        {image && (
          <Img
            image={image}
            className="mb-8 max-h-[28rem] w-full rounded-3xl border border-border"
            eager
          />
        )}
        {article ? (
          <div className={ARTICLE_GRID}>
            <div className="min-w-0">
              {aside}
              {body.trim() && (
                <article className="break-words">
                  <MarkdownView source={body} sponsored={sponsored} />
                </article>
              )}
              {related}
              {back}
            </div>
            {/* reading aids only: hidden below lg, where the body is a single column */}
            <aside className={`hidden lg:block ${ARTICLE_ASIDE}`}>
              {outline.length >= 2 && (
                <nav aria-label="On this page" className={ARTICLE_ASIDE_CARD}>
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    On this page
                  </p>
                  <ol className="mt-3 space-y-1 border-l border-primary/15">
                    {outline.map((h) => (
                      <li key={h.id}>
                        <a
                          href={`#${h.id}`}
                          className="-ml-px block border-l-2 border-transparent py-1 pl-3 text-sm leading-snug text-foreground/75 transition-colors hover:border-primary hover:text-primary"
                        >
                          {h.text}
                        </a>
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <div className={ARTICLE_ASIDE_CARD}>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Keep reading
                </p>
                <a
                  href={section.href}
                  className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
                >
                  All {section.label} →
                </a>
              </div>
            </aside>
          </div>
        ) : (
          <>
            {aside}
            {body.trim() && (
              <article className="max-w-3xl break-words">
                <MarkdownView source={body} sponsored={sponsored} />
              </article>
            )}
            {related}
            {back}
          </>
        )}
      </div>
    </Page>
  );
}

export const Minutes = ({ n }: { n: number }) => (
  <span className="inline-flex items-center gap-1">
    <Clock aria-hidden className="h-3.5 w-3.5" /> {n} min read
  </span>
);
export { fmt as formatDate };

export function ContentNotFound({
  what,
  href,
  back,
}: {
  what: string;
  href: string;
  back: string;
}) {
  return (
    <Page>
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-3xl font-bold">{what} not found</h1>
        <p className="mt-3 text-muted-foreground">
          It may have been moved or is no longer available.
        </p>
        <a
          href={href}
          className="mt-6 inline-flex rounded-full bg-gradient-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-soft"
        >
          {back}
        </a>
      </div>
    </Page>
  );
}

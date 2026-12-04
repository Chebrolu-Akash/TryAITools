// The section landing pages built on the design board v2 (LandingViews): Blog (/blog) and Guest Articles
// (/guest-articles); AI Gadgets and the AI Learning Hub are directories in DirectoryLandings.tsx. Everything shown
// comes from the published rows the routes load; a section with no entries says so plainly instead of sample content.
import {
  ArrowRight,
  BookOpen,
  Info,
  Megaphone,
  ShieldCheck,
  Split,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { formatDate, Img, SponsoredBadge } from "@/components/site/ContentViews";
import {
  Band,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD,
  CARD_HOVER,
  ChipGroup,
  EmptyState,
  KICKER,
  LandingHero,
  SectionHead,
} from "@/components/site/LandingViews";
import { Page } from "@/components/site/Layout";
import { type GuestCard, type PostCard } from "@/lib/content/model";

const Section = ({ children, tight }: { children: ReactNode; tight?: boolean }) => (
  <div className={tight ? "pt-5 lg:pt-8" : "pt-9 lg:pt-[3.25rem]"}>{children}</div>
);
const countBy = <T,>(xs: T[], key: (x: T) => string | null | undefined) => {
  const m = new Map<string, number>();
  for (const x of xs) {
    const k = key(x);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
};
const initial = (s: string) => s.trim().charAt(0).toUpperCase() || "T";

// ------------------------------------------------------------------ Blog

function Byline({ name, date, minutes }: { name: string; date: string; minutes: number }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span
        aria-hidden
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-lavender font-display text-[0.7rem] font-bold text-primary"
      >
        {initial(name)}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-foreground">{name}</span>
        {[formatDate(date), `${minutes} min read`].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}

export function BlogLanding({ items }: { items: PostCard[] }) {
  const [tag, setTag] = useState("all");
  const tags = [
    ...countBy(
      items.flatMap((p) => p.tags),
      (x) => x,
    ),
  ]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  // "All topics": the newest post as the featured split card, the rest below; a topic: every matching post in the grid.
  const lead = tag === "all" ? items[0] : undefined;
  const rest = tag === "all" ? items.slice(1) : items.filter((p) => p.tags.includes(tag));
  const author = (p: PostCard) => p.author ?? "TryAITools team";
  return (
    <Page>
      <LandingHero
        variant="compact"
        softGlow
        decor="blog"
        crumbs={[{ label: "Blog" }]}
        title="The TryAITools"
        accent="Blog"
        lead="Guides, comparisons and news about AI tools from the TryAITools team."
      />
      <div className="page-container">
        <div className="mx-auto max-w-[84rem]">
          {items.length === 0 ? (
            <Section tight>
              <EmptyState
                icon={<BookOpen aria-hidden />}
                title="No posts yet"
                text="Our first guides and comparisons are being written."
              >
                <a href="/" className={`${BTN_PRIMARY} mt-4`}>
                  Browse AI tools <ArrowRight aria-hidden className="h-4 w-4" />
                </a>
              </EmptyState>
            </Section>
          ) : (
            <>
              {lead && (
                <Section tight>
                  <article className="group relative grid overflow-hidden rounded-2xl border border-border bg-background shadow-card lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                    <Img image={lead.image} className="aspect-[16/9] w-full lg:h-full" eager />
                    <div className="flex flex-col justify-center gap-3 p-5 lg:p-8">
                      <span className={KICKER}>
                        Latest{lead.tags[0] ? ` · ${lead.tags[0]}` : ""}
                      </span>
                      <h2 className="font-display text-[1.4rem] font-bold leading-tight tracking-[-0.01em] sm:text-[1.875rem]">
                        <a href={`/blog/${lead.slug}`} className="hover:text-primary">
                          {lead.title}
                        </a>
                      </h2>
                      {lead.excerpt && (
                        <p className="text-[0.95rem] leading-relaxed text-foreground/75">
                          {lead.excerpt}
                        </p>
                      )}
                      <Byline name={author(lead)} date={lead.publishedAt} minutes={lead.minutes} />
                      <a href={`/blog/${lead.slug}`} className={`${BTN_PRIMARY} mt-1 w-fit`}>
                        Read the article <ArrowRight aria-hidden className="h-4 w-4" />
                      </a>
                    </div>
                  </article>
                </Section>
              )}
              {(rest.length > 0 || tag !== "all") && (
                <Section>
                  <SectionHead title={tag === "all" ? "Latest articles" : `Articles on ${tag}`} />
                  {tags.length > 1 && (
                    <ChipGroup
                      label="Blog topics"
                      value={tag}
                      onChange={setTag}
                      className="mt-4"
                      options={[
                        ["all", "All topics", items.length],
                        ...tags.map(([x, n]): [string, string, number] => [x, x, n]),
                      ]}
                    />
                  )}
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {rest.map((p) => (
                      <article key={p.slug} className={`${CARD} ${CARD_HOVER}`}>
                        <Img image={p.image} className="aspect-[16/9] w-full rounded-xl" />
                        {p.tags[0] && <span className={`${KICKER} mt-3.5`}>{p.tags[0]}</span>}
                        <h3 className="mt-2 font-display text-[1.05rem] font-semibold leading-snug">
                          <a href={`/blog/${p.slug}`} className="hover:text-primary">
                            {p.title}
                          </a>
                        </h3>
                        {p.excerpt && (
                          <p className="mt-1.5 line-clamp-2 text-sm text-foreground/75">
                            {p.excerpt}
                          </p>
                        )}
                        <div className="mt-auto pt-4">
                          <Byline name={author(p)} date={p.publishedAt} minutes={p.minutes} />
                        </div>
                      </article>
                    ))}
                  </div>
                </Section>
              )}
            </>
          )}
          <Band
            title="How we write"
            text="We research before we recommend, link to our sources and update posts when tools change. Sponsored content lives in Guest Articles, never here."
          >
            <a href="/how-we-review" className={BTN_SECONDARY}>
              How we review <ArrowRight aria-hidden className="h-4 w-4" />
            </a>
          </Band>
        </div>
      </div>
    </Page>
  );
}

// ------------------------------------------------------------------ Guest Articles

const STANDARDS: { title: string; text: string; Icon: LucideIcon }[] = [
  {
    title: "Editor-reviewed",
    text: "Every piece is reviewed before it goes live.",
    Icon: ShieldCheck,
  },
  {
    title: "Real bylines",
    text: "Contributor and sponsoring company named on every article.",
    Icon: UserRound,
  },
  { title: "Clearly separated", text: "Our own editorial writing lives on the Blog.", Icon: Split },
];
const STEPS: [string, string][] = [
  ["Pitch your topic", "Send a short outline of what you'd like to write. Submissions open soon."],
  ["Editorial review", "We check fit, originality and accuracy. We may decline."],
  ["Edit & approve", "We agree final edits and the disclosure with you."],
  ["Published & labelled", "It goes live with a Sponsored label, your byline and your company."],
];

export function GuestLanding({ items }: { items: GuestCard[] }) {
  const [topic, setTopic] = useState("all");
  const topics = useMemo(
    () => [...new Set(items.map((a) => a.topic).filter((t): t is string => !!t))],
    [items],
  );
  const shown = items.filter((a) => topic === "all" || a.topic === topic);
  return (
    <Page>
      <LandingHero
        variant="split"
        softGlow
        decor="guest"
        crumbs={[{ label: "Guest Articles" }]}
        eyebrow={
          <>
            <Megaphone aria-hidden /> Sponsored · always clearly labelled
          </>
        }
        title="Guest articles"
        accent="from AI practitioners"
        lead={
          <>
            Articles about AI written by companies and contributors. Every guest article is paid for
            by its author and marked <SponsoredBadge />. Our own writing is on the{" "}
            <a href="/blog" className="font-semibold text-primary">
              Blog
            </a>
            .
          </>
        }
        aside={
          <div className="grid gap-3">
            <div className="flex items-start gap-3 rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4 text-left">
              <Info aria-hidden className="mt-px h-5 w-5 shrink-0 text-[#b45309]" />
              <div>
                <h2 className="font-display text-[0.98rem] font-bold">
                  What &ldquo;Sponsored&rdquo; means here
                </h2>
                <p className="mt-1 text-[0.82rem] leading-relaxed text-[#78350f]">
                  The author or their company paid to publish. Our editors still review every piece
                  before it goes live, and links in it are marked as sponsored.
                </p>
              </div>
            </div>
            <ul className={`${CARD} gap-0 py-2 sm:py-2`}>
              {STANDARDS.map(({ title, text, Icon }) => (
                <li
                  key={title}
                  className="flex items-start gap-3 border-t border-border py-2.5 first:border-t-0"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-lavender text-primary">
                    <Icon aria-hidden className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="block font-semibold">{title}</span>
                    <span className="block text-[0.8rem] text-muted-foreground">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        }
      >
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 sm:mt-6">
          <a href="#how-it-works" className={`${BTN_PRIMARY} px-6 py-3 text-[0.95rem]`}>
            Submit an article <ArrowRight aria-hidden className="h-4 w-4" />
          </a>
          <span className="text-xs text-muted-foreground">Submissions open soon.</span>
        </div>
      </LandingHero>
      <div className="page-container">
        <section aria-labelledby="how-it-works" className="pt-5 lg:pt-8">
          <SectionHead
            id="how-it-works"
            title="How publishing works"
            text="From pitch to published, step by step."
          />
          <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([title, text], i) => (
              <li
                key={title}
                className="flex items-start gap-3 rounded-2xl border border-border bg-background p-4 lg:block"
              >
                <span
                  aria-hidden
                  className="grid h-[1.9rem] w-[1.9rem] shrink-0 place-items-center rounded-full bg-gradient-primary font-display text-[0.85rem] font-bold text-primary-foreground"
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block font-display font-semibold lg:mt-2.5">{title}</span>
                  <span className="mt-0.5 block text-[0.8rem] leading-normal text-muted-foreground">
                    {text}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>
        <Section>
          <SectionHead
            title="Latest guest articles"
            text="Paid placements, reviewed by our editors."
          />
          {items.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<Megaphone aria-hidden />}
                title="No guest articles yet"
                text="The first sponsored articles will appear here, clearly labelled."
              />
            </div>
          ) : (
            <>
              {topics.length > 1 && (
                <ChipGroup
                  label="Topics"
                  value={topic}
                  onChange={setTopic}
                  className="mt-4"
                  options={[
                    ["all", "All topics", items.length],
                    ...topics.map((t): [string, string, number] => [
                      t,
                      t,
                      items.filter((a) => a.topic === t).length,
                    ]),
                  ]}
                />
              )}
              {shown.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  Nothing matches this filter yet.
                </p>
              ) : (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map((a) => (
                    <article key={a.slug} className={`${CARD} ${CARD_HOVER}`}>
                      <Img image={a.image} className="aspect-[16/9] w-full rounded-xl" />
                      <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <SponsoredBadge label={a.sponsorLabel} />
                        {a.topic && <span className={KICKER}>{a.topic}</span>}
                      </div>
                      <h3 className="mt-2 font-display text-[1.05rem] font-semibold leading-snug">
                        <a href={`/guest-articles/${a.slug}`} className="hover:text-primary">
                          {a.title}
                        </a>
                      </h3>
                      {a.excerpt && (
                        <p className="mt-1.5 line-clamp-2 text-sm text-foreground/75">
                          {a.excerpt}
                        </p>
                      )}
                      <div className="mt-auto flex items-center gap-2 pt-4 text-xs">
                        <span
                          aria-hidden
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-lavender font-display text-[0.7rem] font-bold text-primary"
                        >
                          {initial(a.contributor)}
                        </span>
                        <span className="min-w-0 text-muted-foreground">
                          <span className="block font-semibold text-foreground">
                            {a.contributor}
                          </span>
                          {a.sponsorLabel} by {a.sponsor}
                          {formatDate(a.publishedAt) ? ` · ${formatDate(a.publishedAt)}` : ""}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </Section>
        <Band
          title="Have something worth sharing?"
          text="Submissions open soon. See how publishing works, from pitch to a labelled, editor-reviewed article."
        >
          <a href="#how-it-works" className={BTN_PRIMARY}>
            How publishing works <ArrowRight aria-hidden className="h-4 w-4" />
          </a>
        </Band>
      </div>
    </Page>
  );
}

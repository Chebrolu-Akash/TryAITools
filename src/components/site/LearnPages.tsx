// The AI Learning Hub (/learn): shared <head> builders and detail layouts for courses, books and tutorials. Routes in
// src/routes/learn.* stay thin. Listing pages are noindex while empty; detail pages follow each entry's indexing flag.
import { redirect } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BookOpen, GraduationCap, PlayCircle, type LucideIcon } from "lucide-react";
import { ContentDetailPage, RelatedResources, SPONSORED_REL } from "@/components/site/ContentViews";
import { LearnDetailMedia, learnPicture } from "@/components/site/LearnCards";
import { HERO_CHIP, HERO_CHIP_SOFT, HeroCta, type OrbVariant } from "@/components/site/ToolHero";
import { youtubeId } from "@/lib/content/learn-media";
import {
  LEARN_CATEGORIES,
  LEARN_PATH,
  learnPathOf,
  LEVELS,
  type CourseCard,
  type CourseDetail,
  type LearnKind,
  type PublicImage,
  type TutorialCard,
  type TutorialDetail,
} from "@/lib/content/model";
import { detailHead, notFoundHead } from "@/lib/content/seo";
import { pageHead } from "@/lib/seo";
import { SITE_NAME } from "@/lib/site";

export const HUB = { label: "AI Learning Hub", href: "/learn" };
export const SECTION_LABEL: Record<LearnKind, string> = {
  course: "AI Courses",
  book: "AI Books",
  tutorial: "AI Tutorials",
};
const pill = HERO_CHIP_SOFT;
const KIND_HERO: Record<LearnKind, { type: string; Icon: LucideIcon; orb: OrbVariant }> = {
  course: { type: "AI Course", Icon: GraduationCap, orb: "learn" },
  book: { type: "AI Book", Icon: BookOpen, orb: "book" },
  tutorial: { type: "AI Tutorial", Icon: PlayCircle, orb: "tutorial" },
};

/** Head for a listing page: its own title and description, noindex while it has no entries. */
export const listingHead = (path: string, title: string, description: string, count: number) =>
  pageHead({ title: `${title} | ${SITE_NAME}`, description, path, noindex: count === 0 });

/** The page's share image: an uploaded image, else the official image link or video thumbnail (migrations/0017). */
const shareImage = (pic: { src: string; alt: string } | null): PublicImage | null =>
  pic ? { url: pic.src, alt: pic.alt, width: null, height: null } : null;
const videoIdOf = (t: TutorialDetail) =>
  t.videoId ?? (t.contentType === "video" ? youtubeId(t.url) : null);

/** A course URL used for a book (or the other way round) redirects to the entry's real URL. */
export function ensureKind(item: CourseDetail, want: "course" | "book") {
  if (item.kind !== want)
    throw redirect({ href: learnPathOf(item.kind, item.slug), statusCode: 301 });
}

export function courseHead(kind: "course" | "book", slug: string, c: CourseDetail | undefined) {
  const path = learnPathOf(kind, slug);
  if (!c || c.kind !== kind) return notFoundHead(path, kind === "book" ? "Book" : "Course");
  // Course / Book structured data only when we can name who provides or wrote it.
  const extra = c.provider
    ? [
        kind === "book"
          ? { "@type": "Book", name: c.title, author: { "@type": "Person", name: c.provider } }
          : {
              "@type": "Course",
              name: c.title,
              description: c.seoDescription ?? c.summary ?? c.title,
              provider: { "@type": "Organization", name: c.provider },
            },
      ]
    : [];
  return detailHead({
    path,
    section: { label: SECTION_LABEL[kind], path: LEARN_PATH[kind] },
    parents: [{ label: HUB.label, path: HUB.href }],
    title: c.title,
    seoTitle: c.seoTitle,
    description:
      c.seoDescription ??
      c.summary ??
      `${c.title}${c.provider ? ` by ${c.provider}` : ""}: our notes on this AI ${kind}.`,
    indexable: c.indexable,
    canonical: null,
    image: c.image ?? shareImage(learnPicture({ ...c, kind, by: c.provider })),
    extra,
  });
}

export function tutorialHead(slug: string, t: TutorialDetail | undefined) {
  const path = learnPathOf("tutorial", slug);
  if (!t) return notFoundHead(path, "Tutorial");
  return detailHead({
    path,
    section: { label: SECTION_LABEL.tutorial, path: LEARN_PATH.tutorial },
    parents: [{ label: HUB.label, path: HUB.href }],
    title: t.title,
    seoTitle: t.seoTitle,
    description: t.seoDescription ?? t.summary ?? `${t.title}: an AI tutorial.`,
    indexable: t.indexable,
    canonical: null,
    image:
      t.image ??
      shareImage(learnPicture({ ...t, kind: "tutorial", by: t.author, videoId: videoIdOf(t) })),
    // A tutorial written here is an article; a link-only one gets breadcrumbs only.
    ...(t.body.trim()
      ? {
          article: {
            type: "Article" as const,
            author: t.author,
            published: t.publishedAt,
            modified: t.updatedAt,
          },
        }
      : {}),
  });
}

type LearnFactsOf = Pick<
  CourseCard,
  "objectives" | "prerequisites" | "certificate" | "handsOn" | "sources" | "verifiedAt"
>;
const box = "rounded-2xl border border-border bg-card p-5";
const listCls = "mt-2 list-disc space-y-1 pl-5 text-sm text-foreground/80";

/** What the provider's page says about the resource: objectives, prerequisites, practical work, certificate, sources. */
function LearnFacts({ r }: { r: LearnFactsOf }) {
  const practical = [r.handsOn, r.certificate].some(Boolean);
  if (!r.objectives.length && !r.prerequisites.length && !practical && !r.sources.length)
    return null;
  return (
    <section aria-label="About this resource" className="mt-8 grid gap-4 sm:grid-cols-2">
      {r.objectives.length > 0 && (
        <div className={box}>
          <h2 className="font-display text-lg font-bold">What you'll learn</h2>
          <ul className={listCls}>
            {r.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      )}
      {r.prerequisites.length > 0 && (
        <div className={box}>
          <h2 className="font-display text-lg font-bold">Before you start</h2>
          <ul className={listCls}>
            {r.prerequisites.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      )}
      {practical && (
        <div className={box}>
          <h2 className="font-display text-lg font-bold">Practice & certificate</h2>
          <dl className="mt-2 space-y-2 text-sm">
            {r.handsOn && (
              <div>
                <dt className="font-semibold">Hands-on work</dt>
                <dd className="text-foreground/80">{r.handsOn}</dd>
              </div>
            )}
            {r.certificate && (
              <div>
                <dt className="font-semibold">Certificate</dt>
                <dd className="text-foreground/80">{r.certificate}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
      {r.sources.length > 0 && (
        <div className={box}>
          <h2 className="font-display text-lg font-bold">How we checked</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Details as stated on the provider&apos;s own page
            {r.verifiedAt ? ` on ${r.verifiedAt}` : ""}. Prices and content change; check before you
            enrol.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {r.sources.map((u) => (
              <li key={u} className="break-all">
                <a
                  href={u}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {u}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
const categoryPill = (category: string | null) =>
  category && LEARN_CATEGORIES[category] ? (
    <span className={HERO_CHIP}>{LEARN_CATEGORIES[category]}</span>
  ) : null;

const relatedCourses = (kind: "course" | "book", xs: CourseCard[]) =>
  xs.map((x) => ({
    kind,
    slug: x.slug,
    title: x.title,
    meta: [x.provider, kind === "course" ? LEVELS[x.level] : null].filter(Boolean).join(" · "),
  }));

export function CourseOrBookPage({
  kind,
  c,
  related,
}: {
  kind: "course" | "book";
  c: CourseDetail;
  related: CourseCard[];
}) {
  return (
    <ContentDetailPage
      parents={[HUB]}
      section={{ label: SECTION_LABEL[kind], href: LEARN_PATH[kind] }}
      hero={{ ...KIND_HERO[kind], category: c.category ? LEARN_CATEGORIES[c.category] : null }}
      title={c.title}
      badges={
        <>
          {categoryPill(c.category)}
          {kind === "course" && <span className={pill}>{LEVELS[c.level]}</span>}
          {c.isFree && <span className={pill}>Free</span>}
          {c.topics.slice(0, 2).map((t) => (
            <span key={t} className={pill}>
              {t}
            </span>
          ))}
        </>
      }
      meta={[c.provider, c.format, c.duration].filter(Boolean).join(" · ")}
      lead={c.summary}
      actions={
        <>
          {c.url && (
            <HeroCta href={c.url} rel={SPONSORED_REL}>
              {kind === "book" ? "View book" : "View course"}
            </HeroCta>
          )}
          {c.price && <span className="text-lg font-bold text-[#120f2a]">{c.price}</span>}
        </>
      }
      image={null}
      aside={<LearnDetailMedia r={{ ...c, kind, by: c.provider }} url={c.url} />}
      body={c.body}
      sponsored
      related={
        <>
          <LearnFacts r={c} />
          <RelatedResources
            title={kind === "book" ? "More AI books" : "More AI courses"}
            items={relatedCourses(kind, related)}
          />
        </>
      }
    />
  );
}

export function TutorialPage({ t, related }: { t: TutorialDetail; related: TutorialCard[] }) {
  return (
    <ContentDetailPage
      parents={[HUB]}
      section={{ label: SECTION_LABEL.tutorial, href: LEARN_PATH.tutorial }}
      hero={{ ...KIND_HERO.tutorial, category: t.category ? LEARN_CATEGORIES[t.category] : null }}
      title={t.title}
      badges={
        <>
          {categoryPill(t.category)}
          <span className={pill}>{LEVELS[t.difficulty]}</span>
          {t.isFree && <span className={pill}>Free</span>}
          {t.topics.slice(0, 2).map((x) => (
            <span key={x} className={pill}>
              {x}
            </span>
          ))}
        </>
      }
      meta={[t.author, t.format, t.duration].filter(Boolean).join(" · ")}
      lead={t.summary}
      actions={
        t.url &&
        (t.isAffiliate ? (
          <HeroCta href={t.url} rel={SPONSORED_REL}>
            Open the tutorial
          </HeroCta>
        ) : (
          <HeroCta href={t.url}>{videoIdOf(t) ? "Watch on YouTube" : "Open the tutorial"}</HeroCta>
        ))
      }
      image={null}
      aside={
        <LearnDetailMedia
          r={{ ...t, kind: "tutorial", by: t.author, level: t.difficulty, price: null }}
          url={t.url}
        />
      }
      body={t.body}
      sponsored={t.isAffiliate}
      related={
        <>
          <LearnFacts r={t} />
          <RelatedResources
            title="More AI tutorials"
            items={related.map((x) => ({
              kind: "tutorial" as const,
              slug: x.slug,
              title: x.title,
              meta: [x.author, LEVELS[x.difficulty]].filter(Boolean).join(" · "),
            }))}
          />
        </>
      }
    />
  );
}

/** Intro block under a listing heading: a sentence of real help plus links to the sibling sections. */
export function SiblingLinks({ current }: { current: LearnKind }): ReactNode {
  return (
    <span className="mt-3 flex flex-wrap gap-2 text-sm">
      {(Object.keys(LEARN_PATH) as LearnKind[])
        .filter((k) => k !== current)
        .map((k) => (
          <a
            key={k}
            href={LEARN_PATH[k]}
            className="rounded-full border border-primary/20 bg-background px-3 py-1 font-semibold text-primary hover:border-primary/50"
          >
            {SECTION_LABEL[k]}
          </a>
        ))}
    </span>
  );
}

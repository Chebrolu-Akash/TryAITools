// Cards and media for AI Books, AI Courses and AI Tutorials (the section pages, the Learning Hub grid and the detail
// pages). Images come from the entry itself: an uploaded image, else the official image link (migrations/0017), else
// the YouTube thumbnail of its video. Anything missing or failing to load shows a designed fallback, never a broken
// image. Everything is plain links, so cards work before the page's script loads.
import {
  ArrowRight,
  BookOpen,
  Clock,
  Code2,
  FileText,
  FlaskConical,
  GraduationCap,
  Play,
  PlayCircle,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CARD, CARD_HOVER } from "@/components/site/LandingViews";
import {
  youtubeEmbed,
  youtubeId,
  youtubeThumb,
  type TutorialType,
} from "@/lib/content/learn-media";
import {
  LEARN_CATEGORIES,
  learnPathOf,
  LEVELS,
  type LearnKind,
  type PublicImage,
} from "@/lib/content/model";

/** What a card needs; courses, books and tutorials all map to it. */
export type LearnCardItem = {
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
  featured: boolean;
  category: string | null;
  image: PublicImage | null;
  imageUrl: string | null;
  contentType?: TutorialType | null;
  videoId?: string | null;
  /** as the provider states it; "No …" wording means none */
  certificate?: string | null;
  handsOn?: string | null;
};

/** The picture for an entry and its alt text, or null when there is none. */
export function learnPicture(
  r: Pick<LearnCardItem, "kind" | "title" | "by" | "image" | "imageUrl" | "videoId">,
) {
  const alt =
    r.kind === "book"
      ? `Cover of ${r.title}${r.by ? ` by ${r.by}` : ""}`
      : r.videoId
        ? `YouTube thumbnail for ${r.title}`
        : `${r.title}${r.by ? `, from ${r.by}` : ""}`;
  if (r.image) return { src: r.image.url, alt: r.image.alt || alt };
  if (r.imageUrl) return { src: r.imageUrl, alt };
  if (r.videoId) return { src: youtubeThumb(r.videoId), alt };
  return null;
}

const TYPE_LOOK: Record<TutorialType, { Icon: LucideIcon; label: string; cta: string }> = {
  video: { Icon: PlayCircle, label: "Video", cta: "Watch tutorial" },
  article: { Icon: FileText, label: "Written guide", cta: "Read guide" },
  "hands-on": { Icon: Code2, label: "Hands-on", cta: "Start tutorial" },
  lab: { Icon: FlaskConical, label: "Interactive lab", cta: "Open lab" },
};
export const tutorialLook = (t: TutorialType | null | undefined) =>
  TYPE_LOOK[t ?? "article"] ?? TYPE_LOOK.article;

/** A tint per Learning Hub category for the fallbacks, so a page of them still reads as varied and intentional. */
const TINTS = [
  ["#ede9fe", "#5b21b6"],
  ["#ccfbf1", "#0f766e"],
  ["#fef3c7", "#92400e"],
  ["#dbeafe", "#1e40af"],
  ["#ffe4e6", "#9f1239"],
  ["#dcfce7", "#166534"],
] as const;
const tintOf = (key: string | null) => {
  let h = 0;
  for (const ch of key ?? "") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length]!;
};

/** An <img> that swaps to `fallback` when it fails, including a failure before the page's script loaded. */
function SafeImg({
  src,
  alt,
  className,
  fallback,
  eager = false,
}: {
  src: string;
  alt: string;
  className: string;
  fallback: ReactNode;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, [src]);
  if (failed) return <>{fallback}</>;
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

/** A book cover drawn from its title and author, for books without a cover image. */
function BookFallback({ r }: { r: Pick<LearnCardItem, "title" | "by" | "category"> }) {
  const [bg, fg] = tintOf(r.category);
  return (
    <span
      aria-hidden
      className="flex h-full w-full flex-col justify-between p-2.5 text-left"
      style={{ background: bg, color: fg }}
    >
      <BookOpen className="h-5 w-5 opacity-80" />
      <span className="line-clamp-4 font-display text-[0.8rem] font-bold leading-tight">
        {r.title}
      </span>
      {r.by && <span className="line-clamp-2 text-[0.62rem] leading-tight opacity-80">{r.by}</span>}
    </span>
  );
}

/** A 16:9 tile with the type icon and provider, for courses and tutorials without an image. */
function TileFallback({
  r,
}: {
  r: Pick<LearnCardItem, "kind" | "by" | "category" | "contentType">;
}) {
  const [bg, fg] = tintOf(r.category);
  const Icon = r.kind === "course" ? GraduationCap : tutorialLook(r.contentType).Icon;
  return (
    <span
      aria-hidden
      className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center"
      style={{ background: bg, color: fg }}
    >
      <Icon className="h-8 w-8 opacity-85" />
      {r.by && <span className="line-clamp-1 text-xs font-semibold">{r.by}</span>}
    </span>
  );
}

/** The card's picture box: 2:3 cover for books, 16:9 for courses and tutorials (with a play badge on videos). */
export function LearnMedia({ r, eager = false }: { r: LearnCardItem; eager?: boolean }) {
  const pic = learnPicture(r);
  if (r.kind === "book") {
    const fb = <BookFallback r={r} />;
    return (
      <span className="block aspect-[2/3] w-full overflow-hidden rounded-lg border border-border bg-muted shadow-sm">
        {pic ? (
          <SafeImg
            src={pic.src}
            alt={pic.alt}
            className="h-full w-full object-cover"
            fallback={fb}
            eager={eager}
          />
        ) : (
          fb
        )}
      </span>
    );
  }
  const fb = <TileFallback r={r} />;
  const video = r.contentType === "video";
  return (
    <span className="relative block aspect-video w-full overflow-hidden bg-muted">
      {pic ? (
        <SafeImg
          src={pic.src}
          alt={pic.alt}
          className="h-full w-full object-cover"
          fallback={fb}
          eager={eager}
        />
      ) : (
        fb
      )}
      {video && (
        <span
          aria-hidden
          className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/15"
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-[#dc2626] text-white shadow-lg sm:h-12 sm:w-12">
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </span>
        </span>
      )}
      {video && r.duration && (
        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[0.7rem] font-semibold text-white">
          {r.duration}
        </span>
      )}
    </span>
  );
}

const BADGE = "rounded-full px-2 py-0.5 text-[0.7rem] font-semibold";
const priceText = (r: LearnCardItem) => r.price ?? (r.isFree ? "Free" : "Paid");

function Badges({ r }: { r: LearnCardItem }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {r.kind === "tutorial" && (
        <span className={`${BADGE} bg-[#ffe4e6] text-[#9f1239]`}>
          {tutorialLook(r.contentType).label}
        </span>
      )}
      {r.category && LEARN_CATEGORIES[r.category] && (
        <span className={`${BADGE} bg-secondary text-primary`}>{LEARN_CATEGORIES[r.category]}</span>
      )}
      {r.level !== "all" && LEVELS[r.level] && (
        <span className={`${BADGE} bg-accent text-accent-foreground`}>{LEVELS[r.level]}</span>
      )}
      <span
        className={`${BADGE} ${r.isFree ? "bg-[#dcfce7] text-[#166534]" : "bg-muted text-foreground/80"}`}
      >
        {priceText(r)}
      </span>
      {r.certificate && !/^no\b/i.test(r.certificate) && (
        <span className={`${BADGE} bg-[#dcfce7] text-[#166534]`}>Certificate</span>
      )}
      {r.handsOn && <span className={`${BADGE} bg-[#dbeafe] text-[#1e40af]`}>Hands-on</span>}
    </span>
  );
}

const ctaOf = (r: LearnCardItem) =>
  r.kind === "book"
    ? "View book"
    : r.kind === "course"
      ? "View course"
      : tutorialLook(r.contentType).cta;

/**
 * One card. The title is the only link and stretches over the whole card (one tab stop; the CTA is its visual
 * twin), so the card is clickable everywhere and reads well with a screen reader.
 */
export function LearnCard({ r, headingLevel = 3 }: { r: LearnCardItem; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const href = learnPathOf(r.kind, r.slug);
  const by =
    r.kind === "tutorial" && r.contentType === "video" && r.by ? `${r.by} · YouTube` : r.by;
  const title = (
    <H className="font-display text-[1.02rem] font-semibold leading-snug">
      <a
        href={href}
        className="after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none group-focus-within:text-primary group-hover:text-primary"
      >
        {r.title}
      </a>
    </H>
  );
  const cta = (
    <span className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-semibold text-primary">
      {ctaOf(r)}{" "}
      <ArrowRight aria-hidden className="h-4 w-4 transition group-hover:translate-x-0.5" />
    </span>
  );
  const featured = r.featured && (
    <span className="inline-flex w-fit items-center gap-1 rounded-full bg-gradient-primary px-2 py-0.5 text-[0.68rem] font-bold text-primary-foreground">
      <Sparkles aria-hidden className="h-3 w-3" /> Recommended
    </span>
  );
  const ring =
    "group relative focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2";

  if (r.kind === "book")
    return (
      <article className={`${CARD} ${CARD_HOVER} ${ring} flex-row gap-3.5`}>
        <span className="w-[5.5rem] shrink-0 sm:w-24">
          <LearnMedia r={r} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          {featured}
          {title}
          {r.by && <span className="line-clamp-2 text-xs text-muted-foreground">{r.by}</span>}
          {r.summary && (
            <span className="line-clamp-2 text-sm text-foreground/75">{r.summary}</span>
          )}
          <Badges r={r} />
          {cta}
        </span>
      </article>
    );

  return (
    <article className={`${CARD} ${CARD_HOVER} ${ring} overflow-hidden p-0 sm:p-0`}>
      <LearnMedia r={r} />
      <span className="flex flex-1 flex-col gap-1.5 p-4">
        {by && <span className="line-clamp-1 text-xs font-medium text-muted-foreground">{by}</span>}
        {featured}
        {title}
        {r.summary && <span className="line-clamp-2 text-sm text-foreground/75">{r.summary}</span>}
        <Badges r={r} />
        {r.duration && r.contentType !== "video" && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Clock aria-hidden className="h-3.5 w-3.5" /> {r.duration}
          </span>
        )}
        {cta}
      </span>
    </article>
  );
}

/**
 * The picture on a detail page. A YouTube tutorial shows its thumbnail with a Play button; the player (privacy-enhanced
 * youtube-nocookie.com) loads only after it is pressed.
 */
export function LearnDetailMedia({ r, url }: { r: LearnCardItem; url: string | null }) {
  const [playing, setPlaying] = useState(false);
  const id = r.videoId ?? (r.contentType === "video" ? youtubeId(url) : null);
  if (id) {
    const pic = learnPicture({ ...r, videoId: id });
    return (
      <div className="mb-8 aspect-video w-full max-w-3xl overflow-hidden rounded-3xl border border-border bg-black shadow-card">
        {playing ? (
          <iframe
            src={youtubeEmbed(id)}
            title={`YouTube video: ${r.title}`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="h-full w-full"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="group relative block h-full w-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary"
            aria-label={`Play video: ${r.title}`}
          >
            {pic && (
              <SafeImg
                src={pic.src}
                alt=""
                className="h-full w-full object-cover opacity-95"
                fallback={<TileFallback r={r} />}
                eager
              />
            )}
            <span className="absolute inset-0 grid place-items-center bg-black/10 transition group-hover:bg-black/25">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#dc2626] px-5 py-3 text-sm font-bold text-white shadow-lg">
                <Play aria-hidden className="h-4 w-4 fill-current" /> Play
                {r.duration && <span className="font-medium opacity-90">· {r.duration}</span>}
              </span>
            </span>
          </button>
        )}
      </div>
    );
  }
  const pic = learnPicture(r);
  if (r.kind === "book")
    return (
      <div className="mb-8 w-40 sm:w-48">
        <LearnMedia r={r} eager />
      </div>
    );
  if (!pic) return null;
  return (
    <div className="mb-8 w-full max-w-3xl overflow-hidden rounded-3xl border border-border shadow-card">
      <LearnMedia r={r} eager />
    </div>
  );
}

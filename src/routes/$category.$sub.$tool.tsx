import { createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight, Check, ChevronRight, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { categoryIconFor } from "@/components/site/CategoryIcon";
import { CopyPrompt } from "@/components/site/CopyPrompt";
import { Page } from "@/components/site/Layout";
import { HeroOrb, ToolHeroBackdrop } from "@/components/site/ToolHero";
import { PricingDisclaimer, ToolPricingSection } from "@/components/site/ToolPricingSection";
import { ToolOffers } from "@/components/site/ToolOffers";
import { fetchToolPage } from "@/lib/catalog/api";
import type { PublicTool } from "@/lib/catalog/model";
import { pageHead } from "@/lib/seo";
import { SITE_NAME, absoluteUrl } from "@/lib/site";
import { PRICING_LABELS } from "@/lib/pricing";
import { tagsOf } from "@/lib/tags";
import { dropAI, logoOf, shortName } from "@/lib/tool-utils";
import { categoryPath, subcategoryPath, toolPath } from "@/lib/urls";

const cleanName = (t: Pick<PublicTool, "name">) => t.name.replace(/ \(.+\)$/, "");
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
/** schema.org applicationCategory for each category (a recognised value, not our label). */
const APP_CATEGORY: Record<string, string> = {
  "ai-image-tools": "MultimediaApplication",
  "ai-video-tools": "MultimediaApplication",
  "ai-audio-voice-tools": "MultimediaApplication",
  "ai-design-ui-ux-tools": "DesignApplication",
  "ai-coding-developer-tools": "DeveloperApplication",
  "ai-education-learning-tools": "EducationalApplication",
  "ai-chatbots-assistants": "CommunicationApplication",
};
/** Adds the site name only while the title stays within ~60 characters (what Google shows). */
const withSite = (t: string) => (t.length + SITE_NAME.length + 3 <= 60 ? `${t} | ${SITE_NAME}` : t);
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** The visible subcategory crumb: its name, or "Other" for a tool filed without one (its URL segment is "other"). */
const subLabel = (t: Pick<PublicTool, "subcategory">) =>
  t.subcategory ? dropAI(t.subcategory) : "Other";

// /<category>/<subcategory>/<tool> (docs/url-architecture.md). Unknown, unpublished, archived and flagged tools 404; a
// retired slug or a tool requested under another category/subcategory gets one 301 to its canonical URL.
export const Route = createFileRoute("/$category/$sub/$tool")({
  loader: ({ params, location }) =>
    fetchToolPage({
      data: {
        slug: params.tool,
        at: `/${params.category}/${params.sub}/${params.tool}`,
        search: location.searchStr,
      },
    }),
  staleTime: Infinity, // pre-built HTML: never refetch in the browser
  head: ({ loaderData, params }) => {
    const tool = loaderData?.tool;
    const path = tool ? toolPath(tool) : `/${params.category}/${params.sub}/${params.tool}`;
    if (!loaderData || !tool)
      return pageHead({
        title: `Tool not found | ${SITE_NAME}`,
        description: "This tool page doesn't exist.",
        path,
        noindex: true,
        canonical: false,
      });
    const name = cleanName(tool);
    const c = loaderData.content;
    const sub = (tool.subcategory || tool.category).replace(/^AI /, "").replace(/ Tools$/, "");
    const raw =
      loaderData.seoDescription ??
      (c.curated
        ? [c.tagline, c.overview].filter(Boolean).join(" ")
        : `${name} in ${sub}: a starter prompt, how-to steps and alternatives on ${SITE_NAME}.`);
    const description = raw.length > 158 ? `${raw.slice(0, 155).trimEnd()}…` : raw;
    // reviewed tools: the editor-approved title, or what people search for (features, pricing, alternatives)
    const title = loaderData.seoTitle
      ? withSite(loaderData.seoTitle)
      : c.curated
        ? withSite(`${name}: Features, Pricing & Alternatives`)
        : `${name}: ${sub} Tool, Prompt & Alternatives | ${SITE_NAME}`;
    const image = loaderData.image;
    const base = pageHead({ title, description, path, noindex: !loaderData.indexable, image });
    const graph: unknown[] = [
      {
        "@type": "BreadcrumbList",
        // the same trail as the visible breadcrumb, every ancestor its canonical page
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/") },
          { "@type": "ListItem", position: 2, name: "AI Tools", item: absoluteUrl("/tools") },
          {
            "@type": "ListItem",
            position: 3,
            name: dropAI(tool.category),
            item: absoluteUrl(categoryPath(tool.categorySlug)),
          },
          {
            "@type": "ListItem",
            position: 4,
            name: subLabel(tool),
            item: absoluteUrl(subcategoryPath(tool.categorySlug, tool.subcategory)),
          },
          { "@type": "ListItem", position: 5, name, item: absoluteUrl(path) },
        ],
      },
    ];
    // Only describe the software when we have tool-specific information about it.
    if (c.curated) {
      graph.unshift({
        "@type": "SoftwareApplication",
        name,
        description: [c.tagline, c.overview].filter(Boolean).join(" "),
        applicationCategory: APP_CATEGORY[tool.categorySlug] ?? "BusinessApplication",
        url: absoluteUrl(path),
        ...(tool.url ? { sameAs: tool.url } : {}),
        ...(image ? { image: absoluteUrl(image.path) } : {}),
        // only what is recorded: a free plan exists (free or freemium). Prices are never inferred.
        ...(tool.pricing === "free" || tool.pricing === "freemium"
          ? { offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } }
          : {}),
      });
    }
    return {
      ...base,
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({ "@context": "https://schema.org", "@graph": graph }),
        },
      ],
    };
  },
  notFoundComponent: () => (
    <Page>
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-3xl font-bold">Tool not found</h1>
        <p className="mt-3 text-muted-foreground">
          We couldn&apos;t find that tool. Try searching the directory.
        </p>
        <a
          href="/tools"
          className="mt-6 inline-flex rounded-full bg-gradient-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-soft"
        >
          Browse all tools
        </a>
      </div>
    </Page>
  ),
  component: ToolPage,
});

function Logo({ tool, size }: { tool: PublicTool; size: number }) {
  const [failed, setFailed] = useState(false);
  const src = logoOf(tool.url, 128);
  const inner = Math.round(size * 0.6);
  return (
    <span className="tool-logo-frame" style={{ width: size, height: size }}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          width={inner}
          height={inner}
          decoding="async"
          referrerPolicy="no-referrer"
          className="object-contain"
          style={{ width: inner, height: inner }}
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden>{cleanName(tool).slice(0, 1)}</span>
      )}
    </span>
  );
}

function Section({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`tool-section ${className}`}>
      <h2 className="tool-section-title">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Bullets({ items, icon }: { items: string[]; icon: "check" | "x" | "good" }) {
  return (
    <ul className="space-y-2.5">
      {items.map((t) => (
        <li key={t} className="flex gap-2 text-sm text-foreground/80">
          {icon === "x" ? (
            <X aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          ) : (
            <Check
              aria-hidden
              className={`mt-0.5 h-4 w-4 shrink-0 ${icon === "good" ? "text-green-600" : "text-primary"}`}
            />
          )}
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

function ToolPage() {
  const {
    tool,
    content: c,
    alternatives: alts,
    related: more,
    relatedCategories: cats,
    pricing,
    offers,
    image,
  } = Route.useLoaderData();
  const name = cleanName(tool);
  // long names get a smaller title, and the orb waits for wider screens, so words never break mid-way
  const longName = name.length > 14;
  const catSlug = tool.categorySlug;
  const showAlts = alts.length >= 3;
  const hasDetails = Boolean(c.features?.length || c.pros?.length || c.limits?.length);

  return (
    <Page>
      {/* Hero (approved design v5): runs up behind the transparent header, rounded bottom edge, the About card overlaps it */}
      <section className="relative isolate -mt-[5.5rem] overflow-hidden rounded-b-[2.5rem] pt-[5.5rem] sm:rounded-b-[3rem]">
        <ToolHeroBackdrop />
        <div className="relative mx-auto flex max-w-6xl items-center gap-10 pb-28 pt-5 page-x sm:pb-36 sm:pt-8">
          <div className="min-w-0 flex-1">
            <nav aria-label="Breadcrumb">
              <ol className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-2xl bg-white/55 px-3.5 py-1.5 text-xs text-[#57537a] ring-1 ring-inset ring-white/85 backdrop-blur-md sm:rounded-full sm:text-sm">
                {" "}
                <li>
                  <a href="/" className="hover:text-primary">
                    Home
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                <li>
                  <a href="/tools" className="hover:text-primary">
                    AI Tools
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                <li>
                  <a href={categoryPath(catSlug)} className="hover:text-primary">
                    {dropAI(tool.category)}
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                <li>
                  <a
                    href={subcategoryPath(catSlug, tool.subcategory)}
                    className="hover:text-primary"
                  >
                    {subLabel(tool)}
                  </a>
                </li>
                <li aria-hidden>
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
                <li aria-current="page" className="font-semibold text-foreground">
                  {name}
                </li>
              </ol>
            </nav>
            {/* page-type label: type, then the tool's subcategory (its category when it has none); one line, the
                value truncates on narrow screens (the breadcrumb above shows it in full) */}
            <p className="mt-6 flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#4f46e5] sm:text-xs">
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-[2px] bg-gradient-to-br from-[#7c6dff] to-[#4338ca]"
              />
              <span className="shrink-0 whitespace-nowrap">AI Tool</span>
              <span aria-hidden className="h-px w-6 shrink-0 bg-[#4f46e5]/35 sm:w-10" />
              <span className="min-w-0 truncate text-[#5d5985]">
                {dropAI(tool.subcategory || tool.category)}
              </span>
            </p>
            <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
              <span className="grid w-fit shrink-0 place-items-center rounded-[1.75rem] bg-gradient-to-br from-white/95 to-[#f0ecff]/80 p-2.5 shadow-[inset_0_0_0_1px_#fff,0_0_0_8px_rgb(255_255_255/.28),0_28px_56px_-20px_rgb(52_38_190/.65)]">
                <Logo tool={tool} size={88} />
              </span>
              <h1
                className={`min-w-0 break-words font-display font-bold leading-[1] tracking-[-0.035em] text-[#120f2a] ${longName ? "text-3xl sm:text-5xl lg:text-[3.5rem] lg:leading-[1.02]" : "text-4xl sm:text-6xl lg:text-[5rem] lg:leading-[0.98]"}`}
              >
                {name}
              </h1>
            </div>
            <div className="min-w-0">
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#35315a] sm:text-xl lg:text-[1.375rem]">
                {c.tagline}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2 text-xs font-semibold sm:text-[13px]">
                {" "}
                <a
                  href={categoryPath(catSlug)}
                  className="rounded-full bg-white/75 px-3.5 py-1.5 text-primary shadow-[0_6px_16px_-10px_rgb(60_50_180/.5)] ring-1 ring-inset ring-white"
                >
                  {shortName(tool.category)}
                </a>
                {tool.subcategory && (
                  <a
                    href={subcategoryPath(catSlug, tool.subcategory)}
                    className="rounded-full bg-white/75 px-3.5 py-1.5 text-primary shadow-[0_6px_16px_-10px_rgb(60_50_180/.5)] ring-1 ring-inset ring-white"
                  >
                    {dropAI(tool.subcategory)}
                  </a>
                )}
                {tool.pricing && (
                  <a
                    href={`/tools?pricing=${tool.pricing}`}
                    className="tool-card-price"
                    data-pricing={tool.pricing}
                  >
                    {PRICING_LABELS[tool.pricing]}
                  </a>
                )}
                {tagsOf(tool.tags).map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-white/40 px-3.5 py-1.5 text-[#35315a] ring-1 ring-inset ring-white/70"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {tool.url ? (
                <a
                  href={tool.url}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="tool-cta"
                >
                  <span className="min-w-0">
                    Visit {name} Official Website
                    <span className="sr-only"> (opens in a new tab)</span>
                  </span>
                  <span aria-hidden className="tool-cta-icon">
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </span>
                </a>
              ) : (
                <span className="text-sm text-[#57537a]">
                  An official website isn&apos;t listed for this tool yet.
                </span>
              )}
            </div>
          </div>
          <HeroOrb Icon={categoryIconFor(catSlug)} variant="tool" from={longName ? "xl" : "lg"} />
        </div>
      </section>

      <div className="relative mx-auto -mt-20 max-w-6xl space-y-6 page-x sm:-mt-[6.5rem]">
        <Section
          title={`About ${name}`}
          className="shadow-[0_2px_6px_rgb(40_30_140/.05),0_34px_70px_-38px_rgb(40_30_140/.38)] sm:rounded-[2rem]"
        >
          {c.overview && <p className="leading-7 text-foreground/80">{c.overview}</p>}
          <dl className={`text-sm ${c.overview ? "mt-5" : ""}`}>
            <dt className="font-bold text-foreground">Best for</dt>
            <dd className="mt-1 text-foreground/75">{c.bestFor}</dd>
          </dl>
          {image && (
            <figure className="mt-6">
              <img
                src={image.path}
                alt={image.alt}
                width={image.width ?? undefined}
                height={image.height ?? undefined}
                loading="lazy"
                decoding="async"
                className="mx-auto h-auto max-h-[32rem] w-auto max-w-full rounded-2xl border border-border"
              />
              <figcaption className="mt-2 text-center text-xs text-muted-foreground">
                Image: {name}
              </figcaption>
            </figure>
          )}
        </Section>

        {offers && offers.length > 0 && <ToolOffers offers={offers} name={name} />}

        {hasDetails && (
          <div className="grid gap-6 md:grid-cols-2">
            {c.features && (
              <Section title="Key features">
                <Bullets items={c.features} icon="check" />
              </Section>
            )}
            {c.pros && (
              <Section title="Pros">
                <Bullets items={c.pros} icon="good" />
              </Section>
            )}
            {c.limits && (
              <Section title="Limitations">
                <Bullets items={c.limits} icon="x" />
              </Section>
            )}
          </div>
        )}

        {pricing && <ToolPricingSection name={name} pricing={pricing} />}
        {/* Pricing shown only as the header badge: the disclaimer goes where the plans would be. */}
        {tool.pricing && !pricing && <PricingDisclaimer className="px-1" />}

        <Section
          title={
            c.promptKind === "tool"
              ? `A prompt for ${name}`
              : `Starter prompt for ${(tool.subcategory || tool.category)
                  .replace(/^AI /, "")
                  .replace(/ Tools$/, "")
                  .toLowerCase()}`
          }
        >
          <p className="mb-4 text-sm text-muted-foreground">
            {c.promptKind === "tool"
              ? "Copy this prompt and replace each "
              : "A general starting point for this type of tool, not specific to " +
                name +
                ". Replace each "}
            <span className="font-mono">[placeholder]</span> with your own details.
          </p>
          <CopyPrompt prompt={c.prompt} />
        </Section>

        <Section title={`How to use ${name}`}>
          <ol className="space-y-3">
            {c.steps.map((st, i) => (
              <li key={st} className="flex gap-3 text-sm text-foreground/80">
                <span aria-hidden className="tool-step-number">
                  {i + 1}
                </span>
                <span className="pt-0.5 leading-6">{st}</span>
              </li>
            ))}
          </ol>
          {c.tips.length > 0 && (
            <div className="mt-5 rounded-2xl bg-accent/60 p-4 text-sm text-foreground/80">
              <p className="font-bold text-primary">Tips</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {c.tips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        {showAlts && (
          <Section title={`${name} alternatives`}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {alts.map((a) => (
                <li key={a.slug}>
                  <a href={toolPath(a)} className="group tool-alt-card">
                    <Logo tool={a} size={44} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold group-hover:text-primary">
                        {cleanName(a)}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {(a.subcategory || a.category).replace(/^AI /, "")}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Explore more">
          {more.length > 0 && (
            <>
              <h3 className="text-sm font-bold text-foreground">
                Popular in {shortName(tool.category)}
              </h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {more.map((t) => (
                  <li key={t.slug}>
                    <a href={toolPath(t)} className="tool-chip-link">
                      {cleanName(t)}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3 className={`text-sm font-bold text-foreground ${more.length > 0 ? "mt-5" : ""}`}>
            Browse categories
          </h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            <li>
              <a
                href={categoryPath(catSlug)}
                className="rounded-full bg-gradient-primary px-4 py-1.5 text-sm font-bold text-primary-foreground"
              >
                All {shortName(tool.category)} tools
              </a>
            </li>
            {cats.map((cat) => (
              <li key={cat.slug}>
                <a href={categoryPath(cat.slug)} className="tool-chip-link">
                  {shortName(cat.name)}
                </a>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </Page>
  );
}

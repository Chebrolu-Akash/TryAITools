import type { ReactNode } from "react";
import { MarkdownView } from "@/components/admin/MarkdownView";
import { Page } from "@/components/site/Layout";
import { useSiteSummary } from "@/lib/catalog/use-site";
import { fillTokens, type PageFields } from "@/lib/pages/model";
import { CONTACT_EMAIL, LEGAL_UPDATED } from "@/lib/site";

// A managed page (Admin > Pages) rendered from its stored fields. Used by the public routes when a version is published
// and by the Admin preview, so the preview shows exactly what will go live. Layout and classes match the built-in
// pages (LegalPage, the About route).

const ARTICLE_LEGAL =
  "mx-auto max-w-3xl space-y-8 pt-12 text-sm leading-7 text-foreground/80 sm:text-base [&_a]:text-primary [&_a]:underline [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 page-x";
const ARTICLE_ABOUT =
  "mx-auto max-w-3xl space-y-8 pt-12 text-foreground/80 sm:text-lg [&_a]:font-semibold [&_a]:text-primary [&_a]:underline [&_h2]:mb-2 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 page-x";

type Counts = { tools: number; categories: number };

const fmtDay = (iso: string | null) => {
  if (!iso) return LEGAL_UPDATED;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? LEGAL_UPDATED
    : d.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      });
};

/** The About page's statistics and call to action, shared by the built-in and the edited version. */
export function AboutStats({ counts }: { counts?: Counts | "placeholder" }) {
  const summary = useSiteSummary();
  const ph = counts === "placeholder";
  const tools = ph ? "—" : (counts?.tools ?? summary.toolCount).toLocaleString();
  const cats = ph ? "—" : String(counts?.categories ?? summary.categories.length);
  return (
    <div className="mx-auto grid max-w-4xl gap-5 pt-12 sm:grid-cols-3 page-x">
      {[
        [ph ? tools : `${tools}+`, "AI tools listed"],
        [cats, "Categories"],
        ["Free", "To browse, always"],
      ].map(([n, l]) => (
        <div key={l} className="rounded-2xl border border-border bg-card p-6 text-center">
          <div className="font-display text-3xl font-bold text-primary">{n}</div>
          <div className="mt-1 text-sm text-muted-foreground">{l}</div>
        </div>
      ))}
    </div>
  );
}
export const AboutCta = () => (
  <div className="mt-12 text-center">
    <a
      href="/tools"
      className="rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft"
    >
      Start exploring
    </a>
  </div>
);

/** The page content without the site header and footer (the Admin preview wraps it in its own frame). */
export function SitePageContent({
  fields,
  layout,
  publishedAt = null,
  counts,
}: {
  fields: PageFields;
  layout: "legal" | "about";
  publishedAt?: string | null;
  /**
   * Live counts for {{tools}} / {{categories}}; the public site reads them from the page summary. "placeholder" (the
   * Admin preview, which does not load the catalogue) shows where the numbers will go.
   */
  counts?: Counts | "placeholder";
}) {
  const summary = useSiteSummary();
  const c =
    counts === "placeholder"
      ? counts
      : (counts ?? { tools: summary.toolCount, categories: summary.categories.length });
  const fill = (s: string) =>
    c === "placeholder"
      ? s
          .replace(/\{\{\s*tools\s*\}\}/g, "[number of tools]")
          .replace(/\{\{\s*categories\s*\}\}/g, "[number of categories]")
      : fillTokens(s, c);
  const hero = (children: ReactNode) => (
    <section className={layout === "about" ? "bg-hero pb-16 pt-16" : "bg-hero pb-12 pt-14"}>
      <div className="mx-auto max-w-3xl text-center page-x">
        <h1 className="text-4xl font-bold sm:text-5xl">{fill(fields.title)}</h1>
        {fields.intro && (
          <p
            className={
              layout === "about" ? "mt-5 text-lg text-foreground/75" : "mt-4 text-foreground/75"
            }
          >
            {fill(fields.intro)}
          </p>
        )}
        {children}
      </div>
    </section>
  );
  if (layout === "about")
    return (
      <>
        {hero(null)}
        <AboutStats counts={c} />
        <article className={ARTICLE_ABOUT}>
          <MarkdownView source={fill(fields.body)} editorial />
        </article>
        <AboutCta />
      </>
    );
  return (
    <>
      {hero(<p className="mt-2 text-xs text-foreground/60">Last updated: {fmtDay(publishedAt)}</p>)}
      <article className={ARTICLE_LEGAL}>
        <MarkdownView source={fill(fields.body)} editorial />
        {CONTACT_EMAIL && (
          <section>
            <h2>Contact</h2>
            <p>
              Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          </section>
        )}
      </article>
    </>
  );
}

export const SitePage = (props: Parameters<typeof SitePageContent>[0]) => (
  <Page>
    <SitePageContent {...props} />
  </Page>
);

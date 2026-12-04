// One layout for every article page (blog posts, guest articles, AI News), on the same 72rem frame and page padding
// as the AI Tool detail pages, so side margins match across the site. Breadcrumbs, title, metadata, the cover image
// and the body all start on the frame's left edge. From lg the body is a readable column (about 46rem at 1440px, the
// original 16px/18px type) with a sticky aside ("On this page", key takeaways) filling the rest of the frame; below
// lg it is a single column.
export const ARTICLE_FRAME = "mx-auto w-full max-w-6xl page-x";
export const ARTICLE_GRID =
  "lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start lg:gap-10 xl:grid-cols-[minmax(0,1fr)_18rem] xl:gap-12";
/** The aside column: sticky below the header from lg; in the normal flow (after the body) below lg. */
export const ARTICLE_ASIDE = "min-w-0 space-y-5 lg:sticky lg:top-28";
/** A small card in the aside. */
export const ARTICLE_ASIDE_CARD =
  "rounded-3xl border border-primary/10 bg-card/80 p-5 shadow-card backdrop-blur";

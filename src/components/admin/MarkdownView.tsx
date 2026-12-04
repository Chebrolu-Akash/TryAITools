import { Fragment, type ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "@/lib/markdown";

// Turns the parsed Markdown tree into React elements. No raw-HTML injection API is used anywhere:
// every string is a React text child (escaped by React) and every href already passed safeHref().

// Sponsored content (guest articles, affiliate reviews): every external link is marked as paid per Google's rules.
const UGC_REL = "noopener noreferrer nofollow ugc";
const SPONSORED_REL = "sponsored nofollow noopener noreferrer";
// The site's own editorial pages (Admin > Pages): ordinary outbound links, as on the built-in pages.
const EDITORIAL_REL = "noopener noreferrer";

function renderInline(nodes: Inline[], rel: string): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return <Fragment key={i}>{n.v}</Fragment>;
      case "strong":
        return <strong key={i}>{renderInline(n.c, rel)}</strong>;
      case "em":
        return <em key={i}>{renderInline(n.c, rel)}</em>;
      case "code":
        return (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
            {n.v}
          </code>
        );
      case "link":
        return n.external ? (
          <a
            key={i}
            href={n.href}
            target="_blank"
            rel={rel}
            className="font-semibold text-primary underline underline-offset-2"
          >
            {renderInline(n.c, rel)}
          </a>
        ) : (
          <a
            key={i}
            href={n.href}
            className="font-semibold text-primary underline underline-offset-2"
          >
            {renderInline(n.c, rel)}
          </a>
        );
      case "img":
        return (
          <img
            key={i}
            src={n.src}
            alt={n.alt}
            loading="lazy"
            decoding="async"
            className="my-4 h-auto max-w-full rounded-2xl border border-primary/10"
          />
        );
    }
  });
}

/** Plain text of inline nodes (for heading anchors). */
function plain(nodes: Inline[]): string {
  return nodes
    .map((n) => (n.t === "text" || n.t === "code" ? n.v : n.t === "img" ? "" : plain(n.c)))
    .join("");
}

/** URL-safe anchors for the document's top-level headings (its highest heading level); repeats get -2, -3 ... */
function anchorIds(blocks: Block[]): Map<number, string> {
  const seen = new Map<string, number>();
  const ids = new Map<number, string>();
  const top = Math.min(7, ...blocks.map((b) => (b.t === "h" ? b.level : 7)));
  blocks.forEach((b, i) => {
    if (b.t !== "h" || b.level !== top) return;
    const base =
      plain(b.c)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "section";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    ids.set(i, n === 1 ? base : `${base}-${n}`);
  });
  return ids;
}

/** The top-level headings of a Markdown document, with the anchors MarkdownView gives them ("On this page"). */
export function headingOutline(source: string): { id: string; text: string }[] {
  const blocks = parseMarkdown(source);
  const ids = anchorIds(blocks);
  return [...ids].map(([i, id]) => ({ id, text: plain((blocks[i] as { c: Inline[] }).c).trim() }));
}

function renderBlock(b: Block, i: number, rel: string, id?: string): ReactNode {
  switch (b.t) {
    case "h": {
      const cls = "mt-6 mb-2 font-extrabold tracking-tight text-foreground";
      if (b.level === 2)
        return (
          <h2 key={i} id={id} className={`${cls} scroll-mt-28 text-2xl`}>
            {renderInline(b.c, rel)}
          </h2>
        );
      if (b.level === 3)
        return (
          <h3 key={i} id={id} className={`${cls} scroll-mt-28 text-xl`}>
            {renderInline(b.c, rel)}
          </h3>
        );
      if (b.level === 4)
        return (
          <h4 key={i} id={id} className={`${cls} scroll-mt-28 text-lg`}>
            {renderInline(b.c, rel)}
          </h4>
        );
      if (b.level === 5)
        return (
          <h5 key={i} id={id} className={`${cls} scroll-mt-28 text-base`}>
            {renderInline(b.c, rel)}
          </h5>
        );
      return (
        <h6 key={i} id={id} className={`${cls} scroll-mt-28 text-base`}>
          {renderInline(b.c, rel)}
        </h6>
      );
    }
    case "p":
      return (
        <p key={i} className="my-3 leading-7 text-foreground/85">
          {renderInline(b.c, rel)}
        </p>
      );
    case "ul":
      return (
        <ul key={i} className="my-3 list-disc space-y-1 pl-6 text-foreground/85">
          {b.items.map((it, j) => (
            <li key={j}>{renderInline(it, rel)}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol key={i} className="my-3 list-decimal space-y-1 pl-6 text-foreground/85">
          {b.items.map((it, j) => (
            <li key={j}>{renderInline(it, rel)}</li>
          ))}
        </ol>
      );
    case "quote":
      return (
        <blockquote
          key={i}
          className="my-3 border-l-4 border-primary/30 pl-4 italic text-foreground/75"
        >
          {renderInline(b.c, rel)}
        </blockquote>
      );
    case "code":
      return (
        <pre key={i} className="my-3 overflow-x-auto rounded-xl bg-muted p-3 font-mono text-sm">
          <code>{b.v}</code>
        </pre>
      );
    case "hr":
      return <hr key={i} className="my-6 border-primary/15" />;
  }
}

export function MarkdownView({
  source,
  className = "",
  sponsored = false,
  editorial = false,
}: {
  source: string;
  className?: string;
  sponsored?: boolean;
  /** The site's own text (Admin > Pages): external links are not marked ugc/nofollow. */
  editorial?: boolean;
}) {
  const blocks = parseMarkdown(source);
  const rel = sponsored ? SPONSORED_REL : editorial ? EDITORIAL_REL : UGC_REL;
  if (blocks.length === 0)
    return <p className={`text-sm text-muted-foreground ${className}`}>Nothing to preview yet.</p>;
  const ids = anchorIds(blocks);
  return (
    <div className={className}>{blocks.map((b, i) => renderBlock(b, i, rel, ids.get(i)))}</div>
  );
}

// "Top picks" on a category page: a compact strip of the category's reviewed picks instead of full tool cards, so the
// complete list starts higher up. Each chip (logo, name, subcategory) links to the tool's TryAITools page. With enough
// picks it loops slowly from right to left (CategoryPicksStrip.css); with few picks, or for visitors who prefer reduced
// motion, it is a static wrapping row, so a short list is never shown twice side by side.
import { useState } from "react";
import "./CategoryPicksStrip.css";
import type { PublicTool } from "@/lib/catalog/model";
import { dropAI, logoOf } from "@/lib/tool-utils";

/** Below this many picks the strip does not move (one copy would not fill the row). */
export const PICKS_MARQUEE_MIN = 6;

/** A tool on the strip: a catalogue tool, or a featured tool that carries its own logo. */
export type StripTool = Pick<PublicTool, "slug" | "name"> & {
  /** The tool's canonical URL (src/lib/urls.ts). */
  path: string;
  url?: string | undefined;
  logo?: string | undefined;
  subcategory?: string | null | undefined;
};

function PickChip({ tool, hidden = false }: { tool: StripTool; hidden?: boolean }) {
  const [err, setErr] = useState(false);
  const logo = tool.logo ?? (tool.url ? logoOf(tool.url) : null);
  return (
    <a
      href={tool.path}
      tabIndex={hidden ? -1 : undefined}
      className="group flex w-[15rem] shrink-0 items-center gap-3 rounded-2xl border border-primary/10 bg-background/90 p-2.5 pr-4 shadow-card transition hover:border-primary/40 hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="tool-card-logo h-10 w-10">
        {logo && !err ? (
          <img
            src={logo}
            alt=""
            width={24}
            height={24}
            loading="lazy"
            decoding="async"
            className="h-6 w-6"
            onError={() => setErr(true)}
          />
        ) : (
          tool.name[0]
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold transition-colors group-hover:text-primary">
          {tool.name}
        </span>
        {tool.subcategory && (
          <span className="block truncate text-xs text-muted-foreground">
            {dropAI(tool.subcategory)}
          </span>
        )}
      </span>
    </a>
  );
}

export function CategoryPicksStrip({ picks, label }: { picks: StripTool[]; label: string }) {
  if (picks.length === 0) return null;
  const moving = picks.length >= PICKS_MARQUEE_MIN;
  return (
    <section
      aria-labelledby="top-picks"
      className="mt-6 rounded-3xl border border-primary/10 bg-gradient-to-r from-secondary via-background to-secondary p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="top-picks" className="font-display text-lg font-bold">
          Featured tools <span className="font-medium text-muted-foreground">in {label}</span>
        </h2>
        <p className="text-xs text-muted-foreground">
          Reviewed against each tool&apos;s official website.{" "}
          <a href="/how-we-review" className="font-semibold text-primary hover:underline">
            How we review
          </a>
        </p>
      </div>
      {moving ? (
        <div className="picks-strip -mx-1 mt-3 overflow-hidden px-1 py-1">
          <div
            className="picks-strip__track flex w-max"
            style={{ ["--picks-duration" as string]: `${picks.length * 5}s` }}
          >
            <ul className="flex shrink-0 gap-3 pr-3">
              {picks.map((t) => (
                <li key={t.slug}>
                  <PickChip tool={t} />
                </li>
              ))}
            </ul>
            {/* The second copy only completes the loop: hidden from screen readers and skipped by the keyboard. */}
            <ul aria-hidden className="picks-strip__copy flex shrink-0 gap-3 pr-3">
              {picks.map((t) => (
                <li key={t.slug}>
                  <PickChip tool={t} hidden />
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-3">
          {picks.map((t) => (
            <li key={t.slug}>
              <PickChip tool={t} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Referral codes, offers and campaign banners on a tool page (published, live offers only; see src/lib/offers/model.ts).
// Rendered only when the page data has offers, so a page without any keeps exactly its previous HTML.
// Everything shown is a recorded value: no placeholder codes, no invented amounts, no "verified" claim.
import { ArrowUpRight, Check, Copy, Gift, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  benefitLines,
  CAMPAIGN_TYPE_LABELS,
  formatUtc,
  isLive,
  OFFER_TYPE_LABELS,
  type PublicOffer,
} from "@/lib/offers/model";
import { SPONSORED_REL } from "./ContentViews";

/** Copy button for a code: keyboard reachable, announces the result, falls back to selecting the code. */
export function CopyCode({ code, label }: { code: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeRef = useRef<HTMLElement>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const flash = (next: "copied" | "failed") => {
    setState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2200);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      flash("copied");
    } catch {
      // no clipboard access: select the code so Ctrl+C / long-press copies it
      const el = codeRef.current;
      const sel = window.getSelection();
      if (el && sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      flash("failed");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-primary/35 bg-white/80 p-1.5 pl-4 shadow-[inset_0_1px_0_#fff]">
      <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d5985]">Code</span>
      <code
        ref={codeRef}
        className="min-w-0 flex-1 select-all break-all font-mono text-base font-bold tracking-[0.08em] text-[#1f1a4d] sm:text-lg"
      >
        {code}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy code ${code} for ${label}`}
        className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl sm:w-auto bg-gradient-primary px-4 py-2 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {state === "copied" ? (
          <Check aria-hidden className="h-4 w-4" />
        ) : (
          <Copy aria-hidden className="h-4 w-4" />
        )}
        {state === "copied" ? "Copied!" : state === "failed" ? "Press Ctrl+C" : "Copy Code"}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === "copied"
          ? `Code ${code} copied to clipboard`
          : state === "failed"
            ? "Copy failed: the code is selected, press Ctrl+C"
            : ""}
      </span>
    </div>
  );
}

function Details({ o }: { o: PublicOffer }) {
  return (
    <>
      {o.eligiblePlans || o.eligibility || o.instructions ? (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {o.eligiblePlans && (
            <div>
              <dt className="font-bold text-foreground">Eligible plans</dt>
              <dd className="mt-0.5 text-foreground/75">{o.eligiblePlans}</dd>
            </div>
          )}
          {o.eligibility && (
            <div>
              <dt className="font-bold text-foreground">Who can use it</dt>
              <dd className="mt-0.5 text-foreground/75">{o.eligibility}</dd>
            </div>
          )}
          {o.instructions && (
            <div className="sm:col-span-2">
              <dt className="font-bold text-foreground">How to redeem</dt>
              <dd className="mt-0.5 whitespace-pre-line text-foreground/75">{o.instructions}</dd>
            </div>
          )}
        </dl>
      ) : null}
    </>
  );
}

function Actions({ o, name }: { o: PublicOffer; name: string }) {
  if (!o.url && !o.expiresAt) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {o.url && (
        <a href={o.url} target="_blank" rel={SPONSORED_REL} className="tool-cta">
          <span className="min-w-0">
            {o.ctaLabel || (o.kind === "campaign" ? "View the offer" : `Claim on ${name}`)}
            <span className="sr-only"> (opens in a new tab)</span>
          </span>
          <span aria-hidden className="tool-cta-icon">
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </span>
        </a>
      )}
      {o.expiresAt && (
        <p className="text-xs font-semibold text-[#5d5985]">
          Ends <time dateTime={o.expiresAt}>{formatUtc(o.expiresAt)}</time>
        </p>
      )}
    </div>
  );
}

function Benefits({ o }: { o: PublicOffer }) {
  const lines = benefitLines(o);
  if (!lines.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {lines.map((l) => (
        <li
          key={l}
          className="rounded-full bg-[#4f46e5]/10 px-3 py-1 text-sm font-bold text-[#3b32c4]"
        >
          {l}
        </li>
      ))}
    </ul>
  );
}

export function ToolOffers({
  offers,
  name,
  preview = false,
}: {
  offers: PublicOffer[];
  name: string;
  /** Admin preview: show the card whatever its dates say (scheduled or expired offers included). */
  preview?: boolean;
}) {
  // The page may be a cached static file: once in the browser, drop anything that has expired since it was built.
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => setNow(new Date().toISOString()), []);
  const live = now && !preview ? offers.filter((o) => isLive(o, now)) : offers;
  if (!live.length) return null;
  const campaigns = live.filter((o) => o.kind === "campaign");
  const deals = live.filter((o) => o.kind === "offer");
  return (
    <section id="offers" aria-labelledby="offers-h" className="space-y-4">
      <h2 id="offers-h" className="sr-only">
        Offers for {name}
      </h2>
      {campaigns.map((o) => (
        <article
          key={o.id}
          className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#efeaff] via-white to-[#e7f0ff] p-5 shadow-[0_2px_6px_rgb(40_30_140/.05),0_30px_60px_-36px_rgb(40_30_140/.45)] ring-1 ring-inset ring-white sm:p-7"
        >
          <div className="flex flex-col gap-5 md:flex-row md:items-center">
            {o.imageUrl && (
              <img
                src={o.imageUrl}
                alt=""
                width={320}
                height={180}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full shrink-0 rounded-2xl object-cover md:w-64"
              />
            )}
            <div className="min-w-0 flex-1 space-y-3">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[#4f46e5] ring-1 ring-inset ring-white">
                <Sparkles aria-hidden className="h-3.5 w-3.5" />
                {o.campaignType ? CAMPAIGN_TYPE_LABELS[o.campaignType] : "Campaign"}
              </p>
              <h3 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#120f2a] sm:text-[1.75rem]">
                {o.title}
              </h3>
              {o.bannerText && (
                <p className="text-base font-semibold text-[#35315a]">{o.bannerText}</p>
              )}
              {o.description && (
                <p className="text-sm leading-6 text-foreground/75">{o.description}</p>
              )}
              <Benefits o={o} />
              {o.code && <CopyCode code={o.code} label={o.title} />}
              <Details o={o} />
              <Actions o={o} name={name} />
            </div>
          </div>
        </article>
      ))}
      {deals.length > 0 && (
        <div className={`grid gap-4 ${deals.length > 1 ? "lg:grid-cols-2" : ""}`}>
          {deals.map((o) => (
            <article key={o.id} className="tool-section space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {o.types.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br from-[#7c6dff] to-[#4338ca] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-white"
                  >
                    {t === "referral" && <Gift aria-hidden className="h-3.5 w-3.5" />}
                    {OFFER_TYPE_LABELS[t]}
                  </span>
                ))}
              </div>
              <h3 className="text-lg font-extrabold tracking-tight sm:text-xl">{o.title}</h3>
              {o.description && (
                <p className="text-sm leading-6 text-foreground/75">{o.description}</p>
              )}
              <Benefits o={o} />
              {o.code && <CopyCode code={o.code} label={o.title} />}
              <Details o={o} />
              <Actions o={o} name={name} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

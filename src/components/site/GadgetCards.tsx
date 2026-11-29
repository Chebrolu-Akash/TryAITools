// AI Gadgets cards and detail-page pieces: the product image (the site's own AVIF/WebP copy of the maker's image, lazy,
// with a designed fallback when there is none or it fails to load), the directory card, the facts and specs blocks,
// where to buy and alternatives. Data comes from the published rows only (src/lib/content/reader.ts).
import {
  ArrowUpRight,
  Bot,
  Camera,
  Car,
  Cpu,
  Drone,
  Glasses,
  GraduationCap,
  Headphones,
  HeartPulse,
  Home,
  Languages,
  Lightbulb,
  NotebookPen,
  Palette,
  PawPrint,
  Sparkles,
  Speaker,
  ToyBrick,
  Watch,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AffiliateButton, Img, formatDate } from "@/components/site/ContentViews";
import { GADGET_AVAILABILITY, GADGET_TYPES, type GadgetCard } from "@/lib/content/model";

/** What each category covers, and its icon (sidebar, empty state, fallback image). */
export const GADGET_TYPE_INFO: Record<string, { text: string; Icon: LucideIcon }> = {
  robots: { text: "Humanoid, quadruped, service and other robots driven by AI", Icon: Bot },
  "companion-robots": {
    text: "Desk and home companions that recognise you and react",
    Icon: Sparkles,
  },
  "home-robots": { text: "Robot vacuums, mops and lawn mowers", Icon: Home },
  toys: { text: "Interactive AI toys for kids", Icon: ToyBrick },
  "educational-robots": { text: "Robots and kits for learning coding and AI", Icon: GraduationCap },
  "smart-glasses": { text: "Glasses with an AI assistant, a display or AR", Icon: Glasses },
  wearables: { text: "Smartwatches, AI pendants and assistive devices", Icon: Watch },
  "health-fitness": {
    text: "Smart rings, scales, sleep tech and home gyms with AI",
    Icon: HeartPulse,
  },
  audio: { text: "Earbuds with AI assistants and features", Icon: Headphones },
  translators: { text: "Live speech translation", Icon: Languages },
  productivity: { text: "Pocket AI devices and AI voice recorders", Icon: NotebookPen },
  "smart-speakers": { text: "AI speakers, displays and smart-home hubs", Icon: Speaker },
  cameras: { text: "Security cameras, AI webcams and vision modules", Icon: Camera },
  drones: { text: "Self-flying cameras, consumer and enterprise drones", Icon: Drone },
  pets: { text: "Pet cameras, trackers and smart bird feeders", Icon: PawPrint },
  "ai-pcs": { text: "AI laptops, workstations, developer kits and accelerators", Icon: Cpu },
  automotive: { text: "AI driver assistance and in-car devices", Icon: Car },
  creative: { text: "3D printers and creative tools with AI", Icon: Palette },
  other: { text: "New kinds of AI hardware", Icon: Lightbulb },
};

/** Sidebar order and headings: categories are grouped the way people shop for them. */
export const GADGET_GROUPS: [string, string[]][] = [
  ["Robots", ["robots", "companion-robots", "home-robots", "toys", "educational-robots"]],
  [
    "On you",
    ["smart-glasses", "wearables", "health-fitness", "audio", "translators", "productivity"],
  ],
  ["Home & camera", ["smart-speakers", "cameras", "drones", "pets"]],
  ["Computing & more", ["ai-pcs", "automotive", "creative", "other"]],
];

export const AVAILABILITY_CLS: Record<string, string> = {
  available: "bg-[#dcfce7] text-[#166534]",
  preorder: "bg-[#fef3c7] text-[#92400e]",
  announced: "bg-[#e0e7ff] text-[#3730a3]",
  limited: "bg-[#fef3c7] text-[#92400e]",
  concept: "bg-[#e0e7ff] text-[#3730a3]",
  discontinued: "bg-muted text-muted-foreground",
};

/** "Nov 2026" from a YYYY-MM-DD check date. */
export const checkedMonth = (d: string | null) =>
  d && /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

/** The designed stand-in: soft gradient, the category's icon and the brand, the same size as a photo. */
function Fallback({ g, big = false }: { g: GadgetCard; big?: boolean }) {
  const Icon = GADGET_TYPE_INFO[g.type]?.Icon ?? Cpu;
  return (
    <div
      role="img"
      aria-label={`${g.title}${g.brand ? ` by ${g.brand}` : ""} (no product photo)`}
      className="flex h-full w-full flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-lavender via-secondary to-card"
    >
      <span
        className={`grid place-items-center rounded-2xl bg-card text-primary shadow-soft ${big ? "h-20 w-20" : "h-14 w-14"}`}
      >
        <Icon aria-hidden className={big ? "h-10 w-10" : "h-7 w-7"} />
      </span>
      {g.brand && (
        <span className="max-w-[85%] truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {g.brand}
        </span>
      )}
    </div>
  );
}

/** The product photo: an uploaded image wins, then the site's own AVIF/WebP copy, else the fallback. */
export function GadgetImage({
  g,
  big = false,
  eager = false,
}: {
  g: GadgetCard;
  big?: boolean;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // an image that failed before hydration never fires onError again
    const el = ref.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, [g.imageUrl]);
  const alt = `${g.title}${g.brand ? ` by ${g.brand}` : ""}`;
  const box = `relative aspect-[4/3] w-full overflow-hidden bg-gradient-to-b from-card to-secondary ${big ? "rounded-3xl border border-border" : ""}`;
  if (g.image) return <Img image={g.image} className={box} />;
  if (!g.imageUrl || failed)
    return (
      <div className={box}>
        <Fallback g={g} big={big} />
      </div>
    );
  return (
    <div className={box}>
      <picture>
        <source srcSet={g.imageUrl.replace(/\.webp$/, ".avif")} type="image/avif" />
        <img
          ref={ref}
          src={g.imageUrl}
          alt={alt}
          width={800}
          height={600}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full object-contain ${big ? "p-6" : "p-3"}`}
        />
      </picture>
    </div>
  );
}

const Availability = ({ g, className = "" }: { g: GadgetCard; className?: string }) => (
  <span
    className={`rounded-full px-2.5 py-0.5 text-[0.7rem] font-bold ${AVAILABILITY_CLS[g.availability] ?? ""} ${className}`}
  >
    {GADGET_AVAILABILITY[g.availability]}
  </span>
);

/** Price as the maker lists it (never a sale price), or a pointer to the official site. */
export function PriceLine({ g, large = false }: { g: GadgetCard; large?: boolean }) {
  const month = checkedMonth(g.verifiedAt);
  return (
    <div className="min-w-0">
      <p className={`font-display font-bold ${large ? "text-2xl" : "text-[0.95rem]"}`}>
        {g.price ?? "See official site"}
      </p>
      {g.price && month && (
        <p className="text-[0.7rem] text-muted-foreground">Price last checked {month}</p>
      )}
    </div>
  );
}

/** The directory card: photo, category, brand, name, summary, up to three key specs, price and links. */
export function GadgetCardItem({ g }: { g: GadgetCard }) {
  const chips = (g.specs.length ? g.specs.map((s) => s.value) : g.capabilities).slice(0, 3);
  return (
    <article className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-card transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-soft focus-within:ring-2 focus-within:ring-ring">
      <div className="relative">
        <GadgetImage g={g} />
        <Availability g={g} className="absolute left-3 top-3" />
        {g.featured && (
          <span className="absolute right-3 top-3 rounded-full bg-primary px-2.5 py-0.5 text-[0.7rem] font-bold text-primary-foreground">
            Editor&apos;s pick
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 border-t border-border p-4">
        <p className="text-[0.7rem] font-bold uppercase tracking-wider text-primary">
          {g.subcategory ?? GADGET_TYPES[g.type] ?? g.type}
          {g.brand && (
            <span className="font-medium normal-case tracking-normal text-muted-foreground">
              {" "}
              · {g.brand}
            </span>
          )}
        </p>
        <h3 className="font-display text-[1.05rem] font-semibold leading-snug">
          {/* the title link covers the whole card */}
          <a
            href={`/gadgets/${g.slug}`}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {g.title}
          </a>
        </h3>
        {g.summary && <p className="line-clamp-2 text-sm text-foreground/75">{g.summary}</p>}
        {chips.length > 0 && (
          <ul aria-label="Key specs" className="mt-1 flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <li
                key={c}
                className="max-w-full truncate rounded-lg bg-secondary px-2 py-0.5 text-[0.72rem] font-medium text-secondary-foreground"
              >
                {c}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border pt-3">
          <PriceLine g={g} />
          <span className="flex shrink-0 items-center gap-3 text-sm font-semibold">
            <span className="text-primary">Details</span>
            {g.officialUrl && (
              <a
                href={g.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="relative z-10 inline-flex items-center gap-0.5 text-foreground/75 hover:text-primary"
              >
                Official site <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
                <span className="sr-only"> of {g.title} (opens in a new tab)</span>
              </a>
            )}
          </span>
        </div>
      </div>
    </article>
  );
}

/** Detail page: photo beside the key facts, then specs, what the AI does, where to buy, how we checked, alternatives. */
export function GadgetDetailBlocks({ g, related }: { g: GadgetCard; related: GadgetCard[] }) {
  const alternatives = [
    ...related.filter((r) => g.subcategory && r.subcategory === g.subcategory),
    ...related.filter((r) => !g.subcategory || r.subcategory !== g.subcategory),
  ].slice(0, 4);
  const facts: [string, string | null][] = [
    ["Brand", g.brand],
    ["Category", g.subcategory ?? GADGET_TYPES[g.type] ?? null],
    ["Availability", GADGET_AVAILABILITY[g.availability]],
    ["Where it's sold", g.region],
    ["Facts checked", g.verifiedAt ? formatDate(g.verifiedAt) : null],
  ];
  const box = "rounded-3xl border border-border bg-card p-5 sm:p-6";
  const list = (xs: string[]) => (
    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-foreground/80">
      {xs.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
  return (
    <div className="mb-8 space-y-5">
      <div className="grid gap-5 md:grid-cols-[1.1fr_1fr]">
        <GadgetImage g={g} big eager />
        <div className={`${box} flex flex-col gap-4`}>
          <PriceLine g={g} large />
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            {facts
              .filter((f): f is [string, string] => !!f[1])
              .map(([k, v]) => (
                <div key={k} className="rounded-2xl border border-border bg-secondary/60 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            Prices are the maker&apos;s regular price, not sale prices. Prices and stock change:
            check the seller before buying.
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          {g.specs.length > 0 && (
            <section className={box}>
              <h2 className="text-lg font-bold">Key specifications</h2>
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {g.specs.map((s) => (
                    <tr key={s.label} className="border-b border-border last:border-0">
                      <th
                        scope="row"
                        className="w-2/5 py-2 pr-3 text-left align-top font-normal text-muted-foreground"
                      >
                        {s.label}
                      </th>
                      <td className="py-2 align-top">{s.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">
                Only specifications the maker publishes on its product page.
              </p>
            </section>
          )}
          {(g.capabilities.length > 0 || g.useCases.length > 0) && (
            <div className="grid gap-5 sm:grid-cols-2">
              {g.capabilities.length > 0 && (
                <section className={box}>
                  <h2 className="text-lg font-bold">What the AI does</h2>
                  {list(g.capabilities)}
                </section>
              )}
              {g.useCases.length > 0 && (
                <section className={box}>
                  <h2 className="text-lg font-bold">Good for</h2>
                  {list(g.useCases)}
                </section>
              )}
            </div>
          )}
          {g.features.length > 0 && (
            <section className={box}>
              <h2 className="text-lg font-bold">Key features</h2>
              {list(g.features)}
            </section>
          )}
        </div>
        <div className="space-y-5">
          <section className={box}>
            <h2 className="text-lg font-bold">Where to buy</h2>
            <div className="mt-3 flex flex-col items-start gap-2.5">
              {g.officialUrl && (
                <a
                  href={g.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-sm font-semibold hover:border-primary hover:text-primary"
                >
                  {g.brand ?? "Maker"} official site{" "}
                  <ArrowUpRight aria-hidden className="h-4 w-4" />
                </a>
              )}
              {g.url && (
                <AffiliateButton href={g.url} subtle>
                  {g.retailer ? `View at ${g.retailer}` : "View at retailer"}
                </AffiliateButton>
              )}
              {g.otherRetailers.map((r) => (
                <AffiliateButton key={r.url} href={r.url} subtle>
                  {r.name}
                </AffiliateButton>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {g.url || g.otherRetailers.length > 0 ? (
                <>
                  Retailer links are affiliate links: we may earn a commission at no cost to you.
                  See our{" "}
                  <a href="/affiliate-disclosure" className="underline">
                    affiliate disclosure
                  </a>
                  .
                </>
              ) : (
                "The official link is the maker's own page. We don't earn from it."
              )}
            </p>
          </section>
          {g.sources.length > 0 && (
            <section className={box}>
              <h2 className="text-lg font-bold">How we checked</h2>
              <p className="mt-2 text-sm text-foreground/80">
                Name, specs, price and availability as stated on the maker&apos;s own pages
                {g.verifiedAt ? ` on ${formatDate(g.verifiedAt)}` : ""}.
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {g.sources.map((u) => (
                  <li key={u}>
                    <a
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all font-medium text-primary hover:underline"
                    >
                      {u}
                    </a>
                  </li>
                ))}
              </ul>
              {g.imageUrl && g.imageSource && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Product image:{" "}
                  <a
                    href={g.imageSource}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {g.brand ?? "the maker"}
                  </a>
                  .
                </p>
              )}
            </section>
          )}
        </div>
      </div>

      {alternatives.length > 0 && (
        <section aria-labelledby="alternatives" className="pt-2">
          <h2 id="alternatives" className="text-xl font-bold">
            Alternatives
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Other {(GADGET_TYPES[g.type] ?? "gadgets").toLowerCase()} we list, closest match first.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {alternatives.map((a) => (
              <GadgetCardItem key={a.slug} g={a} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

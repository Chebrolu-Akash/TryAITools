// Tool detail page hero visuals (approved design v5): a calmer V3 Aurora atmosphere and a small soft orb with two quiet
// rings and the category's icon on one glass tile. Decorative only: aria-hidden, no pointer events, never shows data,
// and the floating tile is still for prefers-reduced-motion (.float-tile).
import { ArrowUpRight, ChevronRight, Quote, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

export function ToolHeroBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#fbfaff_0%,#f3f0ff_38%,#e9e4fe_72%,#ddd5fb_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(520px_360px_at_10%_34%,rgb(168_139_255/.3),transparent_70%),radial-gradient(560px_380px_at_88%_22%,rgb(99_179_255/.26),transparent_70%),radial-gradient(520px_340px_at_76%_80%,rgb(255_150_230/.18),transparent_70%),radial-gradient(640px_380px_at_26%_96%,rgb(120_110_255/.3),transparent_70%)]" />
      <div className="absolute right-[-6%] top-[10%] h-[220px] w-[60%] rotate-[8deg] rounded-[50%] bg-[linear-gradient(90deg,rgb(150_130_255/0),rgb(150_130_255/.22)_45%,rgb(110_170_255/.22)_80%,rgb(110_170_255/0))] blur-[48px]" />
      <div className="absolute inset-0 bg-grid-lines opacity-60 [mask-image:radial-gradient(ellipse_55%_60%_at_40%_40%,#000,transparent_75%)]" />
    </div>
  );
}

/** Which composition surrounds the orb: chosen from the page type, never at random. */
export type OrbVariant =
  "tool" | "news" | "article" | "learn" | "book" | "tutorial" | "gadget" | "agent";

const GLASS =
  "bg-white/55 shadow-[inset_0_0_0_1px_rgb(255_255_255/.85),0_18px_36px_-20px_rgb(52_38_190/.45)]";
const Bars = ({ w = ["70%", "90%", "55%"] }: { w?: string[] }) => (
  <span className="flex flex-col gap-1.5">
    {w.map((x, i) => (
      <span
        key={i}
        className={`block rounded-full ${i === 0 ? "h-2 bg-[#5b52e8]/35" : "h-1.5 bg-[#5b52e8]/15"}`}
        style={{ width: x }}
      />
    ))}
  </span>
);

/** Page-type scenery around the orb (all inside the 400x360 orb box; the orb's centre is 200,180, radius 88). */
function Scenery({ variant }: { variant: OrbVariant }) {
  switch (variant) {
    case "tool":
      // small interface glass: a prompt bar and a result card
      return (
        <>
          <span
            className={`absolute bottom-[34px] left-[-6px] flex h-9 w-[150px] items-center gap-2 rounded-full px-3 backdrop-blur-sm ${GLASS}`}
          >
            <span className="h-3 w-3 shrink-0 rounded-full bg-gradient-to-br from-[#8f86ff] to-[#5b52e8]" />
            <span className="h-1.5 flex-1 rounded-full bg-[#5b52e8]/20" />
          </span>
          <span
            className={`absolute left-[14px] top-[46px] w-[92px] rounded-xl p-2.5 backdrop-blur-sm ${GLASS}`}
          >
            <Bars w={["60%", "100%", "75%"]} />
          </span>
        </>
      );
    case "news":
      // layered translucent article cards behind the orb's left side
      return (
        <>
          {[
            "left-[6px] top-[118px] -rotate-[9deg]",
            "left-[38px] top-[76px] -rotate-[3deg]",
            "left-[70px] top-[40px] rotate-[4deg]",
          ].map((pos, i) => (
            <span
              key={pos}
              className={`absolute h-[104px] w-[138px] rounded-2xl p-3 backdrop-blur-sm ${GLASS} ${pos}`}
              style={{ opacity: 0.55 + i * 0.2 }}
            >
              <span className="mb-2.5 block h-7 rounded-lg bg-gradient-to-br from-[#c9c2ff]/70 to-[#9d93ff]/40" />
              <Bars />
            </span>
          ))}
        </>
      );
    case "article":
      // long-form writing (blog, guest articles): one tall glass manuscript and a pull-quote mark
      return (
        <>
          <span
            className={`absolute left-[20px] top-[52px] h-[200px] w-[150px] -rotate-[6deg] rounded-2xl p-3.5 backdrop-blur-sm ${GLASS}`}
          >
            <span className="mb-3 block h-12 rounded-lg bg-gradient-to-br from-[#c9c2ff]/70 to-[#9d93ff]/40" />
            <Bars w={["85%", "100%", "92%", "70%"]} />
            <span className="mt-3 block">
              <Bars w={["40%", "100%", "88%", "60%"]} />
            </span>
          </span>
          <span
            className={`absolute bottom-[40px] left-[96px] grid h-11 w-11 place-items-center rounded-xl backdrop-blur-sm ${GLASS}`}
          >
            <Quote className="h-5 w-5 text-[#5b52e8]/80" />
          </span>
        </>
      );
    case "learn":
      // courses: three quiet glass layers ascending toward the orb (upper right), each with a progress accent
      return (
        <>
          {[
            "left-[118px] top-[214px] w-[236px]",
            "left-[66px] top-[262px] w-[272px]",
            "left-[14px] top-[310px] w-[306px]",
          ].map((pos, i) => (
            <span
              key={pos}
              className={`absolute flex h-[38px] items-center gap-2.5 rounded-2xl px-3.5 backdrop-blur-sm ${GLASS} ${pos}`}
              style={{ opacity: 1 - i * 0.12 }}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-br from-[#8f86ff] to-[#5b52e8]" />
              <span
                className="h-2 rounded-full bg-[#5b52e8]/15"
                style={{ width: `${62 - i * 14}%` }}
              >
                <span
                  className="block h-full rounded-full bg-gradient-to-r from-[#8f86ff] to-[#5b52e8]/70"
                  style={{ width: `${78 - i * 22}%` }}
                />
              </span>
            </span>
          ))}
        </>
      );
    case "book":
      // books: three glass pages fanned out under the orb, the centre one forward
      return (
        <>
          {[
            "left-[52px] top-[200px] -rotate-[16deg] opacity-80",
            "left-[228px] top-[200px] rotate-[16deg] opacity-80",
            "left-[140px] top-[188px]",
          ].map((pos) => (
            <span
              key={pos}
              className={`absolute h-[150px] w-[120px] origin-bottom rounded-2xl p-3 backdrop-blur-sm ${GLASS} ${pos}`}
            >
              <span className="mb-2.5 block h-8 rounded-lg bg-gradient-to-br from-[#c9c2ff]/70 to-[#9d93ff]/40" />
              <Bars w={["85%", "100%", "70%", "90%"]} />
            </span>
          ))}
        </>
      );
    case "tutorial":
      // a dotted path of steps leading to the orb's edge; the dashes flow toward it
      return (
        <svg viewBox="0 0 400 360" className="absolute inset-0 h-full w-full overflow-visible">
          <path
            d="M 18 332 C 90 340, 60 250, 128 232"
            fill="none"
            stroke="rgb(83 83 241 / .7)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="1 8"
            className="orb-path-flow"
          />
          {[
            [18, 332, 7],
            [74.5, 291.75, 6],
            [128, 232, 5],
          ].map(([x, y, r]) => (
            <g key={x}>
              <circle cx={x} cy={y} r={r! + 5} fill="rgb(255 255 255 / .55)" />
              <circle cx={x} cy={y} r={r} fill="#fff" stroke="#6d63f0" strokeWidth="1.5" />
            </g>
          ))}
        </svg>
      );
    case "gadget":
      // product showcase: a soft spotlight from above and a glass pedestal under the orb
      return (
        <>
          <span className="absolute left-1/2 top-[-30px] h-[300px] w-[300px] -translate-x-1/2 bg-[linear-gradient(180deg,rgb(255_255_255/.7),rgb(255_255_255/0)_85%)] blur-[18px] [clip-path:polygon(42%_0,58%_0,100%_100%,0_100%)]" />
          <span className="absolute left-1/2 top-[262px] h-[46px] w-[250px] -translate-x-1/2 rounded-[50%] bg-[linear-gradient(180deg,#e4deff,#b9aff7)] shadow-[0_30px_50px_-20px_rgb(52_38_190/.55)]" />
          <span className="absolute left-1/2 top-[240px] h-[50px] w-[250px] -translate-x-1/2 rounded-[50%] bg-white/75 shadow-[inset_0_0_0_1px_#fff,inset_0_-8px_18px_rgb(120_104_255/.2)]" />
        </>
      );
    case "agent":
      // a small network: a few satellite nodes linked to the orb by thin glowing lines
      return (
        <>
          <svg viewBox="0 0 400 360" className="absolute inset-0 h-full w-full overflow-visible">
            <g stroke="rgb(110 100 255 / .4)" strokeWidth="1.2">
              {AGENT_NODES.map(([x, y]) => (
                <line key={x} x1="200" y1="180" x2={x} y2={y} />
              ))}
              <line
                x1={AGENT_NODES[0]![0]}
                y1={AGENT_NODES[0]![1]}
                x2={AGENT_NODES[3]![0]}
                y2={AGENT_NODES[3]![1]}
                strokeDasharray="2 5"
              />
            </g>
          </svg>
          {AGENT_NODES.map(([x, y, d]) => (
            <span
              key={x}
              className="absolute rounded-full bg-[radial-gradient(circle_at_34%_28%,#fff,#d9d3ff_45%,#8a7ef2)] shadow-[0_10px_20px_-8px_rgb(70_56_200/.6),inset_0_0_0_1px_#fff]"
              style={{ left: x! - d! / 2, top: y! - d! / 2, width: d, height: d }}
            />
          ))}
        </>
      );
  }
}
// Where the orb (with its ring and dots) sits when the scenery needs it off centre: [dx, dy] from 200,180.
const ORB_SHIFT: Partial<Record<OrbVariant, [number, number]>> = {
  learn: [50, -62],
  book: [0, -66],
};

const AGENT_NODES: [number, number, number][] = [
  [52, 92, 26],
  [352, 70, 20],
  [366, 268, 24],
  [40, 270, 18],
];

/**
 * The V5 hero orb (tool and detail pages): the same orb, glow and glass everywhere, the page type's scenery around it
 * and two light dots orbiting on the tilted ring. Decorative only (aria-hidden, no pointer events); every motion stops
 * for prefers-reduced-motion (.orb-dot, .orb-path-flow, .float-tile in styles.css). Shown from lg or xl only.
 */
export function HeroOrb({
  Icon,
  variant = "tool",
  from = "lg",
}: {
  Icon: LucideIcon;
  variant?: OrbVariant;
  from?: "lg" | "xl";
}) {
  const shift = ORB_SHIFT[variant];
  const move = shift && { transform: `translate(${shift[0]}px, ${shift[1]}px)` };
  return (
    <div
      aria-hidden
      data-orb={variant}
      className={`pointer-events-none relative isolate hidden h-[360px] w-[400px] shrink-0 ${from === "xl" ? "xl:block" : "lg:block"}`}
    >
      <div className="absolute inset-0" style={move}>
        <div className="absolute left-1/2 top-1/2 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(140_124_255/.28),rgb(150_130_255/.08)_60%,transparent)]" />
      </div>
      <Scenery variant={variant} />
      {/* orb, ring and dots move as one so the dots keep riding the ring */}
      <div className="absolute inset-0" style={move}>
        <svg viewBox="0 0 400 360" className="absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <linearGradient id="hero-orb-ring" x1="0" x2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset=".5" stopColor="#fff" stopOpacity=".85" />
              <stop offset="1" stopColor="#8f9cff" stopOpacity=".2" />
            </linearGradient>
          </defs>
          <g transform="rotate(-16 200 180)" fill="none">
            {variant === "tool" && (
              <>
                <ellipse
                  cx="200"
                  cy="180"
                  rx="190"
                  ry="62"
                  stroke="url(#hero-orb-ring)"
                  strokeWidth="1.2"
                />
                <ellipse
                  cx="200"
                  cy="180"
                  rx="140"
                  ry="46"
                  stroke="rgb(83 83 241 / .22)"
                  strokeDasharray="2 6"
                />
              </>
            )}
            {/* the ring the two dots ride */}
            <ellipse
              cx="200"
              cy="180"
              rx="150"
              ry="50"
              stroke="rgb(255 255 255 / .45)"
              strokeWidth="1"
            />
          </g>
        </svg>
        <div className="absolute left-1/2 top-1/2 z-[2] h-44 w-44 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-[radial-gradient(circle_at_34%_28%,#fff_0%,#efecff_22%,#c3baff_52%,#8a7ef2_80%,#6a5de0_100%)] shadow-[0_34px_64px_-30px_rgb(70_56_200/.6),inset_-14px_-18px_40px_rgb(60_46_180/.25),inset_0_0_0_1px_rgb(255_255_255/.6)]">
          <div className="absolute inset-[-20%] bg-[conic-gradient(from_210deg,rgb(140_175_255/0),rgb(140_175_255/.35),rgb(200_150_255/.3),rgb(140_120_255/0)_60%)] mix-blend-screen blur-[20px]" />
          <div className="absolute left-[18%] top-[12%] h-[22%] w-[38%] -rotate-[24deg] rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_255_255/.9),rgb(255_255_255/0))]" />
        </div>
        <span className="orb-dot h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_10px_3px_rgb(255_255_255/.85)]" />
        <span className="orb-dot orb-dot-b h-2 w-2 rounded-full bg-[#eef0ff] shadow-[0_0_8px_2px_rgb(255_255_255/.8)]" />
      </div>
      <span
        className="float-tile absolute right-[6%] top-[10%] z-[4] grid h-[50px] w-[50px] place-items-center rounded-2xl bg-white/80 text-[#5b52e8] shadow-[inset_0_0_0_1px_#fff,0_14px_30px_-14px_rgb(60_50_190/.45)]"
        style={{ "--tile-rot": "8deg" } as CSSProperties}
      >
        <Icon className="h-[22px] w-[22px]" />
      </span>
    </div>
  );
}

/** V5 hero chips: a clear glass chip for links and key facts, a softer one for secondary facts. */
export const HERO_CHIP =
  "rounded-full bg-white/75 px-3.5 py-1.5 text-xs font-semibold text-primary shadow-[0_6px_16px_-10px_rgb(60_50_180/.5)] ring-1 ring-inset ring-white sm:text-[13px]";
export const HERO_CHIP_SOFT =
  "rounded-full bg-white/40 px-3.5 py-1.5 text-xs font-semibold text-[#35315a] ring-1 ring-inset ring-white/70 sm:text-[13px]";

// Detail titles run from one word to a full headline: three steps keep short names bold and long ones readable.
const titleSize = (t: string) =>
  t.length <= 18
    ? "text-4xl leading-[1] sm:text-6xl lg:text-[4.25rem]"
    : t.length <= 48
      ? "text-[2rem] leading-[1.08] sm:text-5xl lg:text-[3.25rem]"
      : "text-[1.75rem] leading-[1.15] sm:text-4xl lg:text-[2.75rem]";

/**
 * The V5 detail-page hero for Learning Hub, News, Gadgets and Agents (the tool page has its own markup). Every field
 * except the trail, type and title is optional and hidden when empty; nothing here invents data.
 */
export function DetailHero({
  frame,
  trail,
  type,
  category,
  visual,
  title,
  lead,
  meta,
  chips,
  actions,
  note,
  Icon,
  orb = "tool",
}: {
  /** the page's content frame (max width + page-x) so the hero lines up with the body below */
  frame: string;
  trail: { label: string; href?: string }[];
  type: string;
  category?: string | null | undefined;
  /** logo or thumbnail beside the title, already framed */
  visual?: ReactNode;
  title: string;
  lead?: ReactNode;
  meta?: ReactNode;
  chips?: ReactNode;
  actions?: ReactNode;
  note?: ReactNode;
  /** decorative orb icon, shown from xl only so it never crowds the title */
  Icon?: LucideIcon | undefined;
  /** the orb's page-type composition */
  orb?: OrbVariant | undefined;
}) {
  return (
    <section className="relative isolate -mt-[5.5rem] overflow-hidden rounded-b-[2.5rem] pt-[5.5rem] sm:rounded-b-[3rem]">
      <ToolHeroBackdrop />
      <div className={`${frame} relative flex items-center gap-10 pb-12 pt-5 sm:pb-16 sm:pt-8`}>
        <div className="min-w-0 flex-1">
          <nav aria-label="Breadcrumb">
            <ol className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-2xl bg-white/55 px-3.5 py-1.5 text-xs text-[#57537a] ring-1 ring-inset ring-white/85 backdrop-blur-md sm:rounded-full sm:text-sm">
              <li>
                <a href="/" className="hover:text-primary">
                  TryAITools
                </a>
              </li>
              {trail.map((t) => (
                <li key={t.label} className="flex min-w-0 items-center gap-1">
                  <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  {t.href ? (
                    <a href={t.href} className="hover:text-primary">
                      {t.label}
                    </a>
                  ) : (
                    <span aria-current="page" className="font-semibold text-foreground">
                      {t.label}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <p className="mt-6 flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#4f46e5] sm:text-xs">
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-[2px] bg-gradient-to-br from-[#7c6dff] to-[#4338ca]"
            />
            <span className="shrink-0 whitespace-nowrap">{type}</span>
            {category && (
              <>
                <span aria-hidden className="h-px w-6 shrink-0 bg-[#4f46e5]/35 sm:w-10" />
                <span className="min-w-0 truncate text-[#5d5985]">{category}</span>
              </>
            )}
          </p>
          <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
            {visual && (
              <span className="grid w-fit shrink-0 place-items-center rounded-[1.5rem] bg-gradient-to-br from-white/95 to-[#f0ecff]/80 p-2 shadow-[inset_0_0_0_1px_#fff,0_0_0_6px_rgb(255_255_255/.28),0_24px_48px_-20px_rgb(52_38_190/.6)]">
                {visual}
              </span>
            )}
            <h1
              className={`min-w-0 break-words font-display font-bold tracking-[-0.03em] text-[#120f2a] ${titleSize(title)}`}
            >
              {title}
            </h1>
          </div>
          {lead && (
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-[#35315a] sm:text-xl">
              {lead}
            </p>
          )}
          {meta && <div className="mt-4 text-sm text-[#57537a]">{meta}</div>}
          {chips && (
            <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-semibold sm:text-[13px]">
              {chips}
            </div>
          )}
          {actions && <div className="mt-7 flex flex-wrap items-center gap-3">{actions}</div>}
          {note && (
            <div className="mt-6 flex max-w-2xl items-start gap-2 rounded-2xl bg-white/50 px-3.5 py-2.5 text-sm text-[#57537a] ring-1 ring-inset ring-white/80">
              {note}
            </div>
          )}
        </div>
        {Icon && <HeroOrb Icon={Icon} variant={orb} from="xl" />}
      </div>
    </section>
  );
}

/** The V5 primary action (glass pill + arrow), for any outbound link. */
export function HeroCta({
  href,
  rel = "noopener noreferrer",
  children,
}: {
  href: string;
  rel?: string;
  children: ReactNode;
}) {
  return (
    <a href={href} target="_blank" rel={rel} className="tool-cta">
      <span className="min-w-0">
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </span>
      <span aria-hidden className="tool-cta-icon">
        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
      </span>
    </a>
  );
}

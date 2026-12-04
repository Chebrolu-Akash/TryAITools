// Shared backdrop for the section landing heroes (AI News, AI Gadgets, Guest Articles, Blog, AI Learning Hub, AI
// Agents): the v6 section atmosphere (see SectionAtmosphere) and a few floating glass icon tiles that match the
// section. Purely decorative: aria-hidden, no pointer events, clipped to the hero (no sideways scroll), faded
// out at the bottom so the hero melts into the page, and still for prefers-reduced-motion (the .float-tile rule).
import {
  BookOpen,
  Bot,
  Cpu,
  FileText,
  GraduationCap,
  Headphones,
  Lightbulb,
  Monitor,
  Newspaper,
  NotebookPen,
  PenLine,
  Radio,
  Smartphone,
  Sparkles,
  TrendingUp,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

export type DecorTheme = "news" | "gadgets" | "guest" | "blog" | "learn" | "agents";

const ICONS: Record<DecorTheme, LucideIcon[]> = {
  news: [Newspaper, TrendingUp, Radio, Zap],
  gadgets: [Cpu, Monitor, Smartphone, Headphones],
  guest: [PenLine, FileText, Sparkles, Lightbulb],
  blog: [NotebookPen, FileText, PenLine, Lightbulb],
  learn: [GraduationCap, BookOpen, Lightbulb, Sparkles],
  agents: [Bot, Workflow, Zap, Cpu],
};

// Tile spots, measured from the hero's content area (below the header). "centred" heroes keep the middle clear for the
// text; "side" (AI News: headline left, search right) and "split" (Guest Articles: text left, cards right) heroes put two
// tiles in the free space between the columns, from xl only, where that space is wide enough.
type Layout = "centred" | "side" | "split";
const SPOTS: Record<Layout, { at: string; rot: string; delay: string }[]> = {
  centred: [
    { at: "left-[2%] top-[34%] xl:left-[9%]", rot: "-8deg", delay: "0s" },
    { at: "right-[2%] top-[30%] xl:right-[9%]", rot: "8deg", delay: "-1.5s" },
    { at: "left-[3%] top-[66%] xl:left-[15%]", rot: "6deg", delay: "-3s" },
    { at: "right-[3%] top-[64%] xl:right-[15%]", rot: "-6deg", delay: "-4.5s" },
  ],
  side: [
    { at: "left-[56%] top-[6%]", rot: "-8deg", delay: "0s" },
    { at: "left-[66%] top-[28%]", rot: "6deg", delay: "-3s" },
  ],
  split: [
    { at: "left-[41%] top-[4%]", rot: "-8deg", delay: "0s" },
    { at: "left-[44%] bottom-[10%]", rot: "6deg", delay: "-3s" },
  ],
};

// Each section keeps one small accent: the second colour of the aurora ribbon (approved design v6).
const ACCENT: Record<DecorTheme | "tools", string> = {
  tools: "110 160 255",
  news: "96 176 255",
  learn: "176 132 255",
  gadgets: "90 190 240",
  guest: "255 150 205",
  blog: "200 140 255",
  agents: "120 130 255",
};

/** The section pages' atmosphere (v6): V3 Aurora's layers, restrained (no orb): a lavender wash, colour glows, two
 *  blurred aurora ribbons (one drifting; still for reduced motion), a soft light from above and a faint grid. With
 *  `fade` it melts into the white page at the bottom. Decorative only; the parent must be positioned and clip. */
export function SectionAtmosphere({
  theme,
  fade = true,
}: {
  theme: DecorTheme | "tools";
  fade?: boolean;
}) {
  const a = ACCENT[theme];
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-0 overflow-hidden ${fade ? "[mask-image:linear-gradient(to_bottom,#000_62%,transparent)]" : ""}`}
    >
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#f7f5ff_0%,#f0ecff_46%,#e9e3fe_100%)]" />
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(520px 360px at 11% 30%, rgb(160 135 255 / .3), transparent 70%), radial-gradient(560px 380px at 89% 22%, rgb(${a} / .24), transparent 70%), radial-gradient(520px 340px at 74% 78%, rgb(255 160 230 / .14), transparent 70%), radial-gradient(620px 380px at 24% 88%, rgb(120 110 255 / .22), transparent 70%)`,
        }}
      />
      <div
        className="absolute left-[-10%] top-[18%] h-[190px] w-[72%] -rotate-[7deg] animate-[agents-drift_16s_ease-in-out_infinite_alternate] rounded-[50%] blur-[52px] motion-reduce:animate-none"
        style={{
          background: `linear-gradient(90deg, rgb(150 130 255 / 0), rgb(150 130 255 / .26) 40%, rgb(${a} / .24) 78%, rgb(${a} / 0))`,
        }}
      />
      <div className="absolute right-[-12%] top-[46%] h-[130px] w-[62%] rotate-6 rounded-[50%] bg-[linear-gradient(90deg,rgb(255_160_225/0),rgb(255_160_225/.14)_45%,rgb(140_120_255/.18)_80%,rgb(140_120_255/0))] blur-[46px]" />
      <div className="absolute left-1/2 top-[-260px] h-[520px] w-[1100px] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_255_255/.95),rgb(255_255_255/0))]" />
      <div className="absolute inset-0 bg-grid-lines opacity-80 [mask-image:radial-gradient(ellipse_62%_58%_at_50%_46%,#000,transparent_75%)]" />
    </div>
  );
}

export function HeroDecor({ theme, layout = "centred" }: { theme: DecorTheme; layout?: Layout }) {
  const spots = SPOTS[layout];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <SectionAtmosphere theme={theme} />
      {/* tiles sit below the header strip the hero runs up behind */}
      <div className="absolute inset-x-0 bottom-0 top-[5.5rem]">
        {spots.map((spot, i) => {
          const Icon = ICONS[theme][i]!;
          return (
            <span
              key={i}
              className={`float-tile absolute place-items-center rounded-2xl border border-white/90 bg-white/75 text-primary shadow-[0_18px_36px_-14px_color-mix(in_oklab,var(--primary)_55%,transparent)] backdrop-blur-md ${
                // centred heroes: small tiles hugging the edges (two from md, four from lg), full size and further in from xl;
                // side/split heroes: only from xl, where the gap between the columns is wide enough
                layout !== "centred"
                  ? "hidden h-12 w-12 xl:grid"
                  : i < 2
                    ? "hidden h-10 w-10 md:grid xl:h-14 xl:w-14"
                    : "hidden h-10 w-10 lg:grid xl:h-12 xl:w-12"
              } ${spot.at}`}
              style={{ "--tile-rot": spot.rot, animationDelay: spot.delay } as CSSProperties}
            >
              <Icon className="h-1/2 w-1/2" />
            </span>
          );
        })}
      </div>
    </div>
  );
}

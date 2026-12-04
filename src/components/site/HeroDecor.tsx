// Shared backdrop for the section landing heroes (AI News, AI Gadgets, Guest Articles, Blog, AI Learning Hub, AI
// Agents), in the AI Tools homepage's style: soft colour glows, a fading grid and a few floating glass icon tiles that
// match the section. Purely decorative: aria-hidden, no pointer events, clipped to the hero (no sideways scroll), faded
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

export function HeroDecor({ theme, layout = "centred" }: { theme: DecorTheme; layout?: Layout }) {
  const spots = SPOTS[layout];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {/* glows and grid fade out towards the bottom, so the hero melts into the page */}
      <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,#000_50%,transparent)]">
        <div className="absolute inset-0 bg-hero-glows opacity-90" />
        <div className="absolute inset-0 bg-grid-lines [mask-image:radial-gradient(ellipse_70%_60%_at_50%_45%,#000,transparent_75%)]" />
      </div>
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

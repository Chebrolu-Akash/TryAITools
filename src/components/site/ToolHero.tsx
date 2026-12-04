// Tool detail page hero visuals (approved design v5): a calmer V3 Aurora atmosphere and a small soft orb with two quiet
// rings and the category's icon on one glass tile. Decorative only: aria-hidden, no pointer events, never shows data,
// and the floating tile is still for prefers-reduced-motion (.float-tile).
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";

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

export function ToolOrb({ Icon, from = "lg" }: { Icon: LucideIcon; from?: "lg" | "xl" }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none relative hidden h-[360px] w-[400px] shrink-0 ${from === "xl" ? "xl:block" : "lg:block"}`}
    >
      <div className="absolute left-1/2 top-1/2 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(140_124_255/.28),rgb(150_130_255/.08)_60%,transparent)]" />
      <svg viewBox="0 0 400 360" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="tool-orb-ring" x1="0" x2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset=".5" stopColor="#fff" stopOpacity=".85" />
            <stop offset="1" stopColor="#8f9cff" stopOpacity=".2" />
          </linearGradient>
        </defs>
        <g transform="rotate(-16 200 180)" fill="none">
          <ellipse
            cx="200"
            cy="180"
            rx="190"
            ry="62"
            stroke="url(#tool-orb-ring)"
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
        </g>
        <circle cx="14" cy="214" r="3" fill="#fff" />
        <circle cx="386" cy="140" r="2.5" fill="#fff" />
      </svg>
      <div className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-[radial-gradient(circle_at_34%_28%,#fff_0%,#efecff_22%,#c3baff_52%,#8a7ef2_80%,#6a5de0_100%)] shadow-[0_34px_64px_-30px_rgb(70_56_200/.6),inset_-14px_-18px_40px_rgb(60_46_180/.25),inset_0_0_0_1px_rgb(255_255_255/.6)]">
        <div className="absolute inset-[-20%] bg-[conic-gradient(from_210deg,rgb(140_175_255/0),rgb(140_175_255/.35),rgb(200_150_255/.3),rgb(140_120_255/0)_60%)] mix-blend-screen blur-[20px]" />
        <div className="absolute left-[18%] top-[12%] h-[22%] w-[38%] -rotate-[24deg] rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_255_255/.9),rgb(255_255_255/0))]" />
      </div>
      <span
        className="float-tile absolute right-[6%] top-[10%] grid h-[50px] w-[50px] place-items-center rounded-2xl bg-white/80 text-[#5b52e8] shadow-[inset_0_0_0_1px_#fff,0_14px_30px_-14px_rgb(60_50_190/.45)]"
        style={{ "--tile-rot": "8deg" } as CSSProperties}
      >
        <Icon className="h-[22px] w-[22px]" />
      </span>
    </div>
  );
}

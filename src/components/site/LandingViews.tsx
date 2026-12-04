// Shared pieces of the section landing pages (AI News, AI Learning Hub, AI Gadgets, Blog, Guest Articles), from the
// approved design board v2: one pale hero family (discovery / compact / split), a pill search, wrapping filter chips, a
// category rail (the AI Tools category pages' sidebar on desktop, wrapping chips below 1024px), 16px cards, section
// heads, an honest empty state and a closing band. Tailwind utilities only, plus the existing
// read-only .agents-hero / .agents-glow / .agents-gradient-text classes, so no global style changes.
import { ArrowRight, Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Crumbs } from "@/components/site/SectionLanding";
import { DirectoryNavMobile } from "@/components/site/DirectoryNav";
import { HeroDecor, type DecorTheme } from "@/components/site/HeroDecor";

type Variant = "discovery" | "compact" | "split";

// One hero size for every section landing page (AI News, Learning Hub, Gadgets, Guest Articles, Blog): the same top and
// bottom spacing, and the same minimum height (it includes the 5.5rem the hero runs up behind the header), with the
// content centred vertically inside it. A hero with more content simply grows; nothing is clipped.
export const HERO_PAD = "pt-[0.4rem] pb-[1.6rem] sm:pt-[1.25rem] sm:pb-9 lg:pt-10 lg:pb-14";
export const HERO_MIN_H = "min-h-[30rem] lg:min-h-[35rem]";
const TITLE: Record<Variant, string> = {
  discovery: "text-[2rem] sm:text-[2.9rem] lg:text-[3.75rem]",
  compact: "text-[1.85rem] sm:text-[2.6rem] lg:text-[2.9rem]",
  split: "text-[2rem] sm:text-[2.9rem] lg:text-[3.25rem]",
};

export function LandingHero({
  variant,
  crumbs,
  eyebrow,
  title,
  accent,
  lead,
  children,
  aside,
  softGlow,
  bottom,
  decor,
}: {
  variant: Variant;
  crumbs: { label: string; href?: string }[];
  eyebrow?: ReactNode;
  title: ReactNode;
  /** the gradient-coloured end of the headline */
  accent?: ReactNode;
  lead?: ReactNode;
  /** under the lead (search, chips, actions) */
  children?: ReactNode;
  /** split variant: the right-hand column */
  aside?: ReactNode;
  softGlow?: boolean;
  /** full-width content below the hero text (e.g. the Learning Hub format cards) */
  bottom?: ReactNode;
  /** the section's floating icons and glows behind the hero */
  decor?: DecorTheme;
}) {
  const centred = variant !== "split";
  const text = (
    <div className={`min-w-0 ${centred ? "text-center [&_nav_ol]:justify-center" : ""}`}>
      <Crumbs trail={crumbs} />
      {eyebrow && <Eyebrow left={!centred}>{eyebrow}</Eyebrow>}
      <h1
        className={`mt-3 text-balance font-display font-bold leading-[1.1] tracking-[-0.02em] sm:mt-4 sm:leading-[1.08] ${TITLE[variant]}`}
      >
        {title}
        {accent && (
          <>
            {" "}
            <span className="agents-gradient-text">{accent}</span>
          </>
        )}
      </h1>
      {lead && (
        <div
          className={`mt-3 max-w-[40rem] text-pretty text-[0.95rem] leading-relaxed text-foreground/75 sm:mt-4 sm:text-[1.0625rem] ${centred ? "mx-auto" : ""}`}
        >
          {lead}
        </div>
      )}
      {children}
    </div>
  );
  return (
    <>
      {/* The hero runs up behind the transparent header (-mt/pt cancel the page's 5.5rem), so there is no white strip above it. */}
      <section
        className={`agents-hero relative isolate -mt-[5.5rem] flex flex-col overflow-hidden pt-[5.5rem] ${HERO_MIN_H}`}
      >
        {/* without decor the drifting glow is the background; with it, the v6 atmosphere replaces the glow */}
        {!decor && <div aria-hidden className={`agents-glow ${softGlow ? "opacity-50" : ""}`} />}
        {decor && <HeroDecor theme={decor} layout={variant === "split" ? "split" : "centred"} />}
        <div
          className={`page-container relative flex w-full flex-1 flex-col justify-center ${HERO_PAD}`}
        >
          {variant === "split" ? (
            <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-12">
              {text}
              {/* split aside: beside the text from lg; below lg it follows the hero (below), so the hero keeps the shared height */}
              {aside && <div className="hidden min-w-0 lg:block">{aside}</div>}
            </div>
          ) : (
            text
          )}
          {bottom}
        </div>
      </section>
      {variant === "split" && aside && <div className="page-container pt-6 lg:hidden">{aside}</div>}
    </>
  );
}

export function Eyebrow({ children, left }: { children: ReactNode; left?: boolean }) {
  return (
    <p
      className={`${left ? "" : "mx-auto"} mt-[0.9rem] flex w-fit max-w-full items-center gap-[0.45rem] truncate rounded-full border border-primary/20 bg-background/80 px-[0.8rem] py-[0.32rem] text-[0.72rem] font-semibold text-primary shadow-soft sm:mt-5 sm:px-4 sm:py-1.5 sm:text-[0.8125rem] [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0`}
    >
      {children}
    </p>
  );
}

/** A GET search form shaped as a pill; the button is icon-only below 640px so it always fits. */
export function PillSearch({
  action,
  label,
  placeholder,
  defaultValue,
  maxLength = 80,
  className = "",
}: {
  action: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
  maxLength?: number;
  className?: string;
}) {
  return (
    <form
      action={action}
      method="get"
      role="search"
      className={`flex items-center gap-1.5 rounded-full bg-background p-[0.32rem] shadow-soft ring-1 ring-primary/15 focus-within:ring-2 focus-within:ring-primary sm:p-[0.45rem] ${className}`}
    >
      <Search aria-hidden className="ml-2.5 h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <label className="sr-only" htmlFor={`${action}-q`}>
        {label}
      </label>
      <input
        id={`${action}-q`}
        type="search"
        name="q"
        defaultValue={defaultValue}
        maxLength={maxLength}
        placeholder={placeholder}
        className="min-w-0 flex-1 truncate bg-transparent px-1 py-1.5 text-[0.9rem] outline-none placeholder:text-muted-foreground sm:text-base"
      />
      <button
        type="submit"
        aria-label="Search"
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-gradient-primary p-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90 sm:px-5 sm:py-2.5"
      >
        <Search aria-hidden className="h-4 w-4 sm:hidden" />
        <span className="hidden sm:inline">Search</span>
      </button>
    </form>
  );
}

export function chipClass(on: boolean) {
  return `inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full xl:min-h-0 border px-2.5 py-1 text-[0.8125rem] font-semibold sm:px-3.5 sm:py-1.5 sm:text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
    on
      ? "border-primary bg-primary text-primary-foreground shadow-soft"
      : "border-border bg-background text-foreground/80 hover:border-primary/40 hover:text-primary"
  }`;
}

const Count = ({ n, on }: { n: number; on: boolean }) => (
  <span
    className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${on ? "bg-primary-foreground/20 text-primary-foreground" : "bg-secondary text-muted-foreground"}`}
  >
    {n.toLocaleString()}
  </span>
);

/** Single-choice filter chips (client-side). They wrap onto new lines, so no option is ever hidden off-screen. */
export function ChipGroup({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  /** value, label, an optional count and an optional icon (hidden below 640px, like the category rail's) */
  options: [string, string, number?, (LucideIcon | undefined)?][];
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex flex-wrap items-center gap-1.5 sm:gap-2 ${className}`}
    >
      {options.map(([v, text, n, Icon]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={chipClass(value === v)}
        >
          {Icon && <Icon aria-hidden className="hidden h-4 w-4 shrink-0 opacity-80 sm:block" />}
          {text}
          {n !== undefined && <Count n={n} on={value === v} />}
        </button>
      ))}
    </div>
  );
}

export type RailItem = {
  label: string;
  href: string;
  active: boolean;
  count?: number;
  Icon?: LucideIcon;
};

/**
 * Category navigation in the AI Tools category pages' pattern: from 1024px a sticky "Categories" sidebar with icons,
 * counts and the active item filled; below that the shared sticky category picker.
 */
export function CategoryRail({
  title,
  ariaLabel,
  items,
}: {
  title: string;
  ariaLabel: string;
  items: RailItem[];
}) {
  return (
    <>
      <DirectoryNavMobile
        title="Category"
        hideFrom="lg"
        current={items.find((it) => it.active)?.href ?? ""}
        items={items.map(({ label, href, count, Icon }) => ({
          key: href,
          label,
          href,
          ...(count !== undefined ? { count } : {}),
          ...(Icon ? { icon: <Icon aria-hidden className="h-4 w-4 opacity-80" /> } : {}),
        }))}
      />
      <nav
        aria-label={ariaLabel}
        className="hidden min-w-0 lg:sticky lg:block lg:top-24 lg:rounded-3xl lg:border lg:border-border lg:bg-secondary lg:p-3"
      >
        <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground lg:mb-0 lg:px-3 lg:pb-2 lg:pt-2.5">
          {title}
        </p>
        <ul className="flex flex-wrap gap-1.5 sm:gap-2 lg:flex-col lg:gap-0.5">
          {items.map(({ label, href, active, count, Icon }) => (
            <li key={href}>
              <a
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-10 items-center justify-between gap-1.5 rounded-full border px-2.5 py-1 text-[0.8125rem] font-semibold sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:rounded-xl lg:border-transparent lg:px-3 lg:py-2.5 ${
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-soft lg:shadow-none"
                    : "border-border bg-background text-foreground/80 hover:border-primary/40 hover:text-primary lg:bg-transparent lg:hover:bg-accent"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  {Icon && (
                    <Icon aria-hidden className="hidden h-4 w-4 shrink-0 opacity-80 sm:block" />
                  )}
                  <span className="min-w-0 break-words leading-snug">{label}</span>
                </span>
                {count !== undefined && (
                  <span
                    className={`text-xs tabular-nums ${active ? "text-primary-foreground/85" : "text-muted-foreground"}`}
                  >
                    {count.toLocaleString()}
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

export const CARD =
  "relative flex min-w-0 flex-col rounded-2xl border border-border bg-background p-4 shadow-card sm:p-[1.1rem]";
export const CARD_HOVER =
  "transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-soft";
export const KICKER =
  "text-[0.68rem] font-bold uppercase leading-none tracking-[0.08em] text-primary";

export function SectionHead({
  id,
  title,
  text,
  link,
}: {
  id?: string;
  title: ReactNode;
  text?: ReactNode;
  link?: { href: string; label: string };
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="min-w-0">
        <h2
          id={id}
          className="scroll-mt-28 font-display text-[1.4rem] font-bold tracking-[-0.01em] sm:text-[1.875rem]"
        >
          {title}
        </h2>
        {text && <p className="mt-1 text-[0.85rem] text-muted-foreground">{text}</p>}
      </div>
      {link && <TextLink href={link.href}>{link.label}</TextLink>}
    </div>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="inline-flex items-center gap-1 whitespace-nowrap text-[0.85rem] font-semibold text-primary hover:underline"
    >
      {children}
      <ArrowRight aria-hidden className="h-[15px] w-[15px]" />
    </a>
  );
}

export const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90";
export const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-primary/25 bg-background px-5 py-2.5 text-sm font-bold text-primary transition hover:bg-secondary";

export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon?: ReactNode;
  title: string;
  text: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-[1.25rem] border border-dashed border-primary/30 bg-secondary/70 p-6 text-center">
      {icon && (
        <div className="mx-auto w-fit text-primary [&_svg]:h-[26px] [&_svg]:w-[26px]">{icon}</div>
      )}
      <h2 className="mt-2.5 font-display text-[1.15rem] font-bold">{title}</h2>
      <div className="mx-auto mt-1.5 max-w-[34rem] text-sm text-muted-foreground">{text}</div>
      {children}
    </div>
  );
}

/** The closing band of a landing page. */
export function Band({
  title,
  text,
  children,
}: {
  title: string;
  text: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-[1.25rem] border border-border bg-secondary/80 p-[1.4rem] lg:mt-14 lg:px-10 lg:py-8"
    >
      <div className="min-w-0">
        <h2 className="font-display text-xl font-bold">{title}</h2>
        <div className="mt-1.5 max-w-[46rem] text-sm text-muted-foreground">{text}</div>
      </div>
      {children}
    </section>
  );
}

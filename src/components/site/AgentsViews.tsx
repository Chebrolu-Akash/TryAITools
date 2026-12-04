// The AI Agents directory (/agents) and an agent's page (/agents/<slug>). Everything shown comes from the agents table:
// facts recorded from each vendor's official pages, with the sources and the date they were checked. No ratings, no
// popularity numbers, no invented prices. Links are plain <a> (full page loads) because public pages are static HTML.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Pause,
  Play,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { Page } from "@/components/site/Layout";
import { domainOf, logoOf } from "@/lib/tool-utils";
import { Crumbs, SectionLanding } from "@/components/site/SectionLanding";
import { ChipGroup } from "@/components/site/LandingViews";
import { DirectoryNavMobile, DirectorySidebar, type NavItem } from "@/components/site/DirectoryNav";
import { MarkdownView } from "@/components/admin/MarkdownView";
import {
  activeFilterChips,
  AGENT_COLLECTIONS,
  AGENT_SORTS,
  filterAgents,
  filtersFromQuery,
  hasFilters,
  NO_FILTERS,
  queryFromFilters,
  subcategoriesOf,
  type AgentFilters,
  type AgentSort,
} from "@/lib/content/agents";
import { HeroDecor } from "@/components/site/HeroDecor";
import {
  AGENT_CATEGORIES,
  AGENT_PRICING,
  AGENT_TYPES,
  type AgentCard,
  type AgentDetail,
} from "@/lib/content/model";

const PAGE = 12;
const OUT = "noopener noreferrer";
const POPULAR = ["Coding", "Browser", "Customer support", "Python", "Slack", "MCP"];
const fmtDate = (d: string | null) =>
  d
    ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : "Not recorded";
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

const Chip = ({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "accent" | "good";
}) => (
  <span
    className={`tool-card-chip ${
      tone === "accent"
        ? "bg-accent font-medium text-accent-foreground"
        : tone === "good"
          ? "bg-emerald-50 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          : "bg-muted text-muted-foreground"
    }`}
  >
    {children}
  </span>
);

function Badges({ a }: { a: AgentCard }) {
  return (
    <>
      <Chip tone="accent">{AGENT_PRICING[a.pricingModel]}</Chip>
      {/* the pricing label already says "Open source" / "Free plan + paid": no second chip for the same fact */}
      {a.isOpenSource && a.pricingModel !== "open-source" && <Chip tone="good">Open source</Chip>}
      {a.isNoCode && <Chip>No-code</Chip>}
      {a.hasFreePlan && (a.pricingModel === "paid" || a.pricingModel === "contact") && (
        <Chip>Free plan</Chip>
      )}
    </>
  );
}

// Official site icon via the favicon service the Tools cards already use (allowed by the CSP). A docs host whose own
// icon is a generic placeholder maps to its vendor's site.
const LOGO_DOMAIN: Record<string, string> = { "openai.github.io": "openai.com" };
const logoFor = (url: string | null) => {
  const host = url ? domainOf(url) : "";
  return host ? logoOf(`https://${LOGO_DOMAIN[host] ?? host}`) : "";
};

/** The product's logo, or its initial when there is no logo (no URL, failed load, or the service's 16px placeholder). */
function AgentLogo({
  name,
  url,
  big = false,
}: {
  name: string;
  url: string | null;
  big?: boolean;
}) {
  const src = logoFor(url);
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const check = (el: HTMLImageElement | null) => {
    // below 32px is the favicon service's generic globe, not the product's own logo
    if (el?.complete && el.naturalWidth < 32) setFailed(true);
  };
  // a load or error that happened before hydration fires no React event: check once mounted
  useEffect(() => check(img.current), []);
  const px = big ? 40 : 28;
  return (
    <span aria-hidden className={`tool-card-logo ${big ? "h-14 w-14 text-2xl" : ""}`}>
      {src && !failed ? (
        <img
          ref={img}
          src={src}
          alt=""
          width={px}
          height={px}
          loading={big ? "eager" : "lazy"} // the detail header logo is above the fold
          decoding="async"
          className={`${big ? "h-10 w-10" : "h-7 w-7"} object-contain`}
          onLoad={(e) => check(e.currentTarget)}
          onError={() => setFailed(true)}
        />
      ) : (
        name[0]
      )}
    </span>
  );
}

export const PICK_SPIN_MS = 3500;

/** Keyboard focus only: a mouse click also focuses, but should not pause the carousel. */
const keyboardFocus = (el: Element) => {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true; // no :focus-visible support: treat all focus as keyboard focus
  }
};

/**
 * Editor's picks as a 3D ring, with the front agent's details below it. Arrows, dots, arrow keys and a sideways swipe
 * turn it; it turns by itself until the visitor interacts (paused on hover and focus, off for reduced motion). The
 * ring is decorative for screen readers, which get a plain list of the picks instead.
 */
function EditorPicksCarousel({ picks }: { picks: AgentCard[] }) {
  const n = picks.length;
  const [rot, setRot] = useState(0); // cumulative steps, so the ring always turns the short way
  // Turns by itself unless Pause was pressed or reduced motion is on; manual turns never switch it off.
  const [playing, setPlaying] = useState(false); // switched on after mount unless reduced motion
  // Paused only while a mouse is over the ring itself or keyboard focus is in the carousel. A mouse click focuses
  // what it clicks, so mouse focus must not count, and the Play button never pauses it (pressing Play must start it).
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const paused = hovered || focused;
  const startX = useRef<number | null>(null);
  const dragged = useRef(false);
  const at = ((rot % n) + n) % n;
  const a = picks[at]!;

  useEffect(() => {
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  // One turn per 3.5 s countdown, restarted after every turn (automatic or manual) and when a pause ends
  useEffect(() => {
    if (!playing || paused || n < 2) return;
    const t = setTimeout(() => setRot((r) => r + 1), PICK_SPIN_MS);
    return () => clearTimeout(t);
  }, [playing, paused, n, rot]);

  const goTo = (k: number) => {
    let d = (((k - at) % n) + n) % n;
    if (d > n / 2) d -= n;
    setRot((r) => r + d);
  };
  const step = (s: number) => goTo(at + s);
  const href = (p: AgentCard) => `/agents/${p.slug}`;
  const ctrl =
    "inline-flex h-10 w-10 items-center justify-center rounded-full border border-primary/20 bg-background text-primary shadow-card transition hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

  return (
    <div
      className="mt-4"
      onFocus={(e) =>
        setFocused((e.target as Element) !== toggle.current && keyboardFocus(e.target))
      }
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <ul className="sr-only">
        {picks.map((p) => (
          <li key={p.slug}>
            <a href={href(p)} tabIndex={-1}>
              {p.title}
              {p.vendor ? `, by ${p.vendor}` : ""}
            </a>
          </li>
        ))}
      </ul>
      <div
        role="group"
        aria-roledescription="carousel"
        aria-label="Editor's picks. Use the left and right arrow keys to turn, Enter to open."
        tabIndex={0}
        onPointerEnter={(e) => setHovered(e.pointerType === "mouse")}
        onPointerLeave={() => setHovered(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            step(e.key === "ArrowRight" ? 1 : -1);
          } else if (e.key === "Enter") window.location.assign(href(a));
        }}
        onPointerDown={(e) => {
          startX.current = e.clientX;
          dragged.current = false;
        }}
        onPointerUp={(e) => {
          if (startX.current === null) return;
          const dx = e.clientX - startX.current;
          startX.current = null;
          if (Math.abs(dx) > 40) {
            dragged.current = true;
            step(dx < 0 ? 1 : -1);
          }
        }}
        className="relative h-[200px] cursor-grab touch-pan-y select-none overflow-hidden rounded-2xl [--r:125px] [perspective:1000px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing sm:h-[250px] sm:[--r:220px] lg:[--r:300px]"
      >
        <div
          aria-hidden
          className="absolute inset-0 transition-transform duration-700 ease-out [transform-style:preserve-3d] motion-reduce:transition-none"
          style={{
            transform: `translateZ(calc(-1 * var(--r))) rotateX(-10deg) rotateY(${(-360 / n) * rot}deg)`,
          }}
        >
          {picks.map((p, k) => {
            const off = Math.min((((k - at) % n) + n) % n, (((at - k) % n) + n) % n);
            // turn each card most of the way back toward the viewer, so side cards stay readable
            const tilt = ((((k - at) % n) + n) % n) * (360 / n);
            const tiltN = tilt > 180 ? tilt - 360 : tilt;
            return (
              <a
                key={p.slug}
                href={href(p)}
                tabIndex={-1}
                draggable={false}
                onClick={(e) => {
                  // a swipe is not a click, and a side card turns to the front first
                  if (dragged.current || k !== at) {
                    e.preventDefault();
                    if (!dragged.current) goTo(k);
                  }
                }}
                style={{
                  transform: `rotateY(${(360 / n) * k}deg) translateZ(var(--r)) rotateY(${-0.75 * tiltN}deg)`,
                  opacity: off === 0 ? 1 : off === 1 ? 0.92 : off === 2 ? 0.35 : 0.12,
                }}
                className={`absolute left-1/2 top-[44%] -ml-[52px] -mt-[62px] flex h-[124px] w-[104px] flex-col items-center justify-center gap-2.5 rounded-2xl bg-background p-2.5 text-center transition-[opacity,border-color,box-shadow] duration-500 [backface-visibility:hidden] motion-reduce:transition-none sm:-ml-[66px] sm:-mt-[75px] sm:h-[150px] sm:w-[132px] ${
                  off === 0
                    ? "border-2 border-primary shadow-soft"
                    : "border border-primary/10 shadow-card hover:border-primary/40"
                } ${off >= 2 ? "pointer-events-none" : ""}`} // faded back cards must not catch clicks meant for the side cards
              >
                <AgentLogo name={p.title} url={p.url} big />
                <span className="line-clamp-2 text-xs font-semibold leading-snug sm:text-sm">
                  {p.title}
                </span>
              </a>
            );
          })}
        </div>
      </div>

      <div
        aria-live={playing ? "off" : "polite"}
        className="mt-3 flex items-start gap-3 rounded-2xl border border-primary/10 bg-background p-3.5 shadow-card sm:p-4"
      >
        <AgentLogo name={a.title} url={a.url} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-semibold">{a.title}</span>
            {a.vendor && <span className="text-xs text-muted-foreground">by {a.vendor}</span>}
            <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-primary">
              {AGENT_CATEGORIES[a.category]}
            </span>
          </p>
          <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm text-foreground/75">{a.summary}</p>
          <a
            href={href(a)}
            className="mt-1.5 inline-flex items-center gap-1 rounded text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            View agent details <ArrowRight aria-hidden className="h-4 w-4" />
          </a>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-center gap-2 sm:gap-3">
        <button type="button" aria-label="Previous agent" onClick={() => step(-1)} className={ctrl}>
          <ChevronLeft aria-hidden className="h-5 w-5" />
        </button>
        <div className="flex items-center">
          {picks.map((p, k) => (
            <button
              key={p.slug}
              type="button"
              aria-label={`Show ${p.title}`}
              aria-current={k === at ? "true" : undefined}
              onClick={() => goTo(k)}
              className="flex h-8 items-center rounded px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span
                className={`block h-2 rounded-full transition-all motion-reduce:transition-none ${
                  k === at ? "w-6 bg-primary" : "w-2 bg-primary/25"
                }`}
              />
            </button>
          ))}
        </div>
        <button type="button" aria-label="Next agent" onClick={() => step(1)} className={ctrl}>
          <ChevronRight aria-hidden className="h-5 w-5" />
        </button>
        <button
          type="button"
          ref={toggle}
          aria-label={playing ? "Pause auto-rotation" : "Start auto-rotation"}
          onClick={() => setPlaying((p) => !p)}
          className={ctrl}
        >
          {playing ? (
            <Pause aria-hidden className="h-4 w-4" />
          ) : (
            <Play aria-hidden className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
}

export function AgentCardView({ a }: { a: AgentCard }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const href = `/agents/${a.slug}`;
  return (
    <li className="tool-card h-full">
      <div className="flex items-start gap-3">
        <AgentLogo name={a.title} url={a.url} />
        <div className="min-w-0">
          <h3 className="font-semibold leading-snug">
            <a href={href} className="hover:text-primary">
              {a.title}
            </a>
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {[a.vendor, AGENT_TYPES[a.agentType]].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      {a.summary && <p className="mt-3 line-clamp-3 text-sm text-foreground/80">{a.summary}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Chip>{AGENT_CATEGORIES[a.category]}</Chip>
        <Badges a={a} />
      </div>
      {/* always in the DOM so the button's aria-controls points at a real element */}
      <div id={id} hidden={!open} className="mt-4 space-y-3 border-t border-border pt-3 text-sm">
        {open && (
          <>
            {a.capabilities.length > 0 && (
              <div>
                <p className="font-semibold">What it can do</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-foreground/80">
                  {a.capabilities.slice(0, 4).map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
            {a.platforms.length > 0 && (
              <p className="text-foreground/80">
                <span className="font-semibold text-foreground">Runs on: </span>
                {a.platforms.slice(0, 5).join(", ")}
              </p>
            )}
            <p className="text-foreground/80">
              <span className="font-semibold text-foreground">Price: </span>
              {a.price ?? "Not publicly specified"}
            </p>
          </>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-4 text-sm">
        <a
          href={href}
          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
        >
          View agent <ArrowRight aria-hidden className="h-4 w-4" />
          <span className="sr-only">: {a.title}</span>
        </a>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
        >
          {open ? "Less" : "Quick look"}
          <ChevronDown aria-hidden className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
          <span className="sr-only"> for {a.title}</span>
        </button>
      </div>
    </li>
  );
}

const selectCls =
  "h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function Select({
  label,
  value,
  onChange,
  options,
  all,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  all: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={selectCls}
      >
        <option value="">{all}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-secondary has-[:checked]:text-primary">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[var(--primary)]"
      />
      {label}
    </label>
  );
}

export function AgentsDirectory({ items }: { items: AgentCard[] }) {
  if (items.length === 0)
    return (
      <SectionLanding
        title="AI Agents"
        intro="Coding, research, browser, support and workflow agents, plus agent frameworks, checked against each vendor's official pages."
        empty={{
          heading: "Agent listings are coming soon",
          text: "We are checking each agent against its official pages. Until then, explore 2,000+ AI tools in the directory.",
        }}
      />
    );
  return <Directory items={items} />;
}

type ScrollTarget = "directory" | "collections";

function Directory({ items }: { items: AgentCard[] }) {
  const [f, setF] = useState<AgentFilters>(NO_FILTERS);
  const [shown, setShown] = useState(PAGE);
  const [panel, setPanel] = useState(false);
  // a requested scroll, run after the render that applies the new filters (n makes a repeat click scroll again)
  const [scrollTarget, setScrollTarget] = useState<{ id: ScrollTarget; n: number } | null>(null);
  // the next URL change is a deliberate navigation (a history entry) rather than typing (replaced in place)
  const pushNext = useRef(false);
  const navigate = useNavigate();
  const filtersBtn = useRef<HTMLButtonElement>(null);
  const searchId = useId();

  // The static page holds the default view; filters from the URL apply after hydration, and again on Back/Forward.
  useEffect(() => {
    const fromUrl = () => {
      const u = filtersFromQuery(window.location.search);
      if (!subcategoriesOf(items, u.category).includes(u.subcategory)) u.subcategory = "";
      setF(u);
      setShown(PAGE);
    };
    fromUrl();
    window.addEventListener("popstate", fromUrl);
    return () => window.removeEventListener("popstate", fromUrl);
  }, [items]); // items come from the loader and never change on this page
  useEffect(() => {
    const push = pushNext.current;
    pushNext.current = false;
    const qs = queryFromFilters(f);
    if (qs === window.location.search || (qs === "" && window.location.search === "")) return;
    // Through the router, not window.history: the router patches history and, on a URL change it did not make, runs
    // its scroll restoration, which put the page back where the click happened. resetScroll: false leaves scrolling
    // to the effect below.
    void navigate({
      href: `${window.location.pathname}${qs}${window.location.hash}`,
      replace: !push,
      resetScroll: false,
    });
  }, [f, navigate]);
  useEffect(() => {
    if (!scrollTarget) return;
    const el = document.getElementById(scrollTarget.id);
    if (!el) return;
    // land just below the sticky site header, measured rather than assumed (it differs by breakpoint)
    const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - Math.max(0, header) - 8,
      behavior: reduce ? "instant" : "smooth", // explicit: "auto" would defer to the CSS smooth scrolling,
    });
  }, [scrollTarget]);
  const scrollToSection = (id: ScrollTarget) =>
    setScrollTarget((s) => ({ id, n: (s?.n ?? 0) + 1 }));
  /** Replace the filters as a navigation (Back returns to the previous view) and scroll to the results. */
  const showResults = (next: AgentFilters) => {
    pushNext.current = true;
    setF(next);
    setShown(PAGE);
    scrollToSection("directory");
  };

  const set = (patch: Partial<AgentFilters>) => {
    setF((o) => ({ ...o, ...patch }));
    setShown(PAGE);
  };
  const results = useMemo(() => filterAgents(items, f), [items, f]);
  const featured = useMemo(() => items.filter((a) => a.featured).slice(0, 6), [items]);
  const subs = useMemo(
    () => (f.category ? subcategoriesOf(items, f.category) : []),
    [items, f.category],
  );
  const categories = (Object.keys(AGENT_CATEGORIES) as (keyof typeof AGENT_CATEGORIES)[])
    .map((k) => [k, AGENT_CATEGORIES[k], items.filter((a) => a.category === k).length] as const)
    .filter(([, , n]) => n > 0);
  const agentNav: NavItem[] = [
    { key: "", label: "All agents", count: items.length, href: "/agents#directory" },
    ...categories.map(([k, label, n]) => ({
      key: k,
      label,
      count: n,
      href: `/agents?category=${k}#directory`,
    })),
  ];
  /** A category or subcategory choice is a navigation: Back returns to the previous one. */
  const choose = (patch: Partial<AgentFilters>) => {
    pushNext.current = true;
    set(patch);
  };
  const latest = items.reduce<string | null>(
    (m, a) => (a.verifiedAt && (!m || a.verifiedAt > m) ? a.verifiedAt : m),
    null,
  );
  // both search boxes edit the same query; submitting the hero one starts a fresh search and jumps to the results
  const heroSubmit = (e: FormEvent) => {
    e.preventDefault();
    showResults({ ...NO_FILTERS, sort: f.sort, q: f.q.trim() }); // discovery: a fresh search, like the chips
  };
  const openCollection = (c: (typeof AGENT_COLLECTIONS)[number]) =>
    showResults({ ...NO_FILTERS, ...c.filters });
  const active = hasFilters(f);
  const chips = activeFilterChips(f);

  return (
    <Page>
      {/* Hero */}
      <section className="agents-hero relative isolate -mt-[5.5rem] overflow-hidden pt-[5.5rem]">
        <div aria-hidden className="agents-glow" />
        <HeroDecor theme="agents" />
        <div className="page-container relative py-16 text-center sm:py-24">
          <div className="[&_ol]:justify-center">
            <Crumbs trail={[{ label: "AI Agents" }]} />
          </div>
          <p className="mx-auto mt-6 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/80 px-4 py-1.5 text-xs font-semibold text-primary shadow-soft backdrop-blur sm:text-sm">
            <ShieldCheck aria-hidden className="h-4 w-4 shrink-0" />
            {items.length} agents · checked against official pages
          </p>
          <h1 className="mx-auto mt-5 max-w-4xl font-display text-4xl font-bold leading-[1.08] tracking-tight sm:text-6xl">
            Discover AI Agents That{" "}
            <span className="agents-gradient-text">Actually Get Work Done</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base text-foreground/75 sm:text-lg">
            Coding agents, browser and research agents, no-code builders, support agents and
            developer frameworks — with what they do, where they run and what they cost, from each
            vendor&apos;s own pages.
          </p>
          <form
            role="search"
            onSubmit={heroSubmit}
            className="mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-full bg-background p-2 shadow-soft ring-1 ring-primary/15 focus-within:ring-2 focus-within:ring-primary"
          >
            <Search aria-hidden className="ml-3 h-5 w-5 shrink-0 text-muted-foreground" />
            <label htmlFor={`${searchId}-hero`} className="sr-only">
              Search AI agents
            </label>
            <input
              id={`${searchId}-hero`}
              type="search"
              value={f.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="Search agents, tasks or integrations…"
              className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm outline-none sm:text-base"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 sm:px-5"
            >
              Search <ArrowRight aria-hidden className="hidden h-4 w-4 sm:block" />
            </button>
          </form>
          <p className="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground/70">Popular:</span>
            {POPULAR.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => showResults({ ...NO_FILTERS, q: p })}
                className="rounded-full border border-border bg-background/80 px-3 py-1 hover:border-primary/40 hover:text-primary"
              >
                {p}
              </button>
            ))}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => showResults(NO_FILTERS)}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
            >
              <Sparkles aria-hidden className="h-4 w-4" /> Browse all {items.length} agents
            </button>
            <a
              href="#collections"
              onClick={(e) => {
                e.preventDefault(); // scrolled below the sticky header instead of the plain jump
                scrollToSection("collections");
              }}
              className="inline-flex items-center rounded-full border border-primary/25 bg-background px-6 py-3 text-sm font-bold text-primary transition hover:border-primary/50"
            >
              See curated collections
            </a>
          </div>
        </div>
      </section>

      <div className="page-container pb-20">
        {/* Editor's picks: a small selection, clearly not the directory */}
        {featured.length > 0 && (
          <section
            aria-labelledby="featured-h"
            className="mt-12 rounded-3xl border border-primary/15 bg-gradient-to-br from-secondary via-background to-background p-4 shadow-soft sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2
                  id="featured-h"
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-primary px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary-foreground shadow-soft"
                >
                  <Sparkles aria-hidden className="h-3.5 w-3.5" />
                  Editor&apos;s Picks
                </h2>
                <p className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    Hand-picked AI agents worth exploring.
                  </span>{" "}
                  {featured.length} of {items.length} agents, chosen to cover different kinds of
                  work. Not a ranking.
                </p>
              </div>
              <a
                href="#directory"
                onClick={(e) => {
                  e.preventDefault();
                  showResults({ ...NO_FILTERS, sort: f.sort });
                }}
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
              >
                Browse all {items.length} agents <ArrowRight aria-hidden className="h-4 w-4" />
              </a>
            </div>
            <EditorPicksCarousel picks={featured} />
          </section>
        )}

        {/* Directory */}
        <section id="directory" aria-labelledby="dir-h" className="scroll-mt-24 pt-14">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="dir-h" className="text-2xl font-bold sm:text-3xl">
              Explore All AI Agents
            </h2>
            <button
              ref={filtersBtn}
              type="button"
              aria-expanded={panel}
              aria-controls="agent-filters"
              onClick={() => setPanel((p) => !p)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold lg:hidden ${
                chips.length ? "border-primary/40 bg-secondary text-primary" : "border-border"
              }`}
            >
              <SlidersHorizontal aria-hidden className="h-4 w-4" /> Filters
              {chips.length > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                  {chips.length}
                  <span className="sr-only"> active</span>
                </span>
              )}
            </button>
          </div>
          {/* below lg the panel starts collapsed: show what is filtering the results, each removable */}
          {chips.length > 0 && (
            <ul aria-label="Active filters" className="mt-3 flex flex-wrap gap-2 lg:hidden">
              {chips.map((c) => (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => {
                      set(c.clear);
                      filtersBtn.current?.focus(); // the chip disappears: keep keyboard focus nearby
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-secondary px-3 py-1 text-xs font-medium text-primary hover:border-primary/60"
                  >
                    {c.label}
                    <X aria-hidden className="h-3.5 w-3.5" />
                    <span className="sr-only"> (remove filter)</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-1 text-sm text-muted-foreground">
            The complete directory. Pick a category, search, or open the filters.
          </p>
          <div className="mt-5 lg:flex lg:items-start lg:gap-8">
            <DirectorySidebar
              title="Agent categories"
              items={agentNav}
              current={f.category}
              onSelect={(k) => choose({ category: k, subcategory: "" })}
            />
            <div className="min-w-0 flex-1">
              <DirectoryNavMobile
                title="Category"
                items={agentNav}
                current={f.category}
                onSelect={(k) => choose({ category: k, subcategory: "" })}
              />
              {subs.length > 1 && (
                <ChipGroup
                  label="Subcategories"
                  value={f.subcategory}
                  onChange={(v) => choose({ subcategory: v })}
                  className="mt-4"
                  options={[
                    [
                      "",
                      `All ${AGENT_CATEGORIES[f.category as keyof typeof AGENT_CATEGORIES] ?? ""}`,
                    ],
                    ...subs.map((s): [string, string, number] => [
                      s,
                      s,
                      items.filter((a) => a.category === f.category && a.subcategory === s).length,
                    ]),
                  ]}
                />
              )}

              <div className="mt-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
                <div className="relative">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <label htmlFor={searchId} className="sr-only">
                    Filter agents by keyword
                  </label>
                  <input
                    id={searchId}
                    type="search"
                    value={f.q}
                    onChange={(e) => set({ q: e.target.value })}
                    placeholder="Search by name, vendor, task, integration or language"
                    className={`${selectCls} h-11 pl-9`}
                  />
                </div>
                <div
                  id="agent-filters"
                  className={`${panel ? "grid" : "hidden"} mt-4 gap-3 sm:grid-cols-3 lg:grid`}
                >
                  <Select
                    label="Agent type"
                    value={f.type}
                    onChange={(v) => set({ type: v })}
                    all="All types"
                    options={Object.entries(AGENT_TYPES)}
                  />
                  <Select
                    label="Pricing"
                    value={f.pricing}
                    onChange={(v) => set({ pricing: v })}
                    all="Any pricing"
                    options={Object.entries(AGENT_PRICING)}
                  />
                  <div className="min-w-0">
                    <label
                      htmlFor={`${searchId}-sort`}
                      className="mb-1 block text-xs font-semibold text-muted-foreground"
                    >
                      Sort by
                    </label>
                    <select
                      id={`${searchId}-sort`}
                      value={f.sort}
                      onChange={(e) => set({ sort: e.target.value as AgentSort })}
                      className={selectCls}
                    >
                      {Object.entries(AGENT_SORTS).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:col-span-3">
                    <Toggle
                      label="Open source"
                      checked={f.openSource}
                      onChange={(v) => set({ openSource: v })}
                    />
                    <Toggle
                      label="No-code"
                      checked={f.noCode}
                      onChange={(v) => set({ noCode: v })}
                    />
                    <Toggle
                      label="Free to start"
                      checked={f.freePlan}
                      onChange={(v) => set({ freePlan: v })}
                    />
                    <Toggle
                      label="Frameworks & SDKs"
                      checked={f.type === "framework"}
                      onChange={(v) => set({ type: v ? "framework" : "" })}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <p aria-live="polite" className="text-sm text-muted-foreground">
                  {results.length === items.length
                    ? `Showing all ${items.length} agents`
                    : `${results.length} of ${items.length} agents match`}
                </p>
                {active && (
                  <button
                    type="button"
                    onClick={() => set({ ...NO_FILTERS, sort: f.sort })}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
                  >
                    <X aria-hidden className="h-4 w-4" /> Clear filters
                  </button>
                )}
              </div>

              {results.length === 0 ? (
                <div className="mt-6 rounded-3xl border border-dashed border-primary/25 bg-secondary px-6 py-14 text-center">
                  <h3 className="text-xl font-bold">No agents match these filters</h3>
                  <p className="mx-auto mt-2 max-w-md text-muted-foreground">
                    Try fewer words or remove a filter. You can also search the 2,000+ AI tools
                    directory.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => set(NO_FILTERS)}
                      className="rounded-full bg-gradient-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
                    >
                      Clear filters
                    </button>
                    <a
                      href="/tools"
                      className="rounded-full border border-primary/25 px-5 py-2.5 text-sm font-bold text-primary"
                    >
                      Search AI tools
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {results.slice(0, shown).map((a) => (
                      <AgentCardView key={a.slug} a={a} />
                    ))}
                  </ul>
                  {shown < results.length && (
                    <div className="mt-8 text-center">
                      <button
                        type="button"
                        onClick={() => setShown((n) => n + PAGE)}
                        className="rounded-full border border-primary/25 bg-background px-6 py-3 text-sm font-bold text-primary hover:border-primary/50"
                      >
                        Show more agents ({results.length - shown} left)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Collections */}
        <section id="collections" aria-labelledby="col-h" className="scroll-mt-24 pt-16">
          <h2 id="col-h" className="text-2xl font-bold sm:text-3xl">
            Curated collections
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Each collection is a stated rule applied to the facts we recorded, not a ranking.
            Opening one filters the directory above.
          </p>
          <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {AGENT_COLLECTIONS.map((c) => {
              const n = filterAgents(items, { ...NO_FILTERS, ...c.filters }).length;
              if (n === 0) return null;
              return (
                <li key={c.id} className="tool-card">
                  <h3 className="font-semibold">{c.title}</h3>
                  <p className="mt-2 text-sm text-foreground/75">
                    <span className="font-semibold text-foreground">How we chose: </span>
                    {c.rule}
                  </p>
                  <button
                    type="button"
                    onClick={() => openCollection(c)}
                    className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-primary hover:underline"
                  >
                    Show {n} agents <ArrowRight aria-hidden className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Methodology */}
        <section
          aria-labelledby="how-h"
          className="mt-16 rounded-3xl border border-border bg-secondary/60 p-6 sm:p-8"
        >
          <h2 id="how-h" className="flex items-center gap-2 text-xl font-bold">
            <Info aria-hidden className="h-5 w-5 text-primary" /> How we list agents
          </h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-foreground/80">
            <li>
              Every fact on an agent&apos;s page comes from the vendor&apos;s official site, docs,
              pricing page or repository, and each page lists those sources.
            </li>
            <li>
              Each page shows the date we last checked it
              {latest ? ` (most recent: ${fmtDate(latest)})` : ""}. Prices and plans change often:
              check the official pricing page before you buy.
            </li>
            <li>
              Where a vendor does not publish something, we write &ldquo;Not publicly
              specified&rdquo; instead of guessing.
            </li>
            <li>
              We do not publish ratings, rankings or usage numbers, and no vendor paid to be listed
              or featured.
            </li>
          </ul>
          <a
            href="/how-we-review"
            className="mt-4 inline-flex text-sm font-semibold text-primary hover:underline"
          >
            Read how we review →
          </a>
        </section>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------- the agent's page

function ListSection({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="text-lg font-bold">{title}</h2>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-foreground/80">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </section>
  );
}

const Fact = ({ term, children }: { term: string; children: ReactNode }) => (
  <div className="flex flex-col gap-0.5 border-b border-border py-2.5 last:border-0 sm:flex-row sm:gap-4">
    <dt className="shrink-0 text-sm font-semibold sm:w-40">{term}</dt>
    <dd className="min-w-0 break-words text-sm text-foreground/80">{children}</dd>
  </div>
);
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel={OUT}
    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
  >
    {children}
    <ExternalLink aria-hidden className="h-3.5 w-3.5" />
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);
const yesNo = (v: boolean) => (v ? "Yes" : "No");

export function AgentDetailView({ a, related }: { a: AgentDetail; related: AgentCard[] }) {
  const collections = AGENT_COLLECTIONS.filter(
    (c) => filterAgents([a], { ...NO_FILTERS, ...c.filters }).length > 0,
  );
  return (
    <Page>
      <section className="bg-hero pb-10 pt-14">
        <div className="mx-auto max-w-5xl page-x">
          <Crumbs trail={[{ label: "AI Agents", href: "/agents" }, { label: a.title }]} />
          <div className="mt-6 flex items-start gap-4">
            <AgentLogo name={a.title} url={a.url} big />
            <div className="min-w-0">
              <h1 className="text-3xl font-bold sm:text-5xl">{a.title}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {[a.vendor && `By ${a.vendor}`, AGENT_TYPES[a.agentType]]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-1.5">
            <a
              href={`/agents?category=${a.category}`}
              className="tool-card-chip bg-secondary font-medium text-primary hover:underline"
            >
              {AGENT_CATEGORIES[a.category]}
            </a>
            {a.subcategory && <Chip>{a.subcategory}</Chip>}
            <Badges a={a} />
          </div>
          {a.summary && <p className="mt-5 max-w-3xl text-lg text-foreground/80">{a.summary}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {a.url && (
              <a
                href={a.url}
                target="_blank"
                rel={OUT}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-soft transition hover:opacity-90"
              >
                Visit {hostOf(a.url)} <ExternalLink aria-hidden className="h-4 w-4" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
            {a.docsUrl && <Out href={a.docsUrl}>Documentation</Out>}
            {a.pricingUrl && <Out href={a.pricingUrl}>Pricing page</Out>}
            {a.repoUrl && <Out href={a.repoUrl}>Source code</Out>}
          </div>
          <p className="mt-5 flex items-start gap-2 text-sm text-muted-foreground">
            <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              Checked against the official pages on {fmtDate(a.verifiedAt)}. Not affiliated with or
              endorsed by {a.vendor ?? "the vendor"}.
            </span>
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-6 pb-20 pt-8 page-x">
        {a.body.trim() && (
          <section>
            <h2 className="text-2xl font-bold">Overview</h2>
            <article className="mt-3 max-w-3xl">
              <MarkdownView source={a.body} sponsored={false} />
            </article>
          </section>
        )}

        <div className="grid gap-5 md:grid-cols-2">
          <ListSection title="Capabilities" items={a.capabilities} />
          <ListSection title="Use cases" items={a.useCases} />
          <ListSection title="Who it is for" items={a.audience} />
          <ListSection title="Integrations" items={a.integrations} />
          <ListSection title="Strengths" items={a.pros} />
          <ListSection title="Limitations stated by the vendor" items={a.limitations} />
        </div>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="text-lg font-bold">Pricing and availability</h2>
          <dl className="mt-2">
            <Fact term="Pricing model">{AGENT_PRICING[a.pricingModel]}</Fact>
            <Fact term="Price">{a.price ?? "Not publicly specified"}</Fact>
            <Fact term="Free plan">{yesNo(a.hasFreePlan)}</Fact>
            <Fact term="Open source">
              {yesNo(a.isOpenSource)}
              {a.license ? ` (${a.license})` : ""}
            </Fact>
            <Fact term="No-code builder">{yesNo(a.isNoCode)}</Fact>
            {a.platforms.length > 0 && <Fact term="Platforms">{a.platforms.join(", ")}</Fact>}
            {a.languages.length > 0 && <Fact term="Languages">{a.languages.join(", ")}</Fact>}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            Prices as shown on the official pricing page when checked; they change often and may
            vary by region and tax. Confirm on the vendor&apos;s site.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="text-lg font-bold">Sources</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {a.sources.length
              ? `Official pages checked on ${fmtDate(a.verifiedAt)}.`
              : "No sources recorded yet."}
          </p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {a.sources.map((s) => (
              <li key={s} className="break-all">
                <Out href={s}>{s.replace(/^https:\/\/(www\.)?/, "")}</Out>
              </li>
            ))}
          </ul>
        </section>

        {related.length > 0 && (
          <section aria-labelledby="alt-h">
            <h2 id="alt-h" className="text-2xl font-bold">
              Alternatives in {AGENT_CATEGORIES[a.category]}
            </h2>
            <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((r) => (
                <AgentCardView key={r.slug} a={r} />
              ))}
            </ul>
          </section>
        )}

        {collections.length > 0 && (
          <section aria-labelledby="in-col-h">
            <h2 id="in-col-h" className="text-lg font-bold">
              Appears in these collections
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {collections.map((c) => (
                <li key={c.id}>
                  <a
                    href={`/agents${queryFromFilters({ ...NO_FILTERS, ...c.filters })}#directory`}
                    className="inline-flex rounded-full border border-border bg-card px-4 py-2 text-sm font-medium hover:border-primary/40 hover:text-primary"
                  >
                    {c.title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <a
          href="/agents"
          className="inline-flex text-sm font-semibold text-primary hover:underline"
        >
          ← All AI agents
        </a>
      </div>
    </Page>
  );
}

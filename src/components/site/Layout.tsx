import { useRouterState } from "@tanstack/react-router";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  Bot,
  Cpu,
  GraduationCap,
  LayoutGrid,
  Menu,
  Newspaper,
  NotebookPen,
  PenLine,
  X,
} from "lucide-react";
import { SiteSearch } from "@/components/site/SiteSearch";
import { useSiteSummary } from "@/lib/catalog/use-site";
import { shortName } from "@/lib/tool-utils";
import { categoryPath } from "@/lib/urls";

const nav = [
  { to: "/", label: "AI Tools", Icon: LayoutGrid },
  { to: "/news", label: "AI News", Icon: Newspaper },
  { to: "/learn", label: "AI Learning Hub", Icon: GraduationCap },
  { to: "/gadgets", label: "AI Gadgets", Icon: Cpu },
  { to: "/guest-articles", label: "Guest Articles", Icon: PenLine },
  { to: "/blog", label: "Blog", Icon: NotebookPen },
  { to: "/agents", label: "AI Agents", Icon: Bot },
] as const;

/** Which nav item a path belongs to: tool, category and listing pages are all "AI Tools". */
export function navSection(
  pathname: string,
  categorySlugs: readonly string[] = [],
): (typeof nav)[number]["to"] | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/" || /^\/(tools|categories)(\/|$)/.test(p)) return "/";
  if (/^\/(learn|courses)(\/|$)/.test(p)) return "/learn"; // /courses/* are old Learning Hub URLs
  for (const n of nav) if (n.to !== "/" && (p === n.to || p.startsWith(`${n.to}/`))) return n.to;
  // catalogue pages: /<category>[/<subcategory>[/<tool>]] (src/lib/urls.ts)
  if (p.split("/").length <= 4 && categorySlugs.includes(p.split("/")[1]!)) return "/";
  return null;
}

export function Logo() {
  return (
    <a href="/" aria-label="TryAITools home" className="logo-wiggle flex items-center gap-2">
      <img
        src="/logo.png?v=2"
        alt=""
        width={36}
        height={36}
        className="logo-mark h-9 w-9 shrink-0 rounded-full object-contain"
      />
      <span className="font-display text-xl font-bold tracking-tight">
        Try<span className="text-primary">AI</span>Tools
      </span>
    </a>
  );
}

// Nav motion, kept beside the nav it styles:
// - hover/focus: the accent highlight rises from the bottom (a clip-path wipe, so the active pill's ring is not clipped);
// - active pill: pages are separate static documents, so the pill slides to the new item with a cross-document view
//   transition (same-origin link clicks; Chromium and Safari 18.2+, other browsers simply show the new page). Only the
//   pill animates: the page itself still swaps instantly. All of it is off for prefers-reduced-motion.
//   The transition group itself is painted as the pill and the two snapshots are hidden: the browser animates the
//   group's real box from the old item to the new one, so every frame is one whole rounded pill at its true size. (Scaling
//   and cross-fading the snapshots instead stretched the round ends between labels of different widths and dimmed the
//   fill mid-way.)
// - the active item never shows the hover wipe (it would rise over the pill as a second, partial shape), and a drag's
//   drop target is marked by its label colour, not a fill, so the moving pill never overlaps another pill.
export const NAV_MOTION_CSS = `
.nav-link::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  /* a clear lavender fill (lighter than the active pill's primary/15), fully opaque from the first frame so the rising
     edge reads crisply; the clip alone hides it */
  background: color-mix(in oklab, var(--primary) 13%, var(--background));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--primary) 14%, transparent);
  clip-path: inset(100% 0 0 0);
  /* leaving: slides back down a little quicker */
  transition: clip-path 0.32s cubic-bezier(0.4, 0, 0.2, 1);
}
.nav-link[aria-current="page"]::before { content: none; }
.nav-link:hover::before,
.nav-link:focus-visible::before {
  clip-path: inset(0);
  /* entering: an unhurried rise from the bottom edge */
  transition: clip-path 0.6s cubic-bezier(0.45, 0, 0.15, 1);
}
.nav-pill-main { view-transition-name: nav-pill; }
@media (prefers-reduced-motion: no-preference) {
  @view-transition { navigation: auto; }
}
::view-transition-old(root),
::view-transition-new(root) { animation: none; }
/* same fill and ring as .nav-pill-main (bg-primary/20, ring-1 ring-primary/30) */
::view-transition-group(nav-pill) {
  animation-duration: 0.45s;
  animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  border-radius: 9999px;
  background: color-mix(in oklab, var(--primary) 20%, transparent);
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--primary) 30%, transparent);
}
::view-transition-old(nav-pill),
::view-transition-new(nav-pill) { animation: none; visibility: hidden; }
.nav-link.nav-drop { color: var(--primary); }
@media (prefers-reduced-motion: reduce) {
  .nav-link::before,
  .nav-link:hover::before,
  .nav-link:focus-visible::before { transition: none; }
}
/* Header logo: the round icon alone wiggles once when the pointer enters it (the run plays once while hovered and
   restarts on the next entry; the wordmark never moves), or when the link gets keyboard focus. Transform only, so
   layout never moves; hover only on real hover devices (no sticky :hover after a tap); none for reduced motion.
   A pure rotation about the icon's own centre: it turns in place, back and forth, without shifting sideways. */
@keyframes logo-wiggle {
  0%, 100% { transform: rotate(0); }
  16% { transform: rotate(-14deg); }
  38% { transform: rotate(11deg); }
  58% { transform: rotate(-6deg); }
  78% { transform: rotate(2.5deg); }
}
header .logo-mark { transform-origin: 50% 50%; }
@media (prefers-reduced-motion: no-preference) {
  header .logo-wiggle:focus-visible .logo-mark { animation: logo-wiggle 0.65s cubic-bezier(0.36, 0.07, 0.19, 0.97) 1; }
  @media (hover: hover) and (pointer: fine) {
    header .logo-mark:hover { animation: logo-wiggle 0.65s cubic-bezier(0.36, 0.07, 0.19, 0.97) 1; }
  }
}
`;

/** Pointer travel (px) before a press on the active item counts as a drag rather than a click. */
export const DRAG_THRESHOLD = 6;
const SETTLE =
  "transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), width 0.35s cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * Drag the active pill along the desktop nav: it follows the pointer (mouse, pen or touch), the item under its centre
 * shows the hover highlight, and releasing over another item opens that page (the pill settles onto it first, and the
 * view transition carries it into the new page). Released over its own item or off the nav, it slides back. A press
 * that moves less than DRAG_THRESHOLD stays a normal click. Item rects are read once per drag, never per move.
 */
function usePillDrag() {
  const drag = useRef<{
    id: number;
    x: number;
    moved: boolean;
    link: HTMLAnchorElement;
    pill: HTMLElement | null;
    min: number;
    max: number;
    base: DOMRect | null;
    items: { a: HTMLAnchorElement; l: number; r: number }[];
    over: HTMLAnchorElement | null;
  } | null>(null);
  const swallowClick = useRef(false);

  const mark = (next: HTMLAnchorElement | null) => {
    const d = drag.current!;
    if (d.over === next) return;
    d.over?.classList.remove("nav-drop");
    next?.classList.add("nav-drop");
    d.over = next;
  };

  const settle = (go: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved || !d.pill || !d.base) return;
    const p = d.pill;
    const target = go && d.over && d.over !== d.link ? d.items.find((i) => i.a === d.over)! : null;
    d.over?.classList.remove("nav-drop");
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    p.style.transition = reduced ? "none" : SETTLE;
    if (target) {
      p.style.transform = `translateX(${target.l - d.base.left}px)`;
      p.style.width = `${target.r - target.l}px`;
      window.location.assign(target.a.href);
    } else {
      p.style.transform = "";
      p.style.width = "";
    }
  };

  return {
    draggable: false,
    onDragStart: (e: DragEvent) => e.preventDefault(), // no native link drag
    onPointerDown: (e: PointerEvent<HTMLAnchorElement>) => {
      if (e.button !== 0 || !e.isPrimary) return;
      swallowClick.current = false; // a drag released off the item never got its click
      drag.current = {
        id: e.pointerId,
        x: e.clientX,
        moved: false,
        link: e.currentTarget,
        pill: e.currentTarget.querySelector<HTMLElement>(".nav-pill-main"),
        min: 0,
        max: 0,
        base: null,
        items: [],
        over: null,
      };
      // Capture on press, so even a fast first move that lands on another item, and the release, come back here.
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // the pointer is already gone: nothing to drag
      }
    },
    onPointerMove: (e: PointerEvent<HTMLAnchorElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || !d.pill) return;
      const dx = e.clientX - d.x;
      if (!d.moved) {
        if (Math.abs(dx) < DRAG_THRESHOLD) return;
        d.moved = true;
        const nav = d.link.parentElement!;
        const box = nav.getBoundingClientRect();
        d.base = d.pill.getBoundingClientRect();
        d.min = box.left - d.base.left;
        d.max = box.right - d.base.right;
        d.items = [...nav.querySelectorAll("a")].map((a) => {
          const r = a.getBoundingClientRect();
          return { a, l: r.left, r: r.right };
        });
        d.pill.style.transition = "none";
      }
      const x = Math.min(d.max, Math.max(d.min, dx));
      d.pill.style.transform = `translateX(${x}px)`;
      const centre = d.base!.left + x + d.base!.width / 2;
      // Over the nav row only: a pointer dragged far above or below it means "cancel".
      const onRow = Math.abs(e.clientY - (d.base!.top + d.base!.height / 2)) < d.base!.height * 1.5;
      const hit = onRow ? d.items.find((i) => centre >= i.l && centre <= i.r)?.a : undefined;
      mark(hit && hit !== d.link ? hit : null);
    },
    onPointerUp: (e: PointerEvent) => {
      if (drag.current?.id !== e.pointerId) return;
      if (drag.current.moved) swallowClick.current = true;
      settle(true);
    },
    onPointerCancel: () => settle(false),
    onLostPointerCapture: () => settle(false), // no-op after a normal release (already settled)
    onClick: (e: MouseEvent) => {
      if (!swallowClick.current) return; // a plain click: follow the link as usual
      swallowClick.current = false;
      e.preventDefault();
    },
  };
}

export function Header() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // Plain links (pages are pre-built static HTML); highlight the current section like the router links did.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { categories } = useSiteSummary();
  const active = navSection(
    pathname,
    categories.map((c) => c.slug),
  );
  const isActive = (to: string) => active === to;
  const pillDrag = usePillDrag();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Back/forward cache: a page left by dropping the pill on another item comes back with the pill still moved.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      document.querySelectorAll<HTMLElement>(".nav-pill-main").forEach((p) => {
        p.style.transition = p.style.transform = p.style.width = "";
      });
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  // Every page starts with a transparent bar over its hero (as the homepage does) and turns into the floating glass bar
  // once scrolled (or while the mobile menu is open).
  const floating = scrolled || open;
  // pointer-events: only the bar takes clicks, so the header's empty margin never blocks the sticky category selector
  // that sits just below it on phones and tablets.
  return (
    <header className="pointer-events-none sticky top-0 z-40 -mb-[5.5rem] h-[5.5rem] pt-3 sm:pt-4 page-x">
      <style href="nav-motion" precedence="default">
        {NAV_MOTION_CSS}
      </style>
      <div
        className={`pointer-events-auto mx-auto max-w-[95rem] rounded-3xl border transition-all duration-300 lg:rounded-full ${
          floating
            ? "border-primary/15 bg-background/90 shadow-[0_12px_40px_-14px_color-mix(in_oklab,var(--primary)_40%,transparent)] backdrop-blur-xl"
            : "border-transparent bg-transparent shadow-none"
        }`}
      >
        {/* Logo left. From xl the links sit in the true centre (the third column mirrors the logo); at lg there is no
            room for that beside the logo, so the links sit at the right instead of overlapping it. */}
        <div className="grid h-14 grid-cols-[1fr_auto] items-center gap-3 pl-4 pr-2 sm:h-16 sm:pl-5 lg:grid-cols-[1fr_auto_auto] lg:gap-2 lg:pr-4 xl:gap-3 xl:pr-5 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <div className="justify-self-start">
            <Logo />
          </div>
          <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
            {nav.map((n) => (
              <a
                key={n.to}
                href={n.to}
                aria-current={isActive(n.to) ? "page" : undefined}
                {...(isActive(n.to) ? pillDrag : {})}
                // the active item can be dragged sideways; touch-action keeps vertical page scrolling working on it
                className={`nav-link relative isolate inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-2 text-sm xl:gap-1.5 xl:px-3 font-semibold transition-colors hover:text-primary ${isActive(n.to) ? "cursor-grab touch-pan-y select-none text-primary active:cursor-grabbing" : "text-foreground/75"}`}
              >
                {isActive(n.to) && (
                  <span
                    aria-hidden
                    className="nav-pill-main absolute inset-0 -z-10 rounded-full bg-primary/20 ring-1 ring-primary/30"
                  />
                )}
                {/* tighter padding at lg (1024px) leaves room for the icons beside the logo and the search button */}
                <n.Icon aria-hidden className="h-4 w-4 shrink-0 opacity-80" />
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 justify-self-end">
            <SiteSearch />
            <button
              className="mr-2 lg:hidden"
              onClick={() => setOpen(!open)}
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
        {open && (
          <nav
            aria-label="Main"
            className="flex flex-col gap-1 border-t border-primary/10 p-3 lg:hidden"
          >
            {nav.map((n) => (
              <a
                key={n.to}
                href={n.to}
                onClick={() => setOpen(false)}
                aria-current={isActive(n.to) ? "page" : undefined}
                className={`nav-link relative isolate flex items-center gap-3 rounded-xl px-3 py-2.5 font-semibold${isActive(n.to) ? " text-primary" : ""}`}
              >
                {isActive(n.to) && (
                  <span aria-hidden className="absolute inset-0 -z-10 rounded-xl bg-primary/15" />
                )}
                <n.Icon aria-hidden className="h-[1.125rem] w-[1.125rem] shrink-0 opacity-80" />
                {n.label}
              </a>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}

const explore = [
  { to: "/", label: "AI Tools" },
  { to: "/tools", label: "All AI Tools" },
  { to: "/categories", label: "Categories" },
] as const;

const company = [
  { to: "/about", label: "About" },
  { to: "/privacy", label: "Privacy Policy" },
  { to: "/terms", label: "Terms of Use" },
  { to: "/affiliate-disclosure", label: "Affiliate Disclosure" },
  { to: "/how-we-review", label: "How We Review" },
] as const;

type FooterStats = { visitors: number; views: number; since: string | null };

/** Real Google Analytics totals (src/lib/stats.ts), loaded after the page; nothing is shown until GA4 is configured. */
function useFooterStats() {
  const [stats, setStats] = useState<FooterStats | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { stats?: FooterStats | null } | null) => live && setStats(d?.stats ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return stats;
}

// Footer links: 44px tap targets on phones and tablets, 32px rows from lg where a mouse is the norm. On phones
// Explore and Company sit side by side so the taller rows do not make the footer much longer.
const FOOTER_LINK = "footer-link inline-flex min-h-11 items-center lg:min-h-8";

export function Footer() {
  const { categories } = useSiteSummary();
  const stats = useFooterStats();
  return (
    <footer className="mt-24 border-t border-border bg-secondary">
      <div className="page-container grid grid-cols-2 gap-10 py-14 md:grid-cols-12">
        <div className="col-span-2 space-y-3 md:col-span-4">
          <Logo />
          <p className="max-w-xs text-sm text-muted-foreground">
            Discover the best AI tools for every task, organized by category. Free to browse,
            always.
          </p>
        </div>
        <nav aria-label="Explore" className="md:col-span-2">
          <h4 className="mb-4 text-sm font-semibold">Explore</h4>
          <ul>
            {explore.map((l) => (
              <li key={l.to}>
                <a href={l.to} className={FOOTER_LINK}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Company" className="md:col-span-2">
          <h4 className="mb-4 text-sm font-semibold">Company</h4>
          <ul>
            {company.map((l) => (
              <li key={l.to}>
                <a href={l.to} className={FOOTER_LINK}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Categories" className="col-span-2 md:col-span-4">
          <h4 className="mb-4 text-sm font-semibold">Categories</h4>
          <ul className="grid grid-cols-2 gap-x-4">
            {categories.map((c) => (
              <li key={c.slug}>
                <a href={categoryPath(c.slug)} className={FOOTER_LINK}>
                  {shortName(c.name)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-border">
        <div className="page-container flex flex-col items-center justify-between gap-3 py-5 text-xs text-muted-foreground sm:flex-row">
          <p>© {new Date().getFullYear()} TryAITools. All rights reserved.</p>
          {stats && (
            <p className="flex items-center gap-4" title="Source: Google Analytics">
              <span>
                <strong className="font-semibold text-foreground">
                  {stats.visitors.toLocaleString("en-US")}
                </strong>{" "}
                Visitors
              </span>
              <span>
                <strong className="font-semibold text-foreground">
                  {stats.views.toLocaleString("en-US")}
                </strong>{" "}
                Page Views
              </span>
            </p>
          )}
          <p className="text-center sm:text-right">
            Some links are affiliate links. Product names and logos belong to their respective
            owners.
          </p>
        </div>
      </div>
    </footer>
  );
}

/** `flush` lets the first section (e.g. the home hero) extend behind the header instead of starting below it. */
export function Page({ children, flush = false }: { children: ReactNode; flush?: boolean }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className={`flex-1 ${flush ? "" : "pt-[5.5rem]"}`}>{children}</main>
      <Footer />
    </div>
  );
}

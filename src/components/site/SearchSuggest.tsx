// Search suggestions for the site's search boxes (not the homepage hero): an ARIA 1.2 combobox whose list is built from
// data the page already holds, so typing never makes an extra request. The list is portalled to <body> with fixed
// positioning: the search boxes sit inside overflow-hidden hero bands, and an in-flow list would shift the layout.
import {
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight } from "lucide-react";

export type Suggestion = { id: string; label: string; sub?: string | null; href: string };

export const MAX_SUGGESTIONS = 6;
export const noSuggestions = (): Suggestion[] => [];

/** Whether `q` (already lower-cased and trimmed) occurs in any of the texts. */
export const hits = (q: string, ...texts: (string | null | undefined)[]) =>
  texts.some((t) => t?.toLowerCase().includes(q));

/** Rows whose label starts with the query first, then those with it anywhere in the label, then the rest (stable). */
export function bestFirst<T>(rows: T[], q: string, labelOf: (r: T) => string): T[] {
  const score = (r: T) => {
    const i = labelOf(r).toLowerCase().indexOf(q);
    return i === 0 ? 0 : i > 0 ? 1 : 2;
  };
  return rows
    .map((r, i) => [score(r), i, r] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, , r]) => r);
}

/** The label with the first occurrence of the query wrapped in <mark>. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] bg-primary/15 font-semibold text-inherit">
        {text.slice(i, i + query.length)}
      </mark>
      {text.slice(i + query.length)}
    </>
  );
}

/**
 * Suggestions for one search input. `suggest` gets the trimmed, lower-cased query and returns the matches (it runs only
 * while the list is open, on a deferred copy of the query). Spread `inputProps` on the input, put `anchor` as the ref of the
 * search box (the list matches its width) and render `list` anywhere. Works for controlled and uncontrolled inputs.
 */
export function useSearchSuggest(
  suggest: (q: string) => Suggestion[],
  { label, initial = "" }: { label: string; initial?: string | undefined },
) {
  const listId = useId();
  const anchorRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);

  const query = useDeferredValue(typed.trim().toLowerCase());
  const items = open && query ? suggest(query).slice(0, MAX_SUGGESTIONS) : [];
  const shown = items.length > 0;
  const current = active < items.length ? active : -1;

  // follow the search box while the list is open (scrolling, resizing, a sticky panel)
  useLayoutEffect(() => {
    if (!shown) return;
    let frame = 0;
    const place = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (r) setBox({ left: r.left, top: r.bottom + 8, width: r.width });
    };
    const onMove = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    place();
    window.addEventListener("scroll", onMove, { capture: true, passive: true });
    window.addEventListener("resize", onMove);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onMove, { capture: true });
      window.removeEventListener("resize", onMove);
    };
  }, [shown]);

  // keep the highlighted option visible in a scrolled list
  useEffect(() => {
    if (current >= 0) listRef.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const inputProps = {
    role: "combobox" as const,
    autoComplete: "off",
    "aria-autocomplete": "list" as const,
    "aria-expanded": shown,
    "aria-controls": listId,
    "aria-activedescendant": shown && current >= 0 ? `${listId}-${current}` : undefined,
    onInput: (e: FormEvent<HTMLInputElement>) => {
      setTyped(e.currentTarget.value);
      setOpen(true);
      setActive(-1);
    },
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      setTyped(e.currentTarget.value); // a chip or Back may have changed it since the last keystroke
      setOpen(true);
    },
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      if (!listRef.current?.contains(e.relatedTarget as Node | null)) close();
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!open) {
          setOpen(true);
          setTyped(e.currentTarget.value);
        }
        if (!items.length) return;
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        // wraps through "no option" so the input's own text can be reached again
        setActive((i) => {
          const n = (i < items.length ? i : -1) + step;
          return n < -1 ? items.length - 1 : n >= items.length ? -1 : n;
        });
      } else if (e.key === "Escape" && shown) {
        e.preventDefault(); // close only; a second Escape clears a type="search" input as usual
        close();
      } else if (e.key === "Enter") {
        if (shown && current >= 0) {
          e.preventDefault();
          (listRef.current?.children[current] as HTMLAnchorElement | undefined)?.click();
        }
        close(); // no option chosen: the box searches as it always has
      }
    },
  };

  const list =
    shown && box && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={`${label} suggestions`}
            // a press on the list must not blur the input (that would close the list before the click lands)
            onMouseDown={(e) => e.preventDefault()}
            style={{ left: box.left, top: box.top, width: Math.max(box.width, 260) }}
            className="fixed z-30 max-h-[min(22rem,60vh)] overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 text-left text-popover-foreground shadow-[0_18px_40px_-18px_rgb(40_30_120/.45)]"
          >
            {items.map((s, i) => (
              <a
                key={s.id}
                id={`${listId}-${i}`}
                href={s.href}
                role="option"
                aria-selected={i === current}
                tabIndex={-1}
                onMouseMove={() => i !== current && setActive(i)}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${
                  i === current ? "bg-secondary text-primary" : "text-foreground"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    <Highlight text={s.label} query={query} />
                  </span>
                  {s.sub && (
                    <span className="block truncate text-xs text-muted-foreground">{s.sub}</span>
                  )}
                </span>
                <ArrowUpRight
                  aria-hidden
                  className={`h-4 w-4 shrink-0 ${i === current ? "opacity-100" : "opacity-0"}`}
                />
              </a>
            ))}
          </div>,
          document.body,
        )
      : null;

  // a callback ref fits any element (a div, a form)
  const anchor = (el: HTMLElement | null) => {
    anchorRef.current = el;
  };
  return { inputProps, anchor, list };
}

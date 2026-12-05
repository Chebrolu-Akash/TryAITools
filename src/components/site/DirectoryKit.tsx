// Shared pieces of the client-side directories (AI Gadgets, AI Learning Hub): filters kept in the URL (shareable, and
// Back/Forward step through them), a search box, a sort menu and "Load more". The pages are pre-built, so the first
// render uses the defaults and the URL's filters apply after mount, exactly like the AI Agents directory.
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { noSuggestions, useSearchSuggest, type Suggestion } from "./SearchSuggest";

/** Filters as URL query parameters; a value equal to its default is left out of the URL. */
export function useUrlFilters<K extends string>(defaults: Record<K, string>) {
  const navigate = useNavigate();
  const [f, setF] = useState(defaults);
  const pushNext = useRef(false);
  const keys = Object.keys(defaults) as K[];
  useEffect(() => {
    const read = () => {
      const p = new URLSearchParams(window.location.search);
      const next = { ...defaults };
      for (const k of keys) {
        const v = p.get(k);
        if (v) next[k] = v.slice(0, 100);
      }
      setF(next);
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- defaults are a constant per page
  }, []);
  useEffect(() => {
    const push = pushNext.current;
    pushNext.current = false;
    const p = new URLSearchParams();
    for (const k of keys) if (f[k] && f[k] !== defaults[k]) p.set(k, f[k]);
    const qs = p.toString() ? `?${p}` : "";
    if (qs === window.location.search) return;
    // through the router (it owns history); a filter change is not a page change, so keep the scroll position
    void navigate({
      href: `${window.location.pathname}${qs}${window.location.hash}`,
      replace: !push,
      resetScroll: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the filters change
  }, [f, navigate]);
  /** `push`: a deliberate choice (category, subcategory) that Back should undo; typing replaces in place. */
  const set = (patch: Partial<Record<K, string>>, push = false) => {
    pushNext.current = push;
    setF((s) => ({ ...s, ...patch }));
  };
  return [f, set] as const;
}

/** Shows `step` more items at a time; starts again whenever `resetKey` (the filters) changes. */
export function useLoadMore(step: number, resetKey: string) {
  const [n, setN] = useState(step);
  useEffect(() => setN(step), [step, resetKey]);
  return [n, () => setN((x) => x + step)] as const;
}

export function DirectorySearch({
  id,
  label,
  placeholder,
  value,
  onChange,
  suggest,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  /** suggestions while typing, from data the page already has */
  suggest?: (q: string) => Suggestion[];
}) {
  const s = useSearchSuggest(suggest ?? noSuggestions, { label, initial: value });
  return (
    <div
      ref={s.anchor}
      className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-primary"
    >
      <Search aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        {...(suggest && s.inputProps)}
        id={id}
        type="search"
        value={value}
        maxLength={80}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none placeholder:text-muted-foreground"
      />
      {s.list}
    </div>
  );
}

export function SortSelect<V extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: V;
  options: [V, string][];
  onChange: (v: V) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 text-sm">
      <label htmlFor={id} className="text-muted-foreground">
        Sort
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as V)}
        className="h-10 rounded-full border border-border bg-card px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {options.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function LoadMore({
  shown,
  total,
  noun,
  onMore,
}: {
  shown: number;
  total: number;
  noun: string;
  onMore: () => void;
}) {
  if (shown >= total) return null;
  return (
    <div className="mt-8 text-center">
      <p className="mb-3 text-sm text-muted-foreground">
        Showing {shown} of {total} {noun}
      </p>
      <button
        type="button"
        onClick={onMore}
        className="rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-90"
      >
        Load more
      </button>
    </div>
  );
}

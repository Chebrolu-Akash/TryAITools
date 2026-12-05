import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDebounced } from "./ui";

// Admin list state (search text, filters, page) lives in the URL query, so it survives opening a record and coming
// back, a refresh, and browser Back/Forward. The last state of each section is also kept for this browser tab
// (sessionStorage), so returning to a section from the sidebar or an editor's "Back" button restores it too.
// Nothing here talks to the server.

export const LIST_KEYS = [
  "q",
  "status",
  "review",
  "category",
  "subcategory",
  "indexing",
  "review_status",
  "type",
  "sitemap",
  "issue",
  "page",
  // Blog: Posts / Automation tab.
  "tab",
  // Offers: vendor domain and tool slug filters.
  "vendor",
  "tool",
] as const;
export type ListKey = (typeof LIST_KEYS)[number];
export type ListParams = Partial<Record<ListKey, string | undefined>>;

const STORE = "admin:list:";
const SCROLL = "admin:scroll:";
const session = {
  get<T>(k: string): T | null {
    try {
      const raw = sessionStorage.getItem(k);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null; // storage blocked: the URL alone still keeps the state
    }
  },
  set(k: string, v: unknown) {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, JSON.stringify(v));
    } catch {
      // storage blocked: ignore
    }
  },
};

/** The list keys present in a search object (empty values dropped). */
export const listParamsOf = (s: Record<string, unknown>): ListParams => {
  const out: ListParams = {};
  for (const k of LIST_KEYS) {
    const v = s[k];
    if ((typeof v === "string" && v !== "") || typeof v === "number") out[k] = String(v);
  }
  return out;
};
export const hasListParams = (s: Record<string, unknown>) =>
  Object.keys(listParamsOf(s)).length > 0;

export const savedListParams = (view: string): ListParams =>
  listParamsOf(session.get<Record<string, unknown>>(STORE + view) ?? {});
export const saveListParams = (view: string, p: ListParams) =>
  session.set(STORE + view, Object.keys(p).length ? p : null);

/** Applies a list-state change: a filter change resets the page unless the patch sets it; "" removes a key. */
export function mergeListParams<T extends ListParams>(current: T, patch: ListParams): T {
  const next = { ...current, ...patch } as T & Record<string, unknown>;
  if (!("page" in patch)) delete next.page;
  for (const k of Object.keys(next)) if (next[k] === "") delete next[k];
  return next;
}

type Ctx = { params: ListParams; set: (patch: ListParams) => void };
const ListStateContext = createContext<Ctx>({ params: {}, set: () => {} });
export const ListStateProvider = ListStateContext.Provider;

/**
 * The current list's URL state. `set` replaces the history entry (typing does not create one entry per key) and resets
 * the page unless the patch sets it; an empty value removes the key.
 */
export function useListState() {
  const { params, set } = useContext(ListStateContext);
  return {
    params,
    get: (k: ListKey) => params[k] ?? "",
    set,
  };
}

/**
 * A search box bound to the URL's `q`: the input updates on every keystroke and the URL (and therefore the list request)
 * follows after a short pause. Back/Forward or a restored section put their value into the box; typing is never
 * overwritten by an older URL value.
 */
export function useSearchText(): [string, (v: string) => void, () => void] {
  const { get, set } = useListState();
  const url = get("q");
  const [text, setText] = useState(url);
  const last = useRef(url);
  useEffect(() => {
    if (url !== last.current) {
      last.current = url;
      setText(url);
    }
  }, [url]);
  const debounced = useDebounced(text);
  useEffect(() => {
    if (debounced !== last.current) {
      last.current = debounced;
      set({ q: debounced });
    }
    // set changes identity every render; only the debounced text matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  const clear = () => {
    setText("");
    last.current = "";
    set({ q: "" });
  };
  return [text, setText, clear];
}

/**
 * Restores the window scroll position of a list once its rows have loaded, if the list is showing the same search and
 * filters as when it was left. Saved when the list unmounts (opening a record, Back, switching section).
 */
export function useListScroll(view: string, ready: boolean) {
  const { params } = useListState();
  const sig = JSON.stringify(params);
  const sigRef = useRef(sig);
  sigRef.current = sig;
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    const saved = session.get<{ sig: string; y: number }>(SCROLL + view);
    if (!saved || saved.sig !== sig || saved.y <= 0) return;
    window.scrollTo({ top: saved.y, behavior: "instant" });
    // "instant": the site CSS scrolls smoothly, and an animated restore is cut short by the router's own scroll handling.
    // The router can also reset the position after a fast (cached) response: apply
    // the position again during the first moments after the list appears.
    const again = () =>
      Math.abs(window.scrollY - saved.y) > 2 &&
      window.scrollTo({ top: saved.y, behavior: "instant" });
    const raf = requestAnimationFrame(again);
    const t = setTimeout(again, 150);
    const t2 = setTimeout(again, 400);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [ready, sig, view]);
  // Track the position while the list is shown: by the time an unmount cleanup runs, the next view may already have
  // replaced the page (and reset the scroll).
  const y = useRef(0);
  useEffect(() => {
    const onScroll = () => void (y.current = window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      session.set(SCROLL + view, { sig: sigRef.current, y: y.current });
    };
  }, [view]);
}

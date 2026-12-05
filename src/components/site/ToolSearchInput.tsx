import { Search } from "lucide-react";
import { MAX_QUERY } from "@/lib/catalog/views";
import { noSuggestions, useSearchSuggest, type Suggestion } from "./SearchSuggest";

/** The search box used on /tools and on category pages (same look, same length limit). */
export function ToolSearchInput({
  value,
  onChange,
  label = "Search AI tools",
  placeholder = "Search by name or use case…",
  suggest,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  /** suggestions while typing, from data the page already has */
  suggest?: (q: string) => Suggestion[];
}) {
  const s = useSearchSuggest(suggest ?? noSuggestions, { label, initial: value });
  return (
    <div
      ref={s.anchor}
      className="mt-6 flex max-w-xl items-center gap-2 rounded-2xl bg-background p-2 shadow-soft"
    >
      <Search className="ml-3 h-5 w-5 text-muted-foreground" />
      <input
        {...(suggest && s.inputProps)}
        enterKeyHint="search"
        value={value}
        maxLength={MAX_QUERY}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="flex-1 bg-transparent px-2 py-2 outline-none"
      />
      {s.list}
    </div>
  );
}

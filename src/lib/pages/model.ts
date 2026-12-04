// The site's fixed content pages that Admin > Pages can edit (stored in site_pages, migration 0012). Pages generated
// from the catalogue (home, /tools, /categories, /news) are listed in Admin for reference but are not editable there.
import * as z from "zod";
import { SITE_URL } from "@/lib/site";

export const MANAGED_PAGES = [
  { path: "/about", key: "about", label: "About", layout: "about" },
  { path: "/how-we-review", key: "how-we-review", label: "How we review", layout: "legal" },
  { path: "/privacy", key: "privacy", label: "Privacy Policy", layout: "legal" },
  { path: "/terms", key: "terms", label: "Terms of Use", layout: "legal" },
  {
    path: "/affiliate-disclosure",
    key: "affiliate-disclosure",
    label: "Affiliate Disclosure",
    layout: "legal",
  },
] as const;
export type ManagedPage = (typeof MANAGED_PAGES)[number];
export type ManagedPath = ManagedPage["path"];
export const managedPage = (keyOrPath: string): ManagedPage | undefined =>
  MANAGED_PAGES.find((p) => p.key === keyOrPath || p.path === keyOrPath);
export const isManagedPath = (p: string): p is ManagedPath => !!managedPage(p) && p.startsWith("/");

export type PageFields = {
  title: string;
  intro: string;
  body: string;
  seo_title: string;
  seo_description: string;
  /** Absolute canonical URL; "" means the page itself (the default, and almost always right). */
  canonical: string;
};

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const line = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, min > 1 ? `${label} needs at least ${min} characters` : `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`)
    .refine((v) => !CONTROL.test(v), "Contains control characters");

export const MAX_PAGE_BODY = 50_000;
const SITE = SITE_URL.replace(/\/+$/, "");
export const pageFieldsSchema = z.object({
  title: line(1, 120, "Title"),
  intro: line(0, 300, "Intro"),
  body: z
    .string()
    .trim()
    .min(1, "Content is required")
    .max(MAX_PAGE_BODY, `Content must be at most ${MAX_PAGE_BODY} characters`)
    .refine((v) => !CONTROL.test(v), "Contains control characters"),
  seo_title: line(10, 70, "SEO title"),
  seo_description: line(50, 170, "Meta description"),
  canonical: z
    .string()
    .trim()
    .max(300)
    .refine(
      (v) =>
        v === "" || (v.startsWith(`${SITE}/`) && /^[a-z0-9/-]*$/.test(v.slice(SITE.length + 1))),
      `Leave empty (this page) or use a ${SITE}/… URL`,
    ),
});

/** Reads a stored JSON version; anything malformed counts as "no version" so the built-in page is shown instead. */
export function parseFields(raw: unknown): PageFields | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const r = pageFieldsSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** {{tools}} and {{categories}} in page text become the live counts (the About page uses them). */
export const fillTokens = (s: string, counts: { tools: number; categories: number }) =>
  s
    .replace(/\{\{\s*tools\s*\}\}/g, counts.tools.toLocaleString("en-US"))
    .replace(/\{\{\s*categories\s*\}\}/g, String(counts.categories));

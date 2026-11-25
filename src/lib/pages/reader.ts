// Public read of a managed page's published version: one primary-key read, and only when the page is rendered (the static
// build, or a live render after an Admin change). No row, no published version or no site_pages table (a database
// without migration 0012, e.g. production before it is applied) all mean "show the built-in page".
import type { D1DatabaseLike } from "@/lib/db/types";
import { isManagedPath, parseFields, type PageFields } from "./model";

export type PublishedPage = PageFields & { publishedAt: string | null };

export async function readPublishedPage(
  db: D1DatabaseLike | null,
  path: string,
): Promise<PublishedPage | null> {
  if (!db || !isManagedPath(path)) return null;
  let row: Record<string, unknown> | null;
  try {
    row = await db
      .prepare("SELECT published, published_at FROM site_pages WHERE path = ?")
      .bind(path)
      .first<Record<string, unknown>>();
  } catch (e) {
    if (/no such table: site_pages/i.test(e instanceof Error ? e.message : String(e))) return null;
    throw e;
  }
  const fields = parseFields(row?.["published"]);
  return fields
    ? { ...fields, publishedAt: (row?.["published_at"] as string | null) ?? null }
    : null;
}

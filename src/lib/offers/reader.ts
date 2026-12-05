// SERVER ONLY. The published, live offers for one tool page. Runs when a tool page is rendered: at build time for the
// static site, and live only when the gate decides a page must be rendered fresh. Never per visitor of a static page.
import type { D1DatabaseLike } from "@/lib/db/types";
import {
  LIVE_OFFERS_SQL,
  noOffersTable,
  offersForTool,
  parseLiveOffer,
  type LiveOffer,
  type PublicOffer,
} from "./model";

export async function offersForToolPage(
  db: D1DatabaseLike,
  tool: { id: string; categoryId: string; url: string },
  now: string,
): Promise<PublicOffer[]> {
  let rows: Record<string, unknown>[];
  try {
    rows = (await db.prepare(LIVE_OFFERS_SQL).bind(now).all<Record<string, unknown>>()).results;
  } catch (e) {
    if (noOffersTable(e)) return [];
    throw e;
  }
  const live = rows.map(parseLiveOffer).filter((o): o is LiveOffer => !!o);
  if (!live.length) return [];
  const categoryIds = [tool.categoryId];
  // Shared category memberships (tool_categories) count for category targeting; read only when an offer needs them.
  if (live.some((o) => o.data.targets.some((t) => t.scope === "category"))) {
    try {
      const m = await db
        .prepare("SELECT category_id FROM tool_categories WHERE tool_id = ?")
        .bind(tool.id)
        .all<Record<string, unknown>>();
      categoryIds.push(...m.results.map((r) => String(r["category_id"])));
    } catch (e) {
      if (!/no such table:? tool_categories/i.test(e instanceof Error ? e.message : String(e)))
        throw e;
    }
  }
  return offersForTool(live, { id: tool.id, categoryIds, url: tool.url }, now);
}

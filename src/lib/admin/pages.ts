// Admin > Pages: drafts and published versions of the site's fixed content pages (table site_pages, migration 0012).
// Every write quotes the updated_at it read (null when the page has no row yet), so two editors cannot overwrite each
// other. No write touches meta.content_version: the five pages are static and a published version goes live only with
// the next static rebuild (bumping the content version would make the content sections render live instead).
import * as z from "zod";
import { auditStep, HttpError, readSafe, writeBatch, type AdminDb } from "./db";
import { need, type Ctx } from "./repo";
import { PAGE_DEFAULTS } from "@/lib/pages/defaults";
import {
  MANAGED_PAGES,
  managedPage,
  pageFieldsSchema,
  parseFields,
  type ManagedPage,
  type PageFields,
} from "@/lib/pages/model";

const token = z.string().max(40).nullable();
export const pageSaveSchema = z.object({ updated_at: token, fields: pageFieldsSchema });
export const pageTokenSchema = z.object({ updated_at: z.string().max(40) });

type Row = {
  path: string;
  published: string | null;
  draft: string | null;
  published_at: string | null;
  updated_at: string;
  updated_by: string;
};

export const pageFor = (key: string): ManagedPage => {
  const p = managedPage(key);
  if (!p || p.key !== key) throw new HttpError(404, "not_found", "Not found.");
  return p;
};

const noTable = (e: unknown) =>
  /no such table: site_pages/i.test(e instanceof Error ? e.message : String(e));
const missingTable = () =>
  new HttpError(
    503,
    "pages_not_migrated",
    "This database has no site_pages table yet (migration 0012). Nothing was saved.",
  );

async function rows(db: AdminDb): Promise<Map<string, Row>> {
  try {
    const { results } = await db.prepare("SELECT * FROM site_pages").all<Row>();
    return new Map(results.map((r) => [r.path, r]));
  } catch (e) {
    if (noTable(e)) return new Map();
    throw e;
  }
}

const statusOf = (r: Row | undefined) =>
  r?.published ? (r.draft ? "published_with_draft" : "published") : r?.draft ? "draft" : "built_in";

export async function getPage(db: AdminDb | null, key: string) {
  const p = pageFor(key);
  const r = (await readSafe(() => rows(need(db)))).get(p.path);
  const published = parseFields(r?.published);
  const draft = parseFields(r?.draft);
  return {
    page: {
      key: p.key,
      path: p.path,
      label: p.label,
      layout: p.layout,
      status: statusOf(r),
      builtin: PAGE_DEFAULTS[p.path],
      published,
      draft,
      published_at: r?.published_at ?? null,
      updated_at: r?.updated_at ?? null,
      updated_by: r?.updated_by ?? null,
    },
  };
}

/** One write on the row, guarded by the updated_at the editor read (insert when the page has no row yet). */
function rowStep(
  ctx: Ctx,
  path: string,
  expected: string | null,
  set: { published?: string | null; draft?: string | null; published_at?: string | null },
) {
  const cols = Object.keys(set) as (keyof typeof set)[];
  if (expected === null)
    return {
      sql: `INSERT INTO site_pages (path, ${cols.join(", ")}, updated_at, updated_by) VALUES (?, ${cols.map(() => "?").join(", ")}, ?, ?) ON CONFLICT(path) DO NOTHING`,
      params: [path, ...cols.map((c) => set[c] ?? null), ctx.now, ctx.actor],
      expectChanges: 1,
    };
  return {
    sql: `UPDATE site_pages SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ?, updated_by = ? WHERE path = ? AND updated_at = ?`,
    params: [...cols.map((c) => set[c] ?? null), ctx.now, ctx.actor, path, expected],
    expectChanges: 1,
  };
}

async function write(
  ctx: Ctx,
  p: ManagedPage,
  expected: string | null,
  set: Parameters<typeof rowStep>[3],
  action: string,
  summary: string,
) {
  try {
    await writeBatch(need(ctx.db), [
      rowStep(ctx, p.path, expected, set),
      auditStep(ctx.actor, `page.${action}`, "page", p.path, summary, ctx.now, {
        table: "site_pages",
        key: "path",
        value: p.path,
        stamp: "updated_at",
      }),
    ]);
  } catch (e) {
    // writeBatch hides SQL details behind a generic 500; only on that failure path, check whether the table exists so
    // a database without migration 0012 gets a clear message.
    if (e instanceof HttpError && e.status === 500) {
      const missing = await need(ctx.db)
        .prepare("SELECT 1 FROM site_pages LIMIT 1")
        .first()
        .then(
          () => false,
          (err: unknown) => noTable(err),
        );
      if (missing) throw missingTable();
    }
    throw e;
  }
  return getPage(ctx.db, p.key);
}

const json = (f: PageFields) => JSON.stringify(f);

export const saveDraft = (ctx: Ctx, key: string, input: z.output<typeof pageSaveSchema>) => {
  const p = pageFor(key);
  return write(
    ctx,
    p,
    input.updated_at,
    { draft: json(input.fields) },
    "draft",
    `Saved a draft of ${p.path}`,
  );
};

export const publishPage = (ctx: Ctx, key: string, input: z.output<typeof pageSaveSchema>) => {
  const p = pageFor(key);
  return write(
    ctx,
    p,
    input.updated_at,
    { published: json(input.fields), draft: null, published_at: ctx.now },
    "publish",
    `Published ${p.path}: "${input.fields.title}"`,
  );
};

export const discardDraft = (ctx: Ctx, key: string, input: z.output<typeof pageTokenSchema>) => {
  const p = pageFor(key);
  return write(
    ctx,
    p,
    input.updated_at,
    { draft: null },
    "discard_draft",
    `Discarded the draft of ${p.path}`,
  );
};

/** Back to the built-in page: the published version is removed (a pending draft is kept so nothing typed is lost). */
export const revertToBuiltIn = (ctx: Ctx, key: string, input: z.output<typeof pageTokenSchema>) => {
  const p = pageFor(key);
  return write(
    ctx,
    p,
    input.updated_at,
    { published: null, published_at: null },
    "revert",
    `Reverted ${p.path} to the built-in page`,
  );
};

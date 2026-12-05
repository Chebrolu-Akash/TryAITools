// Admin > Offers: referral codes, promotional offers and campaign banners (table offers, migration 0020).
//
// Every write quotes the updated_at it read (optimistic concurrency, 409 on a stale copy), runs as one atomic D1 batch and
// writes an audit row. Saving edits only the working copy (`data`); the public copy (`published`) changes only through
// Publish / Unpublish / Disable / Delete. Those also write one `offer.page` audit row per affected tool slug ("*" when
// the offer targets every tool) and bump catalog_version, so the static gate renders exactly those tool pages fresh until
// the next build (src/static/freshness.ts). Nothing here is reachable without the Admin's Access JWT, owner allow-list
// and CSRF header (src/lib/admin/api.ts).
import * as z from "zod";
import {
  auditStep,
  catalogVersionStep,
  HttpError,
  readSafe,
  writeBatch,
  type AdminDb,
  type WriteStep,
} from "@/lib/admin/db";
import { clampInt, likePattern, need, type Ctx } from "@/lib/admin/repo";
import { isSafeHttpUrl } from "@/lib/admin/validation";
import { MEDIA_PATH } from "@/lib/media";
import { PUBLIC_TOOLS } from "@/lib/catalog/d1-reader";
import {
  CAMPAIGN_TYPES,
  displayStatus,
  noOffersTable,
  OFFER_STATUSES,
  OFFER_TYPES,
  targetsTool,
  toPublicOffer,
  vendorOf,
  type DisplayStatus,
  type OfferData,
  type OfferStatus,
  type OfferTarget,
  type ToolRef,
} from "./model";

// ------------------------------------------------------------------ validation (server side; the form only helps)
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const blankToNull = (v: unknown) => (v === "" || v === undefined ? null : v);
const txt = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .refine((v) => !CONTROL.test(v), "Contains control characters");
const opt = (max: number) =>
  z.preprocess(blankToNull, txt(max).nullable()).transform((v) => (v ? v : null));
const optUrl = z
  .preprocess(blankToNull, z.string().trim().nullable())
  .refine(
    (v) => v === null || (isSafeHttpUrl(v) && v.startsWith("https://")),
    "Must be an https:// URL",
  );
const optNum = (min: number, max: number) =>
  z.preprocess(
    blankToNull,
    z
      .number({ invalid_type_error: "Must be a number" })
      .finite()
      .min(min, `At least ${min}`)
      .max(max, `At most ${max}`)
      .nullable(),
  );
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const isoDate = z
  .preprocess(blankToNull, z.string().trim().nullable())
  .refine(
    (v) => v === null || (ISO.test(v) && !Number.isNaN(Date.parse(v))),
    "Must be a UTC date and time",
  )
  .transform((v) => (v ? new Date(v).toISOString() : null));
/** Things people type while they do not have a real code yet. Never published as a code. */
const PLACEHOLDER =
  /^(x{2,}|0{3,}|code|promo|promocode|coupon|placeholder|tbd|tba|todo|n\/?a|none|null|test|example|sample|your-?code|xxxx-?xxxx)$/i;
const codeSchema = opt(40)
  .refine(
    (v) => v === null || /^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$/.test(v),
    "Letters, digits, - _ . only (2 to 40 characters)",
  )
  .refine((v) => v === null || !PLACEHOLDER.test(v), "Looks like a placeholder, not a real code");
const id = z.string().trim().min(1).max(80);
const targetSchema = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("tool"), id }).strict(),
  z.object({ scope: z.literal("category"), id }).strict(),
  z
    .object({
      scope: z.literal("vendor"),
      domain: z
        .string()
        .trim()
        .toLowerCase()
        .max(120)
        .transform((v) =>
          v
            .replace(/^https?:\/\//, "")
            .replace(/^www\./, "")
            .replace(/\/.*$/, ""),
        )
        .refine((v) => /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v), "A domain like example.com"),
    })
    .strict(),
  z.object({ scope: z.literal("all") }).strict(),
]);

export const offerDataSchema = z
  .object({
    title: txt(120).refine((v) => v.length >= 3, "At least 3 characters"),
    description: opt(600),
    bannerText: opt(160),
    // an uploaded image (Admin > media, /media/<id>.<ext>): the site CSP allows no other image host
    imageUrl: z
      .preprocess(blankToNull, z.string().trim().nullable())
      .refine(
        (v) => v === null || MEDIA_PATH.test(v),
        "Upload the image and paste its /media/… URL",
      ),
    campaignType: z.preprocess(blankToNull, z.enum(CAMPAIGN_TYPES).nullable()),
    types: z
      .array(z.enum(OFFER_TYPES))
      .max(OFFER_TYPES.length)
      .transform((v) => OFFER_TYPES.filter((t) => v.includes(t))),
    code: codeSchema,
    percentOff: optNum(0.01, 100),
    maxDiscount: optNum(0.01, 10_000_000),
    minPurchase: optNum(0.01, 10_000_000),
    amountOff: optNum(0.01, 10_000_000),
    currency: z.preprocess(
      (v) => (typeof v === "string" ? blankToNull(v.trim().toUpperCase()) : blankToNull(v)),
      z
        .string()
        .regex(/^[A-Z]{3}$/, "A 3-letter ISO currency code, e.g. USD, EUR, INR")
        .nullable(),
    ),
    bonusAmount: opt(40),
    bonusUnit: opt(60),
    eligiblePlans: opt(300),
    eligibility: opt(500),
    instructions: opt(1000),
    url: optUrl,
    ctaLabel: opt(40),
    sourceUrl: optUrl,
    startsAt: isoDate,
    expiresAt: isoDate,
    priority: z.number().int().min(-100).max(100).default(0),
    targets: z.array(targetSchema).max(50).default([]),
  })
  .strict()
  .superRefine((d, ctx) => {
    const at = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (d.startsAt && d.expiresAt && d.expiresAt <= d.startsAt)
      at("expiresAt", "Must be after the start");
    if ((d.amountOff !== null || d.maxDiscount !== null || d.minPurchase !== null) && !d.currency)
      at("currency", "Required with any amount (never assumed)");
    if (d.targets.some((t) => t.scope === "all") && d.targets.length > 1)
      at("targets", "“All tools” cannot be combined with other targets");
  });
export type OfferInput = z.output<typeof offerDataSchema>;

const kindSchema = z.enum(["offer", "campaign"]);
const token = z.string().min(10).max(40);
export const offerCreateSchema = z.object({ kind: kindSchema, data: offerDataSchema }).strict();
export const offerUpdateSchema = z
  .object({ kind: kindSchema, data: offerDataSchema, updated_at: token })
  .strict();
export const OFFER_ACTIONS = ["publish", "unpublish", "disable", "enable", "approve"] as const;
export const offerActionSchema = z
  .object({ action: z.enum(OFFER_ACTIONS), updated_at: token })
  .strict();
export const offerDeleteSchema = z
  .object({
    updated_at: token,
    confirm: z.literal("delete", { errorMap: () => ({ message: 'Type "delete" to confirm' }) }),
  })
  .strict();

/** Why this working copy cannot be published (field -> message); empty when it can. */
export function publishProblems(
  kind: "offer" | "campaign",
  d: OfferData,
  now: string,
): Record<string, string> {
  const p: Record<string, string> = {};
  if (kind === "offer" && d.types.length === 0) p["types"] = "Choose at least one offer type";
  if (kind === "campaign" && !d.bannerText && !d.description)
    p["bannerText"] = "A campaign needs banner text or a description";
  if (d.types.includes("referral") && !d.code && !d.url)
    p["code"] = "A referral offer needs a code or a referral link";
  if (d.types.includes("percent") && d.percentOff === null)
    p["percentOff"] = "Enter the percentage";
  if (d.types.includes("fixed") && (d.amountOff === null || !d.currency))
    p["amountOff"] = "Enter the amount and its currency";
  if (d.types.includes("bonus") && (!d.bonusAmount || !d.bonusUnit))
    p["bonusAmount"] = "Enter the bonus amount and its unit";
  if (d.targets.length === 0) p["targets"] = "Choose where the offer appears";
  if (d.expiresAt && d.expiresAt <= now) p["expiresAt"] = "This date has already passed";
  return p;
}

// ------------------------------------------------------------------ reading
type OfferRow = {
  id: string;
  kind: "offer" | "campaign";
  title: string;
  data: string;
  published: string | null;
  status: OfferStatus;
  priority: number;
  origin: "manual" | "discovered";
  source_url: string | null;
  discovered_at: string | null;
  published_at: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
};
const parse = (s: string | null): OfferData | null => {
  if (!s) return null;
  try {
    return JSON.parse(s) as OfferData;
  } catch {
    return null;
  }
};
const missingTable = () =>
  new HttpError(
    503,
    "offers_not_migrated",
    "This database has no offers table yet (migration 0020). Nothing was saved.",
  );
async function allRows(d: AdminDb): Promise<OfferRow[]> {
  try {
    return (await d.prepare("SELECT * FROM offers ORDER BY updated_at DESC").all<OfferRow>())
      .results;
  } catch (e) {
    if (noOffersTable(e)) throw missingTable();
    throw e;
  }
}
async function oneRow(d: AdminDb, offerId: string): Promise<OfferRow> {
  let row: OfferRow | null;
  try {
    row = await d.prepare("SELECT * FROM offers WHERE id = ?").bind(offerId).first<OfferRow>();
  } catch (e) {
    if (noOffersTable(e)) throw missingTable();
    throw e;
  }
  if (!row) throw new HttpError(404, "not_found", "Offer not found.");
  return row;
}

type ToolInfo = ToolRef & { slug: string; name: string };
/**
 * Every public tool with its categories, read only when an answer needs it (vendor/category/all targets, or a tool
 * filter). shortcut: ~1 row per tool per request (~2,300 rows); if offers grow large, add a per-request cache or an
 * offer_tools index table.
 */
function toolLoader(d: AdminDb) {
  let p: Promise<ToolInfo[]> | null = null;
  return () =>
    (p ??= (async () => {
      const tools = (
        await d
          .prepare(
            `SELECT t.id, t.slug, t.name, COALESCE(t.url, '') AS url, t.category_id FROM tools t WHERE ${PUBLIC_TOOLS} ORDER BY t.sort_order, t.id`,
          )
          .all<Record<string, unknown>>()
      ).results;
      const members = new Map<string, string[]>();
      try {
        for (const m of (
          await d
            .prepare("SELECT tool_id, category_id FROM tool_categories")
            .all<Record<string, unknown>>()
        ).results)
          members.set(String(m["tool_id"]), [
            ...(members.get(String(m["tool_id"])) ?? []),
            String(m["category_id"]),
          ]);
      } catch {
        // before migration 0010: no shared memberships
      }
      return tools.map((t) => ({
        id: String(t["id"]),
        slug: String(t["slug"]),
        name: String(t["name"]),
        url: String(t["url"]),
        categoryIds: [String(t["category_id"]), ...(members.get(String(t["id"])) ?? [])],
      }));
    })());
}
const needsAllTools = (targets: OfferTarget[]) => targets.some((t) => t.scope !== "tool");

/** The public tools an offer's targets reach: count and the first few. */
async function reach(targets: OfferTarget[], d: AdminDb, tools: () => Promise<ToolInfo[]>) {
  let list: { slug: string; name: string }[];
  if (!needsAllTools(targets)) {
    const ids = targets.flatMap((t) => (t.scope === "tool" ? [t.id] : []));
    list = ids.length
      ? (
          await d
            .prepare(
              `SELECT t.slug, t.name FROM tools t WHERE t.id IN (SELECT value FROM json_each(?)) AND ${PUBLIC_TOOLS}`,
            )
            .bind(JSON.stringify(ids))
            .all<{ slug: string; name: string }>()
        ).results
      : [];
  } else list = (await tools()).filter((t) => targetsTool(targets, t));
  return {
    all: targets.some((t) => t.scope === "all"),
    count: list.length,
    tools: list.slice(0, 8).map(({ slug, name }) => ({ slug, name })),
    slugs: list.map((t) => t.slug),
  };
}

function shape(r: OfferRow, now: string) {
  const data = parse(r.data);
  const published = parse(r.published);
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    status: r.status,
    display_status: displayStatus(r.status, published, now),
    origin: r.origin,
    priority: r.priority,
    source_url: r.source_url,
    discovered_at: r.discovered_at,
    published_at: r.published_at,
    created_at: r.created_at,
    created_by: r.created_by,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
    unpublished_changes: !!r.published && r.published !== r.data,
    data,
    published,
  };
}

const PAGE = 25;
const STATUS_FILTERS = [
  "active",
  "draft",
  "pending_review",
  "scheduled",
  "expired",
  "disabled",
  "discovered",
] as const;

/** The Offers dashboard: one page of offers with filters, counts per status, and where each is shown now. */
export async function listOffers(db: AdminDb | null, q: Record<string, string>, now: string) {
  const d = need(db);
  return readSafe(async () => {
    const rows = (await allRows(d)).map((r) => shape(r, now));
    const tools = toolLoader(d);
    const counts: Record<string, number> = Object.fromEntries(STATUS_FILTERS.map((s) => [s, 0]));
    for (const r of rows) {
      counts[r.display_status] = (counts[r.display_status] ?? 0) + 1;
      if (r.origin === "discovered") counts["discovered"]! += 1;
    }
    const text = (q["q"] ?? "").trim().toLowerCase().slice(0, 100);
    const status = q["status"] ?? "";
    const type = q["type"] ?? "";
    const vendor = (q["vendor"] ?? "").trim().toLowerCase().slice(0, 120);
    const toolSlug = q["tool"] ?? "";
    let toolRef: ToolInfo | null = null;
    if (toolSlug) {
      const t = await d
        .prepare(
          "SELECT id, slug, name, COALESCE(url, '') AS url, category_id FROM tools WHERE slug = ?",
        )
        .bind(toolSlug)
        .first<Record<string, unknown>>();
      if (!t) return { items: [], total: 0, page: 1, pages: 1, counts };
      const extra = await d
        .prepare("SELECT category_id FROM tool_categories WHERE tool_id = ?")
        .bind(String(t["id"]))
        .all<Record<string, unknown>>()
        .then((m) => m.results.map((r) => String(r["category_id"])))
        .catch(() => [] as string[]);
      toolRef = {
        id: String(t["id"]),
        slug: String(t["slug"]),
        name: String(t["name"]),
        url: String(t["url"]),
        categoryIds: [String(t["category_id"]), ...extra],
      };
    }
    const filtered = rows.filter((r) => {
      const data = r.data;
      if (!data) return false;
      if (text && !`${r.title} ${data.code ?? ""}`.toLowerCase().includes(text)) return false;
      if (
        status === "discovered" ? r.origin !== "discovered" : status && r.display_status !== status
      )
        return false;
      if (type === "campaign" ? r.kind !== "campaign" : type && !data.types.includes(type as never))
        return false;
      const targets = [...data.targets, ...(r.published?.targets ?? [])];
      if (
        vendor &&
        !targets.some((t) => t.scope === "vendor" && t.domain.includes(vendor)) &&
        !vendorOf(data.url).includes(vendor)
      )
        return false;
      if (toolRef && !targetsTool(targets, toolRef)) return false;
      return true;
    });
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
    const page = clampInt(q["page"], 1, pages, 1);
    const items = [];
    for (const r of filtered.slice((page - 1) * PAGE, page * PAGE)) {
      const shown =
        r.display_status === "active" && r.published
          ? await reach(r.published.targets, d, tools)
          : null;
      items.push({
        ...r,
        shown_on: shown && { all: shown.all, count: shown.count, tools: shown.tools },
      });
    }
    return { items, total: filtered.length, page, pages, counts };
  });
}

export async function getOffer(db: AdminDb | null, offerId: string, now: string) {
  const d = need(db);
  return readSafe(async () => {
    const r = shape(await oneRow(d, offerId), now);
    const tools = toolLoader(d);
    const strip = (x: Awaited<ReturnType<typeof reach>>) => ({
      all: x.all,
      count: x.count,
      tools: x.tools,
    });
    const history = (
      await d
        .prepare(
          "SELECT at, actor_email, action, summary FROM audit_events WHERE entity_type = 'offer' AND entity_id = ? ORDER BY id DESC LIMIT 30",
        )
        .bind(offerId)
        .all<Record<string, unknown>>()
    ).results;
    return {
      offer: {
        ...r,
        // what the page would show if published now (the Admin preview), and where
        preview: r.data
          ? toPublicOffer({ id: r.id, kind: r.kind, publishedAt: "", data: r.data })
          : null,
        reach: r.data ? strip(await reach(r.data.targets, d, tools)) : null,
        shown_on:
          r.display_status === "active" && r.published
            ? strip(await reach(r.published.targets, d, tools))
            : null,
        publish_problems: r.data ? publishProblems(r.kind, r.data, now) : {},
        history,
      },
    };
  });
}

// ------------------------------------------------------------------ writing
const audit = (c: Ctx, action: string, offerId: string, summary: string) =>
  auditStep(c.actor, action, "offer", offerId, summary, c.now, {
    table: "offers",
    key: "id",
    value: offerId,
    stamp: "updated_at",
  });

/** Gate markers (see the header): one audit row per tool page whose offers change, plus the catalogue version bump. */
async function pageMarkers(c: Ctx, d: AdminDb, targets: OfferTarget[][]): Promise<WriteStep[]> {
  const all = targets.flat();
  if (all.length === 0) return [];
  let slugs: string[];
  if (all.some((t) => t.scope === "all")) slugs = ["*"];
  else slugs = [...new Set((await reach(all, d, toolLoader(d))).slugs)];
  if (slugs.length === 0) return [];
  return [
    {
      sql: `INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary)
            SELECT ?, ?, 'offer.page', 'offer_page', value, 'offer shown on this page changed' FROM json_each(?)`,
      params: [c.now, c.actor, JSON.stringify(slugs)],
      expectChanges: slugs.length,
    },
    catalogVersionStep(c.now),
  ];
}

const knownTargets = async (d: AdminDb, data: OfferInput) => {
  const ids = (scope: "tool" | "category") =>
    data.targets.flatMap((t) => (t.scope === scope ? [t.id] : []));
  for (const [scope, table] of [
    ["tool", "tools"],
    ["category", "categories"],
  ] as const) {
    const want = [...new Set(ids(scope))];
    if (!want.length) continue;
    const got = await d
      .prepare(`SELECT count(*) AS n FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(want))
      .first<{ n: number }>();
    if (Number(got?.n) !== want.length)
      throw new HttpError(422, "validation_failed", "Please fix the highlighted fields.", {
        targets: `A selected ${scope} does not exist`,
      });
  }
};

export async function createOffer(
  c: Ctx,
  input: z.output<typeof offerCreateSchema>,
  origin: { origin: "manual" | "discovered"; status?: OfferStatus; discoveredAt?: string } = {
    origin: "manual",
  },
) {
  const d = need(c.db);
  await readSafe(() => knownTargets(d, input.data));
  const offerId = crypto.randomUUID();
  await writeBatch(d, [
    {
      sql: `INSERT INTO offers (id, kind, title, data, status, priority, origin, source_url, discovered_at,
              created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        offerId,
        input.kind,
        input.data.title,
        JSON.stringify(input.data),
        origin.status ?? "draft",
        input.data.priority,
        origin.origin,
        input.data.sourceUrl,
        origin.discoveredAt ?? null,
        c.actor,
        c.actor,
        c.now,
        c.now,
      ],
      expectChanges: 1,
    },
    audit(c, "offer.create", offerId, `${input.kind}: ${input.data.title}`),
  ]);
  return { id: offerId, updated_at: c.now };
}

export async function updateOffer(
  c: Ctx,
  offerId: string,
  input: z.output<typeof offerUpdateSchema>,
) {
  const d = need(c.db);
  await readSafe(async () => {
    await oneRow(d, offerId);
    await knownTargets(d, input.data);
  });
  await writeBatch(d, [
    {
      sql: `UPDATE offers SET kind = ?, title = ?, data = ?, priority = ?, source_url = ?, updated_by = ?, updated_at = ?
             WHERE id = ? AND updated_at = ?`,
      params: [
        input.kind,
        input.data.title,
        JSON.stringify(input.data),
        input.data.priority,
        input.data.sourceUrl,
        c.actor,
        c.now,
        offerId,
        input.updated_at,
      ],
      expectChanges: 1,
    },
    audit(c, "offer.update", offerId, `saved (not published): ${input.data.title}`),
  ]);
  return { id: offerId, updated_at: c.now };
}

export async function offerAction(
  c: Ctx,
  offerId: string,
  input: z.output<typeof offerActionSchema>,
) {
  const d = need(c.db);
  const row = await readSafe(() => oneRow(d, offerId));
  if (row.updated_at !== input.updated_at)
    throw new HttpError(
      409,
      "conflict",
      "This offer was changed by someone else. Reload and try again. Nothing was saved.",
    );
  const data = parse(row.data);
  const was = parse(row.published);
  if (!data) throw new HttpError(500, "database_error", "This offer's data could not be read.");
  const guard = "WHERE id = ? AND updated_at = ?";
  const base = [c.actor, c.now, offerId, input.updated_at];
  let step: WriteStep;
  let markers: OfferTarget[][] = [];
  let summary: string;
  switch (input.action) {
    case "publish": {
      if (row.status === "disabled")
        throw new HttpError(409, "invalid_state", "Enable this offer before publishing it.");
      const problems = publishProblems(row.kind, data, c.now);
      if (Object.keys(problems).length)
        throw new HttpError(
          422,
          "not_publishable",
          "This offer cannot be published yet. Fix the highlighted fields and save first.",
          problems,
        );
      // the working copy may have been saved before a target was deleted: check again
      await readSafe(() => knownTargets(d, data as OfferInput));
      step = {
        sql: `UPDATE offers SET status = 'published', published = data, live_starts_at = ?, live_expires_at = ?,
                published_at = ?, updated_by = ?, updated_at = ? ${guard}`,
        params: [data.startsAt, data.expiresAt, c.now, ...base],
        expectChanges: 1,
      };
      markers = [data.targets, was?.targets ?? []];
      summary = `published: ${data.title}`;
      break;
    }
    case "unpublish":
    case "disable": {
      if (input.action === "unpublish" && row.status !== "published")
        throw new HttpError(409, "invalid_state", "This offer is not published.");
      step = {
        sql: `UPDATE offers SET status = ?, published = NULL, live_starts_at = NULL, live_expires_at = NULL,
                updated_by = ?, updated_at = ? ${guard}`,
        params: [input.action === "disable" ? "disabled" : "draft", ...base],
        expectChanges: 1,
      };
      markers = [was?.targets ?? []];
      summary = `${input.action === "disable" ? "disabled" : "unpublished"}: ${data.title}`;
      break;
    }
    case "enable":
    case "approve": {
      const from = input.action === "enable" ? "disabled" : "pending_review";
      if (row.status !== from)
        throw new HttpError(
          409,
          "invalid_state",
          input.action === "enable"
            ? "This offer is not disabled."
            : "This offer is not waiting for review.",
        );
      step = {
        sql: `UPDATE offers SET status = 'draft', updated_by = ?, updated_at = ? ${guard}`,
        params: base,
        expectChanges: 1,
      };
      summary = `${input.action === "enable" ? "enabled (draft)" : "approved (draft)"}: ${data.title}`;
      break;
    }
  }
  await writeBatch(d, [
    step,
    audit(c, `offer.${input.action}`, offerId, summary),
    ...(await readSafe(() => pageMarkers(c, d, markers))),
  ]);
  return { id: offerId, updated_at: c.now };
}

export async function deleteOffer(
  c: Ctx,
  offerId: string,
  input: z.output<typeof offerDeleteSchema>,
) {
  const d = need(c.db);
  const row = await readSafe(() => oneRow(d, offerId));
  const was = parse(row.published);
  await writeBatch(d, [
    {
      sql: "DELETE FROM offers WHERE id = ? AND updated_at = ?",
      params: [offerId, input.updated_at],
      expectChanges: 1,
    },
    // the row is gone, so this audit row is unconditional (the DELETE above already confirmed it happened)
    {
      sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, 'offer.delete', 'offer', ?, ?)",
      params: [c.now, c.actor, offerId, `deleted: ${row.title}`.slice(0, 200)],
      expectChanges: 1,
    },
    ...(await readSafe(() => pageMarkers(c, d, [was?.targets ?? []]))),
  ]);
  // discoveries that pointed at it stay as a record
  return { deleted: true };
}

// ------------------------------------------------------------------ pickers for the editor
/** Tools and categories for the target picker (a search; at most 20 tools). */
export async function targetOptions(db: AdminDb | null, q: Record<string, string>) {
  const d = need(db);
  const text = (q["q"] ?? "").trim().toLowerCase().slice(0, 80);
  return readSafe(async () => {
    const tools = text
      ? (
          await d
            .prepare(
              "SELECT id, slug, name, COALESCE(url, '') AS url, status FROM tools WHERE name LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\' ORDER BY sort_order, id LIMIT 20",
            )
            // % and _ typed by the owner are literal characters, not wildcards
            .bind(likePattern(text), likePattern(text))
            .all<Record<string, unknown>>()
        ).results
      : [];
    const ids = (q["ids"] ?? "")
      .split(",")
      .filter((s) => s && s.length <= 80)
      .slice(0, 50);
    const named = ids.length
      ? (
          await d
            .prepare(
              "SELECT id, slug, name, COALESCE(url, '') AS url, status FROM tools WHERE id IN (SELECT value FROM json_each(?))",
            )
            .bind(JSON.stringify(ids))
            .all<Record<string, unknown>>()
        ).results
      : [];
    const categories = (
      await d
        .prepare("SELECT id, slug, name, status FROM categories ORDER BY sort_order, name")
        .all<Record<string, unknown>>()
    ).results;
    const toolOut = (r: Record<string, unknown>) => ({
      id: String(r["id"]),
      slug: String(r["slug"]),
      name: String(r["name"]),
      vendor: vendorOf(String(r["url"])),
      status: String(r["status"]),
    });
    return { tools: tools.map(toolOut), selected: named.map(toolOut), categories };
  });
}

export const STATUS_LIST: readonly DisplayStatus[] = [
  "active",
  "scheduled",
  "draft",
  "pending_review",
  "expired",
  "disabled",
];
export { OFFER_STATUSES };

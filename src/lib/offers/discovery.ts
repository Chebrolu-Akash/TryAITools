// Optional automatic offer discovery (Admin > Offers > Discovery). OFF until the owner enables it.
//
// Rules:
//   * Only pages the owner explicitly added as sources (offer_sources) are fetched: official vendor / promo pages.
//   * robots.txt is honoured for our own user agent (falling back to "*"); a 401/403/429 or a robots error skips the page.
//   * Nothing is invented: a finding holds only values that appear verbatim in the page text (a code, "20% off",
//     "EUR 10 off", "500 credits"), with the sentence it came from. "$" alone does not say which dollar, so its currency
//     is left empty for the owner to set. No AI is used.
//   * A new finding creates a Pending Review offer (never published); the same finding again only updates
//     last_seen_at / seen_count (fingerprint = source + normalised sentence).
// Runs from the AI News cron Worker (src/lib/news/cron.ts; each source at most once a day) and from Admin "Run now".
import { robotsAllows } from "@/lib/news/robots";
import { pageText } from "@/lib/tools/review-draft";
import * as z from "zod";
import {
  auditStep,
  HttpError,
  readSafe,
  writeBatch,
  type AdminDb,
  type WriteStep,
} from "@/lib/admin/db";
import { need, type Ctx } from "@/lib/admin/repo";
import { isSafeHttpUrl } from "@/lib/admin/validation";
import { createOffer, offerDataSchema } from "./admin";
import { noOffersTable, type OfferData, type OfferType } from "./model";

export const OFFERS_USER_AGENT = "TryAITools-OffersBot/1.0 (+https://tryaitools.io/how-we-review)";
const AGENTS = ["tryaitools-offersbot"];
const MAX_BYTES = 1_000_000;
const MAX_FINDINGS_PER_PAGE = 5;
/** A source is re-checked by the cron at most this often. */
export const RECHECK_HOURS = 20;
export const DISCOVERY_ACTOR = "offer-discovery";

export type Finding = {
  excerpt: string;
  code: string | null;
  percentOff: number | null;
  amountOff: number | null;
  currency: string | null;
  bonusAmount: string | null;
  bonusUnit: string | null;
};

const PLACEHOLDER = /^(x{2,}|code|promo|promocode|coupon|placeholder|example|sample|yourcode)$/i;
const SYMBOL: Record<string, string> = { "€": "EUR", "£": "GBP", "₹": "INR", "¥": "JPY" };
const ISO = "USD|EUR|GBP|INR|CAD|AUD|JPY|CHF|SGD|NZD";

/** Deterministic extraction from page text. Each sentence with at least one signal is one finding. */
export function extractFindings(text: string): Finding[] {
  const out: Finding[] = [];
  for (const raw of text.split(/(?<=[.!?])\s+|\n+/)) {
    const s = raw.trim().replace(/\s+/g, " ");
    if (s.length < 6 || s.length > 400) continue;
    const code =
      /\b(?:promo|coupon|discount|referral|voucher)?\s*code\s*[:\-–]?\s*["“'‘]?([A-Z0-9][A-Z0-9_-]{3,24})\b/i.exec(
        s,
      )?.[1] ?? null;
    const goodCode =
      code && /[A-Z]/i.test(code) && /^[A-Z0-9_-]+$/.test(code) && !PLACEHOLDER.test(code)
        ? code
        : null;
    const pct = /\b(100|[1-9]\d?(?:\.\d+)?)\s?%\s?(?:off|discount)\b/i.exec(s);
    const iso = new RegExp(
      `\\b(${ISO})\\s?(\\d+(?:[.,]\\d{1,2})?)\\s?(?:off|discount)\\b`,
      "i",
    ).exec(s);
    const isoAfter = new RegExp(
      `\\b(\\d+(?:[.,]\\d{1,2})?)\\s?(${ISO})\\s(?:off|discount)\\b`,
      "i",
    ).exec(s);
    const sym = /([€£₹¥$])\s?(\d+(?:[.,]\d{1,2})?)\s?(?:off|discount)\b/i.exec(s);
    const bonus =
      /\b(\d{1,3}(?:,\d{3})*|\d+)\s+(?:free\s+|bonus\s+|extra\s+)?(credits|tokens|minutes|images|generations|messages)\b/i.exec(
        s,
      );
    let amountOff: number | null = null;
    let currency: string | null = null;
    if (iso) [amountOff, currency] = [Number(iso[2]!.replace(",", ".")), iso[1]!.toUpperCase()];
    else if (isoAfter)
      [amountOff, currency] = [Number(isoAfter[1]!.replace(",", ".")), isoAfter[2]!.toUpperCase()];
    else if (sym)
      [amountOff, currency] = [Number(sym[2]!.replace(",", ".")), SYMBOL[sym[1]!] ?? null];
    const f: Finding = {
      excerpt: s.slice(0, 300),
      code: goodCode,
      percentOff: pct ? Number(pct[1]) : null,
      amountOff,
      currency,
      bonusAmount: bonus ? bonus[1]! : null,
      bonusUnit: bonus ? bonus[2]!.toLowerCase() : null,
    };
    if (f.code || f.percentOff !== null || f.amountOff !== null || f.bonusAmount) out.push(f);
    if (out.length >= MAX_FINDINGS_PER_PAGE) break;
  }
  return out;
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A draft offer from a finding: only the values found; the owner completes and verifies it before publishing. */
export function draftFromFinding(
  f: Finding,
  source: { url: string; label: string | null; tool_id: string | null },
): OfferData {
  const types: OfferType[] = [];
  if (f.code) types.push("referral");
  if (f.percentOff !== null) types.push("percent");
  if (f.amountOff !== null) types.push("fixed");
  if (f.bonusAmount) types.push("bonus");
  const host = new URL(source.url).hostname.replace(/^www\./, "");
  return offerDataSchema.parse({
    title: `${source.label || host}: offer found`.slice(0, 120),
    description: null,
    bannerText: null,
    imageUrl: null,
    campaignType: null,
    types,
    code: f.code,
    percentOff: f.percentOff,
    maxDiscount: null,
    minPurchase: null,
    // an amount without a known currency is kept out (the currency would have to be guessed); the excerpt has it
    amountOff: f.currency ? f.amountOff : null,
    currency: f.currency && f.amountOff !== null ? f.currency : null,
    bonusAmount: f.bonusAmount,
    bonusUnit: f.bonusUnit,
    eligiblePlans: null,
    eligibility: null,
    instructions: null,
    url: null,
    ctaLabel: null,
    sourceUrl: source.url,
    startsAt: null,
    expiresAt: null,
    priority: 0,
    targets: source.tool_id ? [{ scope: "tool", id: source.tool_id }] : [],
  }) as OfferData;
}

type Fetch = typeof fetch;
type SourceRow = {
  id: string;
  url: string;
  label: string | null;
  tool_id: string | null;
  last_checked_at: string | null;
};
export type DiscoveryReport = {
  status: "ok" | "disabled" | "no_table";
  checked: number;
  found: number;
  created: number;
  repeated: number;
  skipped: string[];
};

const MAX_REDIRECTS = 3;

/** null when robots.txt of `url`'s origin lets our agent fetch it, else why not. */
async function robotsBlock(url: string, f: Fetch): Promise<string | null> {
  try {
    const r = await f(`${new URL(url).origin}/robots.txt`, {
      headers: { "user-agent": OFFERS_USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (r.status >= 500) return "robots.txt unavailable";
    if (r.ok && !robotsAllows((await r.text()).slice(0, 100_000), url, AGENTS))
      return "disallowed by robots.txt";
    return null;
  } catch {
    return "robots.txt unreachable";
  }
}

/** Fetches a source page. Redirects are followed by hand so every hop's robots.txt is checked BEFORE it is fetched. */
async function fetchPage(url: string, f: Fetch): Promise<{ text: string } | { skip: string }> {
  let res: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const block = await robotsBlock(url, f);
    if (block) return { skip: hop ? `${block} (redirect to ${url})` : block };
    try {
      res = await f(url, {
        headers: { "user-agent": OFFERS_USER_AGENT, accept: "text/html" },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return { skip: "unreachable" };
    }
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location) break;
    let next: string;
    try {
      next = new URL(location, url).toString();
    } catch {
      return { skip: "invalid redirect" };
    }
    if (!isSafeHttpUrl(next) || !next.startsWith("https://"))
      return { skip: `redirect to a non-https or unsafe URL (${next.slice(0, 100)})` };
    if (hop === MAX_REDIRECTS) return { skip: "too many redirects" };
    url = next;
  }
  if (!res) return { skip: "unreachable" };
  if ([401, 402, 403, 407, 429, 451].includes(res.status))
    return { skip: `access restricted (${res.status})` };
  if (!res.ok) return { skip: `HTTP ${res.status}` };
  if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? ""))
    return { skip: "not an HTML page" };
  return { text: pageText((await res.text()).slice(0, MAX_BYTES)) };
}

/**
 * One discovery pass. `trigger` "cron" honours the Admin on/off switch and RECHECK_HOURS; "manual" (Admin "Run now")
 * checks every enabled source once, whatever the switch says.
 */
export async function runDiscovery(opts: {
  db: AdminDb;
  fetch?: Fetch;
  now?: string;
  trigger: "cron" | "manual";
  maxSources?: number;
}): Promise<DiscoveryReport> {
  const { db, trigger } = opts;
  const f = opts.fetch ?? fetch;
  const now = opts.now ?? new Date().toISOString();
  const report: DiscoveryReport = {
    status: "ok",
    checked: 0,
    found: 0,
    created: 0,
    repeated: 0,
    skipped: [],
  };
  let sources: SourceRow[];
  try {
    if (trigger === "cron") {
      const s = await db
        .prepare("SELECT value FROM site_settings WHERE key = 'offer_discovery'")
        .first<{ value: string }>();
      if (!s || !(JSON.parse(s.value) as { enabled?: boolean }).enabled)
        return { ...report, status: "disabled" };
    }
    const due = new Date(Date.parse(now) - RECHECK_HOURS * 3600_000).toISOString();
    sources = (
      await db
        .prepare(
          `SELECT id, url, label, tool_id, last_checked_at FROM offer_sources WHERE enabled = 1
             AND (? = 'manual' OR last_checked_at IS NULL OR last_checked_at < ?) ORDER BY last_checked_at IS NOT NULL, last_checked_at LIMIT ?`,
        )
        .bind(trigger, due, Math.max(1, Math.min(opts.maxSources ?? 5, 20)))
        .all<SourceRow>()
    ).results;
  } catch (e) {
    if (/no such table:? (offer_sources|site_settings)/i.test(String(e)))
      return { ...report, status: "no_table" };
    throw e;
  }
  for (const src of sources) {
    report.checked++;
    const page = await fetchPage(src.url, f);
    let result: string;
    if ("skip" in page) {
      report.skipped.push(`${src.url}: ${page.skip}`);
      result = `skipped: ${page.skip}`;
    } else {
      const findings = extractFindings(page.text);
      report.found += findings.length;
      let created = 0;
      for (const finding of findings) {
        const fingerprint = await sha256(`${src.id}\n${finding.excerpt.toLowerCase()}`);
        // Claim the finding first: the UNIQUE fingerprint makes this single INSERT the one place that decides who saw it
        // first, so a cron run and a manual "Run now" at the same time can never both create a draft for it.
        const discoveryId = crypto.randomUUID();
        const claimed = await db
          .prepare(
            `INSERT INTO offer_discoveries (id, source_id, url, fingerprint, excerpt, extracted, offer_id, found_at, last_seen_at)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?) ON CONFLICT(fingerprint) DO NOTHING`,
          )
          .bind(
            discoveryId,
            src.id,
            src.url,
            fingerprint,
            finding.excerpt,
            JSON.stringify(finding),
            now,
            now,
          )
          .run();
        if ((claimed.meta?.changes ?? 0) === 0) {
          await db
            .prepare(
              "UPDATE offer_discoveries SET last_seen_at = ?, seen_count = seen_count + 1 WHERE fingerprint = ?",
            )
            .bind(now, fingerprint)
            .run();
          report.repeated++;
          continue;
        }
        const data = draftFromFinding(finding, src);
        // only a finding with a usable value becomes a draft offer; the record is kept either way
        if (!data.types.length) continue;
        const r = await createOffer(
          { db, actor: DISCOVERY_ACTOR, now },
          { kind: "offer", data },
          { origin: "discovered", status: "pending_review", discoveredAt: now },
        ).catch(() => null); // e.g. its tool was deleted since: keep the record without a draft
        if (!r) continue;
        await db
          .prepare("UPDATE offer_discoveries SET offer_id = ? WHERE id = ?")
          .bind(r.id, discoveryId)
          .run();
        created++;
      }
      report.created += created;
      result = `ok: ${findings.length} found, ${created} new`;
    }
    await db
      .prepare("UPDATE offer_sources SET last_checked_at = ?, last_result = ? WHERE id = ?")
      .bind(now, result.slice(0, 200), src.id)
      .run();
  }
  return report;
}

// ------------------------------------------------------------------ Admin: switch, sources, recent findings
const sourceUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => isSafeHttpUrl(v) && v.startsWith("https://"), "Must be an https:// URL");
export const discoverySettingSchema = z.object({ enabled: z.boolean() }).strict();
export const sourceCreateSchema = z
  .object({
    url: sourceUrl,
    tool_id: z.preprocess((v) => (v === "" ? null : v), z.string().max(80).nullable()).optional(),
    label: z
      .preprocess((v) => (v === "" ? null : v), z.string().trim().max(80).nullable())
      .optional(),
  })
  .strict();
export const sourceUpdateSchema = z
  .object({ enabled: z.boolean(), updated_at: z.string().min(10).max(40) })
  .strict();
export const sourceDeleteSchema = z.object({ updated_at: z.string().min(10).max(40) }).strict();

const settingStep = (c: Ctx, enabled: boolean): WriteStep => ({
  sql: "INSERT INTO site_settings (key, value, updated_at) VALUES ('offer_discovery', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  params: [JSON.stringify({ enabled }), c.now],
  expectChanges: 1,
});

export async function getDiscovery(db: AdminDb | null) {
  const d = need(db);
  return readSafe(async () => {
    try {
      const s = await d
        .prepare("SELECT value FROM site_settings WHERE key = 'offer_discovery'")
        .first<{ value: string }>();
      const sources = (
        await d
          .prepare(
            `SELECT s.*, t.slug AS tool_slug, t.name AS tool_name FROM offer_sources s
               LEFT JOIN tools t ON t.id = s.tool_id ORDER BY s.created_at`,
          )
          .all()
      ).results;
      const findings = (
        await d
          .prepare(
            `SELECT d.id, d.url, d.excerpt, d.extracted, d.offer_id, d.found_at, d.last_seen_at, d.seen_count,
                    o.status AS offer_status
               FROM offer_discoveries d LEFT JOIN offers o ON o.id = d.offer_id ORDER BY d.last_seen_at DESC LIMIT 50`,
          )
          .all()
      ).results;
      return {
        enabled: s ? !!(JSON.parse(s.value) as { enabled?: boolean }).enabled : false,
        sources,
        findings,
      };
    } catch (e) {
      if (noOffersTable(e) || /no such table:? offer_/i.test(String(e)))
        throw new HttpError(
          503,
          "offers_not_migrated",
          "This database has no offers tables yet (migration 0020).",
        );
      throw e;
    }
  });
}

export async function setDiscovery(c: Ctx, input: z.output<typeof discoverySettingSchema>) {
  await writeBatch(need(c.db), [
    settingStep(c, input.enabled),
    {
      sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, 'offer.discovery', 'offer_discovery', NULL, ?)",
      params: [c.now, c.actor, input.enabled ? "discovery turned on" : "discovery turned off"],
      expectChanges: 1,
    },
  ]);
  return { enabled: input.enabled };
}

const sourceAudit = (c: Ctx, action: string, sourceId: string, summary: string) =>
  auditStep(c.actor, action, "offer_source", sourceId, summary, c.now, {
    table: "offer_sources",
    key: "id",
    value: sourceId,
    stamp: "updated_at",
  });

export async function addSource(c: Ctx, input: z.output<typeof sourceCreateSchema>) {
  const d = need(c.db);
  if (input.tool_id) {
    const t = await readSafe(() =>
      d.prepare("SELECT 1 AS x FROM tools WHERE id = ?").bind(input.tool_id).first(),
    );
    if (!t)
      throw new HttpError(422, "validation_failed", "Please fix the highlighted fields.", {
        tool_id: "This tool does not exist",
      });
  }
  const sid = crypto.randomUUID();
  await writeBatch(d, [
    {
      sql: "INSERT INTO offer_sources (id, url, tool_id, label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      params: [sid, input.url, input.tool_id ?? null, input.label ?? null, c.now, c.now],
      expectChanges: 1,
    },
    sourceAudit(c, "offer_source.create", sid, input.url),
  ]);
  return { id: sid, updated_at: c.now };
}

export async function updateSource(
  c: Ctx,
  sourceId: string,
  input: z.output<typeof sourceUpdateSchema>,
) {
  await writeBatch(need(c.db), [
    {
      sql: "UPDATE offer_sources SET enabled = ?, updated_at = ? WHERE id = ? AND updated_at = ?",
      params: [input.enabled ? 1 : 0, c.now, sourceId, input.updated_at],
      expectChanges: 1,
    },
    sourceAudit(c, "offer_source.update", sourceId, input.enabled ? "enabled" : "disabled"),
  ]);
  return { id: sourceId, updated_at: c.now };
}

export async function deleteSource(
  c: Ctx,
  sourceId: string,
  input: z.output<typeof sourceDeleteSchema>,
) {
  await writeBatch(need(c.db), [
    {
      sql: "DELETE FROM offer_sources WHERE id = ? AND updated_at = ?",
      params: [sourceId, input.updated_at],
      expectChanges: 1,
    },
    {
      sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, 'offer_source.delete', 'offer_source', ?, 'deleted')",
      params: [c.now, c.actor, sourceId],
      expectChanges: 1,
    },
  ]);
  return { deleted: true };
}

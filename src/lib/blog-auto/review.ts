// SERVER ONLY. The owner's review of automated drafts: re-check, approve, reject, schedule, rename, and the scheduled
// publishing done by the cron tick. Nothing here publishes a draft that the owner has not approved, and an approval only
// holds for the exact text that passed all 13 gates (a content fingerprint stored with the quality result).
import { z } from "zod";
import {
  blogVersionStep,
  HttpError,
  writeBatch,
  type AdminDb,
  type WriteStep,
} from "@/lib/admin/db";
import { runChecks, type Quality } from "./checks";
import { gatherCheckInputs } from "./context";
import { fingerprint } from "./fingerprint";
import { createResearcher, type Source } from "./research";
import { AUTOMATION_ACTOR } from "./run";
import {
  canonicalFor,
  FAQ_HEADING,
  type Article,
  type Claim,
  type EditorReview,
  type Pick,
} from "./write";

export type ReviewCtx = { db: AdminDb; actor: string; now: string };
type PostRow = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  body_md: string;
  seo_title: string | null;
  seo_description: string | null;
  canonical_url: string | null;
  status: string;
  origin: string;
  review_state: string | null;
  category: string | null;
  main_keyword: string | null;
  search_intent: string | null;
  research: string | null;
  /** JSON text from D1, or already parsed (Admin getPost). */
  quality: unknown;
  scheduled_for: string | null;
  published_at: string | null;
  updated_at: string;
};

const audit = (
  actor: string,
  action: string,
  slug: string,
  summary: string,
  now: string,
): WriteStep => ({
  sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, ?, 'post', ?, ?)",
  params: [now, actor, action, slug, summary.slice(0, 200)],
  expectChanges: 1,
});
const topicState = (postId: string, state: string, now: string): WriteStep => ({
  sql: "UPDATE blog_topics SET state = ?, updated_at = ? WHERE post_id = ?",
  params: [state, now, postId],
  expectChanges: 1,
});

async function load(db: AdminDb, slug: string): Promise<PostRow> {
  const p = await db.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first<PostRow>();
  if (!p) throw new HttpError(404, "not_found", "Post not found.");
  if (p.origin !== "auto")
    throw new HttpError(409, "not_automated", "Only automated drafts have a review workflow.");
  return p;
}
const stale = (p: PostRow, updatedAt: string) => {
  if (p.updated_at !== updatedAt)
    throw new HttpError(
      409,
      "conflict",
      "This post was changed by someone else. Reload and try again.",
    );
};
const quality = (p: PostRow) =>
  (typeof p.quality === "string" ? JSON.parse(p.quality) : (p.quality ?? null)) as
    (Quality & { fingerprint?: string }) | null;

/** Why this automated draft may not be approved or published now, or null. */
export async function approvalProblem(p: PostRow): Promise<string | null> {
  const q = quality(p);
  if (!q) return "the quality checks have not run";
  if (!q.passed) return "not all 13 quality gates pass";
  if (q.fingerprint !== (await fingerprint(p)))
    return "the text changed since the quality checks ran; run the checks again";
  return null;
}

// ------------------------------------------------------------------------------------------- re-check
/** The parts of the stored article the gates need, rebuilt from the (possibly edited) Markdown. */
export function articleFromPost(p: PostRow, claims: Claim[]): Article {
  const md = p.body_md;
  const blocks = md.split(/\n(?=## )/);
  const intro = blocks[0]!.startsWith("## ") ? "" : blocks[0]!.trim();
  const sections = blocks.filter((b) => b.startsWith("## "));
  const faqAt = sections.findIndex((b) => b.startsWith(`## ${FAQ_HEADING}`));
  const body = faqAt >= 0 ? sections.slice(0, faqAt) : sections.slice(0, -1);
  const last = body[body.length - 1] ?? "";
  const conclusion = last.split("\n").slice(1).join("\n").trim();
  const faqs =
    faqAt >= 0
      ? sections[faqAt]!.split(/\n(?=### )/)
          .slice(1)
          .map((f) => ({
            question: f.split("\n")[0]!.replace(/^###\s+/, ""),
            answer: f.split("\n").slice(1).join("\n").trim(),
          }))
      : [];
  return {
    seo_title: p.seo_title ?? "",
    meta_description: p.seo_description ?? "",
    slug: p.slug,
    title: p.title,
    excerpt: p.excerpt ?? "",
    intro,
    sections: [],
    conclusion_heading: last.split("\n")[0]!.replace(/^##\s+/, ""),
    conclusion,
    faqs,
    tags: [],
    claims,
  };
}

/**
 * Runs the 13 gates again on the current text (after the owner's edits). The sources are the stored extracts (their
 * URLs are re-checked for reachability); the editor review is the one stored with the draft. Claims whose sentence the
 * owner removed no longer apply; a remaining claim must still be grounded.
 */
export async function recheck(
  ctx: ReviewCtx,
  slug: string,
  updatedAt: string,
  f: typeof fetch = (i, init) => fetch(i, init),
) {
  const p = await load(ctx.db, slug);
  stale(p, updatedAt);
  if (p.status !== "draft")
    throw new HttpError(409, "invalid_transition", "Only drafts can be re-checked.");
  const research = JSON.parse(p.research ?? "{}") as {
    topic?: Pick;
    claims?: Claim[];
    editor?: EditorReview | null;
  };
  const sources = (
    await ctx.db
      .prepare(
        "SELECT ref, url, title, publisher, fetched_at, http_status, text FROM blog_sources WHERE post_id = ? ORDER BY ref",
      )
      .bind(p.id)
      .all<Source>()
  ).results;
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const body = norm(p.body_md.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"));
  const claims = (research.claims ?? []).filter((c) =>
    body.includes(norm(c.sentence).slice(0, 60)),
  );
  const article = articleFromPost(p, claims);
  const pick: Pick = {
    ...(research.topic ?? ({} as Pick)),
    title: p.title,
    main_keyword: p.main_keyword ?? "",
    search_intent: (p.search_intent ?? "informational") as Pick["search_intent"],
    category: (p.category ?? "news-trends") as Pick["category"],
  };
  const budget = { used: 0 };
  const inputs = await gatherCheckInputs(ctx.db, createResearcher(f, budget), {
    runId: "",
    postId: p.id,
    md: p.body_md,
    slug: p.slug,
    sources,
    pick,
    now: new Date(ctx.now),
  });
  const q = runChecks({
    ...inputs,
    article,
    md: p.body_md,
    title: p.title,
    slug: p.slug,
    canonical: p.canonical_url ?? canonicalFor(p.slug),
    mainKeyword: p.main_keyword ?? "",
    searchIntent: p.search_intent ?? "",
    category: p.category ?? "",
    sources,
    editor: research.editor ?? null,
    now: ctx.now,
  });
  const stored = { ...q, fingerprint: await fingerprint(p) };
  await writeBatch(ctx.db, [
    {
      sql: "UPDATE blog_posts SET quality = ?, review_state = ?, updated_at = ? WHERE id = ? AND updated_at = ?",
      params: [
        JSON.stringify(stored),
        q.passed ? "pending_review" : "needs_research",
        ctx.now,
        p.id,
        p.updated_at,
      ],
      expectChanges: 1,
    },
    audit(
      ctx.actor,
      "post.recheck",
      p.slug,
      `Quality checks re-run: ${q.passed ? "all 13 pass" : "failed"} (score ${q.score})`,
      ctx.now,
    ),
  ]);
  return { quality: stored };
}

// ------------------------------------------------------------------------------------------- owner actions
export const reviewActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recheck"), updated_at: z.string().min(10).max(40) }).strict(),
  z.object({ action: z.literal("approve"), updated_at: z.string().min(10).max(40) }).strict(),
  z
    .object({
      action: z.literal("reject"),
      updated_at: z.string().min(10).max(40),
      reason: z.string().trim().min(3).max(300),
    })
    .strict(),
  z
    .object({
      action: z.literal("schedule"),
      updated_at: z.string().min(10).max(40),
      scheduled_for: z.string().datetime(),
    })
    .strict(),
  z.object({ action: z.literal("unschedule"), updated_at: z.string().min(10).max(40) }).strict(),
  z
    .object({
      action: z.literal("rename"),
      updated_at: z.string().min(10).max(40),
      slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lower-case letters, digits and hyphens")
        .max(60),
    })
    .strict(),
  z.object({ action: z.literal("regenerate"), updated_at: z.string().min(10).max(40) }).strict(),
]);
export type ReviewAction = z.infer<typeof reviewActionSchema>;

/** Every review action except recheck and regenerate (those need the network or Gemini; see the API). */
export async function applyReviewAction(ctx: ReviewCtx, slug: string, input: ReviewAction) {
  const p = await load(ctx.db, slug);
  stale(p, input.updated_at);
  const set = (sql: string, params: unknown[]): WriteStep => ({
    sql: `UPDATE blog_posts SET ${sql}, updated_at = ? WHERE id = ? AND updated_at = ?`,
    params: [...params, ctx.now, p.id, p.updated_at],
    expectChanges: 1,
  });
  const draftOnly = () => {
    if (p.status !== "draft")
      throw new HttpError(409, "invalid_transition", "Only drafts can be reviewed.");
  };
  switch (input.action) {
    case "approve": {
      draftOnly();
      const why = await approvalProblem(p);
      if (why) throw new HttpError(409, "not_approvable", `Cannot approve: ${why}.`);
      await writeBatch(ctx.db, [
        set("review_state = 'approved'", []),
        audit(ctx.actor, "post.approve", p.slug, `Approved "${p.title}"`, ctx.now),
      ]);
      break;
    }
    case "reject":
      draftOnly();
      await writeBatch(ctx.db, [
        set("status = 'archived', review_state = 'rejected', scheduled_for = NULL", []),
        topicState(p.id, "rejected", ctx.now),
        audit(ctx.actor, "post.reject", p.slug, `Rejected: ${input.reason}`, ctx.now),
        blogVersionStep(ctx.now),
      ]);
      break;
    case "schedule": {
      draftOnly();
      if (p.review_state !== "approved")
        throw new HttpError(409, "not_approved", "Approve the draft before scheduling it.");
      const at = new Date(input.scheduled_for).getTime();
      const now = new Date(ctx.now).getTime();
      if (at < now + 5 * 60_000 || at > now + 90 * 86_400_000)
        throw new HttpError(
          422,
          "invalid_schedule",
          "Choose a time between 5 minutes and 90 days from now.",
        );
      await writeBatch(ctx.db, [
        set("scheduled_for = ?", [new Date(at).toISOString()]),
        audit(
          ctx.actor,
          "post.schedule",
          p.slug,
          `Scheduled for ${new Date(at).toISOString()}`,
          ctx.now,
        ),
      ]);
      break;
    }
    case "unschedule":
      await writeBatch(ctx.db, [
        set("scheduled_for = NULL", []),
        audit(ctx.actor, "post.unschedule", p.slug, "Schedule removed", ctx.now),
      ]);
      break;
    case "rename": {
      draftOnly();
      if (p.published_at)
        throw new HttpError(409, "was_published", "A post that was ever published keeps its slug.");
      if (input.slug === p.slug) break;
      const taken = await ctx.db
        .prepare("SELECT 1 FROM blog_posts WHERE slug = ?")
        .bind(input.slug)
        .first();
      if (taken)
        throw new HttpError(409, "slug_taken", "That slug is already used by another post.", {
          slug: "Slug already in use",
        });
      // The new slug is part of the fingerprint: an approval (and the checks) must be redone.
      await writeBatch(ctx.db, [
        set(
          "slug = ?, canonical_url = ?, review_state = CASE WHEN review_state = 'approved' THEN 'pending_review' ELSE review_state END, scheduled_for = NULL",
          [input.slug, canonicalFor(input.slug)],
        ),
        audit(
          ctx.actor,
          "post.rename",
          input.slug,
          `Slug changed from ${p.slug} to ${input.slug}`,
          ctx.now,
        ),
      ]);
      return { slug: input.slug };
    }
    default:
      throw new HttpError(400, "invalid_action", "Use the dedicated endpoint for this action.");
  }
  return { slug: p.slug };
}

// ------------------------------------------------------------------------------------------- scheduled publishing
/** Publishes approved drafts whose scheduled time has come (called by the cron tick). Returns the slugs published. */
export async function publishDue(db: AdminDb, now = new Date().toISOString()): Promise<string[]> {
  const due = (
    await db
      .prepare(
        `SELECT * FROM blog_posts WHERE status = 'draft' AND origin = 'auto' AND review_state = 'approved'
           AND scheduled_for IS NOT NULL AND scheduled_for <= ? ORDER BY scheduled_for LIMIT 5`,
      )
      .bind(now)
      .all<PostRow>()
  ).results;
  const done: string[] = [];
  for (const p of due) {
    // Belt and braces: never publish text that is not the approved text.
    if (await approvalProblem(p)) continue;
    try {
      await writeBatch(db, [
        {
          sql: `UPDATE blog_posts SET status = 'published', published_at = COALESCE(published_at, ?), scheduled_for = NULL, updated_at = ?
                WHERE id = ? AND updated_at = ? AND status = 'draft' AND review_state = 'approved'`,
          params: [now, now, p.id, p.updated_at],
          expectChanges: 1,
        },
        topicState(p.id, "published", now),
        audit(AUTOMATION_ACTOR, "post.publish", p.slug, `Published as scheduled by the owner`, now),
        blogVersionStep(now),
      ]);
      done.push(p.slug);
    } catch (e) {
      console.error(
        "blog-auto: scheduled publish failed",
        p.slug,
        e instanceof Error ? e.message : e,
      );
    }
  }
  return done;
}

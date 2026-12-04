// SERVER ONLY. Admin-side operations of blog automation (status, settings, emergency stop / enable, run log).
// Routes, Access/CSRF checks and screens are added when this is integrated into src/lib/admin/api.ts; every write here
// is atomic with its audit row.
import { z } from "zod";
import { HttpError, writeBatch, type AdminDb } from "@/lib/admin/db";
import { quotaBlock } from "./run";
import { nextRun } from "./schedule";
import { loadSettings, settingsSchema, settingsUpsert, type Settings } from "./settings";

const audit = (actor: string, action: string, summary: string, now: string) => ({
  sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, ?, 'blog_automation', 'settings', ?)",
  params: [now, actor, action, summary.slice(0, 200)],
  expectChanges: 1,
});

/** Everything the Automation tab shows, in a handful of small indexed reads. */
export async function automationStatus(db: AdminDb, now = new Date()) {
  const s = await loadSettings(db);
  const one = async <T>(sql: string, ...p: unknown[]) =>
    (await db
      .prepare(sql)
      .bind(...p)
      .first<T>()) as T;
  const week = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const [last, active, drafts, failures] = await Promise.all([
    one<Record<string, unknown> | null>(
      "SELECT id, trigger, status, stage, topic, post_id, error, started_at, finished_at FROM blog_runs ORDER BY started_at DESC LIMIT 1",
    ),
    one<{ id: string; status: string } | null>(
      "SELECT id, status FROM blog_runs WHERE status IN ('running','queued') LIMIT 1",
    ),
    one<{ pending: number; research: number; published: number }>(
      `SELECT SUM(review_state = 'pending_review' AND status = 'draft') AS pending,
              SUM(review_state = 'needs_research' AND status = 'draft') AS research,
              SUM(status = 'published') AS published
         FROM blog_posts WHERE origin = 'auto'`,
    ),
    one<{ n: number }>(
      "SELECT COUNT(*) AS n FROM blog_runs WHERE status = 'failed' AND started_at >= ?",
      week,
    ),
  ]);
  const state = s.stopped ? "stopped" : s.enabled ? "on" : "off";
  return {
    settings: s,
    state,
    mode: s.mode,
    next_run: state === "on" ? (nextRun(now, s)?.toISOString() ?? null) : null,
    last_run: last ?? null,
    active_run: active ?? null,
    pending_review: Number(drafts?.pending ?? 0),
    needs_research: Number(drafts?.research ?? 0),
    published: Number(drafts?.published ?? 0),
    failures_7d: Number(failures?.n ?? 0),
    quota_block: await quotaBlock(db, now),
  };
}

/** Settings from the Admin form. `enabled` and `stopped` change only through enable()/emergencyStop(). */
export const settingsInput = settingsSchema.omit({ enabled: true, stopped: true }).strict();

export async function updateSettings(
  db: AdminDb,
  actor: string,
  input: unknown,
  now = new Date().toISOString(),
): Promise<Settings> {
  const r = settingsInput.safeParse(input);
  if (!r.success)
    throw new HttpError(
      422,
      "invalid",
      r.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; "),
    );
  const cur = await loadSettings(db);
  const next: Settings = { ...r.data, enabled: cur.enabled, stopped: cur.stopped };
  const up = settingsUpsert(next, now);
  await writeBatch(db, [
    { ...up, expectChanges: 1 },
    audit(actor, "blog_automation.update", "Updated automation settings", now),
  ]);
  return next;
}

export const stopSchema = z.object({ reason: z.string().trim().min(1).max(300) }).strict();

/** Emergency stop: automation OFF and every run (manual included) blocked; a running run is cancelled between stages. */
export async function emergencyStop(
  db: AdminDb,
  actor: string,
  input: unknown,
  now = new Date().toISOString(),
) {
  const { reason } = stopSchema.parse(input);
  const cur = await loadSettings(db);
  const next: Settings = { ...cur, enabled: false, stopped: { at: now, by: actor, reason } };
  await writeBatch(db, [
    { ...settingsUpsert(next, now), expectChanges: 1 },
    audit(actor, "blog_automation.stop", `Emergency stop: ${reason}`, now),
  ]);
  // A queued run would otherwise wait for the next tick to notice; a running one is cancelled at its next stage.
  await db
    .prepare(
      "UPDATE blog_runs SET status = 'cancelled', stage = 'done', finished_at = ? WHERE status = 'queued'",
    )
    .bind(now)
    .run();
  return next;
}

/** Turns automation on (clears an emergency stop). Mode stays approval-only. */
export async function enableAutomation(db: AdminDb, actor: string, now = new Date().toISOString()) {
  const cur = await loadSettings(db);
  const next: Settings = { ...cur, enabled: true, stopped: null };
  await writeBatch(db, [
    { ...settingsUpsert(next, now), expectChanges: 1 },
    audit(actor, "blog_automation.enable", "Automation enabled (approval required)", now),
  ]);
  return next;
}

/** Turns scheduled runs off without the emergency-stop block (manual "Generate now" still works). */
export async function disableAutomation(
  db: AdminDb,
  actor: string,
  now = new Date().toISOString(),
) {
  const cur = await loadSettings(db);
  const next: Settings = { ...cur, enabled: false };
  await writeBatch(db, [
    { ...settingsUpsert(next, now), expectChanges: 1 },
    audit(actor, "blog_automation.disable", "Automation disabled", now),
  ]);
  return next;
}

export async function listRuns(db: AdminDb, limit = 50) {
  return (
    await db
      .prepare(
        `SELECT id, slot_key, trigger, status, stage, started_at, finished_at, attempts, topic, post_id, model, gemini_calls,
                input_tokens, output_tokens, error FROM blog_runs ORDER BY started_at DESC LIMIT ?`,
      )
      .bind(Math.min(Math.max(limit, 1), 200))
      .all()
  ).results;
}

export async function getRun(db: AdminDb, id: string) {
  const r = await db
    .prepare("SELECT * FROM blog_runs WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  if (!r) throw new HttpError(404, "not_found", "Run not found.");
  return { ...r, state: JSON.parse(String(r["state"])), log: JSON.parse(String(r["log"])) };
}

/** Body of the POST actions that take no input (enable, disable, generate, test): an empty JSON object. */
export const emptySchema = z.object({}).strict();

// The Admin API (src/lib/admin/api.ts) uses blog automation only through this module.
export { runBlog } from "./run";
export { applyReviewAction, recheck, reviewActionSchema } from "./review";
export { geminiFromEnv, writerFromEnv } from "./cron";

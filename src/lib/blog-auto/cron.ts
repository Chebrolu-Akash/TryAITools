// The blog automation cron Worker entry (`tryaitools-blog-cron-preview`, wrangler.blog-cron.jsonc). Separate from the
// AI News cron Worker: own bundle, own schedule, own secret. To be bundled as .output/server/blog-cron.mjs at integration.
//
// Env: DB (D1), BLOG_GEMINI_API_KEY (secret, own free-tier Google project, no billing), optional BLOG_MODEL
// (gemini-*flash-lite* only), BLOG_CRON_ENABLED = "0" to pause without removing the trigger. The Admin switch
// (site_settings.blog_automation.enabled, OFF by default) is the normal on/off; the emergency stop blocks everything.
import type { AdminDb } from "@/lib/admin/db";
import { createGemini } from "./gemini";
import { publishDue } from "./review";
import { runBlog, type RunReport, type Trigger } from "./run";
import { loadSettings } from "./settings";

type Env = Record<string, unknown>;
type Ctx = { waitUntil(p: Promise<unknown>): void };

const isDb = (v: unknown): v is AdminDb =>
  !!v && typeof (v as AdminDb).prepare === "function" && typeof (v as AdminDb).batch === "function";

export function geminiFromEnv(env: Env, modelVar = "BLOG_MODEL", fallbackVar?: string) {
  const key = env["BLOG_GEMINI_API_KEY"];
  if (typeof key !== "string" || !key.trim()) return null;
  const model = env[modelVar];
  const fallback = fallbackVar ? env[fallbackVar] : undefined;
  return createGemini({
    apiKey: key.trim(),
    ...(typeof model === "string" ? { model } : {}),
    ...(typeof fallback === "string" ? { fallbackModel: fallback } : {}),
  });
}
/** The writer/editor client (BLOG_WRITE_MODEL, e.g. gemini-3.8-flash; BLOG_WRITE_FALLBACK_MODEL when it is overloaded). */
export const writerFromEnv = (env: Env) =>
  typeof env["BLOG_WRITE_MODEL"] === "string"
    ? geminiFromEnv(env, "BLOG_WRITE_MODEL", "BLOG_WRITE_FALLBACK_MODEL")
    : null;

export async function runBlogFromEnv(env: Env, trigger: Trigger): Promise<RunReport | null> {
  const db = env["DB"];
  if (!isDb(db)) {
    console.log("blog-auto: no DB binding, nothing to do");
    return null;
  }
  // Drafts the owner approved and scheduled (never anything else); the emergency stop also holds these.
  if (trigger === "cron" && !(await loadSettings(db)).stopped) {
    const published = await publishDue(db);
    if (published.length) console.log(`blog-auto: published as scheduled: ${published.join(", ")}`);
  }
  const report = await runBlog({
    db,
    trigger,
    gemini: geminiFromEnv(env),
    writer: writerFromEnv(env),
    oneStagePerInvocation: trigger === "cron",
  });
  // One compact line per tick (visible in `wrangler tail`); never logs the key or article text.
  console.log(
    `blog-auto: ${report.status} run=${report.runId ?? "-"}${report.reason ? ` (${report.reason.slice(0, 160)})` : ""}`,
  );
  return report;
}

export async function scheduled(_controller: unknown, env: Env, ctx: Ctx): Promise<void> {
  if (env["BLOG_CRON_ENABLED"] === "0") return;
  ctx.waitUntil(
    runBlogFromEnv(env, "cron").catch((e) =>
      console.error("blog-auto: scheduled run failed", e instanceof Error ? e.message : e),
    ),
  );
}

export default { scheduled };

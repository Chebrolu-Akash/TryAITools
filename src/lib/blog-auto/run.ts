// SERVER ONLY. One blog automation run: guard -> lock -> topic -> research -> write -> check -> save.
// Never publishes: a draft is saved as status 'draft' with review_state 'pending_review' (all 13 gates passed) or
// 'needs_research' (reasons in quality); the owner approves in Admin. Separate from AI News: own tables, own lock.
//
// Safety:
//   - one run per scheduled slot, ever (blog_runs.slot_key UNIQUE); one active run at a time (status running/queued);
//   - a run whose Worker died (no heartbeat for LOCK_MINUTES) or that stopped at a stage boundary (queued) is resumed
//     by the next tick, at most MAX_ATTEMPTS times, from its last completed stage (state is stored per stage);
//   - every stage first re-reads the settings: the Admin emergency stop cancels a run between stages;
//   - Gemini 429/key/model errors end the run (failed) and block new runs until the Pacific-time quota day ends;
//   - per run at most MAX_GEMINI_CALLS calls, per Pacific day at most DAILY_GEMINI_CALLS across all blog runs;
//   - each invocation stays under the Workers Free 50-subrequest limit by queueing the rest for the next tick.
import {
  blogVersionStep,
  HttpError,
  writeBatch,
  type AdminDb,
  type WriteStep,
} from "@/lib/admin/db";
import { checksInputs, gatherCheckInputs, reachability, stored } from "./context";
import { prose, runChecks, type Quality } from "./checks";
import { wordCount } from "@/lib/admin/similarity";
import { fingerprint } from "./fingerprint";
import type { Gemini, GeminiFailure } from "./gemini";
import { collect, createResearcher, insufficient, type Source } from "./research";
import { dueSlot, localParts, pacificDate } from "./schedule";
import { AUTHOR, loadSettings, type Settings } from "./settings";
import {
  duplicateReason,
  filterCandidates,
  gatherCandidates,
  loadCorpus,
  topicKey,
  type Candidate,
} from "./topics";
import {
  assemble,
  canonicalFor,
  pickTopic,
  reviewArticle,
  slugify,
  writeArticle,
  type Article,
  type EditorReview,
  type Pick,
} from "./write";

export const LOCK_MINUTES = 20;
export const MAX_ATTEMPTS = 3;
/** Topic, article and editor calls plus up to three retries of a transient failure. */
export const MAX_GEMINI_CALLS = 6;
/** Per Pacific day across all blog runs (free tier: 500 RPD on its own project); ~4 calls per draft. */
export const DAILY_GEMINI_CALLS = 30;
/** Below this many words the writer gets one revision request. */
export const REVISE_BELOW_WORDS = 1150;
/** Manual "Generate now" and "Run test" runs per local day (they still count toward the Gemini caps). */
export const MANUAL_PER_DAY = 5;
/** Outbound fetches allowed per invocation (Workers Free: 50 subrequests incl. D1 queries). */
export const FETCH_BUDGET = 28;
const STAGE_FETCHES: Record<Stage, number> = {
  topic: 1,
  research: 12,
  write: 1,
  check: 11,
  gates: 0,
  save: 0,
  done: 0,
};
export const AUTOMATION_ACTOR = "automation@blog";

export type Trigger = "cron" | "manual" | "test" | "regenerate";
export type Stage = "topic" | "research" | "write" | "check" | "gates" | "save" | "done";
export type RunStatus =
  | "running"
  | "queued"
  | "draft_created"
  | "needs_research"
  | "tested"
  | "skipped"
  | "failed"
  | "cancelled";
type LogLine = { at: string; stage: Stage; level: "info" | "warn" | "error"; msg: string };
type State = {
  candidate?: Candidate;
  pick?: Pick;
  excluded?: { id: string; title: string; reason: string }[];
  sources?: Source[];
  sourceFailures?: { url: string; reason: string }[];
  article?: Article;
  slug?: string;
  md?: string;
  editor?: EditorReview | null;
  quality?: Quality;
  /** Regenerate: the draft whose content this run replaces (same topic and slug). */
  replacePostId?: string;
  /** url -> reachable, measured in the check stage, used by the gates stage. */
  reachable?: Record<string, boolean>;
  /** Research: how many of the candidate's URLs have been tried so far. */
  researchNext?: number;
};
type Run = {
  id: string;
  trigger: Trigger;
  stage: Stage;
  attempts: number;
  gemini_calls: number;
  input_tokens: number;
  output_tokens: number;
  topic: string | null;
  topic_key: string | null;
  state: State;
  log: LogLine[];
};

export type RunDeps = {
  db: AdminDb;
  trigger: Trigger;
  /** null when BLOG_GEMINI_API_KEY is not set: the run fails at its first model call. */
  gemini: Gemini | null;
  /** Writer and editor client (Flash, BLOG_WRITE_MODEL); the main client is used when absent. */
  writer?: Gemini | null;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Outbound fetches allowed in this invocation (default FETCH_BUDGET). */
  fetchBudget?: number;
  /** With trigger 'regenerate': the automated draft to rewrite (same topic, sources re-fetched). */
  regeneratePostId?: string;
  /** Cron: do one stage per invocation (each gets its own 10 ms CPU on Workers Free); the next tick continues. */
  oneStagePerInvocation?: boolean;
};
export type RunReport = {
  runId: string | null;
  status: RunStatus | "skipped";
  reason?: string;
  postId?: string;
};

const iso = (d: Date) => d.toISOString();
const ago = (now: Date, minutes: number) => iso(new Date(now.getTime() - minutes * 60_000));
const rowsOf = async <T>(db: AdminDb, sql: string, ...p: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...p)
      .all<T>()
  ).results;

// ------------------------------------------------------------------------------------------------ guards
/** Why no new run may start now (quota day, daily call cap), or null. */
export async function quotaBlock(db: AdminDb, now: Date): Promise<string | null> {
  const recent = await rowsOf<{
    started_at: string;
    finished_at: string | null;
    error: string | null;
    gemini_calls: number;
  }>(
    db,
    "SELECT started_at, finished_at, error, gemini_calls FROM blog_runs WHERE started_at >= ? ORDER BY started_at DESC",
    ago(now, 2 * 24 * 60),
  );
  const today = pacificDate(now);
  const hit = recent.find(
    (r) =>
      r.error?.startsWith("quota") &&
      pacificDate(new Date(r.finished_at ?? r.started_at)) === today,
  );
  if (hit)
    return "Gemini free-tier quota was reached today; new runs wait until midnight Pacific time";
  const calls = recent
    .filter((r) => pacificDate(new Date(r.started_at)) === today)
    .reduce((n, r) => n + r.gemini_calls, 0);
  if (calls >= DAILY_GEMINI_CALLS)
    return `daily Gemini call cap reached (${calls}/${DAILY_GEMINI_CALLS})`;
  return null;
}

async function capBlock(
  db: AdminDb,
  now: Date,
  s: Settings,
  trigger: Trigger,
): Promise<string | null> {
  const rows = await rowsOf<{ trigger: Trigger; status: string; started_at: string }>(
    db,
    "SELECT trigger, status, started_at FROM blog_runs WHERE started_at >= ?",
    ago(now, 8 * 24 * 60),
  );
  const today = localParts(now, s.timezone).date;
  const local = (r: { started_at: string }) => localParts(new Date(r.started_at), s.timezone).date;
  if (trigger !== "cron") {
    const n = rows.filter((r) => r.trigger === trigger && local(r) === today).length;
    return n >= MANUAL_PER_DAY ? `at most ${MANUAL_PER_DAY} ${trigger} runs per day` : null;
  }
  const made = rows.filter(
    (r) => r.trigger !== "test" && ["draft_created", "needs_research"].includes(r.status),
  );
  if (made.filter((r) => local(r) === today).length >= s.max_per_day)
    return `daily limit reached (${s.max_per_day})`;
  const weekAgo = ago(now, 7 * 24 * 60);
  if (made.filter((r) => r.started_at >= weekAgo).length >= s.max_per_week)
    return `weekly limit reached (${s.max_per_week})`;
  return null;
}

// ------------------------------------------------------------------------------------------------ persistence
type RunRow = Omit<Run, "state" | "log"> & {
  error: string | null;
  status: string;
  heartbeat_at: string;
  state: string;
  log: string;
};
function load(row: RunRow): Run {
  return {
    id: row.id,
    trigger: row.trigger,
    stage: row.stage,
    attempts: Number(row.attempts),
    gemini_calls: Number(row.gemini_calls),
    input_tokens: Number(row.input_tokens),
    output_tokens: Number(row.output_tokens),
    topic: row.topic ?? null,
    topic_key: row.topic_key ?? null,
    state: JSON.parse(row.state || "{}") as State,
    log: JSON.parse(row.log || "[]") as LogLine[],
  };
}
const saveStep = (
  r: Run,
  now: Date,
  status: RunStatus,
  extra: { error?: string | null; postId?: string; finished?: boolean } = {},
): WriteStep => ({
  sql: `UPDATE blog_runs SET status = ?, stage = ?, heartbeat_at = ?, finished_at = ?, attempts = ?, topic = ?, topic_key = ?,
          post_id = COALESCE(?, post_id), gemini_calls = ?, input_tokens = ?, output_tokens = ?, error = ?, state = ?, log = ?
        WHERE id = ?`,
  params: [
    status,
    r.stage,
    iso(now),
    extra.finished ? iso(now) : null,
    r.attempts,
    r.topic,
    r.topic_key,
    extra.postId ?? null,
    r.gemini_calls,
    r.input_tokens,
    r.output_tokens,
    extra.error ?? null,
    JSON.stringify(r.state),
    JSON.stringify(r.log.slice(-60)),
    r.id,
  ],
  expectChanges: 1,
});

// ------------------------------------------------------------------------------------------------ entry point
export async function runBlog(deps: RunDeps): Promise<RunReport> {
  const { db, trigger } = deps;
  const now = deps.now ?? (() => new Date());
  const start = now();
  const settings = await loadSettings(db);
  if (settings.stopped)
    return { runId: null, status: "skipped", reason: "automation is stopped (emergency stop)" };
  if (trigger === "cron" && !settings.enabled)
    return { runId: null, status: "skipped", reason: "automation is off" };

  // 1. Continue unfinished work first (queued at a stage boundary, or a run whose Worker died).
  const pending = await db
    .prepare(
      `SELECT * FROM blog_runs WHERE status = 'queued' OR (status = 'running' AND heartbeat_at < ?)
        ORDER BY started_at LIMIT 1`,
    )
    .bind(ago(start, LOCK_MINUTES))
    .first<RunRow>();
  if (pending) {
    const run = load(pending);
    // A planned pause between stages (queued, no error) is not an attempt; a crash or an error is.
    const retry = pending.status === "running" || !!pending.error;
    if (retry && run.attempts >= MAX_ATTEMPTS) {
      run.log.push({
        at: iso(start),
        stage: run.stage,
        level: "error",
        msg: `gave up after ${MAX_ATTEMPTS} attempts`,
      });
      await writeBatch(db, [
        saveStep(run, start, "failed", {
          error: `gave up after ${MAX_ATTEMPTS} attempts`,
          finished: true,
        }),
      ]);
      return { runId: run.id, status: "failed", reason: `gave up after ${MAX_ATTEMPTS} attempts` };
    }
    // Compare-and-set on the row we read, so two ticks can never both resume it.
    const claimed = await db
      .prepare(
        "UPDATE blog_runs SET status = 'running', heartbeat_at = ?, attempts = attempts + ? WHERE id = ? AND status = ? AND heartbeat_at = ?",
      )
      .bind(iso(start), retry ? 1 : 0, run.id, pending.status, pending.heartbeat_at)
      .run();
    if ((claimed.meta?.changes ?? 0) !== 1)
      return { runId: null, status: "skipped", reason: "another tick claimed the pending run" };
    if (retry) run.attempts++;
    run.log.push({
      at: iso(start),
      stage: run.stage,
      level: "info",
      msg: retry ? `resumed (attempt ${run.attempts})` : `continued at stage ${run.stage}`,
    });
    return advance(deps, run, now);
  }

  // 2. Start a new run.
  const active = await db
    .prepare("SELECT id FROM blog_runs WHERE status IN ('running','queued') LIMIT 1")
    .first<{ id: string }>();
  if (active) return { runId: null, status: "skipped", reason: "another run is in progress" };
  const quota = await quotaBlock(db, start);
  if (quota) return { runId: null, status: "skipped", reason: quota };
  let slot: string;
  if (trigger === "cron") {
    const due = dueSlot(start, settings);
    if (!due) return { runId: null, status: "skipped", reason: "no slot due" };
    slot = due.key;
  } else slot = `${trigger}:${crypto.randomUUID()}`;
  const cap = await capBlock(db, start, settings, trigger);
  if (cap) return { runId: null, status: "skipped", reason: cap };
  let preset: { state: State; stage: Stage; topic: string; topicKey: string | null } | null = null;
  if (trigger === "regenerate") {
    const p = await db
      .prepare(
        "SELECT id, research, topic_key FROM blog_posts WHERE id = ? AND origin = 'auto' AND status = 'draft'",
      )
      .bind(deps.regeneratePostId ?? "")
      .first<{ id: string; research: string | null; topic_key: string | null }>();
    const r = p?.research
      ? (JSON.parse(p.research) as { topic?: Pick; candidate?: Candidate })
      : null;
    if (!p || !r?.topic || !r.candidate?.urls?.length)
      return {
        runId: null,
        status: "skipped",
        reason: "only automated drafts with stored research can be regenerated",
      };
    const slug = await db
      .prepare("SELECT slug FROM blog_posts WHERE id = ?")
      .bind(p.id)
      .first<{ slug: string }>();
    preset = {
      state: { pick: r.topic, candidate: r.candidate, replacePostId: p.id, slug: slug!.slug },
      stage: "research",
      topic: r.topic.title,
      topicKey: p.topic_key,
    };
  }

  const id = crypto.randomUUID();
  const ins = await db
    .prepare(
      `INSERT OR IGNORE INTO blog_runs (id, slot_key, trigger, status, stage, started_at, heartbeat_at, model)
       SELECT ?, ?, ?, 'running', ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM blog_runs WHERE status IN ('running','queued'))`,
    )
    .bind(
      id,
      slot,
      trigger,
      preset?.stage ?? "topic",
      iso(start),
      iso(start),
      deps.gemini?.model ?? null,
    )
    .run();
  if ((ins.meta?.changes ?? 0) !== 1)
    return {
      runId: null,
      status: "skipped",
      reason: "this slot already ran, or another run started at the same moment",
    };
  const run: Run = {
    id,
    trigger,
    stage: preset?.stage ?? "topic",
    attempts: 1,
    gemini_calls: 0,
    input_tokens: 0,
    output_tokens: 0,
    topic: preset?.topic ?? null,
    topic_key: preset?.topicKey ?? null,
    state: preset?.state ?? {},
    log: [
      { at: iso(start), stage: "topic", level: "info", msg: `started (${trigger}, slot ${slot})` },
    ],
  };
  return advance(deps, run, now);
}

// ------------------------------------------------------------------------------------------------ stages
class Stop extends Error {
  constructor(
    readonly status: RunStatus,
    readonly reason: string,
  ) {
    super(reason);
  }
}

async function advance(deps: RunDeps, run: Run, now: () => Date): Promise<RunReport> {
  const { db } = deps;
  const budget = { used: 0 };
  const researcher = createResearcher(deps.fetch ?? ((i, init) => fetch(i, init)), budget);
  const note = (level: LogLine["level"], msg: string) =>
    run.log.push({ at: iso(now()), stage: run.stage, level, msg: msg.slice(0, 300) });
  const geminiFail = (f: GeminiFailure): never => {
    if (f.kind === "quota" || f.kind === "limit" || f.kind === "config")
      throw new Stop("failed", `${f.kind}: ${f.message}`);
    if (f.kind === "refusal") throw new Stop("failed", `model refused: ${f.message}`);
    throw new Error(`${f.kind}: ${f.message}`); // transient / invalid answer: retried by a later tick
  };
  // The topic pick uses the main client (Flash-Lite); writing and the editor review use `writer` (Flash) when set.
  const model = (use: "pick" | "write" = "pick") => {
    const g = use === "write" ? (deps.writer ?? deps.gemini) : deps.gemini;
    if (!g) throw new Stop("failed", "config: BLOG_GEMINI_API_KEY is not set for this environment");
    if (run.gemini_calls >= MAX_GEMINI_CALLS)
      throw new Stop("failed", `limit: per-run Gemini call cap reached (${MAX_GEMINI_CALLS})`);
    return g;
  };
  const counted = async <T>(f: () => Promise<T>, use: "pick" | "write" = "pick") => {
    const g = model(use);
    budget.used++; // a Gemini call is a subrequest too
    const before = g.calls;
    const inT = g.usage.inputTokens;
    const outT = g.usage.outputTokens;
    try {
      return await f();
    } finally {
      run.gemini_calls += g.calls - before;
      run.input_tokens += g.usage.inputTokens - inT;
      run.output_tokens += g.usage.outputTokens - outT;
    }
  };

  try {
    while (run.stage !== "done") {
      const s = await loadSettings(db);
      if (s.stopped) throw new Stop("cancelled", "emergency stop");
      if (budget.used + STAGE_FETCHES[run.stage] > (deps.fetchBudget ?? FETCH_BUDGET)) {
        note("info", "subrequest budget for this invocation used; continuing on the next tick");
        await writeBatch(db, [saveStep(run, now(), "queued")]);
        return { runId: run.id, status: "queued" };
      }
      const t = now();
      const st = run.state;

      if (run.stage === "topic") {
        const corpus = await loadCorpus(db, t, run.id);
        const { kept, excluded } = filterCandidates(await gatherCandidates(db, t, s), corpus);
        st.excluded = excluded.slice(0, 30);
        note(
          "info",
          `${kept.length} candidate(s), ${excluded.length} excluded as duplicates or without sources`,
        );
        if (!kept.length)
          throw new Stop(
            "skipped",
            "no suitable topic: every candidate duplicates existing content or has no sources",
          );
        const r = await counted(() => pickTopic(model(), kept));
        if (!r.ok) geminiFail(r);
        else if (!r.data)
          throw new Stop("skipped", "no candidate supports a genuinely useful article");
        else {
          const dup = duplicateReason(r.data.title, r.data.main_keyword, corpus);
          run.topic = r.data.title;
          run.topic_key = topicKey(r.data.main_keyword);
          // Recorded before the duplicate check, so a rejected candidate is not offered again next time.
          st.candidate = kept.find((c) => c.id === r.data!.choice)!;
          if (dup) throw new Stop("skipped", `picked topic rejected: ${dup}`);
          st.pick = r.data;
          note("info", `topic: ${r.data.title} [${r.data.category}]`);
          run.stage = "research";
        }
      } else if (run.stage === "research") {
        // At most 6 pages; in cron mode 3 per invocation (extracting text from 200 KB pages costs CPU).
        const all = st.candidate!.urls.slice(0, 6);
        const from = st.researchNext ?? 0;
        const batch = all.slice(from, from + (deps.oneStagePerInvocation ? 3 : 6));
        const { sources, failures } = await collect(researcher, batch, iso(t), st.sources ?? []);
        st.sources = sources;
        st.sourceFailures = [...(st.sourceFailures ?? []), ...failures];
        st.researchNext = from + batch.length;
        for (const f of failures) note("warn", `source skipped: ${f.url} (${f.reason})`);
        // More pages left: stay in this stage (cron mode pauses here; otherwise the loop continues).
        if (st.researchNext >= all.length) {
          const why = insufficient(sources, st.candidate!.kind, all[0]);
          if (why) throw new Stop("skipped", `insufficient sources: ${why}`);
          note(
            "info",
            `${sources.length} sources from ${new Set(sources.map((x) => x.publisher)).size} publisher(s)`,
          );
          run.stage = "write";
        }
      } else if (run.stage === "write") {
        const ctx = await checksInputs(db, st.candidate!);
        const r = await counted(
          () => writeArticle(model("write"), st.pick!, st.sources!, ctx.links, ctx.avoidHeadings),
          "write",
        );
        if (!r.ok) geminiFail(r);
        else {
          st.article = r.data;
          // One revision when the draft is clearly short (target 1,200-1,600 words). The gates judge the result either way.
          const words = wordCount(prose(assemble(r.data, st.sources!)));
          if (words < REVISE_BELOW_WORDS) {
            note("info", `draft has ${words} words; asking for one revision`);
            const v = await counted(
              () =>
                writeArticle(model("write"), st.pick!, st.sources!, ctx.links, ctx.avoidHeadings, {
                  previous: r.data,
                  feedback: `Your draft has ${words} words. Rewrite it to 1,250-1,550 words by adding specific, sourced substance (comparisons, trade-offs, practical steps, who each option suits). Keep every rule: every fact needs a claim with a verbatim quote; no filler, no repetition; plain English.`,
                }),
              "write",
            );
            if (!v.ok && v.stop) geminiFail(v);
            if (v.ok) st.article = v.data;
            else note("warn", `revision unavailable (${v.message}); keeping the first draft`);
          }
          // Sources no claim relies on are dropped from the draft (not a reason to fail it); at least 3 must remain.
          const cited = new Set(st.article.claims.map((c) => c.source.trim()));
          const unused = st.sources!.filter((s) => !cited.has(s.ref));
          if (unused.length) {
            st.sources = st.sources!.filter((s) => cited.has(s.ref));
            note(
              "info",
              `dropped ${unused.length} source(s) no claim uses: ${unused.map((s) => s.ref).join(", ")}`,
            );
          }
          // A regenerated draft keeps its slug; a new one gets a free slug.
          if (!st.replacePostId) {
            let slug = slugify(r.data.slug || st.pick!.title) || slugify(st.pick!.title);
            for (
              let n = 2;
              await db.prepare("SELECT 1 FROM blog_posts WHERE slug = ?").bind(slug).first();
              n++
            )
              slug = `${slug.replace(/-\d+$/, "").slice(0, 56)}-${n}`;
            st.slug = slug;
          }
          st.md = assemble(st.article, st.sources!);
          note("info", `article written: ${st.article.title}`);
          run.stage = "check";
        }
      } else if (run.stage === "check") {
        const a = st.article!;
        const r = await counted(
          () =>
            reviewArticle(
              model("write"),
              st.md!,
              { title: a.title, category: st.pick!.category },
              a.claims,
              st.sources!,
            ),
          "write",
        );
        if (!r.ok && r.stop) geminiFail(r);
        if (!r.ok) note("warn", `editor review unavailable: ${r.message}`);
        st.editor = r.ok ? r.data : null;
        // Network part of the checks here; the CPU-heavy gates run in their own stage (own 10 ms on Workers Free).
        st.reachable = await reachability(researcher, st.md!, st.sources!);
        run.stage = "gates";
      } else if (run.stage === "gates") {
        const a = st.article!;
        const inputs = await gatherCheckInputs(db, stored(st.reachable ?? {}), {
          runId: run.id,
          postId: st.replacePostId ?? null,
          md: st.md!,
          slug: st.slug!,
          sources: st.sources!,
          pick: st.pick!,
          now: t,
        });
        st.quality = runChecks({
          ...inputs,
          article: a,
          md: st.md!,
          title: a.title,
          slug: st.slug!,
          canonical: canonicalFor(st.slug!),
          mainKeyword: st.pick!.main_keyword,
          searchIntent: st.pick!.search_intent,
          category: st.pick!.category,
          sources: st.sources!,
          editor: st.editor ?? null,
          now: iso(t),
        });
        const failed = st.quality.gates.filter((g) => !g.pass).map((g) => g.label);
        note(
          failed.length ? "warn" : "info",
          failed.length ? `gates failed: ${failed.join(", ")}` : "all 13 gates passed",
        );
        run.stage = "save";
      } else if (run.stage === "save") {
        return await save(db, run, t);
      }
      if (deps.oneStagePerInvocation && run.stage !== "save") {
        note("info", `paused before ${run.stage}; the next tick continues`);
        await writeBatch(db, [saveStep(run, now(), "queued")]);
        return { runId: run.id, status: "queued" };
      }
      await writeBatch(db, [saveStep(run, now(), "running")]);
    }
    return { runId: run.id, status: "failed", reason: "run ended without a result" };
  } catch (e) {
    const t = now();
    if (e instanceof Stop) {
      note(e.status === "failed" ? "error" : "info", e.reason);
      await writeBatch(db, [
        saveStep({ ...run, stage: "done" }, t, e.status, {
          error: e.status === "failed" ? e.reason : null,
          finished: true,
        }),
      ]);
      return { runId: run.id, status: e.status, reason: e.reason };
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error("blog-auto: stage failed", run.id, run.stage, msg);
    note("error", `stage failed: ${msg}`);
    // Retry on a later tick from the same stage, up to MAX_ATTEMPTS; then give up.
    const status: RunStatus = run.attempts >= MAX_ATTEMPTS ? "failed" : "queued";
    await writeBatch(db, [
      saveStep(status === "failed" ? { ...run, stage: "done" } : run, t, status, {
        error: msg.slice(0, 300),
        finished: status === "failed",
      }),
    ]);
    return { runId: run.id, status, reason: msg };
  }
}

async function save(db: AdminDb, run: Run, t: Date): Promise<RunReport> {
  const st = run.state;
  const q = st.quality!;
  const a = st.article!;
  const p = st.pick!;
  const now = iso(t);
  if (run.trigger === "test") {
    run.log.push({
      at: now,
      stage: "save",
      level: "info",
      msg: "test run: nothing saved to the blog",
    });
    await writeBatch(db, [saveStep({ ...run, stage: "done" }, t, "tested", { finished: true })]);
    return { runId: run.id, status: "tested" };
  }
  const postId = crypto.randomUUID();
  const reviewState = q.passed ? "pending_review" : "needs_research";
  const research = {
    topic: p,
    // Full candidate (with its research URLs), so the draft can be regenerated later.
    candidate: st.candidate!,
    excluded: st.excluded ?? [],
    source_failures: st.sourceFailures ?? [],
    claims: a.claims,
    faqs: a.faqs,
    editor: st.editor ?? null,
  };
  const tags = JSON.stringify(
    [...new Set(a.tags.map((x) => x.toLowerCase().trim()).filter(Boolean))].slice(0, 6),
  );
  const versionStep = blogVersionStep(now);
  // The stored values, exactly; the quality result is bound to them (see review.ts approvalProblem).
  const fields = {
    slug: st.slug!,
    title: a.title.trim().slice(0, 160),
    excerpt: a.excerpt.trim().slice(0, 300),
    body_md: st.md!,
    seo_title: a.seo_title.trim().slice(0, 70),
    seo_description: a.meta_description.trim().slice(0, 170),
    category: p.category,
    main_keyword: p.main_keyword,
    search_intent: p.search_intent,
  };
  const qualityJson = JSON.stringify({ ...q, fingerprint: await fingerprint(fields) });
  const sourceSteps = (postId: string): WriteStep[] =>
    st.sources!.map((s) => ({
      sql: "INSERT INTO blog_sources (id, post_id, ref, url, title, publisher, fetched_at, http_status, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      params: [
        crypto.randomUUID(),
        postId,
        s.ref,
        s.url,
        s.title,
        s.publisher,
        s.fetched_at,
        s.http_status,
        s.text,
      ],
      expectChanges: 1,
    }));
  const status: RunStatus = q.passed ? "draft_created" : "needs_research";

  if (st.replacePostId) {
    // Regenerate: rewrite the same draft (only while it is still an unpublished draft).
    const id = st.replacePostId;
    const old = await db
      .prepare("SELECT COUNT(*) AS n FROM blog_sources WHERE post_id = ?")
      .bind(id)
      .first<{ n: number }>();
    run.stage = "done";
    run.log.push({
      at: now,
      stage: "save",
      level: "info",
      msg: `draft rewritten: /blog/${st.slug} (${reviewState}, score ${q.score})`,
    });
    await writeBatch(db, [
      {
        sql: `UPDATE blog_posts SET title = ?, excerpt = ?, body_md = ?, tags = ?, seo_title = ?, seo_description = ?,
                review_state = ?, research = ?, quality = ?, run_id = ?, scheduled_for = NULL, updated_at = ?
              WHERE id = ? AND status = 'draft' AND origin = 'auto'`,
        params: [
          fields.title,
          fields.excerpt,
          st.md,
          tags,
          fields.seo_title,
          fields.seo_description,
          reviewState,
          JSON.stringify(research),
          qualityJson,
          run.id,
          now,
          id,
        ],
        expectChanges: 1,
      },
      {
        sql: "DELETE FROM blog_sources WHERE post_id = ?",
        params: [id],
        expectChanges: Number(old?.n ?? 0),
      },
      ...sourceSteps(id),
      {
        sql: `INSERT INTO blog_topics (topic_key, title, main_keyword, state, post_id, run_id, first_seen_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(topic_key) DO UPDATE SET state = excluded.state, run_id = excluded.run_id, updated_at = excluded.updated_at`,
        params: [
          run.topic_key,
          p.title,
          p.main_keyword,
          q.passed ? "generated" : "needs_research",
          id,
          run.id,
          now,
          now,
        ],
        expectChanges: 1,
      },
      versionStep,
      {
        sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, 'post.regenerate', 'post', ?, ?)",
        params: [
          now,
          AUTOMATION_ACTOR,
          st.slug,
          `Draft regenerated (${reviewState}, score ${q.score})`,
        ],
        expectChanges: 1,
      },
      saveStep(run, t, status, { postId: id, finished: true }),
    ]);
    return { runId: run.id, status, postId: id };
  }

  const steps: WriteStep[] = [
    {
      sql: `INSERT INTO blog_posts (id, slug, title, excerpt, body_md, author_name, tags, seo_title, seo_description, canonical_url,
              status, category, origin, review_state, main_keyword, search_intent, topic_key, research, quality, run_id,
              created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, 'auto', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        postId,
        st.slug,
        fields.title,
        fields.excerpt,
        st.md,
        AUTHOR,
        tags,
        fields.seo_title,
        fields.seo_description,
        canonicalFor(st.slug!),
        p.category,
        reviewState,
        p.main_keyword,
        p.search_intent,
        run.topic_key,
        JSON.stringify(research),
        qualityJson,
        run.id,
        now,
        now,
      ],
      expectChanges: 1,
    },
    ...sourceSteps(postId),
    {
      // PRIMARY KEY on topic_key: a topic that was ever generated can never produce a second post.
      sql: "INSERT INTO blog_topics (topic_key, title, main_keyword, state, post_id, run_id, first_seen_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      params: [
        run.topic_key,
        p.title,
        p.main_keyword,
        q.passed ? "generated" : "needs_research",
        postId,
        run.id,
        now,
        now,
      ],
      expectChanges: 1,
    },
    versionStep,
    {
      sql: "INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (?, ?, 'post.auto_generate', 'post', ?, ?)",
      params: [
        now,
        AUTOMATION_ACTOR,
        st.slug,
        `Draft generated (${reviewState}, score ${q.score})`.slice(0, 200),
      ],
      expectChanges: 1,
    },
  ];
  run.stage = "done";
  run.log.push({
    at: now,
    stage: "save",
    level: "info",
    msg: `draft saved: /blog/${st.slug} (${reviewState}, score ${q.score})`,
  });
  try {
    await writeBatch(db, [...steps, saveStep(run, t, status, { postId, finished: true })]);
  } catch (e) {
    if (e instanceof HttpError && e.code === "duplicate") {
      run.log.push({
        at: now,
        stage: "save",
        level: "warn",
        msg: "duplicate topic or slug at save; nothing saved",
      });
      await writeBatch(db, [saveStep(run, t, "skipped", { error: null, finished: true })]);
      return {
        runId: run.id,
        status: "skipped",
        reason: "duplicate topic: a post for this topic already exists",
      };
    }
    throw e;
  }
  return { runId: run.id, status, postId };
}

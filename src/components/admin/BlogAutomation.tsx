// Admin > Blog > Automation (settings, status, emergency stop, Generate now / Run test, runs) and the review panel shown
// on an automated draft (quality gates, sources and claims, approve / reject / schedule / regenerate / rename).
// Nothing here publishes on its own: Approve & publish is an explicit owner action, and the server refuses it unless all
// 13 gates passed on exactly the current text.
import { useState } from "react";
import { api } from "./client";
import {
  Banner,
  btnDanger,
  btnGhost,
  btnPrimary,
  card,
  ConfirmDialog,
  errorMessage,
  Field,
  fmtDate,
  inputCls,
  LoadingBlock,
  useAsync,
  useToast,
} from "./ui";
import type { PostRecord } from "./types";

type Settings = {
  enabled: boolean;
  mode: "approval";
  days: number[];
  times: string[];
  timezone: string;
  max_per_day: number;
  max_per_week: number;
  topic_queue: { title: string; urls: string[] }[];
  stopped: { at: string; by: string; reason: string } | null;
};
type Status = {
  settings: Settings;
  state: "on" | "off" | "stopped";
  next_run: string | null;
  last_run: Record<string, unknown> | null;
  active_run: { id: string; status: string } | null;
  pending_review: number;
  needs_research: number;
  published: number;
  failures_7d: number;
  quota_block: string | null;
};
type RunRow = {
  id: string;
  trigger: string;
  status: string;
  stage: string;
  started_at: string;
  finished_at: string | null;
  topic: string | null;
  gemini_calls: number;
  error: string | null;
};
type Report = { runId: string | null; status: string; reason?: string };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATE_TONE = {
  on: "bg-green-600/15 text-green-700 dark:text-green-300",
  off: "bg-muted text-muted-foreground",
  stopped: "bg-destructive/15 text-destructive",
};
const at = (iso: unknown, tz?: string) =>
  typeof iso === "string" && iso
    ? new Date(iso).toLocaleString("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        ...(tz ? { timeZone: tz } : {}),
      })
    : "—";
const reportText = (r: Report) =>
  `${r.status.replace(/_/g, " ")}${r.reason ? `: ${r.reason}` : ""}`;

// ------------------------------------------------------------------------------------------------ Automation tab
export function BlogAutomationPanel() {
  const status = useAsync(() => api.get<Status>("blog-automation"), []);
  const runs = useAsync(() => api.get<{ runs: RunRow[] }>("blog-automation/runs"), []);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "success" | "error" | "info"; text: string } | null>(
    null,
  );
  const [stopOpen, setStopOpen] = useState(false);
  const [reason, setReason] = useState("");
  const reload = () => {
    status.reload();
    runs.reload();
  };
  const act = async (key: string, path: string, body: unknown = {}) => {
    setBusy(key);
    setBanner(null);
    try {
      const r = await api.post<{ report?: Report }>(path, body);
      if (r.report) setBanner({ kind: "info", text: `Run ${reportText(r.report)}` });
      else toast.success("Done. The database confirmed the change.");
    } catch (e) {
      setBanner({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(null);
      reload();
    }
  };
  const s = status.data;
  if (status.error)
    return (
      <Banner kind="error">
        {errorMessage(status.error)} If migration 0019_blog_automation.sql is not applied to this
        database yet, apply it first.
      </Banner>
    );
  if (!s) return <LoadingBlock label="Loading automation status…" />;
  return (
    <div className="space-y-4">
      {banner && (
        <Banner kind={banner.kind} onClose={() => setBanner(null)}>
          {banner.text}
        </Banner>
      )}
      <section className={card} aria-labelledby="ba-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 id="ba-h" className="text-lg font-extrabold">
              Blog automation
            </h3>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATE_TONE[s.state]}`}>
              {s.state === "on"
                ? "ON – approval required"
                : s.state === "stopped"
                  ? "STOPPED"
                  : "OFF"}
            </span>
          </div>
          <button
            type="button"
            className={`${btnDanger} text-base`}
            disabled={!!busy || s.state === "stopped"}
            onClick={() => setStopOpen(true)}
          >
            Emergency stop
          </button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Researches and writes drafts on the schedule below. Every draft waits for your approval;
          nothing is published automatically.
        </p>
        {s.settings.stopped && (
          <p className="mt-2 text-sm font-semibold text-destructive">
            Stopped {at(s.settings.stopped.at)} by {s.settings.stopped.by}:{" "}
            {s.settings.stopped.reason}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {s.state !== "on" ? (
            <button
              type="button"
              className={btnPrimary}
              disabled={!!busy}
              onClick={() => act("enable", "blog-automation/enable")}
            >
              {s.state === "stopped" ? "Clear stop and enable" : "Enable"}
            </button>
          ) : (
            <button
              type="button"
              className={btnGhost}
              disabled={!!busy}
              onClick={() => act("disable", "blog-automation/disable")}
            >
              Disable
            </button>
          )}
          <button
            type="button"
            className={btnGhost}
            disabled={!!busy || s.state === "stopped"}
            onClick={() => act("generate", "blog-automation/generate")}
          >
            {busy === "generate" ? "Generating… (up to a few minutes)" : "Generate now"}
          </button>
          <button
            type="button"
            className={btnGhost}
            disabled={!!busy || s.state === "stopped"}
            onClick={() => act("test", "blog-automation/test")}
          >
            {busy === "test" ? "Testing…" : "Run test (saves no draft)"}
          </button>
        </div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          {[
            [
              "Next run",
              s.next_run ? `${at(s.next_run, s.settings.timezone)} (${s.settings.timezone})` : "—",
            ],
            [
              "Last run",
              s.last_run
                ? `${at(s.last_run["started_at"])} · ${String(s.last_run["status"]).replace(/_/g, " ")}`
                : "—",
            ],
            ["Active run", s.active_run ? `${s.active_run.status}` : "none"],
            ["Drafts pending review", s.pending_review],
            ["Needs research", s.needs_research],
            ["Published (automated)", s.published],
            ["Failures (7 days)", s.failures_7d],
            ["Gemini quota", s.quota_block ?? "OK"],
          ].map(([k, v]) => (
            <div key={String(k)} className="rounded-2xl border border-primary/10 p-3">
              <dt className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                {k}
              </dt>
              <dd className="mt-1 font-semibold">{String(v)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <SettingsForm settings={s.settings} onSaved={reload} />
      <RunsTable runs={runs.data?.runs ?? null} error={runs.error} />

      <ConfirmDialog
        open={stopOpen}
        title="Stop blog automation now?"
        description={
          <div className="space-y-2">
            <p>
              Scheduled and manual runs are blocked until you enable it again. A running draft is
              cancelled at its next step.
            </p>
            <label className="block text-sm font-semibold">
              Reason
              <input
                className={`${inputCls} mt-1`}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </div>
        }
        confirmLabel="Stop automation"
        destructive
        busy={busy === "stop"}
        onConfirm={async () => {
          await act("stop", "blog-automation/stop", {
            reason: reason.trim() || "Stopped from Admin",
          });
          setStopOpen(false);
        }}
        onCancel={() => setStopOpen(false)}
      />
    </div>
  );
}

function SettingsForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [f, setF] = useState({
    days: settings.days,
    times: settings.times.join(", "),
    timezone: settings.timezone,
    max_per_day: settings.max_per_day,
    max_per_week: settings.max_per_week,
    queue: settings.topic_queue.map((q) => [q.title, ...q.urls].join(" | ")).join("\n"),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api.put("blog-automation/settings", {
        mode: "approval",
        days: f.days,
        times: f.times.split(/[,\s]+/).filter(Boolean),
        timezone: f.timezone.trim(),
        max_per_day: Number(f.max_per_day),
        max_per_week: Number(f.max_per_week),
        topic_queue: f.queue
          .split("\n")
          .map((l) => l.split("|").map((x) => x.trim()))
          .filter((p) => p[0])
          .map(([title, ...urls]) => ({ title, urls: urls.filter(Boolean) })),
      });
      toast.success("Automation settings saved.");
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className={`${card} grid gap-4 sm:grid-cols-2`} aria-labelledby="bs-h">
      <h3 id="bs-h" className="text-lg font-extrabold sm:col-span-2">
        Schedule and limits
      </h3>
      {error && (
        <div className="sm:col-span-2">
          <Banner kind="error">{error}</Banner>
        </div>
      )}
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-semibold">Days</legend>
        <div className="mt-1 flex flex-wrap gap-3">
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                checked={f.days.includes(i + 1)}
                onChange={(e) =>
                  setF({
                    ...f,
                    days: e.target.checked
                      ? [...f.days, i + 1].sort()
                      : f.days.filter((x) => x !== i + 1),
                  })
                }
              />
              {d}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Times (HH:00 or HH:30, comma-separated)">
        <input
          className={inputCls}
          value={f.times}
          onChange={(e) => setF({ ...f, times: e.target.value })}
        />
      </Field>
      <Field label="Time zone (IANA name)">
        <input
          className={inputCls}
          value={f.timezone}
          onChange={(e) => setF({ ...f, timezone: e.target.value })}
        />
      </Field>
      <Field label="Max drafts per day">
        <select
          className={inputCls}
          value={f.max_per_day}
          onChange={(e) => setF({ ...f, max_per_day: Number(e.target.value) })}
        >
          {[1, 2].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </Field>
      <Field label="Max drafts per week">
        <select
          className={inputCls}
          value={f.max_per_week}
          onChange={(e) => setF({ ...f, max_per_week: Number(e.target.value) })}
        >
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </Field>
      <Field label="Mode">
        <select className={inputCls} value="approval" disabled aria-describedby="mode-hint">
          <option value="approval">Approval required</option>
          <option value="auto">Fully automatic (not available)</option>
        </select>
      </Field>
      <p id="mode-hint" className="self-end text-xs text-muted-foreground">
        Fully automatic publishing is disabled during the rollout.
      </p>
      <div className="sm:col-span-2">
        <Field
          label="Topic queue (optional)"
          hint="One per line: Title | https://source-1 | https://source-2"
        >
          <textarea
            className={inputCls}
            rows={3}
            value={f.queue}
            onChange={(e) => setF({ ...f, queue: e.target.value })}
          />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={saving || f.days.length === 0}
          onClick={save}
        >
          {saving ? "Saving…" : "Save settings"}
        </button>
      </div>
    </section>
  );
}

function RunsTable({ runs, error }: { runs: RunRow[] | null; error: unknown }) {
  const [open, setOpen] = useState<string | null>(null);
  const detail = useAsync(
    () =>
      open
        ? api.get<{ run: { log: { at: string; stage: string; level: string; msg: string }[] } }>(
            `blog-automation/runs/${open}`,
          )
        : Promise.resolve(null),
    [open],
  );
  if (error) return <Banner kind="error">{errorMessage(error)}</Banner>;
  if (!runs) return <LoadingBlock label="Loading runs…" />;
  return (
    <section className={card} aria-labelledby="br-h">
      <h3 id="br-h" className="text-lg font-extrabold">
        Runs
      </h3>
      {runs.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No runs yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Automation runs</caption>
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3">
                  Started
                </th>
                <th scope="col" className="py-2 pr-3">
                  Trigger
                </th>
                <th scope="col" className="py-2 pr-3">
                  Status
                </th>
                <th scope="col" className="py-2 pr-3">
                  Topic
                </th>
                <th scope="col" className="py-2 pr-3">
                  Gemini calls
                </th>
                <th scope="col" className="py-2">
                  <span className="sr-only">Log</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-primary/10">
              {runs.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="py-2 pr-3 text-xs">{fmtDate(r.started_at)}</td>
                  <td className="py-2 pr-3">{r.trigger}</td>
                  <td className="py-2 pr-3">
                    <span className="font-semibold">{r.status.replace(/_/g, " ")}</span>
                    {r.error && <div className="text-xs text-destructive">{r.error}</div>}
                  </td>
                  <td className="py-2 pr-3">{r.topic ?? "—"}</td>
                  <td className="py-2 pr-3">{r.gemini_calls}</td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      className={btnGhost}
                      aria-expanded={open === r.id}
                      onClick={() => setOpen(open === r.id ? null : r.id)}
                    >
                      {open === r.id ? "Hide log" : "Log"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {open && (
            <ol className="mt-3 space-y-1 rounded-2xl border border-primary/10 bg-background p-3 font-mono text-xs">
              {(detail.data?.run.log ?? []).map((l, i) => (
                <li
                  key={i}
                  className={
                    l.level === "error"
                      ? "text-destructive"
                      : l.level === "warn"
                        ? "text-amber-700 dark:text-amber-300"
                        : ""
                  }
                >
                  {fmtDate(l.at)} [{l.stage}] {l.msg}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------------ draft review panel
type Gate = { id: string; label: string; pass: boolean; details: string[] };
type SourceRow = { ref: string; url: string; title: string; publisher: string; fetched_at: string };
type Claim = { sentence: string; kind: string; source: string; quote: string };
const REVIEW_LABEL: Record<string, string> = {
  pending_review: "Pending review",
  needs_research: "Needs research",
  approved: "Approved",
  rejected: "Rejected",
};

export function AutoReviewPanel({
  post,
  dirty,
  onChange,
}: {
  post: PostRecord;
  dirty: boolean;
  onChange: (post: PostRecord) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [when, setWhen] = useState("");
  const [slug, setSlug] = useState(post.slug);
  const [dialog, setDialog] = useState<"reject" | "regenerate" | "publish" | null>(null);
  const [reason, setReason] = useState("");
  const q = post["quality"] as {
    passed: boolean;
    score: number;
    gates: Gate[];
    checked_at: string;
  } | null;
  const research = (post["research"] ?? {}) as {
    claims?: Claim[];
    topic?: { angle?: string; original_value?: string };
  };
  const sources = (post["sources"] ?? []) as SourceRow[];
  const state = String(post["review_state"] ?? "");
  const draft = post.status === "draft";
  const review = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setError(null);
    try {
      const r = await api.post<{ post: PostRecord; report?: Report }>(
        `blog/${encodeURIComponent(post.slug)}/review`,
        {
          updated_at: post.updated_at,
          ...body,
        },
      );
      onChange(r.post);
      toast.success(
        r.report
          ? `Regenerate: ${reportText(r.report)}`
          : "Done. The database confirmed the change.",
      );
      return r.post;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setBusy(null);
    }
  };
  async function approveAndPublish() {
    const approved = await review("publish", { action: "approve" });
    if (!approved) return;
    setBusy("publish");
    try {
      const r = await api.post<{ post: PostRecord }>(
        `blog/${encodeURIComponent(approved.slug)}/action`,
        {
          action: "publish",
          updated_at: approved.updated_at,
        },
      );
      onChange(r.post);
      toast.success("Approved and published.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
      setDialog(null);
    }
  }
  const off = !!busy || dirty;
  return (
    <section className={card} aria-labelledby="ar-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="ar-h" className="text-lg font-extrabold">
          Automated draft review
        </h3>
        <span className="text-sm font-semibold">
          {REVIEW_LABEL[state] ?? state} · score {q?.score ?? "—"}/100
          {post["scheduled_for"] ? ` · scheduled ${at(post["scheduled_for"])}` : ""}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Written by the TryAITools Editorial Team automation. Read every claim against its source
        before approving.
        {dirty && " Save your edits, then re-run the checks."}
      </p>
      {error && (
        <div className="mt-2">
          <Banner kind="error" onClose={() => setError(null)}>
            {error}
          </Banner>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={btnGhost}
          disabled={off || !draft}
          onClick={() => review("recheck", { action: "recheck" })}
        >
          {busy === "recheck" ? "Checking…" : "Re-run checks"}
        </button>
        <button
          type="button"
          className={btnPrimary}
          disabled={off || !draft || !q?.passed || state === "approved"}
          onClick={() => review("approve", { action: "approve" })}
        >
          Approve
        </button>
        <button
          type="button"
          className={btnPrimary}
          disabled={off || !draft || !q?.passed}
          onClick={() => setDialog("publish")}
        >
          Approve &amp; publish
        </button>
        <button
          type="button"
          className={btnGhost}
          disabled={off || !draft}
          onClick={() => setDialog("regenerate")}
        >
          Regenerate
        </button>
        <button
          type="button"
          className={btnDanger}
          disabled={off || !draft}
          onClick={() => setDialog("reject")}
        >
          Reject
        </button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Schedule publication (approved drafts)">
          <div className="flex gap-2">
            <input
              type="datetime-local"
              className={inputCls}
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
            <button
              type="button"
              className={btnGhost}
              disabled={off || state !== "approved" || !when}
              onClick={() =>
                review("schedule", {
                  action: "schedule",
                  scheduled_for: new Date(when).toISOString(),
                })
              }
            >
              Schedule
            </button>
            {post["scheduled_for"] ? (
              <button
                type="button"
                className={btnGhost}
                disabled={off}
                onClick={() => review("unschedule", { action: "unschedule" })}
              >
                Unschedule
              </button>
            ) : null}
          </div>
        </Field>
        <Field label="Slug (before first publication)">
          <div className="flex gap-2">
            <input
              className={inputCls}
              maxLength={60}
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
            <button
              type="button"
              className={btnGhost}
              disabled={off || !draft || !!post.published_at || slug === post.slug}
              onClick={() => review("rename", { action: "rename", slug: slug.trim() })}
            >
              Change slug
            </button>
          </div>
        </Field>
      </div>

      {q && (
        <div className="mt-4">
          <h4 className="text-sm font-extrabold">
            Quality gates ({q.gates.filter((g) => g.pass).length}/13 pass) · checked{" "}
            {fmtDate(q.checked_at)}
          </h4>
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {q.gates.map((g) => (
              <li key={g.id} className="rounded-xl border border-primary/10 p-2">
                <span
                  className={g.pass ? "text-green-700 dark:text-green-300" : "text-destructive"}
                  aria-hidden="true"
                >
                  {g.pass ? "✓" : "✗"}
                </span>{" "}
                <span className="font-semibold">{g.label}</span>
                <span className="sr-only">{g.pass ? " passed" : " failed"}</span>
                {!g.pass && (
                  <ul className="ml-5 list-disc text-xs text-muted-foreground">
                    {g.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {research.topic?.original_value && (
        <p className="mt-3 text-sm">
          <span className="font-semibold">What this adds:</span> {research.topic.original_value}
        </p>
      )}
      <div className="mt-4">
        <h4 className="text-sm font-extrabold">Sources and claims</h4>
        <ol className="mt-2 space-y-2 text-sm">
          {sources.map((s) => (
            <li key={s.ref} className="rounded-xl border border-primary/10 p-2">
              <span className="font-mono text-xs">{s.ref}</span>{" "}
              <a
                className="font-semibold text-primary underline"
                href={s.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                {s.title}
              </a>{" "}
              <span className="text-xs text-muted-foreground">
                {s.publisher} · fetched {fmtDate(s.fetched_at)}
              </span>
              <ul className="ml-5 mt-1 list-disc text-xs">
                {(research.claims ?? [])
                  .filter((c) => c.source === s.ref)
                  .map((c, i) => (
                    <li key={i}>
                      {c.sentence} <span className="text-muted-foreground">— “{c.quote}”</span>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>

      <ConfirmDialog
        open={dialog === "reject"}
        title="Reject this draft?"
        description={
          <label className="block text-sm font-semibold">
            Reason (kept in the audit log; the topic will not be generated again)
            <input
              className={`${inputCls} mt-1`}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        }
        confirmLabel="Reject"
        destructive
        busy={busy === "reject"}
        onConfirm={async () => {
          if (reason.trim().length < 3) return setError("Give a reason of at least 3 characters.");
          await review("reject", { action: "reject", reason: reason.trim() });
          setDialog(null);
        }}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === "regenerate"}
        title="Regenerate this draft?"
        description="The sources are fetched again and the article is rewritten from them (about 3 Gemini calls). Your edits to this draft are replaced."
        confirmLabel="Regenerate"
        busy={busy === "regenerate"}
        onConfirm={async () => {
          await review("regenerate", { action: "regenerate" });
          setDialog(null);
        }}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === "publish"}
        title="Approve and publish now?"
        description="The draft is approved and appears on the public Blog page right away (live until the next site build)."
        confirmLabel="Approve & publish"
        busy={busy === "publish"}
        onConfirm={approveAndPublish}
        onCancel={() => setDialog(null)}
      />
    </section>
  );
}

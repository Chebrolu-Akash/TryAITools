// Admin > Offers: referral codes, promotional offers and campaign banners (server: src/lib/offers/admin.ts).
//   OffersList      the dashboard: status tabs, search, filters (in the URL, list-state.ts), quick actions, discovery
//   OfferEditor     one offer: Save draft (never public), Preview, Publish / Unpublish / Disable / Approve / Delete
//   ToolOffersPanel the "Referral & Offers" section of the tool editor: this tool's offers, edited in place
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Pencil, Plus, Search } from "lucide-react";
import { ToolOffers } from "@/components/site/ToolOffers";
import {
  CAMPAIGN_TYPE_LABELS,
  CAMPAIGN_TYPES,
  formatUtc,
  OFFER_TYPE_LABELS,
  OFFER_TYPES,
  type DisplayStatus,
  type OfferData,
  type OfferTarget,
  type OfferType,
  type PublicOffer,
} from "@/lib/offers/model";
import { AdminApiError, api, qs } from "./client";
import type { Nav } from "./AdminApp";
import { useListScroll, useListState, useSearchText } from "./list-state";
import {
  Banner,
  btnDanger,
  btnGhost,
  btnPrimary,
  card,
  ConfirmDialog,
  EmptyState,
  errorMessage,
  Field,
  fmtDate,
  inputCls,
  LoadingBlock,
  PageHeader,
  useAsync,
  useDirtyGuard,
  useToast,
  useUnsavedWarning,
} from "./ui";

type Reach = { all: boolean; count: number; tools: { slug: string; name: string }[] };
type OfferItem = {
  id: string;
  kind: "offer" | "campaign";
  title: string;
  status: string;
  display_status: DisplayStatus;
  origin: "manual" | "discovered";
  source_url: string | null;
  discovered_at: string | null;
  published_at: string | null;
  updated_at: string;
  updated_by: string;
  unpublished_changes: boolean;
  data: OfferData | null;
  published: OfferData | null;
  shown_on: Reach | null;
};
type OfferDetail = OfferItem & {
  preview: PublicOffer | null;
  reach: Reach | null;
  publish_problems: Record<string, string>;
  history: { at: string; actor_email: string; action: string; summary: string }[];
};
type ListResponse = {
  items: OfferItem[];
  total: number;
  page: number;
  pages: number;
  counts: Record<string, number>;
};

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  scheduled: "Scheduled",
  draft: "Draft",
  pending_review: "Pending review",
  expired: "Expired",
  disabled: "Disabled",
  discovered: "Discovered",
};
const STATUS_TONE: Record<string, string> = {
  active: "bg-green-600/15 text-green-700 dark:text-green-300",
  scheduled: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  pending_review: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  expired: "bg-muted text-muted-foreground line-through",
  disabled: "bg-destructive/10 text-destructive",
  draft: "bg-muted text-muted-foreground",
};
export const OfferStatusBadge = ({ status }: { status: string }) => (
  <span
    className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_TONE[status] ?? STATUS_TONE["draft"]}`}
  >
    {STATUS_LABEL[status] ?? status}
  </span>
);

const reachText = (r: Reach | null) =>
  !r
    ? "—"
    : r.all
      ? `All tools (${r.count})`
      : r.count === 0
        ? "No public tool"
        : `${r.tools
            .slice(0, 3)
            .map((t) => t.name)
            .join(", ")}${r.count > 3 ? ` +${r.count - 3} more` : ""}`;

// ------------------------------------------------------------------ actions shared by the list and the editor
type Action = "publish" | "unpublish" | "disable" | "enable" | "approve";
const ACTION_COPY: Record<
  Action,
  { label: string; title: string; text: string; danger?: boolean }
> = {
  publish: {
    label: "Publish",
    title: "Publish this offer?",
    text: "The saved version goes on the targeted tool pages (from its start date, if it has one). Unsaved edits are not included.",
  },
  unpublish: {
    label: "Unpublish",
    title: "Unpublish this offer?",
    text: "It is removed from every tool page and kept as a draft.",
  },
  disable: {
    label: "Disable",
    title: "Disable this offer?",
    text: "It is removed from every tool page and cannot be published until it is enabled again.",
    danger: true,
  },
  enable: {
    label: "Enable",
    title: "Enable this offer?",
    text: "It becomes a draft again. Nothing is published.",
  },
  approve: {
    label: "Approve",
    title: "Approve this discovered offer?",
    text: "It becomes a draft you can complete and publish. Check every value against the source page first.",
  },
};
const actionsFor = (o: Pick<OfferItem, "status">): Action[] =>
  o.status === "published"
    ? ["publish", "unpublish", "disable"]
    : o.status === "disabled"
      ? ["enable"]
      : o.status === "pending_review"
        ? ["approve", "publish", "disable"]
        : ["publish", "disable"];

function useOfferAction(onDone: () => void) {
  const toast = useToast();
  const [pending, setPending] = useState<{ id: string; updated_at: string; action: Action } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`offers/${pending.id}/action`, {
        action: pending.action,
        updated_at: pending.updated_at,
      });
      toast.success(`${ACTION_COPY[pending.action].label}: done`);
      setPending(null);
      onDone();
    } catch (e) {
      setError(e);
      setPending(null);
    } finally {
      setBusy(false);
    }
  };
  const dialog = pending && (
    <ConfirmDialog
      open
      title={ACTION_COPY[pending.action].title}
      description={ACTION_COPY[pending.action].text}
      confirmLabel={ACTION_COPY[pending.action].label}
      destructive={!!ACTION_COPY[pending.action].danger}
      busy={busy}
      onConfirm={run}
      onCancel={() => setPending(null)}
    />
  );
  return { ask: setPending, dialog, error, clearError: () => setError(null) };
}

const fieldErrorsOf = (e: unknown): Record<string, string> =>
  e instanceof AdminApiError && e.fields ? e.fields : {};

// ------------------------------------------------------------------ dashboard
const TABS = [
  "",
  "active",
  "scheduled",
  "draft",
  "pending_review",
  "expired",
  "disabled",
  "discovered",
];

export function OffersList({ nav }: { nav: Nav }) {
  const { get, set, params } = useListState();
  const [text, setText] = useSearchText();
  const key = JSON.stringify(params);
  const list = useAsync(
    () =>
      api.get<ListResponse>(
        `offers${qs({ q: get("q"), status: get("status"), type: get("type"), vendor: get("vendor"), tool: get("tool"), page: get("page") })}`,
      ),
    [key],
  );
  useListScroll("offers", !!list.data);
  const act = useOfferAction(list.reload);
  const data = list.data;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Referral & Offers"
        description="Referral codes, discounts, bonus credits and campaign banners on tool pages. Nothing appears until you publish it."
        actions={
          <button
            type="button"
            className={btnPrimary}
            onClick={() => nav({ view: "offers", new: "1" })}
          >
            <Plus className="h-4 w-4" /> New offer
          </button>
        }
      />
      <nav aria-label="Offer status" className="flex flex-wrap gap-1.5">
        {TABS.map((s) => (
          <button
            key={s || "all"}
            type="button"
            aria-pressed={get("status") === s}
            onClick={() => set({ status: s })}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
              get("status") === s
                ? "bg-primary text-primary-foreground"
                : "bg-accent/60 text-foreground hover:bg-accent"
            }`}
          >
            {s ? STATUS_LABEL[s] : "All"}
            {s && data ? ` (${data.counts[s] ?? 0})` : ""}
          </button>
        ))}
      </nav>
      <div className={`${card} grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
        <label className="relative block sm:col-span-2 lg:col-span-1">
          <span className="sr-only">Search offers</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
          />
          <input
            type="search"
            className={`${inputCls} pl-9`}
            placeholder="Search title or code"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="sr-only">Offer type</span>
          <select
            className={inputCls}
            value={get("type")}
            onChange={(e) => set({ type: e.target.value })}
          >
            <option value="">All types</option>
            {OFFER_TYPES.map((t) => (
              <option key={t} value={t}>
                {OFFER_TYPE_LABELS[t]}
              </option>
            ))}
            <option value="campaign">Campaign banners</option>
          </select>
        </label>
        <FilterText label="Vendor domain" placeholder="Vendor, e.g. example.com" k="vendor" />
        <FilterText label="Tool slug" placeholder="Tool slug" k="tool" />
      </div>
      {act.error ? (
        <Banner kind="error" onClose={act.clearError}>
          {errorMessage(act.error)}
          {Object.values(fieldErrorsOf(act.error)).length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {Object.values(fieldErrorsOf(act.error)).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </Banner>
      ) : null}
      {list.error ? (
        <Banner kind="error">{errorMessage(list.error)}</Banner>
      ) : !data ? (
        <LoadingBlock label="Loading offers" />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No offers here"
          text="Add a referral code, discount or campaign banner. Tools without offers look exactly as before."
        />
      ) : (
        <div className={`${card} overflow-x-auto p-0 sm:p-0`}>
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="border-b border-primary/10 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Offer</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Shown on now</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.id} className="border-b border-primary/5 align-top last:border-0">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="text-left font-bold hover:text-primary"
                      onClick={() => nav({ view: "offers", slug: o.id })}
                    >
                      {o.title}
                    </button>
                    <div className="mt-1 flex flex-wrap gap-1 text-xs text-muted-foreground">
                      <span>{o.kind === "campaign" ? "Campaign" : "Offer"}</span>
                      {o.data?.types.map((t) => (
                        <span key={t}>· {OFFER_TYPE_LABELS[t]}</span>
                      ))}
                      {o.data?.code && <code className="rounded bg-muted px-1">{o.data.code}</code>}
                      {o.origin === "discovered" && <span>· discovered</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <OfferStatusBadge status={o.display_status} />
                    {o.unpublished_changes && (
                      <div className="mt-1 text-xs text-amber-700">Unpublished edits</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">{reachText(o.shown_on)}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {fmtDate(o.updated_at)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        className={btnGhost}
                        onClick={() => nav({ view: "offers", slug: o.id })}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      {actionsFor(o).map((a) => (
                        <button
                          key={a}
                          type="button"
                          className={a === "disable" ? btnDanger : btnGhost}
                          onClick={() => act.ask({ id: o.id, updated_at: o.updated_at, action: a })}
                        >
                          {ACTION_COPY[a].label}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.pages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <button
                type="button"
                className={btnGhost}
                disabled={data.page <= 1}
                onClick={() => set({ page: String(data.page - 1) })}
              >
                Previous
              </button>
              <span>
                Page {data.page} of {data.pages} · {data.total} offers
              </span>
              <button
                type="button"
                className={btnGhost}
                disabled={data.page >= data.pages}
                onClick={() => set({ page: String(data.page + 1) })}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
      {act.dialog}
      <DiscoveryPanel />
    </div>
  );
}

function FilterText({
  label,
  placeholder,
  k,
}: {
  label: string;
  placeholder: string;
  k: "vendor" | "tool";
}) {
  const { get, set } = useListState();
  const [v, setV] = useState(get(k));
  useEffect(() => setV(get(k)), [get, k]);
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <input
        className={inputCls}
        placeholder={placeholder}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v !== get(k) && set({ [k]: v.trim().toLowerCase() })}
        onKeyDown={(e) => e.key === "Enter" && set({ [k]: v.trim().toLowerCase() })}
      />
    </label>
  );
}

// ------------------------------------------------------------------ discovery
type Discovery = {
  enabled: boolean;
  sources: {
    id: string;
    url: string;
    label: string | null;
    enabled: number;
    tool_slug: string | null;
    tool_name: string | null;
    last_checked_at: string | null;
    last_result: string | null;
    updated_at: string;
  }[];
  findings: {
    id: string;
    url: string;
    excerpt: string;
    offer_id: string | null;
    offer_status: string | null;
    found_at: string;
    last_seen_at: string;
    seen_count: number;
  }[];
};

function DiscoveryPanel() {
  const [open, setOpen] = useState(false);
  return (
    <section className={card} aria-labelledby="disc-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="disc-h" className="text-lg font-extrabold">
            Automatic discovery
          </h2>
          <p className="text-sm text-muted-foreground">
            Checks only the official pages you add below, respects robots.txt, and creates Pending
            Review drafts. It never publishes and never invents a code or discount.
          </p>
        </div>
        <button
          type="button"
          className={btnGhost}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide" : "Show"}
        </button>
      </div>
      {open && <DiscoveryBody />}
    </section>
  );
}

function DiscoveryBody() {
  const d = useAsync(() => api.get<Discovery>("offers/discovery"), []);
  const toast = useToast();
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ url: "", label: "", tool_id: "" });
  const call = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fn();
      toast.success(ok);
      d.reload();
      return r;
    } catch (e) {
      setErr(e);
      return null;
    } finally {
      setBusy(false);
    }
  };
  if (d.error) return <Banner kind="error">{errorMessage(d.error)}</Banner>;
  if (!d.data) return <LoadingBlock label="Loading discovery" rows={3} />;
  const data = d.data;
  return (
    <div className="mt-4 space-y-4">
      {err ? <Banner kind="error">{errorMessage(err)}</Banner> : null}
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={data.enabled}
            disabled={busy}
            onChange={(e) =>
              call(
                () => api.put("offers/discovery", { enabled: e.target.checked }),
                e.target.checked ? "Discovery is on" : "Discovery is off",
              )
            }
          />
          Run discovery on schedule (with the AI News cron, each source at most once a day)
        </label>
        <button
          type="button"
          className={btnGhost}
          disabled={busy || data.sources.length === 0}
          onClick={() =>
            call(async () => {
              const r = await api.post<{ checked: number; created: number; repeated: number }>(
                "offers/discovery/run",
                {},
              );
              toast.success(`Checked ${r.checked}: ${r.created} new, ${r.repeated} already known`);
            }, "Discovery run finished")
          }
        >
          Run now
        </button>
      </div>
      <form
        className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          void call(() => api.post("offers/sources", form), "Source added").then(
            (r) => r && setForm({ url: "", label: "", tool_id: "" }),
          );
        }}
      >
        <Field label="Official promo page (https)">
          <input
            className={inputCls}
            value={form.url}
            required
            onChange={(e) => setForm({ ...form, url: e.target.value })}
          />
        </Field>
        <Field label="Label">
          <input
            className={inputCls}
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
        </Field>
        <Field label="Tool id (optional)">
          <input
            className={inputCls}
            value={form.tool_id}
            onChange={(e) => setForm({ ...form, tool_id: e.target.value })}
          />
        </Field>
        <button type="submit" className={`${btnPrimary} self-end`} disabled={busy}>
          Add source
        </button>
      </form>
      {data.sources.length > 0 && (
        <ul className="divide-y divide-primary/10 text-sm">
          {data.sources.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-semibold hover:text-primary"
                >
                  {s.label || s.url} <ExternalLink className="inline h-3 w-3" />
                </a>
                <div className="text-xs text-muted-foreground">
                  {s.tool_name ? `${s.tool_name} · ` : ""}
                  {s.last_checked_at
                    ? `checked ${fmtDate(s.last_checked_at)}: ${s.last_result ?? ""}`
                    : "not checked yet"}
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className={btnGhost}
                  disabled={busy}
                  onClick={() =>
                    call(
                      () =>
                        api.put(`offers/sources/${s.id}`, {
                          enabled: !s.enabled,
                          updated_at: s.updated_at,
                        }),
                      s.enabled ? "Source paused" : "Source enabled",
                    )
                  }
                >
                  {s.enabled ? "Pause" : "Enable"}
                </button>
                <button
                  type="button"
                  className={btnDanger}
                  disabled={busy}
                  onClick={() =>
                    window.confirm("Remove this source and its discovery records?") &&
                    call(
                      () => api.del(`offers/sources/${s.id}`, { updated_at: s.updated_at }),
                      "Source removed",
                    )
                  }
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data.findings.length > 0 && (
        <div>
          <h3 className="text-sm font-extrabold">Recent findings</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {data.findings.map((f) => (
              <li key={f.id} className="rounded-xl bg-accent/40 p-3">
                <q className="text-foreground/85">{f.excerpt}</q>
                <div className="mt-1 text-xs text-muted-foreground">
                  {f.url} · first seen {fmtDate(f.found_at)} · seen {f.seen_count}×
                  {f.offer_status
                    ? ` · draft offer: ${STATUS_LABEL[f.offer_status] ?? f.offer_status}`
                    : " · no draft"}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ editor
type Form = {
  kind: "offer" | "campaign";
  title: string;
  description: string;
  bannerText: string;
  imageUrl: string;
  campaignType: string;
  types: OfferType[];
  code: string;
  percentOff: string;
  maxDiscount: string;
  minPurchase: string;
  amountOff: string;
  currency: string;
  bonusAmount: string;
  bonusUnit: string;
  eligiblePlans: string;
  eligibility: string;
  instructions: string;
  url: string;
  ctaLabel: string;
  sourceUrl: string;
  startsAt: string;
  expiresAt: string;
  priority: string;
  targets: OfferTarget[];
};
const s = (v: string | number | null | undefined) =>
  v === null || v === undefined ? "" : String(v);
/** datetime-local value (UTC) <-> ISO */
const toLocal = (iso: string | null) => (iso ? iso.slice(0, 16) : "");
const toIso = (v: string) => (v ? `${v}:00.000Z` : null);
const n = (v: string) => (v.trim() === "" ? null : Number(v));
const emptyForm = (targets: OfferTarget[] = []): Form => ({
  kind: "offer",
  title: "",
  description: "",
  bannerText: "",
  imageUrl: "",
  campaignType: "",
  types: [],
  code: "",
  percentOff: "",
  maxDiscount: "",
  minPurchase: "",
  amountOff: "",
  currency: "",
  bonusAmount: "",
  bonusUnit: "",
  eligiblePlans: "",
  eligibility: "",
  instructions: "",
  url: "",
  ctaLabel: "",
  sourceUrl: "",
  startsAt: "",
  expiresAt: "",
  priority: "0",
  targets,
});
const formOf = (kind: "offer" | "campaign", d: OfferData): Form => ({
  kind,
  title: d.title,
  description: s(d.description),
  bannerText: s(d.bannerText),
  imageUrl: s(d.imageUrl),
  campaignType: s(d.campaignType),
  types: d.types,
  code: s(d.code),
  percentOff: s(d.percentOff),
  maxDiscount: s(d.maxDiscount),
  minPurchase: s(d.minPurchase),
  amountOff: s(d.amountOff),
  currency: s(d.currency),
  bonusAmount: s(d.bonusAmount),
  bonusUnit: s(d.bonusUnit),
  eligiblePlans: s(d.eligiblePlans),
  eligibility: s(d.eligibility),
  instructions: s(d.instructions),
  url: s(d.url),
  ctaLabel: s(d.ctaLabel),
  sourceUrl: s(d.sourceUrl),
  startsAt: toLocal(d.startsAt),
  expiresAt: toLocal(d.expiresAt),
  priority: String(d.priority ?? 0),
  targets: d.targets,
});
/** The request body. Numbers stay numbers; anything that is not a number is sent as is so the server explains it. */
const dataOf = (f: Form) => ({
  title: f.title,
  description: f.description,
  bannerText: f.bannerText,
  imageUrl: f.imageUrl,
  campaignType: f.campaignType,
  types: f.types,
  code: f.code,
  percentOff: n(f.percentOff),
  maxDiscount: n(f.maxDiscount),
  minPurchase: n(f.minPurchase),
  amountOff: n(f.amountOff),
  currency: f.currency,
  bonusAmount: f.bonusAmount,
  bonusUnit: f.bonusUnit,
  eligiblePlans: f.eligiblePlans,
  eligibility: f.eligibility,
  instructions: f.instructions,
  url: f.url,
  ctaLabel: f.ctaLabel,
  sourceUrl: f.sourceUrl,
  startsAt: toIso(f.startsAt),
  expiresAt: toIso(f.expiresAt),
  priority: Number.isInteger(Number(f.priority)) ? Number(f.priority) : 0,
  targets: f.targets,
});
/** Local preview from the form (not saved): only filled fields, like the public page. */
const previewOf = (f: Form, id: string): PublicOffer => {
  const d = dataOf(f);
  const t = (v: string) => (v.trim() ? v.trim() : null);
  return {
    id,
    kind: f.kind,
    title: d.title || "Untitled offer",
    description: t(f.description),
    bannerText: t(f.bannerText),
    imageUrl: /^\/media\//.test(f.imageUrl) ? f.imageUrl : null,
    campaignType: (CAMPAIGN_TYPES as readonly string[]).includes(f.campaignType)
      ? (f.campaignType as PublicOffer["campaignType"])
      : null,
    types: f.types,
    code: t(f.code),
    percentOff: d.percentOff,
    maxDiscount: d.maxDiscount,
    minPurchase: d.minPurchase,
    amountOff: d.amountOff,
    currency: t(f.currency)?.toUpperCase() ?? null,
    bonusAmount: t(f.bonusAmount),
    bonusUnit: t(f.bonusUnit),
    eligiblePlans: t(f.eligiblePlans),
    eligibility: t(f.eligibility),
    instructions: t(f.instructions),
    url: /^https:\/\//.test(f.url) ? f.url : null,
    ctaLabel: t(f.ctaLabel),
    startsAt: d.startsAt,
    expiresAt: d.expiresAt,
  };
};

export function OfferEditor({
  id,
  nav,
  initialTargets,
  embedded,
  onChanged,
}: {
  id?: string | undefined;
  nav?: Nav;
  initialTargets?: OfferTarget[];
  /** Inside the tool editor: no page header, and "Back" closes the panel. */
  embedded?: { toolName: string; onClose: () => void };
  onChanged?: () => void;
}) {
  const [offerId, setOfferId] = useState(id);
  const loaded = useAsync(
    () => (offerId ? api.get<{ offer: OfferDetail }>(`offers/${offerId}`) : Promise.resolve(null)),
    [offerId],
  );
  const offer = loaded.data?.offer ?? null;
  const [form, setForm] = useState<Form>(() => emptyForm(initialTargets));
  const [base, setBase] = useState<string>(() => JSON.stringify(emptyForm(initialTargets)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<"ask" | "busy" | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (offer?.data) {
      const f = formOf(offer.kind, offer.data);
      setForm(f);
      setBase(JSON.stringify(f));
    }
  }, [offer]);
  const dirty = JSON.stringify(form) !== base;
  // inside the tool editor the tool form owns the shell's guard; the offer panel only warns before leaving the page
  const guard = useDirtyGuard(dirty && !embedded);
  useUnsavedWarning(dirty && !!embedded);
  const act = useOfferAction(() => {
    loaded.reload();
    onChanged?.();
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k: string) => errors[k] ?? errors[`data.${k}`];

  const save = async () => {
    setSaving(true);
    setErrors({});
    setBanner(null);
    try {
      if (offerId && offer) {
        await api.put(`offers/${offerId}`, {
          kind: form.kind,
          data: dataOf(form),
          updated_at: offer.updated_at,
        });
        loaded.reload();
      } else {
        const r = await api.post<{ id: string }>("offers", { kind: form.kind, data: dataOf(form) });
        setOfferId(r.id);
        guard.clear(); // saved: moving to the new record's URL must not ask about unsaved changes
        if (!embedded && nav) nav({ view: "offers", slug: r.id }, { replace: true });
      }
      setBase(JSON.stringify(form));
      toast.success("Saved as a draft of this offer (not published)");
      onChanged?.();
    } catch (e) {
      setErrors(fieldErrorsOf(e));
      setBanner({ kind: "error", text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!offer) return;
    setDeleting("busy");
    try {
      await api.del(`offers/${offer.id}`, { updated_at: offer.updated_at, confirm: "delete" });
      toast.success("Offer deleted");
      onChanged?.();
      if (embedded) embedded.onClose();
      else nav?.({ view: "offers" });
    } catch (e) {
      setBanner({ kind: "error", text: errorMessage(e) });
      setDeleting(null);
    }
  };
  const preview = useMemo(() => previewOf(form, offerId ?? "preview"), [form, offerId]);
  // the preview shows the card whatever its dates; say when visitors would not see it now
  const nowIso = new Date().toISOString();
  const previewNote =
    preview.startsAt && preview.startsAt > nowIso
      ? `Scheduled: visitors see this from ${formatUtc(preview.startsAt)}.`
      : preview.expiresAt && preview.expiresAt <= nowIso
        ? `Expired: visitors no longer see this (ended ${formatUtc(preview.expiresAt)}).`
        : null;
  const problems = offer?.publish_problems ?? {};
  if (offerId && loaded.error) return <Banner kind="error">{errorMessage(loaded.error)}</Banner>;
  if (offerId && !offer) return <LoadingBlock label="Loading offer" />;

  const typeOn = (t: OfferType) => form.types.includes(t);
  const toggleType = (t: OfferType) =>
    set("types", typeOn(t) ? form.types.filter((x) => x !== t) : [...form.types, t]);
  const actionError = act.error ? fieldErrorsOf(act.error) : {};

  return (
    <div className="space-y-5">
      {!embedded ? (
        <PageHeader
          title={
            offer ? offer.title : form.kind === "campaign" ? "New campaign banner" : "New offer"
          }
          description={
            offer ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                <OfferStatusBadge status={offer.display_status} />
                {offer.unpublished_changes && (
                  <span className="text-amber-700">Saved edits are not published yet</span>
                )}
                {offer.origin === "discovered" && offer.source_url && (
                  <span>
                    Discovered on{" "}
                    <a
                      className="underline"
                      href={offer.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {offer.source_url}
                    </a>{" "}
                    {offer.discovered_at && `(${fmtDate(offer.discovered_at)})`}
                  </span>
                )}
              </span>
            ) : (
              "Saved as a draft first. Only Publish puts it on the site."
            )
          }
          actions={
            <button type="button" className={btnGhost} onClick={() => nav?.({ view: "offers" })}>
              Back to offers
            </button>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold">
            {offer ? offer.title : "New offer for this tool"}
            {offer && <OfferStatusBadge status={offer.display_status} />}
          </div>
          <button type="button" className={btnGhost} onClick={embedded.onClose}>
            Close
          </button>
        </div>
      )}
      {banner && (
        <Banner kind={banner.kind} onClose={() => setBanner(null)}>
          {banner.text}
        </Banner>
      )}
      {act.error ? (
        <Banner kind="error" onClose={act.clearError}>
          {errorMessage(act.error)}
          {Object.keys(actionError).length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {Object.entries(actionError).map(([k, m]) => (
                <li key={k}>{m}</li>
              ))}
            </ul>
          )}
        </Banner>
      ) : null}

      <section className={`${card} grid gap-4 sm:grid-cols-2`} aria-labelledby="offer-basic-h">
        <h3 id="offer-basic-h" className="text-lg font-extrabold sm:col-span-2">
          Offer
        </h3>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">Kind</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {(["offer", "campaign"] as const).map((k) => (
              <label key={k} className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name="offer-kind"
                  checked={form.kind === k}
                  onChange={() => set("kind", k)}
                />
                {k === "offer"
                  ? "Offer card (referral code, discount, bonus)"
                  : "Campaign banner (Black Friday, seasonal, vendor)"}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Title" error={err("title")}>
          <input
            className={inputCls}
            value={form.title}
            maxLength={120}
            onChange={(e) => set("title", e.target.value)}
          />
        </Field>
        <Field label="Priority (−100 to 100, higher shows first)" error={err("priority")}>
          <input
            className={inputCls}
            type="number"
            step={1}
            value={form.priority}
            onChange={(e) => set("priority", e.target.value)}
          />
        </Field>
        <Field label="Description (optional)" error={err("description")}>
          <textarea
            className={inputCls}
            rows={2}
            value={form.description}
            maxLength={600}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
        {form.kind === "campaign" ? (
          <>
            <Field label="Banner text" error={err("bannerText")}>
              <input
                className={inputCls}
                value={form.bannerText}
                maxLength={160}
                onChange={(e) => set("bannerText", e.target.value)}
              />
            </Field>
            <Field label="Campaign type" error={err("campaignType")}>
              <select
                className={inputCls}
                value={form.campaignType}
                onChange={(e) => set("campaignType", e.target.value)}
              >
                <option value="">Not set</option>
                {CAMPAIGN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CAMPAIGN_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Image (optional, an uploaded /media/… URL)" error={err("imageUrl")}>
              <input
                className={inputCls}
                value={form.imageUrl}
                placeholder="/media/…"
                onChange={(e) => set("imageUrl", e.target.value)}
              />
            </Field>
          </>
        ) : (
          <div />
        )}
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-sm font-semibold">
            Benefit type(s) (combine as needed)
          </legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {OFFER_TYPES.map((t) => (
              <label key={t} className="inline-flex items-center gap-2">
                <input type="checkbox" checked={typeOn(t)} onChange={() => toggleType(t)} />
                {OFFER_TYPE_LABELS[t]}
              </label>
            ))}
          </div>
          {(err("types") || problems["types"]) && (
            <p role="alert" className="mt-1 text-xs font-semibold text-destructive">
              {err("types") ?? problems["types"]}
            </p>
          )}
        </fieldset>
        <Field
          label="Code (optional)"
          error={err("code") ?? actionError["code"]}
          hint="Exactly as the vendor gives it. Never a placeholder."
        >
          <input
            className={`${inputCls} font-mono`}
            value={form.code}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => set("code", e.target.value)}
          />
        </Field>
        <Field label="Currency (ISO code, required with any amount)" error={err("currency")}>
          <input
            className={`${inputCls} uppercase`}
            value={form.currency}
            maxLength={3}
            placeholder="e.g. USD, EUR, INR"
            onChange={(e) => set("currency", e.target.value)}
          />
        </Field>
        {typeOn("percent") && (
          <>
            <Field label="Percentage off" error={err("percentOff") ?? actionError["percentOff"]}>
              <input
                className={inputCls}
                type="number"
                min={0}
                max={100}
                step="any"
                value={form.percentOff}
                onChange={(e) => set("percentOff", e.target.value)}
              />
            </Field>
            <Field label="Maximum discount (optional)" error={err("maxDiscount")}>
              <input
                className={inputCls}
                type="number"
                min={0}
                step="any"
                value={form.maxDiscount}
                onChange={(e) => set("maxDiscount", e.target.value)}
              />
            </Field>
          </>
        )}
        {typeOn("fixed") && (
          <Field label="Amount off" error={err("amountOff") ?? actionError["amountOff"]}>
            <input
              className={inputCls}
              type="number"
              min={0}
              step="any"
              value={form.amountOff}
              onChange={(e) => set("amountOff", e.target.value)}
            />
          </Field>
        )}
        {(typeOn("percent") || typeOn("fixed")) && (
          <Field label="Minimum purchase (optional)" error={err("minPurchase")}>
            <input
              className={inputCls}
              type="number"
              min={0}
              step="any"
              value={form.minPurchase}
              onChange={(e) => set("minPurchase", e.target.value)}
            />
          </Field>
        )}
        {typeOn("bonus") && (
          <>
            <Field
              label="Bonus amount"
              error={err("bonusAmount") ?? actionError["bonusAmount"]}
              hint="e.g. 500, or “1 month”"
            >
              <input
                className={inputCls}
                value={form.bonusAmount}
                maxLength={40}
                onChange={(e) => set("bonusAmount", e.target.value)}
              />
            </Field>
            <Field label="Bonus unit" error={err("bonusUnit")} hint="e.g. credits, of Pro, minutes">
              <input
                className={inputCls}
                value={form.bonusUnit}
                maxLength={60}
                onChange={(e) => set("bonusUnit", e.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="Eligible plans (optional)" error={err("eligiblePlans")}>
          <input
            className={inputCls}
            value={form.eligiblePlans}
            maxLength={300}
            onChange={(e) => set("eligiblePlans", e.target.value)}
          />
        </Field>
        <Field label="Eligibility / restrictions (optional)" error={err("eligibility")}>
          <input
            className={inputCls}
            value={form.eligibility}
            maxLength={500}
            placeholder="e.g. new customers only"
            onChange={(e) => set("eligibility", e.target.value)}
          />
        </Field>
        <Field label="Redemption instructions (optional)" error={err("instructions")}>
          <textarea
            className={inputCls}
            rows={3}
            value={form.instructions}
            maxLength={1000}
            onChange={(e) => set("instructions", e.target.value)}
          />
        </Field>
        <div className="grid gap-4">
          <Field label="Landing / destination URL (https)" error={err("url")}>
            <input
              className={inputCls}
              value={form.url}
              onChange={(e) => set("url", e.target.value)}
            />
          </Field>
          <Field label="Button label (optional)" error={err("ctaLabel")}>
            <input
              className={inputCls}
              value={form.ctaLabel}
              maxLength={40}
              onChange={(e) => set("ctaLabel", e.target.value)}
            />
          </Field>
        </div>
        <Field label="Start (UTC, optional)" error={err("startsAt")}>
          <input
            className={inputCls}
            type="datetime-local"
            value={form.startsAt}
            onChange={(e) => set("startsAt", e.target.value)}
          />
        </Field>
        <Field label="Expiry (UTC, optional)" error={err("expiresAt") ?? actionError["expiresAt"]}>
          <input
            className={inputCls}
            type="datetime-local"
            value={form.expiresAt}
            onChange={(e) => set("expiresAt", e.target.value)}
          />
        </Field>
        <Field label="Source URL (where you verified it; Admin only)" error={err("sourceUrl")}>
          <input
            className={inputCls}
            value={form.sourceUrl}
            onChange={(e) => set("sourceUrl", e.target.value)}
          />
        </Field>
      </section>

      <TargetsEditor
        value={form.targets}
        onChange={(t) => set("targets", t)}
        error={err("targets") ?? actionError["targets"]}
        reach={offer?.reach ?? null}
      />

      <section className={`${card} space-y-3`} aria-labelledby="offer-preview-h">
        <h3 id="offer-preview-h" className="text-lg font-extrabold">
          Preview
        </h3>
        <p className="text-sm text-muted-foreground">
          How the card looks on a tool page with the values above (empty fields are left out,
          exactly like the live page).
        </p>
        {previewNote && (
          <p role="note" className="text-sm font-semibold text-amber-800">
            {previewNote}
          </p>
        )}
        <div className="rounded-3xl bg-[#f6f4ff] p-3 sm:p-5">
          <ToolOffers
            offers={[preview]}
            // the CTA reads "Claim on <tool>": use the tool's name when the saved offer targets exactly one
            name={
              embedded?.toolName ??
              (offer?.reach?.count === 1 && offer.reach.tools[0]
                ? offer.reach.tools[0].name
                : "this tool")
            }
            preview
          />
        </div>
      </section>

      <div className={`${card} flex flex-wrap items-center gap-2`}>
        <button
          type="button"
          className={btnPrimary}
          disabled={saving || (!dirty && !!offerId)}
          onClick={save}
        >
          {saving ? "Saving…" : "Save draft"}
        </button>
        {offer &&
          actionsFor(offer).map((a) => (
            <button
              key={a}
              type="button"
              className={a === "disable" ? btnDanger : btnGhost}
              disabled={dirty}
              title={dirty ? "Save first" : undefined}
              onClick={() => act.ask({ id: offer.id, updated_at: offer.updated_at, action: a })}
            >
              {ACTION_COPY[a].label}
            </button>
          ))}
        {offer && (
          <button
            type="button"
            className={`${btnDanger} ml-auto`}
            onClick={() => setDeleting("ask")}
          >
            Delete
          </button>
        )}
        {dirty && offer && (
          <span className="text-xs text-amber-700">Unsaved changes: save before publishing.</span>
        )}
        {offer && Object.keys(problems).length > 0 && !dirty && (
          <span className="text-xs text-muted-foreground">
            Not publishable yet: {Object.values(problems).join("; ")}
          </span>
        )}
      </div>
      {offer?.shown_on && (
        <p className="text-sm text-muted-foreground">Shown now on: {reachText(offer.shown_on)}</p>
      )}
      {offer && offer.history.length > 0 && (
        <details className={card}>
          <summary className="cursor-pointer text-sm font-bold">History</summary>
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {offer.history.map((h, i) => (
              <li key={i}>
                {fmtDate(h.at)} · {h.actor_email} · {h.summary}
              </li>
            ))}
          </ul>
        </details>
      )}
      {act.dialog}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this offer?"
        description="It is removed from every tool page and cannot be restored. The audit history is kept."
        confirmLabel="Delete"
        destructive
        busy={deleting === "busy"}
        confirmText="delete"
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

// ------------------------------------------------------------------ targeting
type Options = {
  tools: { id: string; slug: string; name: string; vendor: string; status: string }[];
  selected: { id: string; slug: string; name: string; vendor: string; status: string }[];
  categories: { id: string; slug: string; name: string; status: string }[];
};
function TargetsEditor({
  value,
  onChange,
  error,
  reach,
}: {
  value: OfferTarget[];
  onChange: (t: OfferTarget[]) => void;
  error?: string | undefined;
  reach: Reach | null;
}) {
  const [q, setQ] = useState("");
  const toolIds = value.flatMap((t) => (t.scope === "tool" ? [t.id] : []));
  const opts = useAsync(
    () => api.get<Options>(`offers/targets${qs({ q, ids: toolIds.join(",") })}`),
    [q, toolIds.join(",")],
  );
  const all = value.some((t) => t.scope === "all");
  const vendors = value.flatMap((t) => (t.scope === "vendor" ? [t.domain] : []));
  const [vendorText, setVendorText] = useState(vendors.join(", "));
  useEffect(() => setVendorText(vendors.join(", ")), [vendors.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const without = (scope: OfferTarget["scope"]) => value.filter((t) => t.scope !== scope);
  const catOn = (cid: string) => value.some((t) => t.scope === "category" && t.id === cid);
  const named = new Map(
    [...(opts.data?.selected ?? []), ...(opts.data?.tools ?? [])].map((t) => [t.id, t]),
  );
  return (
    <section className={`${card} space-y-4`} aria-labelledby="offer-targets-h">
      <div>
        <h3 id="offer-targets-h" className="text-lg font-extrabold">
          Where it appears
        </h3>
        <p className="text-sm text-muted-foreground">
          Choose tools, categories, vendor domains (matched against each tool&apos;s official URL),
          or every tool.
          {reach &&
            ` Saved targets reach ${reach.all ? "all" : reach.count} public tool${reach.count === 1 ? "" : "s"}.`}
        </p>
        {error && (
          <p role="alert" className="mt-1 text-xs font-semibold text-destructive">
            {error}
          </p>
        )}
      </div>
      <label className="inline-flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? window.confirm("Show this on EVERY tool page?")
                  ? [{ scope: "all" }]
                  : value
                : without("all"),
            )
          }
        />
        All tools (site-wide)
      </label>
      {!all && (
        <>
          <div>
            <p className="mb-1 text-sm font-semibold">Tools</p>
            <ul className="mb-2 flex flex-wrap gap-1.5">
              {toolIds.map((tid) => (
                <li
                  key={tid}
                  className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-semibold"
                >
                  {named.get(tid)?.name ?? tid}
                  <button
                    type="button"
                    aria-label={`Remove ${named.get(tid)?.name ?? tid}`}
                    className="font-bold"
                    onClick={() =>
                      onChange(value.filter((t) => !(t.scope === "tool" && t.id === tid)))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <input
              className={inputCls}
              placeholder="Search tools to add"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {q && opts.data && (
              <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-primary/10 text-sm">
                {opts.data.tools
                  .filter((t) => !toolIds.includes(t.id))
                  .map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        className="w-full px-3 py-1.5 text-left hover:bg-accent"
                        onClick={() => {
                          onChange([...value, { scope: "tool", id: t.id }]);
                          setQ("");
                        }}
                      >
                        {t.name}{" "}
                        <span className="text-xs text-muted-foreground">
                          {t.vendor} · {t.status}
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
          <Field
            label="Vendor domains (comma-separated, optional)"
            hint="e.g. openai.com: every tool whose official URL is on that domain"
          >
            <input
              className={inputCls}
              value={vendorText}
              onChange={(e) => setVendorText(e.target.value)}
              onBlur={() =>
                onChange([
                  ...without("vendor"),
                  ...vendorText
                    .split(",")
                    .map((v) => v.trim().toLowerCase())
                    .filter(Boolean)
                    .map((domain) => ({ scope: "vendor" as const, domain })),
                ])
              }
            />
          </Field>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              Categories ({value.filter((t) => t.scope === "category").length} selected)
            </summary>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {(opts.data?.categories ?? []).map((cat) => (
                <label key={cat.id} className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={catOn(cat.id)}
                    onChange={() =>
                      onChange(
                        catOn(cat.id)
                          ? value.filter((t) => !(t.scope === "category" && t.id === cat.id))
                          : [...value, { scope: "category", id: cat.id }],
                      )
                    }
                  />
                  {cat.name}
                </label>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ tool editor section
export function ToolOffersPanel({ tool }: { tool: { id: string; slug: string; name: string } }) {
  const list = useAsync(
    () => api.get<ListResponse>(`offers${qs({ tool: tool.slug })}`),
    [tool.slug],
  );
  const [editing, setEditing] = useState<string | "new" | null>(null);
  return (
    <section className={`${card} space-y-3`} aria-labelledby="tool-offers-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="tool-offers-h" className="text-lg font-extrabold">
            Referral &amp; Offers
          </h3>
          <p className="text-sm text-muted-foreground">
            Offers saved here are separate from this tool&apos;s own fields and its
            official/affiliate link, and stay off the page until published.
          </p>
        </div>
        {editing === null && (
          <button type="button" className={btnGhost} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Add offer
          </button>
        )}
      </div>
      {list.error ? (
        <Banner kind="error">{errorMessage(list.error)}</Banner>
      ) : list.data?.items?.length && editing === null ? (
        <ul className="divide-y divide-primary/10 text-sm">
          {list.data.items.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{o.title}</span>
                <OfferStatusBadge status={o.display_status} />
                {o.data?.targets.some((t) => t.scope !== "tool") && (
                  <span className="text-xs text-muted-foreground">
                    (shared: vendor, category or site-wide)
                  </span>
                )}
              </span>
              <button type="button" className={btnGhost} onClick={() => setEditing(o.id)}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </button>
            </li>
          ))}
        </ul>
      ) : list.data?.items && editing === null ? (
        <p className="text-sm text-muted-foreground">
          No offers for this tool. The page shows no offer section.
        </p>
      ) : null}
      {editing !== null && (
        <OfferEditor
          key={editing}
          id={editing === "new" ? undefined : editing}
          initialTargets={[{ scope: "tool", id: tool.id }]}
          embedded={{ toolName: tool.name, onClose: () => setEditing(null) }}
          onChanged={list.reload}
        />
      )}
    </section>
  );
}

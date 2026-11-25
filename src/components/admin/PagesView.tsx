import { useState } from "react";
import { ArrowLeft, Eye, ExternalLink, Pencil } from "lucide-react";
import { SitePageContent } from "@/components/site/SitePage";
import { pageFieldsSchema, type PageFields } from "@/lib/pages/model";
import { SITE_URL } from "@/lib/site";
import { AdminApiError, api } from "./client";
import type { Nav } from "./AdminApp";
import {
  Banner,
  btnDanger,
  btnGhost,
  btnPrimary,
  card,
  CharCount,
  ConfirmDialog,
  errorMessage,
  Field,
  fmtDate,
  inputCls,
  LoadingBlock,
  PageHeader,
  useAsync,
  useDirtyGuard,
  useToast,
} from "./ui";

// Admin > Pages: every public page in one table; the five fixed content pages can be edited here (draft → preview →
// publish). Server side: src/lib/admin/pages.ts. Public side: src/lib/pages and the five routes.

type Status = "built_in" | "draft" | "published" | "published_with_draft";
type PageRecord = {
  key: string;
  path: string;
  label: string;
  layout: "legal" | "about";
  status: Status;
  builtin: PageFields;
  published: PageFields | null;
  draft: PageFields | null;
  published_at: string | null;
  updated_at: string | null;
  updated_by: string | null;
};

const STATUS_LABEL: Record<Status, [string, string]> = {
  built_in: ["Built-in", "bg-muted text-muted-foreground"],
  draft: ["Draft (not live)", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  published: ["Published", "bg-green-600/15 text-green-700 dark:text-green-300"],
  published_with_draft: [
    "Published · draft pending",
    "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  ],
};
export const PageStatus = ({ status }: { status: Status }) => (
  <span
    className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_LABEL[status][1]}`}
  >
    {STATUS_LABEL[status][0]}
  </span>
);

const SITE = SITE_URL.replace(/\/+$/, "");
type Act = "publish" | "discard" | "revert";

export function PageEditor({ pageKey, nav }: { pageKey: string; nav: Nav }) {
  const rec = useAsync(() => api.get<{ page: PageRecord }>(`pages/${pageKey}`), [pageKey]);
  if (rec.error)
    return (
      <div className="space-y-4">
        <BackLink nav={nav} />
        <Banner kind="error">
          {errorMessage(rec.error)}{" "}
          <button className="font-bold underline" onClick={rec.reload}>
            Retry
          </button>
        </Banner>
      </div>
    );
  if (!rec.data) return <LoadingBlock label="Loading page…" />;
  return (
    <Editor
      key={rec.data.page.updated_at ?? "new"}
      page={rec.data.page}
      nav={nav}
      onSaved={rec.reload}
    />
  );
}

const BackLink = ({ nav }: { nav: Nav }) => (
  <button type="button" className={btnGhost} onClick={() => nav({ view: "pages" })}>
    <ArrowLeft className="h-4 w-4" /> All pages
  </button>
);

function Editor({ page, nav, onSaved }: { page: PageRecord; nav: Nav; onSaved: () => void }) {
  const start = page.draft ?? page.published ?? page.builtin;
  const [form, setForm] = useState<PageFields>(start);
  const [base] = useState(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Act | null>(null);
  const [preview, setPreview] = useState(false);
  const [conflict, setConflict] = useState(false);
  const toast = useToast();
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  const guard = useDirtyGuard(dirty);
  const set = (k: keyof PageFields) => (v: string) => setForm({ ...form, [k]: v });
  const sameAsLive = JSON.stringify(form) === JSON.stringify(page.published ?? page.builtin);

  const validate = (): boolean => {
    const r = pageFieldsSchema.safeParse(form);
    if (r.success) return (setErrors({}), true);
    const e: Record<string, string> = {};
    for (const i of r.error.issues) e[String(i.path[0])] ??= i.message;
    setErrors(e);
    toast.error("Please fix the highlighted fields.");
    return false;
  };

  async function run(act: "draft" | Act) {
    if ((act === "draft" || act === "publish") && !validate()) return;
    setBusy(true);
    try {
      const body =
        act === "draft" || act === "publish"
          ? { updated_at: page.updated_at, fields: form }
          : { updated_at: page.updated_at ?? "" };
      await api.post(`pages/${page.key}/${act}`, body);
      guard.clear();
      setConfirm(null);
      toast.success(
        act === "draft"
          ? "Draft saved. It is not live yet."
          : act === "publish"
            ? "Published – goes live with the next release."
            : act === "discard"
              ? "Draft discarded."
              : "Reverted – the built-in text returns with the next release.",
      );
      onSaved(); // reloads the record (and re-keys the editor with the new updated_at)
    } catch (e) {
      setConfirm(null);
      if (e instanceof AdminApiError && e.status === 409) setConflict(true);
      else if (e instanceof AdminApiError && e.fields) {
        setErrors(e.fields);
        toast.error(e.message);
      } else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const text = (k: keyof PageFields, label: string, max: number, hint?: string, min = 0) => (
    <Field
      label={label}
      error={errors[k]}
      hint={
        <>
          {hint ? `${hint} · ` : ""}
          {min > 0 ? `${min}–` : ""}
          <CharCount value={form[k]} max={max} />
        </>
      }
    >
      <input
        className={inputCls}
        value={form[k]}
        maxLength={max + 50}
        onChange={(e) => set(k)(e.target.value)}
      />
    </Field>
  );

  return (
    <div className="space-y-4">
      <BackLink nav={nav} />
      <PageHeader
        title={`Edit page: ${page.label}`}
        description={`${page.path} · the URL never changes here. Saving a draft changes nothing on the site. Publishing sets the text and SEO tags that the next release shows.`}
        actions={
          <a href={page.path} target="_blank" rel="noreferrer" className={btnGhost}>
            <ExternalLink className="h-4 w-4" /> View live page
          </a>
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          Status: <PageStatus status={page.status} />
        </span>
        {page.published_at && <span>· Published {fmtDate(page.published_at)}</span>}
        {page.updated_at && (
          <span>
            · Last saved {fmtDate(page.updated_at)}
            {page.updated_by ? ` by ${page.updated_by}` : ""}
          </span>
        )}
        {dirty && (
          <span className="font-semibold text-amber-700 dark:text-amber-300">
            · Unsaved changes
          </span>
        )}
      </div>
      {conflict && (
        <Banner kind="error">
          Someone else changed this page since you opened it, so nothing was saved (to avoid
          overwriting their work). Copy anything you need, then{" "}
          <button
            className="font-bold underline"
            onClick={() => {
              guard.clear();
              setConflict(false);
              onSaved();
            }}
          >
            reload the latest version
          </button>
          .
        </Banner>
      )}
      {page.published && (
        <Banner kind="info">
          Published – goes live with the next release. The site is pre-built: visitors keep seeing
          the current page until the next static rebuild and deploy.
        </Banner>
      )}
      {page.status === "published_with_draft" && (
        <Banner kind="info">
          This editor shows the saved draft. Publishing it replaces the published version.
        </Banner>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Editor mode">
        <button
          type="button"
          role="tab"
          aria-selected={!preview}
          className={!preview ? btnPrimary : btnGhost}
          onClick={() => setPreview(false)}
        >
          <Pencil className="h-4 w-4" /> Edit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={preview}
          className={preview ? btnPrimary : btnGhost}
          onClick={() => setPreview(true)}
        >
          <Eye className="h-4 w-4" /> Preview
        </button>
      </div>

      {preview ? (
        <div className={card}>
          <p className="mb-3 text-xs text-muted-foreground">
            Preview of the page content as it will appear on {page.path} (site header and footer not
            shown).
            {page.layout === "about" &&
              " The tool and category counts are filled in on the live site."}
          </p>
          <div className="overflow-hidden rounded-2xl border border-primary/10 bg-background pb-10">
            <SitePageContent fields={form} layout={page.layout} counts="placeholder" />
          </div>
          <div className="mt-4 rounded-2xl bg-accent/40 p-4 text-sm">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Search result preview
            </div>
            <div className="mt-1 truncate text-primary">{form.seo_title || "(no SEO title)"}</div>
            <div className="truncate text-xs text-green-700 dark:text-green-400">
              {form.canonical || `${SITE}${page.path}`}
            </div>
            <div className="text-xs text-muted-foreground">{form.seo_description}</div>
          </div>
        </div>
      ) : (
        <div className={`${card} space-y-4`}>
          {text("title", "Page title (H1)", 120)}
          <Field
            label="Intro"
            error={errors["intro"]}
            hint={<CharCount value={form.intro} max={300} />}
          >
            <textarea
              className={`${inputCls} min-h-20`}
              value={form.intro}
              onChange={(e) => set("intro")(e.target.value)}
            />
          </Field>
          <Field
            label="Content (Markdown)"
            error={errors["body"]}
            hint={
              <>
                # section heading (H2), ## subheading, **bold**, - list, [link](/path). No HTML.
                {page.layout === "about" &&
                  " {{tools}} and {{categories}} become the live counts."}{" "}
                · <CharCount value={form.body} max={50000} />
              </>
            }
          >
            <textarea
              className={`${inputCls} min-h-[24rem] font-mono text-xs leading-5`}
              value={form.body}
              onChange={(e) => set("body")(e.target.value)}
            />
          </Field>
          <fieldset className="space-y-4 rounded-2xl border border-primary/10 p-4">
            <legend className="px-1 text-sm font-bold">SEO</legend>
            {text("seo_title", "SEO title", 70, "Shown in search results and the browser tab", 10)}
            <Field
              label="Meta description"
              error={errors["seo_description"]}
              hint={
                <>
                  50–
                  <CharCount value={form.seo_description} max={170} />
                </>
              }
            >
              <textarea
                className={`${inputCls} min-h-16`}
                value={form.seo_description}
                onChange={(e) => set("seo_description")(e.target.value)}
              />
            </Field>
            <Field
              label="Canonical URL"
              error={errors["canonical"]}
              hint={`Leave empty to keep ${SITE}${page.path} (recommended).`}
            >
              <input
                className={inputCls}
                value={form.canonical}
                placeholder={`${SITE}${page.path}`}
                onChange={(e) => set("canonical")(e.target.value)}
              />
            </Field>
          </fieldset>
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-primary/10 bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        <button
          type="button"
          className={btnGhost}
          disabled={busy || !dirty}
          onClick={() => run("draft")}
        >
          Save draft
        </button>
        <button type="button" className={btnGhost} onClick={() => setPreview(!preview)}>
          <Eye className="h-4 w-4" /> {preview ? "Back to editing" : "Preview"}
        </button>
        <button
          type="button"
          className={btnPrimary}
          disabled={busy || sameAsLive}
          title={
            sameAsLive ? "The published (or built-in) version already has this text." : undefined
          }
          onClick={() => validate() && setConfirm("publish")}
        >
          Publish…
        </button>
        <span className="flex-1" />
        {page.draft && (
          <button
            type="button"
            className={btnGhost}
            disabled={busy}
            onClick={() => setConfirm("discard")}
          >
            Discard draft…
          </button>
        )}
        {page.published && (
          <button
            type="button"
            className={btnDanger}
            disabled={busy}
            onClick={() => setConfirm("revert")}
          >
            Revert to built-in…
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirm === "publish"}
        title={`Publish ${page.path}?`}
        description={`This becomes the published title, text and SEO tags. The URL stays ${page.path}. The site is pre-built, so it goes live with the next release (static rebuild and deploy).`}
        confirmLabel="Publish"
        busy={busy}
        onConfirm={() => void run("publish")}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "discard"}
        title="Discard the draft?"
        description="The saved draft is deleted. The live page does not change."
        confirmLabel="Discard draft"
        destructive
        busy={busy}
        onConfirm={() => void run("discard")}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "revert"}
        title={`Revert ${page.path} to its built-in text?`}
        description="The published version is removed, so the next release shows the original built-in text and SEO tags again. A saved draft is kept."
        confirmLabel="Revert"
        destructive
        busy={busy}
        onConfirm={() => void run("revert")}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

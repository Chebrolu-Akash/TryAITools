#!/usr/bin/env bun
// Turns db/content/agents.json (researched AI Agents directory entries) into SQL for the agents table
// (migrations/0013_agents.sql). Every entry goes through the same validation as Admin > AI Agents, and published
// entries must pass the same publish rule (summary, official link, a source, a verification date).
//   bun scripts/db/agents-seed.mjs --out <file.sql>
// Writes SQL only; it never connects to a database. Apply it to the LOCAL database with
//   bun scripts/db/local-admin.mjs setup      (applies it when the agents table is empty)
// Existing slugs are kept as they are (ON CONFLICT DO NOTHING), so edits made in Admin are never overwritten.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { agentCreateSchema } from "../../src/lib/admin/validation.ts";

const JSON_COLS = [
  "capabilities",
  "use_cases",
  "audience",
  "integrations",
  "platforms",
  "languages",
  "pros",
  "limitations",
  "sources",
];
const BOOL_COLS = ["has_free_plan", "is_open_source", "is_no_code", "featured"];
const lit = (v) =>
  v === null || v === undefined
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : `'${String(v).replace(/'/g, "''")}'`;

export function seedSql(entries, now = new Date().toISOString()) {
  const errors = [];
  const rows = [];
  const seen = new Set();
  for (const e of entries) {
    const { status = "draft", _note, ...fields } = e;
    void _note;
    const r = agentCreateSchema.safeParse({
      client_id: "00000000-0000-4000-8000-000000000000",
      indexing: "noindex",
      image_id: null,
      review_md: "",
      seo_title: null,
      seo_description: null,
      ...fields,
    });
    if (!r.success) {
      errors.push(
        `${e.slug}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`,
      );
      continue;
    }
    const v = r.data;
    if (seen.has(v.slug)) errors.push(`${v.slug}: duplicate slug`);
    seen.add(v.slug);
    if (!["draft", "published"].includes(status))
      errors.push(`${v.slug}: status must be draft or published`);
    if (
      status === "published" &&
      !(v.summary && v.official_url && v.verified_at && v.sources?.length)
    )
      errors.push(
        `${v.slug}: published entries need summary, official_url, sources and verified_at`,
      );
    const cols = Object.keys(v).filter((k) => k !== "client_id" && k !== "slug");
    const val = (k) =>
      JSON_COLS.includes(k)
        ? lit(JSON.stringify(v[k] ?? []))
        : BOOL_COLS.includes(k)
          ? v[k]
            ? "1"
            : "0"
          : lit(v[k]);
    const publishedAt = status === "published" ? `${v.verified_at}T00:00:00.000Z` : null;
    rows.push(
      `INSERT INTO agents (id, slug, ${cols.join(", ")}, status, published_at, created_at, updated_at) VALUES (${lit(`agent-seed-${v.slug}`)}, ${lit(v.slug)}, ${cols.map(val).join(", ")}, ${lit(status)}, ${lit(publishedAt)}, ${lit(now)}, ${lit(now)}) ON CONFLICT(slug) DO NOTHING;`,
    );
  }
  // The static gate re-renders content pages when content_version changes.
  rows.push(
    `INSERT INTO meta (key, value, updated_at) VALUES ('content_version', ${lit(`${now}#agents-seed`)}, ${lit(now)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
  );
  return { sql: rows.join("\n") + "\n", errors };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const out = args[args.indexOf("--out") + 1];
  if (!args.includes("--out") || !out) {
    console.error("Usage: bun scripts/db/agents-seed.mjs --out <file.sql>");
    process.exit(2);
  }
  const { agents } = JSON.parse(readFileSync(resolve("db/content/agents.json"), "utf8"));
  const { sql, errors } = seedSql(agents);
  if (errors.length) {
    console.error(`agents.json has ${errors.length} problem(s):\n  ${errors.join("\n  ")}`);
    process.exit(1);
  }
  writeFileSync(out, sql);
  const published = agents.filter((a) => a.status === "published").length;
  console.log(
    `Wrote ${out}: ${agents.length} agents (${published} published, ${agents.length - published} drafts).`,
  );
}

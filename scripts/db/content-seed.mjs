#!/usr/bin/env bun
// Turns the researched directory content into SQL for the LOCAL database:
//   db/content/gadgets.json  -> gadgets   (needs migrations/0015_gadgets_directory.sql)
//   db/content/learning.json -> courses (courses and books) and tutorials (guides, docs, videos, certifications,
//                               projects, papers, roadmaps)   (needs migrations/0016_learning_details.sql)
// Every entry goes through the same validation as the Admin forms. Entries are published, noindex (no full review
// text yet) and dated by the day they were checked, except entries marked "status": "draft" (researched but not
// verified well enough to publish): those are inserted as drafts, which the site never shows. Existing slugs are kept as they are (ON CONFLICT DO NOTHING), so edits
// made in Admin are never overwritten.
//   bun scripts/db/content-seed.mjs --out <file.sql>
// Writes SQL only; it never connects to a database. `bun scripts/db/local-admin.mjs setup` applies it locally.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  courseCreateSchema,
  gadgetCreateSchema,
  tutorialCreateSchema,
} from "../../src/lib/admin/validation.ts";

const CHECKED = "2026-11-27";
const lit = (v) =>
  v === null || v === undefined
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : `'${String(v).replace(/'/g, "''")}'`;
const COMMON = {
  client_id: "00000000-0000-4000-8000-000000000000",
  indexing: "noindex",
  image_id: null,
  seo_title: null,
  seo_description: null,
  featured: false,
  sort_order: 0,
};

const TABLES = {
  gadgets: {
    schema: gadgetCreateSchema,
    defaults: {
      review_md: "",
      features: [],
      retailer: null,
      affiliate_url: null,
      alt_retailers: [],
      price_text: null,
      verified_at: CHECKED,
      image_url: null,
      image_source_url: null,
      specs: [],
    },
    json: ["features", "alt_retailers", "capabilities", "use_cases", "sources", "specs"],
    bools: ["featured"],
    // migrations/0018 columns, filled on rows an Admin user has edited (never overwriting their values)
    fill: ["image_url", "image_source_url"],
    // Re-verified facts (2026-11-28) replace the seeded values, but only on rows nobody has edited in Admin (no audit
    // row for the slug): price corrections, product-page URLs, specs, images and the published/archived state.
    refresh: {
      cols: [
        "title",
        "brand",
        "gadget_type",
        "subcategory",
        "summary",
        "price_text",
        "official_url",
        "availability",
        "capabilities",
        "use_cases",
        "sources",
        "verified_at",
        "image_url",
        "image_source_url",
        "specs",
      ],
      untouched: (table) =>
        `NOT EXISTS (SELECT 1 FROM audit_events a WHERE a.entity_type = 'gadget' AND a.entity_id = ${table}.slug)`,
    },
    publishable: (v) => v.summary && v.official_url && v.sources?.length && v.verified_at,
  },
  courses: {
    schema: courseCreateSchema,
    defaults: {
      review_md: "",
      affiliate_network: null,
      duration: null,
      price_text: null,
      subcategory: null,
      objectives: [],
      prerequisites: [],
      certificate: null,
      hands_on: null,
      verified_at: CHECKED,
      image_url: null,
    },
    json: ["topics", "objectives", "prerequisites", "sources"],
    bools: ["is_free", "featured"],
    // migrations/0017 columns: filled on rows seeded before they existed, never overwriting a value set in Admin
    fill: ["image_url"],
    publishable: (v) =>
      v.title && v.summary && v.affiliate_url && v.category && v.sources?.length && v.verified_at,
  },
  tutorials: {
    schema: tutorialCreateSchema,
    defaults: {
      body_md: "",
      is_affiliate: false,
      duration: null,
      subcategory: null,
      objectives: [],
      prerequisites: [],
      certificate: null,
      hands_on: null,
      verified_at: CHECKED,
      image_url: null,
      content_type: null,
      video_id: null,
    },
    json: ["topics", "objectives", "prerequisites", "sources"],
    bools: ["is_affiliate", "is_free", "featured"],
    fill: ["image_url", "content_type", "video_id"],
    publishable: (v) =>
      v.title && v.summary && v.resource_url && v.category && v.sources?.length && v.verified_at,
  },
};

export function seedSql(content, now = new Date().toISOString()) {
  const errors = [];
  const rows = [];
  for (const [table, entries] of Object.entries(content)) {
    const t = TABLES[table];
    const seen = new Set();
    for (const { status = "published", ...e } of entries) {
      if (status !== "published" && status !== "draft" && !(status === "archived" && t.refresh)) {
        errors.push(`${table}/${e.slug}: status must be published or draft`);
        continue;
      }
      const draft = status !== "published";
      const r = t.schema.safeParse({ ...COMMON, ...t.defaults, ...e });
      if (!r.success) {
        errors.push(
          `${table}/${e.slug}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`,
        );
        continue;
      }
      const v = r.data;
      if (seen.has(v.slug)) errors.push(`${table}/${v.slug}: duplicate slug`);
      seen.add(v.slug);
      if (!draft && !t.publishable(v))
        errors.push(`${table}/${v.slug}: missing fields needed to publish`);
      const cols = Object.keys(v).filter((k) => k !== "client_id" && k !== "slug");
      const val = (k) =>
        t.json.includes(k)
          ? lit(JSON.stringify(v[k] ?? []))
          : t.bools.includes(k)
            ? v[k]
              ? "1"
              : "0"
            : lit(v[k]);
      rows.push(
        `INSERT INTO ${table} (id, slug, ${cols.join(", ")}, status, published_at, created_at, updated_at) VALUES (${lit(`seed-${table}-${v.slug}`)}, ${lit(v.slug)}, ${cols.map(val).join(", ")}, ${draft ? `${lit(status)}, NULL` : `'published', ${lit(`${CHECKED}T00:00:00.000Z`)}`}, ${lit(now)}, ${lit(now)}) ON CONFLICT(slug) DO NOTHING;`,
      );
      if (t.refresh) {
        const published = draft
          ? "NULL"
          : `COALESCE(published_at, ${lit(`${v.verified_at}T00:00:00.000Z`)})`;
        rows.push(
          `UPDATE ${table} SET ${t.refresh.cols.map((k) => `${k} = ${val(k)}`).join(", ")}, status = ${lit(status)}, published_at = ${published}, updated_at = ${lit(now)} WHERE slug = ${lit(v.slug)} AND ${t.refresh.untouched(table)};`,
        );
      }
      const fill = (t.fill ?? []).filter((k) => v[k] !== null && v[k] !== undefined);
      if (fill.length)
        rows.push(
          `UPDATE ${table} SET ${fill.map((k) => `${k} = COALESCE(${k}, ${lit(v[k])})`).join(", ")} WHERE slug = ${lit(v.slug)};`,
        );
    }
  }
  // The static gate re-renders content pages when content_version changes.
  rows.push(
    `INSERT INTO meta (key, value, updated_at) VALUES ('content_version', ${lit(`${now}#content-seed`)}, ${lit(now)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
  );
  return { sql: rows.join("\n") + "\n", errors };
}

export function loadContent() {
  const read = (f) => JSON.parse(readFileSync(resolve("db/content", f), "utf8"));
  const learning = read("learning.json");
  return {
    gadgets: read("gadgets.json").gadgets,
    courses: learning.courses,
    tutorials: learning.tutorials,
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const out = args[args.indexOf("--out") + 1];
  if (!args.includes("--out") || !out) {
    console.error("Usage: bun scripts/db/content-seed.mjs --out <file.sql>");
    process.exit(2);
  }
  const content = loadContent();
  const { sql, errors } = seedSql(content);
  if (errors.length) {
    console.error(`Content seed has ${errors.length} problem(s):\n  ${errors.join("\n  ")}`);
    process.exit(1);
  }
  writeFileSync(out, sql);
  const n = (xs) =>
    `${xs.filter((x) => !x.status || x.status === "published").length} published + ${xs.filter((x) => x.status === "draft").length} draft${xs.some((x) => x.status === "archived") ? ` + ${xs.filter((x) => x.status === "archived").length} archived` : ""}`;
  console.log(
    `Wrote ${out}: gadgets ${n(content.gadgets)}, courses/books ${n(content.courses)}, tutorials ${n(content.tutorials)}.`,
  );
}

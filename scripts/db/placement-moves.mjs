#!/usr/bin/env node
// Owner-approved placement fixes before the URL migration (docs/url-migration-report.md, placement review 2026-12-06).
// Reads a D1 snapshot READ-ONLY and writes two SQL files for that exact state: the moves, and an exact rollback.
// Nothing is applied here; run the SQL on preview first, then production, with Wrangler (Node).
//   node scripts/db/placement-moves.mjs --snapshot <export.sql | d1.sqlite> [--out db/sync] [--now <ISO time>]
// Every statement is guarded by the row's current value, so a tool that is no longer where the snapshot had it is left
// alone. A secondary listing in the tool's new main category is removed (it would list the tool twice there); the
// rollback restores it exactly as it was.
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const MOVES = [
  {
    slugs: [
      "github-copilot",
      "google-gemini-code-assist",
      "amazon-codewhisperer",
      "tabnine",
      "replit-ghostwriter",
      "codeium",
      "sourcegraph-cody",
      "phind",
      "continue-dev",
      "codiumai",
      "codegpt",
      "jetbrains-ai-assistant",
    ],
    from: ["ai-chatbots-assistants", "AI Coding Assistants"],
    to: ["ai-coding-developer-tools", "AI Coding Assistants"],
  },
  {
    slugs: [
      "udemy-business",
      "linkedin-learning",
      "degreed",
      "docebo",
      "cornerstone-learning",
      "edcast",
      "360learning",
      "skillsoft",
      "talentlms",
      "learnupon",
      "absorb-lms",
      "edmodo",
      "opensesame",
    ],
    from: ["ai-resume-hr-tools", "AI Learning Tools"],
    to: ["ai-education-learning-tools", "AI Corporate Learning Tools"],
  },
  {
    slugs: ["coachhub", "betterup"], // coaching platforms: stay in HR, next to engagement tools
    from: ["ai-resume-hr-tools", "AI Learning Tools"],
    to: ["ai-resume-hr-tools", "AI Employee Engagement Tools"],
  },
  {
    slugs: ["socialbee", "contentstudio"],
    from: ["ai-writing-tools", "AI Social Media Writing Tools"],
    to: ["ai-social-media-tools", "AI Social Media Management Tools"],
  },
  {
    slugs: ["predis-ai", "lately-ai"],
    from: ["ai-writing-tools", "AI Social Media Writing Tools"],
    to: ["ai-social-media-tools", "AI Social Media Content Creation Tools"],
  },
  {
    slugs: ["rytr"],
    from: ["ai-business-tools", "AI Customer Relationship Tools"],
    to: ["ai-writing-tools", "AI Writing Assistants"],
  },
  {
    slugs: ["peppertype-ai"],
    from: ["ai-chatbots-assistants", "AI Writing Assistants"],
    to: ["ai-writing-tools", "AI Writing Assistants"],
  },
];
const ACTOR = "placement-moves-script (owner-approved placement review 2026-12-06)";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const snapshot = arg("--snapshot");
const out = resolve(arg("--out") ?? "db/sync");
const NOW = arg("--now") ?? new Date().toISOString();
if (!snapshot || !existsSync(snapshot)) {
  console.error(
    "Usage: node scripts/db/placement-moves.mjs --snapshot <export.sql | d1.sqlite> [--out dir] [--now ISO]",
  );
  process.exit(2);
}
if (Number.isNaN(Date.parse(NOW))) throw new Error(`--now is not a date: ${NOW}`);

const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys = OFF");
if (snapshot.endsWith(".sql")) db.exec(readFileSync(snapshot, "utf8"));
else {
  db.exec(`ATTACH DATABASE '${resolve(snapshot).replaceAll("'", "''")}' AS src`); // read only: copied into memory
  for (const t of ["categories", "tools", "tool_categories", "meta"]) {
    db.exec(db.prepare(`SELECT sql FROM src.sqlite_master WHERE name = ?`).get(t).sql);
    db.exec(`INSERT INTO main."${t}" SELECT * FROM src."${t}"`);
  }
  db.exec("DETACH DATABASE src");
}

const q = (v) =>
  v === null || v === undefined
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : `'${String(v).replaceAll("'", "''")}'`;
const catId = (slug) => `(SELECT id FROM categories WHERE slug = ${q(slug)})`;
const cat = (slug) =>
  db.prepare("SELECT id, slug, subcategories FROM categories WHERE slug = ?").get(slug);
const fwd = [];
const back = [];
const report = { moved: [], skipped: [], listingsRemoved: [] };

// Declared subcategory lists: add each target name; drop a source name nobody uses any more.
const lists = new Map(); // slug -> { before, names }
const listOf = (slug) => {
  if (!lists.has(slug)) {
    const c = cat(slug);
    if (!c) throw new Error(`category ${slug} not in the snapshot`);
    lists.set(slug, { before: c.subcategories, names: JSON.parse(c.subcategories || "[]") });
  }
  return lists.get(slug);
};

for (const m of MOVES) {
  const [fromCat, fromSub] = m.from;
  const [toCat, toSub] = m.to;
  const toId = cat(toCat)?.id;
  for (const slug of m.slugs) {
    const t = db
      .prepare(
        "SELECT t.id, t.updated_at, c.slug AS cat, t.subcategory AS sub FROM tools t JOIN categories c ON c.id = t.category_id WHERE t.slug = ?",
      )
      .get(slug);
    if (!t || t.cat !== fromCat || t.sub !== fromSub) {
      report.skipped.push(`${slug}: ${t ? `now at ${t.cat} / ${t.sub}` : "not in the snapshot"}`);
      continue;
    }
    const where = `slug = ${q(slug)} AND category_id = ${catId(fromCat)} AND subcategory = ${q(fromSub)}`;
    fwd.push(
      `INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) SELECT ${q(NOW)}, ${q(ACTOR)}, 'tool.update', 'tool', ${q(slug)}, ${q(`Placement: ${fromCat} / ${fromSub} -> ${toCat} / ${toSub}`)} FROM tools WHERE ${where};`,
      `UPDATE tools SET category_id = ${catId(toCat)}, subcategory = ${q(toSub)}, updated_at = ${q(NOW)} WHERE ${where};`,
    );
    back.push(
      `UPDATE tools SET category_id = ${catId(fromCat)}, subcategory = ${q(fromSub)}, updated_at = ${q(t.updated_at)} WHERE slug = ${q(slug)} AND category_id = ${catId(toCat)} AND subcategory = ${q(toSub)};`,
      `INSERT INTO audit_events (at, actor_email, action, entity_type, entity_id, summary) VALUES (${q(NOW)}, ${q(ACTOR)}, 'tool.update', 'tool', ${q(slug)}, ${q(`Placement rollback: back to ${fromCat} / ${fromSub}`)});`,
    );
    const dup = db
      .prepare("SELECT * FROM tool_categories WHERE tool_id = ? AND category_id = ?")
      .get(t.id, toId);
    if (dup) {
      fwd.push(
        `DELETE FROM tool_categories WHERE category_id = ${catId(toCat)} AND tool_id = (SELECT id FROM tools WHERE slug = ${q(slug)} AND category_id = ${catId(toCat)});`,
      );
      const cols = Object.keys(dup);
      back.push(
        `INSERT OR IGNORE INTO tool_categories (${cols.join(", ")}) VALUES (${cols.map((c) => q(dup[c])).join(", ")});`,
      );
      report.listingsRemoved.push(
        `${slug} (secondary listing on ${toCat}${dup.subcategory ? ` / ${dup.subcategory}` : ""})`,
      );
    }
    // keep the in-memory copy current, so "is the source name still used" sees every earlier move
    db.prepare("UPDATE tools SET category_id = ?, subcategory = ? WHERE id = ?").run(
      toId,
      toSub,
      t.id,
    );
    db.prepare("DELETE FROM tool_categories WHERE tool_id = ? AND category_id = ?").run(t.id, toId);
    report.moved.push(`${slug}: ${fromCat} / ${fromSub} -> ${toCat} / ${toSub}`);
    const to = listOf(toCat);
    if (!to.names.includes(toSub)) to.names.push(toSub);
    listOf(fromCat);
  }
}
for (const [slug, l] of lists) {
  const id = cat(slug).id;
  l.names = l.names.filter(
    (n) =>
      db.prepare("SELECT 1 FROM tools WHERE category_id = ? AND subcategory = ?").get(id, n) ||
      db
        .prepare("SELECT 1 FROM tool_categories WHERE category_id = ? AND subcategory = ?")
        .get(id, n) ||
      !MOVES.some((m) => m.from[0] === slug && m.from[1] === n), // only names emptied by these moves are dropped
  );
  const after = JSON.stringify(l.names);
  if (after === l.before) continue;
  fwd.push(
    `UPDATE categories SET subcategories = ${q(after)} WHERE slug = ${q(slug)} AND subcategories = ${q(l.before)};`,
  );
  back.push(
    `UPDATE categories SET subcategories = ${q(l.before)} WHERE slug = ${q(slug)} AND subcategories = ${q(after)};`,
  );
}
const bump = `INSERT INTO meta (key, value, updated_at) VALUES ('catalog_version', ${q(`${NOW}#placement-moves`)}, ${q(NOW)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`;
const version = db.prepare("SELECT value FROM meta WHERE key = 'catalog_version'").get()?.value;
const head = (what) =>
  `-- ${what} Generated by scripts/db/placement-moves.mjs at ${NOW}\n-- from snapshot catalog_version ${version}. NOT APPLIED. Apply on preview first, then production (same file).\n-- Statements are guarded by current values: rows that changed since the snapshot are left alone.\n`;
const day = NOW.slice(0, 10);
writeFileSync(
  join(out, `placement-moves-${day}.sql`),
  `${head("Placement moves before the URL migration.")}\n${[...fwd, bump].join("\n")}\n`,
);
writeFileSync(
  join(out, `placement-moves-${day}.rollback.sql`),
  `${head("ROLLBACK of placement-moves.")}\n${[...back.reverse(), bump].join("\n")}\n`,
);
console.log(
  JSON.stringify(
    {
      snapshotVersion: version,
      ...report,
      categoriesChanged: [...lists]
        .filter(([, l]) => JSON.stringify(l.names) !== l.before)
        .map(([s]) => s),
    },
    null,
    2,
  ),
);

// Scratch-copy validation of the fixed sync (no remote access). Steps match the owner's test list.
//   bun fixtest.ts <repo> <prodx.sqlite> <prev.sqlite> <workdir>
import { Database } from "bun:sqlite";
import { copyFileSync, readFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [repo, prodx, prev, wd] = process.argv.slice(2) as [string, string, string, string];
if (existsSync(wd)) rmSync(wd, { recursive: true });
mkdirSync(wd, { recursive: true });
const SINCE = "9670";
const ok = (name: string, cond: boolean, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!cond) process.exitCode = 1;
};
const sync = (prodFile: string, prevFile: string, out: string, extra: string[] = []) => {
  const r = spawnSync(
    "bun",
    [
      "scripts/db/sync-to-production.mjs",
      "--prod",
      prodFile,
      "--preview",
      prevFile,
      "--since-audit-id",
      SINCE,
      "--out",
      out,
      ...extra,
    ],
    { cwd: repo, encoding: "utf8" },
  );
  return {
    code: r.status,
    out: r.stdout,
    err: r.stderr,
    report:
      existsSync(`${out}/sync-report.json`) && r.status === 0
        ? JSON.parse(readFileSync(`${out}/sync-report.json`, "utf8"))
        : null,
  };
};
const apply = (db: string, sql: string) => {
  const d = new Database(db);
  d.exec("PRAGMA foreign_keys=ON;");
  d.exec(readFileSync(sql, "utf8"));
  d.close();
};
type Value = string | number | null;
type Row = Record<string, Value>;
type Overrides = {
  owned: { slug: string; columns: Record<string, Value> }[];
  held: { slug: string }[];
};
const q = (db: string, s: string, ...a: Value[]) => {
  const d = new Database(db, { readonly: true });
  const r = d.query(s).all(...a);
  d.close();
  return r as Row[];
};
const ovr: Overrides = JSON.parse(
  readFileSync(`${repo}/db/sync/production-overrides.json`, "utf8"),
);

// 1. sync against the production copy
const s1 = sync(prodx, prev, `${wd}/run1`);
ok(
  "1. first sync rehearsal",
  s1.code === 0 && /REHEARSAL OK/.test(s1.out),
  s1.err.trim().slice(0, 200),
);
const rep = s1.report;
console.log(
  "   run 1:",
  JSON.stringify({
    toolUpdates: rep.toolUpdates,
    memAdd: rep.memAdd,
    memDel: rep.memDel,
    redAdd: rep.redAdd,
    redRepoint: rep.redRepoint,
    historyRows: rep.historyRows,
    historyAlreadyOnProduction: rep.historyAlreadyOnProduction,
    auditRows: rep.auditRows,
    auditSkipped: rep.auditSkipped,
    owned: rep.owned.length,
    held: rep.held.length,
  }),
);
const post = `${wd}/post.sqlite`;
copyFileSync(prodx, post);
apply(post, `${wd}/run1/sync.sql`);

// 2. every approved preview change applied: each tool now equals preview except owned columns / held tools
const heldSlugs = new Set(ovr.held.map((h) => h.slug));
const owned = new Map(ovr.owned.map((o) => [o.slug, Object.keys(o.columns)]));
const P = new Map(q(post, "SELECT * FROM tools").map((r) => [r.id, r]));
const V = q(prev, "SELECT * FROM tools");
const X = new Map(q(prodx, "SELECT * FROM tools").map((r) => [r.id, r]));
const notApplied: string[] = [];
for (const v of V) {
  if (heldSlugs.has(v.slug)) continue;
  const p = P.get(v.id)!;
  const cols = Object.keys(v).filter(
    (c) => c !== "updated_at" && !(owned.get(v.slug) ?? []).includes(c) && v[c] !== p[c],
  );
  if (cols.length) notApplied.push(`${v.slug}:${cols.join(",")}`);
}
ok(
  "2. all approved preview changes applied (every non-held tool equals preview outside owned columns)",
  notApplied.length === 0,
  notApplied.slice(0, 5).join(" "),
);
const changed = V.filter((v) => {
  const x = X.get(v.id)!;
  return Object.keys(v).some((c) => c !== "id" && x[c] !== P.get(v.id)![c]);
}).length;
ok("2b. 131 tools changed (164 audit total - 12 owned - 21 held)", changed === 131, `${changed}`);
const sameAs = (a: string, b: string, s: string) =>
  JSON.stringify(q(a, s)) === JSON.stringify(q(b, s));
ok(
  "2c. memberships = preview (outside held tools)",
  sameAs(
    post,
    prev,
    "SELECT tool_id, category_id, subcategory, sort_order FROM tool_categories ORDER BY 1,2",
  ),
);
ok(
  "2d. redirects = preview",
  sameAs(post, prev, "SELECT old_slug, tool_id FROM tool_redirects ORDER BY 1"),
);

// 3/4. owned edits intact, Smart Copy draft
for (const o of ovr.owned) {
  const r = q(post, "SELECT * FROM tools WHERE slug = ?", o.slug)[0];
  const x = q(prodx, "SELECT * FROM tools WHERE slug = ?", o.slug)[0];
  const good =
    Object.entries(o.columns).every(([c, val]) => r[c] === val && r[c] === x[c]) &&
    r.updated_at === x.updated_at;
  ok(
    `3. ${o.slug} unchanged on production`,
    good,
    Object.keys(o.columns)
      .map((c) => `${c}=${r[c]}`)
      .join(" "),
  );
}
const sc = q(post, "SELECT status, indexing, needs_review FROM tools WHERE slug='smart-copy'")[0];
ok(
  "4. Smart Copy stays draft (not republished)",
  sc.status === "draft" && sc.indexing === "noindex" && sc.needs_review === 1,
  JSON.stringify(sc),
);
const heldChanged = ovr.held.filter(
  (h) =>
    JSON.stringify(q(post, "SELECT * FROM tools WHERE slug=?", h.slug)) !==
    JSON.stringify(q(prodx, "SELECT * FROM tools WHERE slug=?", h.slug)),
);
ok(
  "4b. 21 held review-draft tools unchanged on production",
  heldChanged.length === 0 && ovr.held.length === 21,
  heldChanged.map((h) => h.slug).join(","),
);
const draftAudit = q(
  post,
  "SELECT count(*) n FROM audit_events WHERE action='tool.review_draft' AND at > '2026-11-25'",
)[0].n;
ok("4c. no review-draft audit rows copied", draftAudit === 0, `${draftAudit}`);
const otherAudit = q(
  post,
  "SELECT count(*) n FROM audit_events WHERE entity_type NOT IN ('tool','catalog') AND at > '2026-11-25'",
)[0].n;
ok("4d. no agent/page test audit rows copied", otherAudit === 0, `${otherAudit}`);

// 5/6. history
ok(
  "5. existing production review history preserved (918 rows identical)",
  sameAs(post, prodx, "SELECT * FROM tool_review_history ORDER BY id"),
);
ok(
  "6. only missing history inserted (none missing in this release)",
  rep.historyRows === 0 && rep.historyAlreadyOnProduction === 918,
);

// 7. second run: idempotent
const s2 = sync(post, prev, `${wd}/run2`);
const sql2 = readFileSync(`${wd}/run2/sync.sql`, "utf8").trim();
ok(
  "7. second run writes nothing",
  s2.code === 0 && /REHEARSAL OK/.test(s2.out) && sql2 === "" && s2.report.toolUpdates === 0,
  `exit ${s2.code}, ${sql2.split("\n").filter(Boolean).length} statements ${s2.err.trim().slice(0, 150)}`,
);

// 8. rollback restores exactly
const rb = `${wd}/rolledback.sqlite`;
copyFileSync(post, rb);
apply(rb, `${wd}/run1/sync-rollback.sql`);
for (const [n, s] of [
  ["tools", "SELECT * FROM tools ORDER BY id"],
  ["memberships", "SELECT * FROM tool_categories ORDER BY tool_id, category_id"],
  ["redirects", "SELECT * FROM tool_redirects ORDER BY old_slug"],
  ["history", "SELECT * FROM tool_review_history ORDER BY id"],
  ["audit", "SELECT * FROM audit_events ORDER BY id"],
  ["meta", "SELECT * FROM meta ORDER BY key"],
] as const)
  ok(`8. rollback restores ${n} exactly`, sameAs(rb, prodx, s));

// 9. integrity
for (const f of [post, rb])
  ok(
    `9. integrity ${f.split(/[\\/]/).pop()}`,
    q(f, "PRAGMA integrity_check")[0].integrity_check === "ok" &&
      q(f, "PRAGMA foreign_key_check").length === 0,
  );

// Extra: incremental history with a production-only row and a new preview row; rollback deletes only the new one
const p2 = `${wd}/prod-hist.sqlite`,
  v2 = `${wd}/prev-hist.sqlite`;
copyFileSync(prodx, p2);
copyFileSync(prev, v2);
{
  const pr = new Database(p2);
  const tool = pr.query("SELECT id, slug FROM tools WHERE slug='chatgpt'").get() as {
    id: string;
    slug: string;
  };
  pr.run(
    "INSERT INTO tool_review_history (id, tool_id, slug, at, actor_email, action, before, after) VALUES (5000, ?, ?, '2026-11-26T00:00:00Z', 'owner@prod', 'approve', '{}', '{}')",
    [tool.id, tool.slug],
  );
  pr.close();
  const pv = new Database(v2);
  pv.run(
    "INSERT INTO tool_review_history (id, tool_id, slug, at, actor_email, action, before, after) VALUES (919, ?, ?, '2026-11-29T00:00:00Z', 'editor@preview', 'approve', '{}', '{}')",
    [tool.id, tool.slug],
  );
  pv.close();
}
const s3 = sync(p2, v2, `${wd}/run3`);
ok(
  "x1. incremental history: 1 inserted, 918 already there, production-only row kept",
  s3.code === 0 &&
    s3.report.historyRows === 1 &&
    s3.report.historyAlreadyOnProduction === 918 &&
    s3.report.check.historyProductionRowsUnchanged &&
    s3.report.check.rollbackRestoresHistory,
  s3.err.trim().slice(0, 150),
);
const rbsql = readFileSync(`${wd}/run3/sync-rollback.sql`, "utf8");
ok(
  "x2. rollback deletes only the inserted id (no blanket DELETE)",
  /DELETE FROM tool_review_history WHERE id = 919;/.test(rbsql) &&
    !/DELETE FROM tool_review_history;/.test(rbsql),
);
// collision: same id, different content -> stop
{
  const pr = new Database(p2);
  pr.run(
    "INSERT INTO tool_review_history (id, tool_id, slug, at, actor_email, action, before, after) SELECT 919, tool_id, slug, '2026-11-27T00:00:00Z', 'owner@prod', 'revert', '{}', '{}' FROM tool_review_history WHERE id = 5000",
  );
  pr.close();
}
const s4 = sync(p2, v2, `${wd}/run4`);
ok(
  "x3. history id collision stops the sync",
  s4.code === 2 && /differs between production and preview/.test(s4.err),
  s4.err.trim().slice(0, 120),
);
// unrecorded production edit after the last release sync -> stop
const p5 = `${wd}/prod-edit.sqlite`;
copyFileSync(prodx, p5);
{
  const pr = new Database(p5);
  pr.run(
    "UPDATE tools SET url = 'https://jasper.ai/?via=x', updated_at = '2026-11-28T10:00:00Z' WHERE slug = 'jasper'",
  );
  pr.close();
}
const s5 = sync(p5, prev, `${wd}/run5`);
ok(
  "x4. unrecorded production edit stops the sync",
  s5.code === 2 && /not in the overrides file: jasper/.test(s5.err),
  s5.err.trim().slice(0, 160),
);
// production changed an owned value again -> production still wins, reported
const p6 = `${wd}/prod-owned2.sqlite`;
copyFileSync(prodx, p6);
{
  const pr = new Database(p6);
  pr.run("UPDATE tools SET url = 'https://rytr.me/?via=new' WHERE slug = 'rytr'");
  pr.close();
}
const s6 = sync(p6, prev, `${wd}/run6`);
const ry = s6.report?.owned.find((o: { slug: string }) => o.slug === "rytr");
ok(
  "x5. owned value changed again on production: kept and reported",
  s6.code === 0 &&
    ry?.kept.url === "https://rytr.me/?via=new" &&
    ry.productionChangedSinceRecord.includes("url"),
  s6.err.trim().slice(0, 120),
);

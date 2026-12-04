# Release blockers B1 and B2: fixed and validated (2026-11-30)

Scope: the preview → production catalogue sync only.

Everything was tested on scratch copies:

- the latest production export (2026-11-25), plus migrations 0012–0018 and the content seeds;
- the preview backup taken before Class C, plus `c10-apply.sql`.

Nothing was done remotely: no production or preview database access, no deploy, commit, push or merge. Cloudflare
settings and secrets are untouched.

## Files changed

| File                                                                        | Change                                                                                                                                               |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/db/sync-to-production.mjs` (modified, +198 / −44)                  | Incremental review history, the overrides file, a stop on unrecorded production edits, idempotent audit rows and version bump, new rehearsal checks. |
| `db/sync/production-overrides.json` (new)                                   | The 12 production-owned edits (with the original production and preview values) and the 21 held review-draft tools.                                  |
| `docs/drafts/release-readiness-2026-11-29/sync-fix-test.ts` (new)           | The validation script (scratch copies only); `sync-fix-test-result.txt` is its output.                                                               |
| This report, `RELEASE-READINESS-REPORT.md`, `PROJECT_COMPLETION_ROADMAP.md` | Documentation.                                                                                                                                       |

Nothing else changed. The CTA restyle, Blog Automation, catalogue data and Admin drafts are not touched.

## B1: review history is now incremental

**Before:**

- the script stopped with `production tool_review_history is not empty`;
- its rollback was `DELETE FROM tool_review_history;`.

**Now:**

- Production's history rows are never updated or deleted.
- A preview row is inserted only when production lacks its `id`.
- The same `id` with the same content is skipped and counted as "already on production".
- The same `id` with **different** content means a review action was taken on production. The sync **stops** and asks
  for a manual decision; it does not overwrite.
- History rows of held tools are not copied.
- The rollback deletes **only the ids this sync inserted** (`DELETE … WHERE id = <n>`, one per row).
- Audit rows are copied only:
  - for tools and the catalogue (preview Admin tests of agents and pages are not copied);
  - never for a held tool;
  - never when production already has an identical row (same time, actor, action, entity and summary).
- The `catalog.release_sync` row and the `catalog_version` bump are written only when data changed.

So a second run on the synced database writes **nothing**.

New rehearsal checks, all required for `REHEARSAL OK`:

- `historyProductionRowsUnchanged`
- `historyPreviewRowsPresent`
- `historyOnlyMissingInserted`
- `rollbackRestoresHistory`

## B2: how the 12 production edits are represented and protected

`db/sync/production-overrides.json` is read on every sync, by default; `--overrides <file>` picks another file.

**`owned`: columns whose production value wins.** Each entry records:

- the slug;
- the column(s) and the value production holds;
- the preview value at the time of recording (`preview_at_record`);
- when it was changed on production;
- why.

The entries:

| Tool                     | Column               | Production (kept)                                                  | Preview (not synced)                  |
| ------------------------ | -------------------- | ------------------------------------------------------------------ | ------------------------------------- |
| Rytr                     | url                  | `https://rytr.me/?via=tryaitools-io`                               | `https://rytr.me`                     |
| NeuronWriter             | url                  | `https://app.neuronwriter.com/ar/b66598af117aed238a8e4c1a438d5e07` | `https://neuronwriter.com`            |
| ElevenLabs               | url                  | `https://try.elevenlabs.io/zhk5bv5pelco`                           | `https://elevenlabs.io`               |
| ElevenLabs Sound Effects | url                  | `https://try.elevenlabs.io/zhk5bv5pelco`                           | `https://elevenlabs.io/sound-effects` |
| ElevenLabs Voice Cloning | url                  | `https://try.elevenlabs.io/zhk5bv5pelco`                           | `https://elevenlabs.io`               |
| Outranking               | url                  | `https://outrank.so/?via=tryai`                                    | `https://www.outranking.io`           |
| Dashword                 | url                  | `https://www.dashword.com/go/MTU5NP`                               | `https://dashword.com`                |
| Dashword SEO             | url                  | `https://www.dashword.com/go/MTU5NP`                               | `https://dashword.com`                |
| Ocoya                    | url                  | `https://www.ocoya.com/?via=tryai`                                 | `https://www.ocoya.com`               |
| Writecream               | url                  | `https://www.writecream.com/?gr_pk=4Yrp`                           | `https://www.writecream.com`          |
| Smartlead.ai             | url                  | `https://smartlead.ai/?via=tryai`                                  | `https://smartlead.ai`                |
| Smart Copy               | status, needs_review | `draft`, `1`                                                       | `published`, `0`                      |

All 12 were changed by the owner in the live Admin on 2026-11-23, between 09:01 and 11:38 UTC.

How the sync treats them:

- **The production value always wins**, even if production changed again since it was recorded. That case is reported
  as `productionChangedSinceRecord`.
- If nothing else differs for the tool, production's `updated_at` is kept too, so the protected edit produces no
  UPDATE at all.
- If preview later gets the same value, the entry is reported as `previewNowEqual` and can be deleted from the file.
- I did **not** copy these values to preview. The file is the record of both sides, so nothing on preview changed.

**Future syncs** report these 12 as expected ("owned: 12"), not as conflicts. A **new** production edit made after
the last `catalog.release_sync` that is in neither list makes the sync **stop**. The message names the tool:
`production edits since the last release sync (…) are not in the overrides file: <slug>`. A live edit can no longer
be overwritten silently.

**`held`: preview changes not approved for production.** These are the 21 tools whose only preview changes are your
Admin review drafts: `review_status`, `review_draft`, `review_notes`, `url_status`, `url_checked_at`:

> hemingway-editor, fotor-ai-image-generator, google-veo-3, renderforest-video-design, hitpaw-voice-changer, tuneflow,
> clickup-ai, google-gemini-code-assist, hubspot-content-assistant, marketo-engage, visily, relume-ai, khoros,
> brandwatch, tableau, zety, visualcv, udemy, khan-academy, keepa, trendhunter

For these tools, production keeps the whole tool row, its memberships and its history, and their 21 audit rows are not
copied. To release them later, after approval, delete the entries from the file.

## Before / after sync results (same scratch inputs)

|                          | Old script               | Audit rehearsal (history patch only)                       | **Fixed script**                                         |
| ------------------------ | ------------------------ | ---------------------------------------------------------- | -------------------------------------------------------- |
| Runs                     | stops: history not empty | REHEARSAL OK                                               | **REHEARSAL OK**                                         |
| Tool updates             | —                        | 164                                                        | **131** (164 − 12 owned − 21 held)                       |
| 12 production edits      | —                        | **reverted** (affiliate URLs lost, Smart Copy republished) | **kept**                                                 |
| 21 review drafts         | —                        | sent to production                                         | **held**                                                 |
| Memberships (add/remove) | —                        | 2 / 3                                                      | 2 / 3                                                    |
| Redirects (add/re-point) | —                        | 5 / 3                                                      | 5 / 3                                                    |
| History rows inserted    | —                        | 0 (918 already there)                                      | 0 (918 already there)                                    |
| Audit rows               | —                        | 166                                                        | **135** (skipped: 11 agent/page tests, 21 review drafts) |
| Second run               | —                        | not idempotent (audit rows again, new version bump)        | **0 statements**                                         |

What the 131 tool updates contain (all owner-approved):

| Change                                                                           | Tools   |
| -------------------------------------------------------------------------------- | ------- |
| 6 safe URL fixes                                                                 | 6       |
| Cleanup decisions 1/3/4/5: 31 unpublished, 5 rebrands, 8 archived                | 44      |
| 5 merges plus the Publer URL                                                     | 6       |
| 54 Class E listings to draft                                                     | 54      |
| 12 Class D→E listings to draft                                                   | 12      |
| 10 Class C descriptions (AdaptiveU also has its safe URL fix, so it counts once) | 9       |
| **Total**                                                                        | **131** |

**Predicted production after the sync:**

- tools: 1,434 published (781 indexed), 143 draft (including Smart Copy), 658 archived;
- 650 redirects;
- 918 review history rows, unchanged.

## Test results

**Sync validation** (`sync-fix-test.ts`): **37/37 PASS**.

| #   | Check                                                                                                                                                   | Result                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 1   | Sync against the production copy                                                                                                                        | REHEARSAL OK                            |
| 2   | Every approved preview change applied: each non-held tool equals preview outside the owned columns; memberships and redirects equal preview             | PASS (131 tools)                        |
| 3   | 12 production edits intact, including `updated_at`                                                                                                      | PASS ×12                                |
| 4   | Smart Copy is `draft` / `noindex` / needs_review 1; the 21 held tools are byte-identical to production; no review-draft or agent/page audit rows copied | PASS                                    |
| 5   | Existing review history preserved (918 rows identical)                                                                                                  | PASS                                    |
| 6   | Only missing history inserted                                                                                                                           | PASS (0 missing this release)           |
| 7   | Second run on the synced copy                                                                                                                           | PASS: REHEARSAL OK, **0 statements**    |
| 8   | Rollback restores tools, memberships, redirects, history, audit and meta exactly                                                                        | PASS ×6                                 |
| 9   | Integrity and foreign keys, after the sync and after the rollback                                                                                       | PASS ×2                                 |
| x1  | Production-only history row (id 5000) plus a new preview row (id 919)                                                                                   | 1 inserted, 918 skipped, 5000 untouched |
| x2  | The rollback deletes only id 919, with no blanket `DELETE`                                                                                              | PASS                                    |
| x3  | History id collision (same id, different content)                                                                                                       | sync stops (exit 2)                     |
| x4  | Unrecorded production edit (Jasper URL changed after the last release sync)                                                                             | sync stops (exit 2), naming `jasper`    |
| x5  | Owned value changed again on production (Rytr)                                                                                                          | production value kept and reported      |

The suite, typecheck, lint and build results are in §"Checks" below.

## Rollback procedure

1. **Before the sync:** keep the step-1 production export and the Time Travel bookmark (release runbook §7).
2. **Catalogue:** `wrangler d1 execute tryaitools-production --remote … --file <out>/sync-rollback.sql --yes`.
   - It restores every changed tool column (guarded by the post-sync `updated_at`), memberships, redirects and the
     catalogue version.
   - It removes the audit rows added after production's previous maximum id, and only the history ids this sync
     inserted.
   - Rehearsed: exact on all six tables.
3. **Everything:** Time Travel to the bookmark, or import the step-1 export.

Production's review history and the 12 owned edits are never touched by the sync, so no rollback step is needed for
them.

## Checks

See the updated `RELEASE-READINESS-REPORT.md` (§1 and §2) for the final numbers of the test suite, typecheck, lint and
the predicted production build after this fix.

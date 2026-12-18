# 07 Owner View — build board

Plan: `07-owner-view-plan.md`. Spec: `docs/specs/07_Owner_View_Spec_v0.9.7.md` (§21: QA round 3 rulings; §20: QA round 2 rulings; §19: v0.9.5; §18: QA round 1 rulings; §17: v0.9.3 resolutions; §16 maps v0.9.2 to batches). Branch: **`build/07-owner-view`** (from `review/07-owner-view` @ `f10356d`, base `main` @ `a5a2334`). Foundation **v1.19** (owner 2026-12-12: rows F-1 hub reset 503, F-2 `PAYLOAD_TOO_LARGE` 413).

> **Status (newest first):**
> - 2026-12-15: **QA round 5 merge pass (v0.9.9 §23)**: QA5 passed the merge bar (0 BLOCKER / 0 MAJOR). Q-22 (lead): reproduced on new data (RemoveItems entries [part, deal]; a part voided before its deal is removed) → the fold joins a part to its deal's row whatever the order or action; gate 38 green, pushed `b04e40e0`, gate.yml run 49374233842 green (19 jobs). Lane D @ `0c06690b` (Q07-84 no-break space + isolate margin + audit check 7, Q07-91, 92, 93, 94, 95, 96, 97; shots + INDEX regenerated; audit 216/216; CI run 49377283835 green) merged. Waiting: PR #707 → merge `module-02b-tk` + the three checks; then the kit's parity + shots glance; then build/07-owner-view and the PR to main (owner approves).
> - 2026-12-14: **QA round 4 (v0.9.8 §22)** on `build/07-qa1-fix`. Server (lead): Q07-76 deal = one void row, Q-21 bills sum to the report, Q-17 set-aside retry 5 min, Q07-77 / Q-18 400s, Q07-19 no invented date; Q-19 needed no change (guard test). Push zone field: `utc_offset_ms` stands (owner; §22's "hub_tz" corrected at the next bump). Gate 36 green, pushed `c61c36fb`, CI green (21 jobs). Lane D @ `690a570c` (Q07-74, 75, 71, 58, 78–90 client items, Q07-19 card, audit: text-overlap / edge / clip checks, Q07-85 fixtures, new states, 216 pass, shots + INDEX regenerated; CI run 49271821249 green) merged (fast-forward). **Both halves green: ready for QA round 5.**
> - 2026-12-14: **Owner layout audit in the kiosk lane set** (owner 2026-12-14): `e2e-shard.mjs` places `owner-audit` like a file (LPT; today kiosk 6/6); `gate.yml` e2e and `lane-e2e.yml` run it after that shard's files, no new job. First CI run (`64a460b9`): 184 passed, 52.4 s → `e2e-timings.json` kiosk `owner-audit: 52.4`, plus the missing `07-owner-view.spec.ts: 1.0` (G-9, never added). The hub-page e2e expected the newest session on Home and had failed in CI since the QA1 fix; it now reads the whole date (Rs 3,500, v0.9.4 Q07-50), fixed in `64a460b9`. One kiosk 2/6 failure in that run, `05-desk-qa6-screens.spec.ts:223` (05, untouched by 07): 3/3 passed locally, flake. **Ready for QA round 4.**
> - 2026-12-14: **QA round 3 (v0.9.7 §21), server half** on `build/07-qa1-fix`: Q07-63 staff takings net, Q07-65 per-branch dates (+ `previous=true`), Q07-66 open_as_of on store/confirm, Q07-68 after-print removal by bill key (05 helper), Q07-69 earlier-hub now, Q07-19 push zone + last_push_at (owner ruling). Gate 31 green, pushed `807e1d81`. Lane D @ `0bf9f8c4` (all QA3 client items + the layout audit, `playwright.owner-audit.config.ts`: 184 pages, 4 sizes × en/ur, 57 s, not in the lane set; shots in `docs/design/handoff/07-owner-view/build-shots/`) merged (fast-forward); gate 32 green (1303 files, 12,983 tests); the audit re-run by the lead: 184 passed. **Both halves green: ready for QA round 4.**
> - 2026-12-13: **QA round 2 (v0.9.6 §20), server half** on `build/07-qa1-fix`: Q07-51 open_as_of follows the held version + set-aside retry on a new hash (`742451f8`), Q07-60/62 tile + reset banner (`9f81201b`), Q-3 hub as-of = last check (`da5e4713`), Q07-1 item `status` (`3dfa2e3b`), Q-5 after-print removals (`f278021f`), Q-2 `hub_replaced` (owner option A; `38c5ae36`, client wiring `2715fb1f`). Lane D: the client findings. Q07-10 deferred for the pilot. Card fields `not_closed_earlier_hub` / `synced` for lane D (`59379a41`); gate 29 green, pushed. Lane D @ `73db62e8` (all QA2 client items) merged (fast-forward); gate 30 green (1303 files, 12,953 tests). **Both halves green: ready for QA round 3.**
> - 2026-12-13: **v0.9.5 (§19)** server half pushed `76bdef60` (gate 25 green): 50 rule rows, `not_live` on every view head, `weighed?: true` item rows. Lane D: 12 + "N more", help texts (done locally), needs-a-Reset on every view, "N orders". Lane D @ `2e93fd68` merged (12 + "N more", help texts, "N orders", needs-a-Reset on every view); gate 26 green (1302 files, 12,909 tests). **Both halves green: ready for QA round 2.**
> - 2026-12-13: **QA round 1 final (v0.9.4), server half built** on `build/07-qa1-fix`: Q07-47 restore detection (`hub_seq`, `max_hub_seq`, sticky `needs_reset`; ingest 2a = 2 statements; drill 3 = the QA drill), Q07-48 `earlier_hub` vs the sync generation, Q07-44 data-time `as_of` + `not_live_since` and cloud `now` stopping when not live, Q07-40 tax lines 1:1, Q07-5/26/50 Home whole date / session alone / Yesterday = previous date merged, Q07-41 pinned (server already 0), Q07-49 Reset with an ended sign-in, Q07-31 12-hour tile. Lane D briefed with the client findings and the new fields. Then Q07-36, Q07-17, Q07-42 (server) and lane D @ `acd509cd1` merged; gate 22 green, pushed `7c556ec6`. Lane D @ `97e0ac96` merged (Q07-44 data time, Q07-45 sheet + needs_reset, Q07-42/46/18 cards, Q07-26 one-session, Q07-20/50 Yesterday incl. the weekday fix, Q07-19, Q07-40 tax line names); gate 23 green (1302 files, 12,896 tests), pushed `54f2af8f`. **Both halves green: ready for QA round 2.** Open with the owner: Q07-23, Q07-43, leak.help wording.
> - 2026-12-13: owner: Q07-2 a person in no branch is seen only by a full-tenant owner (built, list still 7 statements); Q07-8 confirmed by the Z, client only (lane D: show `cash.shifts[].state` as sent). More round-1 findings come with the final report; nothing beyond the brief started.
> - 2026-12-13: **QA round 1 fix pass** on `build/07-qa1-fix` (rulings: the plan's QA round 1 table). Lead (server) done: Q07-2 staff reads follow the token's branches (`4046bb08`), Q07-10 the refresh grace never serves a successor revoked by sign-out (`ef63c830`), Q07-31 tile "· last sent HH:MM" (`0c9b80ab`), Q07-1 server half + Q07-9 `items_meta` (`6a04fc60`; Food cost counts open-bill units the same way → keep + label), Q07-7 range baselines from the whole pool (`e30ab85e`), no fiscal row without an adapter (`ea02e39f`). Lane D: the client items on `build/07-qa1-fix-screens`. Q07-8 waits for the QA operator's Z. No merge into `build/07-owner-view` until QA round 2 passes.
> - 2026-12-12: owner: the All-branches adapter's top-level `utc_offset_ms` removed (`adb2f320`; the per-card offset stays). **07 waits for the owner's manual checks (`07-manual-checks.md`) and sign-off.**
> - 2026-12-12: batch 7 built: 7.2 (the restore drill's screen half in `restore-drills.int.test.ts`; the internet cut and restore on real boxes are `07-manual-checks.md` checks 3–5, the hub page cut is in the 7.1 e2e), 7.3 (P1 / P2 perf files, not run: pilot only), 7.4 (`07-manual-checks.md`, the DoD table and T-row map below). Merge follow-ups: lane D's `admin.owner` keys (each side dropped a copy), the contract test on `{ building, view }`, All-branches fixtures with lane C's required card `utc_offset_ms` (gate 14 typecheck). Runbook: the Reset button is on the hub admin home.
> - 2026-12-12: lane C `7b24f1f` (All-branches cards carry `utc_offset_ms`) and lane D `aecff25` (adapters on the real read shapes, no-data state, Urdu helpers) merged. Lane D fixed the same three things as the lead (day-list parser, `/admin` back link, urdu-todo list): one version of each kept (lane D's parser and tests, one urdu-todo table of 51 lane D keys + 2 hub keys, no duplicates); the adapter contract test stays green on lane D's `{ building, view }` shapes. G-9: `07-` joins the lane pre-push e2e set (`tools/ci/e2e-shard.mjs`, both workflows; no new job). D-1: the day list names the day report number, the unused `owner_view.picker.first` ('closed {t}') dropped.
> - 2026-12-12: batch 7.1 built: `apps/client/e2e/07-owner-view.spec.ts` (kiosk; own in-process hub + fake owner cloud): tile Starting → Up to date, Home / Sales / Leakage, day picker, Reset (generation 2), cloud cut → Offline since + Reset disabled, cloud back. It found lane D's back link to `/admin/` (404; the hub admin home is `/admin`), fixed. The file goes into `tools/ci/e2e-timings.json` after its first CI run; joining the lane pre-push set: G-9 (yes).
> - 2026-12-12: lane C reads (`build/07-owner-view-cloud-reads` @ `9022ad81`) and lane D screens (`build/07-owner-view-screens` @ `c45f57fb`) merged; the batch-4 page shell went, the hub serves lane D's `admin-owner` bundle. G-8 built (`stale_count`). T20 end to end (hub owner-home = cloud home after a push) and the adapter contract (both adapters on the real routes) added; the contract found `dayRowsOf` reading `{ days }` while both routes answer `{ sessions }` (fixed). Urdu build drafts (53) listed in `docs/design/handoff/07-owner-view/urdu-todo.md`. `05-desk-qa17.spec.ts:126` rerun locally: green (2/2).
> - 2026-12-12: batch 5 hub half (task 5.5) built: worker step 3 push against `OwnerPushRequest` / `OwnerPushResponse` (`@pos/events`), the full §7.2 response table, set-aside retry at start + every 24 h; T14 (push table + mutex), T18b restore drills against the real cloud. G-8 open (the stale hint has no field in `owner-sync-status`).
> - 2026-12-12: batch 4 (tasks 4.1–4.5) built: hub reads (2 statements each, owner-home brings the previous closed session + baselines in one statement), FIFO mutex + `POST /admin/owner-sync/reset` (27 statements), the worker steps 0–2, page wiring (tile, Reset button, `/admin/owner/` shell), runbook. Lane C (`build/07-owner-view-cloud` @ `4084f0c8`) merged.
> - 2026-12-12: spec **v0.9.3** (`dd0d8221`) merged; lane B (`build/07-owner-view-compose` @ `4c8f0819`) merged, gate green, pushed (`21a54f93`). v0.9.3 batch-2 amendments built: comp `by_reason` = `comp_category`; G-7 cooked waste → `waste.unvalued_count`.
> - 2026-12-12: batch 2 (tasks 2.1–2.5) built: `readOwnerInputs` (reads 0–13 on `ownerReadDb`, one snapshot) and `foldOwnerDay` (money, clock-hour buckets, items = Food cost, leakage, cash, waste, live). Build pins closed 12 / open 21. G-6 answered (read 9 reads 5 actions); G-7 open (default built, owner to confirm).
> - 2026-12-12: design hand-off signed off (direction C, `588a037`; SIGNOFF `66f972dd`). Batch 6 colour rule: `pulse-07-owner.css` with the `--ov-*` tokens from `tokens.css` vars only, guarded by `css-tokens.test.ts`.
> - 2026-12-12: spec **v0.9.2** (`81dc0be5`) merged in with the design hand-off (`f461a4fa`). Batch 1 amended in place: 0044 `last_ok_at`; OwnerDay `utc_offset_ms`, void `after_print*`, open-bill `ref` / `due_minor`, `fiscal.acked`, `seating:` refs. Plan updated (v0.9.2 table).
> - 2026-12-11: batch 1b (tasks 1.6–1.10) built: Foundation v1.19 + `PAYLOAD_TOO_LARGE`, hub migration 0044 + `ownerReadDb`, `OwnerDaySchemaV1` + hash, `OwnerSyncReset` + audit action, README row 07 + this board.
> - 2026-12-11: batch 1a (tasks 1.1–1.5) built and pushed: 05 patch (§4.3 all rows, ZReportIssued schema rows, T27), 08 `foodCostDayFrom`.
> - 2026-12-11: plan approved by owner (G-1 – G-4 answered).

## G-rows (owner answers 2026-12-11 / 12)

| # | Question | Answer |
|---|---|---|
| G-1 | Foundation §6.2: 503 is cloud only; the 07 hub reset route returns 503 when the cloud is down | **Foundation v1.19** (owner ruling 2026-12-12): one "⚠️ Changed by 07 v0.9.1 §6.2" marker; `PAYLOAD_TOO_LARGE` (413) in v1.19 too. Task 1.6 |
| G-2 | `CLAUDE.md` names foundation v1.15 | Not touched by 07; the owner updates its foundation line |
| G-3 | Cloud migration number | **0030** now; renumbered at merge if another lands first |
| G-4 | No restore runbook yet (06) | Task 4.5 creates `docs/runbooks/owner-sync.md` |
| G-6 | §7.1 read 9 reads `item_removed` and `order_cancelled`, but §3.4 names no kind they feed | **Owner 2026-12-12:** they feed no leak (nothing cooked or charged; 05's report doesn't count them, `reports.ts:189`). Dropped from read 9's filter (5 actions, still 1 statement). Spec §7.1 read 9 list at the next bump |
| G-7 | §3.4 waste "Σ waste value (read 11)": raw waste froze a unit cost, cooked waste froze none (08 S11: valued at close) | **Owner, spec v0.9.3:** raw = qty × frozen µ-minor cost, half up; cooked adds 0 and 1 to `waste.unvalued_count` (optional), never shown as Rs 0 |
| G-8 | §7.2: on `stale` "the hub admin status says 'Owner sync may need Reset (was this hub restored?)'", but `owner-sync-status` (§6.1) returns only `set_aside` (a count), and `STALE` is one of several set-aside codes | **Owner 2026-12-12:** `owner-sync-status` also returns `stale_count` (the same COUNT statement, still 2); the tile shows "Owner sync may need Reset (was this hub restored?)" when `stale_count` > 0, else "N days not accepted". Stored code is `STALE` (§7.2). Spec §6.1 row at the next bump |
| G-9 | Does `07-owner-view.spec.ts` join the lane pre-push e2e set? | **Owner 2026-12-12:** yes, prefix `07-` in gate.yml + lane-e2e.yml (via `tools/ci/e2e-shard.mjs`); its time into `tools/ci/e2e-timings.json` after the first CI run; no new job |
| D-1 | Lane D: the reads send no close time for "1st day on this date · closed {t}" | **Owner 2026-12-12:** no spec change; the day list names the day report number (DR-0002), as the desk does; the closed-time string is dropped |
| G-5 | §5.3 `items` needs `category_id`, but Food cost also lists deals (no category) | **Owner 2026-12-12:** deals stay in `items` as Food cost returns them; `item_id` or `deal_id`, `category_id` null for a deal, grouped under "Deals". Spec §5.3 at the next bump. Built with Food cost's `line_kind` as the row key (an item and an option child can share an id) |

## Numbers taken

| What | Value |
|---|---|
| Hub migration | `0044_owner_view.sql` (newest on base `0043_inventory.sql`) |
| Cloud migration | `0030` (batch 5) |
| Foundation | v1.19 |
| Event | `OwnerSyncReset` v1 (fixtures 101 → 102) |
| Client audit filter | 80 → 81 actions (`owner_sync_reset`) |
| Audit action | `owner_sync_reset` |

## Definition of Done (§12.1) and the T-row → test file map (plan 7.4)

| §12.1 item | State |
|---|---|
| Every §10.1 test passes in the gate | Built and green (map below) |
| P1 and P2 recorded on the pilot hardware | Written (`apps/hub/test/owner-view/{open-build,range-read}.perf.test.ts`), **not run**: owner, `07-manual-checks.md` check 6 |
| Every statement pin holds; whole-append pins unchanged | Build closed 12 / open 21; push 3; hub reads 2; reset 27 (append 25 + 2); cloud ingest 3, reset 1, reads per §12.2 |
| Owner phone walkthrough over mobile data, hub and cloud, real pilot data | Owner: `07-manual-checks.md` checks 1–5 |
| README row 07; 05 patch row; foundation §6.2 `PAYLOAD_TOO_LARGE` | Done (task 1.6, 1.10; foundation v1.19). Row 07 → **Implemented** after the owner's sign-off |
| Restore runbook: "after restoring a hub DB, press Reset owner sync" | `docs/runbooks/owner-sync.md` |

| T | Test files |
|---|---|
| T1 | `apps/hub/test/owner-view/build-closed.int.test.ts`, `build-open.int.test.ts` |
| T2 | `apps/hub/test/owner-view/build-items.int.test.ts` |
| T3 | `apps/hub/test/owner-view/build-leaks.int.test.ts`, `packages/domain/src/owner-view/fold-leaks.test.ts` |
| T4 | `packages/events/src/owner-view/owner-day.test.ts` |
| T5 | `apps/hub/test/owner-view/build-open.int.test.ts` (build), `queries.int.test.ts` (hub reads), `push.int.test.ts` (push) |
| T6 | `packages/domain/src/owner-view/merge.test.ts` |
| T7 | `packages/domain/src/owner-view/rules.test.ts`, `apps/hub/test/billing/check-showed-before.int.test.ts` |
| T8 | `apps/hub/test/owner-view/queries.int.test.ts` |
| T9 | `apps/hub/test/owner-view/worker.int.test.ts` |
| T11 | `apps/hub/test/owner-view/reset-event.int.test.ts` |
| T12 | `packages/domain/src/hash.test.ts` |
| T14 | `apps/hub/test/owner-view/push.int.test.ts`, `worker.int.test.ts` (mutex) |
| T17 | `apps/cloud/test/owner-view/ingest.int.test.ts`, `ingest-store.int.test.ts` |
| T18 | `apps/cloud/test/owner-view/ingest-store.int.test.ts`, `reset.int.test.ts` |
| T18b | `apps/cloud/test/owner-view/restore-drills.int.test.ts` (three drills; drill 1 also reads the earlier-hub label through `cloudOwnerApi`, plan 7.2), `reset.int.test.ts` |
| T19 | `apps/cloud/test/owner-view/read-{branches,days,home,range}.int.test.ts` |
| T20 | `apps/cloud/test/owner-view/read-home.int.test.ts`, `read-range.int.test.ts`, `restore-drills.int.test.ts` (hub ↔ cloud end to end) |
| T21 | `apps/cloud/test/owner-view/visibility.int.test.ts`, `read-home.int.test.ts` |
| T22 | `apps/cloud/test/owner-view/read-branches.int.test.ts` |
| T23 | `apps/client/src/features/owner-view/OwnerView.test.tsx`, `admin/owner/{AdminOwner,api}.test.ts(x)`, `owner/dashboard/api.test.ts`, `apps/client/test/build-output.test.ts`; adapter contract on the real routes in `restore-drills.int.test.ts`; hub page e2e `apps/client/e2e/07-owner-view.spec.ts` |
| T24 | `apps/hub/test/owner-view/privacy.test.ts` (static), `privacy.int.test.ts` |
| T25 | `apps/hub/test/owner-view/build-closed.int.test.ts` |
| T26 | `apps/hub/test/owner-view/reset.int.test.ts`, `apps/hub/test/admin/admin-page.int.test.ts` |
| T27 | `apps/hub/test/billing/report-07-patch.int.test.ts` |
| T28 | `apps/hub/test/owner-view/queries.int.test.ts`, `apps/hub/test/admin/admin-page.int.test.ts` |
| T29 | `packages/domain/src/owner-view/fold.test.ts`, `compose.test.ts` |
| T30 | `packages/domain/src/owner-view/fold-leaks.test.ts`, `compose.test.ts` |

## Batch log

| Batch | Tasks | Commits | Gate | Pins |
|---|---|---|---|---|
| 1a | 1.1–1.5 | `49e8eb4f` … `6d55dbae` | green | X 9 (+ deskReport = 10) / Z 6 unchanged |
| 1b | 1.6–1.10 | `a5cbdacb` … `ce4d2780` | green | `OwnerSyncReset` append 25 = single hub-stream append 24 + 1 audit row; whole-append unchanged |
| 2 | 2.0–2.5 | `3cc64879` … `adc860b2` | green | Build closed **12**, open **21** (T5, `ownerReadDb`, pricing warmed) |
| 3 (lane B) | 3.1–3.5 | merge `455f6ff0`, fixture fix `21a54f93` | green | — |
| 2 (v0.9.3) | comp split, G-7 | `9e251ef4` | — | Build pins unchanged |
| 5 cloud (lane C) | 5.x cloud half | merge (this push) | — | Ingest 3, reset 1 (lane C) |
| 4 | 4.1–4.5 | `b97a757f` … (this push) | — | Hub reads 2 each; reset 27 = single append 25 + 2 writes; worker: build 12 / 21 + open read 1 + store 1 + pick 1 |
| 5 hub | 5.5 | `eef4d6fe`, `8c1aa6ec` | — | Push **3** (pending read, results update, status update); offline / unauthorized / reset_required 2 |
| C reads + D screens | merges | `2d385a21`, `238f9a51`; G-8 `4123dcbe`; T20 `96bcace9`; contract `9ccb2cf5` | — | owner-sync-status still 2 |
| 7.1 | 7.1 | `83aa462a`, `e7e034a8` | — | — |
| C + D last heads | merges, G-9, D-1 | `860417d4`, `d65bb7ce`, follow-up, `59d6e9ad`, `a1f4ee38` | — | — |
| 7.2–7.4 + merge fixes | 7.2, 7.3, 7.4 | `9e2ced0b`, `41e27dfc`, `ff5e9ffc`, `340f9b9a`, manual checks, this board | — | P1 / P2 written, not run |

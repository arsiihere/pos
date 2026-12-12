# 07 Owner View — build board

Plan: `07-owner-view-plan.md`. Spec: `docs/specs/07_Owner_View_Spec_v0.9.3.md` (§17: v0.9.3 resolutions; §16 maps v0.9.2 to batches). Branch: **`build/07-owner-view`** (from `review/07-owner-view` @ `f10356d`, base `main` @ `a5a2334`). Foundation **v1.19** (owner 2026-12-12: rows F-1 hub reset 503, F-2 `PAYLOAD_TOO_LARGE` 413).

> **Status (newest first):**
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

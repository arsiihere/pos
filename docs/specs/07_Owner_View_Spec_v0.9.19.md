# 07 — Owner View (hub page, cloud sync, owner app) — Spec v0.9.19

## Changing an order: its type, a dish, pack (21 v0.5 §7) — v0.9.19

**v0.9.19 — READY (2027-01-02, with 21 v0.5 READY; "Order changes", step 2).** On v0.9.18. The rules and their reasons are in [21](21_Order_Type_Change_Spec_v0.5.md); where a row here and an older rule below differ, the row counts.

| Row | Change |
|---|---|
| CO-1 | Sales by type: a moved dish counts once, under the type and the bill it was paid on. An emptied order is no order and no cancellation in any figure. |

## The riders' sealed messages pass through the cloud (12r v0.10 §4.3) — v0.9.18

**v0.9.18 — READY (2026-12-30, with 12r, approved by the owner 2026-12-29; 12r phase 7).** On v0.9.17. The reasons are in [12r](12r_Rider_App_Spec_v0.10.md) §3.11; the marker "⚠️ Changed by 12r v0.10 (row O-1)" stands at OQ-6. No code of this module changes.

| Row | Change |
|---|---|
| O-1 | OQ-6 gets a note: while a branch has "Riders work over mobile data" on, its riders' messages pass through the cloud **sealed** (AES-256-GCM, a key only the phone and the hub have). They wait in the memory of the cloud process for at most 1 h and are never in its database, files or logs. The cloud sees device ids, times and sizes, and cannot read a name, phone, address, payment number or position. |

## Who carries a payment that never came (12r v0.9 §4.3) — v0.9.17

**v0.9.17 — READY (2026-12-29, with 12r, approved by the owner the same day; 12r phase 4).** On v0.9.16. The reasons are in [12r](12r_Rider_App_Spec_v0.9.md); the marker "⚠️ Changed by 12r v0.9 (row O-2)" stands at the changed rule.

| Row | Change |
|---|---|
| O-2 | §3.4 leakage, "not received": the list names the cashier only while a Cashier charge stands (05 v1.0.107 B-1 (e): `cashier_from` set, `cashier_until` not). A payment charged to the rider or the restaurant names no cashier (12r DP-12). Payments that are not door payments read as today. |

## Tasks and forms (17 v0.4 §9) — v0.9.16

**v0.9.16 — READY (2026-12-30, with 17 v0.4; 08e Phase 9, N-1).** On v0.9.15. The rules are in [17](17_Tasks_and_Forms_Spec_v0.4.md); markers "⚠️ 17 v0.4 (row X)" stand in the code.

| Row | Change |
|---|---|
| T-7 | §5.3: the owner day gains optional `forms`: `null` = no forms that day, absent = an older hub. **Deploy the cloud before any hub that writes it.** One statement more for a day's build. The five sales reads leave the key out (17 §3). |
| T-8 | §7.5, third named exception: notes and short texts of forms leave the hub through `withoutPhone`, read in one file of its own, `owner-view/forms.ts`, named in T24a. |
| T-9 | The owner app's page "Tasks and forms" and the last 14 days (17 §8.1). |

## Stock shortage (16 v0.2 K-6, K-7) — v0.9.15

**v0.9.15 — READY (2026-12-29, with 16 v0.2; 08e S-8).** ⚠️ Changed by 16 v0.2 (rows K-6, K-7). On v0.9.14. The rules are in [16](16_Stock_Shortage_Spec_v0.2.md); markers "⚠️ 16 v0.2 (row X)" stand in the code.

| Row | Change |
|---|---|
| K-7 | §5.3: the owner day gains optional `shortage`: `null` = no closed sheet, an object = the closed sheet's own figures, absent = an older hub (or a sheet that could not be read; the hub logs it). No schema version bump; the pinned shape file is edited in place. **Deploy the cloud before any hub that writes it.** §7.1: a closed day's build reads its sheet: closed 13 statements (was 12), open 21 as before. |
| K-6 | §7.2 step 2: after the picks 1 – 3, a closed day whose sheet was closed since its document was built, the first closed first; the refresh of the last 14 dates comes after it. The seq is read from the sheet's event, which is the seq of `daily_sheets`. |

## Suppliers and khata (14 v0.3 §4) — v0.9.14

**v0.9.14 — READY (2026-12-28, with 14 v0.3; 08e Phase 7A, N-3).** On v0.9.13. The rules are in [14](14_Suppliers_Khata_Spec_v0.3.md); markers "⚠️ 14 v0.3 (row X)" stand in the code.

| Row | Change |
|---|---|
| O-1 | §7.2: the push gains optional `suppliers: { added, lines, head }` and the answer `supplier_ack`, only to a push that had it. §7.5: notes and what a bill is for go up with their line, digits of 7 and more cut; the second named exception after 08 v1.4.9 (14 P-32 – P-34). |

## Final with PRA / Final bill (05 v1.0.101) — v0.9.13

**v0.9.13 — APPROVED (owner 2026-12-20, with 05 v1.0.101).** On **v0.9.11**; v0.9.12 is the 10 Hub Appliance lanes' (`lane-10/*`, backup alert on the branch card) and is merged in at merge time. Markers "⚠️ Changed by 05 v1.0.101 (row FB-O1)". The status line below stays as v0.9.11's for the rest of the file.

| Row | Change |
|---|---|
| FB-O1 | Day money (§4.3 To 07, the 05 patch) and the branch card show two lines: **"Sent to {AUTHORITY}"** and **"System only"**, each with gross and tax, read from `ZReportIssued.report.sales.by_fiscal` (05 FB-3) for closed days and from the hub's live money read for the open day (the same split: an invoice is sent when `fiscal.required`). A **year-to-date** panel ("For the year", business dates 1 Jan … today in the branch's zone; the owner picks the year) sums both per branch and for all branches. Cloud: per-day `sent_gross_minor`, `sent_tax_minor`, `system_only_gross_minor`, `system_only_tax_minor` on the owner-view day table (cloud migration numbered at build, after v0.9.12's), filled by ingest from the Z; older days without `by_fiscal` count as system only only when the day's invoices are known to be unfiscalized, otherwise "—" (never a guessed split). Statements: the existing day read; the year panel one grouped read. Tests: ingest of a Z with and without `by_fiscal`; year sums; the card lines (en, ur). |
| FB-O1a (build notes, FB5 lane 2026-12-21) | **As built.** Day doc: `sums.money.fiscal?` = `{ authority, sent_gross_minor, sent_tax_minor, system_only_gross_minor, system_only_tax_minor, sent_later_gross_minor, sent_later_tax_minor }` copied from the report's `by_fiscal` (Z closed, live X open); absent without an authority. `OwnerDaySchemaV1` gains it as an optional field and its pinned shape file is edited in place under the test's pre-release clause (no pilot yet) — **deploy the cloud before any hub that writes it** (a strict older cloud refuses the field); if a release has already happened, this needs a `schema_version` 2 instead (owner / lead to confirm). Merge: summed only when every day carries it, else `null` ("—"). Cloud migration **0037_owner_day_fiscal**: six nullable STORED generated columns on `owner_days` read from the doc (ingest unchanged). Year read `GET /v1/admin/owner-view/fiscal-year?year=YYYY`: one grouped statement over the visible days; Sent = Σ sent + Σ sent later, System only = Σ system only − Σ sent later; any day without the split → that branch (and All) `null`. Client: the Home footer lines (en, ur). **Not built yet:** the branch-card lines and the client "For the year" panel (the read exists). |

**Status:** **IMPLEMENTED** (merged into `main` by PR #709, 2026-12-15; §24). ⚠️ Changed by v0.9.10: was "QA ROUND 1 FIXES (v0.9.4)" and, in §23, "IMPLEMENTED … → PR to `main`" (pending merge). History: Batches are built; the QA round 1 fix pass follows v0.9.4 (§18). v0.9.3 records what the batch 2, 3 and 5-cloud reports settled (§17). v0.9.1 passed the targeted check (`docs/reviews/07_v0.9_targeted_check.md`). v0.9.2 adds the owner's design-round decisions (A1–A7, G-8 – G-14, §16). Every change is additive: no new statement in the build, no new projection, no new error code, and no change to the 05 patch that batch 1 already built.

**Module:** 07 "Owner View". Kitchen and People analytics are module **07k** (§12.4).

**Rigor tier:** T2 (CLAUDE.md).

**Inherits:**
- Foundation **v1.18** Shared Standards (§6): envelopes, errors, IDs, money in minor units.
- 00 HPA **v1.18**.
- 01a **v2.18** (⚠️ Changed by v0.9.10: was v2.16; v2.18 LS-3 puts the English / اردو switch on the hub page `/admin/owner/`).
- 05 **v1.0.35+**.
- 08 **v1.4.3**.

**Base:** `main` @ `a5a2334`. Hub migrations go up to `0043`, cloud migrations up to `0029`.

**Self-contained:** this file replaces v0.2–v0.9.9.

**Design hand-off:** `docs/design/handoff/07-owner-view/` (commit `f461a4f`) is the screen source for §8: frames, `MAPPING.md`, `strings-table.md` (en + ur), `TAPS.md`, `GAPS.md`. Where a frame and this spec disagree, this spec wins and the frame is fixed.

**Changelog**

**v0.9.11 (2026-12-17): QA28 day picker and labels** (§25; owner QA28 request, QA27 production run bugs #58, #68, #69, #80, #82; lane `lane-05/setup-28`). Client only: the day list is re-read, the labels name every session of a date (the open one included) and count past the second. No endpoint, read, wire or migration change.

**v0.9.10 (2026-12-15): status and one pointer, no behaviour change in 07** (§24). Status IMPLEMENTED (PR #709 merged). The hub page `/admin/owner/` carries the owner app's English / اردو switch, ruled in **01a v2.18 LS-3** (with LS-1 menu, LS-2 sign-in page); 07 only points to it (§8).

**v0.9.9 (2026-12-15): QA round 5 passed the merge bar (0 BLOCKER, 0 MAJOR)** (`docs/reviews/07-owner-view-qa5.md`). Resolution in §23. Spec text now matches what is built: the push carries `utc_offset_ms` (not `hub_tz`); a branch with no day has a null date and weekday; Q-19 needs no 08 change; the live sales chart's axis runs to the end of the business day with "Now" at the current hour.

**v0.9.8 (2026-12-14): QA round 4 rulings** (`docs/reviews/07-owner-view-qa4.md`; 0 BLOCKER) and the items built after v0.9.7. Resolution in §22.
- Built after v0.9.7, now spec text: the push carries the hub's IANA time zone; `/branches?previous=true`; the page-level date is empty when cards' dates differ; "no day yet" answers carry `synced` and `last_push_at`.
- E1 wording by sign ("Cash short" / "Extra cash"), deal removals as one evidence row, removed or voided lines are never "sold", set-aside docs also retry every 5 min.

**v0.9.7 (2026-12-14): QA round 3 rulings** (`docs/reviews/07-owner-view-qa3.md`) and the fix-pass items built after v0.9.6. Resolution in §21.
- Built after v0.9.6 and now spec text: Q-2 condition (`stale_hub_seen_at > last_push_at` and the current generation silent > 3 min); item rows carry Food cost's recipe status; All-branches card fields `not_closed_earlier_hub` and `synced`; item rows `weighed`.
- **All branches per branch (Q07-65):** without a picked date every card shows its own branch's current business date; the combined total sums those.
- **open_as_of set by the cloud (Q07-66):** when a push stores or confirms the open doc, the cloud sets `open_as_of = hub_time`.
- Payments by staff = the report's net takings (Q07-63); the owner app content scrolls on every size (Q07-64).

**v0.9.6 (2026-12-14): QA round 2 rulings** (`docs/reviews/07-owner-view-qa2.md`). Resolution in §20.
- **Q07-51 (BLOCKER):** `open_as_of` = the time of the open-doc version the cloud HOLDS, never "now" while the open doc is pending or set aside; a set-aside doc retries whenever it is rebuilt with a new hash. A refused open doc therefore turns the branch "Data delayed" within 5 min instead of a false "Live".
- **Business date, not the phone's date (Q07-52 – Q07-55):** "Today" = the open session's business date; Yesterday / 7 / 28 days count business dates back from it; "Closed" only for a closed session.
- **After-print removal (Q-5):** a line removed after it showed on a printed check counts as a void with `after_print` (E6); the desk lane is asked to require a void there.
- E15′ wording and the "needs a Reset" case for a lower-generation hub (Q-1, Q-2); tile states (Q07-60, Q07-62); Q07-10 accepted for the pilot.

**v0.9.5 (2026-12-13): fix-pass decisions.** Resolution in §19. No new statement or endpoint.
- T18b (3) now expects `reset_required` (the Q07-47 restore check), not `stale`.
- "Needs a Reset" shows on every view of the branch; only open-session figures dim.
- Rules: compose returns up to 50 rows; Home shows 12, and "N more" expands the list in place (Q07-43).
- Weighed items show their count as orders ("2 orders"), not units; kg is deferred (Q07-23).

**v0.9.4 (2026-12-13): QA round 1 rulings** (`docs/reviews/07-owner-view-qa1.md`). Resolution in §18.
- **Restore detection (Q07-47, BLOCKER):** the push envelope carries `hub_seq`; the cloud keeps `max_hub_seq` and a sticky `needs_reset`. A push whose `hub_seq` went backwards in the same generation is a restored hub: `reset_required`, nothing stored, until a Reset. `built_seq` alone can't catch it, because a restored hub's seq soon overtakes.
- **Earlier hub (Q07-48):** a doc is `earlier_hub` when its generation < `branch_owner_sync.generation` (v0.9.3's "highest stored" reading is reversed). An earlier-hub open session is never live.
- **Freshness (Q07-44):** every "as of" shows the data's time (`open_as_of`), never page-load or compose time. When the branch is not live, compose's `now` stops at `last_hub_time` (open bills stop ageing).
- **Tax by class (Q07-40, BLOCKER):** `money.taxes` keeps the day report's lines 1:1 (payment class, tax code, profile, rate, label).
- **Home and Day 2 (Q07-5, Q07-26, Q07-50):** Home without a session shows the whole business date; a picked session shows that session only, with no usual comparison when its date has two sessions. Yesterday = the previous business date. Sales / Leakage name the whole date.
- **Items (Q07-1, Q07-9):** `sums.items_meta` (Food cost coverage, units on open bills); margin "—" for uncosted items, "Unreliable" below 95 %.
- **Fiscal:** `live.fiscal` is null when the branch has no fiscal adapter (no row shown).
- A usual of Rs 0 is a usual, not "Not enough history" (Q07-41).

**v0.9.3 (2026-12-12): build-report settlements (batches 2, 3, 5-cloud).** Resolution in §17. No new statement, endpoint or error code; build pins stay closed 12 / open 21.
- **Fix:** §3.6 clock-time formula added the offset twice; it is `L = now − day0` (lane B).
- **Items:** a row is an item or a deal, keyed as Food cost keys it (`line_kind` + id); a deal has `category_id: null` (G-5).
- **Read 9:** `item_removed` and `order_cancelled` are not read; they are not leakage (G-6).
- **Comp split:** `comp_category` goes in the comp kind's `by_reason`; the consumer-kind split is dropped.
- **Waste:** cooked waste has no frozen cost, so it is counted, not valued: `waste.unvalued_count` (G-7).
- **Compose:** `minor_per_unit` option (thresholds in whole units, D-3); E15′ wording rule; E2 medium below 2 h; E6 one row per type; range usual; `not_live` outside the 12-row cap; older-doc sections; tie order.
- **Home read:** also fetches the previous closed session's weekday baseline (Yesterday's usual).
- **Push contract** (`OwnerPushRequest` / `OwnerPushResponse`) lives in `@pos/events`, shared by hub and cloud.

**v0.9.2 (2026-12-12): owner design-round decisions (A1–A7, G-8 – G-14).** Resolution in §16.
- **A1:** hub read `owner-sync-status` feeds the admin-home tile; `owner_sync_state` gains `last_ok_at` (§5.1, §6.1, §7.4).
- **A2:** void evidence carries `after_print`; `leaks.void` counts after-print voids so E6 never depends on the 50-row cap; every rule row points to its evidence (§3.6, §5.3).
- **A3:** hourly buckets are **clock hours** of the business date; "usual by HH:MM" is clock time, the label rounds down to :00 / :30; `meta.utc_offset_ms` (§3.2, §3.6).
- **A4:** owner-app Dashboard entry and landing (§8; handoff row for 01a §8.1).
- **A5:** comp value = the desk's "Free items" net (comps − removals) (§3.4).
- **A6:** `live.open_bills[]` carries `due_minor` (already in 05's `OpenBillRow`) and `ref` (§5.3).
- **A7:** compose names the dates "usual" used; no season or holiday logic (§3.6).
- **G-8** Yesterday card, **G-9** cloud day list with Sales, **G-10** per-kind usual, **G-11** `live.fiscal.acked`, **G-13** back link, **G-14** Reset disabled when it can't work.
- **Wording:** no "Z" on any owner screen: "Void value (not on the day report)".
- **Deferred:** G-12 tax-authority name, "Send to manager" image, person sheet, Audit-log deep link, by-hour across a range, ideas 14–16 (§12.3).

**v0.9.1 (2026-12-12): applies the v0.9 targeted check (N-1 to N-8).** Resolution in §15.
- The 05 patch now names, per field, the statement column it uses and the `ZReportIssued` schema row. There is still no new statement (N-1).
- The reset writes through `writer.run`, not a command (N-2).
- One FIFO mutex with time bounds (N-3).
- Compose's `now` is hub-clock time on both sides (N-4).
- E6 is line-aware (N-5).
- Stale text fixed (N-6, N-7).
- The generation guard and `change_minor` are cut (N-8).

**v0.9 (2026-12-12): applies run 6.** Resolution in §14.
- **One additive 05 patch** (owner ruling Y-4), §4.3: report attribution fields, `CHECK_PRINTED_BEFORE`, and `open_bill_rows`.
- **Payment-method net = in − out** (C-1). Modes and takings are now arrays (C-2).
- **The reset is an admin route with a single-flight lock**, not a 00 command (C-5, C-6).
- **Compose owns every time comparison** (C-9). E15′ uses the hub clock (C-10).
- **8 rules**: E4 is kept by owner ruling Y-5.
- **YAGNI:** the `hub_schema` column, the rebuild CLI and the one-doc fallback are dropped. Cloud live-row split and retention are deferred with triggers.

**v0.8 (2026-12-12): simpler rewrite after hostile + YAGNI run 5.**
- **Cut:**
  - the epoch machinery, replaced by a `generation` number and a "Reset owner sync" action;
  - the dirty-scan cursor, replaced by a rolling 14-day rebuild;
  - the second open-bills read;
  - the fiscal-age and printer reads;
  - the doc byte cap;
  - 429 handling;
  - version negotiation.
- **Simplified:**
  - the doc is now built report-first, from the Z / X;
  - one hourly series;
  - 7 alert rules;
  - evidence only for leakage;
  - a single 31-day cap;
  - per-branch cards plus a combined total, instead of a league.
- **Deferred:**
  - menu engineering;
  - guest unhappiness;
  - sheet flags;
  - rules E5, E11–E14 and E17;
  - league ranking.
- **Kept, by owner ruling:**
  - gzip ingest with `PAYLOAD_TOO_LARGE` (413).
- **Correctness fixes from run 5:**
  - C-1: freshness on a quiet hub;
  - C-3: `CHECK_PRINTED_AT`;
  - C-4: open bills come from 05's read only;
  - C-5: no age condition on the open build;
  - C-7: cloud body-parser errors no longer become 500;
  - C-8: the module structure is complete.
- Size goes from 11 batches to 7.

**v0.7 and earlier:** see the git history on branch `review/07-owner-view`.

---

## 0. Owner rulings (final; not reopened)

| # | Ruling | Date |
|---|---|---|
| OQ-1 | Build 07 now, before 06, as its own lane under the system lead. A one-way day-document push only. This overrides the Nov 23 "sync after pilot" ruling for this channel. | 12-11 |
| OQ-2 | **Hub:** `view-reports` allowed or requires_approval. **Cloud:** owner users, limited to `allowed_branch_ids`. | 12-11 |
| OQ-3 | "Needs your eye" thresholds are constants until 07c. | 12-11 |
| OQ-4 | Baseline = the same weekday over the previous 4 closed dates. With fewer than 2, show "Not enough history yet". | 12-11 |
| OQ-5 | Push every 60 s when something changed; otherwise send a heartbeat. | 12-11 |
| OQ-6 | **May go to the cloud:** staff names, table codes, item names and Rs amounts. **Never:** buyer IDs, fiscal tokens, payment references, phones, car plates, customer names, free text. ⚠️ Changed by 12r v0.10 (row O-1): this is about what the cloud can **read or keep**. The riders' messages (12r §3.11) carry customer data through the cloud's memory sealed, for ≤ 1 h, never stored; the cloud has no key. | 12-11 |
| — | No staff ranking. | 12-11 |
| B-2 | **Sales = Z `net_after_credits_minor`.** | 12-11 |
| Split | 07 = sales, items, leakage, cash, alerts, sync and the owner app. Kitchen and People = 07k. | 12-11 |
| R3-M-7 | Earlier hubs' history stays visible per date. Where both hubs have the date, the current hub wins. | 12-12 |
| R3-m-2 | `PAYLOAD_TOO_LARGE` (413) approved. | 12-12 |
| R4-M-2 | `bill_key` / `table_key` may be used only as JOIN / GROUP BY terms, never projected. (v0.8 does not use them at all.) | 12-12 |
| **Y-1** | **Keep gzip.** The reason is to save restaurant internet data (about 0.45 GB vs 1.65 GB a month per branch). Inbound AWS transfer is free, so gzip saves nothing there. | 12-12 01:31 |
| **Y-2** | **"Reset owner sync" requires the `close-business-day` permission.** | 12-12 01:29 |
| **Y-3** | **Late changes to closed days refresh automatically for the last 14 business dates.** | 12-12 01:29 |
| **Y-4** | **05 gets additive report fields** (§4.3). Nothing existing changes. This replaces 07 re-reading the audit log for reopen, return and discount attribution. | 12-12 01:47 |
| **Y-5** | **E4 is kept**: 8 rules. | 12-12 01:47 |
| **D-1** | **No "Z" on any owner screen.** The void label is "Void value (not on the day report)"; Urdu reuses the desk's word for "day report". | 12-12 02:27 |
| **D-2** | **No season or holiday logic.** "Usual" only names the dates it used (A7). The launch date is not fixed. | 12-12 02:27 |
| **D-3** | **The owner view is a standard product, not built for one restaurant.** Pulse is the default skin on theme tokens; samples and rules assume nothing about one restaurant's menu, hours or habits. | 12-12 02:27 |
| **D-5** | **QA round 1 rulings** (§18): restore detection, earlier hub vs the sync generation, data-time "as of", tax lines as the day report, Home = whole date. | 12-13 |
| **D-4** | **Design-round picks:** ideas 1–7 and 10–13 in the launch set; G-8, G-9, G-10, G-11, G-13, G-14 taken; G-12, ideas 8, 9, 14–16, the Audit-log deep link and by-hour across a range deferred (§12.3). | 12-12 03:00 |

---

## 1. Header

### 1.1 Stories covered

| Story | Covered here |
|---|---|
| D22, basic remote owner view | Sales, voids, discounts, payment methods and sync status, per branch and combined, read-only. *Last backup time* is deferred to 06 (§12.3). |
| "[P1] Sales reports and tax report" | **AC 1:** filters by date range, branch, item, category, hour, order type, payment method, and staff (payments taken); sales **by order taker** is 07k. **AC 2:** tax by class, as the Z shows it. **AC 3:** remote view. **AC 4:** read-only. |
| Roadmap S1 (live manager view, money part) | "Needs your eye" plus today's money. |
| Roadmap S6 | Voids, discounts and comps by requester and approver. |

### 1.2 In scope

| Id | What | § |
|---|---|---|
| A1 | Hub fold: `readOwnerInputs` + pure `foldOwnerDay` | §3, §5 |
| A2 | `OwnerDay` v1 doc, hub `owner_days`, owner worker | §5, §7 |
| A3 | `mergeOwnerDays` + `composeOwnerView` + rules | §3.6 |
| A4 | Hub page `/admin/owner/` and its 4 reads | §6.1, §8 |
| B1 | Gzip push, cloud ingest, reset, generation store, visibility | §6.2, §7 |
| B2 | Cloud owner reads + All branches | §6.3 |
| B3 | Owner app Dashboard | §8 |

### 1.3 Out of scope

| Item | Goes to |
|---|---|
| Kitchen, People, on-time, covers, sales by order taker | 07k |
| Event sync, cloud restore, cloud audit model | 06 |
| Targets, expenses, wages | 07c |
| Push alerts, digests | 07d |
| AI | Nov 4 ruling |
| Delivery, Customers | not on main |
| CSV / Excel export | P2 story |

### 1.4 Hard rules

**R1 — No new projection and no change to the statement pins.**
- Exactly one new event: `OwnerSyncReset` (hub stream). It exists for the audit trail of a sensitive admin action, as T2 requires.
- Only the existing `audit` projection folds it, through one action registered **at module import** (the audit registry is sealed when the projection is built, `audit/projection.ts:17-19`).
- Mapping: `subject_type 'device'`, `subject_id` = the hub's device id (C-17).

**R2 — Sales equals the Z.** For each session, Sales = `net_after_credits_minor` of the session's report: the Z when closed, the X when open. It is never recomputed.

**R3 — Item sales equal Food cost.** Item sales use the Food cost reads for the same `business_day_id`. They are labelled "Item sales (by order day, before tax)".

**R4 — Report-first.** Every figure the 05 report already holds comes from the report: payments by mode, takings by taker, shifts, petty cash, discounts and reopens with requester and approver, credits by reason, not received, unverified, fiscal counts, tax by class, open bills. 07 reads tables only for what the report lacks:
- hourly sales and order type;
- items;
- void, comp and return attribution;
- waste;
- labels.

**R5 — Same figures everywhere.** Hub and cloud render `composeOwnerView(mergeOwnerDays(docs), baseline, names, now, { earlier_hub })`.

**R6 — Never blocks service.**
- Builds run on their own `ownerReadDb`, in one read transaction, with yields between statements.
- Reads never build.
- Timing is checked only in `pnpm test:perf`.

**R7 — A bad doc never blocks the queue.**

**R8 — Privacy by construction.** Only these leave the hub: ids, reason codes, configured names, and fixed label templates (§7.5).

---

## 2. Existing architecture that must not change

The hub stays:
- SQLite in WAL mode;
- a single writer;
- `readDb` for queries;
- event-sourced, with projections and whole-append statement pins as they are on main.

07 adds:
- one read-only connection, **`ownerReadDb`**;
- one worker;
- the hub tables `owner_days` and `owner_sync_state` (hub state, not projections);
- one event (`OwnerSyncReset`).

Elsewhere:
- The cloud keeps Fastify 5 with the `tenantScope` plugin. 07 adds the route option `tenantGuardHook: 'onRequest'` (§7.3).
- The 05 and 08 readers are reused, not copied.
- **One additive 05 patch** (§4.3, owner ruling Y-4): new report fields, a `CHECK_SHOWED_BEFORE` helper, and `open_bill_rows`. No new statement, and no existing field changes.
- The cloud error handler gains a `FST_ERR_CTP_*` mapping (§9). This fixes a bug that exists today: body-parser errors become 500 on every route.

---

## 3. Domain rules

### 3.1 Day session

- A **day session** runs from one `BusinessDayOpened` to the next one, or to now.
- `business_day_id` = that open event's `event_id`. A date can hold two sessions (05 R-85).

**Bounds:**
- `open_seq`, `end_seq` (exclusive; +∞ while open);
- `closed`, `z_no`;
- `opened_at`, `closed_at`.

They are read from the `hub` stream through index `events_stream`, the same way the Food cost page reads them.

### 3.2 Money (R2, R4)

| Figure | Source |
|---|---|
| **Sales** | Report `net_after_credits_minor`. Help line: "Includes tax and service charge. Before returns, sales had tax Rs X and service charge Rs Y" (from the report's sale-series fields). |
| Open-session note | If the X leaves out credits for returns not yet refunded: "Rs N of returns not yet refunded; Sales will drop by this at close." |
| Bills, average bill | Report `bills.count`, `bills.average_minor` |
| Tax by class (AC 2) | Report `taxes`, **one line per report line, 1:1** (payment class, tax code, tax profile, rate, label), exactly as the day report lists them; never merged by label (Q07-40). A range merges lines with the same key. |
| Payment methods | Report `payments_by_mode` as an **array** `[{ mode_name, net_minor }]`, with net = **in − out**. In is already net of change (C-1, C-2). |
| Payments taken by staff (AC 1 "staff") | Report `takings_by_taker` as an array `[{ staff_id, net_minor }]`, net per taker (C-7) |
| Hourly series | Read 3. Sale invoices at `issued_at` and credits at their own time, bucketed by **clock hour of the business date** (A3): `h = floor((t − day0) / 3 600 000)`, where `day0` = local midnight of `business_date` = `Date.UTC(business_date) − meta.utc_offset_ms`. A session that runs past midnight keeps going (24, 25, …). `h < 0` (a clock change) counts in bucket 0. At most 36 buckets; later sales go into `h_over`. For an open session, credits marked `unrefunded` are left out, as the X does. **Σ = Sales.** `meta.utc_offset_ms` is `hubTime(clock).utc_offset_ms` at build (the S47 rule: never the runtime zone). |
| Order type | Read 3: `dine_in`, `takeaway`, `parking` |

### 3.3 Items (R3)

- Per item and category: units, sales, menu cost and margin, exactly as the Food cost page shows them (T2).
- **Help text under the items:**

  > "Sales counts what customers paid on this day, including tax and service charge, and returns on the day they happen. Item sales count food ordered on this day, before tax, including later returns on it. Orders carried to the next day and returns of earlier days' food make the two differ."

- Recipe coverage follows the current config, as the Food cost page does. A doc is refreshed inside the 14-day window; older docs show the coverage as of their last build.
- **No drift from Food cost (C-16, N-6).** 08 exposes `foodCostDayFrom(config, { lines, invoiceLines, events, dayRows }, staffNames, warn?)`. It is a pure refactor of `foodCostDay`: B2 measured 24 of 24 Food cost tests green, and `tsc` clean.
  - Both the Food cost page and 07 call it.
  - `foodCostDay` keeps its `BUSINESS_DAY_NOT_FOUND` throw.
  - 07 runs reads 1–4 itself. When `dayRows` is empty, it shows an empty items section.
  - Read 13 covers the staff-eater ids too. A superset is fine, because the lookup is by id.

### 3.4 Leakage

| Kind | Value | Split |
|---|---|---|
| discount | Report discount value | Requester, approver, reason, plus evidence (`at`, `bill_id`), from report `discounts.entries` (05 patch, §4.3) |
| comp | **Report `comps.value_minor − comps.removals.value_minor`** (A5: the desk's "Free items", 05 QA17-14). Count = `line_comped` rows less those cancelled by a `comp_removed` | Requester, approver; **`by_reason` = `comp_category`** (read 9). There is no consumer-kind split (v0.9.3; the Food cost page has it). A `comp_removed` row cancels the `line_comped` row of the same `order_item_id`: both leave the splits and the evidence, so splits + Other = the net value |
| reopen | Report `reopens.value_minor` | Requester, approver, reason, value and evidence, from report `reopens.entries` (05 patch) |
| return | Report `credits.value_minor − reopens.value_minor` | Reason from report **`returns_by_reason`** (05 patch; it excludes reopen credits, so the split sums to the value). Approver from read 9 (`bill_items_returned`). |
| void | `refund_minor`, else units × `order_lines.unit_price_minor` (read 9), labelled **"Void value (not on the day report)"** (D-1) | Requester, approver, reason (read 9). Each evidence row carries `after_print` (read 9's `CHECK_SHOWED_BEFORE`), and the kind carries `after_print_count` / `after_print_minor` over **all** voids, not only the newest 50 (A2) |
| unpaid handover | `audit_entries.amount_minor` (read 9) | Approver |
| cash short | Σ negative `variance_minor` of the report's `shifts[]` | Shift staff; `ref: shift:<shift_id>` (05 patch) |
| not received | Report `not_received` | Shift, from `shifts[].not_received_minor` (+ `after_close`); "marked by" is kept. ⚠️ Changed by 12r v0.9 (row O-2): the shift's cashier only while a Cashier charge stands |
| waste | Σ waste value (read 11): **raw** waste = qty × its frozen unit cost (half up). **Cooked** waste froze no cost: it adds 0 to the value and 1 to `waste.unvalued_count` (G-7), and the card says "Plus N cooked waste entries, not valued here (see Daily sheets on the hub)". It never shows as Rs 0 | Reason, stock item |

- **Unattributed rupees** show as "Other".
- **Total leakage** = the sum of all kinds. Its help text says that void value is not on the day report.
- **Per-kind usual (G-10):** each kind shows its whole-day baseline mean ("vs a usual whole <weekday>"), computed in compose from the same baseline docs.
- **Evidence:** the newest **50 rows per kind**, plus the kind's count.

### 3.5 Cash

- **Per shift**, from the report's `shifts[]`: `shift_id` and `reason_code` (05 patch), staff, opened / closed, expected, counted, variance, sign-off state (the report's label).
- **To verify:** live only, from the open X's `deskReport.unverified`. `oldest_at` comes from read 12.

### 3.6 Compose, merge, baseline, rules

**Merge:**

| Field | Rule |
|---|---|
| Counts, `*_minor`, `order_type`, `items` (by id), `leaks`, `waste`, `h_over` | Sum |
| `by_mode` (by `mode_name`), `takings` (by `staff_id`) | Sum of matching array entries |
| Hourly series | One date: the sessions' buckets are summed by index (all are clock hours of the same `business_date`, A3). Ranges show per-date bars only (by-hour across a range is deferred). |
| `cash.shifts`, `evidence` | Concatenate, newest first; the view caps at 200 rows. |
| `to_verify.oldest_at` | Min |
| `bills_average` | Not merged. For a range, Σ sales ÷ Σ bills, labelled "average across days". |
| `names` | Union; the newest wins. The hub's names input = current config + `staff_names`. |
| `meta.utc_offset_ms` | The newest session's. |
| `live` | Taken from the open session only. Dropped for `earlier_hub` sessions. **Every comparison with `now` happens in compose,** never at build (C-9). |
| **`now` for compose (N-4)** | It is **hub-clock time** on both sides. The hub passes `Date.now()`. The cloud passes `last_hub_time + (cloud now − last_push_at)` **while the branch is live, and `last_hub_time` when it is not live** (E15′, needs Reset, earlier hub): figures and ages stop at the data's time (Q07-44). E2, E7 and the ages therefore agree on hub and cloud, even with a skewed hub clock. |
| **"As of"** | Always the data's time: the open session's `open_as_of` (cloud) or its build time (hub); a closed session shows its close. Never the page-load or compose time (Q07-44). |
| Older `schema_version` | Accepted. A missing section shows "—". |

Every record key is validated as `IdKey` (`^[0-9A-Za-z_-]{1,64}$`; discount codes follow the config's own rule). Names (such as payment modes) are never keys, only array values (C-2). Merges use `Object.create(null)`.

**Baseline (OQ-4):**
- Take the previous ≤ 4 dates with the same weekday whose sessions are all closed.
- **Sales (A3, G-3):** compared at the same **clock time**. With `L = now − day0` in minutes (`day0` is already local midnight, §3.2; v0.9.3 fix), `H = floor(L / 60)`, `m = L mod 60`: usual by now = mean over the baseline dates of `Σ hours[0..H−1] + hours[H] × m / 60`. The label is the local time **rounded down to :00 / :30** ("by 2:30 PM" at 2:41 PM). A closed or earlier day compares whole day with whole day.
- **Dates used (A7):** compose returns `baseline: { weekday, dates: [business_date…], n }` with `.home`, `.leaks` and each All-branches card. Every "vs usual" line can show "Usual = 13, 20, 27 Nov, 4 Dec". There is no season or holiday logic (D-2).
- **Whole-day figures** (leakage, discounts): compared with the whole-day mean, labelled "usual for a whole <weekday>".
- With fewer than 2 such dates: "Not enough history yet". A usual of Rs 0 from 2 or more dates is a usual ("usual Rs 0"), not "Not enough history" (Q07-41).
- **A range (v0.9.3):** each date gets its own baseline; the range's usual is the sum of the per-date means, and null ("Not enough history yet") if any date has fewer than 2. `.leaks` carries `baselines[]`, one per date.
- **All branches:** the combined usual is summed only when every branch with a session has one; otherwise null.
- **Older docs:** if any merged doc lacks a section, the whole merged section is null ("—"), never a partial sum.
- **Money thresholds** (E1, E4) are in whole currency units; compose takes `minor_per_unit` (100 for PKR) from the branch's currency, never a hard-coded PKR (D-3).

**Rules ("Needs your eye"), 8 in total (Y-5):**
- Sorted by severity, then Rs (E10 and E15′ count as 0), then rule id, then `ref`. Compose returns at most 50 rows; Home shows 12, and "N more" expands the full list in place (v0.9.5, Q07-43). `.home.not_live` is set outside the cap, so the "Not live" banner shows even when more than 12 rows fire. **E6** gives at most one row for reopens and one for after-print voids, each pointing at its newest evidence row (`ref` null if that row is outside the newest 50). Constants live in `@pos/domain/owner-view/rules.ts`.
- **Every rule row points to its evidence (A2):** `target: { tab: 'leakage' | 'home', kind, ref | null }`. E1 → `cash`, `shift:<id>`; E2 → `to_verify`, null; E3 → `not_received`, `shift:<id>` of the largest; E4 → `discount`, null; E6 → `reopen` or `void`, the evidence row's `ref`; E7 → `open_bills` (Home), the open bill's `ref`; E10 and E15′ → Home, null. A tap opens the tab on that kind and highlights the row. If the row is outside the newest 50, the kind opens with "Older than the newest 50 rows".
- For sessions in `earlier_hub`, compose drops the live-only rules (E2, E7, E10 pending) and shows "Not closed (earlier hub)" if the session never closed.

| Id | Fires when | Severity |
|---|---|---|
| E1 | A counted shift has a difference of Rs 500 or more | high at Rs 2 000 or more |
| E2 | To verify count > 0 | high when `oldest_at` is more than 2 h ago; otherwise medium |
| E3 | Not received > 0 | high |
| E6 | Any reopen, or a void with **`after_print`** (the doc's `leaks.void.after_print_count > 0`; A2), i.e. a void of a line that **was on a printed check**. The test is `CHECK_SHOWED_BEFORE(b, line.added_at, void.recorded_at)` (05 patch): some check print of the bill was acked before the void **and** that print's job was created at or after the line was added. This catches "void → Old amount → reprint" (C-4), and doesn't fire for a line added after the print and then voided (N-5). | medium |
| E7 | An open bill or bill-less table / key (05's `open_bill_rows`) has `floor((now − opened_at) / 60 000) > live.flag_minutes`. This is 05's rule, computed **in compose** with `now`, so it also fires on a quiet hub (C-9). | medium |
| E10 | Fiscal `rejected` > 0 (high). `pending` is shown as a count, with no age. | high |
| E15′ | **"Not live"** (cloud). The branch has an open session, and either cloud now − `last_push_at` > 3 min, or **`last_hub_time − open_as_of` > 5 min** (both hub clock, C-10). Wording: "Hub offline" when `hub_last_seen_at` is missing or more than 3 min old (hub clock), else "Data delayed". It fires only when the view shows the branch's open session. **Also fires when `needs_reset` is set** ("The branch hub needs a Reset (was it restored?)"). Its row opens a sheet: what Not live means, since when (`last_push_at`, as a 12-hour local time), what to do. | high |
| E4 | Discounts are ≥ 1.5 × the whole-day usual and ≥ Rs 1 000 | medium |

---

## 4. Contracts

### 4.1 Consumes

| From | What | How |
|---|---|---|
| 05 | `loadReportInput(kind 'x')` (9 statements, plus ≤ 1 cached pricing), **`+ open_bill_rows`**: `bill_id`, `seating_id`, `order_id`, `order_type`, `opened_at` (C-8). The fold derives `kind = bill_id === null ? 'no_bill' : 'bill'` (N-7). Labels come from read 12. | 05 patch (§4.3) |
| 05 | `deskReport` (X statement 10) | Open session only |
| 05 | `z_reports.report_json`; `buildReport` output fields (§3.2–§3.5) | Read only |
| 05 | `CHECK_SHOWED_BEFORE(alias, added, t)` (05 patch, beside `CHECK_PRINTED_AT` in `billing/check-printed.ts`) | Inside read 9 |
| 08 | Food cost reads 1–4 for `business_day_id` + `foodCostDayFrom` (§3.3) | Read only; small 08 refactor |
| 04 | `audit_entries`, `AUDIT_ACTIONS`, `registerAuditAction` | Read; registers one action |
| 01a | Branch key, owner JWT, `assertBranchAllowed`, `branchConfig()`, `branches.hub_last_seen_at` | — |
| 00 | Admin sign-in, `view-reports`, `close-business-day`, `MODULE_PAGES`, `registerClientDist`, `openReadOnly`, `IdGen`, `canonicalJson` | — |

### 4.2 Exposes

| To | What |
|---|---|
| 07k | `OwnerDay` schema (v2 adds `sums.kitchen` / `sums.people`), `foldOwnerDay`, `mergeOwnerDays`, `composeOwnerView`, `owner_days`, the worker loop, `ownerReadDb` |
| 06 | `owner_days` (hub and cloud), `generation`, the reset endpoint (06 restore calls it), the visibility rule |
| 07d | The rules output (E-rows), to push to phones |

### 4.3 The 05 patch (owner ruling Y-4; additive under R29; no new statement)

**Why this section is per field (N-1).** The Z that `buildReport` returns is appended as `ZReportIssued.report`. That schema is **`.strict()` at every level**, and day close parses it (`ZReportIssuedPayload.parse`, `day-close.ts:468`). So a field added to `buildReport` must also be added to the schema, or Close day fails. A `satisfies` type check doesn't catch this; only a run does.

Every change below is an **optional** key, as the existing R29 rows are. Statement counts don't change (X 10 / Z 6).

| Field | Source (existing statement + column) | `ReportInput` | `buildReport` | `ReportDocInput` (`docs.ts:904`) + `ZReportSchema` |
|---|---|---|---|---|
| `discounts.entries[].at` | Statement 1 (`INVOICES`): the discount `json_object` gains `'at', e.recorded_at` | `discount.at?` | Copies it | `at?: int` |
| `discounts.entries[].reason_code`, `.bill_id` | Already in the input | — | Copies them | `reason_code?`, `bill_id?` |
| `reopens.entries[].at` | Statement 5 (`DAY_EVENTS`): `a.recorded_at` | `reopen.at?` | Copies it | `at?` |
| `reopens.entries[].reason_code`, `.value_minor`, `.bill_id` | From the reopen's credit invoices (already in the input) | — | Derives them | `reason_code?`, `value_minor?`, `bill_id?` |
| `returns_by_reason` | Return credits carry the `ItemsReturned` reason (`reports.ts:60-67`) | — | Credits not named by a reopen, grouped by reason | `returns_by_reason?: { [code]: { count, value_minor } }` |
| `shifts[].shift_id` | Already in `ReportShiftRow` | — | Copies it | `shift_id?` |
| `shifts[].reason_code` | Statement 2 (`SHIFTS`): a `reason_code` column, using the `ShiftDifferenceExplained` subquery statement 4 already has | `ReportShiftRow.reason_code?` | Copies it | `reason_code?` |
| `CHECK_SHOWED_BEFORE(b, added, t)` | `billing/check-printed.ts`, beside `CHECK_PRINTED_AT`: `EXISTS (… cpj.acked_at IS NOT NULL AND cpj.acked_at < t AND cbj.created_at >= added)`. This follows `CHECK_PRINTED_AS_OF` (the paper shows the bill as at the tap) (N-5). | — | — | — |
| `open_bill_rows` | `loadReportInput` returns the `OpenBillRow[]` it already holds (`reports.ts:387`) | — | — | Not in the Z (an X/live-only return value) |

- No Z is stored in the pilot yet, so no old Z lacks these fields. An older doc shows "Other".
- It needs a 05 README patch row and **T27**.

---

## 5. Data model

### 5.1 Hub: migration `0044_owner_view.sql`

```sql
CREATE TABLE owner_days (                   -- hub state, not a projection
  business_day_id TEXT PRIMARY KEY,
  business_date   TEXT NOT NULL,
  open_seq        INTEGER NOT NULL,
  opened_at       INTEGER NOT NULL,
  closed          INTEGER NOT NULL CHECK (closed IN (0,1)),
  schema_version  INTEGER NOT NULL,
  doc_json        TEXT NOT NULL,
  doc_hash        TEXT NOT NULL,           -- sha256hex(canonicalJson(doc)); figures only
  built_seq       INTEGER NOT NULL,        -- read 0 of the build's snapshot
  built_at        INTEGER NOT NULL,        -- every build updates it, even with an equal hash
  pushed_hash     TEXT, pushed_at INTEGER,
  push_error      TEXT, push_error_at INTEGER
);
CREATE INDEX owner_days_order ON owner_days (open_seq);     -- worker picks + push order
CREATE INDEX owner_days_date  ON owner_days (business_date); -- hub range reads
CREATE TABLE owner_sync_state (             -- one row; created by the worker after its first reset
  k INTEGER PRIMARY KEY CHECK (k = 1),
  generation    INTEGER NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('ok','reset_required','unauthorized','offline')),   -- no hub_schema column (C-11)
  status_at     INTEGER NOT NULL,          -- when `status` last CHANGED ("Offline since …")
  last_ok_at    INTEGER                    -- every `ok` answer, heartbeats too ("up to date · 2 min ago"); A1
);
```

### 5.2 Event `OwnerSyncReset` v1 (hub stream)

- **Payload:** `{ generation: int, reason: 'first_start' | 'admin' }`.
- **Actor:** the admin; null for `first_start`.
- **Audit action:** `owner_sync_reset`. It is registered in the audit registry and added to `AUDIT_ACTIONS`.

### 5.3 `OwnerDaySchemaV1`

The Zod schema is `.strict()` and lives in `@pos/events`. The domain type lives in `@pos/domain`, with a type test tying the two together.

```
OwnerDay {
  schema_version: 1,
  meta: { branch_id, business_day_id, business_date, weekday, utc_offset_ms, open_seq, opened_at, closed_at|null, closed, z_no|null,
          names: { staff, items, stock_items, categories, tables, discount_reasons } },
  sums: {
    money: { sales_minor, sale_tax_minor, sale_service_charge_minor, credits_minor, unrefunded_credits_minor,
             bills, bills_average_minor, taxes: [{ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor }],
             hours: [{ sales_minor, bills }], h_over: { sales_minor, bills },
             order_type: { dine_in, takeaway, parking: { sales_minor, bills } },
             by_mode: [{ mode_name, net_minor }], takings: [{ staff_id, net_minor }] },   // arrays (C-2); no change memo (N-8)
    items: [{ line_kind, item_id | deal_id, category_id|null, units, sales_minor, cost_minor, uncosted_units }],   // as Food cost keys them; deal: category_id null (G-5)
    leaks: { [kind]: { value_minor, count, by_requester, by_approver, by_reason, unattributed_minor,
                       after_print_count?, after_print_minor? } },        // void only (A2)
    evidence: { [kind]: [{ at, ref, label, value_minor, requester_id|null, approver_id|null, reason_code|null,
                           after_print? }] },                              // ≤ 50; after_print: void only (A2)
    cash: { shifts: [{ shift_id, staff_id, opened_at, closed_at, expected_minor, counted_minor, variance_minor,
                       state, reason_code, not_received_minor }] },
    waste: { by_reason, by_item, unvalued_count? }      // cooked waste lines with no frozen cost (G-7)
  },
  live: null | { open_bills: [{ kind, ref, label, opened_at, due_minor }], flag_minutes,   // flagged at compose (C-9); due_minor = 05 OpenBillRow.due_minor (A6)
                 to_verify: { count, value_minor, oldest_at }, fiscal: { pending, acked, rejected } }   // acked: G-11
}
```

**Formats:**
- `reason_code`: a discount code follows the config rule (`min(1).max(64)`, no control characters); every other code must match `^[a-z0-9_]{1,40}$`.
- `ref`: `^(bill|shift|line|audit|order|seating):[0-9A-Za-z_-]{1,64}$`. An open-bill row's `ref` is `bill:<bill_id>`, else `order:<order_id>`, else `seating:<seating_id>` (A6).

**What is not in the doc:** `generation`, `built_seq` and `as_of`. They travel in the push envelope, so the hash covers figures only.

### 5.4 Cloud migration (number assigned at merge)

```sql
CREATE TABLE owner_days (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, business_day_id TEXT NOT NULL,
  business_date TEXT NOT NULL, open_seq BIGINT NOT NULL, generation INT NOT NULL,
  schema_version INT NOT NULL, doc JSONB NOT NULL, doc_hash TEXT NOT NULL,
  built_seq BIGINT NOT NULL, as_of BIGINT NOT NULL, received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, business_day_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE INDEX owner_days_date ON owner_days (tenant_id, branch_id, business_date, generation);  -- reads + visibility
CREATE TABLE branch_owner_sync (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  generation INT NOT NULL DEFAULT 0,
  last_push_at BIGINT, last_hub_time BIGINT, open_business_day_id TEXT, open_as_of BIGINT,
  max_hub_seq BIGINT,                        -- highest hub_seq seen in this generation (Q07-47)
  needs_reset BOOLEAN NOT NULL DEFAULT false, -- sticky: a restored hub pushed; cleared by the next generation
  PRIMARY KEY (tenant_id, branch_id), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
```

**Visibility (R3-M-7):** for each business date, the rows of the **highest generation that has that date** are visible. Rows from lower generations are visible only for dates no higher generation has; those get the `earlier_hub` label. **`earlier_hub` = the row's generation < `branch_owner_sync.generation`** (v0.9.4, Q07-48; reverses v0.9.3): right after a Reset or a new hub's first start, every older row is labelled until the new hub re-pushes it, and an earlier-hub open session is never live. Every other row is hidden, never deleted.

---

## 6. Endpoints

### 6.1 Hub reads (admin session; `requireViewReports` before any statement; `defineQuery`)

| Resource | Params | Statements | Returns | Errors |
|---|---|---|---|---|
| `owner-days` | — | 2 (owner_days ⟕ hub-stream sessions; names) | Newest 62 sessions: status, Sales, bills, `z_no`, push state, `building` | — |
| `owner-home` | `business_day_id?` | 2 (doc + its weekday's baseline docs **+ the previous closed session's doc and its weekday's baseline docs** (G-8; ≤ 10 docs), one statement; names) | `.home`, with `yesterday` when compose's rule holds (§8) | 404 `BUSINESS_DAY_NOT_FOUND`; `200 { building: true, left }` when the doc isn't built yet |
| `owner-sales` | `from`, `to` (≤ 31 dates) | 2 | `.sales` | 400 `VALIDATION_FAILED { field: 'to' }` |
| `owner-leaks` | `from`, `to` | 2 | `.leaks` | same |
| **`owner-sync-status`** (A1) | — | 2 (`owner_sync_state`; `COUNT(*) FROM owner_days WHERE push_error IS NOT NULL`) | `{ status, status_at, last_ok_at, set_aside, generation }`; no row yet → `{ status: 'starting' }` | — |

`owner-sync-status` is the `query` of the `ownerView` `MODULE_PAGES` row, so the admin-home tile shows it through the existing tile mechanism (`loadTiles` / `tileLine`).

### 6.2 Hub command and cloud sync

**Reset: `POST /admin/owner-sync/reset`** — a dedicated hub admin route, not a 00 command. 00 command handlers are synchronous and can't await the cloud (C-5).
- **Permission:** admin session with `close-business-day` (Y-2).
- **Processing:** under **one FIFO mutex shared with the worker's push** (a queue, **not** a shared promise; N-3):
  1. Wait for the mutex for **at most 25 s**; otherwise → 503 and nothing changes.
  2. `await` the cloud reset, with `AbortSignal.timeout(20 s)`. A timeout → 503 and nothing changes.
  3. **`writer.run(tx => …)`** (not a `CommandDef`; N-2), the same pattern as `billing/check-printed.ts:60`. In one transaction:
     - `tx.append([OwnerSyncReset draft])`, with the session's staff as actor;
     - upsert `owner_sync_state` (generation, `status = 'ok'`);
     - `UPDATE owner_days SET pushed_hash = NULL, push_error = NULL`.
  4. Respond `{ generation }`.
- **No command route exists for this write,** so no admin can set a generation without the cloud (T26).
- **Idempotency:** none from the client. With the FIFO mutex, a double press makes **two** resets in order, and the hub keeps the cloud's last value (T26).
- **Errors:** cloud unreachable → `503 SERVICE_UNAVAILABLE`; nothing changes.
- **First start:** the worker calls the same function with `reason: 'first_start'` and no actor.

**`POST /v1/sync/owner-days/reset`** (cloud, branch key, `tenantGuardHook: 'onRequest'`). It stays in the **default** plugin scope, outside the ingest scope, and is sent with **no body and no content-type** (C-14).
- `INSERT … VALUES (…, 1) ON CONFLICT DO UPDATE SET generation = branch_owner_sync.generation + 1 RETURNING generation` → `{ data: { generation } }`. The first reset returns 1 (C-13).
- 1 statement.
- A retry after a lost response just increments again. The hub stores whatever it receives last.

**`POST /v1/sync/owner-days`** (cloud, branch key, `tenantGuardHook: 'onRequest'`; §7.3 for the parser):
- **Body** (`application/vnd.pos.owner-days.v1+gzip`):

  ```
  { hub_time, generation, hub_seq, open_business_day_id|null, open_as_of|null,      // hub_seq: hub-stream head at push (Q07-47)
    docs: [{ business_day_id, schema_version, doc_hash, built_seq, as_of, doc }] }   // 0–7
  ```

- **Processing** (one transaction):
  1. Lock or create the `branch_owner_sync` row (`FOR UPDATE`).
  2. If `generation` < the row's value → answer `{ status: 'reset_required' }`. Nothing is stored.
  2a. **Restore check (Q07-47):** if `generation` = the row's value and (`needs_reset` is set, or `hub_seq` < `max_hub_seq`) → set `needs_reset = true` (sticky) and answer `reset_required`. Nothing else is stored. A hub stream never goes backwards, so a lower `hub_seq` means a restored or swapped-back hub. The hub shows "Reset required"; the owner app shows the branch Not live ("needs a Reset"). Pressing Reset gives a new generation, where `max_hub_seq` starts again and `needs_reset` is false.
  3. Otherwise, validate each doc on its own (`OwnerDaySchemaV1`; `meta.branch_id` = the key's branch). Store them with one `INSERT … ON CONFLICT DO UPDATE … WHERE` rule:

     ```
     excluded.generation > stored.generation
     OR (= AND excluded.built_seq > stored.built_seq)
     OR (= AND = AND excluded.doc_hash <> stored.doc_hash)
     ```

     The cloud computes its own `doc_hash` for this comparison.
  4. Update `last_push_at`, `last_hub_time`, `open_business_day_id`, `open_as_of`, `generation = GREATEST(generation, :hub_generation)`, and `max_hub_seq` (= `:hub_seq` when the generation rose, else `GREATEST`); `needs_reset = false` when the generation rose. This runs for heartbeats too, and a cloud restore can then never hand out a generation twice (C-12). `restoreBump` also bumps `branch_owner_sync.generation`, which is one line.
- **Per-doc results**, in the order of `docs`: `{ business_day_id|null, result }` with `stored` / `unchanged` (equal hash) / `stale` (same generation, lower `built_seq`) / `rejected { code: DOC_BRANCH_MISMATCH | DOC_INVALID | DOC_SCHEMA_UNSUPPORTED }`. A doc whose envelope fields fail, or a second doc with the same `business_day_id` in one push, is `DOC_INVALID`. `reset_required` returns `results: []` and stores no doc; the restore check (2a) writes only `needs_reset`.
- **Contract:** `OwnerPushRequest` / `OwnerPushResponse` Zod schemas live in `@pos/events` (beside `OwnerDaySchemaV1`), used by the hub push and the cloud route (v0.9.3).
- **Response:** `{ data: { status: 'ok'|'reset_required', results } }`.
- **Statements:** 3 (lock/create, upsert, sync update); the 2a path 2 (lock, `needs_reset`).
- **Errors:** 401 (bad key, before the body is read), 400 / 413 (§9), 415 → 400.

### 6.3 Cloud owner reads (JWT; `assertBranchAllowed` before any statement)

| Route | Params | Statements | Returns |
|---|---|---|---|
| `/v1/admin/owner-view/branches` | `business_date?` | 2 | One card per allowed branch (Sales vs usual, Total leakage, Needs-your-eye count, "Not live" state) **plus a combined total** (D22). No ranking. |
| `/v1/admin/owner-view/days` | `branch_id` | 1 | Newest 62 visible sessions: `business_day_id`, `business_date`, `z_no`, `closed`, **`sales_minor`, `bills`** (from the doc, G-9), `earlier_hub` |
| `/v1/admin/owner-view/home` | `branch_id`, `business_day_id?` | 2 (the previous visible closed session's doc and its weekday's baseline docs join the doc statement, G-8) | `.home` |
| `/v1/admin/owner-view/sales` | `branch_id`, `from`, `to` (≤ 31) | 2 | `.sales` |
| `/v1/admin/owner-view/leaks` | `branch_id`, `from`, `to` | 2 | `.leaks` |

---

## 7. Cross-cutting

### 7.1 Build (A1)

- `readOwnerInputs(ownerReadDb, session)` runs in one read transaction, with `setImmediate` yields between statements.
- `ownerReadDb = openReadOnly(hub.sqlite)` is opened at boot and closed at shutdown, and is used only by builds. `readDb` never sees a `BEGIN`.

**Reads, in order** (`BEGIN` / `COMMIT` not counted):

| # | Read | Closed | Open |
|---|---|---|---|
| 0 | `MAX(seq)` → `built_seq` | 1 | 1 |
| 1 | Session bounds (`events_stream`) | 1 | 1 |
| 2 | **Closed:** `z_reports` row (`report_json`) | 1 | — |
| 2′ | **Open:** `loadReportInput(kind 'x')`, including `open_bill_rows` | — | 9 (+ ≤ 1 pricing, cached) |
| 2″ | **Open:** `deskReport` | — | 1 |
| 3 | Invoices: hourly buckets, order type, the X's `unrefunded` (`invoices_day`) | 1 | 1 |
| 5–8 | Food cost reads 1–4 | 4 | 4 |
| 9 | **Audit rows in range, for these actions only** (C-3): `item_voided`, `line_comped`, `comp_removed`, `bill_items_returned`, `unpaid_handover_approved`. It selects `seq`, `action`, `actor_staff_id`, `approver_staff_id`, `order_id`, `table_id`, `amount_minor`, `recorded_at`, the payload's `$.reason_code` / `$.comp_category` / `$.consumed_by_kind` / `$.refund_minor` / `$.units` / `$.value_minor` / `$.order_item_id`, and `order_lines.unit_price_minor`. **Check print:** for a void, a scalar `CHECK_SHOWED_BEFORE(b, order_lines.added_at, a.recorded_at)` over the order's bills through `bill_orders`, or the open bill of its seating. Read 9 already joins `order_lines`, so the count doesn't change (N-5). | 1 | 1 |
| 11 | Waste value by `business_day_id` | 1 | 1 |
| 12 | Labels: for the ids from reads 9, 2′ (`open_bill_rows`: `seating_id`, `order_id`) and the report entries' `bill_id`, it selects `orders.order_type` / `token` / `car_type`, `seatings.primary_table_id` and `bills.seating_id`; plus `MIN(bill_payments.added_at)` for the unverified payment ids from 2″ | 1 | 1 |
| 13 | `staff_names` | 1 | 1 |

- **Totals: closed 12, open 21.** T5 warms the pricing cache, so both pins are exact.
- **Open-bill ages** come from `open_bill_rows`, and their labels from read 12. So 07 has no second open-bills read.

### 7.2 Worker (one 60 s tick, never overlapping; an overrun skips a tick)

**0. First start** (no `owner_sync_state` row): run the reset (§6.2). Push nothing until the reset succeeds.

**One FIFO mutex** (N-3, N-8) covers the push step from the pending read, through the fetch, to applying the results; the reset route takes the same mutex.
- The push fetch uses `AbortSignal.timeout(20 s)`; a timeout → `offline`.
- With the mutex, a reset can't interleave with a push, so there is no separate generation guard (cut as dead code, N-8).

**1. Open session.**
- **head > `built_seq`:** build. Always update `built_seq` and `built_at`; update the doc columns only if the hash changed.
- **head = `built_seq`:** no build. The doc is current. The batch sends `open_as_of = now` **only when the open doc's current hash is the one the cloud holds** (`pushed_hash = doc_hash`); otherwise it sends the `as_of` of the version the cloud holds (v0.9.6, Q07-51).
- There is no age condition: the tick itself is the 60 s cadence (C-5).

**2. One closed session per tick,** the first one found in this order:
1. a session closed since its doc was built (`closed = 0`);
2. a session with no doc, newest first (backfill);
3. a session whose `schema_version` < the current one, newest first (C-11);
4. among closed sessions of the **last 14 business dates** (Y-3), the one with the oldest `built_at`.

For the rare refresh of a day older than 14 business dates, the runbook line `DELETE FROM owner_days WHERE business_date >= ? AND closed = 1` lets step 2.2 rebuild it. There is no CLI (YAGNI row 6).

**3. Push.**
- **What is pending:** a doc whose `pushed_hash ≠ doc_hash` and which isn't set aside.
- **Order:** open session first, then newest `open_seq`.
- **Packing:** ≤ 7 docs, gzipped batch ≤ 512 KB. A heartbeat is sent when nothing is pending.

| Response | Hub action |
|---|---|
| `ok` + per-doc results | `stored` / `unchanged` → `pushed_hash = doc_hash`. `rejected` → set aside (`push_error`). `stale` → set aside with `STALE`, and the hub admin status says "Owner sync may need Reset (was this hub restored?)". |
| `reset_required` | `status = 'reset_required'`. Stop pushing. Hub banner: "Owner sync was reset by another hub or a restore. Press Reset if this is the branch's hub." |
| 400 / 413 / other 4xx for the whole request | Set the batch's docs aside with `HTTP_<status>`. Per-doc problems already come back as `DOC_*`, so there is no one-doc fallback (YAGNI row 11). |
| 401 / 403 | `status = 'unauthorized'`; heartbeats only. |
| 404, 5xx, network | `status = 'offline'`; nothing changes. |

- **Set-aside docs** retry at hub boot (a new release), every 24 h (C-11), **and whenever the doc is rebuilt with a new hash** (v0.9.6, Q07-51). Runbook: **deploy the cloud before the hubs** (run 6 §2.3).
- **Push statements:** pending read, results update, status update = **3**. The status update sets `status_at` only when `status` changes, and `last_ok_at` on every `ok` (A1); still one statement.

### 7.3 Ingest security (gzip kept, Y-1)

The route gets its own plugin scope.
- **Key first:** `registerTenantScope` gains the route option `config.tenantGuardHook: 'onRequest'`. With it, the key guard and `setTenant` run in `onRequest`, and the preHandler injection is skipped. A bad key gets 401 before the body is buffered or parsed.
- **Content type:** `removeAllContentTypeParsers()`, then add only `application/vnd.pos.owner-days.v1+gzip` (`parseAs: 'buffer'`; `bodyLimit` 1 MiB, compressed). Any other type → 415, mapped to 400.
- **Parser:** **async** — it never throws synchronously.
  1. `zlib.gunzipSync(buf, { maxOutputLength: 8 MiB })`. `ERR_BUFFER_TOO_LARGE` → `DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: 8388608 })`.
  2. `secure-json-parse` with `protoAction: 'error'` and `constructorAction: 'error'`. This becomes a direct `apps/cloud` dependency; it is already in the lockfile at 4.1.1. Bad gzip or bad JSON → `VALIDATION_FAILED { field: 'body' }`.
- **Empty body:** the handler's Zod parse → `VALIDATION_FAILED`.
- **Test registration:** the route joins `ROUTE_CASES`. The cross-tenant test uses a real gzip body.

### 7.4 Freshness

- **Hub:** the status line on the admin home, from `owner-sync-status` (A1): "Owner sync: up to date · 2 min ago" (`last_ok_at`) / "Offline · last sent 7:01 PM" (`last_ok_at`, 12-hour local time like every owner screen; v0.9.4) / "Key refused" / "Reset required" / "N days not accepted" (`set_aside`) / "Starting".
- **Cloud:** E15′ "Not live" (§3.6).
- **Clock skew:** when |`hub_time` − now| > 5 min, show "Hub clock off by N min".

### 7.5 Privacy (R8)

**Labels** come only from fixed templates:

| What | Label |
|---|---|
| Dine-in table | `Table <code>` (`seatings.primary_table_id` / `audit_entries.table_id` → `names.tables`) |
| Takeaway | `#<token>` |
| Parking | `Parking <car_type>` |
| Order line | `<item> × <units>` |
| Shift | `<staff> shift` |

**Never selected by `apps/hub/src/owner-view/**` and never placed in a doc:**
- `invoice_buyers`, `fiscal_credentials`, `payment_references`, `bill_texts`;
- `orders.phone_key`, `phone`, `car_number`, `customer_name`, `order_note`, `table_key`, `bill_key`;
- `bills.table_key`;
- `order_lines.kitchen_note`;
- every event `note` / `disposition_note`;
- `AlertRaised` `values` / `details`;
- `audit_entries` `reason`, `table_code`, `detail_json`;
- 05's `open_bills[].identifier` and `carried_over[].label`.

**05 calls outside the folder** that return forbidden fields are listed in `inputs.ts`: 2′ `open_bill_rows` carries `identifier` (with the plate), `customer_name` and `phone_last4`. The fold drops all three (C-8).

### 7.6 Performance (`pnpm test:perf` only)

| Test | Budget |
|---|---|
| **P1** — open build at 2 000 orders | total ≤ 500 ms; 2′ and read 5 ≤ 150 ms each; command p99 rise ≤ 20 ms during a build |
| **P2** — 31-date hub read | ≤ 300 ms |

A miss goes to the owner. Changing the cadence needs an OQ-5 ruling.

### 7.7 Bandwidth (for the owner's costing, Y-1)

**Per branch:** about 15 MB/day gzipped (about 55 MB raw).

**100 restaurants:**
- inbound to the cloud: about 45 GB/month, which AWS does not charge for;
- cloud peak: about 0.15 Mbps;
- per restaurant: about 1.5 kbps average, and about 40 kbps for a 7-doc batch in 10 s.

Any broadband or 4G link is enough.

---

## 8. Client contract

> ⚠️ Changed by v0.9.11 (QA28, §25 rows OV-1 – OV-5): the day list re-reads with Home and when the picker opens; whole-date lists name the open session ("open day"); "2nd / 3rd / {n}th day on this date"; a picked session on a date of two or more sessions keeps its report number in the header on Today / Yesterday too; Sales and Leakage say that a picked session is read as its whole date.

**Code layout:**
- Shared screens: `apps/client/src/features/owner-view/`.
- Adapters live per entry: `hubOwnerApi` in the new entry `admin-owner`, `cloudOwnerApi` in the owner app. `test/build-output.test.ts` keeps the JWT code out of the hub bundle.

**Hub page wiring:**
- `MODULE_PAGES` row `{ name: 'ownerView', href: '/admin/owner/', icon: 'chart', key: 'admin.nav_owner_view', query: '/admin/queries/owner-sync-status', permission: 'view-reports' }`.
- Add the `chart` icon path to `lib/page.ts`.
- Add `links.ownerView` (`existsSync` in `admin/routes.ts`).
- Add en and ur strings in `lib/strings.ts`.
- Add the `admin-owner` entry to `vite.config.ts` `ENTRIES`, the `package.json` build, and `build-output.test.ts`.
- Serve it with `registerClientDist` at `/admin/owner/`.
- A `tileLine` branch for `ownerView` (A1).
- Add a **"Reset owner sync"** button on the hub admin home (`close-business-day`), with a confirm dialog. It calls `POST /admin/owner-sync/reset`. **G-14:** while the status is `offline` or `unauthorized` the button is disabled with its reason ("Needs the internet" / "A reset can't fix a refused key"); it re-enables on the next status read. The route is unchanged.
- **G-13:** `/admin/owner/` starts with "← Hub admin".
- ⚠️ Changed by v0.9.10: the page shows the English / اردو switch of **01a v2.18 LS-3** (under the screens, next to the "same figures" note); the owner app's menu and sign-in page carry it per LS-1 / LS-2. 07 adds no rule of its own.

**Owner app:**
- **Nav (A4):** a first group "Business" with one entry, **Dashboard** (`#/dashboard`, icon `chart`; add it to the kit icon set if missing). The brand sub-line changes from "Restaurant setup" to "Owner app" (en + ur).
- **Landing (A4):** one allowed branch → that branch's Dashboard. Several → All branches (cards + combined total); a card opens that branch's Dashboard.
- The branch picker and the remembered branch (01b R4-2) stay for the config pages. These rows go to 01a §8.1 as a handoff row (01a's lead applies it; no 01a behaviour beyond the nav entry and landing).

**Tabs:**

| Tab | Shows |
|---|---|
| Home | **Scope (v0.9.4):** without a picked session, Home shows the newest business **date** with all its sessions merged (live from the open one), matching All branches; a picked session shows that session only ("DR-0030 only"), with no usual comparison when its date has two sessions. Header (session picker with "Day 2", "As of" = data time, sync state, "From an earlier hub" chip); **Yesterday card** (G-8: when the date shown is today and its open session opened < 60 min ago or the date has < 10 bills; it shows the **previous business date**, merged, compared with that date's own weekday, never a session of today); KPIs (Sales, Bills, Avg bill, Total leakage) with deltas and the dates "usual" used (§3.6); Needs your eye (each row → its evidence); sales so far vs usual; **Open now**: "Still open Rs Σ due · N bills · N open too long" (A6), fiscal "N sent · N waiting · N refused" (G-11); order type and payment method splits |
| Sales | The header names what the figures cover: a date with two sessions reads "Sat 5 Dec · whole date (DR-0029 + DR-0030)"; a range reads its dates (Q07-5, Q07-6). Range chips (≤ 31); hours or dates against the baseline; order type; payment method; payments by staff; tax by class; items table (before tax, by order day) with its help text; categories |
| Leakage | Total; one card per kind (requester / approver, reasons, "Other", evidence); cash per shift; payments to check; waste by stock item |

**UX rules:**
- Every number has a comparison or context.
- Leakage figures drill down to their evidence.
- Leaks are shown in Rs.
- Each chart has one sentence saying what it shows.
- A missing value shows "—" with a reason.
- Never colour alone.
- Plain words. **No "Z" on owner screens** (D-1); shared figures use the desk's wording and the desk's Urdu strings.
- Money in standard grouping (Rs 182,400); short forms (the one-line summary, combined totals, chart axes) may use "k" / "M".
- A stale figure is dimmed with its "As of", never shown as 0 or as live.
- Freshness is always visible.
- Phone-first, en / ur, RTL, kit parts.
- Home re-reads every 60 s while visible (00 §8.7).

---

## 9. Error catalogue additions

| Code | HTTP | Details | Where |
|---|---|---|---|
| **`PAYLOAD_TOO_LARGE`** | **413** | `{ limit_bytes }` (1 048 576 compressed from `bodyLimit`; 8 388 608 decoded from the parser) | Cloud ingest. Owner-approved (R3-m-2). Append it to foundation §6.2 as the first 413 row, and to `@pos/domain/src/errors.ts`. |

**Cloud error handler mapping:** any error with a `FST_ERR_CTP_*` code and a 4xx status maps as:
- 413 → `PAYLOAD_TOO_LARGE`;
- everything else → `VALIDATION_FAILED` (400).

None becomes a 500. This applies to every cloud route (C-7).

**Per-doc result codes** (`DOC_BRANCH_MISMATCH`, `DOC_INVALID`, `DOC_SCHEMA_UNSUPPORTED`) form a 07 result enum. They are not catalogue codes.

`SERVICE_UNAVAILABLE` (503), `BUSINESS_DAY_NOT_FOUND` and `VALIDATION_FAILED` already exist.

---

## 10. Tests

### 10.1 Normal gate (behaviour only; no timing asserts)

| # | Test |
|---|---|
| T1 | **Sales = Z `net_after_credits_minor`.** Cases: closed; open (= X, with an unrefunded return); two sessions on one date; a 30-hour session. Σ hours + `h_over` = Sales. **Σ `by_mode` = Σ (in − out)** of the report, on a day with change given (C-1). |
| T2 | **Items = Food cost.** Covers a deal, an option, a weighed line, a void, a comp and a return. |
| T3 | **Leak values = the report.** Splits + unattributed = value, including the **return** split from `returns_by_reason` on a day with a reopen (C-3). Reopen and return are each counted once. Not received is split by shift. An order on two bills doesn't duplicate its audit row. |
| T4 | **Reason codes and names.** `"Eid-Offer"` (a discount code) passes. A payment mode named `"Card · HBL"` passes, because names are array values (C-2). A note fails. `__proto__` fails. |
| T5 | **Statement pins:** build closed 12, open 21; push 3; hub reads 2 (incl. `owner-sync-status`, and `owner-home` with the previous session's doc); cloud `days` 1, `home` 2; ingest 3; reset 1. |
| T6 | **Merge:** one date with two sessions, and a 2-date range. Includes an older `schema_version` doc. |
| T7 | **Rules** E1, E2, E3, E4, E6, E7, E10, E15′ fire at their threshold and not below it. **Each rule row's `target` opens its kind and `ref` (A2).** **E6 fires for an after-print void that is the 51st-newest void** (`after_print_count`).<br>• E6: **print → void → reprint** fires (C-4); **print → line added → void** doesn't (N-5); a tap with no print ack doesn't.<br>• E7: a bill crosses the threshold **with no events** and fires (C-9); it matches the X's flagged list.<br>• E15′ uses the hub clock: a hub 5 min behind doesn't fire (C-10). **A hub 10 min behind → E7 fires at the same elapsed minute on hub and cloud** (N-4).<br>• **E15′ does not fire on a healthy hub with no events for 10 min.** |
| T8 | **Hub reads:** 403 before any statement; > 31 dates → 400; 404; `building`. |
| T9 | **Worker:** first-start reset before any push; closed-session pick order (§7.2 step 2, by `schema_version`); a figure-neutral rebuild updates `built_at` and pushes nothing; an overrun skips a tick. |
| T11 | **Whole-append pins** are unchanged. The `OwnerSyncReset` append is pinned like other single hub-stream appends. |
| T12 | **Hash** is stable and covers figures only. |
| T14 | **Push results:** the full §7.2 table. **Mutex:** a reset waits for an in-flight push to finish; the push's results apply before the reset clears the hashes, and no banner is set (C-6, N-8). |
| T17 | **Ingest:**<br>• a bad key plus a gzip bomb → 401, and the server answers the next request;<br>• a valid key plus a bomb → 413;<br>• a compressed body > 1 MiB → 413;<br>• `application/json` → 400;<br>• bad gzip → 400;<br>• `__proto__` → 400;<br>• an empty body → 400;<br>• a decoded body > 1 MiB is stored;<br>• `DOC_*` rejects while the other docs store;<br>• the route is in `ROUTE_CASES`;<br>• the cross-tenant case uses gzip. |
| T18 | **Store rule:** higher generation stores; higher seq stores; equal seq with a new hash stores; equal hash → `unchanged`; lower seq → `stale`. Two concurrent ingests leave the higher result. **A cloud restored behind the hub:** the generation is raised by `GREATEST`, and the next reset is unique (C-12). |
| T18b | **Restore drills.** (1) Restore + Reset → the current generation wins per date, and older dates stay visible with the label. (2) A replacement hub's first start resets automatically. (3) A restored hub without a Reset → `reset_required` on its first push (`hub_seq` went backwards, §6.2 step 2a), nothing stored, sticky until a Reset; the hub shows "Reset required" and the owner app "needs a Reset" (v0.9.5). |
| T19 | **Owner reads:** `assertBranchAllowed` runs first. |
| T20 | **Same output** on hub and cloud for the same docs, names, `now` and `earlier_hub`. |
| T21 | **Visibility** across three generations; an earlier-hub open session has no `live`. |
| T22 | **All branches:** cards plus a combined total; one branch offline; one with no history. |
| T23 | **Client:** both adapters; the Home states; the session picker; the earlier-hub chip; RTL; `build-output` has no `cloudOwnerApi` in the hub bundle; the owner-app landing (1 branch / several) and nav entry (A4); Reset disabled when offline / key refused (G-14); the back link (G-13); no "Z" in any owner string. |
| T24 | **Privacy.**<br>(a) **Static:** no forbidden **whole-word, table-qualified** column name appears in `apps/hub/src/owner-view/**` SQL (so `$.reason_code` isn't flagged by `reason`) (C-17).<br>(b) **Fixture:** void, comp and waste notes; a parking plate (raw and normalised); a **phone takeaway with a name, left open, so it is in `open_bill_rows`** (C-8); a buyer ID. The decoded payload contains none of them. |
| T25 | **Snapshot:** a commit between two statements doesn't change the doc. Meanwhile a `readDb` query and `billScopeOf` see the commit. |
| T26 | **Reset route:**<br>• needs `close-business-day`;<br>• is audited as `owner_sync_reset` (`subject_type 'device'`);<br>• cloud down → 503 and nothing changes;<br>• a double press does two resets, and the hub ends on the cloud's last value (C-5);<br>• **a hung push, then Reset → 503 within 25 s** (N-3);<br>• **no `/admin/commands/record-owner-sync-reset` route exists (404)** (N-2). |
| T28 | **Sync status (A1):** `owner-sync-status` before the first reset → `starting`; ok → `last_ok_at` moves on a heartbeat; offline → `status_at` stays at the first offline tick; set-aside count; 403 before any statement; the tile renders each state and a malformed reply shows no line. |
| T29 | **Clock hours (A3):** buckets by local clock hour with `utc_offset_ms` (a +05:00 hub); a session past midnight (24, 25); two sessions on one date sum by index; "usual by" at 14:41 uses `m = 41` and the label says 2:30 PM; the cloud gives the same answer as the hub (T20). |
| T30 | **Design-round fields:** comp net of removals = the desk's Free items (A5); `live.open_bills[].due_minor` Σ = the desk's "Still open" (A6); `baseline.dates` lists the dates used (A7); `yesterday` appears only under its rule (G-8); cloud `days` carries `sales_minor` (G-9); per-kind usual (G-10); `fiscal.acked` (G-11). Privacy (T24) still holds with `seating:` refs. |
| T27 | **05 patch:**<br>• each new report field (§4.3) has a 05 test;<br>• existing X/Z outputs are byte-identical apart from the added keys;<br>• **a Z with every new field passes `ZReportIssuedPayload`, and Close day appends it** (N-1);<br>• X 10 / Z 6 statement pins hold. |

### 10.2 Acceptance table

| Story / AC | Test |
|---|---|
| D22: sales, voids, discounts, payment methods, per branch and combined, read-only | T1, T3, T22, T19 |
| D22: sync status | T7 (E15′), T9, T14 |
| Sales reports AC 1: date range, branch, item, category, hour, order type, payment method, staff (payments) | T1, T2, T6, T22 |
| Sales reports AC 2: tax by class | T1 (taxes = Z) |
| Sales reports AC 3: remote view | T17–T22 |
| Sales reports AC 4: read-only | T8, T19 (GET only, no command routes except reset) |
| S1: needs attention + today's money | T7 |
| S6: voids / discounts / comps by requester and approver | T3 |

---

## 11. Build order (7 batches, TDD)

| # | Batch | Spec § | Tests |
|---|---|---|---|
| 1 | Hub `0044` (**with `owner_sync_state.last_ok_at`**, A1); `OwnerDay` type + Zod (**v0.9.2 fields:** `meta.utc_offset_ms`, void `after_print*`, `live.open_bills[].ref` / `due_minor`, `fiscal.acked`, `seating:` refs); hash; `ownerReadDb`; `OwnerSyncReset` event + audit action; `PAYLOAD_TOO_LARGE` in `errors.ts` and foundation §6.2; **the 05 patch (§4.3)**; the 08 `foodCostDayFrom` refactor | §2, §4.3, §5, §9, §3.3 | T11, T12, T27 |
| 2 | `readOwnerInputs` (report-first) + `foldOwnerDay` (clock-hour buckets, comp net, after-print counts, open-bill `due_minor`) | §3.2–§3.5, §7.1 | T1–T5, T24, T25, T29 (fold part), T30 (fold part) |
| 3 | `mergeOwnerDays`, `composeOwnerView` (hub-clock `now`), baseline (clock time, dates used, per-kind usual), 8 rules with targets, `yesterday` | §3.6 | T6, T7, T29, T30 |
| 4 | Worker (first-start reset, open build + freshness, closed pick order, FIFO mutex; status columns, A1); hub reads incl. `owner-sync-status`; page wiring; reset route (`writer.run`); runbook lines (rebuild `DELETE`, deploy order, Reset after restore) | §6.1, §6.2, §7.2, §8 | T8, T9, T26, T28 |
| 5 | Push + cloud ingest (route scope, `tenantGuardHook`, async parser, error-handler mapping), reset endpoint, generation store, visibility | §6.2, §7.3, §5.4, §9 | T14, T17, T18, T18b, T21 |
| 6 | Cloud reads + All branches + client screens from the design hand-off (Home, Sales, Leakage, adapters, en/ur, owner-app nav + landing) | §6.3, §8 | T19, T20, T22, T23 |
| 7 | E2E on the QA kit (internet cut, a restore drill, owner phone walkthrough); P1 and P2 on the pilot mini PC | §7.6 | — |

**Target files (C-18):**
- Hub: `apps/hub/src/owner-view/{inputs,worker,push,reset,queries}.ts`, migration `0044_owner_view.sql`.
- Domain: `packages/domain/src/owner-view/{fold,merge,compose,rules,types}.ts`.
- Events: `packages/events/src/owner-view/owner-day.ts`, `events/hub/OwnerSyncReset.v1.ts`.
- Cloud: `apps/cloud/src/modules/owner-view/{ingest,reset,reads}.ts`, the next cloud migration.
- Client: `apps/client/src/features/owner-view/`, entry `admin-owner`.

---

## 12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done

- Every test in §10.1 passes in the gate. P1 and P2 are recorded on the pilot hardware.
- Every statement pin holds. The whole-append pins are unchanged.
- The owner has walked through Home, Sales and Leakage on a phone over mobile data, on both hub and cloud, with real pilot data.
- The README module map row 07 is updated (built before 06; depends on 05 + 08). The 05 patch row (§4.3, all fields) and the foundation §6.2 row for `PAYLOAD_TOO_LARGE` are added.
- The restore runbook has the step: "after restoring a hub DB, press Reset owner sync".

### 12.2 Endpoint checklist

| Endpoint | Auth | Statements | Idempotent | Tests |
|---|---|---|---|---|
| GET `/admin/queries/owner-days` | admin + view-reports | 2 | read | T8 |
| GET `/admin/queries/owner-home` | admin + view-reports | 2 | read | T8 |
| GET `/admin/queries/owner-sales` | admin + view-reports | 2 | read | T8 |
| GET `/admin/queries/owner-leaks` | admin + view-reports | 2 | read | T8 |
| GET `/admin/queries/owner-sync-status` | admin + view-reports | 2 | read | T28 |
| POST `/admin/owner-sync/reset` | admin + close-business-day | 1 append + 2 writes (`writer.run`) | no (FIFO: a double press = two resets, harmless) | T26 |
| POST `/v1/sync/owner-days` | branch key (onRequest) | 3 | store rule | T14, T17, T18 |
| POST `/v1/sync/owner-days/reset` | branch key (onRequest) | 1 | no (by design; the hub keeps the last value) | T18b |
| GET `/v1/admin/owner-view/branches` | owner JWT | 2 | read | T22 |
| GET `/v1/admin/owner-view/days` | owner JWT | 1 | read | T19 |
| GET `/v1/admin/owner-view/home` | owner JWT | 2 | read | T19, T20 |
| GET `/v1/admin/owner-view/sales` | owner JWT | 2 | read | T19 |
| GET `/v1/admin/owner-view/leaks` | owner JWT | 2 | read | T19 |

### 12.3 Deferred until needed

| Item | Trigger to bring it back |
|---|---|
| Last backup time (D22) | 06 nightly backup ships → add `meta.last_backup_at` to the heartbeat |
| Menu engineering 2×2 | P3 story (stories-refined :1013) |
| Guest unhappiness + E14 | 07k quality metrics |
| Daily sheet flags + E13 | Owner asks for them; 08 pages show them meanwhile |
| E5 approver share, E11 printers, E12 sales below usual | Owner feedback after the pilot (E5 also touches "no ranking") |
| Branch league ranking | More than 3 branches, and the owner asks |
| Evidence for sales and items | Owner asks; the hub has the 05 / 08 pages |
| Automatic restore detection (epochs) | A restore is missed in practice, or 06 restore ships |
| Refresh of changes older than 14 business dates | The runbook `DELETE` exists; automate it if it's used more than once |
| Fiscal pending age, printer status remotely | 07d alerts |
| Version negotiation (`supported_versions`) | A second developer, or independent hub / cloud releases |
| Split the open doc's `live` into its own small cloud row | Cloud write IOPS > 50 % of the tier, or > 150 live branches (run 6 row 23) |
| Retention on cloud `owner_days` | Table > 10 GB (≈ 5 GB/yr at 300 branches) (run 6 row 24) |
| Tax-authority name from branch fiscal config (G-12; "PRA" stays in the desk strings) | A branch outside Punjab, or a second fiscal adapter |
| "Send to manager" image (idea 8) | Owner asks after the pilot; needs an OQ-6 row (staff names leave by WhatsApp) |
| Person sheet (idea 9) | 07k (People) |
| "Open in Audit log" deep link | 04 gets a row link with filters |
| By-hour across a multi-day range | Owner asks |
| Ideas 14 (changed since you last looked), 15 (top 3 items on Home), 16 (week card) | Pilot feedback |

### 12.4 07k (separate spec) carries these from runs 1–4

- **Promise:** `readyAtAccept`.
- **Ready set:** per (order, point).
- **Cook time:** `lineCookTimes`.
- **Exclusions:** counter / `single_tap` / `auto_done` / from-stock / zone / refunded.
- **Carried orders:** fold by subject, plus a prelude.
- **Approvals:** from `RequestAnswered`.
- **Fold inputs:** `actor_id` and the projection's skip rules.
- **Covers:** = Σ `TableOpened.party_size`.
- **Smaller items:** `SlipWarned` per hour; `TableCleaned` / `BillRequested`; the `is_food` formula; the served-time rule; session kinds; per-round service time; takeaway per token.
- **Merge rules** for its v2 sections.
- **Snapshot:** it uses the same `ownerReadDb`.

### 12.5 Open questions

None blocking. Two notes for the owner:
1. `CLAUDE.md` still names foundation v1.15 as the source of truth; v1.18 is approved, v1.19 comes with this module.
3. The 190 new Urdu strings in the hand-off (`urdu-todo.md`) are drafts; the owner reviews them before batch 6 ships.
2. The 05 patch (§4.3) is approved by the owner (Y-4). The 05 lead adds the README patch row in batch 1.

---

## 13. Run 5 resolution

| Run-5 item | v0.8 |
|---|---|
| C-1 | §7.2 step 1 (`open_as_of = now`), E15′, T7 |
| C-2 | §3.3 coverage note + 14-day window |
| C-3 | `CHECK_PRINTED_AT` in read 9, T7 |
| C-4 | `open_bill_rows` from 2′; read 14 dropped |
| C-5 | No age condition |
| C-6 | One ingest pin (3) |
| C-7 | §9 mapping |
| C-8 | §4 Contracts, §10.2 Acceptance, §12 DoD / checklist / deferred / open questions |
| YAGNI rows | KEEP / SIMPLIFY / CUT / DEFER as run 5 §2, **except rows 26–28** (gzip, `PAYLOAD_TOO_LARGE`, `tenantGuardHook`), which are **kept** by owner ruling Y-1 |
| Open questions | Y-1 (keep gzip), Y-2 (`close-business-day`), Y-3 (14 days) |

---

## 14. Run 6 resolution (`docs/reviews/07_v0.8_hostile_yagni_run6.md`)

| Finding | v0.9 | § |
|---|---|---|
| C-1 | net = in − out; change only as a memo | §3.2, T1 |
| C-2 | `by_mode` / `takings` are arrays; names are never keys | §3.2, §3.6, §5.3, T4 |
| C-3 | 05 patch: reopen / discount entries, `returns_by_reason` (Y-4); read 9 lists its actions | §3.4, §4.3, §7.1, T3 |
| C-4 | `CHECK_PRINTED_BEFORE`; E6 fires on print → void → reprint | §3.6, §4.3, §7.1, T7 |
| C-5 | Dedicated admin route + single-flight lock + internal command | §6.2, §12.2, T26 |
| C-6 | Results applied only if the sent generation is still current; lock shared with reset | §7.2, T14 |
| C-7 | 05 patch `shifts[].shift_id / reason_code`; takings net per taker | §3.5, §4.3 |
| C-8 | `open_bill_rows` contents corrected; labels from read 12; fold drops `identifier` / `customer_name` / `phone_last4` | §4.1, §7.1, §7.5, T24 |
| C-9 | `flag_minutes` in `live`; E7 computed in compose | §3.6, §5.3, T7 |
| C-10 | E15′ uses `last_hub_time − open_as_of` | §3.6, T7 |
| C-11 | `schema_version` for the pick; `hub_schema` dropped; CLI → runbook line | §5.1, §7.2 |
| C-12 | `GREATEST` on ingest; `restoreBump` bumps the generation | §6.2, T18 |
| C-13 | Reset `VALUES (…, 1)` | §6.2 |
| C-14 | Reset outside the ingest scope, with no body | §6.2 |
| C-15 | 8 rules (Y-5) | §0, §3.6 |
| C-16 | 08 `foodCostDayFrom`; throw → empty items | §3.3, §11 |
| C-17 | Audit mapping fields; T24a whole-word match | §1.4 R1, T24 |
| C-18 | Target files | §11 |
| YAGNI rows 5, 6, 11, 12, 18 | Applied as run 6 proposed | §7.2, §5.1, §3.2 |
| YAGNI rows 23, 24 | Deferred with triggers | §12.3 |
| Cut too far (§2.3) | Time-dependent fields → compose; reopen / return attribution → 05 patch; deploy-order runbook line | §3.6, §4.3, §7.2 |

---

## 15. v0.9 targeted-check resolution (`docs/reviews/07_v0.9_targeted_check.md`)

| Finding | v0.9.1 | § |
|---|---|---|
| N-1 | §4.3 per field: statement column, `ReportInput`, `buildReport`, `ReportDocInput` + `ZReportSchema` (optional keys); T27 parses a full Z and closes a day | §4.3, T27 |
| N-2 | `writer.run`, not a `CommandDef`; no command route (T26 404) | §6.2, §12.2, T26 |
| N-3 | One FIFO mutex; `AbortSignal.timeout(20 s)` on both cloud calls; 25 s lock wait → 503 | §6.2, §7.2, T26 |
| N-4 | Compose `now` = hub-clock time on both sides | §3.6, T7 |
| N-5 | `CHECK_SHOWED_BEFORE(b, added, t)`; read 9 passes `order_lines.added_at` | §3.6, §4.3, §7.1, T7 |
| N-6 | `foodCostDayFrom(config, { lines, invoiceLines, events, dayRows }, staffNames, warn?)` | §3.3 |
| N-7 | §11 batches 3–4, §12.1, §12.3 fixed; `kind` derived from `bill_id` | §4.1, §11, §12 |
| N-8 | Generation guard cut (the mutex covers it); `change_minor` cut | §5.3, §7.2, T14 |
| Run-6 PARTLY rows (C-3, C-5, C-7, C-11, C-15, C-16, YAGNI 6) | Closed by N-1, N-2, N-6, N-7 | — |

---

## 16. v0.9.2 resolution (owner design round, 2026-12-12; `docs/design/handoff/07-owner-view/GAPS.md`)

| Item | v0.9.2 | § | Build impact |
|---|---|---|---|
| A1 / G-1 | `owner-sync-status` read (2 statements); `last_ok_at`; `status_at` = last change; tile `query` | §5.1, §6.1, §7.2, §7.4, §8, T28 | Batch 1 (`0044` column; not merged, so it is edited in place), 4 |
| A2 / G-2 | void `after_print` + `after_print_count` / `_minor`; rule `target` | §3.4, §3.6, §5.3, T7 | Batches 1 (schema), 2, 3 |
| A3 / G-3 | clock-hour buckets, `meta.utc_offset_ms`; usual by clock time, label to :00 / :30; merge by index | §3.2, §3.6, T29 | Batches 2, 3 |
| A4 / G-4 | owner-app Dashboard nav + landing; handoff row for 01a §8.1 | §8, T23 | Batch 6 |
| A5 / G-5 | comp = comps − removals (desk Free items) | §3.4, T30 | Batch 2 |
| A6 / G-6 | `live.open_bills[].due_minor` + `ref` from `OpenBillRow` (05 unchanged) | §5.3, §8, T30 | Batches 1 (schema), 2 |
| A7 / G-7 | `baseline: { weekday, dates, n }` | §3.6, T30 | Batch 3 |
| G-8 | `yesterday` on `.home`; the previous closed doc joins the doc statement | §6.1, §6.3, §8, T30 | Batches 3, 4, 6 |
| G-9 | cloud `days` carries `sales_minor`, `bills`, `z_no`, `closed` | §6.3, T30 | Batch 6 |
| G-10 | per-kind whole-day usual | §3.4, T30 | Batch 3 |
| G-11 | `live.fiscal.acked` | §5.3, T30 | Batches 1 (schema), 2 |
| G-12 | Deferred | §12.3 | — |
| G-13, G-14 | back link; Reset disabled with a reason | §8, T23 | Batch 6 |
| D-1 – D-4 | Owner rulings | §0 | — |

**Unchanged:** build statement counts (closed 12, open 21), the 05 patch (§4.3), error codes, the push and ingest pins, the cloud tables.

---

## 17. v0.9.3 resolution (build reports, 2026-12-12)

| Item | Settled | From | § |
|---|---|---|---|
| Clock-time formula | `L = now − day0` (v0.9.2 text added the offset twice) | Lane B | §3.6 |
| G-5 deals | Items row keyed as Food cost (`line_kind` + id), deal `category_id` null | Lead, owner | §5.3 |
| G-6 | `item_removed`, `order_cancelled` not read; not leakage (05's day report doesn't count them, `reports.ts:189`) | Lead, owner | §7.1 |
| Comp split | `by_reason` = `comp_category`; consumer-kind split dropped | Lead report | §3.4 |
| G-7 waste | Raw valued at frozen cost; cooked counted in `unvalued_count`, never Rs 0 | Lead report | §3.4, §5.3 |
| Splits | `unattributed_minor` = value − Σ attributed rows | Lead report | §3.4 |
| `minor_per_unit` | Compose option; thresholds in whole units | Lane B | §3.6 |
| E15′ wording, E2 medium, E6 rows, ties, `not_live` | As §3.6 | Lane B | §3.6 |
| Range / combined / older-doc usual | As §3.6 | Lane B | §3.6 |
| Yesterday's usual | Home read also fetches the previous session's weekday baseline | Lane B | §6.1, §6.3 |
| `earlier_hub` | Against the highest stored generation | Lane C | §5.4 |
| Push contract | Results in order; duplicate id → `DOC_INVALID`; schemas in `@pos/events` | Lane C | §6.2 |

**Unchanged:** build pins (closed 12, open 21), ingest 3, reset 1, the 05 patch, error codes.

---

## 18. v0.9.4 resolution (QA round 1, 2026-12-13; `docs/reviews/07-owner-view-qa1.md`)

| Finding | Ruling | § |
|---|---|---|
| Q07-47 BLOCKER restore | `hub_seq` in the envelope; `max_hub_seq` + sticky `needs_reset`; reset_required until Reset; owner shows Not live "needs a Reset" | §5.4, §6.2, §3.6 E15′ |
| Q07-48 empty / swapped hub | `earlier_hub` against `branch_owner_sync.generation`; an earlier-hub open session is never live | §5.4 |
| Q07-44 "as of" | Data time only; compose `now` stops at `last_hub_time` when not live | §3.6 |
| Q07-40 BLOCKER tax | Report tax lines 1:1 | §3.3, §5.3 |
| Q07-5, Q07-26, Q07-50 | Home = whole date; picked session alone, no usual when 2 sessions; Yesterday = previous date with its own weekday; Sales / Leakage headers name the whole date | §8 |
| Q07-1, Q07-9 | `sums.items_meta` (coverage_bp, revenue, open_units); margin "—" when uncosted; "Unreliable" < 95 % | §5.3, §8 |
| Q07-41 | Usual Rs 0 is a usual | §3.6 |
| Q07-45, Q07-46, hub tile | E15′ row opens an explanation sheet; All-branches card "Not live · since h:mm a"; tile 12-hour time, "last sent" from `last_ok_at` | §3.6, §7.4 |
| Fiscal row | `live.fiscal` null with no fiscal adapter; no row | §5.3 |
| Client-only findings (Q07-3, 4, 6, 8, 11, 12, 13–39, 42, 43, 49) | Fixed to the rules already in §3.6 / §8: compose's values only, data-time freshness, URL state, layout ≥ 14 px, RTL | §8 |
| Q07-2 (01b People scoping), Q07-10 (01a refresh grace) | Other modules' code, fixed in the same pass; their specs get a row at their next bump | — |

**Schema:** `OwnerDaySchemaV1` changes in place (`money.taxes` lines, `sums.items_meta`, nullable `live.fiscal`): v1 has not shipped to any branch yet. The cloud migration adds `max_hub_seq` and `needs_reset` to `branch_owner_sync` (unmerged migration, edited in place).
**Unchanged:** build pins (closed 12, open 21), ingest 3 statements on the normal path, reset 1.

---

## 19. v0.9.5 resolution (fix-pass decisions, 2026-12-13)

| Item | Ruling |
|---|---|
| T18b (3) | Expects `reset_required` (step 2a), not `stale` |
| "Needs a Reset" scope | Banner on every view of that branch (Home, Sales, Leakage, All-branches card); only open-session figures dim; closed past days keep their figures (they were accepted before the restore) |
| Q07-43 | Compose returns ≤ 50 rule rows; Home shows 12 + "N more" that expands in place; the count badge and the strip use the same total |
| Q07-23 | Weighed items: "2 orders" instead of units; kg needs a weight field, deferred to §12.3 (trigger: owner asks) |
| Help texts | Every leakage help text uses the same wording rules as the void text (no "before it was billed" where after-print rows can appear) |

---

## 20. v0.9.6 resolution (QA round 2, 2026-12-14; `docs/reviews/07-owner-view-qa2.md`)

These rows override earlier text where they differ.

| Finding | Ruling | Side |
|---|---|---|
| **Q07-51 BLOCKER** | §7.2: `open_as_of` follows the version the cloud holds; a set-aside doc retries on every new hash. While the open doc is pending or set aside past 5 min, E15′ fires "Data delayed" (C-10 rule unchanged, now fed truthfully). Hub tile: when `set_aside > 0` the main state is "N day(s) not accepted", never "Up to date" next to it (Q07-60), singular / plural right. | hub + client |
| **Q07-52 – Q07-55 business date** | The client never uses the phone's calendar date. "Today" = the open session's `business_date` (none open → the newest business date, labelled with its own date). "Yesterday" = the business date before it. "7 days" / "28 days" = the last 7 / 28 business dates ending at "today". Labels "Today" / "Yesterday" follow the same rule. A range that contains an open session is "Live · as of", never "Closed"; "Closed" only when every session shown is closed. | client |
| **Q07-56** | Home without a picked session on a two-session date: note "Whole date: DR-0022 + DR-0023", strip names both. "These figures are for this day only" appears only for a picked session. | client |
| **Q07-57** | An earlier-hub open session is "From an earlier hub · not closed" on the All-branches card and the Home strip; never "Closed" or "all clear". | client |
| **Q07-58** | Row jumps scroll the content area only; the shell, branch header and strip stay in place. | client |
| **Q07-59** | 404 BUSINESS_DAY_NOT_FOUND for a picked day: "This day isn't available" + a link to the newest day; not a network error. | client |
| **Q07-61** | Total leakage shows "Rs 0"; no "× usual" chip when today's value is 0. | client |
| **Q07-62** | Hub admin shows the §7.2 banner text for `reset_required`. | hub |
| **Q07-1 (still)** | The owner view shows a margin only where the Food cost page shows one for that item / category; otherwise "—". The fold carries Food cost's per-item recipe status. | hub + client |
| **Q07-10 (still)** | **Accepted for the pilot:** sign-out revokes the refresh token; an already-issued access token lives ≤ 60 min. Revisit with the owner-app auth (01a) if a lost-phone case comes up. Deferred, §12.3. | — |
| **Q07-11 (still)** | All branches re-reads every 60 s while visible, like Home. | client |
| **Q07-19, 25, 37, 42 (still)** | C card "Not synced yet"; spacing in Leakage hero and kind titles; "Pick dates" reachable at 391 px; strip after a close says "Day closed", not "all live". | client |
| **Q-1** | E15′ sheet for "Hub offline" also lists "the hub's key may be refused or it may need a Reset: check the hub admin page". | client |
| **Q-2** | §6.2 step 2 (lower generation) records `stale_hub_seen_at` on `branch_owner_sync`; when the current generation has been silent > 3 min and a lower-generation hub pushed in the last 3 min, E15′ reads "The branch hub needs a Reset (was it replaced?)". | cloud |
| **Q-3** | The hub page's "as of" uses the last worker check time (same meaning as the cloud's `open_as_of`), not the build time. | hub |
| **Q-4, Q-8** | "Now" caption sits at the now dot; Urdu strip dates in LTR isolates. | client |
| **Q-5 after-print removal** | Read 9 includes `item_removed` rows whose line showed on a printed check (`CHECK_SHOWED_BEFORE`); they count as **Void value** with `after_print` and fire E6. Removals before any check print stay out (G-6). Cross-module: the desk lane is asked to require a void with approval for a line on a printed check. Build pins: read 9 stays 1 statement. | hub |
| **Q-6, Q-7, Q-9, Q-10** | Accepted as built (one Reset per double tap; token labels may repeat after a restore; links carry dates; the tile layout is the owner's ruling). | — |

---

## 21. v0.9.7 resolution (QA round 3, 2026-12-14; `docs/reviews/07-owner-view-qa3.md`)

These rows override earlier text where they differ.

| Finding | Ruling | Side |
|---|---|---|
| Built after v0.9.6 | Q-2: E15′ `hub_replaced` when the current generation has been silent > 3 min and `stale_hub_seen_at > last_push_at`, cleared by the next current-generation push. Item rows carry Food cost's recipe status and `weighed`. All-branches card carries `not_closed_earlier_hub` and `synced` | — |
| **Q07-63 BLOCKER** | Payments taken by staff = 05's `takings_by_taker.amount_minor` as is (already net of cash given back); never subtract `out_minor` again. Σ staff = Σ payment methods on every day and range (test) | hub |
| **Q07-64 BLOCKER** | The owner view sits in the kit's scrolling content area (`.pos-content`), so Home, Sales and Leakage scroll at every size; row jumps (Q07-58) scroll that area only. Test: at 390, 800, 1280 and 1920 px every section is reachable by wheel / keyboard | client |
| **Q07-65 BLOCKER** | `/branches` without `business_date`: each card shows its own branch's **current business date** (its open session's date; with none open, its newest date), labelled with that date when the cards differ; the combined total sums those cards. "Yesterday" = each branch's previous business date. With `business_date`, every card uses that date (as now). Never one date picked by the most advanced branch | cloud + client |
| **Q07-66** | The cloud sets `open_as_of = hub_time` when this push stores or confirms (`unchanged`) the doc of `open_business_day_id`; otherwise it keeps the hub's sent value (the held version's time). Same after a Reset and a set-aside retry. No lag, no false "Data delayed" | cloud |
| **Q07-67** | Every freshness strip (Home, Sales, Leakage, ranges) uses the view's `not_live`, not only the browser's read state | client |
| **Q07-68** | The after-print test for an `item_removed` row finds the check print by the line's **order** (any bill or bill key it was on, open or paid), so an open takeaway counts at once; a cancelled bill keeps the void | hub |
| **Q07-69** | An earlier-hub open session is not live: compose `now` stops at `last_hub_time` (bug: it used cloud now). One banner at a time, priority: needs a Reset / hub replaced > earlier hub > not live. Re-push after a Reset (Q-15): accepted for the pilot (≤ 7 docs a tick) | cloud + client |
| **Q07-70** | Combined "as of" = the oldest time among open or not-live cards; closed cards count only when every card is closed (then the newest close) | client |
| **Q07-71** | A card with an unclosed earlier-hub or needs-Reset day shows no comparison, like Home | client |
| **Q07-72, Q07-73** | No leading separator in the hub footer. Order types, service charge and other splits that are Rs 0 over the whole range shown are hidden; "compared at the same time of day" only on a live comparison | client |
| **Q07-19 / Q-12** | A synced branch with no day yet: "No days yet · hub connected, last heard h:mm" on the card and every tab (the freshness line from `last_push_at`) | client |
| **Q-11** | Busiest hour: a usual of Rs 0 from 2 or more dates reads "usual Rs 0" | client |
| **Q-8** | Urdu strip and footer dates in LTR isolates | client |
| **Q-13** | Desk ticket (cross-module): after a check print, removing a line needs a void with approval | desk lane |
| **Q-14, Q-15, Q-16** | Accepted as built for the pilot | — |
| **Sizes not testable in Chrome QA** | The fix pass adds a Playwright layout audit: every screen and main state at 390×844, 800×1280, 1280×800, 1920×1080, en and ur: screenshots, no horizontal overflow, every section reachable by scroll, no text < 14 px | client |

---

## 22. v0.9.8 resolution (QA round 4, 2026-12-14; `docs/reviews/07-owner-view-qa4.md`)

These rows override earlier text where they differ.

| Finding | Ruling | Side |
|---|---|---|
| Built after v0.9.7 | Push envelope `utc_offset_ms` (corrected in v0.9.9; the row first said `hub_tz`); `/branches?previous=true` = each branch's previous business date; with `business_date` and `previous` together → 400 VALIDATION_FAILED (Q-18); page-level date empty when cards' dates differ; a branch with no day returns `synced` and `last_push_at` | — |
| **Q07-74** | E1 fires on the absolute difference (unchanged); wording by sign: short → "Cash short Rs 1,999", over → "Extra cash Rs 2,000"; the amount column shows the absolute amount, never a sign or a double negative. Same in Urdu | client |
| **Q07-75** | Cash-per-shift rows stack (name, time range, chip) at ≤ 800 px; nothing overlaps. The layout audit also checks that text boxes don't overlap one another | client |
| **Q07-76** | A removed or voided deal is ONE evidence row labelled with the deal's name ("Family deal × 1"), value = the deal's price; its parts are not separate rows; the kind's count counts top-level lines (a deal = 1) | hub |
| **Q-19** | Removed or voided lines (and their deal parts) are never "sold": Item sales and Food cost exclude them (fix in the shared `foodCostDayFrom`, so both pages change together; 08 gets a row at its next bump) | hub |
| **Q-21** | Per-order-type bill counts sum to Sales bills; a reopened bill counts once | hub |
| **Q-17** | A set-aside doc also retries every 5 min (plus new hash, boot, 24 h) | hub |
| **Q07-77** | Impossible calendar dates → 400 VALIDATION_FAILED on every route, never 500 | cloud |
| **Q07-71 (partly)** | Home shows no comparison for an unclosed earlier-hub or needs-Reset day, same as the card | client |
| **Q07-19 (partly)** | A branch with no day never gets an invented date on Today or Yesterday cards: "No days yet · hub connected, last heard h:mm"; Sales and Leakage show the same empty state (Q07-79) | cloud + client |
| **Q07-58 (still)** | The branch header and freshness strip stay visible (sticky with the tabs) while the content scrolls; a row jump lands the row mid-view | client |
| **Q07-78** | With ≥ 2 baseline dates, never "first <weekday> here"; a usual of Rs 0 at an early hour is a usual | client |
| **Q07-80** | "Now" marks the current hour only on a live open-day chart, with the axis running to now; not-live, needs-Reset, earlier-hub and closed charts end at their "as of" with no "Now" | client |
| **Q07-81** | Average bill "—" with 0 bills; empty split cards are hidden; a day with no sales says "No sales yet" | client |
| **Q07-82** | Shift reasons use the desk's wording ("I may have miscounted") | client |
| **Q07-83, 84, 86, 87, 88, 89** | Phone header never truncates the branch or date (wrap, DR number never split, bidi-safe); Urdu: hour axis not clipped, footer inside the screen, time ranges in order, "Rs" + amount kept together with a space, no English left; item and category apart; "Rs" on every money tile; no spaces inside parentheses; all-closed strip says "All days closed" | client |
| **Q07-85** | Audit fixtures follow the spec states (earlier hub without E2 / E7; a picked second session with no usual; not-live times consistent) and add: cards with different dates, Sales / Leakage with no data, a Rs 0 day | client |
| **Q07-90** | The owner-app sign-in page uses Urdu strings under `dir=rtl`, or stays LTR when its strings are English (01a page, fixed in this pass) | client |
| **Q-20** | Desk issues go to the desk lane (cross-module) | desk lane |

---

## 23. v0.9.9 resolution (QA round 5, 2026-12-15; `docs/reviews/07-owner-view-qa5.md`)

Round 5 re-tested 23 items (19 fixed, 2 partly, 2 covered by tests and shots, 0 regressions); money parity and privacy clean. **Merge bar met.** Remaining items are fixed in the merge pass:

| Finding | Ruling | Side |
|---|---|---|
| **Q-22 / Q07-76 residual** | Investigate the 13 Dec raw audit rows. If a deal part can precede its header or carry a different action on NEW data (e.g. a part voided before the deal is removed), fold it into the deal row whatever the order or action, with a test. If it comes only from pre-fix events, note it and close | hub |
| Q07-84 (partly) | "2:31 PM تک": put the space outside the isolate (or a non-breaking space) so it renders | client |
| Q07-91 | Urdu rows: a Latin label keeps the row's RTL start (`justify-self: start` on the isolate, or wrap it) | client |
| Q07-92 | All-branches card titles wrap (`overflow-wrap: anywhere`) | client |
| Q07-93 | The never-synced fixture card has no date (matches live) | client (fixture) |
| Q07-94 | Urdu compact money uses Urdu words, no "million" | client |
| Q07-95 | One "since" time for one state on Home and the card; the data-delayed body text doesn't say the hub is offline | client |
| Q07-96 | Closed day with no sales: "No sales on this day" | client |
| Q07-97 | Earlier-hub note label on one or two lines, no repetition | client |
| **Q-23** | E7 keeps 05's rule (age from the bill's first open, as the desk X shows). Accepted | — |
| **Q-24** | E4 still applies on an unclosed day (leakage so far vs the whole-day usual is meaningful); Q07-71 covers the sales comparison only. Accepted | — |
| **Q-25** | As built: the live chart's axis runs to the end of the business day with "Now" at the current hour (the usual line ahead of now is useful). §22 Q07-80's "axis running to now" is replaced by this | — |
| Q-26 | Kit notes; 136 shots / 216 audited checks. No product change | — |
| Q-27 | Desk items go to the desk lane (PR #707 may already fix the stale Cash / Card buttons) | desk lane |

**Status after the merge pass:** IMPLEMENTED on `build/07-qa1-fix` → merged into `build/07-owner-view` → PR to `main`. Open for the pilot: P1 / P2 perf on the pilot box, the owner's phone walkthrough over mobile data, the Urdu review (`urdu-todo.md`), and Q07-10 (deferred).

---

## 24. v0.9.10 resolution (merge, 2026-12-15)

| Item | Ruling | Side |
|---|---|---|
| Status | **IMPLEMENTED**: `build/07-owner-view` merged into `main` by PR #709 (2026-12-15); the specs README row 07 by PR #710. Open for the pilot (unchanged): P1 / P2 perf on the pilot box, the owner's phone walkthrough over mobile data, the Urdu review (`urdu-todo.md`), Q07-10 (deferred, §20). Pending: the 07 = desk agreement test, added by `lane-05/desk-07g` (07 reached `main` first). | — |
| Language switch | The final check found no language switch in the owner app. Ruled in **01a v2.18 LS-1 – LS-3** (owner 2026-12-15): English / اردو in the owner app's menu (side menu on a phone), on its sign-in page and on `/admin/owner/`, the 02b QK-3 picker, remembered per device, applied at once. 07 points to it (§8 hub page); no 07 screen, read or string changes beyond hosting the picker. | client (01a) |


## 25. v0.9.11 resolution (QA28, 2026-12-17)

Owner QA28 request (17 Dec 2026), from the QA27 production run (`docs/reviews/00-qa27.md`; three business days, DR-0001 – DR-0003, more than one on 17 Dec). Client only (`apps/client/src/features/owner-view/`), the same screens on the hub page and in the owner app.

| Row | Bug | Rule | Tests |
|---|---|---|---|
| OV-1 | #68: a closed day shown "live" in the picker, with a stale amount. | **The day list is never older than Home.** Cause: the list (`/days`, `owner-days`) was read once when the view opened, so a day that closed (or opened) later kept its old state and Sales in the picker, in "Today" / "Yesterday" (§20 business date) and in the Sales / Leakage strip (`rangeHasOpen`). Now the list is re-read with every Home read (the 60 s re-read while visible, 00 §8.7; the re-read on coming back to Home, Q07-11) and each time the picker opens (+1 read per Home read, the read §6.1 / §6.3 already has; no new endpoint). A failed re-read keeps the last list (as Home's figures). | client `OwnerView.test` "[07 v0.9.11 OV-1]" |
| OV-2 | #82: "2nd day on this date" on the 3rd session of a date. | **Each session of a date says its own place**, counted oldest first: none on the first, "2nd day on this date", "3rd day on this date", "{n}th day on this date" (n ≥ 4; Urdu "اس تاریخ کا {n}واں دن", 2nd / 3rd as before). The same words head Home's Day 2 note (`data-day2`), which now shows on every session after the first and names the first session's report. | client `OwnerView.test` "[07 v0.9.11 OV-2]" |
| OV-3 | #80: header "DR-0001 + DR-0002" while DR-0003 was in the figures. | **A whole-date list names every session in the figures**, oldest first: a session with a report number reads it, a session without one yet (open, or still building) reads **"open day"** (`owner_view.session.open_part`), e.g. "Today · 17 Dec · whole date (DR-0001 + DR-0002 + open day)". Home's whole-date note and the closed strip use the read's own `sessions` (Q07-56); Sales / Leakage use the (re-read, OV-1) day list for that date. | client `OwnerView.test` "[07 v0.9.11 OV-3]" |
| OV-4 | #58: two sessions on one date both read the same header ("Today · 17 Dec"). | **A picked session on a date with two or more sessions keeps its report number in the header on every date**, Today and Yesterday included: "Today · 17 Dec · DR-0002"; an open one "Today · 17 Dec · open day". (Was: Today / Yesterday returned before the two-session check.) The picker rows of such a date show the number (or "open day") in the title (as before) and the live dot for the open one. | client `OwnerView.test` "[07 v0.9.11 OV-4]" |
| OV-5 | #69: the Leakage tab "drops the picked day". | Reproduced only on a date with two or more sessions: Sales and Leakage read by date (Q07-5, §6.1 `owner-sales` / `owner-leaks` take `from` / `to`; no session read exists), so a picked DR-0001 showed the whole date — by design, but the screen did not say so. On a one-session date the picked day is kept (test). **Rule:** when the picked session's date has two or more sessions, Sales and Leakage show the note "You picked {dr}. Sales and Leakage show the whole date: {list}. Home shows {dr} alone." under the strip, with the OV-3 list; the header names the whole date as before. A per-session Sales / Leakage read would need a new read on hub and cloud: not in this version (open question, owner). | client `OwnerView.test` "[07 v0.9.11 OV-5]" |

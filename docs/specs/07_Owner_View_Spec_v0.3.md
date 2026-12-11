# 07 — Owner View (hub page + cloud sync + owner app) — Spec v0.3

**Status:** DRAFT. Next step is hostile review run 2 in a fresh session.
**Module map row:** 07 "Owner View" (docs/specs/README.md).
**Rigor tier:** T2.
**Inherits:**
- Foundation **v1.18** §6 Shared Standards;
- 00 HPA **v1.18** (admin sign-in, `view-reports`, 00 row H-1);
- 01a **v2.16** (branch API key `tenantScope: 'branch-key'`, owner JWT `tenantScope: 'jwt'`, `assertBranchAllowed`, `branches.hub_last_seen_at`);
- 05 **v1.0.35+** (`buildReport`, X/Z, R-85);
- 08 **v1.4.3** (Food cost reads, `business_day_id`).

**Base:** `main` @ `a5a2334` (2026-12-11). Hub migrations go up to `0043`, cloud migrations up to `0029`.

**Changelog:**
- **v0.3** (2026-12-11) fixes hostile run 1 (`docs/reviews/07_v0.2_hostile_run1.md`: 4 Blocker, 11 Major, 20 Minor, 5 Nit). The resolution table is §15. Main changes:
  - The day document is keyed by the **day session** (`business_day_id`), not the date (B-1).
  - **Sales** is Z `net_after_credits_minor`, by owner ruling (B-2).
  - Free text and car plates never leave the hub (B-3).
  - A `hub_epoch` stops a restored hub from going stale in the cloud (B-4).
  - **No live projection.** Kitchen facts come from an incremental, time-sliced event fold off the command path (M-1, M-5).
  - Order promise and order-ready now follow the code (M-2).
  - Closed-day changes are found by an event scan cursor (M-3).
  - People inputs come from events, which are never pruned (M-4).
  - Batch failures and gzip limits are defined (M-6).
  - Schema versioning rules are added (M-7).
  - Days are merged with an explicit rule for every field (M-8).
  - Time buckets count from when the session opened (M-9).
  - Tap-compliance denominators are defined (M-10).
  - Leak values come from the Z's own report (M-11).
- **v0.2:** added sync. **v0.1:** hub only.

---

## 0. Owner rulings

**Rulings given 2026-12-11** (23:10, 23:12 and 23:20 PKT). None of these are reopened.
- **OQ-1, build now:** build 07 now, before 06, as its own parallel lane under the system lead. This overrides the Nov 23 "sync after pilot" ruling, but only for this one-way channel.
- **OQ-2, access:** on the hub, users with `view-reports` (allowed or requires_approval). In the cloud, owner users, limited to their `allowed_branch_ids`.
- **OQ-3, thresholds:** the "Needs your eye" thresholds are constants until 07c.
- **OQ-4, baseline:** the same weekday over the previous 4 closed sessions. With fewer than 2, show "Not enough history yet".
- **OQ-5, push cadence:** push every 60 s when something changed, otherwise send a heartbeat.
- **OQ-6, what goes to the cloud:**
  - Allowed: staff names, table codes, item names and Rs amounts.
  - Never sent: buyer IDs, fiscal tokens, payment references, phone numbers, car plates and any free text (§9.4).
- **No staff ranking.** Show figures beside the team median only.
- **B-2, Sales:** dashboard **Sales = Z `net_after_credits_minor`**. That is what customers paid (tax and service charge included) minus credits, by the day the invoice was issued (owner, 2026-12-11 23:20).

---

## 1. Scope

**In:**

| Id | Part | Where |
|---|---|---|
| A1 | **Owner fold:** a pure `foldOwnerDay` in `@pos/domain` plus hub reads that feed it | §3 |
| A2 | **Day document** `OwnerDay` v1: one per **day session**, stored in hub `owner_days` | §4 |
| A3 | **`mergeOwnerDays` + `composeOwnerView`** in `@pos/domain` | §5, §6 |
| A4 | **Hub page** `/admin/owner/` and six `GET /admin/queries/owner-*` reads | §7, §10 |
| B1 | **Hub owner worker** (`owner-worker`): builds, scans for dirty days and pushes | §8 |
| B2 | **Cloud ingest** `POST /v1/sync/owner-days` and cloud `owner_days` | §9 |
| B3 | **Cloud owner reads** `GET /v1/admin/owner-view/*` and the multi-branch league | §9 |
| B4 | **Owner app Dashboard**, sharing its screens with the hub page | §10 |

**Out, each with its reason:**
- **06 event sync, cloud restore and the cloud audit model:** module 06.
- **Targets, expenses and wages:** 07c.
- **Push alerts and digests:** 07d.
- **AI:** the Nov 4 ruling.
- **Delivery and Customers:** not on main.
- **README 07 row (05 R-1) "failed-PIN and notice-seen lists":** goes to 07d with alerts.
- **README 07 row "tax report":** the Z already carries it. The dashboard shows only "Tax collected".

**In from the README 07 rows:**
- **03a "overload events":** `SlipWarned` count per station × hour (§5.4).
- **03a "pressure history":** out. It goes to the Pro what-if simulator.

**Hard rules:**
- **R1 — No new captured data.** No new events, no config changes, and **no new live projection**. The whole-append statement pins stay as they are on main (M-1).
- **R2 — Sales equals the Z.** A session's Sales = `buildReport(...).net_after_credits_minor` for that session, the same figure the X shows open and the Z shows closed (owner ruling B-2). It is never recomputed.
- **R3 — Item sales equal Food cost, and say so.** Per-item revenue and cost are exactly the Food cost page's, for the same `business_day_id` (08c `lineRevenue`, `sale_line_costs`). They are labelled **"Item sales (by order day)"**, and §5.2 shows a **reconciliation line** to Sales instead of claiming the two are equal (B-2).
- **R4 — README 07 handoff rows are honoured:**
  - deal parts by `allocated_price_minor`, with option charges under the part's item;
  - category from the copied `ItemAdded.category_id`;
  - weighed lines from their weight event;
  - kitchen stats from `FireDispatched.reason` and the `ItemStarted`/`ItemDone` sources;
  - missed fire = `FireDispatched.due_at <` the preceding `HubStarted.hub_up_at`.
- **R5 — Same figures everywhere.** The hub page and the owner app render `composeOwnerView(mergeOwnerDays(docs), …)` over the same docs, with the same `now`.
- **R6 — Never blocks service.**
  - Nothing 07 does runs inside a command's transaction.
  - Building is time-sliced: each slice is ≤ 50 ms of CPU, with `setImmediate` between slices.
  - Only the worker writes, through the hub's single writer.
  - T9 measures command p99 **during** a build.
- **R7 — A bad doc never blocks the queue** (README 06 row, 01b B22).
- **R8 — Privacy by construction.** Every string that leaves the hub is an id, an enum code, a configured name (staff, item, category, station, payment mode, table code) or a fixed template. No field is ever copied from free text (B-3).

---

## 2. The day session

- A **day session** is the stretch between a `BusinessDayOpened` event and the next one, or "now" if no later open exists.
- **`business_day_id`** = that `BusinessDayOpened` event's `event_id`. This is the id the Food cost page and the 08 inventory events already use.
- A business date can hold two sessions: 05 R-85 allows close, reopen and close on the same date, and each gets its own Z.
- **Session range:** `open_seq` = the open's seq, and `end_seq` = the next open's seq (exclusive), or `+∞` while open. `closed` = a `BusinessDayClosed` with seq in the range; `z_no` = the Z issued in the range.
- **Session window:** `opened_at` = the open's `recorded_at`, and `closed_at` = the close's `recorded_at` or `null`.
- **Every source is selected by session, the way the X and Food cost already select it:**
  - invoices and audit rows by `seq`/`ord` in the range;
  - order lines by `added_seq` in the range (Food cost rule);
  - shifts by "opened in the window" (X rule);
  - inventory by its own `business_day_id`.
- A **date range** in the UI means every session whose `business_date` falls in it. A **weekday** is the weekday of `business_date`.

---

## 3. Owner fold (A1)

`buildOwnerDay` is split in two (m-11):

1. **`readOwnerInputs(db, session, cursor?)`**, in `apps/hub/src/owner-view/inputs.ts`. These are hub SQL reads with a fixed, pinned statement list (§3.2).
2. **`foldOwnerDay(prev | null, inputs, ctx)`**, in `@pos/domain/owner-view/fold.ts`. It is pure, does no I/O, and is deterministic for a given `ctx.now`. A later 06 can call it in the cloud with inputs taken from synced events.

### 3.1 Event-derived facts (no projection)

Kitchen, service, sessions and answer times come from **events**, which are never pruned (M-1, M-4):

```sql
SELECT seq, event_type, payload, recorded_at FROM events
 WHERE branch_id = ? AND seq > ? AND seq < ? AND event_type IN (<FOLD_TYPES>)
 ORDER BY seq LIMIT 2000            -- one slice; the worker loops slices (R6)
```

- **`FOLD_TYPES`** are: `OrderPlaced`, `OrderHeld`, `HeldOrderSent`, `OrderCancelled`, `ItemAdded`, `ItemRemoved`, `ItemVoided`, `FireDispatched`, `ItemStarted`, `ItemDone`, `ItemDoneUndone`, `ReadyToServe`, `ReadyToServeUndone`, `ItemServed`, `Handover`, `SlipWarned`, `HubStarted`, `SessionStarted`, `SessionEnded`, `AlertRaised`, `AlertClosed`, `TableOpened`, `BillClosed`, `TablesMerged`.
- The table-stream types (`TableOpened`, `BillClosed`, `TablesMerged`) are listed so seatings are read from events rather than the `seatings` table (m-13). [VERIFY in run 2: the event that carries `party_size`.]
- **Fold state** is a plain object: open lines, rounds, points, sessions and alerts keyed by id. For the open session it is **kept in memory by the worker** and advanced from its cursor each tick. Only new events are read.
- After a hub restart, the worker replays the open session once, in slices.
- A closed session's fold is replayed **once** when it closes or becomes dirty (§4.3), in slices, and then dropped from memory.

**Facts the fold derives, with each source:**

| Fact | Source |
|---|---|
| **Promise P of a round** | `OrderPlaced` → the round's promise exactly as `roundPromise` stores `orders.ready_at_ms`. That is the accept promise, capped by the latest group promise (takeaway pickup cap). `OrderHeld` clears it and `HeldOrderSent.promise_ms` sets it. The fold calls the exported domain helper behind `round-promise.ts`; if that helper isn't pure, batch 2 extracts it to `@pos/domain` first (M-2). |
| **Doing station of a line** | `station_id` of the line's **last** `FireDispatched`. A never-fired line has no station and is left out of station stats ([VERIFY 03b] answered by run 1). |
| **Line ready time** | The `ReadyToServe` press whose `added_ids` contains the line. A `ReadyToServeUndone` for that (order, point) clears the lines that press added. A later press re-adds them. |
| **Order ready time** | `max(ready time)` over the round's **food kitchen lines**. It is only defined when every such line is ready (M-2). |
| **Kitchen line** | `line_kind IN ('item','deal_part')`, with a fire, not `return_of`, and not removed or voided in full (m-5). |
| **Cook time used for lateness** | The fired line's engine cook time: `program_cook_time_ms ?? stock_program_cook_time_ms ?? cook_time_ms`, plus `prep_buffer_ms`. If that is null, the line is excluded and counted in `no_cook_time` (m-4). |
| **Hub-clock times** | `recorded_at` for each event, except where the payload carries its own time: `started_at`, `done_at`, `served_at`, `due_at` (m-1). |
| **Staff sessions** | `SessionStarted`/`SessionEnded`, staff kinds only. A session crossing the session window is clipped to it (M-8). |
| **Approval answer time** | `AlertClosed.at − AlertRaised.at` for request alerts, credited to `closed_by_staff_id`. |
| **Covers** | Seatings opened in the window (from table events). Merged seatings (`TablesMerged` target) are skipped. A NULL party size is counted in `covers_unknown` (m-13). |
| **`has_food`** | `OrderPlaced.has_food`, or, when absent on older events, whether any of the round's lines has `is_food = 1` (m-14). |

### 3.2 Statement list

The list of SQL statements for one session build is fixed and pinned by test (M-5):

| # | Read | Index used |
|---|---|---|
| 1 | Session bounds: the open event, the next open, the close and the Z in range | `events` by `event_type` + `seq` (existing `events_type`) [VERIFY name] |
| 2–10 | **Money:** closed session = 1 row from `z_reports` (`report_json`); open session = `loadReportInput` (its own pinned 1–9) | existing |
| 11 | Invoices in the session for quarter buckets and order type: `invoices JOIN fiscal_outbox` with `ord` in range (the X rule) | existing |
| 12–14 | **Items:** Food cost reads 1, 2 and 4 (`readDayLines`, `readDayInvoiceLines`, returns), by `business_day_id` | existing |
| 15 | Audit rows in range for the leak breakdown (`audit_entries` by `seq`) | PK `seq` |
| 16 | Cash: shifts opened in the window with their takings, petty cash and verifications, as JSON groups | `shifts` by `business_date` (existing) |
| 17 | Waste and sheet: `inventory_moves` + `daily_sheets` by `business_day_id` | existing |
| 18 | The §3.1 event slice (repeated per slice) | PK `seq` |
| 19 | `staff_names` for the ids seen | PK |
| 20–22 | **Open session only (`live`):** open bills (the `openBills` reader, counted as 1 statement here; it is pinned in 05 at its own count), oldest pending `fiscal_outbox.created_at` (m-20), and open printer problems | existing |

Pinned total: closed session ≤ **20**, open session ≤ **31**. "Counted as 1" items are pinned at their module's own counts. 0044 adds **no index** (all reads are by seq or by existing keys).

---

## 4. Day document `OwnerDay` v1 (A2)

### 4.1 Hub storage: migration `0044_owner_view.sql`

```sql
CREATE TABLE owner_days (                  -- HUB STATE, not a projection: never reset by a rebuild (m-16)
  business_day_id TEXT PRIMARY KEY,       -- BusinessDayOpened.event_id (B-1)
  business_date   TEXT NOT NULL,
  schema_version  INTEGER NOT NULL,
  doc_json        TEXT NOT NULL,
  doc_hash        TEXT NOT NULL,          -- sha256hex(canonicalJson(doc))
  built_seq       INTEGER NOT NULL,       -- last event seq the build read
  built_at        INTEGER NOT NULL,
  dirty           INTEGER NOT NULL DEFAULT 0 CHECK (dirty IN (0,1)),   -- closed session needs a rebuild (§4.3)
  pushed_hash     TEXT, pushed_at INTEGER,
  push_error      TEXT, push_error_hash TEXT, push_error_at INTEGER
);
CREATE INDEX owner_days_date ON owner_days (business_date);
CREATE INDEX owner_days_unpushed ON owner_days (business_day_id) WHERE pushed_hash IS NULL OR pushed_hash <> doc_hash;
CREATE TABLE owner_sync_state (            -- one row
  k INTEGER PRIMARY KEY CHECK (k = 1),
  hub_epoch TEXT NOT NULL,                -- ULID; see §8.4 (B-4)
  scan_seq  INTEGER NOT NULL,             -- dirty-scan cursor (§4.3)
  cloud_versions TEXT                     -- JSON [min,max] the cloud last reported (M-7)
);
```

- Writes go only through the worker and the hub's single writer, one upsert per transaction (m-16).
- A USB restore brings `owner_days` back as it was in the backup. §8.4 then repairs the cloud.

### 4.2 Shape: `OwnerDaySchemaV1` (`@pos/events`, `.strict()`)

The doc has two parts (M-8):
- **`meta`** is per session and never added up.
- **`sums`** is additive: every field has a merge rule (§5.0).

```
OwnerDay {
  schema_version: 1,
  meta: {
    branch_id, hub_epoch, business_day_id, business_date, weekday, opened_at, closed_at|null,
    closed: bool, z_no: int|null, built_seq, as_of,
    names: { staff, modes:{id:{name,kind}}, stations, items, categories, tables }   // configured names only (R8)
  },
  sums: {
    money: {
      sales_minor,                       // R2 = net_after_credits_minor
      net_ex_tax_minor, tax_minor, service_charge_minor, credits_minor,   // from the same report, for reference lines
      bills, bills_average_minor,        // X bills.count / average_minor (m-12); per session
      by_q: [{ sales_minor, bills }],    // quarter-hours from opened_at, length ≤ 192 (48 h); + by_q_over (M-9)
      by_local_hour: [24 × { sales_minor }],   // clock hour of day, for the heatmap-style chart only
      by_order_type: { dine_in|takeaway|parking|delivery: { sales_minor, bills } },  // enumerated (N-5)
      by_mode: { [mode_id]: { net_minor, count } },
      covers, covers_unknown, dine_in_sales_minor
    },
    items: { by_order_day: [{ item_id, category_id, units, sales_minor, cost_minor, uncosted_units }],
             reconcile: { item_sales_minor, credits_on_earlier_orders_minor, carried_in_minor, carried_out_minor,
                          tax_and_charges_minor, other_minor } },   // §5.2
    leaks: { [kind]: { value_minor, count, by_requester, by_approver, by_reason, unattributed_minor } },
    evidence: { [kind]: [Ev] },          // ≤ 200 per kind per session, newest first
    cash: { shifts: [...], not_received: {count,value_minor}, to_verify: {count,value_minor,oldest_at} },
    waste: { by_reason, by_item }, sheet: {over,under,unreliable,ok}|null,
    unhappy: { returns_by_reason, quality_voids, late_voids, remake_comps, by_item },
    kitchen: { …§5.4… },
    people: { [staff_id]: { orders, lines, item_sales_minor, served_lines, payments, requests, approvals,
                            answer_hist: H, signed_in_ms, first_in, last_out } }
  },
  live: null | { open_bills: [{ label, opened_at, flagged }], fiscal: { pending, pending_oldest_at, rejected },
                 printer_problems: [{ printer_id, since }] },
  evidence_trimmed: bool
}
Ev = { at, kind, ref, label, value_minor, requester_id|null, approver_id|null, reason_code|null }
H  = { step_ms: 30000, counts: [120 × int], over: int }
```

**Privacy rules in the schema (B-3, R8):**
- **`reason_code`** is a Zod enum: the union of `VOID_REASON_CODES`, `RETURN_REASONS`, `COMP_CATEGORIES`, the discount `reason_code` enum, `NOT_RECEIVED` reasons and the shift difference `DIFF_REASONS`. It is read from the **event payload's** `reason_code`. It is never read from `audit_entries.reason`, which may hold `code: note`.
- **`ref`** must match `^(bill|shift|line|audit|order):[0-9A-Za-z_-]+$` and carry ids only (`bill:<bill_id>`, never the identifier).
- **`label`** comes only from fixed templates (§4.2a).
- **`live.open_bills[].label`** uses the same templates.

**Size cap:** 512 KB uncompressed. Over the cap, evidence is trimmed oldest first and `evidence_trimmed` is set.

### 4.2a Label templates (no free text, no plates)

| Subject | Label |
|---|---|
| Dine-in bill | `Table <table code>` |
| Takeaway | `#<token>` |
| Parking | `Parking <car type>`. The `car_number` is **never** used (B-3). |
| Delivery | `Delivery #<token>` |
| Line | `<item name> × <units>` |
| Shift | `<staff name> shift` |

The client turns these into en and ur.

### 4.3 When docs are built (M-3)

**No close hook.** Nothing runs inside `CloseBusinessDay`. The worker tick does everything (§8).

1. **Open session:** fold the new events since the in-memory cursor and re-run reads 2–17 and 20–22. Then upsert if `doc_hash` changed. This happens at most once every 60 s.
2. **Session just closed** (a `BusinessDayClosed` seen by the scan): do a full build. Money comes from its Z (`z_reports`).
3. **Dirty scan:** read events with `seq > scan_seq` of the **post-close types** in the table below. Map each to the session(s) it changes and set `dirty = 1` on those rows. Then advance `scan_seq`. Dirty closed sessions are rebuilt, **one per tick**, oldest first.
   - A rebuild replaces only the sections named for that event type and copies the rest from the stored doc (M-4).
   - Because people and answer times come from events (§3.1), a full rebuild is also safe at any age.
4. **Backfill:** the first start after 0044 builds every past session **oldest first, 1 per tick**, in slices.

**Dirty-scan types and how each maps to a session** (from run 1 §2):

| Event | Session(s) marked dirty | Sections |
|---|---|---|
| `PaymentVerified` (v1/v2) | The session whose window holds the payment's `bill_payments.added_at` | cash |
| `ShiftVarianceSignedOff`, `ShiftDifferenceExplained`, `ShiftCounted` (late) | The session whose window holds the **shift's** `opened_at`. The payload date is not used. | cash |
| `WasteRecorded`, `CountRecorded`, `DailySheetClosed` | The payload's `business_day_id` | waste, sheet |
| `InventoryEntryReversed` | The `business_day_id` of the reversed entry (`inventory_moves`) | waste |
| `LineWeightSet`, `OrderCosted` (trigger `weight_change`) | The session of the line's `added_seq` | items |
| `InvoiceCredited`, `ItemsReturned`, `BillReopened` on a bill whose lines belong to an earlier session | The **lines'** session (item sales by order day). The credit's own session already counts it in Sales (R2). | items, unhappy |
| `ItemServed`, `ReadyToServe`, `Handover` of a carried order | The order's original session | kitchen |
| `CardMethodSettlementRecorded`, `CardSettlementRecorded` | The session whose window holds the settlement's `business_date` | cash |

**Statement pin for the scan:** 1 slice read + 1 mapping read per type group (≤ 6) + 1 update. That is ≤ 8 per tick.

---

## 5. Merge and compose (A3)

### 5.0 `mergeOwnerDays(docs)` rules (M-8)

| Field kind | Rule |
|---|---|
| counts, `*_minor` sums, H histograms (bucket-wise), `by_order_type`, `by_mode`, `by_local_hour`, `leaks`, `waste`, `unhappy`, `items` (by id), `people.*` sums | **sum** |
| `by_q` | Only meaningful for one session. In a range, the cumulative chart switches to **per-day bars**. |
| `to_verify.oldest_at`, `people.first_in` | **min** |
| `people.last_out` | **max** |
| `evidence` | **concat**, newest first, capped at 1 000 in the view, with "showing newest 1 000" |
| `meta.names` | The **newest** session's names win. History shows the current name. |
| `bills_average_minor` | Not merged. Range average = Σ sales ÷ Σ bills, labelled **"average across days"**. A bill split across two sessions counts in both (stated in the UI help). |
| `meta.*` other, `live` | Not merged. `live` comes only from the open session. |

### 5.1 Sales (R2, owner ruling)

| Metric | Definition |
|---|---|
| **Sales** | `net_after_credits_minor` of the session's report (Z when closed, X when open): Σ sale `total_minor` − Σ credit `total_minor` issued in the session. It includes tax and service charge. **T1 pins equality to the Z.** |
| Help line under Sales | "Includes tax Rs X and service charge Rs Y." Both come from the same report. |
| Bills / Avg bill | X/Z `bills.count` / `bills.average_minor` for one session (m-12). |
| `by_q` | Sale invoices at their `issued_at`, credits at theirs, indexed `floor((t − opened_at) / 900 000)`, capped at 192 buckets (48 h); the rest goes to `by_q_over`. Σ = Sales (T1, including a 30 h session) (M-9). |
| **Baseline** | The previous ≤ 4 **closed sessions** with the same weekday. At **elapsed trading time** e (since `opened_at`), baseline = mean of their cumulative `by_q` up to e. Fewer than 2 → "Not enough history yet". |
| Covers | §3.1. Sales per cover = dine-in sales ÷ covers. |

### 5.2 Items and reconciliation (R3, B-2)

- **Item sales (by order day):** per item and category, units, sales, menu cost and margin exactly as the Food cost page computes them for the same `business_day_id` (T2).
- **Menu engineering class** (Kasavana–Smith):
  - popularity is high when an item's unit share is ≥ 0.7 ÷ (number of costed items sold);
  - margin is high when its per-unit margin is ≥ the unit-weighted average.
  - The classes are **Star**, **Plowhorse**, **Puzzle** and **Dog**.
  - Items with `uncosted_units` > 0 show "No recipe" and get no class.
- **Reconciliation line** under the items table:

  "Item sales Rs A + tax and charges Rs B − credits on earlier days' orders Rs C ± carried orders Rs D ± other Rs E = Sales Rs S."

  Each term comes from `items.reconcile`. `other_minor` is computed as the remainder. If it is non-zero, it is shown and flagged for QA, never hidden (T2b).

### 5.3 Leakage (M-11)

- **Values the Z also shows** come from the **same report output**: discount value, comp value, reopen value and credit/return value. The audit rows and event payloads only split that total by requester, approver and reason. Any rupees they can't attribute go to `unattributed_minor`, shown as "Other".
- **Void value** = `refund_minor` when present, else units × the line's unit price. It is labelled **"Void value (not on the Z)"**.
- **Other kinds:**
  - unpaid handover: `unpaid_handover_approved_due_minor`;
  - cash difference per shift;
  - not received and to verify;
  - waste;
  - sheet flags;
  - **guest unhappiness:** returns by `RETURN_REASONS`, voids `quality` or `too_late`, comps `remake_quality`.

### 5.4 Kitchen and service

| Metric | Definition |
|---|---|
| **On time %** | Only rounds with P and with an order-ready time count. On time when ready ≤ P. Rounds without P → "no promise" count; rounds never fully ready → "not finished". **Dine-in and parking** are measured per round. **Takeaway** is measured per **token**: ready ≤ the token's latest P across its live rounds (m-18). Late minutes use `lateMinutes` from `@pos/domain`. |
| Station late % | A kitchen line with a cook time (§3.1) is late when `done_at > due_at + cook + 60 000`. Shown per **doing** station × local clock hour. Cells with fewer than 5 lines are greyed. |
| Overrun / wait | `(done − started) − cook` (only when both are taps) / `started − due_at`, as H. |
| **Tap compliance** (M-10) | **Start:** taps ÷ lines started, excluding counter stations (`is_counter`) and from-stock / auto-done lines. **Done:** same exclusions. **Served:** taps ÷ served, excluding `source = 'zone'` and `reason = 'refunded'`. `inferred` / `estimated` count as not tapped (owner ruling). The excluded counts are shown under each figure. |
| Kitchen vs service (m-17) | Per round: kitchen = order-ready − placed. Service = **last** food line's `served_at` − order-ready (dine-in), or the first `Handover` − order-ready (takeaway / parking). |
| Overload | `SlipWarned` count per station × hour (README 03a row). |
| Missed fires | R4. |
| Table turn / bill wait / takeaway wait / phone-ahead on time | Seatings from table events; `Handover`; `pickup_at`. |

### 5.5 People

People figures as v0.2, from the fold (§3.1). Staff time = signed-in time clipped to the session window. Every figure sits beside the team median. **No ranks.**

---

## 6. "Needs your eye" rules

The rules and thresholds are as v0.2 (owner ruling OQ-3). The changes are:

- **E1 relation (m-6):** E1 fires at a counted shift difference of at least Rs 500, whatever the branch's 05 `variance_threshold_minor` is (default Rs 100). That 05 threshold still drives the sign-off request. Smaller differences appear in the Leakage tab, not as alerts.
- **E9** uses the §5.4 denominators.
- **E7, E10 and E11** read `live`, so they apply to the open session only.
- **E15 (cloud) "Owner data stale"** fires when `last_push_at` is more than 5 min old during an open session.
- **Hub offline (cloud)** fires when `branches.hub_last_seen_at` is more than 3 min old.

The two cloud alerts are separate and both shown: the poller can be working while the pusher is broken (m-7).

**Ordering:** severity, then Rs, at most 12 rows.

---

## 7. Hub reads (A4)

These are as v0.2, with one change: they are **read-only** (m-3).
- `owner-home` uses the stored open doc. If that doc is more than 15 s older than the newest event, it folds the in-memory worker state into a **transient** doc for the response. Nothing is written.
- Statement counts are pinned both with and without that transient path.
- `owner-days` lists sessions (`business_day_id`, date, closed, z_no, sales, bills, push status) newest first, 62 rows.
- Ranges cap at 31 dates. Unknown → `404 BUSINESS_DAY_NOT_FOUND`.

---

## 8. Hub owner worker (B1)

### 8.1 Lifecycle

- The worker starts at boot step 6, beside the config poller, and stops at shutdown.
- It does nothing until the hub is provisioned and confirmed.
- **Tick:** every 60 s. A tick never overlaps another. If a tick runs over, the next tick is skipped, never queued (m-16).
- **Order inside a tick:**
  1. Open-session fold and build.
  2. Session just closed.
  3. Dirty scan, plus one dirty rebuild.
  4. One backfill.
  5. Push.

### 8.2 Push

- Pick up to **7** docs where `pushed_hash` is not `doc_hash` and the doc is not set aside. The open session goes first, then oldest first.
- **Set aside** means `push_error_hash = doc_hash`, unless the error is cleared (§8.3).
- `POST /v1/sync/owner-days`: gzip, branch key, 30 s timeout.
- With nothing to send, still post `docs: []` as a heartbeat.

### 8.3 Results (M-6, M-7, m-2)

| Response | Hub action |
|---|---|
| per-doc `stored` / `unchanged` | `pushed_hash = doc_hash`, clear the error |
| per-doc `stale` (§9.1) | Not marked pushed. Run §8.4. |
| per-doc `rejected { code }` | Set aside with `code` |
| 400 / 413 for the batch | **Split** the batch in halves and retry, down to single docs. A single doc that is still refused is set aside with `HTTP_<status>` (R7). |
| 401 / 403 | Report `unauthorized`. Keep ticking: send only the heartbeat until it is accepted, like the config poller. |
| 429 | Wait `Retry-After` (max 10 min) |
| 5xx / network | Change nothing. The worker reports `offline`. |

**Clearing set-aside docs (M-7):** the hub clears every `push_error` when any of these happens:
- the cloud's `supported_versions` (in every response) differs from `cloud_versions`;
- after a hub upgrade (a new build id);
- once every 24 h.

The hub admin home shows owner sync status: "Up to date · 2 min ago", "Offline since …", "Key refused", or "N days not accepted (reason)" (N-2 strings in §9.1).

### 8.4 Hub epoch (B-4)

- `hub_epoch` is a ULID written into `owner_sync_state` the first time 0044 runs. It is sent in every doc's `meta`.
- **Self-healing:** when the cloud answers `stale` with `cloud_built_seq` > the hub's current `MAX(events.seq)`, the cloud is ahead. That can only happen after this hub's database was restored or rebuilt. The hub then:
  1. mints a **new** `hub_epoch`;
  2. clears every `pushed_hash`;
  3. re-pushes everything.
- **Handoff row to 06:** the restore flow mints a new epoch explicitly.

---

## 9. Cloud (B2, B3)

### 9.1 Ingest: `POST /v1/sync/owner-days`

- **Auth and size:** `tenantScope: 'branch-key'`.
- **Gzip (M-6):** a `preParsing` hook decompresses with `node:zlib` `createGunzip({ maxOutputLength: 4 MiB })`. Going over that answers `413`. No new dependency.
- **Route body schema:**

  ```
  { hub_time: int, docs: Array<{ business_day_id: string, schema_version: int, doc_hash: string, doc: unknown }> }   // 0–7 (m-19)
  ```

  The handler validates each `doc` with its own `OwnerDaySchemaV<n>`.

- **Response:**

  ```
  { data: { supported_versions: [min,max], results: [{ business_day_id, result, code?, cloud_built_seq? }] } }
  ```

- **Result codes** (N-2; en/ur strings live in the client):

  | Code | Meaning | Hub status text |
  |---|---|---|
  | `stored` | New or newer data stored | Up to date |
  | `unchanged` | Same hash, or same epoch with an equal `built_seq` | Up to date |
  | `stale` | Same epoch with a lower `built_seq` → not stored, returns `cloud_built_seq` | Repairing |
  | `rejected` `BRANCH_MISMATCH` | `meta.branch_id` is not the key's branch | Not accepted: wrong branch |
  | `rejected` `VALIDATION_FAILED` | The doc fails its schema | Not accepted: data check |
  | `rejected` `SCHEMA_UNSUPPORTED` | `schema_version` is outside the supported range | Waiting for cloud update |

- **Upsert on `(tenant_id, branch_id, business_day_id)`:**
  - new row → store;
  - **different `hub_epoch` → store.** Only one branch key is ever live, so only one hub can push.
  - same epoch and higher `built_seq` → store;
  - same hash → `unchanged`;
  - lower `built_seq` → `stale`.
- **Every call** updates `branch_owner_sync (last_push_at, last_hub_time)`. If `|hub_time − cloud now|` is more than 5 min, the owner sees "Hub clock off by N min" (N-1).
- **Versions (M-7):** the cloud accepts `[N−1, N]`. Any shape change to `OwnerDay` bumps `schema_version`. A **cloud is deployed before hubs.**

### 9.2 Cloud migration (number assigned at merge)

```sql
CREATE TABLE owner_days (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, business_day_id TEXT NOT NULL,
  business_date TEXT NOT NULL, hub_epoch TEXT NOT NULL, schema_version INT NOT NULL,
  doc JSONB NOT NULL, doc_hash TEXT NOT NULL, built_seq BIGINT NOT NULL, received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, business_day_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE INDEX owner_days_date ON owner_days (tenant_id, branch_id, business_date);
CREATE TABLE branch_owner_sync (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, last_push_at BIGINT NOT NULL, last_hub_time BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
```

### 9.3 Owner reads

These are as v0.2 (`branches`, `days`, `home`, `sales`, `leaks`, `kitchen`, `people`). Each runs `assertBranchAllowed` first and has ≤ 3 statements.

### 9.4 Never leaves the hub (B-3)

**Never sent:**
- `invoice_buyers`, `fiscal_credentials`, `payment_references`, `bill_texts`;
- `orders.phone_key`, `car_number`, `customer_name`, `order_note`;
- `order_lines.kitchen_note`;
- `ItemVoided.note` / `disposition_note`, `LineComped.note`;
- `DiscountApplied` note (`note_id` text);
- `audit_entries.reason` (the code is taken from the payload instead);
- PINs and sessions.

**T24 fixture:** a void with a note, a comp with a note, a parking order with a plate, a phone takeaway with a name, and a buyer ID. The test then scans the serialized payload for every one of those strings.

---

## 10. Screens (B4)

Screens are as v0.2, plus:

- **Hub nav row (m-9):**

  ```
  { name: 'ownerView', href: '/admin/owner/', icon: <a distinct kit icon, not 'gauge'>, key: 'admin.nav_owner_view', query: null, permission: 'view-reports' }
  ```

  It uses `ADMIN_OWNER_VIEW_DIST_DIR` = `client/dist/admin-owner/`, registered with `registerClientDist(app, { prefix: '/admin/owner/', dir: ADMIN_OWNER_VIEW_DIST_DIR, routeConfig: { group: 'admin-page' } })`.
- **Owner app flow (m-8):**
  - one branch: login → Dashboard;
  - several branches: login → **All branches** (the league) → tap a branch → Dashboard.
  - The existing branch picker stays for the config pages.
  - Handoff row to 01a §8.1.
- **Kitchen drill (m-15):** a new evidence kind `late_line` (≤ 200 per session: `ref: line:<id>`, label = item × units, station, minutes late) lets a heatmap cell open its late lines.
- **Range views:**
  - the cumulative chart becomes per-day bars (§5.0);
  - bills average is labelled "average across days".
- **Sales help:** "Includes tax and service charge" (owner ruling B-2).
- **Freshness:** "As of 22:31". In the cloud, show both "Hub offline" and "Owner data stale" (m-7).

---

## 11. Tests

v0.2 tests T1–T24 stay, with these changes and additions:

| # | Test |
|---|---|
| T1 | Sales = Z `net_after_credits_minor` for: a closed session; an open session (= X); **two sessions on one date** (B-1); a **30 h session** (M-9). Σ `by_q` + `by_q_over` = Sales. |
| T2 | Item sales and cost = Food cost for the same `business_day_id` (deal, option charge, weighed line). |
| T2b | Reconciliation: carried order, next-day return, reopen of yesterday's bill. The terms add up to Sales with `other_minor = 0`. |
| T3 | Fold: incremental (tick by tick) = one-shot replay, for Done→Undone→Done, partial Ready press + Undo, two points, follow-up round, held round, takeaway pickup cap, alternate station (M-1, M-2). |
| T6 | Tap denominators: a counter station, a from-stock line, zone-served and refunded lines are excluded and counted (M-10). |
| T9 | During a build at 2 000 orders, `SubmitOrder` and `DoneItem` p99 rise by ≤ 20 ms against no build. Each slice ≤ 50 ms (R6, M-5). |
| T10 | **Merge property test:** a 2-session fixture with a cross-session bill, a cross-window staff session and a different `opened_at` clock. `merge` gives the hand-computed figures for every §5.0 rule (M-8). |
| T11 | Whole-append statement pins are **unchanged** from main (M-1). |
| T14b | 400/413 batch → split to single docs; one bad doc set aside, the other 6 stored. 429 → waits. 401 → heartbeat only (m-2). |
| T15b | A doc refused `SCHEMA_UNSUPPORTED` → cloud upgraded (new `supported_versions`) → error cleared → stored (M-7). |
| T17b | Gzip bomb → 413; nothing stored (M-6). |
| T18b | **Restore drill:** push, restore the hub DB from an older backup, push → `stale` → new epoch → cloud replaced with the restored figures (B-4). |
| T24 | §9.4 privacy fixture (B-3). |
| T25 | Dirty scan: each §4.3 type marks the right session, including `ShiftVarianceSignedOff` mapped through its shift. A rebuild replaces only its sections (M-3, M-4). |
| T26 | Backfill and rebuild of a session older than 7 days gives the same people and answer figures as the original build (M-4). |
| T27 | Reads write nothing: the transient-doc path leaves `owner_days` unchanged (m-3). |
| T20 | Same `now` on both sides (N-4). |

---

## 12. Build plan (batches of about 5 tasks, TDD)

1. Hub `0044` (`owner_days`, `owner_sync_state`); `OwnerDaySchemaV1`; H helpers; `roundPromise` extracted to `@pos/domain` if needed.
2. `foldOwnerDay` (the event-fold half) + T3, T5, T6.
3. `readOwnerInputs` + money / items / leaks / cash / waste sections + T1, T2, T2b, T24.
4. `mergeOwnerDays`, `composeOwnerView`, rules + T7, T10.
5. Worker: open build, close build, dirty scan, backfill, slicing + T9, T25, T26.
6. Hub reads + T8, T27.
7. Push, results, epoch + T14, T14b, T15, T15b, T16, T18b.
8. Cloud migration, gzip `preParsing`, ingest + T17, T17b, T18.
9. Cloud owner reads, league, E15 / hub offline + T19–T22.
10. Shared client, both adapters, Home + T23.
11. Remaining tabs, All branches, en/ur.
12. E2E on the QA kit: an internet-cut catch-up drill, a restore drill, then an owner walkthrough on a phone.

---

## 13. Risks / verify in run 2

- **[VERIFY]** The table-stream event that carries `party_size`, and the merged-seating rule (§3.1).
- **[VERIFY]** The exact name of the `events` index used by read 1, and whether a by-type read needs one.
- **[VERIFY]** Whether `roundPromise` is pure. If not, extract it in batch 1.
- If T9 fails at 60 s, move the open build to every 120 s. This would change the OQ-5 cadence, so it needs an owner ruling.

---

## 14. Handoff rows (to add to docs/specs/README.md on merge)

| To | Row |
|---|---|
| 06 | The restore flow mints a new `owner_sync_state.hub_epoch`. 06's event sync may later build `owner_days` in the cloud by calling `foldOwnerDay` on synced events, or keep the push. |
| 01a §8.1 | Owner app landing: one branch → Dashboard; several → All branches → Dashboard. The branch picker stays for config pages. |
| 07d | Failed-PIN and notice-seen lists (05 R-1 → 07). Push of E-rules. |

---

## 15. Run 1 resolution

| Finding | Resolution | § |
|---|---|---|
| B-1 | Keyed by `business_day_id`; sessions; two-sessions test | §2, §4.1, §9.2, T1 |
| B-2 | Owner ruling: Sales = `net_after_credits_minor`; item sales labelled and reconciled | §0, R2, R3, §5.1, §5.2, T1, T2b |
| B-3 | Codes from payload; templates; no plates or notes; T24 fixture | R8, §4.2, §4.2a, §9.4 |
| B-4 | `hub_epoch`, `stale`, self-healing | §8.4, §9.1, T18b |
| M-1 | No projection; event fold; pins unchanged | R1, §3.1, T11 |
| M-2 | P = stored round promise; ready = last food line across points, net of undo | §3.1, §5.4, T3 |
| M-3 | Scan cursor + mapping table; no close hook | §4.3, T25 |
| M-4 | People from events; section rebuild | §3.1, §4.3, T26 |
| M-5 | Statement list; slicing; p99 test | §3.2, R6, T9 |
| M-6 | gzip cap; batch split; `doc: unknown` | §8.3, §9.1, T14b, T17b |
| M-7 | Version rule; `supported_versions`; error clearing | §8.3, §9.1, T15b |
| M-8 | meta / sums; merge rules; property test | §4.2, §5.0, T10 |
| M-9 | Elapsed buckets + overflow; baseline by elapsed time | §5.1, T1 |
| M-10 | Denominators | §5.4, T6 |
| M-11 | Z values + attribution; void value labelled | §5.3 |
| m-1 | Time sources | §3.1 |
| m-2 | Keep ticking, heartbeat only | §8.3 |
| m-3 | Reads transient, no writes | §7, T27 |
| m-4 | Cook time defined | §3.1 |
| m-5 | Kitchen line | §3.1 |
| m-6 | E1 relation | §6 |
| m-7 | Hub offline vs data stale | §6, §10 |
| m-8 | Owner app flow | §10, §14 |
| m-9 | Nav row + dist | §10 |
| m-10 | README rows In / Out | §1 |
| m-11 | Split read / fold | §3, §14 |
| m-12 | X bills average | §5.1 |
| m-13 | Covers from table events | §3.1, §13 |
| m-14 | `has_food` default | §3.1 |
| m-15 | `late_line` evidence | §10 |
| m-16 | Hub state, writer, overrun | §4.1, §8.1 |
| m-17 | Service time per round | §5.4 |
| m-18 | Takeaway per token | §5.4 |
| m-19 | `doc: unknown` | §9.1 |
| m-20 | `fiscal_outbox` read | §3.2 |
| N-1 | Clock-skew warning | §9.1 |
| N-2 | Result code table | §9.1 |
| N-3 | Versions pinned | header |
| N-4 | Same `now` | T20 |
| N-5 | Order types enumerated | §4.2 |

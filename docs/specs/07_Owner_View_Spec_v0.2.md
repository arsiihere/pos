# 07 — Owner View (hub page + cloud sync + owner app) — Spec v0.2

**Status:** DRAFT. Next: owner review, then a hostile review in a fresh session (CLAUDE.md pipeline step 4).
**Module map row:** 07 "Owner View" (docs/specs/README.md). This spec covers **Part A** (hub page) and **Part B** (sync to the cloud + owner app).
**Rigor tier:** T2.
**Inherits:**
- Foundation §6 Shared Standards.
- 00 admin sign-in and `view-reports` (00 v1.17 row H-1, as used by 08c's Food cost page).
- 01a branch API key (`tenantScope: 'branch-key'`) and owner JWT (`tenantScope: 'jwt'`, `assertBranchAllowed`).

**Base:** `main` @ `a5a2334` (2026-12-11), hub migrations through `0043_inventory.sql`.

**Changelog**
- v0.2 (2026-12-11):
  - Sync added, at the owner's request ("do the syncing with this").
  - Each business day is now one additive **day document** (`OwnerDay`), stored on the hub and pushed to the cloud.
  - One shared `composeOwnerView` in `@pos/domain` builds every screen on both sides, so the hub page and the phone always show the same figures.
  - Medians are now read from fixed duration histograms, so ranges can be composed exactly.
  - Supersedes `07a_Owner_View_Hub_Spec_v0.1.md`.

> **Relation to 06.** The README row says 07 depends on 06 (Offline + Sync), and the owner's Nov 23 ruling put hub → cloud sync after the pilot. This spec **does not build 06**: no event sync, no cloud restore, no cloud audit model. It adds one narrow, one-way push of day documents over the existing branch-key channel. 06 can later replace or extend it without breaking it. **Owner ruling: OQ-1.**

---

## 0. Open questions for the owner

> **Owner rulings 2026-12-11 23:10 PKT:**
> - OQ-1 **Yes, build now.** Built as its own parallel lane under the system lead.
> - OQ-5 **Yes.**
> - OQ-6 **Yes.**
>
> - OQ-3, OQ-4 and the no-ranking rule (§5.5): **accepted as proposed** (owner, 2026-12-11 23:12 PKT).
>
> OQ-2 stands as proposed.

| # | Question | Proposed answer |
|---|---|---|
| OQ-1 | Build 07 (hub page + day-document push + owner app dashboard) now, before 06, which changes the Nov 23 "sync after pilot" ruling for this one channel? | **Yes.** It's one-way, small, and reuses the branch API key. |
| OQ-2 | Who can see it? | Hub: `view-reports` allowed or requires_approval. Cloud: owner users, limited to their `allowed_branch_ids`. |
| OQ-3 | "Needs your eye" thresholds as constants until 07c (targets)? | Yes. |
| OQ-4 | Baseline = same weekday over the previous 4 closed business days, with "Not enough history yet" when there are fewer than 2? | Yes. |
| OQ-5 | Push cadence: every 60 s when something changed, otherwise a heartbeat? | Yes. Owner phone data is at most about 2 min old while the hub is online. |
| OQ-6 | Is it OK for staff names, table codes, item names and Rs amounts to leave the restaurant (to the cloud)? | Yes, the owner's own cloud. Buyer IDs, fiscal tokens, payment references, phone numbers and free-text notes **never** leave (§9.4). |

---

## 1. Scope

**In:**
- **A1** Hub projection `owner_view` (per-line and per-order kitchen facts). §3
- **A2** Day document `OwnerDay` v1: built on the hub, stored in `owner_days`, additive across days. §4
- **A3** `composeOwnerView` in `@pos/domain`: day docs + baseline docs + now → the five tab views and the "Needs your eye" rows. §5, §6
- **A4** Hub page `/admin/owner/` with five tabs, and six `GET /admin/queries/owner-*` reads. §7, §10
- **B1** Hub **owner pusher**: queues and pushes changed day docs to the cloud. §8
- **B2** Cloud ingest `POST /v1/sync/owner-days` + cloud table `owner_days`. §9
- **B3** Cloud owner reads `GET /v1/admin/owner-view/*` + multi-branch league. §9
- **B4** Owner app **Dashboard** (cloud client) using the same screens as the hub page. §10

**Out:**
- 06 event sync, cloud restore and cloud audit model.
- Targets, expenses, wages and P&L (07c).
- Push notifications and digests (07d).
- AI features.
- Delivery and Customers analytics (those modules are not on main).

**Hard rules:**
- **R1 — No new captured data.** No new event types and no config changes.
- **R2 — One truth for money.** A day's Sales = the X/Z `net_minor` of that business date: same invoices, same credits, same rule as `NET_MINOR_SQL` (`billing/queries/bills-today.ts`) and `packages/domain/src/billing/report.ts`. Pinned by T1.
- **R3 — Items match Food cost.** Item revenue uses 08c `lineRevenue` and cost uses `sale_line_costs`. Pinned by T2.
- **R4 — The README "07" handoff rows hold:**
  - deal parts by `allocated_price_minor`, with option charges under the part's item;
  - category from the copied `ItemAdded.category_id`;
  - weighed lines from their weight event;
  - kitchen stats recomputed from `FireDispatched.reason` and `ItemStarted` / `ItemDone` sources;
  - a missed fire = a `FireDispatched` whose `due_at` is before the preceding `HubStarted.hub_up_at`.
- **R5 — Same figures everywhere.** Hub page and owner app render the output of the **same** `composeOwnerView` on the **same** `OwnerDay` docs. Pinned by T20.
- **R6 — Never blocks service.** Building and pushing run off the command path, one at a time, skip a tick while busy, and never hold a write transaction longer than one doc upsert.
- **R7 — A bad doc never blocks the queue.** A doc the cloud refuses is set aside with its reason, and the docs behind it keep syncing (README 06 row, 01b B22).

---

## 2. Sources (all on main)

| Area | Tables / events |
|---|---|
| Money | `invoices` (sale / credit, `issued_at`, `business_date`, `order_type`, `total_minor`, `doc_json.lines[]`), `invoice_taxes`, `bill_returns`, `bill_payments` (`mode_id`, `taken_by_staff_id`, `verify_state`), `z_reports.report_json`, live X (`xReport`) |
| Orders | `orders` (`order_type`, `placed_by`, `placed_at`, `business_date`, `pickup_at_ms`, `ready_at_ms`), `order_lines` (`item_id`, `quantity`, `units`, `station_id`, `served_at`, `served_source`, `served_by`, `voided_units`, `comped_units`, `returned_units`) |
| Leakage | `audit_entries` (`discount_applied`, `discount_removed`, `line_comped`, `comp_removed`, `item_voided`, `item_removed`, `order_cancelled`, `bill_reopened`, `bill_items_returned`, `unpaid_handover_approved`, `payment_not_received`, `payment_removed`, `shift_difference_explained`), `shifts`, `shift_takings`, `petty_cash`, `card_method_settlements`, `payment_verifications`, `bill_returns.reason_code` (`RETURN_REASONS`), `ItemVoided.reason_code` (`VOID_REASON_CODES`), `LineComped.comp_category` / `consumed_by` (`COMP_CATEGORIES`) |
| Stock | `inventory_moves` (`waste_raw` / `waste_cooked`), `daily_sheets.flag_summary` |
| Kitchen | Events `OrderPlaced` (groups' `promise_ms`), `ItemAdded` (`category_id`, `cook_time_ms`), `FireDispatched`, `ItemStarted`, `ItemDone`, `ItemDoneUndone`, `ReadyToServe` v2, `ReadyToServeUndone`, `ItemServed`, `Handover`, `HubStarted`; tables `pass_orders`, `handovers`, `seatings` |
| People | `staff_names`, `staff_sessions`, `alerts` (`raised_at`, `closed_at`, `closed_by_staff_id`) |
| Health (open day only) | fiscal counts from the X, `printer_runtime.problem_alert_id` |

---

## 3. Projection `owner_view` (hub migration `0044_owner_view.sql`, part 1)

```sql
CREATE TABLE ov_orders (                 -- one row per OrderPlaced (a round, incl. follow_up / adds_to_order_id)
  order_id       TEXT PRIMARY KEY,
  business_date  TEXT NOT NULL,
  order_type     TEXT NOT NULL,
  placed_at      INTEGER NOT NULL,      -- envelope occurred_at, hub clock
  promise_ms     INTEGER,               -- P(o) = MAX(groups[].promise_ms) at accept (03a LN-3)
  ready_at       INTEGER,               -- first ReadyToServe; ReadyToServeUndone clears it
  handed_at      INTEGER,               -- first Handover
  has_food       INTEGER NOT NULL CHECK (has_food IN (0,1))
);
CREATE INDEX ov_orders_day ON ov_orders (business_date, placed_at);

CREATE TABLE ov_lines (                  -- one row per ItemAdded
  order_item_id  TEXT PRIMARY KEY,
  order_id       TEXT NOT NULL,
  business_date  TEXT NOT NULL,
  station_id     TEXT,                  -- doing station [VERIFY 03b]; NULL = no kitchen station
  item_id        TEXT, category_id TEXT,
  cook_time_ms   INTEGER,
  due_at         INTEGER, fire_reason TEXT, fire_missed INTEGER NOT NULL DEFAULT 0,
  started_at     INTEGER, started_src TEXT,   -- 'tap' | 'inferred'
  done_at        INTEGER, done_src    TEXT,   -- ItemDoneUndone clears both
  ready_at       INTEGER,
  served_at      INTEGER, served_src  TEXT    -- 'tap' | 'estimated' | 'zone'
);
CREATE INDEX ov_lines_day_station ON ov_lines (business_date, station_id, done_at);
```

- Every write is an idempotent upsert keyed by the subject id. `reset` deletes both tables.
- It is registered in `registerHubProjections` after orders and billing, and adds **one** whole-append statement pin (CLAUDE.md).

---

## 4. Day document `OwnerDay` v1

### 4.1 Storage (hub migration `0044_owner_view.sql`, part 2)

```sql
CREATE TABLE owner_days (                -- one row per business date; hub state, the push outbox
  business_date  TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL,      -- OwnerDay schema (1)
  doc_json       TEXT NOT NULL,
  doc_hash       TEXT NOT NULL,         -- sha256hex(canonicalJson(doc))
  built_seq      INTEGER NOT NULL,      -- MAX(events.seq) the build read up to
  built_at       INTEGER NOT NULL,
  pushed_hash    TEXT,                  -- hash the cloud last accepted (stored | unchanged)
  pushed_at      INTEGER,
  push_error     TEXT,                  -- cloud refusal code (R7); NULL = none
  push_error_hash TEXT                  -- the doc_hash that was refused
);
CREATE INDEX owner_days_unpushed ON owner_days (business_date) WHERE pushed_hash IS NULL OR pushed_hash <> doc_hash;
```

### 4.2 Shape

The Zod schema `OwnerDaySchemaV1` lives in `@pos/events` and is `.strict()` everywhere. Money is in minor units and durations in ms. Every part is **additive**: counts and sums add across days, and histograms add bucket by bucket.

```
OwnerDay {
  schema_version: 1, branch_id, business_date, weekday (0–6), closed: boolean, z_no: number|null,
  as_of (hub time), built_seq,
  day_start_offset_ms,                         // 01a business_day_end_local_ms (0 if unset); clock = local − offset
  names: { staff: {id: name}, modes: {id: {name, kind}}, stations: {id: name}, items: {id: name}, categories: {id: name} },
  money: {
    sales_minor, bills, tax_minor, covers, dine_in_sales_minor,
    by_quarter: [96 × { sales_minor, bills }],   // clock quarter-hours; Σ = sales (T1)
    by_order_type: { [type]: { sales_minor, bills } },
    by_mode: { [mode_id]: { net_minor, count } }
  },
  items: [{ item_id, category_id, units, sales_minor, cost_minor, uncosted_units }],
  leaks: { [kind]: { count, value_minor, by_requester: {id: {count, value_minor}}, by_approver: {…}, by_reason: {…} } },
  evidence: { [kind]: [{ at, ref, label, value_minor, requester_id, approver_id, reason }] },   // ≤ 200 per kind, newest first
  cash: {
    shifts: [{ shift_id, staff_id, opened_at, closed_at, expected_minor, counted_minor, variance_minor, state, reason }],
    not_received: {count, value_minor}, to_verify: {count, value_minor, oldest_at}
  },
  waste: { by_reason: {…}, by_item: {…} },
  sheet: { over, under, unreliable, ok } | null,
  unhappy: { returns_by_reason: {…}, quality_voids, late_voids, remake_comps, by_item: {id: count} },
  kitchen: {
    orders_ready, orders_on_time, late_min_hist: H,
    stations: { [station_id]: { by_hour: [24 × { done, late }], started_tap, started_total, done_tap, done_total,
                                overrun_hist: H, wait_hist: H } },
    items: { [item_id]: { lines, overrun_sum_ms, overrun_n } },
    kitchen_hist: H, service_hist: H, by_hour_split: [24 × { kitchen_sum_ms, service_sum_ms, n }],
    served_tap, served_total, missed_fires: [{ at, station_id }],
    table_turn_hist: H, bill_wait_hist: H, takeaway_wait_hist: H, phone_ahead: { on_time, total }
  },
  people: { [staff_id]: { orders, lines, sales_minor, served_lines, payments: {mode_id: {count, value_minor}},
                          requests: {kind: {count, value_minor}}, approvals: {count, value_minor}, answer_hist: H,
                          first_in, last_out, signed_in_ms } },
  live: null | {                                // open day only
    open_bills: [{ identifier, opened_at, flagged }],
    fiscal: { pending, pending_oldest_at, rejected },
    printer_problems: [{ printer_id, name, since }]
  },
  evidence_trimmed: boolean
}
```

- **H** = fixed duration histogram, `{ step_ms: 30000, counts: [120 × int], over: int }`, covering 0–60 min in 30 s buckets plus an overflow count. Negative durations go in bucket 0. A median from H is the midpoint of the bucket holding the median, accurate to within 15 s. It is labelled "about" in the UI.
- **`evidence[].ref`** is an opaque id to drill to: `audit:<seq>`, `bill:<identifier>`, `shift:<id>`, `line:<order_item_id>`. It is never a phone number, buyer ID or payment reference (§9.4).
- **Size cap:** 512 KB uncompressed. Over the cap, evidence lists are trimmed oldest first and `evidence_trimmed` is set to true.

### 4.3 Build rules

- `buildOwnerDay(db, business_date, now)` runs a **fixed number of statements** (≤ 14), with no N+1. Statements are pinned by test.
- **Open day:** rebuilt by the pusher tick (§8) when `MAX(events.seq) > built_seq` and the last build is ≥ 60 s old. The hub page's own reads also rebuild it when it is ≥ 15 s stale.
- **Closed day:** built at the `BusinessDayClosed` hook. It is rebuilt when an event for that date arrives later: `DailySheetClosed`, `ShiftVarianceSignedOff`, `ShiftCounted`, `PaymentVerified` [VERIFY 05: complete list of post-close events]. A watermark check (`built_seq`) avoids no-op rebuilds.
- **Backfill:** on first start after `0044`, every past business date is built **oldest first, 3 per tick**, so a long history never loads the hub at once.
- **Write:** an upsert into `owner_days`; `doc_hash` changes only when the content changes (canonical JSON).

---

## 5. Metric definitions

"Day" means `business_date`. "Clock time" means local time minus `day_start_offset_ms`, so a day past midnight stays one day.

### 5.1 Sales
| Metric | Definition |
|---|---|
| **Sales** | R2. Σ `by_quarter` = Sales (T1). |
| Bills / Avg bill | X `bills`; Avg = sales ÷ bills, rounded half up to whole rupees (05 QB-11). |
| By order type / mode | `invoices.order_type`; X `by_mode` rules (net of change). |
| Covers | Σ `seatings.party_size` opened that day; Sales per cover = dine-in sales ÷ covers. |
| **Baseline** | For date D: the previous ≤ 4 closed docs with D's weekday. At clock time t, baseline = mean of their cumulative `by_quarter` up to t. "Not enough history yet" when there are fewer than 2. |

### 5.2 Items and menu engineering
- Units, Sales and Menu cost per item = Food cost page rules (R3). Margin = Sales − Menu cost.
- **Class** (Kasavana–Smith, Dopson & Hayes):
  - popularity is high when unit share ≥ 0.7 ÷ (number of costed items sold);
  - margin is high when per-unit margin ≥ the unit-weighted average.
  - Star = high + high, Plowhorse = high popularity + low margin, Puzzle = low popularity + high margin, Dog = low + low.
  - Any `uncosted_units` → "No recipe", no class.

### 5.3 Leakage
Kinds and values:

| Kind | Value |
|---|---|
| `discount` | `discount_applied` − `discount_removed` |
| `comp` | `line_comped` − `comp_removed`, by `comp_category` and `consumed_by` |
| `void` | `item_voided`, `order_cancelled`, `item_removed` after send |
| `reopen` | X `reopens` |
| `return` | `credit_minor`, by `RETURN_REASONS` |
| `unpaid_handover` | `unpaid_handover_approved_due_minor` |

- Cash difference per shift: counted − expected, plus sign-off state and stated reason.
- Not received; To verify.
- Waste: qty × unit cost, by reason and item.
- Daily sheet flags.
- **Guest unhappiness:** returns by reason + voids with reason `quality` / `too_late` + comps `remake_quality`.

### 5.4 Kitchen and service
| Metric | Definition |
|---|---|
| **Order on time %** | `orders_on_time ÷ orders_ready`. On time when `ready_at ≤ promise_ms`. Late minutes use `lateMinutes` from `@pos/domain` (03a LN-2). |
| Station late % | Late when `done_at > due_at + cook_time_ms + 60 000`, per station × clock hour. Cells with < 5 lines are greyed. |
| Overrun / wait | `(done − started) − cook_time_ms` (both taps present) / `started − due_at`, as H. |
| **Tap compliance** | Start: `started_tap ÷ started_total`. Done: `done_tap ÷ done_total`. Served: `served_tap ÷ served_total`. `inferred` / `estimated` count as **not tapped**, so nothing is assumed (owner ruling 2026-12-10). |
| Kitchen vs service | Kitchen = `ready_at − placed_at`; service = `served_at − ready_at` (dine-in) or `handed_at − ready_at`. |
| Missed fires | R4. |
| Table turn / bill wait / takeaway wait / phone-ahead on time | From `seatings`, `handovers`, `pickup_at_ms`. |

### 5.5 People
- **Order taking:** orders and lines placed; Sales attributed (R3 revenue of lines on their orders); avg order; lines served.
- **Cash:** payments taken by mode; shift differences.
- **Requests:** discounts / voids / comps requested.
- **Approvals:** count, Rs, answer-time H.
- **Time:** first sign-in, last sign-out, signed-in time (staff session kinds only).
- Every figure is shown beside the team median, with **no ranks** in v0.2.

---

## 6. "Needs your eye" rules

Rows are `{ rule, severity, title, detail, impact_minor|null, link: {tab, filter} }`, sorted by severity and then impact (null last), max 12 plus "N more". Thresholds are constants in `@pos/domain/owner-view/rules.ts`.

| Id | Fires when | Severity |
|---|---|---|
| E1 | A counted shift with \|difference\| ≥ Rs 500 | high ≥ Rs 2 000 |
| E2 | To verify count > 0 | high if `oldest_at` > 2 h ago |
| E3 | Not received > 0 | high |
| E4 | Discounts ≥ 1.5 × baseline at this clock time and ≥ Rs 1 000 | medium |
| E5 | One approver ≥ 60% of the day's discount + comp value, with ≥ 5 approvals | medium |
| E6 | Any reopen, or a void after check print | medium |
| E7 | `live.open_bills` flagged | medium |
| E8 | Station late % ≥ 25% in an hour with ≥ 10 lines | high ≥ 40% |
| E9 | Start or Done tap compliance < 80% (≥ 20 lines) | medium |
| E10 | Fiscal rejected > 0 (high) / pending oldest > 30 min (medium) | — |
| E11 | Printer problem open | medium |
| E12 | Sales ≥ 20% below baseline at this clock time, after ≥ 2 h trading | medium |
| E13 | Waste ≥ Rs 2 000, or sheet over/under > 0 | medium |
| E14 | Unhappiness total ≥ 5 | medium |
| **E15** | (cloud only) The branch hub has not pushed for > 5 min during the open day: "Lake City hub offline since 22:40" | high |

- E7, E10 and E11 read `live`, so they appear only for the open day.
- E15 is computed by the cloud from `branch_owner_sync.last_push_at` (§9.2).

---

## 7. Part A — hub reads

All reads: `GET`, admin session, `requireViewReports` before any statement, `defineQuery`, fixed statement count. Ranges cap at **31 business days** (`400 VALIDATION_FAILED { field: 'to' }`). An unknown day → `404 BUSINESS_DAY_NOT_FOUND`. No new error codes.

| Resource | Params | Does |
|---|---|---|
| `owner-days` | — | Newest 62 `owner_days` rows `{ business_date, closed, z_no, sales_minor, bills }` + sync status `{ pushed_at, push_error }` |
| `owner-home` | `business_date?` | Load doc (rebuild the open day if stale) + baseline docs → `composeOwnerView(…).home` |
| `owner-sales` | `from`, `to` | Range docs → `.sales` |
| `owner-leaks` | `from`, `to` | → `.leaks` |
| `owner-kitchen` | `from`, `to`, `station_id?` | → `.kitchen` |
| `owner-people` | `from`, `to` | → `.people` |

**Performance:** reading the docs is 1–2 statements, and composing runs in memory. The p95 target is ≤ 300 ms for 31 days on the pilot mini PC, and an open-day build is ≤ 500 ms at 2 000 orders (T9).

---

## 8. Part B1 — hub owner pusher

- **Lifecycle:** started at boot step 6 beside the config poller (same `HubConfig`, branch API key, cloud base URL) and stopped at shutdown. It does nothing until the hub is provisioned and confirmed (`isProvisioned`, `isConfirmed`).
- **Tick:** every `OWNER_PUSH_INTERVAL_MS = 60 000`. A tick never overlaps another.
  1. Rebuild the open-day doc if it is dirty (§4.3). Build up to 3 backfill docs.
  2. Select up to **7** docs where `pushed_hash IS NULL OR pushed_hash <> doc_hash`, skipping docs where `push_error_hash = doc_hash` (R7: a refused doc waits until its content changes), ordered **open day first, then oldest first**.
  3. `POST /v1/sync/owner-days`, gzip, `authorization: Bearer <branch API key>`, timeout 30 s. With nothing to send, still `POST` with `docs: []` once every 60 s as a **heartbeat**.
  4. Per-doc result:
     - `stored` / `unchanged` → set `pushed_hash = doc_hash`, `pushed_at = now`, clear the error.
     - `rejected` → set `push_error = code`, `push_error_hash = doc_hash`, and log a warning (ids only).
     - Network error / 5xx → change nothing; the next tick retries. The pusher reports `offline`.
     - 401 → report `unauthorized` and stop pushing until the key changes, like the config poller's problem state.
- **Status:** `lastPush()` / `lastProblem()`. The hub admin home shows "Owner sync: up to date · 2 min ago", "offline since …", or "N days not accepted (reason)".
- **Catch-up after an outage:** 7 docs per tick clears a month of backlog in about 5 minutes.

---

## 9. Part B2/B3 — cloud

### 9.1 Ingest
`POST /v1/sync/owner-days`, `tenantScope: 'branch-key'`, gzip body accepted, `bodyLimit` 4 MB.

```
body:     { hub_time: number, docs: [{ business_date, schema_version, doc_hash, doc }] }   // 0–7 docs
response: { data: { results: [{ business_date, result: 'stored'|'unchanged'|'rejected', code?: string }] } }
```

- **Branch and tenant come only from the key.** A doc whose `branch_id` differs → `rejected` with `code: 'BRANCH_MISMATCH'`.
- **Each doc is validated alone** with `OwnerDaySchemaV1`. A failure → `rejected` with `code: 'VALIDATION_FAILED'` and the others still apply (R7). Unknown `schema_version` → `rejected` with `code: 'SCHEMA_UNSUPPORTED'`.
- **Forward-only upsert** on `(tenant_id, branch_id, business_date)`: store when there is no row, or when the incoming `built_seq` > the stored one. Equal `doc_hash` → `unchanged`. A lower `built_seq` → `unchanged` (a stale retry never overwrites newer data).
- **Every call,** including `docs: []`, updates `branch_owner_sync.last_push_at` and `hub_time`.
- **New error codes:** none at the HTTP level (401 `BRANCH_API_KEY_INVALID` exists). The per-doc codes above are result codes, not HTTP errors.

### 9.2 Cloud migration (next number at merge, `owner_days.sql`)

```sql
CREATE TABLE owner_days (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, business_date TEXT NOT NULL,
  schema_version INT NOT NULL, doc JSONB NOT NULL, doc_hash TEXT NOT NULL,
  built_seq BIGINT NOT NULL, as_of BIGINT NOT NULL, received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, business_date),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE TABLE branch_owner_sync (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL,
  last_push_at BIGINT NOT NULL, last_hub_time BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
```

Retention: kept (~20 KB gzipped per branch-day; a year for 3 branches is about 20 MB). No new AWS service: it's the same cloud app and the same Postgres.

### 9.3 Owner reads
All `GET`, `tenantScope: 'jwt'`, `assertBranchAllowed(tenant, branch_id)` first. Responses compose with the **same** `composeOwnerView` (R5).

| Route | Params | Returns |
|---|---|---|
| `/v1/admin/owner-view/branches` | — | Per allowed branch: open/last day's home KPIs + baseline delta, `last_push_at`, offline flag (E15). This is the **league table** when there is more than one branch. |
| `/v1/admin/owner-view/days` | `branch_id` | Newest 62 days (as §7 `owner-days`) |
| `/v1/admin/owner-view/home` | `branch_id`, `business_date?` | `.home` (+ E15) |
| `/v1/admin/owner-view/{sales,leaks,kitchen,people}` | `branch_id`, `from`, `to` | Same as hub (31-day cap, same 400/404 codes) |

Fixed statements: ≤ 3 per read (docs, baseline docs, sync row). p95 ≤ 300 ms.

### 9.4 Privacy (never leaves the hub)
- Never sent: `invoice_buyers` (buyer IDs), `fiscal_credentials`, `payment_references`, `orders.phone_key` and customer names, `bill_texts` (free notes), PINs and sessions.
- `OwnerDaySchemaV1` is `.strict()`, so a field outside the schema can't be sent by accident.
- T24 scans a golden payload for those values.

---

## 10. Screens (shared by the hub page and the owner app)

- **Code:** `apps/client/src/features/owner-view/` exports `<OwnerView api={OwnerViewApi} … />`. `OwnerViewApi` has two adapters: `hubOwnerApi` (`/admin/queries/owner-*`) and `cloudOwnerApi` (`/v1/admin/owner-view/*`).
- **Hub:** `/admin/owner/` via `registerClientDist`, admin tile + nav `{ name: 'ownerView', href: '/admin/owner/', icon: 'gauge', permission: 'view-reports' }`.
- **Owner app:** a new **Dashboard** nav entry, **first** in the owner Shell and the landing page after login. It uses the existing branch picker, plus **"All branches"** (the league table) when the owner has more than one branch.
- **Drill-down:** shows evidence rows on both sides. "Open in Audit log" appears only on the hub page (the cloud has no audit log until 06).
- **Kit parts only** (`AppBar`, `Banner`, `Chip`, `EmptyState`, money formatting). Pulse comes in the single later restyle pass (owner ruling 2026-10-30). en + ur, RTL.

**Layout:**
- Phone portrait first (360–430 px), one column; tablet and desktop two columns.

**Home**
1. Header: branch, date picker, **"As of 22:31"**, sync state (hub: owner sync status; cloud: hub online/offline).
2. **KPI strip:** Sales · Bills · Avg bill · On time %, each with a delta chip vs the usual weekday or "Not enough history yet". Food cost % only when coverage meets the 08 reliability bar.
3. **Needs your eye** cards: severity bar, plain title, Rs on the right, tap to drill. Empty state "All clear so far".
4. Cumulative sales vs usual, with a takeaway sentence underneath.
5. Splits by order type and payment mode.

**Sales**
- Range chips: Today · Yesterday · 7 days · 28 days · custom.
- Hourly bars + baseline; order type; mode; covers.
- **Items table** + **menu engineering 2×2**, with one action line per quadrant.
- Categories.

**Leakage**
- Total leakage in Rs as the headline.
- One card per kind with requester / approver / reason.
- Cash per shift.
- Waste, sheet flags.
- **Guest unhappiness.**

**Kitchen & service**
- On time %.
- **Station × hour heatmap** (tap a cell for its late lines).
- Overrun, wait, **tap compliance**.
- Kitchen vs service split.
- Missed fires, table turn, takeaway wait.

**People**
- Per-person cards with the team median beside each figure, no ranks.

**All branches (cloud only)**
- One row per branch: Sales vs usual, On time %, leakage Rs, Needs-your-eye count, online dot.
- Tap a row to open that branch's Home.

**UX rules:**
- **U1:** every number has a comparison.
- **U2:** every number drills to its evidence.
- **U3:** leaks in rupees.
- **U4:** one takeaway sentence per chart.
- **U5:** "—" and a reason, never a false 0.
- **U6:** no colour-only meaning.
- **U7:** plain owner words.
- **U8:** freshness always visible.

**Refresh:** Home refreshes every 60 s while visible (00 §8.7 CR rules: one read in flight, 10 s limit). Other tabs load on open.

---

## 11. Tests (minimum)

| # | Test |
|---|---|
| T1 | Fixture day (sales, credits, reopen, split, mixed pay): doc Sales = X `net_minor`; Σ `by_quarter` = Sales; closed day = Z. |
| T2 | Item Sales / cost = Food cost reads (deal, option charge, weighed line). |
| T3 | `owner_view` live apply = full rebuild (Done→Undone→Done, Ready→Undo, follow-up round, zone line). |
| T4 | Missed-fire rule vs `HubStarted`. |
| T5 | On time, station late %, H medians on hand-computed fixtures (NULL cook time, no taps, negative durations). |
| T6 | Tap compliance counts `inferred` / `estimated` as not tapped. |
| T7 | E1–E15 fire at the threshold and not below; ordering; 12-row cap. |
| T8 | Hub reads: 403 before any statement; 31-day cap 400; unknown day 404; statement counts pinned. |
| T9 | Perf: open-day build ≤ 500 ms at 2 000 orders; 31-day read ≤ 300 ms p95; backfill 3/tick. |
| T10 | **Additivity:** compose(day A + day B) = compose(range A–B) for every tab. |
| T11 | Whole-append statement pin = pre-08c + 3 + **1**. |
| T12 | Doc hash is stable for unchanged content; any content change → new hash → queued. |
| T13 | Size cap: oversize doc trims evidence oldest first and sets `evidence_trimmed`. |
| T14 | Pusher: offline → no state change, retried next tick; 5xx same; 401 → `unauthorized`, stops. |
| T15 | Pusher: a `rejected` doc is set aside, the next 6 docs still push (R7); it is re-pushed only after its hash changes. |
| T16 | Pusher order: open day first, then oldest; ≤ 7 per call; heartbeat with `docs: []`. |
| T17 | Ingest: wrong / revoked key 401; `branch_id` mismatch rejected; invalid doc rejected while others store. |
| T18 | Ingest forward-only: lower `built_seq` → `unchanged`, never overwrites; equal hash → `unchanged`. |
| T19 | Owner reads: `assertBranchAllowed` refuses a branch outside `allowed_branch_ids` before any statement. |
| T20 | **Same figures:** for one golden set of docs, hub read output = cloud read output, byte for byte (minus E15). |
| T21 | E15 fires at > 5 min without a push on an open day, never for closed days. |
| T22 | League table: multiple branches, one offline, one with no history. |
| T23 | Client: both adapters render Home / empty / not-enough-history / offline banner / RTL snapshot; drill links carry filters. |
| T24 | Privacy: golden payload has no buyer ID, fiscal token, payment reference, phone or note text; schema `.strict()` refuses an extra field. |

---

## 12. Build plan (batches of ~5 tasks, TDD)

1. **Batch 1:** hub `0044` (projection + `owner_days`), `owner_view` projection, T3, T4, T11.
2. **Batch 2:** `OwnerDaySchemaV1` (`@pos/events`), H helpers, `buildOwnerDay` + T1, T2, T12, T13.
3. **Batch 3:** `composeOwnerView` + rules + menu class (`@pos/domain`) + T5–T7, T10.
4. **Batch 4:** hub reads (6) + T8, T9.
5. **Batch 5:** hub owner pusher + status on hub admin home + T14–T16.
6. **Batch 6:** cloud migration, ingest route + T17, T18.
7. **Batch 7:** cloud owner reads + league + E15 + T19–T22, T24.
8. **Batch 8:** shared client `features/owner-view` + both adapters + Home + T23.
9. **Batch 9:** Sales, Leakage, Kitchen, People tabs + All branches + en/ur strings.
10. **Batch 10:** E2E on the QA kit (hub page and owner app against the local cloud), cut the internet → catch-up drill, owner walkthrough on a phone over mobile data.

---

## 13. Risks / verify before build

- **[VERIFY 03b]** The doing station when an alternate station cooks the line.
- **[VERIFY 03a]** A follow-up round counts as its own order for On time % (proposed yes).
- **[VERIFY 05]** The full list of events that can change a closed day after `BusinessDayClosed` (§4.3).
- **Baseline:** needs ≥ 2 closed same-weekday days, so "Not enough history yet" for the first 2 weeks of the pilot.
- **Hub load:** the open-day build runs every 60 s during service, with a 500 ms budget, never overlapping, off the command path (R6). If the soak test shows contention, raise the interval to 120 s.
- **Cloud upgrades:** the cloud must accept `schema_version` N and N−1 at least, so upgrading the cloud before the hubs never refuses docs.
- **06 later:** when 06 adds event sync, `owner_days` can be rebuilt in the cloud from events with the same `buildOwnerDay` logic, or the push can stay. Either way the owner app reads the same table.

---

## 14. Later parts

| Part | What | New data |
|---|---|---|
| 07c | Targets (sales, food cost %, late %, rule thresholds); monthly expenses; staff pay + attendance → real P&L, prime cost, labour %, sales per staff hour | yes |
| 07d | E1–E15 as push alerts; day-close summary; weekly and monthly digest (templates first, AI later) | no |
| Pro | Anomaly / theft patterns across days; prep and stock forecast; what-if simulator; live floor view; staff scorecards with ranks; AI summaries | no |
| After modules | Delivery analytics; customer analytics; gas / electricity; camera verification; Google reviews | varies |

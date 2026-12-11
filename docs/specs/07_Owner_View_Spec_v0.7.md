# 07 — Owner View: money, leakage, sync and owner app — Spec v0.7

**Status:** READY FOR PLAN. The targeted check of v0.6 (`docs/reviews/07_v0.6_targeted_check.md`) gave **APPROVE WITH FIXES**, with no further hostile run needed if the fixes are applied as proposed. v0.7 applies them exactly (§18). Next: the plan (`docs/plans/07-owner-view-plan.md`).
**Module map row:** 07 "Owner View" (docs/specs/README.md). Kitchen and People analytics are in **07k** (owner split, §0).
**Rigor tier:** T2.

**Inherits:**
- Foundation **v1.18** §6.
- 00 HPA **v1.18**: admin sign-in, `view-reports`, `MODULE_PAGES`, `registerClientDist`, `readDb`.
- 01a **v2.16**: the branch API key, the owner JWT, `assertBranchAllowed`, `branches.hub_last_seen_at`, `branchConfig()`.
- 05 **v1.0.35+**: `loadReportInput`, `deskReport`, `buildReport`, X/Z, R-85.
- 08 **v1.4.3**: the Food cost reads, `business_day_id`.

**Base:** `main` @ `a5a2334` (hub migrations through `0043`, cloud through `0029`).
**Self-contained:** this file replaces v0.2–v0.6 in full.

**Changelog**
- **v0.7 (2026-12-12): applies the targeted check's fixes** as proposed. Resolution in §18. Changes:
  - **Freshness no longer depends on the figures changing.** Every build updates `built_at`, and the batch carries `open_as_of`. (R5-M-1)
  - **Sticky conflict state.** (R5-M-2)
  - **`resend` rebuilds the session**, not just re-pushes it. (R5-M-3)
  - **Not-received is split by shift, from the report.** (R5-m-2)
  - **The earlier-hub set is a compose input.** (R5-m-3)
  - Minors and nits fixed.
- **v0.6 (2026-12-12): fixes hostile run 4** (`docs/reviews/07_v0.5_hostile_run4.md`). Resolution in §17. Changes:
  - **Builds get their own read-only connection, `ownerReadDb`.** `readDb` never sees a `BEGIN`. (R4-B-1)
  - **`hub_epoch` and `built_seq` move out of the doc.** They travel only in the envelope, so a re-push after an epoch change is stored at once. (R4-B-2)
  - **Shift and payment selection gets an upper bound.** (R4-M-1)
  - **Label and open-bill sources fixed.** `bill_key` / `table_key` are used for joins only (owner ruling). (R4-M-2)
  - **Reconcile by hash:** `known_sessions` carries each session's `doc_hash`, and the cloud answers `resend`. (R4-M-3)
  - **Two hubs on one key → `conflict`.** (R4-M-4)
  - Every minor and nit is fixed.
- **v0.5 (2026-12-12): fixes hostile run 3** (`docs/reviews/07_v0.4_hostile_run3.md`). The resolution table is §16. Changes:
  - **Restore detection from facts.** Every call sends the epoch, the hub's event head and the ids of its newest sessions. The cloud answers at batch level. (R3-B-1)
  - **Async parser, and the key is checked before the body is read.** (R3-B-2)
  - **One read transaction per build,** on `readDb`. (R3-M-1)
  - **`deskReport` added for the open money.** (R3-M-2)
  - **Read 4 rewritten.** "To verify" becomes live only. "Not received" has one owner, the report. (R3-M-3)
  - **One label read; no plate columns.** (R3-M-4)
  - **Carried-line changes and petty settlement trigger a rebuild.** Names are applied at compose time. (R3-M-5)
  - **Retired epochs; atomic ingest.** (R3-M-6)
  - **Owner ruling: earlier hubs' history stays visible.** (R3-M-7)
  - **Leakage is compared with a whole-day baseline.** (R3-M-8)
  - Every minor and nit is fixed.
- **v0.4:** fixed run 2 and split out 07k. **v0.3:** fixed run 1. **v0.2:** added sync. **v0.1:** hub only.

---

## 0. Owner rulings (not reopened)

| # | Ruling |
|---|---|
| OQ-1 | Build 07 now, before 06, as its own parallel lane under the system lead. One-way day-document push only. This overrides the Nov 23 ruling for this channel. |
| OQ-2 | Hub: `view-reports` allowed or requires_approval. Cloud: owner users, limited to `allowed_branch_ids`. |
| OQ-3 | "Needs your eye" thresholds are constants until 07c. |
| OQ-4 | Baseline = same weekday, previous 4 closed dates. Fewer than 2 → "Not enough history yet". |
| OQ-5 | Push every 60 s when something changed, otherwise send a heartbeat. |
| OQ-6 | Staff names, table codes, item names and Rs amounts may go to the cloud. These never do: buyer IDs, fiscal tokens, payment references, phones, car plates, customer names, free text. |
| — | No staff ranking. |
| B-2 | **Sales = Z `net_after_credits_minor`.** |
| Split | 07 covers Sales, items, leakage, cash, alerts, sync and the owner app. Kitchen + People go to 07k (2026-12-11 23:55). |
| **R3-M-7** | **An earlier hub's history stays visible.** For a business date that the current hub has no session for, the cloud shows the newest earlier hub's sessions, labelled "From an earlier hub". Where both have the date, the current hub wins, so nothing is counted twice. (2026-12-12 00:10) |
| **R3-m-2** | **Approved: new error code `PAYLOAD_TOO_LARGE`, HTTP 413.** It is the first 413 in foundation §6.2. (2026-12-12 00:10) |
| **R4-M-2** | **`orders.bill_key` / `bills.table_key` may appear only as a JOIN or GROUP BY term, never in a SELECT list.** A plate never leaves the query. (2026-12-12 01:05) |

---

## 1. Scope

**In:**

| Id | What | § |
|---|---|---|
| A1 | `readOwnerInputs`: hub SQL, fixed statements, one read transaction. `foldOwnerDay`: pure, `@pos/domain`. | §3 |
| A2 | Day document `OwnerDay` v1: one per day session, in hub `owner_days` | §4 |
| A3 | `mergeOwnerDays` + `composeOwnerView` (`@pos/domain`) | §5, §6 |
| A4 | Hub page `/admin/owner/` (Home, Sales, Leakage) + four `GET /admin/queries/owner-*` | §7, §10 |
| B1 | Hub owner worker: build, dirty scan, push | §8 |
| B2 | Cloud ingest `POST /v1/sync/owner-days` + cloud tables | §9 |
| B3 | Cloud owner reads `GET /v1/admin/owner-view/*` + All branches league | §9 |
| B4 | Owner app **Dashboard** with the same screens | §10 |

**Out:**
- **07k:** Kitchen and People tabs, on-time, covers, staff time, approval times (§15).
- **06:** event sync, cloud restore, cloud audit.
- **07c:** targets, expenses, wages.
- **07d:** push alerts, digests, failed-PIN and notice-seen lists.
- **Tax report:** already on the Z.
- **AI:** out.
- **Delivery and Customers:** not on main.

**Hard rules**
- **R1 — No new captured data.** No new events, no config change, no projection. Whole-append statement pins stay unchanged.
- **R2 — Sales equals the Z.** Sales = `buildReport(…).net_after_credits_minor` for the session: the Z when closed, the X when open. Never recomputed.
- **R3 — Item sales equal Food cost.** Units, sales and menu cost per item equal the Food cost page for the same `business_day_id`. Labelled "Item sales (by order day, before tax)", with a fixed explanation (§5.2).
- **R4 — README 07 item rows hold through R3:**
  - deal parts by allocated price;
  - copied `category_id`;
  - weighed lines from their weight event.
- **R5 — Same figures everywhere.** Hub and cloud render `composeOwnerView(mergeOwnerDays(docs), baseline, names, now, { earlier_hub })` from the same docs with the same `now`.
  - `earlier_hub`: `Set<business_day_id>`. The cloud fills it from the visibility rule (§9.2); the hub passes an empty set (R5-m-3).
- **R6 — Never blocks service.**
  - Nothing 07 does runs inside a command.
  - Reads never build.
  - A build runs on its **own** read-only connection `ownerReadDb` (§3.2), never on `readDb` or the writer, and yields between statements.
  - Unsliceable statements have a measured budget in `pnpm test:perf`.
  - No timing assert in the normal gate.
- **R7 — A bad doc never blocks the queue.**
- **R8 — Privacy by construction.**
  - What leaves the hub: ids, reason codes, configured names (staff, menu item, stock item, category, payment mode, table code, discount reason) and fixed templates.
  - No SELECT list in `apps/hub/src/owner-view/` projects a forbidden column (§9.4).
  - `orders.bill_key` and `bills.table_key` may appear only as JOIN / GROUP BY terms (owner ruling R4-M-2).
  - A static test checks the SQL text (T24a).

---

## 2. Day session

- A **day session** runs from a `BusinessDayOpened` to the next one, or to now.
- **`business_day_id`** = that open's `event_id`, the id Food cost and 08 already use.
- **A date can hold two sessions:** 05 R-85 allows close, reopen, close on the same date.

**Bounds**
- `open_seq` = the open's `seq`.
- `end_seq` = the next open's `seq`, exclusive; +∞ while there is none. When the next session opens, the previous session gets a final rebuild with its closed range (§4.4, R4-N-8).
- `closed` = a `BusinessDayClosed` in range.
- `z_no` = the `ZReportIssued` in range.
- `opened_at` and `closed_at` = those events' `recorded_at`.

**Read 1:** `stream_type = 'hub' AND event_type IN ('BusinessDayOpened','BusinessDayClosed','ZReportIssued')`, on index **`events_stream`**, as the Food cost page does it (R3-N-3).

**Selection, matching the code that defines each figure**

| Source | Selected by | Same as |
|---|---|---|
| Money totals | The session's report (Z / X) | 05 |
| Invoices (hourly) | `i.business_date = ? AND f.ord > open_seq AND f.ord < end_seq` (`invoices_day`) | X `reports.ts:71-73` |
| Shifts, takings, petty | `shifts.business_date = ? AND opened_at >= opened_at(S) AND opened_at < opened_at(next session)` (+∞ if none). **Bounded on both sides (R4-M-1):** 07 builds closed sessions later, unlike the Z. | X `reports.ts:105` + upper bound |
| Shift sign-offs | `shift_signoffs` whose `signed_at` lies in the session's window, as the Z does (R4-m-10) | 05 `0023_billing.sql:165-169` |
| Payments | `bill_payments.shift_id IN` the session's (bounded) shifts | — |
| Item lines | Food cost reads by `business_day_id` | 08 |
| Audit | `audit_entries.seq` in `(open_seq, end_seq)` | 04 |
| Waste and sheet | `business_day_id` | 08 |

**UI ranges:**
- A date range = every session whose `business_date` falls in it.
- Weekday = the weekday of `business_date`.

---

## 3. Inputs and fold (A1)

**`readOwnerInputs(ownerReadDb, session)`** (`apps/hub/src/owner-view/inputs.ts`):
- SQL only.
- One read transaction (§3.2).

**`foldOwnerDay(inputs, ctx)`** (`@pos/domain/owner-view/fold.ts`):
- Pure, deterministic for `ctx.now`.
- **Package direction (R3-m-4).** `@pos/domain` depends on no `@pos/*` package, so the fold takes plain inputs only (no `BranchConfig` type). Its output type `OwnerDay` is declared in `@pos/domain`. `@pos/events` holds `OwnerDaySchemaV1` (Zod), with a `satisfies`-style type test that the schema matches the domain type.
- **Names are not frozen history (R3-M-5).** The doc carries `meta.names` for the ids it uses, as a fallback. `composeOwnerView` takes a **`names`** input:
  - **Hub:** the current `branchConfig()` names plus `staff_names`.
  - **Cloud:** the union of the merged docs' names, with the newest doc winning on a conflict.
  - A renamed item therefore shows its current name on old days, on both sides. No rebuild is needed.

### 3.1 Statement list (fixed; pinned)

| # | Read | Index | Closed | Open |
|---|---|---|---|---|
| 0 | `SELECT MAX(seq) FROM events WHERE branch_id = ?` → `built_seq` (inside the transaction) | `events_branch_seq` | 1 | 1 |
| 1 | Session bounds (§2) | `events_stream` | 1 | 1 |
| 2 | **Money, closed:** `z_reports WHERE z_no = ?` (the Z already holds `deskReport`'s `not_received` / `unverified`, `day-close.ts:466`) | PK | 1 | — |
| 2′ | **Money, open:** `loadReportInput(kind 'x')`, 05's pinned 9 (`reports.ts:365`), plus `openBills`' cached pricing read (≤ 1) | 05's | — | 9–10 |
| 2″ | **Money, open:** `deskReport` (the X's statement 10, `reports.ts:678`) for `not_received` / `unverified` (R3-M-2) | 05's | — | 1 |
| 3 | Invoices for `by_q` and order type: headers + `unrefunded` (the X's expression, `reports.ts:69`) | `invoices_day` | 1 | 1 |
| 4 | **Payments** of the session's **bounded** shifts (R3-M-3, R4-M-1): `bill_payments bp` WHERE `bp.removed_at IS NULL`. Columns: `mode_id`, `direction`, `amount_minor`, change = `COALESCE(tendered_minor, amount_minor) − amount_minor`, `taken_by_staff_id`. | `bill_payments_shift` | 1 | 1 |
| 5–8 | **Items:** Food cost reads 1–4 for `business_day_id`, as `food-cost.ts` runs them | 08's | 4 | 4 |
| 9 | **Audit rows in range** (R3-N-5). Selects only `seq`, `action`, `actor_staff_id`, `approver_staff_id`, `order_id`, `table_id`, `amount_minor`, `recorded_at`. Also selects:<br>• the event payload's `$.reason_code`, `$.comp_category`, `$.consumed_by_kind`, `$.refund_minor`, `$.units`, `$.value_minor`, `$.order_item_id`;<br>• `order_lines.unit_price_minor` (void fallback);<br>• **`check_printed_at`** as a scalar subquery taking the latest of three branches (R4-m-5, R5-m-6):<br>&nbsp;&nbsp;(1) the order's bills through `bill_orders`;<br>&nbsp;&nbsp;(2) the open bill of its seating (`seating_orders` → `bills.seating_id`);<br>&nbsp;&nbsp;(3) the open key bill through `orders.bill_key = bills.table_key` as a **JOIN term inside the subquery** (owner ruling R4-M-2).<br>The subquery is never joined to the outer rows, so there is no fan-out.<br>Never `reason`, `table_code` or `detail_json`. | PK `seq` | 1 | 1 |
| 10 | Cash: the session's **bounded** shifts, `ShiftDifferenceExplained` codes, petty cash (incl. settle columns), and `shift_signoffs` in the session's window (R4-m-10) | `shifts` by `business_date` | 1 | 1 |
| 11 | Waste moves and daily sheet by `business_day_id` | 08's | 1 | 1 |
| 12 | **Label facts** (R3-M-4, R4-M-2). Runs after reads 3–11 and 14–16 (§3.2), only for the ids they reference. It selects:<br>• `orders.order_id, order_type, token, car_type, business_date`;<br>• `bills.bill_id, order_type, seating_id`;<br>• **`seatings.primary_table_id`** (kept after close), through `bills.seating_id` or `seating_orders.seating_id`. For an **open** seating it also returns `COUNT(seating_tables)`, the joined tables; once a seating has closed, this count isn't available (R5-m-4);<br>• for an open key bill, its orders through `orders.bill_key = bills.table_key` as a **join term only** (owner ruling R4-M-2);<br>• for the 2″ `unverified` payment ids: `MIN(bill_payments.added_at)` → `live.to_verify.oldest_at` (R4-m-3). Not-received payments have no ids in the report, so they are not read here (R5-m-2).<br>Never projects `table_key`, `bill_key`, `car_number`, `customer_name`, `phone*`. | PKs | 1 | 1 |
| 13 | `staff_names` for the ids seen | PK | 1 | 1 |
| 14 | **Open bills** (open only, R4-M-2). The union 05's open bills use (`open-bills.ts:471-500`):<br>(a) open `bills` (`state <> 'closed' AND absorbed_into IS NULL`);<br>(b) open seatings with live orders and no open bill;<br>(c) open key groups (by `orders.bill_key`, **GROUP BY only**) with live orders and no bill.<br>It returns `kind`, `bill_id \| seating_id \| order_id` (first order of the key group), `order_type`, and `opened_at`.<br>**Copied verbatim from 05 (R5-m-5):**<br>• the live-order predicate `cancelled_at IS NULL AND billed_at IS NULL AND NOT_IN_CORRECTIONS`, with `order_count > 0` (`open-bills.ts:93-94, 116-117`);<br>• `opened_at` for a bill-less seating = the seating's `opened_at`, unless a bill of the seating was already paid, in which case it is the first new order's `placed_at` (`open-bills.ts:97-103`).<br>**Allowed SQL forms (R5-N-4, T24a):**<br>• "no bill for this key" = `LEFT JOIN bills b ON b.table_key = o.bill_key AND <open> … WHERE b.bill_id IS NULL`;<br>• "first order of the group" = `SELECT MIN(o.placed_at), o.order_id … GROUP BY o.bill_key` (SQLite bare column);<br>• never a correlated `WHERE r.bill_key = …` or `SELECT DISTINCT bill_key`. | `bills_open`, seatings, orders | — | 1 |
| 15 | **Fiscal** (open only) (R3-N-1): one statement with three sub-selects — pending count, `MIN(queued_at)` of pending, rejected count | `fiscal_outbox_pending`, `_rejected` | — | 1 |
| 16 | **Printer problems** (open only) (R3-N-7): `printer_runtime JOIN alerts ON alert_id = problem_alert_id` → `printer_id`, `alerts.raised_at` (names from config) | PK | — | 1 |

**Totals (R4-m-2):** closed = **14** (reads 0, 1, 2, 3, 4, 5–8, 9, 10, 11, 12, 13). Open = **26**, plus `openBills`' cached pricing read (≤ 1); T5 warms the cache first, so the pin is exact. `BEGIN` / `COMMIT` are not counted.

**Labels:** read 12 + `meta.names.tables` supply every label (§4.3). 05's `openBills` identifiers are never used, and 05 code does not change.

### 3.2 One snapshot on its own connection (R3-M-1, R4-B-1)

- **Connection:** boot opens a dedicated **`ownerReadDb = openReadOnly(hub.sqlite)`** beside `readDb`, and closes it at shutdown. Only the owner worker's builds use it. No other code may use it, and `readDb` never sees a `BEGIN`.
- **Transaction:** a build runs in **one read transaction on `ownerReadDb`** (`BEGIN` … `COMMIT`), with yields (`setImmediate`) inside it. WAL keeps one snapshot from the first read, so every read sees the same state, and `built_seq` (read 0) is that state's head.
- **Run order (R4-m-6):** 0, 1, 2 / 2′ / 2″, 3–11, 14–16, then **12** (it needs ids from 3, 9, 14 and 2″) and 13.
- **Writing:** the worker writes the result to `owner_days` afterwards, through the single writer.
- **WAL checkpoints:** a build holds its snapshot for at most the P1 budget. A checkpoint can't pass that snapshot until it ends, which is accepted; the next checkpoint completes.
- **Test T25:**
  - A test hook commits a payment and an invoice between two statements of a build. The doc equals the pre-commit snapshot, and the T1 / T3 invariants hold.
  - **While the build is paused,** a `defineQuery` read and `billScopeOf` on `readDb` both see the just-committed bill.

---

## 4. Day document (A2)

### 4.1 Hub storage: migration `0044_owner_view.sql`

```sql
CREATE TABLE owner_days (                    -- hub state, not a projection
  business_day_id TEXT PRIMARY KEY,
  business_date   TEXT NOT NULL,
  open_seq        INTEGER NOT NULL,
  opened_at       INTEGER NOT NULL,         -- for the dirty-scan mapping (R3-m-9)
  schema_version  INTEGER NOT NULL,
  doc_json        TEXT NOT NULL,
  doc_hash        TEXT NOT NULL,            -- canonicalJson (packages/domain/src/hash.ts) of the doc; epoch, built_seq, as_of are NOT in the doc (R4-B-2)
  built_seq       INTEGER NOT NULL,         -- read 0 of the build's snapshot (envelope only)
  built_at        INTEGER NOT NULL,         -- = envelope as_of
  dirty           INTEGER NOT NULL DEFAULT 0 CHECK (dirty IN (0,1)),
  pushed_hash     TEXT, pushed_at INTEGER,
  push_error      TEXT, push_error_hash TEXT, push_error_at INTEGER
);
CREATE INDEX owner_days_order ON owner_days (open_seq);
CREATE INDEX owner_days_date  ON owner_days (business_date);
CREATE TABLE owner_sync_state (              -- one row; inserted by the worker on first start
  k INTEGER PRIMARY KEY CHECK (k = 1),
  hub_epoch      TEXT NOT NULL,             -- ULID (IdGen)
  scan_seq       INTEGER NOT NULL,
  cloud_versions TEXT,
  hub_schema     TEXT NOT NULL              -- "<last hub migration>/<OwnerDay schema>"
);
```

**Write order (R3-m-9):**
- A dirty-scan tick commits its dirty marks **first**; they are idempotent. It then commits `scan_seq` in a second transaction. A crash in between only re-marks rows.
- A doc build is one upsert.
- An epoch change is **one transaction**: new epoch plus clearing all `pushed_hash` / `push_error`.

### 4.2 `OwnerDaySchemaV1` (`@pos/events`, `.strict()`)

```
OwnerDay {
  schema_version: 1,
  meta: {
    branch_id, business_day_id, business_date, weekday, open_seq,
    opened_at, closed_at|null, closed, z_no|null,              // no hub_epoch, no built_seq (R4-B-2)
    names: { staff, items, stock_items, categories, modes:{id:{name,kind}}, discount_reasons, tables }  // fallback (§3)
  },
  sums: {
    money: {
      sales_minor,                                          // R2
      sale_tax_minor, sale_service_charge_minor,            // report taxes / service_charge (sale series only, R3-m-15)
      credits_minor, unrefunded_credits_minor,
      bills, bills_average_minor,
      by_q: [{ sales_minor, bills }], by_q_over: { sales_minor, bills },
      by_local_hour: [24 × { sales_minor }],
      by_order_type: { dine_in, takeaway, parking: { sales_minor, bills } },   // delivery added with its module (R4-m-11)
      by_mode: { [mode_id]: { net_minor, count } }          // read 4: net = in − out − change
    },
    items: [{ item_id, category_id, units, sales_minor, cost_minor, uncosted_units }],
    leaks: { [kind]: { value_minor, count, by_requester, by_approver, by_reason, unattributed_minor } },
    evidence: { [kind]: [Ev] },
    cash: { shifts: [...], takers: { [staff_id]: { [mode_id]: { count, value_minor } } } },
    waste: { by_reason, by_item /* stock_item_id */ }, sheet: { over, under, unreliable, ok } | null,
    unhappy: { returns_by_reason, quality_voids, late_voids, remake_comps, by_item }
  },
  live: null | {                                            // open session only
    open_bills: [{ label, opened_at, kind }],               // incl. bill-less tables and keys (read 14); flagged at compose
    open_bill_flag_minutes,                                 // from billing config (default 240)
    to_verify: { count, value_minor, oldest_at },           // 2″ unverified; oldest_at = MIN(added_at) via read 12 (R4-m-3)
    fiscal: { pending, pending_oldest_at, rejected },
    printer_problems: [{ printer_id, since }]
  },
  evidence_trimmed: bool
}
Ev = { at, ref, label, value_minor, requester_id|null, approver_id|null, reason_code|null }
```

**`reason_code` (R3-m-3):**
- **Discounts** take the config's own id rule: `min(1).max(64)`, no control characters. A configured discount id is a name, which R8 allows.
- **Every other kind** (fixed enums: void, return, comp category, reopen, waste, difference) must match `^[a-z0-9_]{1,40}$`.
- T4 includes `"Eid-Offer"`.

**Record keys (R3-m-12):**
- Every record key is `z.record(IdKey, …)` with `IdKey = ^[0-9A-Za-z_-]{1,64}$`. A discount-reason key uses the discount rule; `__proto__` is refused.
- Merges use `Object.create(null)` or `Map`.

**`ref`:** must match `^(bill|shift|line|audit|order|payment):[0-9A-Za-z_-]{1,64}$`.

**Size:** the doc is capped at 512 KB uncompressed. Over the cap, evidence is trimmed oldest first and `evidence_trimmed` is set.

**Push envelope (per doc):**

```
{ business_day_id, schema_version, doc_hash, built_seq, as_of, doc }
```

- The hub's epoch is at batch level (§8.2).
- **The hash covers the figures only (R4-B-2, R4-m-8).** The epoch, `built_seq` and `as_of` are outside the doc:
  - A rebuild whose figures didn't move has the same hash, and is not pushed.
  - A re-push after an epoch change is byte-identical, and is stored at once.

**Doc hash (R3-N-6):**
- `doc_hash = sha256hex(canonicalJson(doc))`, using the shared `canonicalJson` (`packages/domain/src/hash.ts:9`).
- The cloud recomputes it over the **raw parsed** doc, before Zod.

### 4.3 Label templates (R8, R3-M-4)

| Subject | Label | Source (read 12 + names) |
|---|---|---|
| Dine-in bill | `Table <code>`, plus `+N` for an **open** seating with joins. After close, the primary table only (R5-m-4). | `seatings.primary_table_id`, or `audit_entries.table_id` for audit rows → `names.tables` (R4-M-2) |
| Takeaway | `#<token>` | `orders.token` |
| Parking | `Parking <car_type>` | `orders.car_type` |
| Line | `<item> × <units>` | names + units |
| Shift | `<staff> shift` | `staff_names` |
| Payment | `<mode> <amount>` | names |

### 4.4 When docs are built (worker only)

1. **Open session:** rebuild when `MAX(events.seq)` > `built_seq` and the last build is ≥ 60 s old (R5-M-1).
   - **Every build updates `built_seq` and `built_at`.** The doc columns are written only if the hash changed.
   - A push happens only when `doc_hash ≠ pushed_hash`.
   - Freshness reaches the cloud through the batch's `open_as_of` (§8.2), not through a doc.
2. **Closed / dirty sessions:** the scan below marks them. Rebuild **one** per tick, newest `open_seq` first. Each rebuild is a full build (new snapshot, new `built_seq`).
3. **Backfill (R3-m-8):** build past sessions **newest first**, 1 per tick, so last week appears within minutes.
4. **Schema change (R3-m-13):** a `hub_schema` change marks every session dirty, so the rebuild brings every doc to the new version.

**Dirty-scan types → sessions** (R3-M-5):

| Event | Session(s) | Mapping read |
|---|---|---|
| `BusinessDayClosed`, `ZReportIssued` | The session whose range holds it | `owner_days` bounds |
| `BusinessDayOpened` | The **previous** session: a final rebuild with its closed range (R4-N-8) | `owner_days` bounds |
| `ShiftVarianceSignedOff` | The session whose range holds its seq, as the Z counts it (R4-m-10) | `owner_days` bounds |
| `ShiftCounted`, `ShiftCountSkipped`, `ShiftDifferenceExplained`, `HandoverCounted`, `ShiftClosed`, `PettyCashSettled` | The shift's session (the shift's `opened_at`; for a settle, the **advance's** shift) | `shifts` (+ `petty_cash`) |
| `WasteRecorded`, `CountRecorded`, `DailySheetClosed` | Payload `business_day_id` | none |
| `InventoryEntryReversed` | The reversed entry's `business_day_id` | `inventory_moves` |
| (cloud) `resend` list (§8.3) | Each listed session: a **rebuild** at the hub head (R5-M-3) | none |
| `InvoiceIssued`, `InvoiceCredited`, `ItemsReturned`, `BillReopened` | Every **other** session owning a line of the bill | `bill_orders` → `order_lines.added_seq` |
| `OrderCosted` (any trigger), `LineWeightSet`, `ItemVoided`, `LineComped`, `LineCompRemoved`, `ItemRemoved` | The session of the line's `added_seq` | `order_lines` |

- **`PaymentVerified` is not mapped.** "Not received" belongs to the report: it lands on the day it was marked, as the Z does. "To verify" is live only.
- **Scan per tick:** slice (1) + one session-bounds read from `owner_days` (1) + mapping reads (≤ 4: shifts/petty, inventory_moves, bill_orders+order_lines, order_lines) + dirty-mark write (1) + `scan_seq` write (1) = **≤ 8**, pinned (R3-m-9).

---

## 5. Merge and compose (A3)

### 5.0 `mergeOwnerDays(docs)`

| Field | Rule |
|---|---|
| Counts, `*_minor`, `by_order_type`, `by_mode`, `by_local_hour`, `by_q_over`, `items` (by id), `leaks`, `waste`, `unhappy`, `cash.takers` | sum |
| `by_q` | One session only. Ranges show per-date bars. |
| `cash.shifts`, `evidence` | Concat, newest first. The view caps at 1 000. |
| `sheet` | Sum of non-null values; null if all are null. |
| `evidence_trimmed` | OR |
| `bills_average_minor` | Not merged. Range = Σ sales ÷ Σ bills, labelled "average across days". |
| `meta.names` | Union; newest wins (cloud names input, §3). |
| Other `meta`, `live` | Not merged. `live` comes only from the open session. |
| **Versions (R3-m-13)** | Reads accept every stored `schema_version`. A section missing from an older doc is "no data" for that doc: the merged figure says "— for N days" (U5). 07k defines merge rules for its own sections (§15). |

### 5.1 Sales

| Metric | Definition |
|---|---|
| **Sales** | R2. **Help line (R3-m-15):** "Includes tax and service charge. Before returns, sales had tax Rs X and service charge Rs Y." These come from the report's sale-series `taxes` and `service_charge_minor`. |
| Open note | When `unrefunded_credits_minor` > 0: "Rs N of returns not yet refunded; Sales will drop by this at close." |
| Bills / Avg bill | Report `bills.count` / `bills.average_minor`. |
| `by_q` | Sale invoices at `issued_at`, credits at theirs, bucketed by `floor((t − opened_at) / 900 000)`. At most 192 buckets; the rest goes to `by_q_over`. For an open session, `unrefunded` credits are excluded. **Σ = Sales.** |
| `by_mode` | Read 4. Σ net ties by mode name to the report's `payments_by_mode` (in − out − change) (T1). |
| **Baseline** | Per date. A date's sessions are merged on elapsed time from the date's first `opened_at`. A later session's buckets shift by `round((S2.opened_at − S1.opened_at) / 900 000)` (R4-N-4). Use the previous ≤ 4 dates with the same weekday whose sessions are all closed. **Sales** compares at elapsed time e. **Whole-day figures** (leakage, discounts) compare with the baseline's whole-day mean, labelled "usual for a whole <weekday>" (R3-M-8). |

### 5.2 Items (R3)

- **Item sales (by order day, before tax):** Food cost figures (T2).
- **Fixed explanation:**

  > "Sales counts what customers paid on this day, including tax and service charge, and returns on the day they happen. Item sales count food ordered on this day, before tax, including later returns on it. Orders carried to the next day and returns of earlier days' food make the two differ."

- **Menu engineering** (Kasavana–Smith):
  - popularity high = unit share ≥ 0.7 ÷ number of costed items;
  - margin high = per-unit margin ≥ the unit-weighted average;
  - classes: Star / Plowhorse / Puzzle / Dog;
  - `uncosted_units > 0` → "No recipe".

### 5.3 Leakage (values from the report; read 9 splits them)

| Kind | Value | Split by |
|---|---|---|
| `discount` | Report discount value | Requester, approver, reason |
| `comp` | Report `comps.value_minor` | Requester, approver, `comp_category`, consumer kind |
| `reopen` | Report `reopens.value_minor` | Requester, approver, reason |
| `return` | Report `credits.value_minor − reopens.value_minor` | Reason, approver |
| `void` | **"Void value (not on the Z)":** `refund_minor`, else units × `order_lines.unit_price_minor` (read 9) | Requester, approver, reason |
| `unpaid_handover` | **`audit_entries.amount_minor`** column (= `due_minor`) (R3-N-2) | Approver |
| `cash_short` | Σ negative `variance_minor` of counted shifts | Shift staff |
| `not_received` | **Report** not-received value: the X's 2″ when open, the Z's when closed. It lands on the session in which it was marked, as the Z (R3-M-3). | **Shift**, from the report's `shifts[].not_received_minor` (+ `after_close`). The shift's staff is the taker, and the rest is "Other". "Marked by" is kept. Drill-down opens the shift (R5-m-2). |
| `waste` | Σ waste value | Reason, stock item |

- **Unattributed** rupees show as "Other".
- **Total leakage** = the sum of the kinds above. Its help text says void value is not on the Z.
- **Guest unhappiness:** returns by reason + `quality` / `too_late` voids + `remake_quality` comps.

---

## 6. "Needs your eye" rules

Sorted by severity, then Rs. At most 12 rows. Constants are in `@pos/domain/owner-view/rules.ts`.

| Id | Fires when | Severity |
|---|---|---|
| E1 | A counted shift has a difference of Rs 500 or more (independent of the 05 `variance_threshold_minor`) | high at Rs 2 000 or more |
| E2 | `live.to_verify.count` > 0 | high if `oldest_at` is more than 2 h ago |
| E3 | Not received > 0 | high |
| E4 | **(R3-M-8)** The session's discounts are ≥ 1.5 × the baseline's **whole-day** mean and ≥ Rs 1 000. On an open session this fires only when that is already true. | medium |
| E5 | One approver accounts for ≥ 60% of discount + comp value, with ≥ 5 approvals | medium |
| E6 | Any reopen, or a void whose `recorded_at` > its order's `check_printed_at` (read 9 scalar: closed bills **or** the seating's open bill) | medium |
| E7 | A live open bill **or bill-less table / key** (read 14) with (now − `opened_at`) > `open_bill_flag_minutes`, computed at compose with `now` | medium |
| E10 | Fiscal rejected > 0 (high), or pending for more than 30 min (medium) | — |
| E11 | A printer problem is open | medium |
| E12 | Sales ≥ 20% below the baseline at this elapsed time, after ≥ 2 h of trading | medium |
| E13 | Waste ≥ Rs 2 000, or sheet over/under > 0 | medium |
| E14 | Unhappiness ≥ 5 | medium |
| E15 *(cloud)* | **Owner data stale (R3-m-5, R5-M-1):** the branch has an open session (`branch_owner_sync.open_business_day_id`), and either `branch_owner_sync.open_as_of` is more than 5 min old or no doc exists for that session | high |
| E16 *(cloud)* | **Hub offline:** `branches.hub_last_seen_at` is more than 3 min old | high |
| E17 *(cloud)* | **Two hubs are sending for this branch:** `branch_owner_sync.conflict_at` is set (§9.1, R4-M-4) | high |

**Earlier-hub sessions (R4-m-9, R5-m-3):** for a session in the `earlier_hub` input, compose drops `live` and the live-only rules E2, E7, E10, E11 and E15. Such a session shows "Not closed (earlier hub)" if it never closed.

**KPI deltas (R3-M-8):**
- Sales is compared at elapsed time.
- Total leakage is compared with the whole-day usual, and is shown only when the session is closed, or when the open value already exceeds the whole-day usual.

---

## 7. Hub reads (A4): read-only, never build

- **Common to every read:** `GET`, admin session, `requireViewReports` before any statement, `defineQuery`, fixed statements.
- **The 404 rule is not used for missing docs (R3-m-8):**
  - an unknown id or date → `404 BUSINESS_DAY_NOT_FOUND`;
  - a real session with no doc yet → `200 { building: true, left: N }`. The UI shows "Preparing older days (N left)".
- **Hub range cap: 7 dates (R3-m-14).** `400 VALIDATION_FAILED { field: 'to' }` past that. The cloud allows 31.

| Resource | Params | Statements | Returns |
|---|---|---|---|
| `owner-days` | — | 2 | Newest 62 sessions (from `owner_days` plus the session list on the hub stream, to report `building`), with push status |
| `owner-home` | `business_day_id?` | 2 (doc + baseline docs in one; `staff_names`) | `.home` |
| `owner-sales` | `from`, `to` | 2 (docs; `staff_names`) | `.sales` |
| `owner-leaks` | `from`, `to` | 2 (docs; `staff_names`) | `.leaks` |

P2 (`test:perf`): a 7-date read at the doc size cap.

---

## 8. Hub owner worker (B1)

### 8.1 Lifecycle

- **Start:** boot step 6, beside the config poller. Stops at shutdown. Inactive until the hub is provisioned and confirmed.
- **First start:** insert `owner_sync_state` with:
  - `hub_epoch` from `IdGen`;
  - `scan_seq` = `MAX(events.seq)`;
  - `hub_schema`.
- **Tick:** every 60 s, never overlapping; an overrun skips the next tick.
  1. Open build.
  2. Dirty scan, then one dirty rebuild.
  3. One backfill.
  4. Push.

### 8.2 Push

**Docs:**
- A doc is pending if `pushed_hash` ≠ `doc_hash` and it is not set aside.
- The open session goes first, then newest `open_seq`.
- Docs are packed until the gzipped batch would pass 512 KB (max 7). A doc whose own gzip is over 512 KB is set aside as `DOC_TOO_LARGE`; this can't happen at the 512 KB raw cap with JSON, but the packer doesn't assume it (R3-N-6).

**Request:** `POST /v1/sync/owner-days`
- headers: `content-type: application/vnd.pos.owner-days.v1+gzip`, `authorization: Bearer <branch key>`;
- 30 s timeout;
- body = gzip of:

```
{ hub_time,
  hub_epoch,                       // R3-B-1, R3-m-6: batch level, heartbeat too
  hub_max_seq,                     // MAX(events.seq) now
  known_sessions: [{ business_day_id, business_date, open_seq, doc_hash|null }],   // newest 62 from the hub stream; doc_hash from owner_days (R4-M-3)
  open_business_day_id | null,     // R3-m-5
  open_built_seq | null, open_as_of | null,   // R5-M-1: the open session's last build, even when its figures didn't change
  docs: [envelope] }               // 0–7; [] = heartbeat
```

**Push statements (R4-N-5, R5-N-3), pinned:**
- `MAX(seq)` + the newest 62 sessions on the hub stream, LEFT JOIN `owner_days` (1);
- the pending-doc read (1);
- the per-doc results as one `UPDATE … FROM json_each(?)` (1);
- `resend` as one `UPDATE owner_days SET dirty = 1 WHERE business_day_id IN (SELECT value FROM json_each(?))` (1);
- **= 4 statements.**

### 8.3 Results

| Response | Hub action |
|---|---|
| `epoch: 'diverged'` or `'retired'` (batch level) | §8.4. Per-doc results are ignored. |
| `epoch: 'conflict'` (batch level, R4-M-4, R5-M-2) | Send heartbeats only. **Mint no epoch, whatever later responses say, until a response is `ok`.** The hub admin home shows "Another hub is using this branch's key". |
| `resend: [business_day_id]` (R4-M-3, R5-M-3) | **Mark those sessions dirty.** They are rebuilt at the hub head, one per tick, then pushed. A rebuild's `built_seq` is ≥ the cloud's, so it is `stored`. Applied **before** the per-doc results (R5-m-1). |
| Per doc: `stored` / `unchanged` | Set `pushed_hash = doc_hash` and clear the error. |
| Per doc: `stale` | §8.4 (same as `diverged`). |
| Per doc: `rejected { code }` | Set the doc aside with `code`. |
| 400 / 413 / other 4xx with ≥ 2 docs | Split the batch in halves; each half goes on its own later tick. |
| 400 / 413 with 1 doc | Set the doc aside as `HTTP_<status>`. |
| 400 / 413 on `docs: []` | Report `rejected_envelope` and keep ticking. |
| 401 / 403 | Report `unauthorized`; send only the heartbeat until it is accepted. |
| 404, 5xx, network error | Report `offline`; change nothing. |
| 429 | Wait for `Retry-After`, at most 10 min. |

**Clearing set-aside docs:** on a change of `supported_versions` or `hub_schema`, and every 24 h.

**Hub admin home status:** "Up to date · 2 min ago" / "Offline since …" / "Key refused" / "Repairing" / "N days not accepted (reason)".

### 8.4 New epoch

The hub mints a new epoch on a batch-level `diverged` or `retired`, or on any per-doc `stale`:
- **One transaction:** new `hub_epoch`, all `pushed_hash` and `push_error` cleared.
- Then every session is re-pushed, newest first, **with no rebuild**. The doc is epoch-free (R4-B-2), so each one is stored at once. N sessions land within ⌈N/7⌉ ticks.
- **06 handoff:** a restore mints a new epoch on its own.

---

## 9. Cloud (B2, B3)

### 9.1 Ingest

**Order inside the route's own plugin scope (R3-B-2):**
1. **`onRequest`: branch-key check (R4-m-1).**
   - `registerTenantScope` gains a route option `config.tenantGuardHook: 'onRequest'`. With it, the guard (and `setTenant`) is added as an `onRequest` hook, and the preHandler injection is skipped, so the key is checked once.
   - A bad key → 401 **before the body is buffered or parsed**. Node still drains the socket (R4-N-2).
   - The route joins `ROUTE_CASES`, and the cross-tenant test sends a real gzip body (R4-m-1).
2. **Content type:** only `application/vnd.pos.owner-days.v1+gzip` is accepted. The scope calls `removeAllContentTypeParsers()` and adds only this one, so anything else → 415, mapped below.
3. **Parser:** `async (req, buf) => …` (a rejection reaches `done(err)`; nothing is thrown synchronously), with `{ parseAs: 'buffer' }` and the default `bodyLimit` of 1 MiB compressed.
   - `zlib.gunzipSync(buf, { maxOutputLength: 8 MiB })`: `ERR_BUFFER_TOO_LARGE` → `DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: 8388608 })` (decoded limit, 8 MiB). The two values tell the client which limit it hit (R5-N-2).
   - `secure-json-parse` `parse(text, { protoAction: 'error', constructorAction: 'error' })` (R3-m-12). Already in the lockfile through Fastify (4.1.1); add it as a direct `apps/cloud` dependency. Any zlib or JSON error → `DomainError('VALIDATION_FAILED', { field: 'body' })`.

**Error handler (`apps/cloud/src/plugins/error-handler.ts`, R3-m-1):** an error whose `code` starts with `FST_ERR_CTP_` and whose `statusCode` is 4xx maps to:
- 413 → `PAYLOAD_TOO_LARGE` with `{ limit_bytes: request.routeOptions.bodyLimit }` (compressed limit, 1 MiB) (R5-N-2);
- everything else → `VALIDATION_FAILED` (400).

None becomes a 500.

**New error code:** `PAYLOAD_TOO_LARGE` (413, `{ limit_bytes }`), approved (§0). Append it to foundation §6.2 (including the new 413 status row) and to `@pos/domain/src/errors.ts`.

**Body (validated in the handler):** §8.2.
- An **empty body** (no payload, `body === undefined`) fails the handler's Zod parse → `VALIDATION_FAILED` (R4-N-3).
- Each `doc` is validated alone with `OwnerDaySchemaV<n>`, after its hash is checked against the raw parsed doc.

**Batch-level epoch check (R3-B-1, R3-M-6), under `SELECT … FOR UPDATE` on `branch_owner_sync`:**
0. **Sticky conflict (R5-M-2).** If `branch_owner_sync.conflict_at` is set, answer `epoch: 'conflict'` to **every** call from **any** epoch. Store nothing, retire nothing, flip nothing; only update the sending epoch's `branch_owner_epochs.last_seen_at`.
   - **Auto-clear:** only when exactly one epoch has been seen (`last_seen_at`) for the last 24 h.
   - Otherwise the owner clears it in the cloud.
1. **No row:** create it with this epoch, then go to step 6.
2. **Conflict guard (R4-M-4).** Answer `epoch: 'conflict'`, set `branch_owner_sync.conflict_at = now` (cloud E17) and store nothing, when either:
   - the branch's current epoch became current **less than 30 min ago**, and a different, non-retired epoch arrives; or
   - a **retired** epoch arrives within 30 min of its retirement.

   From then on, step 0 applies. A genuine second restore within 30 min also lands here, and the owner's clear resolves it.
3. **Retired epoch:** `hub_epoch` is in `branch_owner_epochs` with `retired_at` set → answer `epoch: 'retired'` and store nothing.
4. **Different, not retired:** `hub_epoch` ≠ the branch's current epoch.
   - Retire the current one (`retired_at = now`).
   - Make `hub_epoch` current (`current_since = now`).
   - Go to step 6.
5. **Same epoch, history diverged:** answer `epoch: 'diverged'` and store nothing if **either** of these holds:
   - **(a)** `hub_max_seq` < `branch_owner_epochs.max_built_seq` for this epoch;
   - **(b)** the cloud holds a session of this epoch whose `open_seq` ≥ the smallest `open_seq` in `known_sessions`, and whose `business_day_id` is **not** in `known_sessions`.

   This covers each restore case:
   - Restored to a backup after a close, with heartbeats only → (a).
   - The restored hub trades past the old seq → (b): its new session has different ids, and the lost sessions are missing from its list.
6. **Store docs:** one multi-row `INSERT … SELECT FROM unnest(…) ON CONFLICT (tenant_id, branch_id, business_day_id) DO UPDATE … WHERE <rule>` with `RETURNING`. The rule is: no row, or a different stored epoch, or `built_seq` >, or (`built_seq` = and `doc_hash` ≠).
   - Per-doc result:
     - stored → `stored`;
     - not stored and equal hash → `unchanged`;
     - lower `built_seq`, same epoch → `stale`;
     - validation → `rejected`.
   - Then update `branch_owner_epochs.max_built_seq = GREATEST(…)` and `last_seen_at`, plus `branch_owner_sync.last_push_at`, `last_hub_time`, `open_business_day_id`, `open_built_seq` and `open_as_of`. This runs on **every** call, heartbeats included (R5-M-1).
   - **Reconcile by hash (R4-M-3).** Computed **after** this batch's store, excluding the ids in this batch's `docs` (R5-m-1). For every `known_sessions` entry with a **non-null** `doc_hash` that differs from the cloud's stored hash for that session in this epoch (or the cloud has none), the response lists the id in `resend`. A null hash (not built yet) is never listed. On a healthy hub this list is empty.

**Statements (R3-m-11, R4-m-2), pinned in T17:**
- sync row lock + upsert (1);
- epoch read (1);
- step 5(b) check (1);
- retire (≤ 1);
- doc upsert (1);
- `resend` hash check after the store (1);
- epoch max + sync update in one CTE (1);
- **≤ 7 in total.**

**Per-doc result codes (07 enum, not catalogue codes, R3-m-2):**

| Result | Meaning | Hub text |
|---|---|---|
| `stored` | New or changed data stored | Up to date |
| `unchanged` | Same `doc_hash` | Up to date |
| `stale` | Lower `built_seq` in the current epoch | Repairing |
| `rejected` `DOC_BRANCH_MISMATCH` | `meta.branch_id` ≠ the key's branch | Not accepted: wrong branch |
| `rejected` `DOC_INVALID` | Schema or hash failure | Not accepted: data check |
| `rejected` `DOC_SCHEMA_UNSUPPORTED` | Version outside `supported_versions` | Waiting for cloud update |

**Response:**

```
{ data: { epoch: 'ok'|'diverged'|'retired'|'conflict', supported_versions: [min,max], results: [...], resend: [business_day_id] } }
```

**Clock skew:** when |`hub_time` − cloud now| > 5 min → show "Hub clock off by N min".

**Versions:**
- **Ingest** accepts `[N−1, N]`.
- **Reads** accept every stored version (§5.0).
- **Deploy order:** the cloud is deployed before hubs.

### 9.2 Cloud migration (number assigned at merge)

```sql
CREATE TABLE owner_days (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, business_day_id TEXT NOT NULL,
  business_date TEXT NOT NULL, open_seq BIGINT NOT NULL, hub_epoch TEXT NOT NULL,
  schema_version INT NOT NULL, doc JSONB NOT NULL, doc_hash TEXT NOT NULL,
  built_seq BIGINT NOT NULL, as_of BIGINT NOT NULL, received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, business_day_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE INDEX owner_days_date  ON owner_days (tenant_id, branch_id, business_date);
CREATE INDEX owner_days_epoch ON owner_days (tenant_id, branch_id, hub_epoch, open_seq);
CREATE TABLE branch_owner_sync (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, hub_epoch TEXT NOT NULL,
  last_push_at BIGINT NOT NULL, last_hub_time BIGINT NOT NULL, open_business_day_id TEXT,
  current_since BIGINT NOT NULL, conflict_at BIGINT,          -- R4-M-4
  open_built_seq BIGINT, open_as_of BIGINT,                     -- R5-M-1: E15 reads these
  PRIMARY KEY (tenant_id, branch_id), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE TABLE branch_owner_epochs (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, hub_epoch TEXT NOT NULL,
  first_seen_at BIGINT NOT NULL, last_seen_at BIGINT NOT NULL, retired_at BIGINT, max_built_seq BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, branch_id, hub_epoch), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
```

**Visibility (owner ruling R3-M-7, and R3-B-1's double-count). One rule for every cloud read:**
- **The current epoch's sessions are always visible.**
- **For a business date where the current epoch has no session,** the sessions of the **newest retired epoch (by `retired_at` DESC) that has that date** are visible, labelled "From an earlier hub". `live` is dropped for them (§6, R4-m-9).
- **Every other row is hidden,** never deleted.

Effects:
- Restore and reuse of a date: the current hub wins, so nothing is counted twice.
- Days lost in a restore: still visible from the old epoch.
- A replacement hub with no backup: all earlier history stays visible.

**Storage:** kept, about 20–60 KB per branch per session.

### 9.3 Owner reads

All `GET`, `jwt`; `assertBranchAllowed` runs first. Each read is ≤ 3 statements and is composed with the same `composeOwnerView`.

| Route | Params | Returns |
|---|---|---|
| `/v1/admin/owner-view/branches` | — | Per allowed branch: open or newest session KPIs vs baseline, E15/E16. A league table when there are several branches. |
| `/v1/admin/owner-view/days` | `branch_id` | Newest 62 visible sessions, with their "earlier hub" flag |
| `/v1/admin/owner-view/home` | `branch_id`, `business_day_id?` | `.home` |
| `/v1/admin/owner-view/sales` | `branch_id`, `from`, `to` (≤ 31 dates) | `.sales` |
| `/v1/admin/owner-view/leaks` | `branch_id`, `from`, `to` | `.leaks` |

### 9.4 Never leaves the hub (R8)

These are never selected by `apps/hub/src/owner-view/` and never placed in a doc:
- **Buyer, fiscal and payment data:** `invoice_buyers`, `fiscal_credentials`, `payment_references`, `bill_texts`.
- **Plates, phones and customer details:**
  - `orders`: `phone_key`, `phone`, `car_number`, `customer_name`, `order_note`, `table_key`, `bill_key`;
  - `bills.table_key`;
  - `order_lines.kitchen_note`.
- **Event payloads:**
  - `OrderPlaced.table_key`, `OrderContactSet`;
  - `ItemVoided` `note` / `disposition_note`, `LineComped.note`, the `DiscountApplied` note;
  - `WasteRecorded.note`, `InventoryEntryReversed.note`;
  - `AlertRaised` `values` / `details`, `AlertClosed.note`, `SlipWarned.table_key`.
- **Audit fields:** `audit_entries` `reason`, `table_code`, `detail_json`.
- **05 report fields:** `open_bills[].identifier`, `carried_over[].label`.
- **Auth:** PINs and sessions.

**Tests:**
- **T24a (static, R4-m-7).** Over the SQL strings in `apps/hub/src/owner-view/**`:
  - **What it matches:** table-qualified or aliased column references (`o.car_number`, `orders.phone`) and JSON paths (`'$.note'`, `'$.values'`). Matching is case-sensitive, after stripping SQL keywords, so `VALUES` doesn't trip it.
  - **What it checks:** no SELECT-list item projects a forbidden column. `orders.bill_key` / `bills.table_key` are allowed only in `JOIN … ON` and `GROUP BY` clauses.
- **Calls outside the folder.** The 05 / 08 calls whose rows hold forbidden fields (2′ `openBills` reads `car_number` / `phone`; the X `open_bills[].identifier`) are listed in `inputs.ts`. The fold must drop those fields, and T24b covers the output.
- **T24b (fixture):** a fixture containing a void note, a comp note and a waste note; a parking plate (raw and normalised); a phone takeaway with a name; a buyer ID; and a reopened parking bill whose alert has the plate. The decoded payload contains none of these strings.

---

## 10. Screens (B4)

**Shared code:**
- `apps/client/src/features/owner-view/` holds the **screens only**. The adapters live with each entry, so the hub bundle never contains the cloud JWT code (R3-N-4, `test/build-output.test.ts`):
  - `hubOwnerApi` in the hub entry `admin-owner`;
  - `cloudOwnerApi` in the owner app.

**Hub page wiring (R3-N-4):**
- **Nav row:**

  ```
  MODULE_PAGES row: { name: 'ownerView', href: '/admin/owner/', icon: 'chart', key: 'admin.nav_owner_view', query: null, permission: 'view-reports' }
  ```

- **Icon:** `chart` is added to the icon map in `apps/hub/src/lib/page.ts` as `<path d="M5 19V11M12 19V5M19 19v-6"/>`.
- **Links:** `ownerView` is added to the `links` type in `admin/page.ts:14`, set by `existsSync(ADMIN_OWNER_VIEW_DIST_DIR)` in `admin/routes.ts`.
- **Strings:** `admin.nav_owner_view`, en and ur, in `apps/hub/src/lib/strings.ts`.
- **Client build:** a new entry `admin-owner` in `apps/client/vite.config.ts` `ENTRIES`, in the `package.json` build script and in `test/build-output.test.ts`.
- **Serving:** `registerClientDist(app, { prefix: '/admin/owner/', dir: ADMIN_OWNER_VIEW_DIST_DIR, routeConfig: { group: 'admin-page' } })`.

**Owner app:**
- One branch: login → Dashboard.
- Several branches: login → All branches → Dashboard.
- The branch picker stays for config pages (01a §8.1 handoff).

**Tabs:** Home · Sales · Leakage. Kitchen and People come with 07k.

**Home:**
1. Header:
   - Branch, a session picker ("Day 2" on a two-session date), "As of 22:31".
   - Sync state. On the cloud, "Hub offline" and "Owner data stale" are separate badges. "From an earlier hub" days carry a chip.
2. KPI strip:
   - Sales, Bills, Avg bill, Total leakage.
   - Deltas follow §6.
   - The Sales help line follows §5.1.
3. **Needs your eye:** cards with a severity bar and the Rs amount, plus a drill-down. When there are none, it says "All clear so far".
4. Cumulative sales against usual, with one sentence.
5. Splits by order type and by payment mode.

**Sales:**
- Range chips (hub up to 7 days, cloud up to 31).
- Per-hour or per-date bars against the baseline.
- Order type and payment mode, with counts.
- Items table (before tax, by order day) with its explanation.
- Menu engineering 2×2.
- Categories.

**Leakage:**
- Total.
- One card per kind: requester / approver, reasons, "Other".
- Cash per shift.
- Payments to check: To verify (live) and Not received.
- Waste by stock item.
- Sheet flags.
- Guest unhappiness.
- Every figure drills down to its evidence. "Open in Audit log" appears on the hub only.

**UX rules:**
- U1 — every number has a comparison or context.
- U2 — every number drills down.
- U3 — leaks in Rs.
- U4 — one takeaway sentence per chart.
- U5 — "—" plus a reason, never a false 0.
- U6 — never colour alone.
- U7 — plain owner words.
- U8 — freshness always visible.

**Layout and refresh:**
- Phone-first, en/ur, RTL, kit parts. The Pulse look comes later.
- Home re-reads every 60 s while it is visible (00 §8.7).

---

## 11. Tests

**Normal gate (behaviour only, no timing asserts)**

| # | Test |
|---|---|
| T1 | Sales = Z `net_after_credits_minor` for:<br>• a closed session;<br>• an open session (= X, with an unrefunded return);<br>• two sessions on one date, **with S1 built after S2 has traded**: S1's `by_mode`, shifts and petty = S1's Z only (R4-M-1);<br>• a 30 h session.<br>Σ `by_q` + `by_q_over` = Sales. `by_mode` Σ ties to `payments_by_mode` by name, including a removed payment and change given. |
| T2 | Item units, sales and cost = the Food cost reads (deal, option, weighed line, void, comp, return). |
| T3 | Leak values = the report's values. Splits + unattributed = value. Reopen and return are each counted once. `not_received`: open = 2″; closed = Z, split by shift (R5-m-2). An order on two bills doesn't duplicate an audit row (R4-m-5). |
| T4 | `reason_code`: `"Eid-Offer"` (discount) passes. Reopen and waste codes pass. A code containing a note fails. A `__proto__` key fails. |
| T5 | Statements pinned: closed 14, open 26 (pricing cache warmed), scan ≤ 8, push 4, hub reads as §7, ingest ≤ 7. |
| T6 | Merge: two sessions on one date, plus two dates, give the expected result for every §5.0 rule, including a v1 doc merged with a doc missing a section. |
| T7 | E1–E7 and E10–E17 each fire at their threshold and not below it. E7 fires for a **bill-less table** that has sat past the flag minutes. E6 fires for an **open** dine-in bill, and an **open takeaway** bill, voided after its check print (R5-m-6). **E15 does not fire** after 10 min of non-figure events on a healthy hub (R5-M-1). A bill-less seating's age equals the X's `open_minutes` (R5-m-5). E4 is checked with a whole-day baseline. E7 fires as time passes with no new events. E15 fires on a rejected open doc while heartbeats keep flowing. |
| T8 | Hub reads: 403 before any statement; > 7 dates → 400; unknown id or date → 404; a session with no doc yet → `building`. |
| T9 | Worker: yields between statements; 1 dirty rebuild and 1 backfill (newest first) per tick; an overrun skips a tick; on a crash, dirty marks are committed before `scan_seq`. |
| T10 | Dirty scan: every §4.4 type marks the right session, including a shift event mapped through its shift, a petty settle mapped to the advance's shift, an `InvoiceIssued` of a carried order, and a carried line voided or comped in the next session. |
| T11 | Whole-append pins are unchanged. |
| T12 | A figure-neutral rebuild updates `built_at` / `built_seq` and pushes nothing (R5-M-1). The hash is stable and ignores `as_of`, `built_seq` and the epoch: two builds at different seqs with equal figures give equal hashes (R4-m-8). The cloud recomputes the same hash over the raw doc. |
| T13 | The 512 KB doc cap trims evidence. |
| T14 | Push results, as in the §8.3 table. A stored doc is not re-sent by `resend` (R5-m-1). |
| T15 | Clearing set-aside docs, by `supported_versions` and by `hub_schema`. A `hub_schema` change marks every session dirty. |
| T16 | Packing: open first, then newest first, ≤ 512 KB gzipped, ≤ 7 docs. Heartbeat. |
| T17 | Ingest:<br>• key checked once, in `onRequest`; the route is in `ROUTE_CASES`; the cross-tenant case uses a real gzip body (tenant A's key, a doc naming B's branch → `DOC_BRANCH_MISMATCH`);<br>• empty body → 400;<br>• no key or a bad key with a **gzip bomb** → 401, and the server still answers the next request;<br>• a valid key with the bomb → 413 `PAYLOAD_TOO_LARGE`;<br>• a > 1 MiB compressed body → 413;<br>• `Content-Length` mismatch → 400;<br>• `application/json` → 415 mapped to 400;<br>• bad gzip → 400;<br>• `__proto__` → 400;<br>• a decoded body > 1 MiB is stored;<br>• per-doc `DOC_*` rejects while the others store;<br>• statements ≤ 6. |
| T18 | Store rule: a lower `built_seq` → `stale`; an equal hash → `unchanged`; an equal seq with a new hash → stored; a closed session rebuilt later (a petty settle) → stored. **Concurrency:** two ingests of the same doc, with a test hook between lock and write, leave the higher `built_seq`. |
| T18b | **Restore drills:**<br>(1) A backup taken after a close, heartbeats only → `diverged` → new epoch.<br>(2) The restored hub trades past the old seq, then pushes → `diverged` via `known_sessions` → new epoch.<br>(3) A replacement hub with an empty DB → new epoch; earlier dates stay visible, labelled.<br>(4) The same date re-used after a restore → the current hub wins, no double count.<br>(5) A retired epoch comes back after 30 min → `retired` → a fresh epoch.<br>(6) **Restore mid-session**, trading offline past the old seq: the closed S4 is in `resend` → **rebuilt** → stored, with **no** epoch change (R5-M-3).<br>(7) **Two hubs on one key** alternating → one flip, then `conflict` + E17. **After the 30-min window both hubs still get `conflict`, and no epoch changes** (R5-M-2).<br>After every epoch change, all sessions are `stored` within ⌈N/7⌉ ticks with no rebuild (R4-B-2). |
| T19 | Owner reads: `assertBranchAllowed` runs first. |
| T20 | Hub and cloud give the same output for the same docs, names, `now` and `earlier_hub` set (R5-m-3). |
| T21 | Visibility rule (§9.2) over three epochs, ordered by `retired_at`. A retired **open** session shows no `live` and fires no live rule (R4-m-9). |
| T22 | League: one branch offline, one with no history. |
| T23 | Client: both adapters; the Home states; the session picker; the earlier-hub chip; RTL. `build-output.test` confirms no `cloudOwnerApi` in the hub bundle. |
| T24a/b | Privacy (§9.4). |
| T25 | Snapshot on `ownerReadDb`: a commit between statements doesn't change the doc, and the invariants hold. While the build is paused, `readDb` queries and `billScopeOf` see the commit (R4-B-1). |

**`pnpm test:perf` (owner machine or pilot hardware)**

| # | Test |
|---|---|
| P1 | 2 000-order open build: total ≤ 500 ms; 2′ and read 5 each ≤ 150 ms; command p99 rise ≤ 20 ms during a build. |
| P2 | 7-date hub read at the doc cap ≤ 300 ms. |

A miss goes to the owner. Raising the cadence needs an OQ-5 ruling.

---

## 12. Build plan (batches of ~5 tasks, TDD)

1. Hub `0044`. `OwnerDay` domain type + `OwnerDaySchemaV1`. Envelope + hash. `PAYLOAD_TOO_LARGE` in `errors.ts` + foundation §6.2 (413 row).
2. `ownerReadDb` at boot; `readOwnerInputs` (reads 0–16 in §3.2 order, one transaction) + `foldOwnerDay`. Tests T1–T5, T12, T13, T24, T25.
3. `mergeOwnerDays`, `composeOwnerView` (names input), rules. Tests T6, T7.
4. Worker: first start, open build, dirty scan, rebuild, backfill, write order. Tests T9, T10, T11.
5. Hub reads + page wiring (links, nav, icon, strings, `admin-owner` entry). Test T8.
6. Push, results, epoch. Tests T14, T15, T16.
7. Cloud: migration; `tenantGuardHook: 'onRequest'` in `registerTenantScope`; route scope (async parser, secure-json-parse); conflict guard; `resend`; error-handler mapping; batch epoch check; atomic store. Tests T17, T18, T18b.
8. Cloud reads, visibility rule, league, E15/E16. Tests T19–T22.
9. Client screens + adapters per entry + Home + session picker. Test T23.
10. Sales and Leakage tabs, All branches, en/ur.
11. E2E on the QA kit: internet-cut drill, the restore drills, owner phone walkthrough. P1 and P2 on the pilot mini PC.

---

## 13. [VERIFY]

None open. All claims were checked against `main` @ `a5a2334` by runs 1–3 and in this revision:
- `readDb` / `openReadOnly`;
- `bills.state` values and `bills_open`;
- `open_bill_flag_minutes`;
- `LIVE_UNVERIFIED` / `TO_VERIFY_SCOPE`;
- `secure-json-parse@4.1.1` in the lockfile;
- the `PettyCashSettled` event.

---

## 14. Handoff rows (README on merge)

| To | Row |
|---|---|
| 06 | A restore mints a new `owner_sync_state.hub_epoch`. 06 may later build `owner_days` in the cloud with `foldOwnerDay`. The cloud restore keeps `branch_owner_epochs`, and a cloud-built doc uses the current epoch (R4-N-7). |
| 01a §8.1 | Owner app landing: one branch → Dashboard; several → All branches. |
| 07d | Failed-PIN and notice-seen lists; push of E-rules. |
| 07k | §15. |
| Foundation §6.2 | `PAYLOAD_TOO_LARGE` (413, `{ limit_bytes }`). This is the first 413 row (owner approved, §0). |
| README row 07 | Update it: built before 06 as a one-way day-document push (OQ-1), with no cloud projections; depends on 05 and 08, not 06 (R4-N-6). |
| CLAUDE.md (owner) | The "Source of truth" line still names foundation v1.15; the approved one is v1.18 (R4-N-6). This is the owner's file, so it is flagged here only. |

---

## 15. 07k — Kitchen and People (separate spec; findings carried)

07k adds `sums.kitchen` / `sums.people` as `OwnerDay` schema v2, plus the Kitchen and People tabs and E8/E9.

**What 07k must resolve:**

| From | Item |
|---|---|
| Run 1 M-2, R2-M-4 | Promise = `readyAtAccept` (moved to `@pos/domain`); held / sent rules; `roundPromise` not pure. |
| R2-M-5 | Ready set per (order, point) = the latest `ReadyToServe.order_item_ids`; Undo re-raises. |
| R2-M-6, run 1 m-4 | Cook = `lineCookTimes(item, station.type, from_stock).cook_ms`, no prep. |
| R2-M-7, run 1 M-10 | Exclude counter, `single_tap`, `auto_done`, from-stock, zone, refunded; station config is an input. |
| R2-M-1 | Carried orders: fold by subject (order streams), plus a prelude of `HubStarted` and open staff sessions. |
| R2-M-2 | Approvals from `RequestAnswered` / `RequestWithdrawn`; times from `recorded_at`. |
| R2-M-3, R2-N-4 | `actor_id`; projection skip rules. |
| R2-m-8 | Covers = Σ `TableOpened.party_size`. |
| R2-m-9, m-10, m-15, N-2, N-5 | `SlipWarned` per hour; `TableCleaned` / `BillRequested`; `is_food` formula; served time rule; session kinds. |
| Run 1 m-17, m-18 | Service time per round; takeaway per token. |
| R3-m-13 | **Merge rules for v2 sections** (incl. `kitchen.missed_fires`: concat). How v1 + v2 merge (missing sections → "—", §5.0). |
| 07 §3.2 | The kitchen fold runs inside the same `ownerReadDb` snapshot. |

---

## 16. Run 3 resolution

| Finding | Resolution | § |
|---|---|---|
| R3-B-1 | Batch-level `hub_epoch`, `hub_max_seq`, `known_sessions`; cloud `diverged` by seq or missing ids; visibility rule | §8.2, §9.1, §9.2, T18b |
| R3-B-2 | `onRequest` key check; async parser; scope accepts only the vnd type | §9.1, T17 |
| R3-M-1 | One read transaction on `readDb`; read 0 inside | §3.2, T25 |
| R3-M-2 | 2″ `deskReport`; counts re-pinned | §3.1, T5 |
| R3-M-3 | Read 4 rewritten (removed, change); "to verify" live only from 2″; "not received" owned by the report; `PaymentVerified` not mapped | §3.1, §4.2, §4.4, §5.3 |
| R3-M-4 | Read 12 label facts; read 14 open bills; templates by source; no plate columns; T24a | §3.1, §4.3, §9.4 |
| R3-M-5 | Carried-line events + petty settle in the scan; names at compose | §3, §4.4, T10 |
| R3-M-6 | `branch_owner_epochs` (retired); `FOR UPDATE` + one upsert | §9.1, §9.2, T18 |
| R3-M-7 | Owner ruling: earlier-hub history visible by date | §0, §9.2, T18b, T21 |
| R3-M-8 | Whole-day baseline for E4 and the leakage delta | §5.1, §6 |
| R3-m-1 | Map every `FST_ERR_CTP_` 4xx | §9.1, T17 |
| R3-m-2 | Owner approved the 413; per-doc codes are a 07 enum, renamed `DOC_*` | §0, §9.1, §14 |
| R3-m-3 | Discount code rule = config rule | §4.2, T4 |
| R3-m-4 | Domain type + names input; schema in events | §3 |
| R3-m-5 | E15 on the open session's doc `as_of` | §6, T7 |
| R3-m-6 | Epoch at batch level; heartbeat creates the row | §8.2, §9.1 |
| R3-m-7 | `flagged` at compose | §4.2, §6 |
| R3-m-8 | Backfill newest first; `building` | §4.4, §7 |
| R3-m-9 | Scan re-counted to ≤ 8; write order | §4.1, §4.4 |
| R3-m-10 | Read 9 joins the price and the check print | §3.1, §5.3, §6 |
| R3-m-11 | Ingest ≤ 5 statements | §9.1, T5 |
| R3-m-12 | secure-json-parse, `IdKey`, null-prototype merges | §4.2, §9.1 |
| R3-m-13 | Reads take every version; `hub_schema` change rebuilds; 07k row | §4.4, §5.0, §15 |
| R3-m-14 | Hub range 7 dates; P2 | §7, §11 |
| R3-m-15 | Help line wording; `net_ex_tax` dropped | §4.2, §5.1 |
| R3-m-16 | `names.stock_items` | §4.2 |
| R3-N-1 | `queued_at`, three counts | §3.1 |
| R3-N-2 | `audit_entries.amount_minor` | §5.3 |
| R3-N-3 | `events_stream` | §2 |
| R3-N-4 | Links type, strings, entry, adapters per entry | §10 |
| R3-N-5 | Read 9 column list; §9.4 | §3.1, §9.4 |
| R3-N-6 | Raw-doc hash; packer doesn't assume | §4.2, §8.2 |
| R3-N-7 | Printer since from `alerts` | §3.1 |
| Run 2 PARTLY rows | R2-B-1 → R3-B-2 / m-1; R2-M-8 → R3-m-3; R2-M-10 → R3-M-5; R2-M-11 → R3-M-3; R2-M-12 → R3-M-4; R2-M-14 → R3-B-1 / M-6 / M-7; R2-m-2 → R3-M-2; R2-N-3 → R3-N-4 | — |

---

## 17. Run 4 resolution

| Finding | Resolution | § |
|---|---|---|
| R4-B-1 | Dedicated `ownerReadDb`; `readDb` never sees `BEGIN`; T25 checks readers during a paused build | R6, §3.2, T25 |
| R4-B-2 | `hub_epoch` and `built_seq` are out of the doc and its hash; `DOC_EPOCH_MISMATCH` dropped; re-push without rebuild | §4.2, §8.4, §9.1, T12, T18b |
| R4-M-1 | Shifts, payments and petty bounded by the next session's `opened_at` | §2, §3.1, T1 |
| R4-M-2 | `seatings.primary_table_id` / `audit_entries.table_id`; open key bills via a `bill_key` join (owner ruling); read 14 = 05's union incl. bill-less tables and keys; R8 "never projected" | §0, R8, §3.1, §4.3, §6 E7, §9.4 |
| R4-M-3 | `known_sessions[].doc_hash` → cloud `resend` | §8.2, §8.3, §9.1, T18b (6) |
| R4-M-4 | 30-min conflict guard → `epoch: 'conflict'`, E17, hub heartbeats only | §6, §8.3, §9.1, §9.2, T18b (7) |
| R4-m-1 | `tenantGuardHook: 'onRequest'`; `ROUTE_CASES`; gzip cross-tenant case | §9.1, T17 |
| R4-m-2 | Closed 14, open 26, hub reads 2, ingest ≤ 6, push 3 | §3.1, §7, §8.2, §9.1, T5 |
| R4-m-3 | `oldest_at` = MIN(`added_at`) of 2″ ids via read 12 | §3.1, §4.2 |
| R4-m-4 | Not-received split by taker via read 12; "marked by" kept | §3.1, §5.3 |
| R4-m-5 | `check_printed_at` scalar subquery (closed bills or the seating's open bill) | §3.1, §6 E6, T3, T7 |
| R4-m-6 | Run order: 12 and 13 last | §3.2 |
| R4-m-7 | T24a matching rule; out-of-folder calls listed | §9.4 |
| R4-m-8 | Fixed with R4-B-2 | T12 |
| R4-m-9 | Earlier-hub sessions drop `live` and live rules; retired order by `retired_at` | §6, §9.2, T21 |
| R4-m-10 | Sign-offs by the session window, as the Z | §2, §3.1, §4.4 |
| R4-m-11 | `delivery` dropped from v1 | §4.2, §4.3 |
| R4-N-1 | "First business date" step text dropped | §9.1 |
| R4-N-2 | Reworded; `limit_bytes: 1048576` | §9.1 |
| R4-N-3 | Empty body → `VALIDATION_FAILED` | §9.1, T17 |
| R4-N-4 | Bucket shift by rounded offset | §5.1 |
| R4-N-5 | Push statements pinned (3) | §8.2, T5 |
| R4-N-6 | README row 07 and CLAUDE.md flagged in §14 | §14 |
| R4-N-7 | 06 row keeps `branch_owner_epochs` | §14 |
| R4-N-8 | `BusinessDayOpened` → final rebuild of the previous session | §2, §4.4 |
| Run 3 PARTLY rows | R3-B-1 → R4-M-3 / M-4; R3-M-1 → R4-B-1; R3-M-3 → R4-M-1 / m-4; R3-M-4 → R4-M-2; R3-M-6 → R4-M-4 / N-1; R3-m-10 → R4-m-5; R3-m-11 → R4-m-2 | — |

---

## 18. Targeted-check resolution (`docs/reviews/07_v0.6_targeted_check.md`)

| Finding | Resolution | § |
|---|---|---|
| R5-M-1 | Every build updates `built_at`; batch `open_built_seq` / `open_as_of`; E15 reads `branch_owner_sync` | §4.4, §8.2, §9.1, §9.2, §6, T7, T12 |
| R5-M-2 | Step 0 sticky conflict; hub mints no epoch while in conflict; `last_seen_at` auto-clear | §8.3, §9.1, §9.2, T18b (7) |
| R5-M-3 | `resend` marks dirty → rebuild at the hub head → stored | §4.4, §8.2, §8.3, T18b (6) |
| R5-m-1 | `resend` after store, batch ids excluded; hub applies it first | §8.3, §9.1, T14 |
| R5-m-2 | Not-received split by shift from the report; read 12 drops payment ids for it | §3.1, §5.3, T3 |
| R5-m-3 | `earlier_hub` compose input | R5, §6, T20 |
| R5-m-4 | "+N" only for open seatings | §3.1, §4.3 |
| R5-m-5 | 05's live-order and `opened_at` expressions copied verbatim | §3.1, T7 |
| R5-m-6 | E6 third branch: open key bill via a `bill_key` JOIN term | §3.1, T7 |
| R5-N-1 | `readOwnerInputs(ownerReadDb, …)` | §3 |
| R5-N-2 | `limit_bytes` = `routeOptions.bodyLimit` / 8388608 | §9.1 |
| R5-N-3 | Push = 4 statements | §8.2, T5 |
| R5-N-4 | Allowed SQL forms for read 14 | §3.1 |
| Run-4 PARTLY / NOT FIXED rows | R4-M-2 → R5-m-4 / m-5 / m-6 / N-4; R4-M-3 → R5-M-3; R4-M-4 → R5-M-2; R4-m-4 → R5-m-2; R4-m-5 → R5-m-6; R4-m-9 → R5-m-3 | — |


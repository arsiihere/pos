# 07 — Owner View: money, leakage, sync and owner app — Spec v0.4

**Status:** DRAFT. Next: hostile review run 3, in a fresh session.
**Module map row:** 07 "Owner View" (docs/specs/README.md). Kitchen and People analytics are split out to **07k** (owner ruling, §0).
**Rigor tier:** T2.

**Inherits:**
- Foundation **v1.18** §6 Shared Standards.
- 00 HPA **v1.18**: admin sign-in, `view-reports` (row H-1), `MODULE_PAGES`, `registerClientDist`.
- 01a **v2.16**:
  - branch API key, `tenantScope: 'branch-key'`;
  - owner JWT, `tenantScope: 'jwt'`, `assertBranchAllowed`;
  - `branches.hub_last_seen_at`;
  - the applied config snapshot (`branchConfig()`).
- 05 **v1.0.35+**: `buildReport` / `loadReportInput`, X/Z, `z_reports`, R-85.
- 08 **v1.4.3**: the Food cost reads, `business_day_id`.

**Base:** `main` @ `a5a2334` (hub migrations through `0043`, cloud through `0029`).
**Self-contained:** this version replaces v0.2 and v0.3 in full. Nothing is "as v0.2".

**Changelog**
- **v0.4 (2026-12-11).** Fixes hostile run 2 (`docs/reviews/07_v0.3_hostile_run2.md`). The resolution table is §16. Main changes:
  - **Scope split (owner ruling):** the event fold, the Kitchen tab, the People tab, covers and on-time move to **07k**. 07 builds only from tables and the 05/08 report readers.
  - **Ingest:** a gzip body with its own content type and parser, plus one new error code, `PAYLOAD_TOO_LARGE` (R2-B-1).
  - **`built_seq`:** taken at the start of every build. The cloud stores any changed hash (R2-B-2).
  - **Epoch:** a new epoch on the first `stale`; the cloud reads only the current epoch (R2-M-14).
  - **Read paths:** reads never build (R2-M-13).
  - **Reason codes:** strings matching a pattern (R2-M-8).
  - **Reconciliation:** the computed line is replaced by a fixed explanation (R2-M-9).
  - **`by_mode`:** read from `bill_payments` (R2-M-11).
  - **Dirty scan:** completed (R2-M-10).
  - **Privacy list:** completed (R2-M-12).
  - **Baseline:** per date (R2-m-13).
  - **`as_of`:** moved out of the hash (R2-m-14).
- **v0.3:** fixed run 1. **v0.2:** added sync. **v0.1:** hub only.

---

## 0. Owner rulings (2026-12-11; not reopened)

| # | Ruling |
|---|---|
| OQ-1 | Build 07 now, before 06, as its own parallel lane (system lead). One-way day-document push only. This overrides the Nov 23 "sync after pilot" ruling for this channel. |
| OQ-2 | Who can see it. Hub: `view-reports` allowed or requires_approval. Cloud: owner users, limited to `allowed_branch_ids`. |
| OQ-3 | "Needs your eye" thresholds are constants until 07c. |
| OQ-4 | Baseline = the same weekday, previous 4 closed dates. Fewer than 2 → "Not enough history yet". |
| OQ-5 | Push every 60 s when something changed, otherwise send a heartbeat. |
| OQ-6 | Staff names, table codes, item names and Rs amounts may go to the cloud. Never: buyer IDs, fiscal tokens, payment references, phones, car plates, customer names, free text (§9.4). |
| — | No staff ranking. |
| B-2 | **Sales = Z `net_after_credits_minor`**: tax and service charge included, minus credits, by invoice issue. |
| Split | **07 = Sales, items, leakage, cash, alerts, sync, owner app. Kitchen + People = 07k** (owner, 2026-12-11 23:55). |

---

## 1. Scope

**In:**

| Id | What | § |
|---|---|---|
| A1 | `readOwnerInputs` (hub SQL, fixed statements) + pure `foldOwnerDay` (`@pos/domain`) | §3 |
| A2 | Day document `OwnerDay` v1, one per day session, in hub `owner_days` | §4 |
| A3 | `mergeOwnerDays` + `composeOwnerView` (`@pos/domain`) | §5, §6 |
| A4 | Hub page `/admin/owner/` (Home, Sales, Leakage) + four `GET /admin/queries/owner-*` reads | §7, §10 |
| B1 | Hub **owner worker**: build, dirty scan, push | §8 |
| B2 | Cloud ingest `POST /v1/sync/owner-days` + cloud `owner_days` | §9 |
| B3 | Cloud owner reads `GET /v1/admin/owner-view/*` + All branches league | §9 |
| B4 | Owner app **Dashboard** with the same screens | §10 |

**Out (reason):**
- **07k (owner split):** Kitchen tab, People tab, on-time %, station heatmap, tap compliance, covers, staff time, approval answer times, `late_line` evidence. 07k folds events. Its open findings are listed in §15.
- **06:** event sync, cloud restore, cloud audit.
- **07c:** targets, expenses, wages.
- **07d:** push alerts, digests; failed-PIN and notice-seen lists (05 R-1).
- **Tax report:** already on the Z.
- **AI:** out (Nov 4 ruling).
- **Delivery, Customers:** not on main.

**Hard rules**

**R1 — No new captured data.** No new events, no config change, no projection. The whole-append statement pins are unchanged.

**R2 — Sales equals the Z.** For a session, Sales = `net_after_credits_minor` of `buildReport` for that session:
- closed: the stored Z (`z_reports.report_json`);
- open: the live X.

It is never recomputed.

**R3 — Item sales equal Food cost.** Per-item units, sales and menu cost equal the Food cost page for the same `business_day_id`. They are labelled **"Item sales (by order day, before tax)"**, with a fixed explanation of why they differ from Sales (§5.2).

**R4 — README 07 rows honoured for items** (01c §4.4 row):
- deal parts by `allocated_price_minor`, with option charges under the part's item;
- category from the copied `ItemAdded.category_id`;
- weighed lines from their weight event.

These hold because R3 reuses the Food cost readers, which already apply them. The 03a kitchen row goes to 07k.

**R5 — Same figures everywhere.** Hub and cloud render `composeOwnerView(mergeOwnerDays(docs), baseline, now)` from the same docs with the same `now`.

**R6 — Never blocks service.**
- Nothing 07 does runs inside a command.
- Reads never build (§7).
- The worker yields with `setImmediate` between statements.
- The two statements that can't be split have a measured budget in `pnpm test:perf` (§11 P1). No timing assert in the normal gate.

**R7 — A bad doc never blocks the queue** (README 06 row, 01b B22).

**R8 — Privacy by construction.** Every string that leaves the hub is one of:
- an id;
- a reason **code**;
- a configured name (staff, item, category, payment mode, table code, discount reason);
- a fixed template.

Nothing is copied from free text (§9.4).

---

## 2. Day session

- **Day session:** from a `BusinessDayOpened` to the next one, or to now.
- **Id:** `business_day_id` = that `BusinessDayOpened.event_id`, the same id the Food cost page and 08 use.
- **Two per date:** a date can hold two sessions (05 R-85: close, reopen, close; two Zs).

**Range**
- `open_seq` = the open's `seq`.
- `end_seq` = the next open's `seq` (exclusive), else +∞.
- `closed` = a `BusinessDayClosed` in range.
- `z_no` = the `ZReportIssued` in range.
- `opened_at` / `closed_at` = those events' `recorded_at`.

**Read 1** selects these from the `hub` stream: `stream_type = 'hub' AND event_type IN ('BusinessDayOpened','BusinessDayClosed','ZReportIssued')`, through index `events_branch_stream`. This is the same read the Food cost page uses.

**Selection, matching the code that defines each figure**

| Source | Selected by | Same as |
|---|---|---|
| Money totals | the session's report (Z / X) | 05 |
| Invoices (hourly) | `i.business_date = ? AND f.ord > open_seq AND f.ord < end_seq` (index `invoices_day`) | X `reports.ts:71-73` |
| Shifts, takings, petty, verifications | `shifts.business_date = ? AND opened_at >= opened_at(session)` | X `reports.ts:105` |
| Payments | `bill_payments.shift_id IN` the session's shifts | — |
| Item lines | Food cost reads by `business_day_id` (`added_seq` in range) | 08 |
| Audit | `audit_entries.seq > open_seq AND seq < end_seq` | 04 |
| Waste, sheet | `business_day_id` | 08 |

**Dates and weekdays**
- A date range in the UI = every session whose `business_date` is in it.
- A **weekday** is the weekday of `business_date`.

---

## 3. Inputs and fold (A1)

- **`readOwnerInputs(db, session)`** lives in `apps/hub/src/owner-view/inputs.ts`. It is SQL only.
- **`foldOwnerDay(inputs, cfg, ctx)`** lives in `@pos/domain/owner-view/fold.ts`. It is pure: no I/O, deterministic for `ctx.now`.
  - `cfg` = the applied config snapshot, used for names only (§4.2 `names`).
  - **History uses the current names.** A renamed item shows its new name on old days. The UI help says so.

### 3.1 Statement list (fixed; pinned by test)

| # | Read | Index | Closed | Open |
|---|---|---|---|---|
| 1 | Session bounds (§2) | `events_branch_stream` | 1 | 1 |
| 2 | **Money, closed:** the Z row `z_reports WHERE z_no = ?` | PK | 1 | — |
| 2′ | **Money, open:** `loadReportInput(kind 'x')`, 05's pinned **9** statements (X 9 / Z 6, `reports.ts:365`); its statements 7–9 are `openBills` | 05's | — | 9 |
| 3 | Invoices for hourly buckets and order type: header columns + `unrefunded` (the X's expression, `reports.ts:69`) | `invoices_day` | 1 | 1 |
| 4 | Payments of the session's shifts: `mode_id`, `direction`, `amount_minor`, `change_minor`, `taken_by_staff_id`, `verify_state` | `bill_payments_shift` | 1 | 1 |
| 5–8 | **Items:** Food cost reads 1–4 for `business_day_id` (lines + costs, invoice lines, `ItemVoided` + `LineComped`, returns), as `food-cost.ts` runs them | 08's | 4 | 4 |
| 9 | Audit rows in range, joined to their event payload's `reason_code`, `comp_category`, `consumed_by_kind`, `refund_minor`, `units`, `amount_minor` (JSON-extracted, never `audit_entries.reason`) | PK `seq` | 1 | 1 |
| 10 | Cash: the session's shifts with sign-offs, explained reasons, petty cash and verifications (JSON groups) | `shifts` by `business_date` | 1 | 1 |
| 11 | Waste moves and daily sheet by `business_day_id` | 08's | 1 | 1 |
| 12 | `staff_names` for the ids seen | PK | 1 | 1 |
| 13 | Oldest pending `fiscal_outbox.created_at` | `fiscal_outbox_pending` | — | 1 |
| 14 | Open printer problems (`printer_runtime.problem_alert_id IS NOT NULL`) + printer names | PK | — | 1 |

- **Totals:** closed = **12**, open = **22**. Open bills come from 2′, not a second read (R2-m-2).
- **Unsliceable statements:** 2′ (the X) and read 5 (Food cost's recursive line read).
  - Each runs once per open build, at most every 60 s.
  - Their budget is in `test:perf` (§11 P1).
- **Yielding:** the worker yields between statements.

---

## 4. Day document (A2)

### 4.1 Hub storage: migration `0044_owner_view.sql`

```sql
CREATE TABLE owner_days (                    -- hub state, not a projection; never reset by a rebuild
  business_day_id TEXT PRIMARY KEY,         -- BusinessDayOpened.event_id
  business_date   TEXT NOT NULL,
  open_seq        INTEGER NOT NULL,         -- ordering key (R2-N-6)
  schema_version  INTEGER NOT NULL,
  doc_json        TEXT NOT NULL,
  doc_hash        TEXT NOT NULL,            -- sha256hex(canonicalJson(doc)); doc excludes as_of (§4.2)
  built_seq       INTEGER NOT NULL,         -- MAX(events.seq) read at the START of the build (R2-B-2)
  built_at        INTEGER NOT NULL,         -- hub time of the build = the envelope's as_of
  dirty           INTEGER NOT NULL DEFAULT 0 CHECK (dirty IN (0,1)),
  pushed_hash     TEXT, pushed_at INTEGER,
  push_error      TEXT, push_error_hash TEXT, push_error_at INTEGER
);
CREATE INDEX owner_days_order ON owner_days (open_seq);
CREATE INDEX owner_days_date  ON owner_days (business_date);
CREATE TABLE owner_sync_state (              -- one row; inserted by the worker on first start (R2-m-5)
  k INTEGER PRIMARY KEY CHECK (k = 1),
  hub_epoch      TEXT NOT NULL,             -- ULID from IdGen
  scan_seq       INTEGER NOT NULL,          -- dirty-scan cursor; first value = MAX(events.seq) at backfill start
  cloud_versions TEXT,                      -- JSON [min,max] last reported by the cloud
  hub_schema     TEXT NOT NULL              -- "<last hub migration>/<OwnerDay schema>" (R2-m-6)
);
```

- **Writes:** only the worker writes, through the hub's single writer, one row per transaction.
- **USB restore:** brings `owner_days` and `owner_sync_state` back as they were in the backup. §8.4 repairs the cloud.

### 4.2 `OwnerDaySchemaV1` (`@pos/events`, `.strict()`)

```
OwnerDay {
  schema_version: 1,
  meta: {
    branch_id, hub_epoch, business_day_id, business_date, weekday, open_seq,
    opened_at, closed_at|null, closed: bool, z_no: int|null, built_seq,
    names: {                                   // configured names only (R8)
      staff: {id: name}, items: {id: name}, categories: {id: name},
      modes: {id: {name, kind}}, discount_reasons: {code: name}, tables: {id: code}
    }
  },
  sums: {
    money: {
      sales_minor,                                     // R2
      net_ex_tax_minor, tax_minor, service_charge_minor, // same report (help line)
      credits_minor, unrefunded_credits_minor,           // open session: X excludes the second (R2-m-3)
      bills, bills_average_minor,                        // report bills.count / average_minor
      by_q: [{ sales_minor, bills }], by_q_over: { sales_minor, bills },   // §5.1
      by_local_hour: [24 × { sales_minor }],
      by_order_type: { dine_in, takeaway, parking, delivery: { sales_minor, bills } },
      by_mode: { [mode_id]: { net_minor, count } }       // read 4 (R2-M-11)
    },
    items: [{ item_id, category_id, units, sales_minor, cost_minor, uncosted_units }],
    leaks: { [kind]: { value_minor, count, by_requester: {id:{count,value_minor}},
                        by_approver: {…}, by_reason: {code:{count,value_minor}}, unattributed_minor } },
    evidence: { [kind]: [Ev] },                          // ≤ 200 per kind per session, newest first
    cash: {
      shifts: [{ shift_id, staff_id, opened_at, closed_at, expected_minor, counted_minor,
                 variance_minor, state, reason_code }],
      not_received: { count, value_minor }, to_verify: { count, value_minor, oldest_at },
      takers: { [staff_id]: { [mode_id]: { count, value_minor } } }   // read 4
    },
    waste: { by_reason: {code: {count, value_minor}}, by_item: {id: {qty_stock_units, value_minor}} },
    sheet: { over, under, unreliable, ok } | null,
    unhappy: { returns_by_reason: {code: count}, quality_voids, late_voids, remake_comps, by_item: {id: count} }
  },
  live: null | {                                        // open session only
    open_bills: [{ label, opened_at, flagged }],
    fiscal: { pending, pending_oldest_at, rejected },
    printer_problems: [{ printer_id, name, since }]
  },
  evidence_trimmed: bool
}
Ev = { at, ref, label, value_minor, requester_id|null, approver_id|null, reason_code|null }
```

**Field formats**
- **`reason_code`:** a code string `^[a-z0-9_]{1,40}$`. It is read from the event payload, never from `audit_entries.reason` (R2-M-8).
  - Discount codes are owner-configured. Their display names go in `meta.names.discount_reasons`.
  - Reopen codes, waste reasons, return reasons, void reasons and comp categories pass as codes, so no enum can reject a real doc.
- **`ref`:** must match `^(bill|shift|line|audit|order|payment):[0-9A-Za-z_-]{1,64}$`, and holds ids only.
- **Labels:** fixed templates only (§4.3).

**Size cap:** a doc is at most 512 KB uncompressed. Over that, evidence is trimmed oldest-first and `evidence_trimmed` is set.

**Push envelope.** Outside the doc and outside the hash, so the hash changes only when content changes (R2-m-14):

```
{ business_day_id, schema_version, doc_hash, built_seq, hub_epoch, as_of, doc }
```

### 4.3 Label templates (R8)

| Subject | Label | Source |
|---|---|---|
| Dine-in bill | `Table <code>` | `bills.table_key` → `meta.names.tables` |
| Takeaway | `#<token>` | `orders.token` |
| Parking | `Parking <car_type>` | `orders.car_type` (`sedan`, `mini`, `large`). `car_number` is never read. |
| Line | `<item name> × <units>` | names + units |
| Shift | `<staff name> shift` | `staff_names` |
| Payment | `<mode name> <amount>` | names |

The client renders these in en and ur. `live.open_bills[].label` uses the same templates. The X's `identifier` is never copied, because a parking identifier contains the plate.

### 4.4 When docs are built (worker only; no command hook)

1. **Open session:** rebuild when `MAX(events.seq) > built_seq` and the last build is at least 60 s old. Upsert only if `doc_hash` changed.
2. **Session just closed:** the dirty scan sees `BusinessDayClosed`. Do a full build; money comes from its Z.
3. **Dirty scan:**
   - Read events with `seq > scan_seq` of the types below, up to 2,000 per tick.
   - Map each to the session(s) it changes and set `dirty = 1`.
   - Advance `scan_seq`.
   - Rebuild **one** dirty session per tick, oldest `open_seq` first.
   - A rebuild is a **full** build with a new `built_seq`. Every input is a table or report, and none is pruned, so a full rebuild at any age is safe.
4. **Backfill:** the first start after `0044` builds every past session, oldest first, **one per tick**.

**Dirty-scan types and how each maps to a session (R2-M-10)**

| Event | Session(s) | Mapping read |
|---|---|---|
| `BusinessDayClosed`, `ZReportIssued` | the session whose range holds it | none (seq) |
| `PaymentVerified` (v1/v2) | the session of the payment's shift | `bill_payments` → `shifts` |
| `ShiftCounted`, `ShiftCountSkipped`, `ShiftVarianceSignedOff`, `ShiftDifferenceExplained`, `HandoverCounted`, `ShiftClosed` | the **shift's** session (by `opened_at`), never the payload date | `shifts` |
| `WasteRecorded`, `CountRecorded`, `DailySheetClosed` | payload `business_day_id` | none |
| `InventoryEntryReversed` | the reversed entry's `business_day_id` | `inventory_moves` |
| `InvoiceIssued`, `InvoiceCredited`, `ItemsReturned`, `BillReopened` | every **other** session owning one of the bill's lines (item sales are by order day). The event's own session already counts it in Sales. | `bill_orders` / `order_lines.added_seq` |
| `OrderCosted` (any `trigger`), `LineWeightSet` | the session of the line's `added_seq` | `order_lines` |

- **Card settlements:** not mapped, because no 07 section reads them.
- **Scan statements per tick:** 1 slice + ≤ 4 mapping reads + 1 update = **≤ 6**.

---

## 5. Merge and compose (A3)

### 5.0 `mergeOwnerDays(docs)` (R2-m-7)

| Field | Rule |
|---|---|
| Counts, `*_minor`, `by_order_type`, `by_mode`, `by_local_hour`, `by_q_over`, `items` (by id), `leaks` (by kind, then by key), `waste`, `unhappy`, `cash.not_received`, `cash.takers` | sum |
| `by_q` | one session only; ranges show per-date bars |
| `cash.shifts`, `evidence` | concat, newest first; the view caps evidence at 1,000 ("showing newest 1,000") |
| `cash.to_verify.oldest_at` | min |
| `sheet` | sum of non-null; null if all null |
| `evidence_trimmed` | OR |
| `bills_average_minor` | not merged. Range = Σ sales ÷ Σ bills, labelled "average across days". A bill split over two sessions counts in both (help text). |
| `meta.names` | union; on conflict the newest session wins |
| other `meta`, `live` | not merged; `live` only from the open session |

### 5.1 Sales

| Metric | Definition |
|---|---|
| **Sales** | R2. Help line: "Includes tax Rs X and service charge Rs Y." |
| Open-session note | The X leaves out unrefunded return credits until their refund is recorded, and the Z includes them. If `unrefunded_credits_minor > 0`, the help shows: "Rs N of returns not yet refunded; Sales will drop by this at close." |
| Bills / Avg bill | The report's `bills.count` / `bills.average_minor` (one session). |
| `by_q` | Each sale invoice at its `issued_at`, each credit at its own, bucketed by `floor((t − opened_at) / 900 000)`. Up to 192 buckets (48 h); later ones go to `by_q_over`. For an open session, credits flagged `unrefunded` are left out (as the X). **Σ `by_q` + `by_q_over` = Sales.** |
| `by_mode` | From read 4: `net` = in − out − change per `mode_id`; `count` = payments in. Σ net ties to the report's `payments_by_mode` by mode name (T1). |
| **Baseline** (R2-m-13) | Per **date**: the date's sessions merged on elapsed time from the date's first `opened_at`. Use the previous ≤ 4 dates with the same weekday where every session is closed. At elapsed time *e*, baseline = the mean of their cumulative sales up to *e*. Fewer than 2 dates → "Not enough history yet". |

### 5.2 Items (R3)

- **Item sales (by order day, before tax):** units, sales, menu cost and margin per item and category, exactly as the Food cost page for the same `business_day_id` (T2).
- **Why item sales differ from Sales** (fixed help text; replaces the computed reconciliation, R2-M-9):

  > "Sales counts what customers paid on this day, including tax and service charge, and returns on the day they happen. Item sales count food ordered on this day, before tax, including later returns on it. Orders carried to the next day and returns of earlier days' food make the two differ."

- **Menu engineering class** (Kasavana–Smith):
  - Popularity is high when the unit share is ≥ 0.7 ÷ the number of costed items sold.
  - Margin is high when the per-unit margin is ≥ the unit-weighted average.
  - Classes: Star / Plowhorse / Puzzle / Dog.
  - An item with `uncosted_units > 0` shows "No recipe" and gets no class.

### 5.3 Leakage (values from the report; read 9 only splits them)

| Kind | Value (source) | Split by |
|---|---|---|
| `discount` | report discount value | requester, approver, `reason_code` (from `DiscountApplied` − `DiscountRemoved`) |
| `comp` | report `comps.value_minor` | requester, approver, `comp_category`, consumer kind |
| `reopen` | report `reopens.value_minor` | requester, approver, reopen reason code |
| `return` | report `credits.value_minor − reopens.value_minor` (R2-m-4) | `RETURN_REASONS` code, approver |
| `void` | **"Void value (not on the Z)":** `refund_minor` if present, else units × line unit price | requester, approver, `VOID_REASON_CODES` code |
| `unpaid_handover` | audit `amount_minor` of `unpaid_handover_approved` (= `UnpaidHandoverApproved.due_minor`, `orders/unpaid-audit-map.ts:12-23`) | approver |
| `cash_short` | Σ negative `variance_minor` of counted shifts | shift staff |
| `not_received` | report not-received value | taker |
| `waste` | Σ waste value | reason code, item |

- **Unattributed:** rupees the split can't place go to `unattributed_minor`, shown as "Other".
- **Total leakage** = discount + comp + reopen + return + void + unpaid handover + cash short + not received + waste. Its help text says void value is not on the Z.
- **Guest unhappiness:** returns by reason + voids with `quality` / `too_late` + comps `remake_quality`.

---

## 6. "Needs your eye" rules

Rows: `{ rule, severity, title, detail, impact_minor|null, link: {tab, filter} }`. Sorted by severity, then Rs (nulls last). At most 12 rows, then "N more". Constants live in `@pos/domain/owner-view/rules.ts`.

| Id | Fires when | Severity |
|---|---|---|
| E1 | A counted shift with \|difference\| ≥ Rs 500. Independent of the 05 `variance_threshold_minor`, which still drives sign-off; smaller differences show only in Leakage. | high at ≥ Rs 2,000 |
| E2 | To verify count > 0 | high if `oldest_at` is > 2 h old |
| E3 | Not received > 0 | high |
| E4 | Discounts ≥ 1.5 × baseline at this elapsed time and ≥ Rs 1,000 | medium |
| E5 | One approver approved ≥ 60% of the session's discount + comp value, with ≥ 5 approvals | medium |
| E6 | Any reopen, or a void after the check bill was printed | medium |
| E7 | `live.open_bills[].flagged` | medium |
| E10 | Fiscal rejected > 0 (high), or pending oldest > 30 min (medium) | — |
| E11 | Printer problem open | medium |
| E12 | Sales ≥ 20% below baseline at this elapsed time, after ≥ 2 h of trading | medium |
| E13 | Waste ≥ Rs 2,000, or sheet over/under > 0 | medium |
| E14 | Unhappiness total ≥ 5 | medium |
| E15 *(cloud)* | **Owner data stale:** `branch_owner_sync.last_push_at` > 5 min old during an open session | high |
| E16 *(cloud)* | **Hub offline:** `branches.hub_last_seen_at` > 3 min old | high |

- E8 and E9 (kitchen) go to 07k.
- E7, E10 and E11 apply to the open session only.

---

## 7. Hub reads (A4): read-only, never build (R2-M-13)

All reads are `GET`, need an admin session, run `requireViewReports` before any statement, use `defineQuery`, and have fixed statement counts.
- Ranges cap at 31 dates: beyond that, `400 VALIDATION_FAILED { field: 'to' }`.
- An unknown session or date: `404 BUSINESS_DAY_NOT_FOUND`.
- A read **only reads `owner_days`**. It never builds. The response carries `as_of` (= `built_at`), and the UI shows the doc's age.

| Resource | Params | Statements | Returns |
|---|---|---|---|
| `owner-days` | — | 1 | Newest 62 sessions: `business_day_id`, date, closed, z_no, sales, bills, push status |
| `owner-home` | `business_day_id?` (default: open session, else newest) | 2 (doc + baseline docs) | `.home` |
| `owner-sales` | `from`, `to` (dates) | 1 | `.sales` over every session of those dates |
| `owner-leaks` | `from`, `to` | 1 | `.leaks` |

---

## 8. Hub owner worker (B1)

### 8.1 Lifecycle

- Starts at boot step 6, beside the config poller, and stops at shutdown. It does nothing until the hub is provisioned and confirmed.
- **First start:** insert `owner_sync_state` (epoch from `IdGen`, `scan_seq` = `MAX(events.seq)`, `hub_schema`).
- **Tick:** every 60 s, never overlapping. An overrun skips the next tick. Steps in order:
  1. open build;
  2. dirty scan + one dirty rebuild;
  3. one backfill;
  4. push.

### 8.2 Push batch

- Docs where `pushed_hash IS NULL OR pushed_hash <> doc_hash`, skipping set-aside docs (`push_error_hash = doc_hash`). The open session first, then by `open_seq` ascending.
- Docs are packed until the **gzipped** batch would pass **512 KB**, with at most 7 docs. A single doc's gzip is always under 512 KB (512 KB raw cap).
- Sent as `POST /v1/sync/owner-days` with:
  - `content-type: application/vnd.pos.owner-days.v1+gzip`;
  - the body = gzip of the JSON `{ hub_time, docs: [envelopes] }`;
  - branch key, 30 s timeout.
- **Heartbeat:** with nothing to send, the batch is `docs: []`.

### 8.3 Results (R2-m-12)

| Response | Hub action |
|---|---|
| per-doc `stored` / `unchanged` | `pushed_hash = doc_hash`; clear the error |
| per-doc `stale` | §8.4 |
| per-doc `rejected { code }` | set aside with `code` |
| 400 / 413 with ≥ 2 docs | split the batch in halves and retry the halves next, down to single docs |
| 400 / 413 with 1 doc | set aside with `HTTP_<status>` |
| 400 / 413 on `docs: []` | report `rejected_envelope`, keep ticking |
| 401 / 403 | report `unauthorized`; send only the heartbeat until it is accepted (as the config poller does) |
| 404, 5xx, network | change nothing; report `offline` |
| 429 | wait `Retry-After`, at most 10 min |
| any other 4xx | treated as 400 |

**Clearing set-aside docs (R2-m-6).** All `push_error`s are cleared when any of these happens:
- the cloud's `supported_versions` changes;
- `owner_sync_state.hub_schema` changes (a hub with new migrations or a new `OwnerDay` schema);
- every 24 h.

**Hub admin home** shows one of: "Owner sync: up to date · 2 min ago" / "Offline since …" / "Key refused" / "Repairing" / "N days not accepted (reason)".

### 8.4 Epoch (R2-M-14)

- A cloud `stale` answer means the cloud holds a later version of this epoch's history than this hub has. With one live key per branch, that only happens after this hub's database went back in time (a restore).
- **On the first `stale`** the hub:
  1. mints a new `hub_epoch`;
  2. clears every `pushed_hash` and `push_error`;
  3. re-pushes every session, open first, then oldest first.
- There is no seq test, so there is no loop.
- **06 handoff:** the restore flow mints a new epoch itself.

---

## 9. Cloud (B2, B3)

### 9.1 Ingest: `POST /v1/sync/owner-days` (R2-B-1)

**Route:** `tenantScope: 'branch-key'`, inside its own Fastify plugin scope.
- A content-type parser for `application/vnd.pos.owner-days.v1+gzip` with `{ parseAs: 'buffer' }` and the route's default `bodyLimit` (1 MiB compressed). Fastify then checks the raw length against `Content-Length` as usual, because the body is not `Content-Encoding`-decoded.
- The parser runs `zlib.gunzipSync(buf, { maxOutputLength: 8 MiB })`, then `JSON.parse`:
  - `ERR_BUFFER_TOO_LARGE` → `throw new DomainError('PAYLOAD_TOO_LARGE')`;
  - a zlib data error or a JSON error → `DomainError('VALIDATION_FAILED', { field: 'body' })`.
- **Error handler change (cloud `plugins/error-handler.ts`):** a Fastify error with `code === 'FST_ERR_CTP_BODY_TOO_LARGE'` maps to `PAYLOAD_TOO_LARGE`, so that error never becomes a 500.
- **New error code `PAYLOAD_TOO_LARGE`:** HTTP 413, details `{ limit_bytes }`. Define it here, then append it to foundation §6.2 and `@pos/domain/src/errors.ts` (CLAUDE.md rule).

**Body schema (handler-validated; the route schema types `docs[].doc` as `unknown`):**

```
{ hub_time: int, docs: Array<{ business_day_id, schema_version: int, doc_hash, built_seq: int, hub_epoch, as_of: int, doc: unknown }> } // 0–7
```

Each `doc` is validated alone with `OwnerDaySchemaV<schema_version>`.

**Response:**

```
{ data: { supported_versions: [min, max], results: [{ business_day_id, result, code?, cloud_built_seq? }] } }
```

**Result codes**

| Result | Meaning | Hub text (en; ur in client strings) |
|---|---|---|
| `stored` | new or changed data stored | Up to date |
| `unchanged` | same `doc_hash` as stored | Up to date |
| `stale` | same epoch, lower `built_seq`; not stored | Repairing |
| `rejected` `BRANCH_MISMATCH` | `meta.branch_id` ≠ the key's branch | Not accepted: wrong branch |
| `rejected` `EPOCH_MISMATCH` | envelope `hub_epoch` ≠ `meta.hub_epoch` | Not accepted: data check |
| `rejected` `VALIDATION_FAILED` | doc fails its schema, or `doc_hash` ≠ the hash of `doc` | Not accepted: data check |
| `rejected` `SCHEMA_UNSUPPORTED` | version outside `supported_versions` | Waiting for cloud update |

**Store rule (R2-B-2, R2-M-14).** For `(tenant_id, branch_id, business_day_id)`, store when:
- there is no row; **or**
- the incoming epoch ≠ the branch's current epoch (`branch_owner_sync.hub_epoch`); the branch's epoch is then set to it; **or**
- same epoch and `built_seq` > stored; **or**
- same epoch, `built_seq` = stored, and `doc_hash` ≠ stored.

Otherwise: an equal hash → `unchanged`; a lower `built_seq` → `stale` with `cloud_built_seq`.

**Every call**, the heartbeat included, sets `branch_owner_sync.last_push_at` and `last_hub_time`. If |`hub_time` − cloud now| > 5 min, the owner sees "Hub clock off by N min".

**Versions:** the cloud accepts `[N−1, N]`. Any change to the `OwnerDay` shape bumps `schema_version`. The cloud is deployed before the hubs.

### 9.2 Cloud migration (number assigned at merge)

```sql
CREATE TABLE owner_days (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, business_day_id TEXT NOT NULL,
  business_date TEXT NOT NULL, open_seq BIGINT NOT NULL, hub_epoch TEXT NOT NULL,
  schema_version INT NOT NULL, doc JSONB NOT NULL, doc_hash TEXT NOT NULL,
  built_seq BIGINT NOT NULL, as_of BIGINT NOT NULL, received_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, business_day_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE INDEX owner_days_date ON owner_days (tenant_id, branch_id, business_date);
CREATE TABLE branch_owner_sync (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, hub_epoch TEXT NOT NULL,
  last_push_at BIGINT NOT NULL, last_hub_time BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id), FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
```

- **Reads see only the current epoch:** `owner_days.hub_epoch = branch_owner_sync.hub_epoch`. Sessions from a lost history disappear from reads at once. Repaired sessions reappear as the hub re-pushes them.
- **Retention:** kept.
- **Storage:** about 20–60 KB of JSONB per branch per session.

### 9.3 Owner reads

All are `GET` with `tenantScope: 'jwt'`. `assertBranchAllowed` runs before any statement. Each has ≤ 3 statements, and each response is composed with the same `composeOwnerView` (R5).

| Route | Params | Returns |
|---|---|---|
| `/v1/admin/owner-view/branches` | — | Per allowed branch: open or newest session's KPIs vs baseline, `last_push_at`, `hub_last_seen_at`, E15/E16. The **league** when there is more than one branch. |
| `/v1/admin/owner-view/days` | `branch_id` | Newest 62 sessions |
| `/v1/admin/owner-view/home` | `branch_id`, `business_day_id?` | `.home` + E15/E16 |
| `/v1/admin/owner-view/sales` | `branch_id`, `from`, `to` | `.sales` |
| `/v1/admin/owner-view/leaks` | `branch_id`, `from`, `to` | `.leaks` |

The 400/404 rules are the same as on the hub.

### 9.4 Never leaves the hub (R8, R2-M-12)

None of these are read into a doc:
- **Buyer, fiscal and payment data:** `invoice_buyers`, `fiscal_credentials`, `payment_references`, `bill_texts`.
- **Order fields:**
  - `orders.phone_key`, `orders.phone`, `car_number`, `customer_name`, `order_note`;
  - `orders.table_key` and `bill_key` for parking (a normalised plate);
  - `order_lines.kitchen_note`.
- **Event payloads:**
  - `OrderPlaced.table_key` (parking), `OrderContactSet`;
  - `ItemVoided.note` / `disposition_note`, `LineComped.note`;
  - the `DiscountApplied` note text;
  - `WasteRecorded.note`, `InventoryEntryReversed.note`.
- **Alerts:** `AlertRaised.values.table_label` / `details.identifier`, `AlertClosed.note`, `SlipWarned.table_key`.
- **Labels that can hold a plate:** the X/Z `open_bills[].identifier` and `carried_over[].label`, and `audit_entries.reason` (the code comes from the payload instead).
- **Auth:** PINs and sessions.

**T24 fixture:** it includes each of these:
- a void note, a comp note and a waste note;
- a parking order with a plate (raw and normalised);
- a phone takeaway with a name and a phone;
- a buyer ID;
- a reopened parking bill whose alert carries the plate.

The test scans the gzip-decoded payload for every one of those strings.

---

## 10. Screens (B4)

**One shared feature.** `apps/client/src/features/owner-view/` exports `<OwnerView api={OwnerViewApi} />`. It has two adapters:
- `hubOwnerApi` → `/admin/queries/owner-*`;
- `cloudOwnerApi` → `/v1/admin/owner-view/*`.

**Hub page**
- `MODULE_PAGES` row:

  ```
  { name: 'ownerView', href: '/admin/owner/', icon: 'chart', key: 'admin.nav_owner_view', query: null, permission: 'view-reports' }
  ```

  The hub page icon map (`apps/hub/src/lib/page.ts`) has no `chart`, so 07 adds one: three bars, `<path d="M5 19V11M12 19V5M19 19v-6"/>`, in the same stroke style.
- `links.ownerView` is set by an `existsSync(ADMIN_OWNER_VIEW_DIST_DIR)` in `admin/routes.ts`, the same way the other pages are set (R2-N-3).
- `ADMIN_OWNER_VIEW_DIST_DIR = client/dist/admin-owner/` is served by `registerClientDist(app, { prefix: '/admin/owner/', dir: ADMIN_OWNER_VIEW_DIST_DIR, routeConfig: { group: 'admin-page' } })`.

**Owner app**
- One branch: login → **Dashboard**.
- Several branches: login → **All branches** (league) → tap a branch → Dashboard.
- The existing branch picker stays for the config pages (01a §8.1 handoff row).

**Tabs:** Home · Sales · Leakage. Kitchen and People come with 07k and are not shown until then.

**Home**
1. **Header:** branch, session picker (date, plus "Day 2" when a date has two sessions), "As of 22:31", sync state.
   - Hub: owner sync status.
   - Cloud: "Hub offline" and "Owner data stale" are separate badges.
2. **KPI strip:** Sales · Bills · Avg bill · Total leakage, each with a "vs usual <weekday>" delta, or "Not enough history yet". The Sales help line shows tax and service charge.
3. **Needs your eye:** cards with a severity bar, a plain title, Rs on the right, tap to drill. When empty: "All clear so far".
4. **Cumulative sales vs usual,** with one takeaway sentence.
5. **Splits:** by order type and by payment mode.

**Sales**
- Range chips: Today · Yesterday · 7 days · 28 days · custom.
- Per-hour bars (one session) or per-date bars (range), with the baseline.
- Order type; payment mode with counts.
- **Items table** (by order day, before tax) and its help text (§5.2).
- **Menu engineering 2×2:** one action line per quadrant.
- Categories.

**Leakage**
- **Headline:** total leakage in Rs.
- **One card per kind:** requester and approver side by side, reasons as bars, "Other" for unattributed.
- **Cash:** per shift, with a sign-off chip.
- **Payments to check:** to verify and not received.
- **Waste** and **sheet flags**.
- **Guest unhappiness.**
- Every row opens its evidence. "Open in Audit log" appears on the hub only.

**UX rules**
- **U1** Every number has a comparison or a context line.
- **U2** Every number drills to its evidence.
- **U3** Leaks are shown in Rs.
- **U4** Every chart gets one takeaway sentence.
- **U5** Show "—" and a reason, never a false 0.
- **U6** Never colour alone.
- **U7** Plain owner words.
- **U8** Freshness is always visible.

**Layout and refresh**
- Phone portrait first (360–430 px); two columns on tablet and desktop.
- en + ur, RTL.
- Kit parts only. The Pulse look comes in the single later restyle pass.
- Home re-reads every 60 s while visible (00 §8.7 CR rules); other tabs read when opened.

---

## 11. Tests

**Normal gate: behaviour only, no timing asserts (CLAUDE.md, 03a AD-32)**

| # | Test |
|---|---|
| T1 | Sales = Z `net_after_credits_minor`:<br>• closed session;<br>• open session = X, including an unrefunded return;<br>• two sessions on one date;<br>• a 30 h session.<br>Σ `by_q` + `by_q_over` = Sales. `by_mode` Σ net ties to `payments_by_mode` by name. |
| T2 | Item units / sales / cost = Food cost reads for the same `business_day_id`: deal, option charge, weighed line, void, comp, return. |
| T3 | Leak values = the report's (discount, comp, reopen, return = credits − reopens). Splits sum to the value minus `unattributed_minor`. One reopen and one return are each counted once in total leakage. |
| T4 | `reason_code`: a custom discount code, a reopen code and a waste reason all pass. A code with a space or a note fails. |
| T5 | Statement counts pinned: closed 12, open 22, scan ≤ 6, each read as in §7. |
| T6 | Merge: a 2-session fixture (one date) and a 2-date fixture give the expected value for every §5.0 rule, including names union and `sheet` nulls. |
| T7 | E1–E7 and E10–E16 fire at the threshold and not below it; ordering; 12-row cap. |
| T8 | Hub reads: 403 before any statement; 31-date cap → 400; unknown → 404; a read with a stale doc writes nothing and returns `as_of`. |
| T9 | Worker structure: yields between statements; one dirty rebuild and one backfill per tick; overrun skips. |
| T10 | Dirty scan: every §4.4 type marks the right session, including a shift event mapped through its shift, and an `InvoiceIssued` of a carried order marking the earlier session. A rebuild gets a new `built_seq`. |
| T11 | Whole-append statement pins are **unchanged** from main. |
| T12 | `doc_hash` is stable for unchanged content and ignores `as_of`. |
| T13 | 512 KB doc cap: evidence is trimmed oldest-first and the flag is set. |
| T14 | Push results: 400/413 batch → split down to single docs; one doc set aside, the other 6 stored. 404/5xx → offline, nothing changes. 401 → heartbeat only. 429 → waits. A 400 on `docs: []` → `rejected_envelope`. |
| T15 | A doc refused with `SCHEMA_UNSUPPORTED` → cloud `supported_versions` changes → cleared → stored. Also cleared when `hub_schema` changes. |
| T16 | Batch packing: the open session first, then by `open_seq`. Gzipped batch ≤ 512 KB, ≤ 7 docs. Heartbeat. |
| T17 | Ingest: wrong or revoked key → 401. `BRANCH_MISMATCH`, `EPOCH_MISMATCH`, `VALIDATION_FAILED` (including a hash mismatch) are rejected while the others store. **Positive test:** a gzip body whose decoded size is > 1 MiB is stored. **Gzip bomb:** status 413 and body `PAYLOAD_TOO_LARGE`, nothing stored. Compressed body > 1 MiB → 413 `PAYLOAD_TOO_LARGE` (never 500). Bad gzip → 400 `VALIDATION_FAILED`. |
| T18 | Store rule:<br>• a lower `built_seq` → `stale`;<br>• an equal hash → `unchanged`;<br>• **a cash-only rebuild of a closed session** (`PaymentVerified` two days later) → stored;<br>• an equal `built_seq` with a new hash → stored. |
| T18b | **Restore drill:** push, restore the hub database to an older backup, trade a while, push. The first `stale` → new epoch → everything is re-pushed. Cloud reads show only the new epoch; lost-history sessions are gone from reads. |
| T19 | Owner reads: `assertBranchAllowed` before any statement. |
| T20 | Same output on hub and cloud for the same docs and the same `now`. |
| T21 | E15 fires only on an open session, after 5 min without a push. E16 is separate. |
| T22 | League: several branches, one offline, one with no history. |
| T23 | Client: both adapters; Home / empty / not-enough-history / stale / offline / RTL; drill-down filters; session picker with "Day 2". |
| T24 | §9.4 privacy fixture: the scan finds no listed string. |

**`pnpm test:perf` (owner machine / pilot hardware only)**

| # | Test |
|---|---|
| P1 | 2,000-order session: open build total, plus 2′ (X) and read 5 (Food cost lines) separately. Command p99 for `SubmitOrder` and `DoneItem` with and without a build running. Recorded against the budget: open build ≤ 500 ms; each unsliceable read ≤ 150 ms; command p99 rise ≤ 20 ms. A miss goes to the owner (cadence 60 → 120 s needs an OQ-5 ruling). |

---

## 12. Build plan (batches of ~5 tasks, TDD)

1. Hub `0044`; `OwnerDaySchemaV1`; envelope + hash; `PAYLOAD_TOO_LARGE` in `errors.ts` + foundation §6.2.
2. `readOwnerInputs` (reads 1–14) + `foldOwnerDay` money / items / leaks / cash / waste / unhappy / live sections. Tests T1–T5, T12, T13, T24.
3. `mergeOwnerDays`, `composeOwnerView`, rules. Tests T6, T7.
4. Worker: first start, open build, dirty scan, rebuild, backfill. Tests T9, T10, T11.
5. Hub reads + admin page wiring (links, nav, dist). Test T8.
6. Push, results, epoch, clearing. Tests T14, T15, T16, T18b (hub half).
7. Cloud: migration, parser, error-handler mapping, ingest, store rule. Tests T17, T18, T18b (cloud half).
8. Cloud owner reads, league, E15/E16. Tests T19–T22.
9. Shared client + both adapters + Home + session picker. Test T23.
10. Sales and Leakage tabs, All branches, en/ur.
11. E2E on the QA kit: internet-cut catch-up drill, restore drill, owner walkthrough on a phone. P1 on the pilot mini PC.

---

## 13. [VERIFY] (resolved before run 3)

| Item | Answer |
|---|---|
| Unpaid handover amount | `amount_minor` = `due_minor` (§5.3) |
| `chart` icon | Not in the kit; 07 adds it (§10) |
| *k*ₓ | 9 (X), so the open total is 22 (§3.1) |

None open.

## 14. Handoff rows (to add to docs/specs/README.md on merge)

| To | Row |
|---|---|
| 06 | The restore flow mints a new `owner_sync_state.hub_epoch`. 06 may later build `owner_days` in the cloud by calling `foldOwnerDay` on synced inputs, or keep the push. |
| 01a §8.1 | Owner app landing: one branch → Dashboard; several → All branches → Dashboard. The branch picker stays for config pages. |
| 07d | Failed-PIN and notice-seen lists (05 R-1 → 07); push of the E-rules. |
| 07k | §15 list. |
| Foundation §6.2 | `PAYLOAD_TOO_LARGE` (413, `{ limit_bytes }`), defined by 07 §9.1. |

---

## 15. 07k — Kitchen and People (separate spec; findings carried to it)

07k adds the Kitchen and People tabs and E8/E9, on the same `OwnerDay` (as a `schema_version` 2 `sums.kitchen` / `sums.people`, so the push and merge rules here are unchanged). It must resolve these, found against `main` @ `a5a2334`:

| From | Item |
|---|---|
| Run 1 M-2, run 2 R2-M-4, [VERIFY] 3 | Promise P = `readyAtAccept` (move to `@pos/domain`); `OrderHeld` → null; `HeldOrderSent.promise_ms` → it; without it → "no promise". `roundPromise` is not pure. |
| R2-M-5 | Ready set per (order, point) = the latest `ReadyToServe.order_item_ids`. An Undo re-raises a `ReadyToServe`; `ReadyToServeUndone` only when nothing is left. |
| R2-M-6, run 1 m-4 | Cook time = engine `lineCookTimes(item, station.type, from_stock).cook_ms`. No prep buffer. |
| R2-M-7, run 1 M-10 | Exclusions: counter, `single_tap`, `auto_done`, from-stock, zone, refunded. Station config is a fold input. |
| R2-M-1 | Carried orders: fold by subject (the session's order streams), plus a prelude of `HubStarted` and open staff sessions. |
| R2-M-2 | Approvals from `RequestAnswered` / `RequestWithdrawn` (`answerer_staff_id`); times from `recorded_at`. |
| R2-M-3, R2-N-4 | Select `actor_id`; follow the orders projection's skip rules. |
| [VERIFY] 1, R2-m-8 | Covers = Σ `TableOpened.party_size`, with no merge rule. |
| R2-m-9 | `SlipWarned` has no station; count per hour. |
| R2-m-10 | `TableCleaned` / `BillRequested` for turn time and bill wait. |
| R2-m-15 | `is_food` = `station_id !== null && line_kind !== 'deal' && served_from_zone_id === null && !is_ready_item`. |
| R2-N-2, R2-N-5 | Served time = `min(served_at ?? recorded_at, recorded_at)`, first serve kept. Session kinds `staff`/`admin`. |
| Run 1 m-17, m-18 | Service time per round. Takeaway on-time per token. |
| [VERIFY] 2 | Read events by stream (`events_stream` / `events_branch_stream`); no `events_type` index exists. |

---

## 16. Run 2 resolution

| Finding | Resolution | § |
|---|---|---|
| R2-B-1 | Own content type + buffer parser + `maxOutputLength`; `PAYLOAD_TOO_LARGE` new code; Fastify 413 mapped; hub splits any 4xx except 401/403/404/429 | §8.3, §9.1, T17 |
| R2-B-2 | `built_seq` at build start; store on a changed hash | §4.1, §9.1, T18 |
| R2-M-1 – M-7 | Moved to 07k (owner split); carried in §15 | §15 |
| R2-M-8 | Code pattern + names map | §4.2, T4 |
| R2-M-9 | Computed reconciliation replaced by a fixed explanation | §5.2 |
| R2-M-10 | Full dirty-scan table; card rows dropped | §4.4, T10 |
| R2-M-11 | Read 4 (`bill_payments`) | §3.1, §5.1, T1 |
| R2-M-12 | §9.4 completed; templates name their sources; `car_type` from `orders` | §4.3, §9.4, T24 |
| R2-M-13 | Reads never build; unsliceable statements named; timing moved to `test:perf` | §7, §3.1, §11 |
| R2-M-14 | New epoch on the first `stale`; reads see only the current epoch | §8.4, §9.1, §9.2, T18b |
| R2-m-1 | Read 1 on the `hub` stream | §2, §3.1 |
| R2-m-2 | Fixed list; X `openBills` reused; Food cost read 3 included | §3.1 |
| R2-m-3 | `unrefunded` filter + help text | §5.1, T1 |
| R2-m-4 | return = credits − reopens | §5.3, T3 |
| R2-m-5 | Worker inserts the state row | §4.1, §8.1 |
| R2-m-6 | `hub_schema` | §4.1, §8.3 |
| R2-m-7 | Full merge table | §5.0 |
| R2-m-8 – m-10, m-15 | 07k | §15 |
| R2-m-11 | Self-contained spec | header |
| R2-m-12 | 404 / other 4xx / empty-batch rows | §8.3 |
| R2-m-13 | Baseline per date | §5.1 |
| R2-m-14 | `as_of` in the envelope, out of the hash | §4.2 |
| R2-N-1 | `invoices_day` filter | §3.1 |
| R2-N-2, N-4, N-5 | 07k | §15 |
| R2-N-3 | `links.ownerView`, icon | §10 |
| R2-N-6 | `open_seq` column + ordering | §4.1, §8.2 |
| Run 1 PARTLY items | B-1 (a) → 07k; (b) reads take `business_day_id`; (c) cards dropped. B-2: help text replaces the reconciliation. B-3, B-4, M-6, M-7, M-8, M-11: see the rows above. M-2, M-4, M-5 (fold), M-10, m-1, m-13, m-14: 07k or removed with the fold. | — |

# 08c — Sale cost, comp / void food outcome, theoretical usage — Part C of module 08 (v0.6 DRAFT)

**v0.6 — DRAFT (2026-12-08), targeted check of 08 v1.4 fixed (`docs/reviews/08_v1.4_targeted_check.md`: M-1 – M-3, m-1, m-2, m-6, m-10, n-1 – n-3 for this part); for a spot check of those rows.** v0.5 was: **DRAFT (2026-12-08), hostile run 4 fixed (`docs/reviews/08c_v1.0_hostile_run4.md`), with the 08d recheck items that touch 08c (`docs/reviews/08d_v1.0_hostile_recheck.md` M-3, m-9, m-10) and the owner's answers of 2026-12-08 (Q-2 – Q-6, meal people). v1.0 (approved 2026-12-08 02:51, folded into 08 v1.3) was applied to spec versions that `module-02b-tk` had already used (run 4 B-1); those applications are withdrawn and this draft is re-based on `module-02b-tk` @ `c23902199` (02b v1.0.46, 05 v1.0.71, 01a v2.15, 01b v1.17, 00 v1.15, Foundation v1.18, 08 v1.3). v0.1 – v0.4 are kept as history.

**What changed in v0.6:** the Meal people migration uses the cloud's real types and adds `'meal_person'` to the `config_audit` entity CHECK (M-1); a remake's linked child is costed at the child line's own quantity (M-2); a weight correction re-costs only while the line's **placing day** is still open — Q-B exactly as ruled (M-3); remake chains walk to the first original (m-1); Meal people statement counts with the meter (m-2); the 7-day wording is gone (m-6).

**What changed in v0.5** (full list in §12.7):
- **Base:** every version, cite and migration number re-taken on `module-02b-tk` @ `c23902199` (B-1, m-9). §4.5 rows are applied at approval on the next free numbers **at that moment**, with markers in the body, not only in the changelog (M-5).
- **Remakes (owner Q-3):** a kitchen remake is costed **from the returned line**: its weight, options and station-less linked children (M-1, M-2).
- **Weight corrected after costing (owner Q-2):** the line is re-costed at the next costing point of its order, in its own `OrderCosted` with the new trigger `'weight_change'` (M-3).
- **Coverage made visible (owner Q-4):** strict rule kept; the day detail lists the top uncovered sales with a reason (M-6).
- **Who ate (owner Q-5, and "keep room for WhatsApp"):** an **owner meal must name a person** from a new owner-managed **Meal people** list (name + phone, phone only in the cloud); a staff meal may name any staff member, with or without a PIN. `LineComped` carries `consumed_by` + `consumed_by_kind`.
- **Nothing cut (owner Q-6):** `consumed_by`, the picker and every report list stay.
- **Smaller fixes:** memo key (M-4), deal rows in the report (M-7), 08b `partial_items` (08d recheck M-3), option quantities in the frozen event (m-7), DoD formula (m-8), m-1 – m-6, m-10.

**What changed in v0.4:** T-1 the memo is keyed by the config object and warmed with the new config; read 1 binds both ends of its range; `OrderCosted` lines gain `units` and `sale_unit` is the enum; a line with no placing day is skipped, not its order; the C19 perf row measures each read and the in-memory step, and explodes once per distinct recipe key; `CloseDailySheet` is off-peak; §9 paths and the release bump fixed.

**What changed in v0.3** (run 2, `docs/reviews/08c_v0.2_hostile_run2.md`; full list in §12.7):
- **N-1** C2a rethrows an error that ended the transaction, and validates its drafts inside the try.
- **N-2 / N-4 / n-5** a new 02b column **`order_lines.added_seq`** (filled by the existing `INSERT`, no new statement on the order path): one `ItemAdded` per line (the copy `order_lines` keeps), one placing-day rule, and the day's lines become an index range — no event-store scan for them.
- **N-3** revenue reads each bill once (`DISTINCT bill_id`).
- **n-4** `OrderCosted` lines gain `sale_unit`, `parent_order_item_id`, `return_of`, and a deal header's cost is marked "never summed with its parts".
- Minors n-1 – n-13.

**What changed from v0.1 to v0.2:**
- **Owner answers 2026-12-08 ("all rec"):** OQ-1 – OQ-12 as recommended; review questions Q-A (FC % by the placing day), Q-B (a weight entered after the day close is ignored), Q-C (a costing failure never refuses a close), Q-D (the field is `comp_category`); m-8 (`item_id` / `deal_id` on every `OrderCosted` line).
- **Review fixes:** B-1, B-2, M-1 – M-11, m-1 – m-17.
- **Pilot cuts:** `sale_line_revenue` table and its folds; row A-2; "for {name}" on the approval card (no 01d change); the 31-day range report; `unit_cost_minor` and per-line `cost_basis`.

This is the **08c part of module 08**. It is in its own file only so it can be reviewed alone. **At approval it is folded into `08_Inventory_Costing_Spec` as Part C of that file's next version (v1.3)** (owner OQ-1 of 08: one file for 08a–08d).

**Inputs:**
- `docs/stories/08-g0.md` §3.8 – §3.11 and D12
- README **R39**: (a) the pilot = 08a–08d; (d) the owner rulings
- 08 v1.2: Part A §4.3 row "08c" and I12; Part B B10, B11, B15 and §4.2 / §4.3; Part D S12 and R-c, verbatim
- `docs/reviews/08c_v0.1_hostile_run1.md`, `08c_v0.2_hostile_run2.md`, `08c_v0.3_targeted_check.md`, `08c_v1.0_hostile_run4.md`; `08d_v1.0_hostile_recheck.md`

The cross-slice contract with 08d (`theoreticalUsage`, R-c) is fixed and is not reopened here. Only its statement count changes (row P-3).

**Naming:**
- 08c's decision rows are **C1 …**.
- The owner's gap-analysis rulings in R39 (d) are cited as **R39-C5, R39-C6, R39-C10, R39-C11**.
- 08d's rows are cited as **S1 …**, 08b's as **B1 …**, 08a's as **I1 …**.
- Review findings are cited as **B-n / M-n / m-n** with their run (run 1, run 2, run 3 = targeted check, run 4); the 08d recheck as **08d-rc M-n / m-n**.

---

## §1. Header

| Field | Value |
|---|---|
| Module | 08c — sale cost and food outcome. On the branch hub, every sale line gets a frozen **plate cost** (`OrderCosted`) when its bill closes. Lines not costed by the day close are costed there. Every comp carries a **comp category**; an owner meal names **who ate it** from the owner's **Meal people** list, and a staff meal may name the staff member. Void waste is read from `ItemVoided.disposition`. **`theoreticalUsage`** for 08d's sheet. A hub admin **Food cost** page (day list + day detail) |
| Version | **v0.6 — DRAFT** |
| Depends on | See the list below the table. |
| Inherits | **Shared Standards from Foundation v1.18 §6**, unchanged. Carried conventions: 08d C1 – C9 (envelope, money in integer minor units, BigInt inside calculations, `divRound`, one writer, `command_id` idempotency) |
| Changes other specs | 05 (Q-1 bill-close hook, Q-2 counts); 02b (O-1 comp category and `consumed_by`, O-2 client, O-3 `order_lines.added_seq` + indexes); 01a (A-0 chips default, A-1 chip categories, A-2 `meal_people` snapshot key, A-3 day-close count); 01b (B-1 settings wire); 00 (H-1 admin page and `view-reports`); Foundation §6.2 (F-1, one code appended, no bump, R34); module 08 file (P-1 – P-5, P-5 = Part B `partial_items`); README (R-1). Full list in §4.5 |
| Tier | T2 Production |
| Milestone | A (pilot), by R39 (a). 08d-2 (`CloseDailySheet`) ships after this part |
| Size | **1 new event** (`OrderCosted` v1). **1 event widened additively** (`LineComped` +3 optional fields). **0 new hub commands**; **1 command widened** (`CompLine` + optional `consumed_by` / `consumed_by_kind`). **2 hooks** (05 bill-close appender, 01a day-close appender). **2 hub admin queries**. **1 domain export** (`theoreticalUsage`). **1 hub table** + 1 hub column on 02b's `order_lines` (O-3). **Cloud:** 1 migration (chips default, `comp_reason_chip_kinds`, table `meal_people`), **3 owner endpoints** (Meal people list / add / edit). **2 error codes**. **11 build tasks, 39 tests** |

**Depends on:**
- **Foundation v1.18** (envelope, `order` stream, §6, §6.2 `VALIDATION_FAILED { issues[] }`).
- **00 v1.15** (projection registry M48, hub admin pages, M89 admin sign-in `permissions`, `/admin/queries/:resource`, `ctx.directory`).
- **01a v2.15** (business day S33 / S55; `CloseBusinessDay` appender list; `branch_engine_settings.comp_reason_chips`, v2.4.4 default; config holder `currentConfigEntry()`).
- **01b v1.17** (§6.10 settings wire, `view-reports`; B8 single owner for owner-app writes; no-PIN staff).
- **02b v1.0.46**:
  - `order_lines` ledger §3.4, `option_refs_json` (hub `0029`), `return_of`, `part_of`;
  - `ItemAdded` v1, `ItemReturned` v1 (remake only), `OrderLinesAdded`;
  - `LineComped`, `LineCompRemoved`, `CompLine` §3.9;
  - `OrdersBilled` / `OrdersUnbilled`, `orders.day_closed_at` and the day-close order rule §3.3.
- **04 v1.0.9** (`ItemVoided.disposition` V3, V4, V6; read only).
- **05 v1.0.71**:
  - `CloseSplit` §6.12, `bill_orders`;
  - `ReopenBill` §3.10 / §6.13;
  - `BillClosedEmpty`;
  - `ReturnFromInvoice` / `ItemsReturned` (DB-12), `bill_returns` / `bill_return_lines`;
  - `InvoiceIssued` / `InvoiceCredited` and `invoices.doc_json` (both series store `lines` verbatim);
  - day close §3.13 / §6.25; carried orders.
- **08 v1.3** (Parts A, B, D; this part replaces its Part C):
  - Part A: I7, I12, `effectiveMenuPrice`;
  - Part B: `buildCostInputs`, `plateCost`, `dealCost`, `explodeUsage`, the snapshot `inventory` key B15;
  - Part D: R-c / S12, the contract this part implements.

### Stories covered

| Source | Item | How |
|---|---|---|
| 08-g0 §3.8 / R39-C6 | Sale cost snapshot when the bill closes (`SaleCompleted` → `OrderCosted`) | C1 – C6, §6.1 |
| R39-C6 | Day-close appender costs every line not costed by the close (fully voided, left open, carried, failed at the bill close) | C3, §6.2 |
| R39-C5 | Comps keep the owner's chips, plus one fixed category per chip in config, plus an optional `consumed_by` on `LineComped` | C9 – C11, §6.3 |
| R39-C10 | Void waste comes from `ItemVoided.disposition`; no `WasteRecorded { void_after_prep }` | C13 |
| R39-C11 | Only stock-tracked food can be "reused" (`moved`) | C13 (04 V3 already enforces it, `stock_not_tracked`) |
| 08-g0 D12, owner O-4 | Comps and staff meals are usage, never theft; `remake_quality` = the original and the remake are both consumed | C12, C14 |
| 08 v1.2 S12 / R-c | `theoreticalUsage` exactly as R-c, including attribution, coverage by revenue and `sold_after_count` | C12 – C17, §6.4 |
| R39 (b) / owner | A food cost report on the hub admin: FC % on the ex-tax line base, by the bill's `prices_include_tax` | C18, §6.5, §6.6 |
| 08d OQ-10 | The pilot counts PAYE-COOKED only; plates drawn from cooked stock explode through the prepared item's batch recipe | C16 |

### In scope

**Hub:**
- `OrderCosted` written by two hooks:
  - 05's new bill-close appender, at the last split close;
  - 01a's day-close appender list.
- One projection, one table: `sale_line_costs`, from `OrderCosted`.
- `theoreticalUsage`.
- Two hub admin queries and the **Food cost** admin page.
- `CompLine` gains an optional `consumed_by`.
- `LineComped` gains `comp_category` and `consumed_by`.

**Cloud:**
- One migration: the 01a v2.4.4 chips default (drop "Other", never written so far), then the new column `comp_reason_chip_kinds` with its default, backfill and CHECK, and the release bump.
- The settings wire and the optional snapshot `engine_settings` key.

**Client:**
- Owner app: the chips editor gets a category per chip.
- Staff comp dialog: an optional "Who ate?" picker for a staff or owner meal.
- Hub admin: a **Food cost** page.

### Out of scope

- **MWA ("today's cost") as a cost basis.** The pilot costs at **menu cost** only (Part A row "08c", I12 label "Menu cost"). `todaysCost` stays 08d's (C7).
- **POST** (R39, owner): deal cost range; suggested price; restatement / re-costing of past sales; per-staff meal limits.
- **06 sync and cloud reports.** Hub-side only; `OrderCosted` stays on the hub until 06 exists.
- **Re-costing a line at the config of its `ItemAdded`.** Costing uses the config applied at the costing point (R39-C6, C5).
- **A range report** (31 days, comp by category across days). The pilot has a day list and a day detail; ranges go to 07 (run 1 YAGNI 4).
- **"For {name}" on the approval card.** The name shows only in the Food cost report (run 1 M-5, YAGNI 3).

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| The envelope and the `order` stream (id = `order_id`). `stream_type` is a Zod enum with **no DB CHECK**. No new stream type is needed | F §4.1 |
| The engine replays only its own `(stream_type, event_type)` lists. `OrderCosted` is in none of them | F §5.8; 03a |
| Hub projections register with the 00 registry. The registry advances every projection's checkpoint once **per append call** (00 M48, `projections/registry.ts:53–55`). Folds run in the writer transaction | 00 M48 |
| No `SaleCompleted` event. A sale is: `OrderPlaced` / `OrderLinesAdded` + one `ItemAdded` v1 per line, then `LineWeightSet`, `LineComped` / `LineCompRemoved`, `ItemVoided` (+ `ItemMovedToStock`) and `ItemRemoved`. Billing: `InvoiceIssued` per split close, then `OrdersBilled` at the **last** split close only (`close-split.ts:460`), when `bill_orders` is written. Reopen: `InvoiceCredited` (full) + `OrdersUnbilled`. Return after close: `InvoiceCredited` (part) + `ItemsReturned` | 02b §6.19; 05 §6.12, §3.10, DB-12 |
| **Kitchen remakes are built from the first `ItemAdded` of the served line** (`orders/commands/return-to-kitchen.ts:217`): for a weighed item its `quantity` is null (`build-submit.ts:223`), a return line can never be weighed (`set-line-weight.ts:54–55`), station-less linked option children are copied in as **plain options** (`returnOptions`, `return-to-kitchen.ts:100–113`), and a deal part's remake is written as `line_kind: 'item'`, `deal_id: null` (`:220–224`). 08c therefore costs a remake from the returned line (C6) | 02b §3.8a; run 4 M-1, M-2 |
| **Weights can change after a costing:** `SetLineWeight` refuses only a billed order (`set-line-weight.ts:50`, `:57`); a reopen sets `billed_at = NULL` (`projection.ts:182`), and a carried order is costed at the day close while unbilled | 02b §3.6; run 4 M-3 |
| **`StaffDirectory`** holds PIN staff and no-PIN staff (`noPinStaff()`, `auth/staff-directory.ts:391`); it has no deactivated staff (`staff_names` has) | 00; run 4 m-3 |
| **The hub snapshot schema strips unknown keys** (`packages/events/src/config.ts:309`, `:339–344`): a new snapshot key must be declared on the hub, loosely, so a newer cloud never fails an apply | 01a; run 4 m-1 |
| **08b's explosion drops a line whose item has no yield** (or a unit it cannot resolve) and only marks the line `partial` (`costing.ts:367–374`, `:688–693`): the stock item that lost usage is not named | 08 Part B; 08d-rc M-3 |
| **Kitchen returns (02b O20, §3.8a):** `ReturnToKitchen` adds a new line whose `ItemAdded.return_of` is the returned line's id (a **string**; `order_lines.return_of` holds the same id). The mode is on `OrderLinesAdded.lines[].return_of = { order_item_id, mode }` and, **for a remake only**, on `ItemReturned { order_item_id, mode: 'remake', replacement_order_item_id }`. A fix writes no `ItemReturned`. Return lines carry no money | 02b §3.8a; `ItemAdded.v1.ts:56`, `ItemReturned.v1.ts:4–8` |
| **Line options:** `order_lines.options_json` is `[{ name, quantity }]` (display). The option ids are in **`order_lines.option_refs_json`** `[{ option_id, quantity }]` (hub `0029`, `projection.ts:315`) | 02b v1.0.7 B3-2; 02b-TK |
| **One line, one `ItemAdded`:** a repeated `ItemAdded` of a known `order_item_id` changes nothing (`orders/projection.ts:291`, `ON CONFLICT DO NOTHING`, 03a AD-8): the first copy stays, and a line refused by the engine may have a second `ItemAdded` under another order (`engine-host/kinds.ts:41–46`). 08c uses the copy `order_lines` keeps (the first by seq, under its payload `order_id`), through `order_lines.added_seq` (row O-3), never by scanning `ItemAdded`. (The engine's own-order rule can differ only for an id reused after its order left the engine state, `apply-event.ts:237–240`: a pre-existing 02b behaviour with device-minted ULIDs, practically unreachable.) | 02b; 03a AD-8 |
| The event store's indexes have no `event_type`: `events_stream (stream_type, stream_id, seq)`, `events_branch_stream (branch_id, stream_type, seq)`. A filter on `event_type` fetches every row of the range | hub `0001`, `0007` |
| The 02b ledger: units per line (§3.4: `quantity` for piece lines; 1 for g / ml lines; deal qty for deal lines; part rules for deal parts). `live_units = units − removed − voided`. A void or remove takes **uncomped** units first | 02b §3.4 |
| The business day is an action. `business_date` is only a label: two days may share a date (01a test 143; 05 R-85). A day's identity is its `BusinessDayOpened.event_id`. `orders` has **no** `business_day_id` column. `orders.day_closed_at` is set at `BusinessDayClosed` on every order that is cancelled, billed or finished; a **carried** order keeps it null | 01a S33, S55; 02b §3.3 (`projection.ts:441–457`) |
| `CloseBusinessDay` appends `[...appenderDrafts, ...withStockEffects([BusinessDayClosed])]` in one transaction. Appenders run in registration order; 05's is registered at `billing/index.ts:185` | 01a §6.18b; `close-business-day.ts:43–55` (list), `:101–121` (append) |
| Void dispositions are a fact on `ItemVoided` (04 V3, V6). `moved` = `ItemMovedToStock` then `ItemVoided`, only for stock-tracked food (R39-C11) | 04 V3, V4 |
| Costing is pure and never throws (`costing.ts` try/catch). A version id missing from the snapshot → that line is `partial` and explodes to nothing. Bad snapshot elements are dropped and counted | 08 v1.2 B10, B11, B15, §4.2, T-3 |
| The config holder already exposes the applied hash: `currentConfigEntry()` → `{ config, snapshotHash, configVersion, … }` | `sync/branch-config-holder.ts:4–10, 22` |
| Invoices: `invoices.doc_json` keeps `lines` of **both** series verbatim (`order_item_id`, `base_minor`, `discount_minor`, `taxes[].tax_minor`, …), with `prices_include_tax` as a column; `invoices.business_date` is the open day at issue (the Z key) | 05 §5; `billing/projections/billing.ts:404–407`, `0023_billing.sql:81–103`, `invoice-parts.ts` |
| Money is integer minor units, rounded **once** per figure (`roundMinor` / `divRound`). Fractions are BigInt `{ num, den }` | F §4.1 D47; 08b B-rules |
| `COMP_KIND` already names the alert kind `'comp'` (`orders/line-change.ts:63`, `orders/comp-kind.ts`), and `lineShares` names 02b's money shares (`orders/ledger.ts:69`). 08c uses neither name | run 1 m-1 |

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Reason | Overrides / changes |
|---|---|---|---|
| C1 | **`OrderCosted` v1 is the one cost fact per sale line; its shape is frozen here (owner OQ-1 (a), 2026-12-08).** Stream `order`, id = `order_id`, one event per order that has lines to cost at that point. Each line carries: `order_item_id`, `line_kind`, `parent_order_item_id`, `item_id`, `deal_id`, `sale_unit`, `units`, `return_of`, `business_day_id` (the placing day), `added_seq` (its `ItemAdded` seq), `quantity` (in `sale_unit`; `null` when no weight was known), `recipe_version_ids` (item, plain options **with the quantity costed**, and a remake's station-less linked children; run 4 m-7, M-2), `line_cost_minor`, `cost_status`. **A `deal` line's `line_cost_minor` is `dealCost` over its parts: informational, never summed with the parts** (readers sum non-deal lines only). The event carries `trigger` (`bill_close` / `day_close` / **`weight_change`**, C4a), `bill_id`, `cost_basis: 'menu'`, `config_version` and `snapshot_hash`. Shape in §6.7 | The event cannot be migrated cheaply once written. `item_id` / `deal_id` / `sale_unit` / `parent_order_item_id` / `return_of` let 07 and the cloud (after 06) say what was costed, in which unit, under which deal unit and whether it was a remake, without joining `ItemAdded` / `ItemReturned` (run 1 m-8, run 2 n-4). Every `OrderCosted` line with `return_of` is a remake (fix lines are never costed, C14). `business_day_id` / `added_seq` are the line's day facts for 06 and 07; hub reads re-derive them from the event store (§6.4) | R39-C6 + run 1 m-6 – m-8, run 2 n-4 |
| C2 | **The bill-close hook point is the last split close.** 05 gains a bill-close appender list (`registerBillCloseAppender`, the `registerDayCloseAppender` pattern). `CloseSplit` calls the list **only where it appends `OrdersBilled`** (`lastOpen`, `close-split.ts:460`): in the same transaction, after `OrdersBilled` and `BillClosed`. Input `{ bill_id, order_ids }`. An earlier split close costs nothing. `BillClosedEmpty` calls no appender; the day close costs those orders (C3) | `OrdersBilled` is the one moment every line of the bill is final | 05 §6.12 (row Q-1) |
| C2a | **A costing failure never refuses a close (owner Q-C, 2026-12-08).** Both appenders wrap their whole body, **including the validation of their own drafts**: each `OrderCosted` payload is built with `OrderCostedPayload.safeParse` inside the try, and an order whose payload does not parse is dropped and logged. Any error → log `sale_cost.failed { trigger, bill_id, code }` at error, return `[]` (or the orders that did parse). **Exception (run 2 N-1):** when the error has ended the transaction (`!ctx.tx.db.inTransaction`, e.g. `SQLITE_FULL`, `SQLITE_IOERR`, `SQLITE_NOMEM`), the appender **rethrows**: the close then fails cleanly and nothing is half-committed in autocommit. The appenders only **read** before they return, and the `sale_cost` fold cannot throw on a payload the schema accepted (`INSERT OR IGNORE` covers the key and the CHECKs; the `weight_change` upsert writes only schema-valid values, so its CHECKs hold), so in every other case the closing transaction is intact. The lines stay uncosted: a bill-close failure is retried by the day close (C3); a day-close failure leaves them uncosted for good, and coverage shows them as uncovered (C17) | A costing bug must not stop a payment at the counter or the Z at night (run 1 M-2); a disk error must not create a second invoice on retry (run 2 N-1) | — |
| C3 | **The day-close appender** (01a list, registered after 05's) costs **every line of every order with `day_closed_at IS NULL` that has no cost row** — this day's orders (billed, cancelled, open), carried orders still open, and orders of a cross-day reopen (`projection.ts:182` clears `day_closed_at`). The orders fold that sets `day_closed_at` runs in the `BusinessDayClosed` fold, after the appenders, so all of them are still null when 08c reads. This covers: orders fully voided or cancelled, orders left open, carried orders, unpaid hand-overs (05 QM-3), and lines whose bill-close costing failed (C2a). Each line gets its own placing day (C17), so a D line of a carried order that D's close missed is costed under D. Its drafts land before `BusinessDayClosed` | R39-C6. Starts from the small set of open orders, not from the day's events (run 1 M-9) | 01a §6.18b (row A-3) |
| C4 | **Costed once per line (owner OQ-2 (a)).** A line with a `sale_line_costs` row is never in a later `bill_close` / `day_close` `OrderCosted` (only C4a re-costs it). A reopen → re-close writes `OrderCosted` only for lines added after the first costing, and nothing when there are none. A carried order's lines costed at D's close are not costed again when it is billed on D+1; lines added on D+1 are costed at that bill's close, under D+1. The projection uses `INSERT OR IGNORE` (first wins) for `bill_close` / `day_close`. **One exception: C4a** | A line's cost is a fact of one moment. Usage and revenue are read live (C12, C18), so a later void, comp or return is still counted | — |
| C4a | **A weight corrected after the line was costed is re-costed (owner Q-2 (a), 2026-12-08; run 4 M-3).** At each costing point that still holds the order (its bill's last split close; a day close while `day_closed_at IS NULL`), read 1 also takes the order's weighed lines (`sale_unit` g / ml, not a remake) whose live `order_lines.quantity` **differs from** the cost row's `quantity` (null included: a line costed with no weight and weighed later) **and whose placing day is the current open day**: the line's placing `BusinessDayOpened` is the newest open in the opens CTE **and** the engine state's `business_day.closed_at === null` (`ctx.state`, in memory; spot check N-1). Between D's Z and D+1's open, D's open is still the newest but D is closed, so nothing is re-costed — `ReopenBill`, `SetLineWeight` and `CloseSplit` are all possible in that gap (`reopen-bill.ts:167–168`, `set-line-weight.ts:47–57`, `close-split.ts:250`). 0 statements. They are re-costed from the live quantity at the config applied now, in **their own `OrderCosted` per order with `trigger: 'weight_change'`**; the fold **replaces** the row for that trigger only (`ON CONFLICT (order_item_id) DO UPDATE`). **Q-B stands as ruled:** once the line's placing day is closed, a later weight is ignored — also after a cross-day reopen, which clears `day_closed_at` (`projection.ts:182`) but does not reopen the business day; so a closed (and sheeted) day's cost and usage never move (targeted check M-3). In practice C4a covers a same-day reopen and a same-day weight fix. 0 extra statements: it is the same read 1 with one more `OR` | The invoice bills the corrected weight, so cost and usage must follow it; a refused correction (`409`) would stop a cashier fixing a real mistake | 02b unchanged |
| C5 | **Recipe version and prices come from the config applied at the costing point** (bill close or day close), not from the config at `ItemAdded` time (R39-C6, owner OQ-9 (a)). A menu or recipe republished between ordering and paying moves that order to the new version. Note for FC % readers: 05 v1.0.57 P1 **prices** a bill at the config applied before its first `OrderPlaced` (`billing/pricing.ts:3`), so price and cost of one bill can come from two configs around a republish (run 1 m-13). Costing at the placing config is cheap later (§12.4) | R39-C6 (owner, accepted) | — |
| C6 | **What a line costs.** | | 08b B10, N-5, t-3 |
| | — `item` and `option_child` lines: `plateCost(inputs, { kind: 'item', item_id, quantity, sale_unit, options }, branch_id, now)`. `options` are the line's plain options from **`option_refs_json`** (`option_id`, quantity) (run 1 M-1). A linked option is its own `option_child` line with its own item recipe (B2). `recipe_version_ids.options[]` records each option's `quantity` (run 4 m-7). | | |
| | — `deal_part` lines: `plateCost` of that part line, with `deal_qty` = the parent deal line's quantity. | | |
| | — `deal` lines: `dealCost` over the deal's part results (so parts are costed **before** their deal), with recipe ids `{ item: null, options: [] }`. | | |
| | — A **fix** return line is not costed (C14). A **remake** line is costed **from the returned line** (owner Q-3 (a); run 4 M-1, M-2): the returned line's `item_id`, `sale_unit`, `quantity` (its weight), `option_refs_json` and `deal_qty`, **plus** each live station-less `option_child` of the returned line costed as its own item line at **the child line's own `order_lines.quantity`** (= option qty × parent qty for a piece parent, `build-submit.ts:240–241`; **not** `option_quantity`, which is per parent unit) and summed into the remake's one cost; `recipe_version_ids.linked[]` lists them with that quantity (targeted check M-2). For a deal part, the returned line's **parent deal line's** quantity is `deal_qty`. **Remake chains:** a served remake can be returned again (`return-to-kitchen.ts:123–135`), so read 1 walks `return_of` with a bounded `WITH RECURSIVE` inside the order (depth ≤ 5, still one statement) to the **first non-return line** and its parent deal line, and costs from there (targeted check m-1). The remake's own `order_item_id`, `units`, `return_of` and money (0) are kept. | | |
| | — `line_cost_minor = roundMinor(value)`, once. `cost_status` is `plateCost`'s / `dealCost`'s status. | | |
| | — A weighed line whose `quantity` is null at its costing point (voided before weighing; or live and unweighed in a carried order at the day close) has `line_cost_minor = null`, `cost_status = 'partial'`, recipe ids still recorded. If it is weighed later while its placing day is still open, C4a re-costs it at the next costing point; once its placing day is closed, a later weight is ignored (Q-B). The close refuses a bill while a **live, non-return** weighed line is unweighed (`close-split.ts:323`); a remake takes the original's weight (above), so a null quantity here is only a voided line or a carried order. **No recipe beats no quantity:** on a hub without inventory such a line is `no_recipe`, cost 0 (C8; run 4 m-4) | | run 1 M-7, run 4 M-1 |
| C7 | **Cost basis = menu cost.** `cost_basis` is `'menu'` on every v1 event (I12 label "Menu cost"). 08d's `todaysCost` (MWA) is not used. Another basis is a new event version (§12.4) | Part A row "08c". One basis keeps FC % comparable day to day | — |
| C8 | **`CostInputs` are memoised per applied config** (one memo for module 08, `apps/hub/src/inventory/inputs.ts`, shared with 08d, 08d Dp-22). One `buildCostInputs` per applied snapshot, keyed by the **config object** (`WeakMap<BranchConfig, CostInputs>`; no 01a change). The `onBranchConfigApplied` hook gets the new config as `next` — the same object the poller swaps in (`config-poller.ts:253`) — and only registers `tx.onCommit(() => { try { warm(next) } catch (e) { log } })`. It does not read `currentConfigEntry()`, because the poller's own swap is registered **after** the hooks and runs after 08c's callback (`config-poller.ts:261–262`; run 3 T-1). A close looks up `currentConfigEntry()?.config` in the map. `snapshotHash` is only logged. The hook runs before COMMIT (`branch-config-holder.ts:30–31`), so warming only in `onCommit`, inside a try, means a `buildCostInputs` bug can never roll back an apply or turn a committed apply into a 500 (`writer.ts:112` runs `onCommit` callbacks without a try; run 2 n-3). Also warmed at boot. A miss still builds lazily. One entry. **Not configured** (key absent, or no items) → `OrderCosted` is **still written**, every line `no_recipe`, `line_cost_minor: 0`, recipe ids as `plateCost` returns them (`item: null`, options listed with null versions; run 4 m-4), so coverage reads 0 %, never a silent 100 % | 08 v1.2 n-8, T-3 | — |
| C9 | **Comp category per chip (owner OQ-6 (a), Q-D).** `COMP_CATEGORIES = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other']` (`@pos/domain/src/inventory/comp-categories.ts`). The UI label is "Kind". | R39-C5. A parallel array keeps the chips' wire, snapshot shape and every chips reader unchanged (R29). Stamping keeps history right after a rename or re-category. The name avoids `COMP_KIND` (run 1 m-1) | 01a A-1, 01b B-1, 02b O-1 |
| | — **Config:** `branch_engine_settings.comp_reason_chip_kinds TEXT[]` (column name kept short; values are categories), index-aligned with `comp_reason_chips`, replaced as a whole with them. Delivered as an optional `engine_settings` key; absent → every chip `'other'`. | | |
| | — The fixed client "Other" chip (`reason_code 'other'`, 02b v1.0.11) is category `'other'`. | | |
| | — **Stamping:** the category is resolved **when `LineComped` is written** (direct, or at `apply`): label match on `trim(lower(label))` against the applied chips, the **first** matching chip wins (the client trims and drops exact duplicates, the cloud allows both; run 4 m-2); no match → `'other'`. **Every** `LineComped` of one comp (deal parts, option children; `planComp` writes one per touched line, `ledger.ts:239`) carries the same `comp_category`, `consumed_by` and `consumed_by_kind` (`CompMeta` extended; run 1 m-2). | | |
| C10 | **Default categories.** The default chips "Late", "Wrong item", "Quality", "Guest" get `guest_comp`, `remake_quality`, `remake_quality`, `guest_comp`. The migration first applies 01a v2.4.4 (drop "Other" from the default and from every stored list; an emptied list takes the new default), then backfills each branch's categories by those four labels (case-insensitive), every other label `'other'`. **No new chip is added** (owner OQ-7 (a)); no owner-app hint | R39-C5; run 1 B-1 | 01a A-0, A-1 |
| C11 | **Who ate (R39-C5; owner OQ-8, Q-5 of 2026-12-08).** `CompLine` and `LineComped` carry two optional fields: `consumed_by` (an id) and `consumed_by_kind` (`'staff'` \| `'meal_person'`). | Who ate is a fact about a person, never free text. The meal person's phone stays in the cloud, so the later WhatsApp slice reads it there (§12.4) | 02b O-1 |
| | — **Owner meal** (chip category `owner_meal`): `consumed_by` **required**, kind `meal_person`, an **active** person of the applied snapshot's `meal_people` (C11a). Missing → `400 VALIDATION_FAILED { issues: [{ path: 'consumed_by', message }] }`; unknown or archived → `404 MEAL_PERSON_NOT_FOUND { meal_person_id }`. | | |
| | — **Staff meal** (`staff_meal`): `consumed_by` **optional**, kind `staff`, any staff member in `ctx.directory` **with or without a PIN** (PIN staff and `noPinStaff()`; run 4 m-3); else `404 STAFF_NOT_FOUND { staff_id }`. | | |
| | — Any other category: both fields must be absent, else `400 VALIDATION_FAILED` (path `consumed_by`). A wrong kind for the category → the same 400. `path` is a dotted string as `route.ts:620` (run 1 M-6, run 2 n-1). | | |
| | — Carried in the comp request's `values` as `consumed_by` / `consumed_by_kind`, each `.nullable().default(null)`, so requests raised before the upgrade still parse (run 1 M-10). | | |
| | — **At `apply`** the category is re-resolved (C9). When it no longer matches what was sent (a chip re-categorised between request and approval), both fields are written as `null` and `sale_cost.consumer_dropped` is logged; an owner meal that lost its person is still applied. An approval is never refused over it (run 1 M-10). | | |
| C11a | **Meal people (owner 2026-12-08).** An owner-managed list per tenant: `{ meal_person_id, name (1–60), phone (7–19 digits, an optional leading `+`), archived }`, cloud table `meal_people` (§5.2), owner-only writes (01b B8, the 08a write pattern: row + `config_audit` + the B16 bump of every branch of the tenant). The hub receives **names only**: optional snapshot key `meal_people: [{ meal_person_id, name, active }]` (row A-2), archived people kept with `active: false` so old reports still show the name. The staff picker lists active people only. The phone never leaves the cloud: not in the snapshot, not in an event, not on a device | Keeps the WhatsApp slice a pure add-on: it reads `LineComped { consumed_by_kind: 'meal_person' }` (after 06 sync) and the phone from this table | 01a A-2 |
| C12 | **Usage counts the food, from the live ledger.** For each line of the day, in units of the line: | 08 v1.2 S12 / R-c verbatim; 02b §3.4 | — |
| | — `live = units − removed − voided`; `comp = comped_units`; `sold = live − comp`; | | |
| | — `void_waste` = voided units with disposition `wastage` or `other`; `staff_meal` = voided units with disposition `staff_meal`; voided `moved` or `null` → nothing. | | |
| | Each figure is `explodeUsage(line) × figure / units`, per stock item, as exact fractions. `theoretical_usage = sold + comp + void_waste + staff_meal` (08d's formula). Comps of every category go in `comp`; the category is a report breakdown (C18). The shares come from `usageShares` (§4.4). | | |
| C13 | **Void outcome** (R39-C10, R39-C11). Dispositions come only from `ItemVoided.disposition`, summed per `order_item_id` over the order streams of the day's orders (one read, §6.4). `moved` excluded (back to pre-cooked stock, counted when drawn); `null` (never started) excluded; `other` counts as wastage | 04 V3; S12 | 04 unchanged |
| C14 | **Kitchen return lines (owner OQ-3 (a), OQ-4 (a)).** A line with `return_of` is a **remake** when an `ItemReturned` on its order stream names it as `replacement_order_item_id`; otherwise it is a **fix** (run 1 B-2). | O20: the replacement is the only free line. D12: original + remake are both consumed | P-4 |
| | — **Remake:** costed from the returned line (C6); all its live units count in **`comp`**, and its usage explodes the returned line's item, weight, options and linked children. The original line stays `sold` (still billed), unless comped or voided. | | |
| | — **Fix** (re-plating or warming the same dish): **excluded**, never costed. | | |
| | — Every read decides the mode the same way: an `EXISTS` on `ItemReturned` for **return lines only** (`order_lines.return_of IS NOT NULL`, rare), on the line's own order stream (`events_stream`). So a remake with no cost row (a failed costing) is still a remake: it counts in `uncosted_lines` and is uncovered, never silently dropped (run 2 n-6). | | |
| | — A comp of category `remake_quality` on the original counts like any comp, so "original + remake both consumed" holds (D12). | | |
| C15 | **Returns after the bill (owner OQ-5 (a)).** The returned units were cooked and served, so they **stay in `sold`**. Their money leaves revenue through the credit invoice (C18), so FC % rises — which is true. The day detail lists returned units (§6.6) | The food left the kitchen; a return gives money back, not stock | P-4 |
| C16 | **Weighed, deal, option-child and cooked-stock lines.** | 08b B10, N-5; 08d R-b; 08d OQ-10 | — |
| | — A weighed line (`sale_unit` g / ml, `units = 1`) explodes by its **costed** `quantity` (`sale_line_costs.quantity`, kept equal to the live weight by C4a while the line's placing day is open), never the live one after that day closed (owner Q-B). Costed with `quantity` null → adds nothing; every stock item its recipe touches (exploded at quantity 1 to find them) is marked `partial`; the line counts in `uncosted_lines`. | | run 1 M-7 |
| | — Deal headers explode nothing: their parts do. `option_child` lines explode as their own item lines. | | |
| | — A line drawn from pre-cooked stock (`from_stock`) explodes like any line. Its recipe's prepared line (e.g. PAYE-COOKED) explodes to raw through that item's **current** published batch recipe (B11, R-b). So 08d's cooked count and the sales meet in raw units. | | |
| C17 | **Attribution, seq and coverage** (S12 verbatim; owner OQ-10 (a), Q-A). | S12 / R-c; run 1 M-3, M-8 | — |
| | — **One placing-day rule for costing and usage (run 2 n-5):** a line's seq is `order_lines.added_seq` (the seq of the `ItemAdded` copy that `order_lines` keeps, the first by seq; §2). It belongs to day D when `D.open_seq < added_seq < ` the next `BusinessDayOpened`'s seq (or no next open). So a line added between D's close and D+1's open (refused by `SubmitOrder` today) is D's in both places. `OrderCosted.business_day_id` is stamped by this rule. A line with **no** `BusinessDayOpened` below its `added_seq` (a dev hub with orders from before 01a's business day, a restore without the hub stream) has no placing day: it is **skipped** at costing (the rest of its order is costed), logged `sale_cost.line_without_day` at warn once per close, and stays uncosted (run 3 m-6). A carried order's lines stay with their placing day; a line added on D+1 belongs to D+1. Comps, voids and returns that land later stay with the line's day. | | |
| | — **The day's line set comes from `order_lines.added_seq`, not from the cost rows** (§6.4 read 1). So a line without a cost row — any day closed before 08c shipped, a day-close costing failure (C2a), a carried order still unbilled — is still a line of the day. | | |
| | — `sold_after_count` = the part of `sold + comp` from lines with `added_seq > count_seq_by_item[item]`. | | |
| | — **Coverage by revenue:** a line is *covered* when it has a cost row with status `costed`; a deal is covered when every part is. Revenue is C18's per-line net. `coverage_bp = revenue = 0 ? 10 000 : divRound(Σ covered revenue × 10 000, Σ revenue)`. An uncosted line with revenue is uncovered, so a day with sales and no cost rows reads **0 %**, never 100 % (C8). | | |
| | — Per-item `status = 'partial'` when any exploded line touching the item was partial, **or** the item is in the explosion's **`partial_items`** (08b returns the stock items it had to leave out: missing yield, unresolvable unit, depth; row P-5; 08d-rc M-3). So a beef line dropped for a missing yield marks **beef** `partial`. A line whose recipe version is gone explodes to nothing and names no item: only coverage shows it (run 1 m-14). 08d marks the sheet by coverage and by item status. | | |
| | — **Strict coverage, made visible (owner Q-4 (a); run 4 M-6).** A `partial` line is uncovered, also when its only gap is a recipe-less plain option ("less spicy"). The day detail returns `uncovered_top` (§6.6): the ten largest uncovered revenues with a reason (`item_no_recipe`, `option_no_recipe`, `partial_cost`, `no_cost_row`), so the owner knows to publish an empty recipe for "Less spicy" (08b B6 allows a 0-cost option recipe). | | |
| C18 | **Revenue = ex-tax net per line, read from the invoices at query time** (run 1 YAGNI 2). For each of the day's lines: Σ over its invoice lines (`invoices.doc_json` → `$.lines` where `order_item_id` = the line, on the **distinct** bills of the day's orders via `bill_orders`, so a multi-order bill is read once, run 2 N-3), **+** for the `sale` series and **−** for `credit`, of `invoiceLineNet`. | Owner: "FC % on ex-tax `base_minor`, using the `prices_include_tax` setting". The invoice is the only place where discount and tax are split per line | — |
| | — `invoiceLineNet = base_minor − discount_minor − (prices_include_tax ? Σ taxes[].tax_minor : 0)` (G-8 confirmed by run 1: inclusive `base_minor` is gross, `compute.ts` `spreadPart`). | | |
| | — A reopen nets to the re-issued invoice; a return lowers revenue by its credit. A return's credit lines come from a re-spread (`billing/returns.ts:225–240`), so a line's net can be ±1 minor off and a fully returned line can keep a residue of ±1; this is accepted (run 1 m-12). | | |
| | — Service charge and rounding are not line revenue. A comped line's share is already 0 in `base_minor`. A line whose bill is not closed yet has no revenue (no `bill_orders` row): a carried, part-paid bill shows its cost on its placing day but its money only after its last close on a later day, so a closed day's figures can still change (run 2 n-9). | | |
| | — **FC %** (menu cost) = `divRound(sold cost × 10 000, revenue)`. **FC % all** = (sold + comp + void waste + staff meal cost) ÷ revenue (owner OQ-12 (a)). Revenue 0 → "—". | | |
| | — **Sales are by the order's day, not the invoice's day (owner Q-A).** The report says "Sales (by order day)" with the note "can differ from the Z report when a bill was carried, reopened or returned on another day; a bill still open on a later day adds its sales when it closes" (run 1 M-8, run 2 n-9). | | |
| | — Below 9 500 bp coverage the report and 08d mark the day **"Unreliable — recipes cover N % of sales"** (R39). | | |
| C19 | **Performance bound (owner OQ-11 (a)).** | 03a perf budget belongs to the order path | 05 row Q-2 |
| | — **Order submit:** 08c folds no `ItemAdded`, `ItemVoided` or `LineComped` and adds **no statement** to any order or engine command. Its standing costs on the order path: the registry's checkpoint `UPDATE` **once per append call** (00 M48); one more value in 02b's existing `order_lines` `INSERT` (`added_seq`, row O-3) and one entry in its index `order_lines_added_seq`; one entry in `orders_not_day_closed` per `OrderPlaced` (deleted at the day close) (run 2 n-8). None is a statement; all are inside the 03a perf run of task 28. Run 1 m-10 sized it: one PK update inside an 8.9 ms p99 `SubmitOrder` (03a §7.1, dev laptop), negligible for the 50 ms gate. It adds a little to 00 #79's 5 ms no-op budget (already ≈ 7 ms on the dev box). The 08c projection is added to the pilot-box run of 03a task 28. A new projection's first boot replays the whole event store (`catchUp` from seq 0); fine before the pilot. | | |
| | — **Bill close (last split only):** +1 handler read, + 1 fold per `OrderCosted`. The placing day is found by joining the lines to a `MATERIALIZED` CTE of the `BusinessDayOpened` seqs from the one below the lowest `added_seq` onward (`events_branch_stream`, `hub` stream), not by a per-line subquery (run 4 m-5). CPU: `plateCost` per line; a 40-line bill must add ≤ 10 ms p95 on the pilot mini PC, warm memo and cold memo (`test:perf`, §10). | | |
| | — **Day close:** +1 handler read, + 1 fold per `OrderCosted`. | | |
| | — **`theoreticalUsage`: 3 fixed reads per day, and bounded work per read (run 2 N-4).** Read 1 is an index range on `order_lines_added_seq` (no event scan). Read 2 reads the invoices of the day's distinct bills by key. Read 3 is the one event-store pass: the day's orders' streams by `events_stream` (`:order_ids` bound from read 1), filtered to `ItemVoided`. In memory, `explodeUsage` runs **once per distinct key `(recipe_ids_json, sale_unit, quantity, option_refs_json, deal_qty)`**; the value is the **whole line's** usage and is used as `× figure / units` (C12) with no further scaling (run 3 m-2, run 4 M-4). 08d's `CloseDailySheet` runs it **once** inside the writer (08d Dp-5: one-day period), so the budget is: `theoreticalUsage` ≤ 50 ms on the **pilot box** at the 03a peak day. The `test:perf` row records **read 1, read 2, read 3 and the in-memory step separately**, so a miss names its lever: read 3 → a `sale_cost` fold of `ItemVoided` into a per-line disposition table (+1 fold on 04's void commands, not the order path); the in-memory step → a per-day memo of explosions. The owner rules then. `CloseDailySheet` is still offered after the day close (row P-3), but with one day its writer hold is ≈ the 50 ms budget, so a morning close during service is safe. Indicative probe (run 3, cloud VM, not the pilot box): read 3 on a 28k-event day 21 ms cold, 6 ms warm. | | |

### 3.2 Line outcome table (one line, its units)

| Unit state (02b §3.4, 04) | Usage column | Costed (`OrderCosted`) | Revenue |
|---|---|---|---|
| live, not comped | `sold` | yes | invoiced net |
| live, comped (any category) | `comp` | yes | 0 (share comped) |
| live, on a remake line | `comp` | yes | 0 |
| live, on a fix line | — | no | 0 |
| removed (stage 1) | — | yes (cheap, uniform) | 0 |
| voided, `wastage` / `other` | `void_waste` | yes | 0 (refund) |
| voided, `staff_meal` | `staff_meal` | yes | 0 |
| voided, `moved` | — (back to pre-cooked stock) | yes | 0 |
| voided, `null` (never started) | — | yes | 0 |
| live, returned after the bill (`ItemsReturned`) | `sold` | yes | net of the credit |
| weighed, costed with `quantity` null | — (items `partial`) | yes, money null; re-costed by C4a if weighed while its placing day is open | as invoiced (0 if voided) |
| weighed, weight corrected after costing, placing day still open | as the new weight | re-costed, `trigger: 'weight_change'` (C4a) | the new weight's invoice |
| weighed, weight corrected after the placing day closed (cross-day reopen) | as costed | no (Q-B) | the new weight's invoice (FC % for that line off by the correction; accepted) |
| any, no cost row (pre-08c day, failed day close) | — | no | as invoiced → uncovered |

### 3.3 When a line is costed

```
ItemAdded (day D) ──► … ──► last split close (OrdersBilled) ──► OrderCosted{trigger:'bill_close'}  (lines with no cost row)
                     └──► day close, order still has day_closed_at NULL, line has no cost row ──► OrderCosted{trigger:'day_close'}
bill-close costing failed ──► the bill closes anyway; the day close costs the lines (C2a)
reopen ──► re-close ──► OrderCosted only for lines added since; none → no event
carried to D+1, billed ──► lines of D already costed; lines added on D+1 → costed at that close (business_day_id = D+1)
weight changed after costing, placing day still open ──► next costing point: OrderCosted{trigger:'weight_change'} for that line (C4a)
weight changed after the placing day closed (incl. a cross-day reopen) ──► ignored (Q-B)
kitchen remake ──► costed with its order, from the returned line (C6)
```

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| F | envelope, `order` stream, §6 | §6.7 |
| 00 | projection registry, hub admin pages, M89 `permissions`, `/admin/queries/:resource`, `ctx.directory` (PIN staff, `noPinStaff()`), `ctx.clock` | §5, §6.5, C11 |
| 01a | `currentConfigEntry()` (`config`, `snapshotHash`, `configVersion`), `onBranchConfigApplied`, `engine_settings.comp_reason_chips` / `comp_reason_chip_kinds`, `registerDayCloseAppender`, `BusinessDayOpened` / `BusinessDayClosed`, snapshot `meal_people` (A-2) | C3, C8, C9, C11a |
| 02b | `order_lines` (units, removed, voided, comped, quantity, `option_refs_json`, `option_quantity`, `return_of`, `parent_order_item_id`, `line_kind`, `item_id`, `deal_id`, `sale_unit`, `station_id`, `name`), `orders.day_closed_at`, `order_lines.added_seq` (O-3), `ItemReturned` (remake), `LineComped` (+O-1), `CompLine` (+O-1), `planComp` / `CompMeta` | C6, C12 – C14 |
| 04 | `ItemVoided { order_item_id, units, disposition }` | C13 |
| 05 | `registerBillCloseAppender` (row Q-1), `bill_orders`, `invoices` (`series`, `prices_include_tax`, `doc_json.$.lines`), `bill_return_lines` (report only) | C2, C15, C18 |
| 08 Part A | `effectiveMenuPrice` (inside `plateCost`), I12 labels | C7 |
| 08 Part B | `buildCostInputs`, `plateCost`, `dealCost`, `explodeUsage` (+ `partial_items`, row P-5), `roundMinor`, `Fraction` (`packages/domain/src/inventory/costing.ts`) | C6, C8, C12, C17 |

### 4.2 Exposes

| Export | Shape | Statements | Used by |
|---|---|---|---|
| `theoreticalUsage(db, { business_day_id, count_seq_by_item: Map<string, number> })` (`apps/hub/src/inventory/usage.ts`) | **R-c verbatim:** `→ { items: Map<stock_item_id, { sold, comp, void_waste, staff_meal, sold_after_count /* each { num: bigint, den: bigint } in stock units */, status: 'costed' \| 'partial' }>, coverage_bp: number, revenue_minor: string }` | **3, fixed, bounded** (the day's lines from `order_lines.added_seq` with their cost rows, if any; the invoice lines of their distinct bills; the `ItemVoided` payloads of their orders, C19). `CostInputs` from the memo: 0 | 08d `CloseDailySheet` (once per day of the period), §6.6 |
| `OrderCosted` v1 schema (`packages/events/src/events/order/OrderCosted.v1.ts`) | §6.7 | — | 07 later, 06 later |
| Cloud `GET` / `POST /v1/admin/meal-people`, `PATCH /v1/admin/meal-people/:meal_person_id` | §6.8 | 1 / ≈ 9 / ≈ 10 (metered) | owner app |
| `COMP_CATEGORIES`, `CompCategory`, `MEAL_CATEGORIES` (`@pos/domain/src/inventory/comp-categories.ts`) | the five categories | 0 | 01a, 01b, 02b, owner app, report |
| `usageShares(row)`, `invoiceLineNet(line, prices_include_tax)`, `compCategoriesOf(compRows, comped_units)` (`@pos/domain/src/inventory/sale-cost.ts`, pure) | §4.4 | 0 | hub, tests |

### 4.3 Requirements carried to other modules

| To | Requirement |
|---|---|
| 08d (Part D) | `CloseDailySheet` calls `theoreticalUsage` **once** (the period is one business day, 08d-rc Q-2): 3 statements. The "Unreliable" mark uses 9 500 bp coverage (C18); item `status` now also names items left out of an explosion (`partial_items`, C17), so `usage_partial` lands on the right item (08d-rc M-3). The `staff_meal` column holds **voided** staff meals; comped staff meals are in `comp` (08d labels it "Staff meal (voided)", 08d-rc m-10). Unknown day → `404 BUSINESS_DAY_NOT_FOUND` in all of module 08 (08d-rc m-9) |
| 07 | Sales cost by item, category, hour and staff reads `OrderCosted` (`item_id` / `deal_id` on each line; the latest event per line wins, `weight_change` after the first) + the ledger. Comp cost by category reads `LineComped.comp_category` (absent on events before 08c → `other`) |
| WhatsApp slice (later, owner 2026-12-08) | Reads `LineComped { comp_category: 'owner_meal', consumed_by_kind: 'meal_person', consumed_by }` after 06 sync, the line's `OrderCosted` cost, and `meal_people.phone` in the cloud. 08c sends nothing |
| 06 | `OrderCosted` is an `order`-stream event and syncs with its stream once 06 exists. No cloud read model until then |
| 02b audiences | `OrderCosted` is in no device audience (02b has no catch-all on `order`, `orders/audiences.ts:6`): cost data never reaches tablets or the cashier (run 1 m-15; test 33) |

### 4.4 Shared types

```typescript
// @pos/domain/src/inventory/comp-categories.ts
export const COMP_CATEGORIES = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other'] as const;
export type CompCategory = (typeof COMP_CATEGORIES)[number];
export const MEAL_CATEGORIES: readonly CompCategory[] = ['staff_meal', 'owner_meal']; // C11
export const CONSUMER_KINDS = ['staff', 'meal_person'] as const;                        // C11

// @pos/domain/src/inventory/sale-cost.ts (pure, browser-safe)
export interface LineUsageUnits { units: number; sold: number; comp: number; void_waste: number; staff_meal: number }
export function usageShares(r: { units: number; removed_units: number; voided_units: number; comped_units: number;
  is_remake: boolean; voids: { wastage: number; staff_meal: number; other: number } }): LineUsageUnits;
export function invoiceLineNet(l: { base_minor: number; discount_minor: number; taxes: { tax_minor: number }[] },
  prices_include_tax: boolean): number;
// 08c convention (not 02b's): comps kept earliest-first; units trimmed latest-first down to comped_units (run 1 m-3).
export function compCategoriesOf(rows: { seq: number; comp_category: CompCategory; consumed_by: string | null;
  consumed_by_kind: 'staff' | 'meal_person' | null; units: number }[], comped_units: number):
  { comp_category: CompCategory; consumed_by: string | null; consumed_by_kind: 'staff' | 'meal_person' | null; units: number }[];
```

### 4.5 Changes to other specs (R26) — *proposed; applied at approval with the next free number of each target*

Bases are `module-02b-tk` @ `c23902199`. **Applied at approval on the next free version of each target at that moment**, each with a changelog entry **and** "⚠️ Changed by 08c v1.1 (row X)" markers in **every section the row names** (run 4 B-1, M-5).

| Row | Target, section | Change | Why |
|---|---|---|---|
| Q-1 | **05 v1.0.71 → next**, §6.12 `CloseSplit` step 6, §4.2 Exposes (`registerBillCloseAppender`, `close-hooks.ts`), `apps/hub/src/billing/close-hooks.ts` (new) | `registerBillCloseAppender(fn: (ctx, { bill_id, order_ids }) => EventDraft[])`: an ordered list, a repeat registration is ignored, reset for tests (the `registerDayCloseAppender` pattern). `CloseSplit` calls it **only at the last open split**, right after the `OrdersBilled` / `BillClosed` drafts, and appends the returned drafts in the same transaction. Not called by `BillClosedEmpty`, `ReopenBill`, `ReturnFromInvoice` or an earlier split close. An appender must not throw (08c C2a) | C2 |
| Q-2 | 05 §6.12 Statements | `CloseSplit` at the last open split: **+1 handler read** per registered appender that reads (08c: 1), so the pinned "13 handler statements" (`test/billing/close-split.int.test.ts`, the pinned handler-statement test) becomes 14 at the last split and stays 13 at an earlier split. Folds are listed separately: + 1 `sale_cost` fold per `OrderCosted`. `ReopenBill`, `ReturnFromInvoice` and the earlier split closes: **no change** (no revenue fold any more). **Events:** the last split close appends + n `OrderCosted` (one per order with an uncosted line, **also when inventory is not configured**, C8); the 05 tests that pin appended event lists, frames or seqs are updated with a Q-2 comment. The test hub registers 08c's hooks **by default** (as the boot does), so 05 / 01a fixtures see them unless a test resets the lists (run 2 n-11) | C19; run 1 M-11 (3) |
| O-1 | **02b v1.0.46 → next**, §3.9, §6.19, `LineComped.v1.ts`, `orders/commands/comp-line.ts`, `orders/ledger.ts` (`CompMeta`) | (1) `LineComped` gains **`comp_category?: CompCategory`**, **`consumed_by?: string \| null`** and **`consumed_by_kind?: 'staff' \| 'meal_person' \| null`**, optional and additive (R29), no version bump; absent reads as `'other'` / `null`. (2) `CompLine { …, consumed_by?, consumed_by_kind? }`: rule C11 (`400 VALIDATION_FAILED` path `consumed_by`; `404 STAFF_NOT_FOUND`; `404 MEAL_PERSON_NOT_FOUND`), after the existing payload checks and before the line guard; 0 new statements (directory and snapshot in memory). (3) `CompValues.consumed_by` / `consumed_by_kind`: `.nullable().default(null)`. `apply` re-resolves the category (C9) and drops both fields when they no longer fit (C11). (4) `CompMeta` (a `Pick` of `LineCompedPayload`, `ledger.ts:233`) carries the three fields, so every cascaded `LineComped` gets them. (5) `planCompRemoval` / `LineCompRemoved` unchanged. (6) §5: hub index `orders_not_day_closed` on `orders` (in 08c's hub migration; 02b's table, no column change) | C9, C11, §6.2 |
| O-2 | 02b §8 (client), `features/staff/orders/` comp dialog | After a chip whose category is **`owner_meal`**: a **required** "Who ate?" picker of the active **Meal people** (from the applied snapshot; Send stays disabled until one is chosen). After **`staff_meal`**: an optional "Who ate?" picker of every staff member, **with and without a PIN** (the lists the client already has). Other chips: no change. The approval card is **unchanged** (no 01d change) | C11; run 1 M-5, run 4 m-3 |
| O-3 | **02b v1.0.46 → next**, §5 `order_lines`, `orders/projection.ts` `applyAdded`, hub migration (08c's, §5.1) | New column **`order_lines.added_seq INTEGER`** = the seq of the `ItemAdded` copy that `order_lines` keeps (the first by seq; the existing `ON CONFLICT DO NOTHING`). Filled by the **existing** `INSERT` of `applyAdded`, (`applyAdded(tx, p, at)`, `orders/projection.ts:279`), which takes `event.seq` as a 4th argument: no new statement. Index `order_lines_added_seq (added_seq)`. Refold by deleting the `orders` checkpoint (the `0021` pattern), so every stored line gets it. Readers other than 08c: none | C17, §6.4; run 2 N-2, N-4, n-5 |
| A-0 | **01a v2.15 → next (with A-1, A-2)**, §5.2a, cloud migration (the 08c migration's first statements) | Applies the unwritten **01a v2.4.4** migration: `comp_reason_chips` default becomes `ARRAY['Late','Wrong item','Quality','Guest']`; every stored "Other" (case-insensitive) is removed; a list left empty takes the new default (v2.4.4 Q-28). The v2.4.4 note "a new cloud migration, not yet written" is closed by this row | run 1 B-1 |
| A-1 | **01a v2.15 → next**, §5.2a `branch_engine_settings`, the snapshot `engine_settings` section, §8 owner Settings → Ordering page | New column `comp_reason_chip_kinds TEXT[] NOT NULL`, default `ARRAY['guest_comp','remake_quality','remake_quality','guest_comp']`, backfill by C10, CHECK equal length to `comp_reason_chips` and every value in `COMP_CATEGORIES`. A branch row inserted with every default (`issue-registration-code.ts:93`) passes the CHECK. Delivered as the **optional** snapshot key `engine_settings.comp_reason_chip_kinds`; the **hub** schema declares it as `z.array(z.string()).optional()` and reads an unknown value as `'other'`, so a category added later in the cloud never fails an apply on an older hub (run 4 m-1). No schema version bump (R29). The migration ends with the **release bump** `UPDATE branches SET config_version = config_version + 1;` (as `0017_max_delay.sql:16`). §8: the chips editor shows a "Kind" select per chip: "Guest (free)", "Remake / quality", "Staff meal", "Owner meal", "Other" | C9, C10 |
| A-2 | **01a v2.15 → next**, the snapshot section (tenant-level keys) | Optional snapshot key **`meal_people: [{ meal_person_id, name, active }]`** (no phone), built from `meal_people` (+1 statement in the snapshot builder; 01a's `GET /v1/sync/config` bound + 1); hub schema `z.array(z.object({ meal_person_id: z.string(), name: z.string(), active: z.boolean() }).passthrough()).optional()`; absent → empty list (no owner meal can be sent) | C11a |
| A-3 | 01a §6.18b | Note only: 08c registers a day-close appender after 05's (in the hub boot, after `billing/index.ts:185`). `CloseBusinessDay`'s count is plus 08c's **1 handler read**, folds + 1 per `OrderCosted` (the existing "plus registered appenders" rule). 01a tests that pin the close's event list gain `OrderCosted` only in fixtures with uncosted lines | C3 |
| B-1 | **01b v1.17 → next**, §6.10 (its PATCH statement line), `packages/events/src/admin/staff.ts` `BranchEngineSettings` | `comp_reason_chip_kinds: z.array(z.enum(COMP_CATEGORIES))`. Chips are matched by `trim(lower(label))`, first match (C9). Three PATCH shapes (run 4 m-10): **chips + kinds** → taken as sent, lengths must match; **chips alone** → the stored row is read (+1 read), unchanged labels keep their kinds, new labels get `'other'`; **kinds alone** → length checked against the stored chips (the same +1 read). A length mismatch → `400 VALIDATION_FAILED { issues: [{ path: 'comp_reason_chip_kinds' }] }`. The generic settings PATCH (`staff-roles/repository.ts:807`, `SET ${assignments}` over `BRANCH_ENGINE_SETTING_KEYS`) follows the same rules; **§6.10's statement line gains + 1**. The fixture `apps/cloud/test/config-sync/snapshot-v4.int.test.ts:145` (2 chips) also sets 2 categories (run 2 n-10, run 4 M-5) | C9 |
| H-1 | **00 v1.15 → next**, **M89 body**, §6.6 / §6.29 responses, §8 admin shell, `AdminAuthResponse` (`@pos/events/src/admin/hub.ts`), `apps/hub/src/auth/staff-directory.ts` `adminPermissions()` | (1) M89's `permissions` object gains a fifth additive key **`'view-reports'`**, true when the grant is `allowed` **or** `requires_approval` (a read cannot be approved, 05 §6.23a; this matches `requireViewReports`, `billing/queries/reports.ts:618–621`; **H-1 exports it**, it is module-private today); the other four keys stay `allowed`-only. (2) §8: admin side-nav entry **"Food cost"** and a home tile, shown when that key is true. (3) The `/admin/queries/food-cost-days` and `food-cost-day` resources call `requireViewReports(ctx.directory, ctx.session?.staff_id)` inside `handle`, as the X / Z queries do (`sessionKind: 'admin'`, the `print-queue.ts:46` pattern). The marker goes into the M89 row itself, not only the changelog (run 4 M-5) | §6.5, §6.6; run 1 M-4, run 2 n-2 |
| F-1 | Foundation v1.18 §6.2 + `@pos/domain/src/errors.ts` | Append `BUSINESS_DAY_NOT_FOUND` (404, `{ business_day_id }`; also used by 08d, 08d-rc m-9) and `MEAL_PERSON_NOT_FOUND` (404, `{ meal_person_id }`). No bump (R34) | §9 |
| P-1 | Module 08 file, Part A §4.3 row "08c" | "… until 08d's MWA exists for the item" becomes "… **08c v1.0 costs at menu cost only (`cost_basis: 'menu'`); MWA is not a sale-cost basis in the pilot**" | C7 |
| P-2 | Module 08 file, Part B §4.3 row "08c" | Adds after "08c stores `recipe_version_ids` per line": "**in `OrderCosted` (08c C1), costed once per line (C4), with `CostInputs` memoised per applied config object (C8)**" | C1, C4, C8 |
| P-3 | Module 08 file, Part D §6.7 Statements, S13 flag text, §8 | "08c's per day" becomes "**3 per business day** (08c §4.2)". The `usage_partial` / coverage reason uses 9 500 bp and reads coverage, not item status alone. The Close screen offers the close after the day close and says "Close the sheet after the day is closed" (no new rule, no error); with 08d's one-day period (Dp-5) the writer hold is one `theoreticalUsage` call | §4.3, C19 |
| P-4 | Module 08 file, Part D S12 | After "sold + comp lines": "**kitchen returns: a remake line counts in `comp`, a fix line is excluded; units returned after the bill stay in `sold` (08c C14, C15)**" | C14, C15; run 1 m-17 |
| P-5 | Module 08 file, Part B §4.2 `explodeUsage` / `explodeStockItem` | **Additive, pure:** both also return `partial_items: Set<stock_item_id>` — the stock items the explosion had to leave out (missing yield, unresolvable unit, depth limit). Signatures otherwise unchanged; callers that ignore it are unaffected. 08c ORs it into item status (C17); 08d uses it for `cooked_partial` / `usage_partial` (08d-rc M-3) | C17 |
| R-1 | README | Module map row 08 → next with Part C; 08c status; rows 00, 01a, 01b, 02b, 05 | — |
| — | 04 | **No change** (read only: `ItemVoided.disposition`) | C13 |
| — | 03a / `@pos/engine`, 02a, 03b, 03c | **No change**: `OrderCosted` is in no replay list or fold | C19 |
| — | 01d | **No change** (the approval card keeps its fields; run 1 M-5 cut) | O-2 |
| — | 05a, 01c | **No change** from 08c (08d's 01c row is Part D's) | — |

---

## §5. Data model and migrations

### 5.1 Hub — `apps/hub/src/db/migrations/NNNN_sale_cost.sql` (the next free number **at PR time**; the base has `0041`; whichever of 08c / 08d merges first takes the lower number)

```sql
-- 08c C1/C4/C4a: one row per costed sale line, from OrderCosted only. bill_close / day_close: INSERT OR IGNORE (first wins);
-- weight_change: ON CONFLICT (order_item_id) DO UPDATE (C4a).
CREATE TABLE sale_line_costs (
  order_item_id      TEXT PRIMARY KEY,               -- served by every read (join on the day's lines)
  order_id           TEXT NOT NULL,
  quantity           INTEGER,                        -- sale-unit quantity costed; NULL: no weight known (C6, C16)
  recipe_ids_json    TEXT NOT NULL,                  -- { item, options: [{ option_id, recipe_version_id, quantity }], linked: [...] }
  line_cost_minor    INTEGER,                        -- NULL with quantity NULL
  cost_status        TEXT NOT NULL CHECK (cost_status IN ('costed','partial','no_recipe')),
  costed_seq         INTEGER NOT NULL,               -- the OrderCosted seq
  trigger            TEXT NOT NULL CHECK (trigger IN ('bill_close','day_close','weight_change'))
);
```

```sql
-- 02b row O-3: the first ItemAdded seq per line; filled by applyAdded's existing INSERT; refold below.
ALTER TABLE order_lines ADD COLUMN added_seq INTEGER;
CREATE INDEX order_lines_added_seq ON order_lines (added_seq);              -- §6.4 read 1: the day's lines
DELETE FROM projection_checkpoints WHERE projection = 'orders';             -- refold (the 0021 pattern)

-- 08c §6.2 (02b row O-1 (6)): the day-close sweep's candidate orders. orders_open excludes billed orders, and a
-- billed order of today still has day_closed_at NULL until this close; without this index the sweep scans all of orders.
CREATE INDEX orders_not_day_closed ON orders (order_id) WHERE day_closed_at IS NULL;
```

No index on `sale_line_costs` beyond its key: every read starts from the day's lines and joins by primary key. The two 02b indexes add one entry per line / per order on the order path (C19, run 2 n-8). `business_day_id` and `added_seq` stay in the event (C1) and are re-derived by the reads from the event store (C17), so the table has no copy that could disagree.

**Projection `sale_cost`** (one registered projection, one checkpoint):
- **Events:** `OrderCosted` only.
- **Fold,** one statement: `INSERT OR IGNORE INTO sale_line_costs … SELECT … FROM json_each(:lines)`; for `trigger = 'weight_change'` the same insert with `ON CONFLICT (order_item_id) DO UPDATE SET quantity, recipe_ids_json, line_cost_minor, cost_status, costed_seq, trigger` (C4a).
- `reset` deletes the table. Live, catch-up and rebuild give the same rows: the values come from the event.

No `ItemAdded`, `ItemVoided`, `LineComped`, `InvoiceIssued` or `InvoiceCredited` fold (C19; run 1 YAGNI 2).

### 5.2 Cloud — `apps/cloud/src/db/migrations/NNNN_comp_chips_meal_people.sql` (the next free number **at PR time**; the base has `0027`; one release bump)

```sql
-- 01a v2.4.4 (row A-0): the chips default without "Other"; stored "Other" removed; an emptied list takes the default.
ALTER TABLE branch_engine_settings
  ALTER COLUMN comp_reason_chips SET DEFAULT ARRAY['Late','Wrong item','Quality','Guest'];
UPDATE branch_engine_settings
   SET comp_reason_chips = COALESCE(
         NULLIF((SELECT array_agg(c ORDER BY i) FROM unnest(comp_reason_chips) WITH ORDINALITY t(c, i) WHERE lower(c) <> 'other'), '{}'),
         ARRAY['Late','Wrong item','Quality','Guest'])
 WHERE EXISTS (SELECT 1 FROM unnest(comp_reason_chips) c WHERE lower(c) = 'other');

-- 08c (row A-1): one category per chip, index-aligned.
ALTER TABLE branch_engine_settings
  ADD COLUMN comp_reason_chip_kinds TEXT[] NOT NULL
    DEFAULT ARRAY['guest_comp','remake_quality','remake_quality','guest_comp'];
UPDATE branch_engine_settings SET comp_reason_chip_kinds = (
  SELECT array_agg(CASE lower(c) WHEN 'late' THEN 'guest_comp' WHEN 'wrong item' THEN 'remake_quality'
                                  WHEN 'quality' THEN 'remake_quality' WHEN 'guest' THEN 'guest_comp' ELSE 'other' END
                   ORDER BY i)
  FROM unnest(comp_reason_chips) WITH ORDINALITY AS t(c, i));                                   -- C10 backfill
ALTER TABLE branch_engine_settings ADD CONSTRAINT comp_reason_chip_kinds_valid CHECK (
  cardinality(comp_reason_chip_kinds) = cardinality(comp_reason_chips)
  AND comp_reason_chip_kinds <@ ARRAY['staff_meal','owner_meal','guest_comp','remake_quality','other']);
-- 08c C11a (row A-2): Meal people, owner-managed, per tenant. The phone never leaves the cloud.
-- Cloud conventions (0018 / 0019): TEXT ids (ULID minted by the service), BIGINT ms times, owner writes FK owner_users.
CREATE TABLE meal_people (
  tenant_id       TEXT NOT NULL REFERENCES tenants (tenant_id),
  meal_person_id  TEXT NOT NULL,                                   -- ULID
  name            TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  phone           TEXT NOT NULL CHECK (phone ~ '^\+?[0-9]{7,19}$'),
  archived_at     BIGINT,
  created_by      TEXT NOT NULL,
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, meal_person_id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES owner_users (tenant_id, user_id)
);                                                    -- GET list and the snapshot read: by tenant_id (PK prefix)
-- config_audit entity 'meal_person' (the 0019 pattern; re-read the live list first, 01b D-5: last written by 0019).
ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user',
  'variant_group','stock_item','stock_item_branch','modifier_group','deal','deal_branch',
  'point','zone','billing_settings',
  'stock_item_unit','item_price','yield_profile',
  'recipe','recipe_version',
  'meal_person'));
-- release bump (0017 / MD-3 pattern): every branch's config_version + 1 so hubs receive the changes
UPDATE branches SET config_version = config_version + 1;
```

---

## §6. Commands, hooks, queries, events

Hooks and fixed reads in two hub batches, plus a small cloud batch (§6.8). No new hub command.

### Batch 1 — costing (writers)

#### 6.1 Bill-close appender `costOnBillClose(ctx, { bill_id, order_ids })` (`apps/hub/src/inventory/sale-cost/bill-close.ts`, registered through 05 Q-1)

| | |
|---|---|
| When | `CloseSplit` at the last open split, after `OrdersBilled` (C2) |
| Result | drafts; nothing in `CloseSplit`'s result |
| Failure | C2a: caught, logged, `[]` |
| Statements | **1 read**; folds: 1 per `OrderCosted` |

**Script:**
1. **Read 1** (one statement, CTEs): the bill's orders' lines with **no** `sale_line_costs` row:
   - `order_lines` (02b) `WHERE order_id IN (SELECT value FROM json_each(:order_ids))`, with `option_refs_json`, the parent deal line's `quantity`; for a remake, the **first original** (a bounded `WITH RECURSIVE` on `return_of`, depth ≤ 5), its parent deal line, and its live station-less `option_child` rows with their own `quantity` (C6);
   - **also** the weighed lines whose cost row's `quantity` differs from the live one **and whose placing open is the newest open, while `ctx.state.business_day.closed_at === null`** (C4a; the second condition is a bound flag, 0 statements);
   - `added_seq` from the line's own `order_lines` row (O-3; no `ItemAdded` read);
   - `remake`: for a line with `return_of` only, `EXISTS` an `ItemReturned` on its order stream whose `replacement_order_item_id` = the line (C14);
   - the placing day: from a `MATERIALIZED` CTE of the `BusinessDayOpened` seqs from the one below the lowest `added_seq` onward, joined by range (C17, C19; run 4 m-5). None → the line is skipped (C17, run 3 m-6).
2. Drop fix lines (`return_of` set and not a remake).
3. `inputs = memo(currentConfigEntry())` (C8).
4. Cost each line by C6: deal parts first, then their deal.
5. Group by `order_id`: one `OrderCosted` per order with ≥ 1 new line, `trigger: 'bill_close'`, `bill_id`; and one per order with ≥ 1 re-costed line, `trigger: 'weight_change'`, `bill_id` (C4a).
6. No line → `[]`.

| Edge | Answer |
|---|---|
| Split bill, 3 splits | Splits 1–2: nothing. Split 3 (last): one `OrderCosted` per order |
| Reopen → add a karahi → re-close | `OrderCosted` with only the karahi line; the others keep their first cost |
| Reopen → void a line → re-close | Nothing written (no uncosted line). The void is counted live (C12) |
| Takeaway paid first, food not cooked yet (05 QB-13) | Costed at the close. Cooking later changes nothing |
| Takeaway "addition after close" (05 #44e) | A new order with its own bill, costed at its own close |
| Held tablet round on the bill (05 S6b) | Costed with the bill |
| Weighed line voided before weighing | Costed with `quantity` null, money null, `partial` (C6) |
| Reopen → karahi weight 1 000 g → 1 500 g → re-close | `OrderCosted { trigger: 'weight_change' }` for that line at 1 500 g; the row is replaced (C4a) |
| Kitchen remake of a weighed karahi with raita as a station-less linked option | Costed from the original: its grams, its plain options and the raita child's own recipe; `costed` (C6) |
| Menu republished between ordering and paying | Costed with the new version (C5) |
| Inventory not configured | `OrderCosted`, every line `no_recipe`, cost 0 (C8) |
| A recipe version past the 3 kept | That line `partial` (08b) |
| Costing throws (bad stored JSON, a bug) | The bill closes; no `OrderCosted`; `sale_cost.failed`; the day close retries (C2a) |
| A line with no `BusinessDayOpened` below it | That line skipped, the rest of the order costed; `sale_cost.line_without_day` once per close (C17) |
| A draft fails `OrderCostedPayload` | That order dropped inside the try; the bill closes; `sale_cost.failed` (C2a) |
| An error that ended the transaction (`SQLITE_FULL`, `IOERR`) | Rethrown: `CloseSplit` fails as a whole, nothing committed; the retry starts clean (C2a) |
| The same `order_item_id` with a second `ItemAdded` on another order of the bill | One cost line: `order_lines` holds one row per id (C17) |

#### 6.2 Day-close appender `costOnDayClose(ctx)` (`apps/hub/src/inventory/sale-cost/day-close.ts`, `registerDayCloseAppender` after 05's)

| | |
|---|---|
| Failure | C2a: caught, logged, `[]`; the lines stay uncosted and show as uncovered (C17) |
| Statements | **1 read**; folds: 1 per `OrderCosted` |

**Script:**
1. **Read 1** (one statement, the §6.1 shape): the lines of `orders WHERE day_closed_at IS NULL` (this day's orders and carried ones; index `orders_not_day_closed`, §5.1) with no `sale_line_costs` row, with `added_seq`, the `remake` check and the placing-day subquery exactly as §6.1.
2. Drop fix lines. Cost by C6. One `OrderCosted` per order for new lines, `trigger: 'day_close'`, `bill_id: null`; one per order for re-costed lines, `trigger: 'weight_change'` (C4a).

| Edge | Answer |
|---|---|
| Order fully voided (cancelled) | costed; its voids count by disposition |
| `BillClosedEmpty` bill | its cancelled orders are costed here |
| Carried order (05 §6.25) | costed here under its placing day; billed on D+1 → its D lines are not costed again |
| Unpaid hand-over carried across several closes (05 QM-3) | costed at the first close only |
| A bill-close costing failed earlier today | those lines are costed here (the order has `day_closed_at` null until this close) |
| A live weighed line still unweighed (carried order) | costed with `quantity` null at D's close; weighed on D+1 → ignored, D is closed (Q-B) |
| A line added after D closed and before D+1 opened (refused by `SubmitOrder` today) | placing day = D (C17, the same rule as usage); logged `sale_cost.line_after_close` |
| No branch config (05 R-85 (2): the Z is skipped) | `OrderCosted` with `no_recipe`, `snapshot_hash: null`, `config_version: null` |

#### 6.3 `CompLine` widened (02b row O-1)

| | |
|---|---|
| Payload | `{ order_item_id, units, reason_code, note?, consumed_by?: string, consumed_by_kind?: 'staff' \| 'meal_person' }` |
| Checks | the existing ones, then C11 (`400 VALIDATION_FAILED { issues: [{ path: 'consumed_by', message }] }`; `404 STAFF_NOT_FOUND { staff_id }`; `404 MEAL_PERSON_NOT_FOUND { meal_person_id }`), then the line guard as today |
| Event | Every `LineComped` of the comp (cascade included) gets `comp_category`, `consumed_by` and `consumed_by_kind`. Approval: `values.consumed_by` / `consumed_by_kind` (default null); `apply` re-resolves the category from the config applied **at apply** and drops both when they no longer fit (C11) |
| Statements | unchanged (0 added) |

### Batch 2 — reads

#### 6.4 `theoreticalUsage(db, { business_day_id, count_seq_by_item })` (`apps/hub/src/inventory/usage.ts`)

**Read 1** (one statement): the day's bounds — `D.open_seq` = the seq of the `BusinessDayOpened` with `event_id = business_day_id`, and `next_open_seq` = the first `BusinessDayOpened` after it (or none), both on the `hub` stream (C17) — then the day's lines: `order_lines WHERE added_seq > :open AND added_seq < :next` with `:next` bound to the next open's seq, or to `9223372036854775807` when there is none, so the index range has **both ends** (`SEARCH … (added_seq>? AND added_seq<?)`; run 3 m-1), with:
- `units`, `removed_units`, `voided_units`, `comped_units`, `sale_unit`, `item_id`, `deal_id`, `line_kind`, `name`, `option_refs_json`, `parent_order_item_id`, `return_of`, `order_id`, `added_seq`;
- for a remake: the first original's `item_id`, `sale_unit`, `quantity`, `option_refs_json`, its parent deal's `quantity` (the same bounded `WITH RECURSIVE`); its linked children come from the stored `linked[]` with their quantities (C6);
- the parent deal's `quantity`;
- for a line with `return_of`: the `ItemReturned` `EXISTS` (C14);
- `sale_line_costs` (LEFT JOIN): `quantity`, `recipe_ids_json`, `line_cost_minor`, `cost_status`.

**Read 2:** the invoice lines of those lines: `invoices WHERE bill_id IN (SELECT DISTINCT bill_id FROM bill_orders WHERE order_id IN (SELECT value FROM json_each(:order_ids)))`, then `json_each(doc_json, '$.lines')` filtered to the day's `order_item_id`s, with `series` and `prices_include_tax` (run 2 N-3).

**Read 3:** the `ItemVoided` payloads (`order_item_id`, `units`, `disposition`) on the day's orders' streams: `events_stream` with `stream_type = 'order' AND stream_id IN (SELECT value FROM json_each(:order_ids)) AND event_type = 'ItemVoided'`. This is the one event-store pass (C19).

`:order_ids` is the distinct `order_id` set of read 1, bound as a JSON parameter (run 2 N-4): reads 2 and 3 never repeat read 1.

**Then, in memory:**
1. Drop fix lines (`return_of` set and no `ItemReturned`; C14).
2. Revenue per line = Σ `invoiceLineNet`, + sale − credit (C18).
3. For each non-deal line with a cost row: `usageShares` (C12 – C14), then `explodeUsage(inputs, line with its stored recipe ids, costed quantity for weighed lines)` (memoised by the C19 key; a remake explodes the returned line's item, options and `linked` children); add `usage × share / units` into the item's columns, as exact fractions, and OR the explosion's `partial_items` into item status (C17). A line with no cost row explodes nothing.
4. `sold_after_count` when `added_seq > (count_seq_by_item.get(item) ?? +∞)`.
5. Status and coverage by C16 and C17. `revenue_minor` = Σ line revenue, as a decimal string.

`CostInputs` = the current memo (08 v1.2: "a version id no longer in the **applied** snapshot → that line `partial`").

| Edge | Answer |
|---|---|
| Day with no lines | `items` empty, `coverage_bp` 10 000, `revenue_minor` "0" (reads 2 and 3 get an empty `:order_ids`) |
| A two-order seating, one bill | each invoice read once; each line's revenue once (N-3) |
| A remake whose costing failed | still a remake (`ItemReturned`), uncosted, uncovered, in `uncosted_lines` (n-6) |
| `business_day_id` unknown | the same empty answer (the caller, 08d, has already checked the day) |
| Day closed before 08c shipped, with sales | lines found, none costed → coverage 0, "Unreliable" |
| Day-close costing failed (C2a) | those lines uncosted → uncovered |
| Line costed `no_recipe` | contributes nothing; uncovered |
| Open day (lines not yet billed) | lines without a bill have no revenue and may have no cost row; 08d closes only closed days (S14) |

**Statements:** **3, fixed**, for any number of lines; work bounded as C19. Memo miss: 0.

#### 6.5 `GET /admin/queries/food-cost-days` (`view-reports`, hub admin session, 00 row H-1)

| | |
|---|---|
| Response | `{ days: [{ business_day_id, business_date, closed: boolean }] }`, newest first, **at most 62 days** (two per date on close → reopen → close days, 05 R-85) |
| Statements | **1:** the newest 62 `BusinessDayOpened` on the `hub` stream, each with `closed` = an `EXISTS BusinessDayClosed` before the next open (run 2 n-12) |

The list has no figures: figures need the day's three reads, and a list with figures would be one set of reads per day (run 1 YAGNI 4). A range view is 07's.

#### 6.6 `GET /admin/queries/food-cost-day?business_day_id=…` (`view-reports`)

| | |
|---|---|
| Rules | `business_day_id` missing → `400 VALIDATION_FAILED { issues: [{ path: 'business_day_id' }] }`; unknown → `404 BUSINESS_DAY_NOT_FOUND { business_day_id }`. An open day is answered with `closed: false` (figures move until it closes) |
| Response | `{ business_day_id, business_date, closed, cost_label: 'menu', totals: { revenue_minor, sold_cost_minor, comp_cost_minor, comp_by_category: Record<CompCategory, number>, void_waste_cost_minor, staff_meal_voided_cost_minor, fc_bp: number \| null, fc_all_bp: number \| null, coverage_bp, unreliable: boolean, uncosted_lines: number }, uncovered_top: [{ name, reason: 'item_no_recipe' \| 'option_no_recipe' \| 'partial_cost' \| 'no_cost_row', revenue_minor }], items: [{ item_id \| deal_id, name, line_kind, units_sold, revenue_minor, cost_minor, fc_bp, status }], comps: [{ order_item_id, name, units, comp_category, reason_code, consumed_by_name: string \| null, consumed_by_kind: 'staff' \| 'meal_person' \| null, cost_minor }], voids: [{ name, units, disposition, cost_minor }], returned: [{ name, units, reason_code, cost_minor }] }` |
| Computation | Each cost cell = Σ over lines of `line_cost_minor × figure / units`, as fractions, rounded **once** per cell. Deal headers are excluded from cost sums (their parts carry it); their revenue counts under the deal. Comp categories come from `compCategoriesOf`. **Deal rows (run 4 M-7):** an `items[]` row for a deal = the deal header's revenue **+ the sum of its parts' costs**; a `deal_part` line never makes an item row of its own. `comps[]` = one row per `LineComped` on a **non-deal-part** line; a deal header's row has `cost_minor` = Σ its parts' comp cost and the header's units. **`uncovered_top`** = the ten largest uncovered revenues of the day, grouped by item, with the first reason that applies (no cost row; item recipe missing; a plain option without a recipe; other partial), from rows already read (0 statements; owner Q-4). **`uncosted_lines`** = the day's lines (fix lines excluded; a remake is never a fix, C14) with no cost row or with `line_cost_minor` null (run 1 m-11, run 2 n-6). Cost cells sum **non-deal** lines only (C1). A null cost is never summed as 0: the line is uncosted (run 1 M-7). "Staff meals — voided" and "Staff meals — comped" are two cells side by side (run 1 m-4) |
| Statements | **5, fixed, all indexed (run 4 m-6):** §6.4's reads 1 and 2; read 3 widened to `event_type IN ('ItemVoided', 'LineComped')` (one event-store pass for voids and comps); returns via `bill_returns WHERE bill_id IN (read 2's bills)` (`bill_returns_bill`) joined to `bill_return_lines` by `return_id` (1); `staff_names` for staff eaters (1). Meal people's names come from the applied snapshot (0) |

**Client** (`apps/client/src/features/admin/food-cost/`): a list of days and a day detail.
- Every money figure is labelled **"Menu cost"** (I12). Sales are labelled **"Sales (by order day)"** with the C18 note.
- A day with `unreliable` shows **"Unreliable — recipes cover N % of sales"**.
- `fc_bp` null → "—". An open day shows "Day still open — figures will change".
- **"Why not covered"**: the `uncovered_top` list under the Unreliable mark, e.g. "Karahi (less spicy) — option has no recipe — Rs 12,400".

### 6.7 Event `OrderCosted` v1 — **frozen shape (owner OQ-1 (a), m-8, 2026-12-08)**

```typescript
// packages/events/src/events/order/OrderCosted.v1.ts — stream 'order', stream_id = order_id
export const OrderCostedPayload = z.object({
  order_id: z.string(),
  trigger: z.enum(['bill_close', 'day_close', 'weight_change']), // weight_change: a re-cost of lines already costed (C4a); latest wins
  bill_id: z.string().nullable(),                       // bill_close: the bill; day_close: null
  cost_basis: z.enum(['menu']),                         // C7: one basis per event
  config_version: z.number().int().nullable(),          // the applied snapshot's; null only with no config (§6.2)
  snapshot_hash: z.string().nullable(),
  lines: z.array(z.object({
    order_item_id: z.string(),
    line_kind: z.enum(['item', 'option_child', 'deal', 'deal_part']),
    parent_order_item_id: z.string().nullable(),        // deal_part → its deal unit; option_child → its line (as on ItemAdded)
    item_id: z.string().nullable(),                     // as on ItemAdded
    deal_id: z.string().nullable(),                     // as on ItemAdded
    sale_unit: z.enum(['piece', 'g', 'ml']),            // = ItemAddedPayload.shape.sale_unit: the unit of `quantity`
    units: z.number().int().positive(),                 // 02b §3.4 ledger units (piece = quantity; g / ml = 1; g / ml deal_part = deal qty): the unit of every later comp / void / return
    return_of: z.string().nullable(),                   // set only on a remake line (fix lines are never costed, C14)
    business_day_id: z.string(),                        // C17 placing day
    added_seq: z.number().int().positive(),             // order_lines.added_seq: the ItemAdded copy order_lines keeps (C17)
    quantity: z.number().int().nullable(),              // sale-unit quantity costed; null: no weight known
    recipe_version_ids: z.object({
      item: z.string().nullable(),
      options: z.array(z.object({ option_id: z.string(), recipe_version_id: z.string().nullable(),
        quantity: z.number().int().positive() }).strict()),             // the option quantity costed (run 4 m-7)
      linked: z.array(z.object({ item_id: z.string(), recipe_version_id: z.string().nullable(),
        quantity: z.number().int().positive() }).strict()),             // a remake's station-less linked children, at the child LINE's quantity (C6); [] otherwise
    }).strict(),
    // deal line: dealCost over its parts — informational, NEVER summed with the parts (sum non-deal lines only).
    line_cost_minor: z.number().int().nonnegative().nullable(),
    cost_status: z.enum(['costed', 'partial', 'no_recipe']),
  }).strict()).min(1),
}).strict();
```

Fixtures: dine-in bill close; deal with parts; weighed line; remake line with a linked child; weight change; day close with a null-quantity line; not configured. `sale_unit` reuses `ItemAddedPayload.shape.sale_unit`; `units` is the `order_lines.units` value at costing (run 3 m-4, m-5).

`LineComped` additive fields (02b O-1): `comp_category: z.enum(COMP_CATEGORIES).optional()`, `consumed_by: z.string().nullable().optional()`, `consumed_by_kind: z.enum(CONSUMER_KINDS).nullable().optional()`.

### Batch 3 — cloud (owner app)

#### 6.8 Meal people — `GET` / `POST /v1/admin/meal-people`, `PATCH /v1/admin/meal-people/:meal_person_id` (owner only, 01b B8)

| | |
|---|---|
| GET | `200 { data: { meal_people: [{ meal_person_id, name, phone, archived }] } }`, active first then by name; 1 statement |
| POST | `{ name, phone }` → `201 { data: { meal_person: … } }`. Script (the 08a write pattern, `modules/inventory/service.ts`): `withIdempotency` (key insert / stored response / prune), insert the row, `config_audit` (`entity 'meal_person'`, action `create`; `AuditEntity` in `apps/cloud/src/lib/config-audit.ts` gains it), tenant-wide bump (`lib/config-version.ts`: `owner_users` read, branches `FOR UPDATE`, update). **≈ 9 statements, pinned with the meter** like 08a's (targeted check m-2). An owner who misses a branch of the tenant → `403 PERMISSION_DENIED { reason: 'tenant_wide_write' }` (the 08a rule) |
| PATCH | `{ name?, phone?, archived? }` (at least one) → `200`. `withIdempotency`, row read `FOR UPDATE`, update, `config_audit` (action `update`, `archive`, or `restore` for `archived: false`), tenant-wide bump. **≈ 10 statements, pinned with the meter.** Unknown → `404 MEAL_PERSON_NOT_FOUND`; `403 tenant_wide_write` as POST |
| Validation | name 1–60 after trim; phone `^\+?[0-9]{7,19}$` after removing spaces and dashes; else `400 VALIDATION_FAILED` with `path` `name` / `phone` |
| Errors | `401`, `403 PERMISSION_DENIED` (not the owner; `reason: 'tenant_wide_write'`), `404 MEAL_PERSON_NOT_FOUND`, `400 VALIDATION_FAILED` |
| Routes | Added to `ROUTE_CASES` and the cross-tenant test list (08 Part A AD-3) |
| Privacy | The phone is returned only here, to the owner. It is never in the snapshot, an event, a log line or a device |

---

## §7. Cross-cutting (this part only)

| Item | Rule | YAGNI check |
|---|---|---|
| Logging | `sale_cost.costed { trigger, orders, lines, partial, no_recipe, ms }` at info, once per hook call. `sale_cost.failed { trigger, bill_id, code }` at error (C2a). `sale_cost.inputs_built { snapshot_hash, items, dropped }` once per apply. `sale_cost.line_after_close`, `sale_cost.line_without_day` and `sale_cost.consumer_dropped` at warn. No payload values, no names, no phone numbers | Needed to see the pilot's coverage and failures without a DB |
| Failure isolation | C2a: the hooks read only, validate their drafts inside the try, then return them; any error → `[]`, except an error that ended the transaction → rethrown | A costing bug must never stop a payment or a Z; a disk error must never half-commit a close |
| Concurrency | Single writer. The hooks run inside the closing transaction, so "has no cost row" and the insert are one atomic step. A command retry is idempotent by `command_id` | No lock beyond the writer |
| Rebuild | `reset` + replay gives byte-equal rows (test 22) | — |
| Memory | One `CostInputs` memo, rebuilt after each apply | — |
| Privacy | `consumed_by` is a staff or meal-person id; names only at read (`staff_names`, the snapshot's `meal_people`); the phone stays in the cloud (C11a). It reaches staff sockets with `LineComped` through 02b's existing `LineComped` audience (`registerLineCompedAudience`): an id, no name, accepted (run 2 n-13). `OrderCosted` reaches no device (§4.3) | — |

---

## §8. Client contract

1. **Owner app — Settings → Ordering → Comp reasons:**
   - each chip row gains a "Kind" select with the five labels of row A-1, in English and Urdu (urdu-todo);
   - saving sends `comp_reason_chips` and `comp_reason_chip_kinds` together (01b B-1).
2. **Staff comp dialog** (02b O-2): after an **Owner meal** chip, "Who ate?" is **required** and lists the active Meal people; after a **Staff meal** chip it is optional and lists every staff member, with or without a PIN (search by name). The approval card is unchanged.
3. **Owner app — Settings → Meal people** (§6.8): list, add (name + phone), edit, archive; a note "Phone numbers stay in your account; they are not sent to the restaurant's devices".
4. **Hub admin — Food cost** (00 H-1; §6.5, §6.6):
   - day list, then day detail;
   - "Menu cost" and "Sales (by order day)" labels with the C18 note;
   - the "Unreliable" mark;
   - "Why not covered" list (`uncovered_top`);
   - comps grouped by category, with the eater's name for meals;
   - voids by disposition; "Staff meals — voided / comped" side by side;
   - returned after the bill.

No offline queue change.

---

## §9. Error catalogue additions

| Code | Status | `details` | Condition |
|---|---|---|---|
| `BUSINESS_DAY_NOT_FOUND` | 404 | `{ business_day_id }` | §6.6; also 08d (08d-rc m-9) |
| `MEAL_PERSON_NOT_FOUND` | 404 | `{ meal_person_id }` | `CompLine` (C11), §6.8 |

**Existing codes, with the Foundation §6.2 shape:**
- `400 VALIDATION_FAILED { issues: [{ path, message }] }` with `path` a dotted string: `'consumed_by'` (C11), `'comp_reason_chip_kinds'` (B-1), `'business_day_id'` (§6.6), `'name'` / `'phone'` (§6.8).
- `404 STAFF_NOT_FOUND { staff_id }` from `CompLine` (C11).

Appended to F §6.2 and `@pos/domain/src/errors.ts` (row F-1).

---

## §10. Tests

### 10.1 Pure (`packages/domain/src/inventory/sale-cost.test.ts`, `comp-categories.test.ts`)

| # | Case |
|---|---|
| 1 | `usageShares`: piece line 5 units, 1 removed, 1 voided (wastage), 1 comped → sold 2, comp 1, void_waste 1; a later void of 3 takes the comped unit last (02b §3.4); remake line: all live → comp; disposition `other` → void_waste; `moved` / `null` → nothing |
| 2 | `invoiceLineNet`: exclusive (base − discount); inclusive (base − discount − Σ tax); a partial-return credit leaves a line within ±1 minor of the exact net (re-spread, C18) |
| 3 | `compCategoriesOf`: comps `guest_comp` 2 then `staff_meal` 1, `comped_units` 2 → the staff-meal unit trimmed (latest first, 08c convention); 0 → empty |
| 4 | C9 resolution: `trim(lower())` match, the first of two duplicate labels wins; the `'other'` chip → other; renamed chip → other; absent `comp_reason_chip_kinds` → other |
| 5 | Coverage: revenue 0 → 10 000; 82 % covered → 8 200 and `unreliable`; a deal is covered only when every part is costed; an uncosted line with revenue is uncovered; `divRound` once |
| 6 | Cost cell rounding: three lines of 1/3 minor each sum to 1, rounded once (not 0); a null cost is not summed and counts in `uncosted_lines` |

### 10.2 Hub integration (`apps/hub/test/inventory/sale-cost.int.test.ts`, `usage.int.test.ts`, `food-cost.int.test.ts`)

| # | Case |
|---|---|
| 7 | Dine-in bill: karahi ×2 (per_unit recipe) with raita (plain option with a recipe, read from `option_refs_json`), naan (no recipe): last `CloseSplit` appends `OrderCosted { trigger: 'bill_close', bill_id, cost_basis: 'menu' }` after `OrdersBilled`, same transaction; `item_id` / `deal_id` set; costs equal `plateCost` rounded once; naan `no_recipe`; karahi `costed` with the raita usage present (fails if read from `options_json`) |
| 8 | Split bill (3 item splits): splits 1–2 append no `OrderCosted`; split 3 one per order; seating with 2 orders → 2 events |
| 9 | Reopen → add → re-close: one `OrderCosted` with only the new line. Reopen → void → re-close: none. First costs unchanged after a republish in between (C4). **Same-day reopen → weight 1 000 g → 1 500 g → re-close:** one `OrderCosted { trigger: 'weight_change' }`, the row replaced, usage at 1 500 g; **cross-day reopen** (D's bill on D+1) → weight change → re-close → **no** re-cost, D's cost and usage unchanged; **D closed and D+1 not yet opened: reopen → weight change → re-close → no re-cost** (spot check N-1); a carried order weighed on D+1 → unchanged (C4a, Q-B) |
| 10 | Deal ×2 with a g part: parts costed with `deal_qty` = 2, before the deal; deal line = `dealCost`, ids `{ item: null, options: [] }`; all parts `no_recipe` → deal `no_recipe` |
| 11 | Weighed karahi (g, per_measure): costed by the `LineWeightSet` grams; usage reads `sale_line_costs.quantity` |
| 12 | `BillClosedEmpty`: no `OrderCosted` at the close; the day close costs the orders |
| 13 | Day close: carried order, open order, fully voided order → one `OrderCosted` each (`trigger: 'day_close'`) after `ZReportIssued`, before `BusinessDayClosed`; already-costed orders absent; billed on D+1 → nothing for D's lines; a line added on D+1 → `business_day_id` = D+1 |
| 14 | No placing day: an order with one line below the first `BusinessDayOpened` and one after → only the second costed, `sale_cost.line_without_day` once, no `sale_cost.failed` (m-6). Null quantity: a weighed line voided before weighing (bill close) and a live unweighed line of a carried order (day close) → `partial`, money null; `LineWeightSet` **after its placing day closed** → no second cost, usage still adds nothing, its items `partial`, `uncosted_lines` counts it (Q-B); weighed while the placing day is still open → re-costed at the next costing point (C4a) |
| 15 | Not configured: `OrderCosted` with every line `no_recipe`, cost 0; coverage 0 when revenue > 0. No branch config: `snapshot_hash` / `config_version` null. **A day closed before 08c (no cost rows) with sales → coverage 0, `unreliable`** |
| 16 | Kitchen returns: fix (no `ItemReturned`) → not in `OrderCosted`, not in usage; remake (`ItemReturned` names it) → costed with `return_of` set, all live units in `comp`; **a remake of a weighed karahi → `costed`, quantity = the original's grams (M-1); karahi ×2 with a station-less linked raita ×1 → the remake costs **2** raitas, `linked[0].quantity` = 2 (targeted check M-2); a remake of a remake of a weighed karahi → costed from the first original's grams (m-1); a remake of a g deal part → costed with the original's parent `deal_qty`**; original stays `sold`; original comped `remake_quality` → its units in `comp` too; a remake with no cost row → in `uncosted_lines`, not dropped (n-6) |
| 17 | `ItemsReturned` after close: returned units stay `sold`; revenue drops by the partial credit's net |
| 18 | Revenue from `invoices.doc_json`: inclusive and exclusive bills; discount; a reopen (full credit + re-issue) nets to the new invoice; a 2-split item plan sums both invoices' lines; service charge excluded; **a seating with 2 orders and 1 bill → each line's revenue once, Σ = the invoices' line nets (N-3)**; a carried part-paid bill: no revenue until its last close (n-9) |
| 19 | Dispositions: wastage → void_waste, other → void_waste, staff_meal → staff_meal, moved → excluded, null (unstarted part) → excluded; deal void with per-line dispositions (04 V3) |
| 20 | Attribution: a line placed on D, comped and voided on D+1 → counted in D; a carried order's D+1 line → D+1; two business days on one date (close → reopen → close) are two separate line sets; a line added between D's close and D+1's open → D in both `OrderCosted` and usage (n-5). **Duplicate `ItemAdded`:** a second `ItemAdded` with the same id on another order of the same bill, same day → one cost line, usage and revenue once (N-2) |
| 21 | `sold_after_count`: count seq between two lines → only the later line's sold + comp; item absent from the map → 0. **Memo key (M-4):** two karahi lines, same recipe, raita ×1 and raita ×2 → different raita usage; two g deal parts with the same grams and different deal quantities → different option usage |
| 22 | Rebuild: `reset` + replay of a day (bill closes, reopen, returns, day close) gives byte-equal `sale_line_costs`; a republish before the rebuild changes nothing |
| 23 | Explosion through cooked stock: a paye plate drawn from PAYE-COOKED explodes to raw paye + ghee through the current batch recipe (R-b); a version id past the 3 kept → that line `partial`, coverage drops, item status unchanged (m-14); **beef's yield archived → beef in `partial_items`, beef's status `partial` (P-5, 08d-rc M-3)** |
| 24 | Statement counts (db spy, the 05 / 08d pattern; handler statements and folds counted separately): `CloseSplit` last split = 05's 13 + 1 read (14), folds + n `OrderCosted`; an earlier split = 13, no fold added; `CloseBusinessDay` + 1 read, + n folds; `theoreticalUsage` = 3 for 1 line and for 500 lines, read 1 uses `order_lines_added_seq` with both bounds, `(added_seq>? AND added_seq<?)` (EXPLAIN QUERY PLAN) and reads 2–3 take `:order_ids` (no range sub-select); `SubmitOrder` + 1 checkpoint update only, no 08c fold, `order_lines` statement count unchanged with `added_seq` set |
| 25 | Memo: warmed in `onCommit` with the hook's `next` config (the object the poller swaps in), so the first close after an apply finds it — fails if warmed from `currentConfigEntry()` (T-1); not inside the first close; two bill closes → no `buildCostInputs` in either; boot builds once; a `buildCostInputs` that throws in the warm-up → the apply stays committed, the command answers 200, logged, the next close builds lazily (n-3) |
| 26 | `CompLine` + who ate: staff-meal chip + a **no-PIN** staff id → `LineComped { comp_category: 'staff_meal', consumed_by, consumed_by_kind: 'staff' }` on the line **and on every cascaded part / child**; owner-meal chip **without** a person → 400 (path `consumed_by`); owner-meal chip + an active meal person → `consumed_by_kind: 'meal_person'`; an archived or unknown person → `404 MEAL_PERSON_NOT_FOUND`; a staff id with kind `meal_person` → 400; guest chip + `consumed_by` → `400 { issues: [{ path: 'consumed_by' }] }`; unknown staff → `404 STAFF_NOT_FOUND`; approval: `values.consumed_by` kept; chip re-categorised to `other` between raise and apply → `comp_category: 'other'`, `consumed_by` and kind `null`, approval succeeds, `sale_cost.consumer_dropped`; a stored request without `consumed_by` parses (null) |
| 27 | Older `LineComped` without the fields parses; the report reads it as `other`, no eater |
| 28 | **Failure isolation:** a bill-close appender that throws → `CloseSplit` 200, bill closed, no `OrderCosted`, `sale_cost.failed`; the day close then costs those lines. A draft that fails `OrderCostedPayload` → `CloseSplit` 200, that order not costed, `sale_cost.failed`. A day-close appender that throws → `CloseBusinessDay` 200, `ZReportIssued` and `BusinessDayClosed` written, lines uncovered. **An error that ended the transaction** (simulated: the read throws after `ROLLBACK` / `inTransaction` false) → rethrown, `CloseSplit` fails, no invoice and no command row committed; the retry issues exactly one invoice (N-1) |
| 29 | Deal rows (M-7): a deal of 2 parts → one `items[]` row with the deal's revenue and the parts' cost, no part rows; a deal comp → one `comps[]` row with the parts' comp cost. `uncovered_top`: a karahi with "Less spicy" (no option recipe) → reason `option_no_recipe`; after an empty recipe is published for it → covered. `food-cost-days`: close / reopen / close on one date → 2 rows; newest first; at most 62 days; `view-reports` required (403 without; a `requires_approval` grant is served); 1 statement. `food-cost-day`: totals, FC % and FC % all, comp by category with eater names, voids, returned, deal revenue under the deal and cost from parts, staff meals voided / comped as two cells; an owner meal shows the meal person's name (from the snapshot), an archived person's too; missing id → 400 with `issues`; unknown id → `404 BUSINESS_DAY_NOT_FOUND`; open day → `closed: false`; 5 statements, `bill_returns_bill` used |
| 30 | Concurrency: a `CloseSplit` and a `CloseBusinessDay` racing — single writer: whichever commits first costs the lines; the other finds them costed (no duplicate rows, no second `OrderCosted` for a line) |

### 10.3 Cloud (`apps/cloud/test/settings/comp-chip-kinds.int.test.ts`)

| # | Case |
|---|---|
| 31 | Migration: a branch with the old 5-label default → "Other" removed, 4 categories; a branch with only "Other" → the new default; custom chips "Staff khana", "Late" → `other`, `guest_comp`; **a branch row inserted with every default (the `issue-registration-code.ts` insert) passes the CHECK**; CHECK refuses a length mismatch and an unknown category; release bump raises `config_version` |
| 32 | Settings PATCH: chips + kinds of equal length saved and delivered in `engine_settings`; length mismatch → `400 { issues: [{ path: 'comp_reason_chip_kinds' }] }`; chips without kinds → unchanged labels keep their kinds, new labels `other`, +1 read pinned; `snapshot-v4` fixture updated (n-10) |
| 37 | Meal people endpoints: owner adds "Abbu" +923001234567 → 201, statement count pinned with the meter, a `config_audit` row with `entity 'meal_person'`, every branch's `config_version` + 1; the snapshot carries `{ meal_person_id, name, active }` and **no phone**; archive → `active: false` in the snapshot, the picker hides it; a non-owner → 403; bad phone → 400 path `phone`; unknown id → 404 `MEAL_PERSON_NOT_FOUND`; an owner missing a branch → 403 `tenant_wide_write`; the migration runs on a database at the base (FK types, CHECK) |
| 38 | Hub snapshot: `meal_people` and `comp_reason_chip_kinds` absent → empty / all `other`; an unknown category value from a newer cloud → read as `other`, the apply succeeds (m-1) |
| 36 | Hub migration O-3: after the refold every stored line has `added_seq` = the seq of the `ItemAdded` copy `order_lines` keeps; a new line gets it from the live fold; a duplicate `ItemAdded` leaves it unchanged |

### 10.4 Schema, client, perf

| # | Case |
|---|---|
| 33 | `OrderCosted` v1 fixtures parse; `.strict()` refuses an unknown field; `lines` min 1; `cost_basis` only `'menu'`; registered in `@pos/events`; the engine replay lists do not contain it; **no device audience receives it** (no frame for `OrderCosted`) |
| 34 | Owner app chips editor: "Kind" select per chip, saved together; Urdu labels present (urdu-todo). Staff comp dialog: "Who ate?" required after an owner-meal chip (Meal people), optional after a staff-meal chip (PIN and no-PIN staff); sends `consumed_by` / `consumed_by_kind`; approval card unchanged. Owner app Meal people page: add, edit, archive, the privacy note |
| 39 | Revenue with mixed-class invoices (per-mode tax rates, `spreadLineTaxes` parts): each line's net once, Σ = the invoice's line nets (run 4 check 1) |
| 35 | Hub admin Food cost: side-nav entry and home tile shown only when `permissions['view-reports']` is true (`allowed` or `requires_approval`; false for `not_granted`) (00 H-1); list, detail, "Menu cost", "Sales (by order day)" note, "Why not covered" list, "Unreliable — recipes cover 82 % of sales", "—" when revenue 0, "Day still open". **`test:perf` (owner machine only, not the gate):** 40-line bill last `CloseSplit` with costing ≤ +10 ms p95 over the same close without the appender, warm memo and cold memo; **on the pilot box (task-28 style, not the dev laptop):** `theoreticalUsage` on the 03a peak day ≤ 50 ms, recorded as read 1 / read 2 / read 3 / in-memory step, (C19; N-4); `CloseBusinessDay` on the peak day with 08c registered, recorded against the same close without it |

### 10.5 Acceptance (story → test)

| Story / ruling | Rule | Tests |
|---|---|---|
| R39-C6 bill-close snapshot | C1, C2 | 7, 8, 33 |
| R39-C6 day-close appender | C3 | 12, 13, 14 |
| R39-C6 config at close (simplification) | C5 | 9 |
| Owner Q-C: costing never blocks a close | C2a | 28 |
| R39-C5 comp categories + who ate; owner Q-5 meal people | C9 – C11a | 3, 4, 26, 27, 31, 32, 34, 37, 38 |
| R39-C10 void waste from disposition | C13 | 19 |
| R39-C11 only tracked food is "moved" | C13 (04 V3) | 19 |
| D12 comps / staff meals are usage; remake both consumed | C12, C14 | 1, 16 |
| S12 / R-c contract | C12 – C17 | 15, 19 – 21, 23, 24 |
| Owner Q-A / Q-B / Q-2 / Q-3 / Q-4 | C4a, C6, C16 – C18 | 9, 11, 14, 16, 20, 21, 29 |
| FC % ex-tax by `prices_include_tax` | C18 | 2, 18, 29, 39 |
| R39 "unreliable below 95 %" | C17, C18 | 5, 15, 35 |
| No work on the order path | C19 | 24, 35, 36 |
| One `ItemAdded` per line, one placing-day rule | C17, O-3 | 20, 36 |

---

## §11. Build order

Build after 08b (merged) and before 08d-2. 08d-1 and 08c may run in parallel: they share only migration numbers, re-taken at merge.

1. **Foundation F-1** (`errors.ts` + §6.2), `COMP_CATEGORIES`, pure `sale-cost.ts`. Cites §4.4, C9, C12, C17, C18. Tests 1–6.
2. **`OrderCosted` v1 schema + fixtures**; **02b O-1 (1)** `LineComped` optional fields. Cites §6.7. Tests 27, 33.
3. **Cloud migration (A-0 + A-1 + `meal_people`, release bump SQL) + 01b B-1 settings wire** (three PATCH shapes, typed and generic PATCH, `snapshot-v4` fixture) + snapshot keys `comp_reason_chip_kinds`, `meal_people` (A-2; hub schemas loose, m-1). Cites §5.2, C10, C11a. Tests 31, 32, 38.
3b. **Cloud Meal people endpoints** §6.8 + owner app Meal people page. Cites C11a, §6.8. Tests 37, 34 (page part).
4. **Hub migration (incl. 02b O-3 `added_seq` + refold, `orders_not_day_closed`) + `sale_cost` projection + `CostInputs` memo** (`apps/hub/src/inventory/sale-cost/projection.ts`, the module-08 memo `apps/hub/src/inventory/inputs.ts` shared with 08d (08d Dp-22), `orders/projection.ts` `applyAdded`). Cites §5.1, C8, C17. Tests 22, 25, 36.
5. **Costing core** `costLines(inputs, rows)`: deal parts before their deal, fix lines dropped, null quantity, remake from the returned line with linked children, weight-change re-cost; 08b P-5 `partial_items` (additive, in `costing.ts`). Cites C4a, C6, C14, C16, P-5. Tests 9 (weight part), 10, 11, 14 (cost part), 16 (cost part), 23.
6. **05 Q-1 hook list** + `costOnBillClose` + C2a; Q-2 counts. Cites §6.1, C2, C2a. Tests 7, 8, 9, 24 (close part), 28 (bill part), 30.
7. **`costOnDayClose`** + C2a; A-3. Cites §6.2, C3. Tests 12, 13, 14, 15, 28 (day part).
8. **02b O-1 (2)–(4)** `CompLine.consumed_by` / `consumed_by_kind` (staff with and without PIN, meal people from the snapshot), category stamping on every cascaded line, apply re-check. Cites §6.3, C9, C11. Test 26.
9. **`theoreticalUsage`** + report queries + 00 H-1 server part. Cites §6.4 – §6.6, C12 – C18. Tests 16, 17, 18, 19, 20, 21, 23, 24 (usage part), 29.
10. **Clients:** owner chips editor (A-1), comp dialog (O-2), hub admin Food cost page and nav (§8, H-1). Tests 34, 35 (UI part). Then the `test:perf` cases on the owner's machine.

**11 tasks** (3b added). 0 new hub commands, 2 hub queries, 2 hooks, 1 widened command, 1 hub table + 1 02b column, 1 cloud migration, 3 cloud endpoints.

---

## §12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done

- Tests 1–39 green in the gate; test 35's `test:perf` lines run once on the **pilot box** (task-28 style, real disk). If the `theoreticalUsage` budget fails, the owner rules the C19 fallback before 08d-2 ships. **If the pilot box is not there when 08c is otherwise done**, the row runs on the owner's machine (recorded as such), 08c merges, and the pilot-box run moves to 03a task 28's on-site check before go-live; 08d-2 is not switched on at the branch until it passes.
- No engine test edited.
- 05's and 01a's pinned statement / event-list tests updated only with comments naming Q-2 / A-3.
- Every §4.5 row applied on the next free versions **at approval**, with markers in every named section (run 4 M-5); this part replaces Part C in the module 08 file's next version.
- **Hand check, once, on a pilot day with no carried order, no cross-day reopen and no later return:** on a day with **no credit**: with exclusive prices, the Food cost revenue = the Z's `sales.net_minor` (it already excludes the service charge, `packages/domain/src/billing/report.ts:399`); with inclusive prices, = Z `sales.net_minor` − (Z tax rows − the service charge's tax rows). On any other day a difference is expected and is explained by the C18 note (run 1 M-8, run 4 m-8).
- 08d-2 can call `theoreticalUsage` with the R-c signature unchanged (type test).

### 12.2 Endpoint / hook checklist

| § | Command / query / hook | Codes |
|---|---|---|
| 6.1 | bill-close appender (inside `CloseSplit`) | none of its own (C2a: catches, logs, returns `[]`) |
| 6.2 | day-close appender (inside `CloseBusinessDay`) | none of its own (C2a) |
| 6.3 | `CompLine` (widened) | existing + 400 (`issues` path `consumed_by`), 404 `STAFF_NOT_FOUND`, 404 `MEAL_PERSON_NOT_FOUND` |
| 6.8 | cloud Meal people GET / POST / PATCH | 200 / 201, 400, 401, 403, 404 `MEAL_PERSON_NOT_FOUND` |
| 6.5 | `GET /admin/queries/food-cost-days` | 200, 401, 403 |
| 6.6 | `GET /admin/queries/food-cost-day` | 200, 400, 401, 403, 404 |
| — | Owner settings PATCH (01b §6.10, widened) | existing + 400 (`issues` path `comp_reason_chip_kinds`) |

### 12.3 Owner decisions (all answered 2026-12-08, "all rec")

| # | Question | Answer |
|---|---|---|
| OQ-1 ⚠️ | `OrderCosted` shape | (a) one event per order, frozen as §6.7 (with m-8 `item_id` / `deal_id`; without `unit_cost_minor` and per-line `cost_basis`) |
| OQ-2 ⚠️ | Re-cost on reopen / carry | (a) once per line (C4), except a weight correction (C4a, run 4 Q-2) |
| OQ-3 | Remake line's usage column | (a) `comp` |
| OQ-4 | Fix line | (a) excluded |
| OQ-5 | Returns after the bill | (a) stay `sold`; revenue drops by the credit |
| OQ-6 ⚠️ | Where the comp category lives | (a) parallel array, stamped on `LineComped` |
| OQ-7 | Default meal chips | (a) none; no owner-app hint |
| OQ-8 | `consumed_by` | (a) staff id, meal categories only, optional |
| OQ-9 | Config at bill close | (a) kept for the pilot (§12.4) |
| OQ-10 | Late comp / void / weight on a D line | (a) stays with D (a weight after the costing: C4a while D is open, ignored after D closed) |
| OQ-11 | Checkpoint update per append | (a) accept (C19) |
| OQ-12 | FC % figures | (a) two: FC % and FC % all |
| Q-A | FC % day | the order's (placing) day; note against the Z |
| Q-B | Weight entered after costing | ignored once the line's placing day is closed; before that, C4a (run 4 Q-2) |
| Q-C | Costing failure | the close goes through; lines uncosted (C2a) |
| Q-D | Field name | `comp_category` (UI "Kind") |
| Run 4 Q-1 | Re-apply on the next free numbers | yes (at approval) |
| Run 4 Q-2 ⚠️ | Weight changed after costing | (a) re-cost, `trigger: 'weight_change'` (C4a), **only while the line's placing day is open**; Q-B unchanged (targeted check M-3, rec (a)) |
| Run 4 Q-3 ⚠️ | Remake costed from | (a) the returned line, with its weight, options and linked children (C6) |
| Run 4 Q-4 | Coverage with recipe-less options | (a) strict, made visible (`uncovered_top`) |
| Run 4 Q-5 | Who ate | owner meal **requires** a person from the owner's **Meal people** list (name + phone, phone cloud-only, room for a later WhatsApp slice); staff meal optional, PIN and no-PIN staff |
| Run 4 Q-6 | Pilot cuts | **none** (owner: "kuch nahi katna") |

No open question remains.

### 12.4 Deferred until needed

| Item | Why not now |
|---|---|
| Deal cost range, suggested price, restatement of past sales | POST (R39, owner) |
| `cost_basis: 'mwa'` (today's cost on sale lines) | C7; MWA exists for 5 A-items only. A new event version |
| Costing at the order's placing config (`0040_config_applied`, as `pricing.ts` already does) | OQ-9; pilot simplification R39-C6 |
| Range report, comp by category over a month, per-staff meal report | 07; `consumed_by` and `comp_category` are enough to build them |
| Cloud copy / owner-app Food cost report | Needs 06 sync; 07 |
| "For {name}" on the approval card | Needs a 01d change (run 1 M-5); the report shows the name |
| **WhatsApp message to a meal person** (owner 2026-12-08: its own slice) | Needs a cloud sender (WhatsApp Business API, templates, cost) and 06 sync; 08c keeps the room: `consumed_by_kind`, cost per line, the phone in `meal_people` (§4.3) |
| Second costing of a line weighed after its placing day closed | Q-B |
| A category change on an existing `LineComped` | Categories are stamped facts; a wrong one is fixed in config for the future |

### 12.5 Code-vs-spec findings on `module-02b-tk`

| # | Finding | Status |
|---|---|---|
| G-1 | No `SaleCompleted`; `OrdersBilled` only at the last split close, not on `BillClosedEmpty` | C2, C3 |
| G-2 | Kitchen returns and returns after the bill are not in 08 v1.2 S12 | C14, C15, row P-4 |
| G-3 | `orders` has no `business_day_id`; `business_date` is not unique per day | C17: the day comes from event seq |
| G-4 | Hub `0040_config_applied` keeps the applied-config history | C5, §12.4 |
| G-5 | 08d's planned migration numbers were stale | closed: both slices take the next free number at PR time (§5; 08d plan updated) |
| G-6 | ~~The holder exposes no hash~~ — wrong in v0.1: `currentConfigEntry().snapshotHash` exists | closed (row A-2 deleted) |
| G-7 | Cloud `0009` chips default still has "Other"; 01a v2.4.4's migration was never written | closed by row A-0 and test 31 |
| G-8 | Inclusive `base_minor` is gross; line taxes are the included tax | confirmed by run 1; closed; test 18 kept |

### 12.6 Self-review against the README approval checklist

| Line | ✓ | Note |
|---|---|---|
| §1 Header, depends with versions, stories, scope, inherits F v1.18 | ✓ | re-based on `c23902199` |
| §2 Existing architecture | ✓ | return mode (B-2), `option_refs_json` (M-1), `day_closed_at`, holder hash, duplicate `ItemAdded` (N-2), event-store indexes |
| §3 Domain rules | ✓ | C1 – C19 + C2a, outcome table, timeline |
| §4 Contracts | ✓ | R-c signature verbatim; §4.5 has 00, 01a A-0, P-4; no 01d |
| §5 Data model, index per query | ✓ | `order_lines_added_seq` (§6.4 read 1), `orders_not_day_closed` (§6.2); `sale_line_costs` by PK; their order-path entries stated (C19) |
| §6 Phase 3 format, batches | ✓ | 2 batches |
| §7 Cross-cutting, YAGNI | ✓ | failure isolation |
| §8 Client contract | ✓ | |
| §9 Error catalogue | ✓ | F §6.2 `issues[]` shape |
| §10 Tests incl. concurrency, acceptance | ✓ | 39 |
| §11 Build order | ✓ | 10 tasks, deal parts before the deal |
| §12 DoD, checklist, OQ, deferred | ✓ | DoD hand check on a clean day |
| No N+1, fixed statements | ✓ | count fixed and work bounded (C19, N-4) |
| R26 every change listed | ✓ | |
| Build only what the spec asks | ✓ | run 1 YAGNI 1 – 6 applied |

### 12.7 Changelog

| Version | Change |
|---|---|
| v0.6 (2026-12-08) | **Spot check** (`docs/reviews/08_v1.4_spot_check.md`) folded in the same draft: **N-1** C4a / §6.1 read 1 = the placing day is the **current open day** (newest open and `closed_at` null), test 9 gap case; n-2 `restore`; n-3 phone wording. **Targeted check of 08 v1.4** (`docs/reviews/08_v1.4_targeted_check.md`). **M-1** `meal_people` with TEXT ids, BIGINT ms, FK `owner_users`; `config_audit` entity CHECK + `AuditEntity` gain `'meal_person'`; test 37. **M-2** linked children at the child line's quantity; test 16. **M-3** C4a only while the placing day is open; Q-B as ruled; §3.2, §3.3, §6.2 edge, tests 9, 14. **m-1** remake chains by bounded `WITH RECURSIVE`, parent deal; test 16. **m-2** Meal people statements metered (≈ 9 / ≈ 10), `tenant_wide_write`, `ROUTE_CASES`. **m-6** one-day `CloseDailySheet` wording, perf row. **m-10** "today" numbers dropped. **n-1** markers "08c v1.1". **n-2** H-1 exports `requireViewReports`; C2a upsert. **n-3** cite |
| v0.5 (2026-12-08) | **Run 4 fixes** (`docs/reviews/08c_v1.0_hostile_run4.md`) and owner answers of 2026-12-08. **B-1** v1.0's applications withdrawn; re-based on `c23902199`; §4.5 applied at approval on the then-free numbers. **M-1 / M-2 (Q-3)** remake costed from the returned line (weight, options, `deal_qty`, station-less linked children in `recipe_version_ids.linked`); §2 rows; test 16. **M-3 (Q-2)** C4a `trigger: 'weight_change'`, fold upsert for that trigger; Q-B narrowed; tests 9, 14. **M-4** memo key with option quantities and `deal_qty`, whole-line value; test 21. **M-5** markers in every named section; H-1 into M89's body; B-1 names §6.10's statement line. **M-6 (Q-4)** `uncovered_top` with reasons; client list. **M-7** deal item rows and deal comp rows defined; test 29. **m-1** loose hub schemas; test 38. **m-2** `trim(lower())`, first match. **m-3 / Q-5** staff with and without PIN; owner meal requires a **meal person** — new C11a, cloud table `meal_people`, §6.8 endpoints, snapshot key (A-2), `consumed_by_kind`, `MEAL_PERSON_NOT_FOUND`; tests 26, 37. **m-4** no recipe beats no quantity. **m-5** materialised placing-day CTE. **m-6** §6.6 5 statements, one event pass, `bill_returns_bill`. **m-7** option quantity in `recipe_version_ids`. **m-8** DoD formula. **m-9** cites re-taken; `requireViewReports` exported. **m-10** three PATCH shapes. **08d recheck:** M-3 → row P-5 `partial_items`, C17; m-9 one unknown-day code; m-10 staff-meal label in §4.3; Q-2 one-day period in §4.3. **Q-6** nothing cut. 10 → 11 tasks, 36 → 39 tests |
| v0.4 (2026-12-08) | **Targeted check fixes** (`docs/reviews/08c_v0.3_targeted_check.md`). **T-1** memo keyed by the config object, warmed in `onCommit` with the hook's `next`; test 25. **m-1** read 1 bound at both ends (`:next` = max when none); test 24. **m-2** perf row per read + in-memory step; explode once per distinct recipe key; `CloseDailySheet` off-peak (P-3); DoD when the pilot box is not there. **m-3** O-3 wording (the copy `order_lines` keeps). **m-4** `sale_unit` enum. **m-5** `units` on the frozen line. **m-6** a line with no placing day skipped, not its order; test 14. **m-7** §9 paths. **m-8** release bump SQL |
| v0.3 (2026-12-08) | **Run 2 fixes** (`docs/reviews/08c_v0.2_hostile_run2.md`). **N-1** C2a: drafts validated with `safeParse` inside the try; an error that ended the transaction is rethrown; the fold cannot throw on accepted data; test 28. **N-2** one `ItemAdded` per line (the first, own order) via new 02b column `order_lines.added_seq` (row O-3, existing `INSERT`, refold); §2 row; tests 20, 36. **N-3** read 2 over `DISTINCT bill_id`; test 18. **N-4** read 1 an index range on `order_lines_added_seq`, reads 2–3 take `:order_ids` from read 1, one event-store pass (voids); C19 budget on the pilot box (≤ 50 ms per day, `CloseDailySheet` 7 days ≤ 400 ms writer hold) with the `ItemVoided` fold as the owner's fallback; P-3 / §4.3. **n-1** `issues[].path` dotted string. **n-2** H-1 `view-reports` true for `allowed` or `requires_approval`; `requireViewReports` in `handle`. **n-3** memo warm-up in `onCommit` with a try. **n-4** `OrderCosted` lines + `sale_unit`, `parent_order_item_id`, `return_of`; deal header cost never summed. **n-5** one placing-day rule (open, next open). **n-6** remake decided by `ItemReturned` in every read; in `uncosted_lines`. **n-7** §4.2 wording. **n-8** order-path index entries stated in C19. **n-9** C18 note for open bills. **n-10** generic settings PATCH (+1 read), `snapshot-v4` fixture, release bump as SQL. **n-11** Q-2 events and test-hub registration. **n-12** day list limit by days. **n-13** `consumed_by` on staff sockets. Tests 35 → 36 |
| v0.2 (2026-12-08) | **Owner answers ("all rec"):** OQ-1 – OQ-12 (a); Q-A placing day; Q-B ignore a late weight; Q-C failure never refuses a close (new C2a); Q-D `comp_category`; m-8 `item_id` / `deal_id`. **Run 1 fixes:** B-1 → row A-0 + migration first statements + test 31; B-2 → C14 remake via `ItemReturned`, §2 row; M-1 → `option_refs_json` (C6, §6.1, §6.4, test 7); M-2 → C2a, test 28; M-3 → C17 day line set from the event store, test 15; M-4 → row H-1, test 35; M-5 → card change cut; M-6 → `issues[]` everywhere; M-7 → C6 / C16 costed quantity, `uncosted_lines`, test 14; M-8 → C18 label + note, DoD; M-9 → C3 / §6.2 start from `day_closed_at IS NULL`, §6.1 `ItemAdded` read once; M-10 → C11 apply re-check, `CompValues` default; M-11 → A-2 deleted, Q-2 restated (13 → 14). m-1 names; m-2 cascade; m-3 08c convention; m-4 two cells; m-5 build order; m-6, m-7 dropped fields; m-9 memo after apply + cold perf; m-10 C19; m-11 `uncosted_lines`; m-12 C18; m-13 C5; m-14 C17; m-15 §4.3 + test 33; m-16 00 v1.15; m-17 row P-4. **Cuts:** `sale_line_revenue` + folds (revenue from `invoices.doc_json`); 31-day range report (day list + detail); `unit_cost_minor`, per-line `cost_basis` (now event-level); "for {name}" on the card. `theoreticalUsage` 2 → 3 statements (P-3). 12 → 10 tasks, 36 → 35 tests |
| v0.1 (2026-12-06) | First draft |

# 08c — Sale cost, comp / void food outcome, theoretical usage — Part C of module 08 (v0.1 DRAFT)

**v0.1 — DRAFT (2026-12-06), not reviewed.** Written on `module-02b-tk` @ `18e0038d9` (the newest specs and code: 02b v1.0.42, 05 v1.0.63, 01a v2.13, 01b v1.17, Foundation v1.18, 08 v1.2).

This is the **08c part of module 08**. It is in its own file only so it can be reviewed alone. **At approval it is folded into `08_Inventory_Costing_Spec` as Part C of that file's next version (v1.3)** (owner OQ-1: one file for 08a–08d).

**Inputs:**
- `docs/stories/08-g0.md` §3.8 – §3.11 and D12
- README **R39**: (a) the pilot = 08a–08d; (d) the owner rulings
- 08 v1.2: Part A §4.3 row "08c" and I12; Part B B10, B11, B15 and §4.2 / §4.3; Part D S12 and R-c, verbatim

The cross-slice contract with 08d (`theoreticalUsage`, R-c) is fixed and is not reopened here.

**Naming:**
- 08c's decision rows are **C1 …**.
- The owner's gap-analysis rulings recorded in R39 (d) are cited as **R39-C5, R39-C6, R39-C10, R39-C11**, so they are never confused with this part's rows.
- 08d's rows are cited as **S1 …**, 08b's as **B1 …**, and 08a's as **I1 …**.

---

## §1. Header

| Field | Value |
|---|---|
| Module | 08c — sale cost and food outcome. On the branch hub, every sale line gets a frozen **plate cost** (`OrderCosted`) when its bill closes. Lines not billed by the day close are costed at the day close. Every comp carries a **comp kind**. A comp may name **who ate it**. Void waste is read from `ItemVoided.disposition`. **`theoreticalUsage`** for 08d's sheet. A hub admin **theoretical food cost** report |
| Version | **v0.1 — DRAFT** |
| Depends on | See the dependency list below the table. |
| Inherits | **Shared Standards from Foundation v1.18 §6**, unchanged. Carried conventions: 08d C1 – C9 (envelope, money in integer minor units, BigInt inside calculations, `divRound`, one writer, `command_id` idempotency) |
| Changes other specs | 05 (Q-1 bill-close hook, Q-2 counts); 02b (O-1 comp kind and `consumed_by`, O-2 client); 01a (A-1 chip kinds setting, A-2 config holder hash, A-3 day-close count); 01b (B-1 settings wire); Foundation §6.2 (F-1, one code appended, no bump, R34); module 08 file (P-1 Part A, P-2 Part B, P-3 Part D); README (R-1). Versions are the next free numbers at approval. Full list in §4.5 |
| Tier | T2 Production |
| Milestone | A (pilot), by R39 (a). 08d-2 (`CloseDailySheet`) ships after this part |
| Size | **1 new event** (`OrderCosted` v1). **1 event widened additively** (`LineComped` +2 optional fields). **0 new commands**; **1 command widened** (`CompLine` + optional `consumed_by`). **2 hooks** (05 bill-close appender, 01a day-close appender). **2 hub admin queries**. **1 domain export** (`theoreticalUsage`). **2 hub tables**. **1 cloud column**. **12 build tasks, 36 tests** |

**Depends on:**
- **Foundation v1.18** (envelope, `order` stream, §6).
- **00 v1.12.4** (projection registry, hub admin page entry H-2, `ctx.directory`).
- **01a v2.13** (business day S33 / S55; `CloseBusinessDay` guard and appender lists, 05 row A-4; `branch_engine_settings.comp_reason_chips`; config holder).
- **01b v1.17** (§6.10 settings wire, `view-reports`).
- **02b v1.0.42**:
  - `order_lines` ledger §3.4;
  - `ItemAdded` with `return_of`;
  - `LineComped`, `LineCompRemoved`, `CompLine` §3.9;
  - `OrdersBilled` / `OrdersUnbilled`;
  - the day-close order rule §3.3.
- **04 v1.0.9** (`ItemVoided.disposition` V3, V4, V6; read only).
- **05 v1.0.63**:
  - `CloseSplit` §6.12;
  - `ReopenBill` §3.10 / §6.13;
  - `BillClosedEmpty`;
  - `ReturnFromInvoice` / `ItemsReturned` (DB-12);
  - `InvoiceIssued` / `InvoiceCredited`;
  - day close §3.13 / §6.25;
  - carried orders.
- **08 v1.2**:
  - Part A: I7, I12, `effectiveMenuPrice`;
  - Part B: `buildCostInputs`, `plateCost`, `dealCost`, `explodeUsage`, the snapshot `inventory` key B15;
  - Part D: R-c / S12, the contract this part implements.

### Stories covered

| Source | Item | How |
|---|---|---|
| 08-g0 §3.8 / R39-C6 | Sale cost snapshot when the bill closes (`SaleCompleted` → `OrderCosted`) | C1 – C6, §6.1 |
| R39-C6 | Day-close appender costs every order not billed by the close (fully voided, left open, carried) | C3, §6.2 |
| R39-C5 | Comps keep the owner's chips, plus one fixed `comp_kind` per chip in config, plus an optional `consumed_by` on `LineComped` | C9 – C11, §6.3 |
| R39-C10 | Void waste comes from `ItemVoided.disposition`; no `WasteRecorded { void_after_prep }` | C13 |
| R39-C11 | Only stock-tracked food can be "reused" (`moved`) | C13 (04 V3 already enforces it, `stock_not_tracked`) |
| 08-g0 D12, owner O-4 | Comps and staff meals are usage, never theft; `remake_quality` = the original and the remake are both consumed | C12, C14 |
| 08 v1.2 S12 / R-c | `theoreticalUsage` exactly as R-c, including attribution, coverage by revenue and `sold_after_count` | C12 – C17, §6.4 |
| R39 (b) / owner | A theoretical food cost report on the hub admin: FC % on the ex-tax line base, by the bill's `prices_include_tax` | C18, §6.5, §6.6 |
| 08d OQ-10 | The pilot counts PAYE-COOKED only; plates drawn from cooked stock explode through the prepared item's batch recipe | C16 |

### In scope

**Hub:**
- `OrderCosted` written by two hooks:
  - 05's new bill-close appender, at the last split close;
  - 01a's day-close appender list.
- One projection, two tables:
  - `sale_line_costs`, from `OrderCosted`;
  - `sale_line_revenue`, from `InvoiceIssued` and `InvoiceCredited`.
- `theoreticalUsage`.
- Two hub admin queries.
- `CompLine` gains an optional `consumed_by`.
- `LineComped` gains `comp_kind` and `consumed_by`.

**Cloud:**
- One `branch_engine_settings` column `comp_reason_chip_kinds`, with its default and backfill, the settings wire and the release bump.
- Delivered as an optional snapshot `engine_settings` key.

**Client:**
- Owner app: the chips editor gets a kind per chip.
- Staff comp dialog: an optional "Who ate?" picker for a staff or owner meal.
- Hub admin: a **Food cost** report page.

### Out of scope

- **MWA ("today's cost") as a cost basis.** The pilot costs at **menu cost** only. That is the Part A row "Hub cost uses `effectiveMenuPrice` until 08d's MWA exists" and the I12 label "Menu cost". `todaysCost` stays 08d's (C7).
- **POST** (R39, owner):
  - deal cost range;
  - suggested price;
  - restatement / re-costing of past sales;
  - per-staff meal limits.
- **06 sync and cloud reports.** Hub-side only; `OrderCosted` stays on the hub until 06 exists.
- **Re-costing a line at the config of its `ItemAdded`.** Costing uses the config applied at the costing point (R39-C6, C5).

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| The envelope and the `order` stream (id = `order_id`). `stream_type` is a Zod enum with **no DB CHECK**. No new stream type is needed | F §4.1 |
| The engine replays only its own `(stream_type, event_type)` lists. `OrderCosted` is in none of them | F §5.8; 03a |
| Hub projections register with the 00 registry. The registry advances **every** projection's checkpoint on every append (00 M48). Folds run in the writer transaction | 00 M48; `apps/hub/src/projections/registry.ts:45` |
| No `SaleCompleted` event. A sale is: `OrderPlaced` / `OrderLinesAdded` + `ItemAdded` v1 lines, then `LineWeightSet`, `LineComped` / `LineCompRemoved`, `ItemVoided` (+ `ItemMovedToStock`) and `ItemRemoved`. Billing: `InvoiceIssued` per split close, then `OrdersBilled` at the **last** split close only (`close-split.ts:457`). Reopen: `InvoiceCredited` (full) + `OrdersUnbilled`. Return after close: `InvoiceCredited` (part) + `ItemsReturned` | 02b §6.19; 05 §6.12, §3.10, DB-12 |
| The 02b ledger: units per line (§3.4: `quantity` for piece lines; 1 for g / ml lines; deal qty for deal lines; part rules for deal parts). `live_units = units − removed − voided`. A void or remove takes **uncomped** units first. `return_of` lines carry no money | 02b §3.4 |
| The business day is an action. `business_date` is only a label: two days may share a date (01a test 143; 05 R-85). A day's identity is its `BusinessDayOpened.event_id`. `orders` has **no** `business_day_id` column | 01a S33, S55; 08 v1.2 S-header |
| `CloseBusinessDay` appends `[...appenderDrafts, ...withStockEffects([BusinessDayClosed])]` in one transaction. Appenders run in registration order (05's first) | 01a §6.18b; `close-business-day.ts:46` |
| Void dispositions are a fact on `ItemVoided` (04 V3, V6). `moved` = `ItemMovedToStock` then `ItemVoided`, only for stock-tracked food (R39-C11) | 04 V3, V4 |
| Costing is pure and never throws. A version id missing from the snapshot → that line is `partial`. Bad snapshot elements are dropped and counted. "Inventory not configured" means the key is absent or `buildCostInputs` returns no items; it never means a whole-key `safeParse` failed | 08 v1.2 B10, B11, B15, §4.2, T-3 |
| Money is integer minor units, rounded **once** per figure (`roundMinor` / `divRound`). Fractions are BigInt `{ num, den }` | F §4.1 D47; 08b B-rules |

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Reason | Overrides / changes |
|---|---|---|---|
| C1 | **`OrderCosted` v1 is the one cost fact per sale line, and its shape is frozen here.** Stream `order`, id = `order_id`, **one event per order** that has lines to cost at that point (R39-C6 names `order_id`). Shape in §6.7. Each line carries: `order_item_id`, `line_kind`, `business_day_id` (the placing day), `added_seq` (its `ItemAdded` seq), `quantity` (sale-unit quantity costed; `null` while a weight is pending), `recipe_version_ids` (`{ item, options[] }` as `plateCost` returned them), `cost_basis: 'menu'`, `unit_cost_minor`, `line_cost_minor`, `cost_status`. The event also carries `trigger`, `bill_id`, `config_version` and `snapshot_hash`. **⚠️ Owner (irreversible event shape) — OQ-1** | The event cannot be migrated cheaply once written. `business_day_id` and `added_seq` are carried because the hub has no other per-line record of them (§2); without them a later reader would have to rescan the event store | R39-C6 shape + 4 fields (`line_kind`, `business_day_id`, `added_seq`, `quantity`) and the envelope-level `trigger` / `bill_id` / `snapshot_hash` |
| C2 | **The bill-close hook point is the last split close.** 05 gains a bill-close appender list (`registerBillCloseAppender`, the `registerDayCloseAppender` pattern). `CloseSplit` calls the list **only where it appends `OrdersBilled`** (`lastOpen`, `close-split.ts:457`): in the same transaction, after `OrdersBilled` and `BillClosed`. The input is `{ bill_id, order_ids }`. An earlier split close costs nothing. `BillClosedEmpty` (every order cancelled) calls no appender; the day close costs those orders (C3) | `OrdersBilled` is the one moment every line of the bill is final. Splits close one by one, and a partial costing would split one order over two configs | 05 §6.12 (row Q-1) |
| C3 | **The day-close appender** (01a list, registered after 05's) costs **every line placed in the closing business day that has no cost yet**. This covers: orders fully voided or cancelled, orders left open, carried orders, and unpaid hand-overs (05 QM-3). Its drafts land before `BusinessDayClosed`. A line costed here is never costed again (C4) | R39-C6. Every line of a closed day then has its recipe version ids, so `theoreticalUsage` for a closed day is complete | 01a §6.18b (row A-3) |
| C4 | **Costed once per line.** A line with a `sale_line_costs` row is never in a later `OrderCosted`. A reopen → re-close writes `OrderCosted` only for lines added after the first costing, and nothing when there are none. A carried order's lines costed at day D's close are not costed again when the order is billed on D+1. Lines added on D+1 are costed at that bill's close, under D+1. The projection uses `INSERT OR IGNORE` (first wins), so a replay or a rebuild never changes a cost. **Owner — OQ-2** | A line's cost is a fact of one moment. Re-costing on every close would make a line's cost depend on how often its bill was reopened. Usage and revenue are read live (C12, C18), so a later void, comp or return is still counted | — |
| C5 | **Recipe version and prices come from the config applied at the costing point** (bill close or day close), not from the config at `ItemAdded` time. This is the accepted pilot simplification of R39-C6. A menu or recipe republished between ordering and paying moves that order to the new version. Note: hub `0040_config_applied` (05 v1.0.57 P1) already keeps the applied-config history, so costing at the placing config is cheap later (§12.4) | R39-C6 (owner, accepted) | — |
| C6 | **What a line costs.** | | 08b B10, N-5, t-3 |
| | — `item` and `option_child` lines: `plateCost(inputs, { kind: 'item', item_id, quantity, sale_unit, options }, branch_id, now)`. `options` are the line's plain options (`ItemAdded.options`, with quantity). A linked option is its own `option_child` line, with its own item recipe (B2). | | |
| | — `deal_part` lines: `plateCost` of that part line, with `deal_qty` = the parent deal line's quantity. | | |
| | — `deal` lines: `dealCost` over the deal's part results, with recipe ids `{ item: null, options: [] }`. | | |
| | — A **`fix`** return line is not costed and not counted (C14). A **`remake`** return line is costed like any item line. | | |
| | — **Rounding:** `line_cost_minor = roundMinor(value)` (once). `unit_cost_minor = divRound(value.num, value.den × units)` (once, from the exact value). | | |
| | — **`cost_status`** is `plateCost`'s / `dealCost`'s status. | | |
| | — A line whose `quantity` is null (weight pending; only possible at the day close) has `line_cost_minor = unit_cost_minor = null` and `cost_status = 'partial'`, with recipe ids still recorded. | | |
| C7 | **Cost basis = menu cost.** `cost_basis` is always `'menu'` in v1 (I12 label "Menu cost"). 08d's `todaysCost` (MWA) is not used for `OrderCosted`. A later basis is a new enum value, raised as its own event version decision (§12.4) | Part A row "08c". MWA exists only for 5 A-items; one basis keeps FC % comparable day to day | — |
| C8 | **`CostInputs` are memoised per applied config.** One `buildCostInputs` per apply, built lazily at the first costing after it. The memo key is the holder's `snapshot_hash` (row A-2: the 01a config holder exposes the hash it applied). The memo holds one entry. **Not configured** (key absent, or no items) → `OrderCosted` is **still written**, with every line `no_recipe`, `line_cost_minor: 0`, `unit_cost_minor: 0` and recipe ids null. This lets coverage read 0 %, never a silent 100 % | 08 v1.2 n-8, T-3. An unconfigured branch must show "no recipes", not "no sales" | — |
| C9 | **Comp kind per chip.** `COMP_KINDS = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other']` (`@pos/domain/src/inventory/comp-kinds.ts`). | R39-C5. A parallel array keeps the chips' wire, snapshot shape and every client that reads `comp_reason_chips` unchanged (additive, R29). Stamping the kind on the event keeps history right after the owner renames or re-kinds a chip. **Owner (config + event shape) — OQ-6** | 01a A-1, 01b B-1, 02b O-1 |
| | — **Config:** a new `branch_engine_settings.comp_reason_chip_kinds TEXT[]`, index-aligned with `comp_reason_chips` (same length; replaced as a whole with the chips). Delivered as an optional `engine_settings` key; absent → every chip `'other'`. | | |
| | — **Fixed "Other" chip:** the one that sends `'other'` is kind `'other'`. | | |
| | — **Stamping:** the kind is resolved **when `LineComped` is written** (direct, or at `apply`). Match the label case-insensitively against the applied chips. No match (a chip renamed or removed since the request) → `'other'`. The kind is stamped as `LineComped.comp_kind`. | | |
| C10 | **Default kinds.** The cloud default chips "Late", "Wrong item", "Quality", "Guest" get `guest_comp`, `remake_quality`, `remake_quality`, `guest_comp`. The backfill maps each existing branch's chips by those four labels (case-insensitive) and sets every other label to `'other'`. **No new chip is added**: a "Staff meal" chip is the owner's choice (OQ-7) | Owner keeps the chips (R39-C5); no default chip appears unasked | — |
| C11 | **`consumed_by`** (R39-C5): optional `staff_id` on `CompLine` and `LineComped`. | Who ate is a staff fact. Free text would carry names into events | 02b O-1 |
| | — Allowed only when the chosen chip's kind is `staff_meal` or `owner_meal`; else `400 VALIDATION_FAILED { field: 'consumed_by' }`. | | |
| | — It must name a staff member in `ctx.directory` (active or not); else `404 STAFF_NOT_FOUND`. | | |
| | — Carried in the comp request's `values` (additive), and copied to `LineComped` at `apply`. | | |
| | — Never required; absent → `null`. | | |
| C12 | **Usage counts the food, from the live ledger.** For each line of the day, in units of the line: | 08 v1.2 S12 / R-c verbatim; 02b §3.4 | — |
| | — `live = units − removed − voided`; | | |
| | — `comp = comped_units`; | | |
| | — `sold = live − comp`; | | |
| | — `void_waste` = voided units with disposition `wastage` or `other`; | | |
| | — `staff_meal` = voided units with disposition `staff_meal`; | | |
| | — voided units with `moved` or `null` → nothing. | | |
| | Each figure is `explodeUsage(line) × figure / units`, per stock item, as exact fractions. `theoretical_usage = sold + comp + void_waste + staff_meal` (08d's formula). | | |
| | **Comps of every kind go in `comp`** (R-c's column). The kind is a report breakdown (C18), not a usage column. | | |
| C13 | **Void outcome** (R39-C10, R39-C11). Dispositions come only from `ItemVoided.disposition`, summed per `order_item_id` over the order streams of the day's orders (one read, §6.4). | 04 V3 per-line dispositions; S12 | 04 unchanged (read only) |
| | — `moved` is excluded: that food went back to pre-cooked stock and is counted when a later order draws it. | | |
| | — `null` (a part never started) is excluded. | | |
| | — `other` counts as wastage. | | |
| C14 | **Return lines.** These are not in 08 v1.2; new here, marked for review. **Owner — OQ-3, OQ-4** | O20: the replacement is the only free line. D12: original + remake are both consumed | — |
| | — A **`remake`** replacement line (`return_of.mode = 'remake'`, money 0) is food served free: all its live units count in **`comp`**. The original line stays `sold` (O20: still billed), unless comped or voided. | | |
| | — A **`fix`** line (re-plating or warming the same dish) is **excluded**: no new food. It is not costed. | | |
| | — A comp of kind `remake_quality` on the original is counted like any comp. So "original + remake both consumed" holds (D12). | | |
| C15 | **Returns after the bill** (05 `ReturnFromInvoice` → `ItemsReturned`). The returned units were cooked and served, so they **stay in `sold`**. Their money leaves revenue through the `InvoiceCredited` fold (C18), so FC % rises — which is true. The report lists returned units (§6.6). Not in 08 v1.2; new here. **Owner — OQ-5** | The food left the kitchen; a return gives money back, not stock | — |
| C16 | **Weighed, deal, option-child and cooked-stock lines.** | 08b B10, N-5; 08d R-b; 08d OQ-10 | — |
| | — A weighed line explodes by its live `quantity` (grams from `LineWeightSet`; `units = 1`). | | |
| | — A weighed line whose `quantity` is null at query time (voided or left before weighing) adds nothing. Every stock item that its recipe touches (exploded at quantity 1 to find them) is marked `partial`. | | |
| | — Deal headers explode nothing: their parts do. | | |
| | — `option_child` lines explode as their own item lines. | | |
| | — A line drawn from pre-cooked stock (`stock_draws`, `from_stock`) explodes like any other line. Its recipe's prepared line (e.g. PAYE-COOKED) explodes to raw through that item's **current** published batch recipe (B11, R-b). So 08d's cooked count and the sales meet in raw units. | | |
| C17 | **Attribution, seq and coverage** (S12 verbatim). | S12 / R-c | — |
| | — A line belongs to the **business day in which its `ItemAdded` was recorded**: the latest `BusinessDayOpened` with a lower seq, written into `OrderCosted` as `business_day_id`. A carried order's lines stay with their placing day. A line added to it on D+1 belongs to D+1. | | |
| | — Comps, voids and weights that land later stay with the line's day. **Owner — OQ-10** | | |
| | — `sold_after_count` = the part of `sold + comp` from lines with `added_seq > count_seq_by_item[item]`. | | |
| | — **Coverage by revenue:** a line is *covered* when its explosion status is `costed`; a deal is covered when every part is. `coverage_bp = revenue_minor = 0 ? 10 000 : divRound(Σ covered revenue × 10 000, Σ revenue)`. | | |
| | — Revenue is C18's per-line net. Per-item `status = 'partial'` when any exploded line touching the item was partial. | | |
| C18 | **Revenue = ex-tax net per line, from invoices.** The projection folds every `InvoiceIssued` (+) and `InvoiceCredited` (−) line into `sale_line_revenue`. | Owner: "FC % on ex-tax `base_minor`, using the `prices_include_tax` setting". The invoice is the only place where discount and tax are already split per line | — |
| | — Line net = `base_minor − discount_minor − (prices_include_tax ? Σ taxes[].tax_minor : 0)`. | | |
| | — So a reopen nets to the re-issued invoice, and a return lowers revenue by its credit. | | |
| | — Service charge and rounding are not line revenue. | | |
| | — A comped line's share is already 0 in `base_minor` (02b `billed_minor`). | | |
| | — **FC %** (menu cost) = `divRound(sold cost × 10 000, revenue)`. **FC % all** = (sold + comp + void waste + staff meal cost) ÷ revenue. Revenue 0 → shown "—". | | |
| | — Below 9 500 bp coverage the report and 08d mark the day **"Unreliable — recipes cover N % of sales"** (R39). | | |
| C19 | **Performance bound.** | 03a perf budget belongs to the order path; bill close and day close are off it | 05 row Q-2 |
| | — **Order submit:** 08c does no work on `SubmitOrder`, `OrderLinesAdded` or any engine command. It folds no `ItemAdded`, `ItemVoided` or `LineComped`. Its one standing cost is the registry's checkpoint `UPDATE` (+1 statement per append for the new projection, 00 M48), the same as every registered hub projection. **Owner — OQ-11** | | |
| | — **Bill close:** +1 read and +1 fold statement per costed order, and +1 fold statement per `InvoiceIssued`. CPU: `plateCost` per line, BigInt; a 40-line bill must add ≤ 10 ms p95 on the pilot mini PC (`test:perf` case, §10). | | |
| | — **Day close:** +2 reads and +1 fold statement per costed order. | | |

### 3.2 Line outcome table (one line, its units)

| Unit state (02b §3.4, 04) | Usage column | Costed (`OrderCosted`) | Revenue |
|---|---|---|---|
| live, not comped | `sold` | yes | invoiced net |
| live, comped (any `comp_kind`) | `comp` | yes | 0 (share comped) |
| live, on a `remake` replacement line | `comp` | yes | 0 |
| live, on a `fix` line | — | no | 0 |
| removed (stage 1) | — | yes (cheap, uniform) | 0 |
| voided, `wastage` / `other` | `void_waste` | yes | 0 (refund) |
| voided, `staff_meal` | `staff_meal` | yes | 0 |
| voided, `moved` | — (back to pre-cooked stock) | yes | 0 |
| voided, `null` (never started) | — | yes | 0 |
| live, returned after the bill (`ItemsReturned`) | `sold` | yes | net of the credit |

### 3.3 When a line is costed

```
ItemAdded (day D) ──► … ──► last split close (OrdersBilled) ──► OrderCosted{trigger:'bill_close'}  (lines with no cost row)
                     └──► day D close, still no cost row ──► OrderCosted{trigger:'day_close'}       (lines placed in D)
reopen ──► re-close ──► OrderCosted only for lines added since; none → no event
carried to D+1, billed ──► lines of D already costed; lines added on D+1 → costed at that close (business_day_id = D+1)
```

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| F | envelope, `order` stream, §6 | §6.7 |
| 00 | projection registry, hub admin page entry (H-2), `ctx.directory`, `ctx.clock` | §5, §6.5, C11 |
| 01a | `branchConfig()` + **hash (row A-2)**, `engine_settings.comp_reason_chips` / `comp_reason_chip_kinds`, `registerDayCloseAppender`, `BusinessDayOpened` | C3, C8, C9 |
| 02b | `order_lines` (units, removed, voided, comped, quantity, `options_json`, `return_of`, `parent_order_item_id`, `line_kind`, `item_id`, `sale_unit`), `ItemAdded` (seq, `return_of.mode`), `LineComped` (+O-1), `CompLine` (+O-1) | C6, C12 – C14 |
| 04 | `ItemVoided { order_item_id, units, disposition }` | C13 |
| 05 | `registerBillCloseAppender` (row Q-1), `InvoiceIssued` / `InvoiceCredited` lines (`order_item_id`, `base_minor`, `discount_minor`, `taxes[].tax_minor`, `prices_include_tax`), `ItemsReturned` (report only) | C2, C15, C18 |
| 08 Part A | `effectiveMenuPrice` (inside `plateCost`), I12 labels | C7 |
| 08 Part B | `buildCostInputs`, `plateCost`, `dealCost`, `explodeUsage`, `roundMinor`, `Fraction` (`packages/domain/src/inventory/costing.ts:259, 548, 626, 710, 66`) | C6, C8, C12 |

### 4.2 Exposes

| Export | Shape | Statements | Used by |
|---|---|---|---|
| `theoreticalUsage(db, { business_day_id, count_seq_by_item: Map<string, number> })` (`apps/hub/src/inventory/usage.ts`) | **R-c verbatim:** `→ { items: Map<stock_item_id, { sold, comp, void_waste, staff_meal, sold_after_count /* each { num: bigint, den: bigint } in stock units */, status: 'costed' \| 'partial' }>, coverage_bp: number, revenue_minor: string }` | **2, fixed** (the day's lines with cost and revenue; the day's `ItemVoided` payloads). `CostInputs` from the memo: 0 | 08d `CloseDailySheet` (once per day of the period), §6.5 / §6.6 |
| `OrderCosted` v1 schema (`packages/events/src/events/order/OrderCosted.v1.ts`) | §6.7 | — | 07 later (sales cost), 06 later |
| `COMP_KINDS`, `CompKind` (`@pos/domain/src/inventory/comp-kinds.ts`) | the five kinds | 0 | 01a, 01b, 02b, owner app, report |
| `lineShares(row)`, `invoiceLineNet(line, prices_include_tax)`, `compKindsOf(compRows, comped_units)` (`@pos/domain/src/inventory/sale-cost.ts`, pure) | §6.4, §6.6 | 0 | hub, tests |

### 4.3 Requirements carried to other modules

| To | Requirement |
|---|---|
| 08d (Part D) | `CloseDailySheet`'s statement line "08c's per day" = **2 per business day of the period** (≤ 7 days → ≤ 14). The "Unreliable" mark uses 9 500 bp (C18). Nothing else changes (row P-3) |
| 07 | Sales cost by item, category, hour and staff reads `OrderCosted` + the ledger. Comp cost by `comp_kind` reads `LineComped.comp_kind` (absent on events before 08c → `other`) |
| 06 | `OrderCosted` is an `order`-stream event and syncs with its stream once 06 exists. No cloud read model until then |

### 4.4 Shared types

```typescript
// @pos/domain/src/inventory/comp-kinds.ts
export const COMP_KINDS = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other'] as const;
export type CompKind = (typeof COMP_KINDS)[number];
export const CONSUMER_KINDS: readonly CompKind[] = ['staff_meal', 'owner_meal']; // C11

// @pos/domain/src/inventory/sale-cost.ts (pure, browser-safe)
export interface LineOutcomeUnits { units: number; sold: number; comp: number; void_waste: number; staff_meal: number }
export function lineShares(r: { units: number; removed_units: number; voided_units: number; comped_units: number;
  is_remake: boolean; voids: { wastage: number; staff_meal: number; other: number } }): LineOutcomeUnits;
export function invoiceLineNet(l: { base_minor: number; discount_minor: number; taxes: { tax_minor: number }[] },
  prices_include_tax: boolean): number;
export function compKindsOf(rows: { seq: number; comp_kind: CompKind; consumed_by: string | null; units: number }[],
  comped_units: number): { comp_kind: CompKind; consumed_by: string | null; units: number }[]; // earliest comps kept (LIFO trim, 02b §3.4 order)
```

### 4.5 Changes to other specs (R26) — *proposed; applied at approval with the next free number of each target*

Bases are `module-02b-tk` @ `18e0038d9`. Each target gets a changelog entry and "⚠️ Changed by 08c v1.0 (row X)" markers.

| Row | Target, section | Change | Why |
|---|---|---|---|
| Q-1 | **05 v1.0.63 → next (v1.0.64)**, §6.12 `CloseSplit` step 6, §4.2, `apps/hub/src/billing/close-hooks.ts` (new) | `registerBillCloseAppender(fn: (ctx, { bill_id, order_ids }) => EventDraft[])`: an ordered list, a repeat registration is ignored, reset for tests (the `registerDayCloseAppender` pattern). `CloseSplit` calls it **only at the last open split**, right after the `OrdersBilled` / `BillClosed` drafts, and appends the returned drafts in the same transaction. Not called by `BillClosedEmpty`, `ReopenBill`, `ReturnFromInvoice` or an earlier split close | C2 |
| Q-2 | 05 §6.12 Statements, §6.25 Bound | `CloseSplit`: "≤ 18" becomes "≤ 18, **plus the registered bill-close appenders' statements and folds** (08c: 1 read + 1 fold per costed order at the last split; + 1 revenue fold per `InvoiceIssued` on every split close)". `ReopenBill` / `ReturnFromInvoice`: + 1 revenue fold per `InvoiceCredited`. 05's own day-close bound is unchanged; 01a's count already adds registered appenders (R-85 (3)). The 05 tests that pin these counts gain a comment naming Q-2 | C19 |
| O-1 | **02b v1.0.42 → next (v1.0.43)**, §3.9, §6.19, `packages/events/src/events/order/LineComped.v1.ts`, `orders/commands/comp-line.ts` | (1) `LineComped` gains **`comp_kind?: CompKind`** and **`consumed_by?: string \| null`**. Both are optional and additive (R29), with no version bump; a reader treats absent as `'other'` / `null`. (2) `CompLine { …, consumed_by? }`: rule C11 (`400 VALIDATION_FAILED { field: 'consumed_by' }` when the chip's kind is not a meal; `404 STAFF_NOT_FOUND`), checked after the existing payload checks and before the line guard. 0 new statements (`ctx.directory`, applied config in memory). (3) The `comp` request `values` gain `consumed_by: string \| null` (additive). `apply` stamps `comp_kind` (C9) from the config applied **at apply**, and copies `consumed_by`. (4) `planCompRemoval` / `LineCompRemoved` unchanged | C9, C11 |
| O-2 | 02b §8 (client), `features/staff/orders/` comp dialog | After a chip whose kind is `staff_meal` / `owner_meal` (from the applied `engine_settings`): an optional **"Who ate?"** staff picker (the staff list the client already has; default none). Other chips: no change. The approval card shows "for {name}" when set (01d `details.reason` unchanged; the name in `display`) | C11 |
| A-1 | **01a v2.13 → next (v2.14)**, §5.2a `branch_engine_settings`, snapshot `engine_settings`, cloud migration (next free number, after 08d's if merged first), owner Settings → Ordering page | New column `comp_reason_chip_kinds TEXT[] NOT NULL`, with a CHECK on equal length to `comp_reason_chips` and every value in `COMP_KINDS`. Default `ARRAY['guest_comp','remake_quality','remake_quality','guest_comp']` with the default chips. Backfill by C10. Delivered as the **optional** snapshot key `engine_settings.comp_reason_chip_kinds` (no schema version bump, R29; the hub reads absent as all `'other'`). The migration ends with the **release bump** (0017 / MD-3 pattern). The chips editor shows a kind select per chip: "Guest (free)", "Remake / quality", "Staff meal", "Owner meal", "Other" | C9, C10 |
| A-2 | 01a config holder (`apps/hub/src/sync/branch-config-holder.ts`) | Exposes `branchConfigHash(): string \| null` (the `snapshot_hash` of the applied body, set where `BranchConfigApplied` is applied; also known at boot from `config_applied`). 0 statements per call | C8 |
| A-3 | 01a §6.18b | Note only: 08c registers a day-close appender after 05's. `CloseBusinessDay`'s count is plus 08c's **2 reads + 1 fold per costed order** (the existing "plus registered appenders" rule). 01a tests that pin the close's event list gain `OrderCosted` only in fixtures with uncosted lines | C3 |
| B-1 | **01b v1.17 → next (v1.18)**, §6.10, `packages/events/src/admin/staff.ts` `BranchEngineSettings` | `comp_reason_chip_kinds: z.array(z.enum(COMP_KINDS))`. A refinement checks the same length as `comp_reason_chips` (`400 VALIDATION_FAILED { field: 'comp_reason_chip_kinds' }`). Replaced as a whole with the chips; a PATCH that sends chips without kinds fills new labels with `'other'` and keeps the kinds of unchanged labels (case-insensitive match) | C9 |
| F-1 | Foundation v1.18 §6.2 + `@pos/domain/src/errors.ts` | Append `BUSINESS_DAY_NOT_FOUND` (404). No bump (R34) | §9 |
| P-1 | Module 08 file, Part A §4.3 row "08c" | "… until 08d's MWA exists for the item" becomes "… **08c v1.0 costs at menu cost only (`cost_basis: 'menu'`); MWA is not a sale-cost basis in the pilot**" | C7 |
| P-2 | Module 08 file, Part B §4.3 row "08c" | Adds after "08c stores `recipe_version_ids` per line": "**in `OrderCosted` (08c C1), costed once per line (C4), with `CostInputs` memoised by the holder's `snapshot_hash` (C8)**" | C1, C4, C8 |
| P-3 | Module 08 file, Part D §6.7 Statements, S13 flag text | "08c's per day" becomes "**2 per business day** (08c §4.2)". The `usage_partial` / coverage reason uses 9 500 bp | §4.3 |
| R-1 | README | Module map row 08 → v1.3 with Part C; 08c status | — |
| — | 04 | **No change** (read only: `ItemVoided.disposition`) | C13 |
| — | 03a / `@pos/engine`, 02a, 03b, 03c | **No change**: `OrderCosted` is in no replay list or fold | C19 |
| — | 05a | **No change**: the report is a hub admin page (00 H-2, `view-reports`). The comp dialog is the 02b client; `apply-comp` stays a money permission | §6.5 |
| — | 01c | **No change** | — |

---

## §5. Data model and migrations

### 5.1 Hub — `apps/hub/src/db/migrations/00NN_sale_cost.sql` (next free number; the base has `0040`; 08d-1 takes one first if merged first)

```sql
-- 08c C1/C4: one row per costed sale line, from OrderCosted only (INSERT OR IGNORE: the first costing wins).
CREATE TABLE sale_line_costs (
  order_item_id      TEXT PRIMARY KEY,
  order_id           TEXT NOT NULL,
  business_day_id    TEXT NOT NULL,                 -- the placing day (C17)
  added_seq          INTEGER NOT NULL,              -- the line's ItemAdded seq (sold_after_count)
  line_kind          TEXT NOT NULL CHECK (line_kind IN ('item','option_child','deal','deal_part')),
  quantity           INTEGER,                       -- sale-unit quantity costed; NULL: weight pending
  recipe_ids_json    TEXT NOT NULL,                 -- { item, options: [{ option_id, recipe_version_id }] }
  line_cost_minor    INTEGER,                       -- NULL with quantity NULL
  unit_cost_minor    INTEGER,
  cost_status        TEXT NOT NULL CHECK (cost_status IN ('costed','partial','no_recipe')),
  cost_basis         TEXT NOT NULL CHECK (cost_basis IN ('menu')),
  costed_seq         INTEGER NOT NULL,              -- the OrderCosted seq
  trigger            TEXT NOT NULL CHECK (trigger IN ('bill_close','day_close'))
);
CREATE INDEX sale_line_costs_day ON sale_line_costs (business_day_id);   -- theoreticalUsage, report (the day's lines)

-- 08c C18: ex-tax net revenue per line, + InvoiceIssued − InvoiceCredited (both series, every split).
CREATE TABLE sale_line_revenue (
  order_item_id  TEXT PRIMARY KEY,
  revenue_minor  INTEGER NOT NULL
);
```

**Projection `sale_cost`** (one registered projection, one checkpoint):
- **Events:** `OrderCosted`, `InvoiceIssued`, `InvoiceCredited`.
- **Folds,** one statement each:
  - `OrderCosted` → `INSERT OR IGNORE INTO sale_line_costs … SELECT … FROM json_each(:lines)`;
  - `InvoiceIssued` → `INSERT … SELECT … FROM json_each(:lines) ON CONFLICT DO UPDATE SET revenue_minor = revenue_minor + excluded.revenue_minor`, where each line's value is `invoiceLineNet` computed in JS and passed as one JSON array;
  - `InvoiceCredited` → the same with the sign reversed.
- `reset` deletes both tables.
- Live, catch-up and rebuild give the same rows: the values come from the events, never from a recompute.

No `ItemAdded`, `ItemVoided` or `LineComped` fold (C19).

### 5.2 Cloud — `apps/cloud/src/db/migrations/00NN_comp_chip_kinds.sql` (next free number; base has `0026`)

```sql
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
-- release bump (0017 / MD-3 pattern): every branch's config_version + 1 so hubs receive the key
```

---

## §6. Commands, hooks, queries, events

Hooks and fixed reads, in two batches. No new command.

### Batch 1 — costing (writers)

#### 6.1 Bill-close appender `costOnBillClose(ctx, { bill_id, order_ids })` (`apps/hub/src/inventory/sale-cost/bill-close.ts`, registered through 05 Q-1)

| | |
|---|---|
| When | `CloseSplit` at the last open split, after `OrdersBilled` (C2) |
| Script | See the numbered steps below the table. |
| Result | drafts; nothing in `CloseSplit`'s result |
| Statements | **1 read**; folds: 1 per `OrderCosted` |

**Script:**
1. **Read 1:** the bill's orders' lines that have **no** `sale_line_costs` row. One statement joins:
   - `order_lines` (02b) `WHERE order_id IN (SELECT value FROM json_each(:order_ids))`;
   - the parent deal line's `quantity`;
   - the line's `ItemAdded` from `events` (index `events_stream (stream_type, stream_id, seq)`), giving `seq` and `return_of.mode`;
   - the placing day: a scalar subquery for the latest `BusinessDayOpened` with a lower seq (index `events_branch_stream`, `hub` stream).
2. Drop `fix` lines (C14).
3. `inputs = memo(branchConfig(), branchConfigHash())` (C8).
4. Cost each line by C6, deal parts before their deal.
5. Group by `order_id`, giving one `OrderCosted` per order with ≥ 1 line, `trigger: 'bill_close'`, `bill_id`.
6. No line → `[]`.

| Edge | Answer |
|---|---|
| Split bill, 3 splits | Splits 1–2: nothing. Split 3 (last): one `OrderCosted` per order |
| Reopen → add a karahi → re-close | `OrderCosted` with only the karahi line; the others keep their first cost |
| Reopen → void a line → re-close | Nothing written (no uncosted line). The void is counted live (C12) |
| Takeaway paid first, food not cooked yet (05 QB-13) | Costed at the close. Cooking later changes nothing |
| Takeaway "addition after close" (05 #44e) | A new order with its own bill, costed at its own close |
| Held tablet round on the bill (05 S6b) | Costed with the bill |
| Menu republished between ordering and paying | Costed with the new version (C5) |
| Inventory not configured | `OrderCosted`, every line `no_recipe`, cost 0 (C8) |
| A recipe version past the 3 kept | That line `partial` (08b) |

#### 6.2 Day-close appender `costOnDayClose(ctx)` (`apps/hub/src/inventory/sale-cost/day-close.ts`, `registerDayCloseAppender` after 05's)

| | |
|---|---|
| Script | See the numbered steps below the table. |
| Statements | **2 reads**; folds: 1 per `OrderCosted` |

**Script:**
1. **Read 1:** the open day's `BusinessDayOpened` (`event_id`, `seq`), the latest on the `hub` stream.
2. **Read 2:** the lines whose `ItemAdded` seq is above that seq, with no `sale_line_costs` row (same joins as §6.1; range scan on `events_branch_stream`).
3. Drop `fix` lines.
4. Cost them by C6.
5. Write one `OrderCosted` per order, `trigger: 'day_close'`, `bill_id: null`.
6. A live line with `quantity IS NULL` is costed `partial` with null money (C6).

| Edge | Answer |
|---|---|
| Order fully voided (cancelled) | costed; its voids count by disposition |
| `BillClosedEmpty` bill | its cancelled orders are costed here |
| Carried order (05 §6.25) | costed here under D; billed on D+1 → its D lines are not costed again |
| Unpaid hand-over carried across several closes (05 QM-3) | costed at the first close only |
| A line added after D closed and before D+1 opened (refused by `SubmitOrder` today) | its placing day = D (latest opened). The bill close costs it. Logged `sale_cost.line_after_close` |
| No branch config (05 R-85 (2): the Z is skipped) | `OrderCosted` with `no_recipe`, `snapshot_hash: null`, `config_version: null` |

#### 6.3 `CompLine` widened (02b row O-1)

| | |
|---|---|
| Payload | `{ order_item_id, units, reason_code, note?, consumed_by?: string }` |
| Checks | the existing ones, then C11 (`400 VALIDATION_FAILED { field: 'consumed_by' }`; `404 STAFF_NOT_FOUND { staff_id }`), then the line guard as today |
| Event | `LineComped { …, comp_kind, consumed_by }` (direct). Approval: `values.consumed_by`; `apply` stamps `comp_kind` from the config applied at apply |
| Statements | unchanged (0 added) |

### Batch 2 — reads

#### 6.4 `theoreticalUsage(db, { business_day_id, count_seq_by_item })` (`apps/hub/src/inventory/usage.ts`)

**Read 1:** the day's costed lines `WHERE business_day_id = ?` (index `sale_line_costs_day`), each joined with:
- its `order_lines` row: `units`, `removed_units`, `voided_units`, `comped_units`, `quantity`, `sale_unit`, `item_id`, `options_json`, `parent_order_item_id`, `return_of`;
- the parent deal's `quantity`;
- `sale_line_revenue`.

**Read 2:** the `ItemVoided` payloads (`order_item_id`, `units`, `disposition`) on the order streams of the day's orders: `stream_id IN (SELECT DISTINCT order_id FROM sale_line_costs WHERE business_day_id = ?)`, `event_type = 'ItemVoided'`.

**Then, in memory:**
1. For each non-deal line: `lineShares` (C12 – C14), then `explodeUsage(inputs, line with its stored recipe ids)`.
2. Add `usage × share / units` into the item's columns, as exact fractions.
3. Add to `sold_after_count` when `added_seq > count_seq_by_item.get(item) ?? +∞`.
4. Status and coverage by C16 and C17.
5. `revenue_minor` = Σ line revenue, as a decimal string.

`CostInputs` = the current memo (08 v1.2: "a version id no longer in the **applied** snapshot → that line `partial`").

| Edge | Answer |
|---|---|
| Day with no lines | `items` empty, `coverage_bp` 10 000, `revenue_minor` "0" |
| `business_day_id` unknown | the same empty answer (the caller, 08d, has already checked the day) |
| Line costed `no_recipe` (inventory was not configured) | contributes nothing; uncovered |
| Line without a cost row (only an open day's unbilled lines) | not counted. 08d closes only closed days (S14), where C3 has costed every line |

**Statements:** **2, fixed**, for any number of lines. Memo miss: 0 (the body is in memory).

#### 6.5 `GET /admin/queries/food-cost?from=YYYY-MM-DD&to=YYYY-MM-DD` (`view-reports`, hub admin session)

| | |
|---|---|
| Rules | `from ≤ to`, at most 31 dates → else `400 VALIDATION_FAILED { field: 'to' }`. The days are the business days whose `business_date` is in the range (two days on one date → two rows, 05 R-85) |
| Response | `{ days: [{ business_day_id, business_date, closed: boolean, revenue_minor, sold_cost_minor, comp_cost_minor, comp_by_kind: Record<CompKind, number>, void_waste_cost_minor, staff_meal_cost_minor, fc_bp: number \| null, fc_all_bp: number \| null, coverage_bp, unreliable: boolean, uncosted_lines: number }], cost_label: 'menu' }` |
| Computation | Each cost cell = Σ over lines of `line_cost_minor × figure / units`, summed as fractions and rounded **once** per cell. Deal headers are excluded from cost sums (their parts carry it), but their revenue counts. Comp kinds come from `compKindsOf`: `LineComped` rows ordered by seq; units trimmed latest-first to `comped_units`, the 02b order in which removes and voids take comped units |
| Statements | **5, fixed:** the days in range (1, `hub` stream `BusinessDayOpened` / `BusinessDayClosed`), then the lines (1), voids (1), comps (`LineComped` payloads on those order streams, 1) and returns (`bill_returns` / `bill_return_lines` of those lines, 1), each for the whole range |

#### 6.6 `GET /admin/queries/food-cost/:business_day_id` (`view-reports`)

| | |
|---|---|
| Response | `{ business_day_id, business_date, totals: <one §6.5 row>, items: [{ item_id \| deal_id, name, line_kind, units_sold, revenue_minor, cost_minor, fc_bp, status }], comps: [{ order_item_id, name, units, comp_kind, reason_code, consumed_by_name: string \| null, cost_minor }], voids: [{ name, units, disposition, cost_minor }], returned: [{ name, units, reason_code, cost_minor }] }` |
| Errors | unknown id → `404 BUSINESS_DAY_NOT_FOUND { business_day_id }` |
| Statements | **6, fixed:** the day (1), lines (1), voids (1), comps (1), returns (1), `staff_names` for `consumed_by` (1) |

**Client** (`apps/client/src/features/admin/food-cost/`): a list of days and a day detail.
- Every money figure is labelled **"Menu cost"** (I12).
- A day with `unreliable` shows **"Unreliable — recipes cover N % of sales"**.
- `fc_bp` null → "—".

### 6.7 Event `OrderCosted` v1 — **frozen shape (OQ-1)**

```typescript
// packages/events/src/events/order/OrderCosted.v1.ts — stream 'order', stream_id = order_id
export const OrderCostedPayload = z.object({
  order_id: z.string(),
  trigger: z.enum(['bill_close', 'day_close']),
  bill_id: z.string().nullable(),                       // bill_close: the bill; day_close: null
  config_version: z.number().int().nullable(),          // the applied snapshot's; null only with no config (§6.2)
  snapshot_hash: z.string().nullable(),
  lines: z.array(z.object({
    order_item_id: z.string(),
    line_kind: z.enum(['item', 'option_child', 'deal', 'deal_part']),
    business_day_id: z.string(),                        // C17 placing day
    added_seq: z.number().int().positive(),             // ItemAdded seq
    quantity: z.number().int().nullable(),              // sale-unit quantity costed
    recipe_version_ids: z.object({
      item: z.string().nullable(),
      options: z.array(z.object({ option_id: z.string(), recipe_version_id: z.string().nullable() }).strict()),
    }).strict(),
    cost_basis: z.enum(['menu']),
    unit_cost_minor: z.number().int().nonnegative().nullable(),
    line_cost_minor: z.number().int().nonnegative().nullable(),
    cost_status: z.enum(['costed', 'partial', 'no_recipe']),
  }).strict()).min(1),
}).strict();
```

Fixtures:
- dine-in bill close;
- deal with parts;
- weighed line;
- day close with a pending weight;
- not configured.

`LineComped` additive fields (02b O-1): `comp_kind: z.enum(COMP_KINDS).optional()`, `consumed_by: z.string().nullable().optional()`.

---

## §7. Cross-cutting (this part only)

| Item | Rule | YAGNI check |
|---|---|---|
| Logging | `sale_cost.costed { trigger, orders, lines, partial, no_recipe, ms }` at info, once per hook call. `sale_cost.inputs_built { snapshot_hash, items, dropped }` once per apply. `sale_cost.line_after_close` at warn. No payload values, no names | Needed to see the pilot's coverage without a DB |
| Concurrency | Single writer. The hooks run inside the closing transaction, so "has no cost row" and the insert are one atomic step. A command retry is idempotent by `command_id` (no second `OrderCosted`) | No lock beyond the writer |
| Rebuild | `reset` + replay gives byte-equal rows (test 22) | — |
| Memory | One `CostInputs` memo, replaced on apply | — |
| Privacy | `consumed_by` is a staff id; names only at read (`staff_names`) | — |

---

## §8. Client contract

1. **Owner app — Settings → Ordering → Comp reasons:**
   - each chip row gains a kind select, with the five labels of row A-1, in English and Urdu (urdu-todo);
   - saving sends `comp_reason_chips` and `comp_reason_chip_kinds` together (01b B-1).
2. **Staff comp dialog** (02b O-2): "Who ate?" appears only for a meal kind, with an optional staff picker (search by name). The approver card shows "for {name}".
3. **Hub admin — Reports → Food cost** (§6.5, §6.6):
   - day list, then day detail;
   - "Menu cost" label;
   - the "Unreliable" mark;
   - comps grouped by kind with "for {name}";
   - voids by disposition;
   - returned after the bill.

No offline queue change (`CompLine` was already queueable or not, as today).

---

## §9. Error catalogue additions

| Code | Status | `details` | Condition |
|---|---|---|---|
| `BUSINESS_DAY_NOT_FOUND` | 404 | `{ business_day_id }` | §6.6 |

**Reasons on existing codes:**
- `400 VALIDATION_FAILED`:
  - `{ field: 'consumed_by' }` (C11);
  - `{ field: 'comp_reason_chip_kinds' }` (B-1);
  - `{ field: 'to' }` (§6.5).
- `404 STAFF_NOT_FOUND { staff_id }` from `CompLine` (C11).

Appended to F §6.2 and `@pos/domain/src/errors.ts` (row F-1).

---

## §10. Tests

### 10.1 Pure (`packages/domain/src/inventory/sale-cost.test.ts`, `comp-kinds.test.ts`)

| # | Case |
|---|---|
| 1 | `lineShares`: piece line 5 units, 1 removed, 1 voided (wastage), 1 comped → sold 2, comp 1, void_waste 1; remove / void take uncomped first, so a later void of 3 takes the comped unit last (02b §3.4); `remake` line: all live → comp; disposition `other` → void_waste; `moved` / `null` → nothing |
| 2 | `invoiceLineNet`: exclusive price (base − discount); inclusive (base − discount − Σ tax); negative never produced on a credit of the same line |
| 3 | `compKindsOf`: comps `guest_comp` 2 then `staff_meal` 1, `comped_units` 2 → the staff-meal unit trimmed (latest first); 0 → empty |
| 4 | C9 kind resolution: label match case-insensitive; `'other'` chip → other; renamed chip → other; absent `comp_reason_chip_kinds` → other |
| 5 | Coverage: revenue 0 → 10 000; 82 % covered → 8 200 and `unreliable`; a deal is covered only when every part is costed; `divRound` once |
| 6 | Cost cell rounding: three lines of 1/3 minor each sum to 1, rounded once (not 0) |

### 10.2 Hub integration (`apps/hub/test/inventory/sale-cost.int.test.ts`, `usage.int.test.ts`, `food-cost.int.test.ts`)

| # | Case |
|---|---|
| 7 | Dine-in bill with karahi ×2 (per_unit recipe), raita option (plain option with recipe), naan (no recipe): last `CloseSplit` appends `OrderCosted { trigger: 'bill_close', bill_id }`, after `OrdersBilled` in the same transaction. Costs equal `plateCost` rounded once; naan `no_recipe`; karahi line `partial` when its option has no recipe |
| 8 | Split bill (3 item splits): splits 1–2 append no `OrderCosted`; split 3 appends one per order; seating with 2 orders → 2 events |
| 9 | Reopen → add a line → re-close: one `OrderCosted` with only the new line. Reopen → void → re-close: none. Costs of first-costed lines unchanged after a republish in between (C4) |
| 10 | Deal ×2 with a g part: parts costed with `deal_qty` = 2; deal line = `dealCost`, ids `{ item: null, options: [] }`; status rule (all `no_recipe` → `no_recipe`) |
| 11 | Weighed karahi (g, per_measure): costed by the `LineWeightSet` grams; `units = 1`; `unit_cost_minor = line_cost_minor` |
| 12 | `BillClosedEmpty` (every order cancelled): no `OrderCosted` at the close; the day close costs the orders |
| 13 | Day close: carried order, open order, fully voided order → one `OrderCosted` each (`trigger: 'day_close'`), before `BusinessDayClosed`, after `ZReportIssued`; already-costed orders absent; billed on D+1 → nothing for D's lines; a line added on D+1 → `business_day_id` = D+1 |
| 14 | Day close with a live line awaiting weight: costed `partial`, money null; usage marks its recipe's items `partial`, adds nothing |
| 15 | Not configured (no `inventory` key): `OrderCosted` with every line `no_recipe`, cost 0; `theoreticalUsage` coverage 0 when revenue > 0. No branch config at all: `snapshot_hash` / `config_version` null |
| 16 | Return lines: `fix` → not in `OrderCosted`, not in usage; `remake` replacement → costed, all live units in `comp`; original stays `sold` (O20); original comped `remake_quality` → its units in `comp` too |
| 17 | `ItemsReturned` after close: returned units stay `sold`; `sale_line_revenue` drops by the partial credit's net |
| 18 | Revenue fold: inclusive and exclusive bills; discount; a reopen (full credit + re-issue) nets to the new invoice; a 2-split item plan sums both invoices' lines |
| 19 | `theoreticalUsage` dispositions: wastage → void_waste, other → void_waste, staff_meal → staff_meal, moved → excluded (the `StockAdded { reason: 'moved' }` path untouched), null (unstarted part) → excluded; deal void with per-line dispositions (04 V3) |
| 20 | Attribution: a line placed on D, comped and voided on D+1 → counted in D; a carried order's D+1 line → D+1 |
| 21 | `sold_after_count`: count seq between two lines → only the later line's sold + comp; item absent from the map → 0 |
| 22 | Rebuild: `reset` + replay of a day (bill closes, reopen, returns, day close) gives byte-equal `sale_line_costs` and `sale_line_revenue`; a republish before the rebuild changes nothing (values come from events) |
| 23 | Explosion through cooked stock: a paye plate drawn from PAYE-COOKED explodes to raw paye + ghee through the current batch recipe (R-b); a version id past the 3 kept → that line `partial`, its items `partial` |
| 24 | Statement counts (counted with the db spy, the 05 / 08d pattern): `CloseSplit` last split = 05's figure + 1 read + n orders folds + 1 invoice fold; an earlier split + 1 invoice fold only; `CloseBusinessDay` + 2 + n; `theoreticalUsage` = 2 for 1 line and for 500 lines; `SubmitOrder` + 1 (the checkpoint advance only) and no 08c fold |
| 25 | Memo: two bill closes after one apply → one `buildCostInputs`; a new apply → rebuilt once; `sale_cost.inputs_built` logged once |
| 26 | `CompLine` + `consumed_by`: meal chip + staff id → `LineComped { comp_kind: 'staff_meal', consumed_by }`; guest chip + `consumed_by` → `400 { field: 'consumed_by' }`; unknown staff → `404 STAFF_NOT_FOUND`; approval path: `values.consumed_by` kept, `comp_kind` resolved at apply (chip re-kinded between raise and apply → the apply-time kind); no `consumed_by` → `null` |
| 27 | Older `LineComped` without the fields parses; the report reads it as `other`, no consumer |
| 28 | `GET /admin/queries/food-cost`: range of 2 dates with 3 business days (close / reopen / close, R-85) → 3 rows; 32 dates → `400`; `view-reports` required (403 without); FC % and FC % all; comp by kind; 5 statements |
| 29 | `GET /admin/queries/food-cost/:id`: items with deal revenue under the deal and cost from parts; comps with `consumed_by_name`; voids by disposition; returned; unknown id → `404 BUSINESS_DAY_NOT_FOUND`; 6 statements |
| 30 | Concurrency: a `CloseSplit` and a `CloseBusinessDay` racing — single writer: whichever commits first costs the lines; the other finds them costed (no duplicate rows, no second `OrderCosted` for a line) |

### 10.3 Cloud (`apps/cloud/test/settings/comp-chip-kinds.int.test.ts`)

| # | Case |
|---|---|
| 31 | Migration: default chips → default kinds; a branch with custom chips "Staff khana", "Late" → `other`, `guest_comp`; CHECK refuses a length mismatch and an unknown kind; release bump raises `config_version` |
| 32 | Settings PATCH: chips + kinds of equal length saved and delivered in `engine_settings`; length mismatch → `400 { field: 'comp_reason_chip_kinds' }`; chips without kinds → unchanged labels keep their kinds, new labels `other` |

### 10.4 Schema, client, perf

| # | Case |
|---|---|
| 33 | `OrderCosted` v1 fixtures parse; `.strict()` refuses an unknown field; `lines` min 1; `cost_basis` only `'menu'`; registered in `@pos/events` index; the engine replay lists do not contain it (03a test untouched) |
| 34 | Owner app chips editor: kind select per chip, saved together; Urdu labels present (urdu-todo list) |
| 35 | Staff comp dialog: "Who ate?" only after a meal chip; sends `consumed_by`; approval card shows "for {name}" |
| 36 | Hub admin Food cost page: list, detail, "Menu cost" label, "Unreliable — recipes cover 82 % of sales", "—" when revenue 0. **`test:perf` (owner machine only, not the gate):** 40-line bill last `CloseSplit` with costing ≤ +10 ms p95 over the same close without the appender |

### 10.5 Acceptance (story → test)

| Story / ruling | Rule | Tests |
|---|---|---|
| R39-C6 bill-close snapshot | C1, C2 | 7, 8, 33 |
| R39-C6 day-close appender | C3 | 12, 13, 14 |
| R39-C6 config at close (simplification) | C5 | 9 |
| R39-C5 comp kinds + `consumed_by` | C9 – C11 | 3, 4, 26, 27, 31, 32, 34, 35 |
| R39-C10 void waste from disposition | C13 | 19 |
| R39-C11 only tracked food is "moved" | C13 (04 V3) | 19 |
| D12 comps / staff meals are usage; remake both consumed | C12, C14 | 1, 16 |
| S12 / R-c contract | C12 – C17 | 19 – 21, 23, 24 |
| FC % ex-tax by `prices_include_tax` | C18 | 2, 18, 28 |
| R39 "unreliable below 95 %" | C18 | 5, 36 |
| No work on the order path | C19 | 24, 36 |

---

## §11. Build order

Build after 08b (merged) and before 08d-2. 08d-1 and 08c may run in parallel: they share only migration numbers, which are re-taken at merge.

1. **Foundation F-1** (`errors.ts` + §6.2), `COMP_KINDS`, pure `sale-cost.ts`. Cites §4.4, C9, C12, C17, C18. Tests 1–6.
2. **`OrderCosted` v1 schema + fixtures**; **02b O-1 (1)** `LineComped` optional fields. Cites §6.7. Tests 27, 33.
3. **Cloud A-1 migration + 01b B-1 settings wire** + snapshot key. Cites §5.2, C10. Tests 31, 32.
4. **01a A-2 holder hash**; `CostInputs` memo (`apps/hub/src/inventory/sale-cost/inputs.ts`). Cites C8. Test 25.
5. **Hub migration + `sale_cost` projection** (`apps/hub/src/inventory/sale-cost/projection.ts`). Cites §5.1. Tests 18, 22.
6. **Costing core** `costLines(db, inputs, rows)` (C6, deal before parts, fix dropped). Cites C6, C14, C16. Tests 10, 11, 16 (cost part).
7. **05 Q-1 hook list** + `costOnBillClose`; Q-2 counts. Cites §6.1, C2. Tests 7, 8, 9, 12 (close part), 24 (close part), 30.
8. **`costOnDayClose`**; A-3. Cites §6.2, C3. Tests 12, 13, 14, 15.
9. **02b O-1 (2)–(3)** `CompLine.consumed_by` and kind stamping. Cites §6.3, C9, C11. Test 26.
10. **`theoreticalUsage`**. Cites §6.4, C12 – C17. Tests 16, 17, 19, 20, 21, 23, 24 (usage part).
11. **Report queries** §6.5, §6.6. Cites C18. Tests 28, 29.
12. **Clients:** owner chips editor (A-1), comp dialog (O-2), hub admin Food cost page (§8). Tests 34, 35, 36 (UI part). Then the `test:perf` case on the owner's machine.

**12 tasks.** 0 new commands, 2 hub queries, 2 hooks, 1 widened command, 1 cloud migration: inside the size budget.

---

## §12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done

- Tests 1–35 green in the gate; test 36's perf line run once on the owner's machine (`pnpm test:perf`, real disk).
- No engine test edited.
- 05's and 01a's pinned statement / event-list tests updated only with comments naming Q-2 / A-3.
- Every §4.5 row applied with markers; this part is folded into the module 08 file as Part C (v1.3).
- One pilot day: the Food cost report's revenue for a closed day equals the Z report's net sales minus the service charge (ex-tax). This is checked by hand once; any difference is explained (rounding is not line revenue).
- 08d-2 can call `theoreticalUsage` with the R-c signature unchanged (type test).

### 12.2 Endpoint / hook checklist

| § | Command / query / hook | Codes |
|---|---|---|
| 6.1 | bill-close appender (inside `CloseSplit`) | none of its own (never throws; a costing failure is a `partial` line, never a refused close) |
| 6.2 | day-close appender (inside `CloseBusinessDay`) | none of its own |
| 6.3 | `CompLine` (widened) | existing + 400 (`consumed_by`), 404 `STAFF_NOT_FOUND` |
| 6.5 | `GET /admin/queries/food-cost` | 200, 400, 401, 403 |
| 6.6 | `GET /admin/queries/food-cost/:business_day_id` | 200, 401, 403, 404 |
| — | Owner settings PATCH (01b §6.10, widened) | existing + 400 (`comp_reason_chip_kinds`) |

### 12.3 Open questions (Rec = applied in this draft)

| # | Question | Options | Rec |
|---|---|---|---|
| **OQ-1** ⚠️ irreversible | **`OrderCosted` shape** (§6.7) | **(a)** one event per order (as R39-C6 names `order_id`), with C1's four extra line fields; (b) one event per close listing every order (the `OrdersBilled` pattern; 1 fold per close instead of per order); (c) (a) without `business_day_id` / `added_seq` (re-derived from the event store at every read) | **(a)**. (c) makes every usage read scan `ItemAdded` events. (b) breaks the owner's `order_id` key |
| **OQ-2** ⚠️ semi-irreversible (decides which costs history holds) | Re-cost on reopen / carry | **(a)** cost once per line; new lines at the next costing point; (b) re-cost every line at every close, latest wins | **(a)** (C4). A line's cost does not depend on how often its bill was reopened |
| OQ-3 | `remake` replacement line's usage column | **(a)** `comp` (free food served); (b) `void_waste` (the original was the waste) | **(a)**. The theoretical total is the same either way; only the column differs |
| OQ-4 | `fix` return line | **(a)** excluded, no new food; (b) counted like a remake | **(a)** |
| OQ-5 | Returns after the bill (`ItemsReturned`) | **(a)** food stays `sold`, revenue drops by the credit; (b) move returned units to `void_waste` | **(a)**. The report lists returns separately, so the owner sees them |
| **OQ-6** ⚠️ config + event shape | Where the comp kind lives | **(a)** parallel `comp_reason_chip_kinds` array (additive), kind **stamped on `LineComped`**; (b) chips become `{ label, kind }[]` (changes the chips' wire, snapshot shape and every reader); (c) parallel array, kind resolved at read time (history changes when a chip is renamed) | **(a)** |
| OQ-7 | Add "Staff meal" / "Owner meal" chips by default? | (a) no, the owner adds them; (b) add both to the cloud default and backfill | **(a)** (R39-C5: the owner's chips). The owner app hints "Add a Staff meal chip" when no chip has a meal kind |
| OQ-8 | `consumed_by` | **(a)** staff id, meal kinds only, optional; (b) free text; (c) any kind | **(a)** |
| OQ-9 | Keep R39-C6's "config at bill close" now that `0040_config_applied` exists? | **(a)** keep for the pilot (owner ruling); (b) cost at the config applied before the order's `OrderPlaced` (+1 read per close) | **(a)**. Recorded; (b) in §12.4 |
| OQ-10 | A comp, void or weight that lands on D+1 for a D line | **(a)** stays with D (S12 "the day the line was placed"); D's theoretical figures can change after D's sheet closed (08d keeps its frozen sheet; the report reads live); (b) attribute the outcome to the day it happened | **(a)** (contract text) |
| OQ-11 | The projection registry's checkpoint `UPDATE` (+1 statement on every append, also `SubmitOrder`) | **(a)** accept (every hub projection pays it); (b) fold `OrderCosted` inside an existing projection (02b's orders fold) to avoid a new checkpoint | **(a)**. (b) puts 08c code in 02b's fold |
| OQ-12 | FC % figures | **(a)** two: FC % (sold, menu cost) and FC % all (sold + comp + void waste + staff meal); (b) one | **(a)** |

### 12.4 Deferred until needed

| Item | Why not now |
|---|---|
| Deal cost range, suggested price, restatement of past sales | POST (R39, owner) |
| `cost_basis: 'mwa'` (today's cost on sale lines) | C7; MWA exists for 5 A-items only. A new enum value and an event-version decision |
| Costing at the order's placing config (`0040_config_applied`) | OQ-9; pilot simplification R39-C6 |
| Cloud copy / owner-app Food cost report | Needs 06 sync; 07 |
| Per-staff meal limits, staff meal report by person over a month | No pilot story; `consumed_by` is enough to build it later |
| A comp-kind change on an existing `LineComped` | Kinds are stamped facts; a wrong kind is fixed in config for the future |
| Sales cost by category / hour / staff | 07 |

### 12.5 Code-vs-spec findings on `module-02b-tk` (for the reviewer)

| # | Finding | Where | Effect here |
|---|---|---|---|
| G-1 | No `SaleCompleted`. `OrdersBilled` is written only at the **last** split close (`close-split.ts:457`), and **not at all** on `BillClosedEmpty`. 08 v1.2's "bill close" is therefore the last split close, and cancelled orders need the day close | 05 §6.12, §3.10 | C2, C3 |
| G-2 | Returns after the bill (`ItemsReturned`, 05 v1.0.41 DB-12) and kitchen returns (`return_of` fix / remake, 02b O20) are not covered by 08 v1.2 S12 | 05 DB-12; 02b §3.8a | C14, C15 (OQ-3 – OQ-5) |
| G-3 | `orders` has no `business_day_id`, and `business_date` is not unique per day (05 R-85: close → reopen → close one date). The placing day must come from event seq | `0013_orders.sql`; 05 R-85 | C1, C17 |
| G-4 | Hub `0040_config_applied` (05 v1.0.57 P1) already keeps the applied-config history. R39-C6's simplification is no longer forced by cost | `0040_config_applied.sql` | C5, OQ-9 |
| G-5 | 08d's planned migration numbers (cloud `0020`, hub `0028`) are stale: the base has cloud `0026`, hub `0040`. 08d-1 is not built on this base (no `inventory` hub code, no 08d error codes in `errors.ts`) | 08 v1.2 Part D §5, OQ-7 | §5 numbers re-taken at merge |
| G-6 | The config holder exposes `branchConfig()` only, with no applied hash; 08 v1.2 n-8 memoises "per applied `snapshot_hash`" | `sync/branch-config-holder.ts:18` | row A-2 |
| G-7 | Cloud `0009_zones.sql:55` still defaults `comp_reason_chips` to five labels **with "Other"**; 01a v2.4.4 says the default dropped "Other". Check whether a later migration or the service fixed the default; C10's backfill maps a stored "Other" label to `other` either way | `0009_zones.sql:55`; 01a v2.4.4 | C10 |
| G-8 | Invoice `base_minor` with `prices_include_tax`: C18 assumes it is gross and that `taxes[].tax_minor` are the included tax per line. Test 18 pins this against `computeSplit` before task 5 merges | 05 §3.5, `invoice-parts.ts:28` | C18 |

### 12.6 Self-review against the README approval checklist

| Line | ✓ | Note |
|---|---|---|
| §1 Header: name, version, depends on with versions, stories, in / out of scope, inherits F v1.18 | ✓ | |
| §2 Existing architecture | ✓ | |
| §3 Domain rules, decisions | ✓ | C1–C19, outcome table, timeline |
| §4 Contracts: consumes / exposes / carried / shared types / changes to other specs | ✓ | R-c signature verbatim |
| §5 Data model with the query each index serves | ✓ | 1 index, named |
| §6 Endpoints / commands / events in the Phase 3 format, batches of ≈ 8 | ✓ | 2 batches |
| §7 Cross-cutting, YAGNI-justified | ✓ | |
| §8 Client contract | ✓ | |
| §9 Error catalogue | ✓ | 1 code + reasons |
| §10 Tests: per endpoint, concurrency (30), acceptance table | ✓ | 36 |
| §11 Build order with files and sections | ✓ | 12 tasks |
| §12 DoD, endpoint checklist, OQ, deferred | ✓ | |
| Inherits foundation §6 without redefining it | ✓ | |
| No N+1: fixed statement counts | ✓ | Folds are 1 per event; `theoreticalUsage` is 2, fixed |
| R26: every change to another spec in §4.5 with a bump | ✓ | Numbers re-taken at approval |
| Build only what the spec asks | ✓ | POST items in §12.4 |

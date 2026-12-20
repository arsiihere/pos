# 05 Billing — Module Spec

## Final with PRA / Final bill (owner 2026-12-20) — v1.0.101

**v1.0.101 — APPROVED (owner, 2026-12-20: the five points "Final with PRA / Final bill", answered "haan kardo shuru").** On **v1.0.100** (rows BL-4, BL-7). v1.0.97 belongs to the 10 Hub Appliance lanes (`lane-10/*`) and is renumbered at merge. Markers "⚠️ Changed by 05 v1.0.101 (row FB-n)" go in the code and in every section a row names. Tax rules are **unchanged**: B4–B9 rates, inclusion and rounding, §3.4 resolution and `computeSplit` stay as they are, and an invoice computes and records its taxes the same way whichever button closes it.

**The owner's rule.** Tax is always computed and recorded. When a bill is closed there are two choices:

- **Final with PRA**: fiscalized. The invoice goes to the branch's authority adapter (§3.15, B20), and the receipt carries the authority number (B21).
- **Final bill**: the same invoice, the same taxes, recorded in full in the system. It is **not** sent to the authority.

The owner's reason: high-sale restaurants keep the full record and settle with the authority through a tax lawyer or the court. Bank deposits are taxed in any case. The five safeguards below make sure the record never hides anything:

1. Two buttons on both kinds of invoice.
2. The receipt states it.
3. Every report separates the two.
4. "Final bill" needs a permission and is audited.
5. The rider settle offers the same choice.

"PRA" in UI text means the branch's authority: the adapter's display name, which is the uppercased adapter key as B21 already prints it.

| Row | Change |
|---|---|
| **FB-1** close input | `CloseSplit` (§6.12) gains an optional **`fiscalize?: boolean`**. Absent: today's behaviour exactly (R-46): `required = fiscalize_by_order_type[order_type] ∧ after switched_at ∧ adapter ≠ none`. Present, the choice is computed with **available** = `after switched_at ∧ adapter ≠ none`: (a) `fiscalize: true` → `required = true`; on a branch where it is not available → **`422 FISCAL_NOT_AVAILABLE { adapter_key }`**, nothing written. (b) `fiscalize: false` → `required = false`; when available and the **default** (the R-46 value) is `true`, the caller needs **`close-bill-system-only`** (FB-5), else `403 PERMISSION_DENIED { permission: 'close-bill-system-only' }`, nothing written. (c) `fiscalize: false` when the default is already `false` (order type off, adapter none, before the switch) needs no extra permission. `fiscalize_by_order_type` therefore stops being a hard rule and becomes **the default button per order type**: the button the till highlights and the one a close without the field takes. Its owner Billing page label changes to "Default: Final with PRA" (client task). §3.3 rule order: FB-1's checks run after the existing rule 1 (split open, held by the caller), before rule 2. The refusal codes of §3.3 and the B19 buyer ID are unchanged: on a `required = false` close, H8-3 / R-46's `PAYMENT_MODE_NOT_FISCAL` check is skipped (only a fiscalized split needs authority codes). The B19 buyer-ID rule stays as jurisdiction data: the threshold applies on both kinds (the buyer is recorded in `invoice_buyers` either way). |
| **FB-2** event field | `InvoiceIssued` v1 `fiscal` (`invoice-parts.ts` `FiscalSnapshotSchema`) gains an optional **`choice?: 'authority' \| 'system_only'`**, added under the R29 rule for optional additive fields before the pilot. It is written on every invoice issued by a close where **available** was true: `'authority'` when `required`, `'system_only'` when not. It is absent when not available, the same as every invoice issued before v1.0.101. A credit invoice (reopen, return) copies its original's `fiscal`, `choice` included (H9-6, unchanged). **Reading** for reports (FB-3): an invoice counts as **sent** when `fiscal.required` is true, and as **system only** otherwise, whatever the reason. `choice` only tells an override apart in the audit and in the owner view's detail. No new event. |
| **FB-3** reports | X (§6.25), Z (§6.26, `buildReport`), the shift paper and the owner view's day money split the day's sales by FB-2's reading. Two lines each: **"Sent to {AUTHORITY}: invoices n, Rs gross, tax Rs t"** and **"System only: invoices n, Rs gross, tax Rs t"**. `t` = Σ the invoices' `taxes[].tax_minor`; credits net against their own kind (a credit of a system-only invoice is system only). `ZReportIssued` v1 `report.sales` gains an optional **`by_fiscal?: { sent: { invoice_count, gross_minor, tax_minor }, system_only: { … } }`** (R29 additive; 07 v0.9.1 §4.3's "added keys only, X/Z byte-identical apart from them" rule). The lines print only when the branch's adapter ≠ none or the day has a sent invoice; otherwise the X/Z are unchanged (every invoice is system only, and saying so twice adds nothing). Statement counts: the Z reads invoices already (§6.26), so there is no new statement; the X adds none (same read). |
| **FB-4** receipt | 03c v1.0.41 row FB-R1: an invoice with `fiscal.choice === 'system_only'` prints, where B21's fiscal block goes, the inverse bar **`NOT A {AUTHORITY} INVOICE`** and the line "Tax is recorded in the system." (Urdu receipts: the same in Urdu, 03c §Urdu rule). Not printed when `choice` is absent (no authority: today's receipt, goldens unchanged). The check bill (§6.30 / 03c) is unchanged: it is not an invoice. |
| **FB-5** permission | 01b v1.22 row FB-P1: new permission **`close-bill-system-only`**, group `bills`, scope branch, allowed-only (no approval request; 05-Q2), defaults **Owner** and **Manager**. Cloud grant in migration `0035` (lane-local, unmerged; the same block as `pause-delivery-area`, 12 v1.5 DR-5), and the older-migration pins move as for DR-5. |
| **FB-6** audit | 04 audit map: `InvoiceIssued` with `fiscal.choice === 'system_only'` **and** a default of `true` (an override, FB-1 (b)) writes **`bill_closed_system_only`** (subject `bill`, actor the closer, details `{ bill_id, split_no, invoice_no, gross_minor, tax_minor }`). It is derived from the event, with no new statement in the close (the audit fold, as every 05 audit row). The FB-1 (c) closes are not audited as overrides; they are visible in FB-3. |
| **FB-7** rider settle | 12 v1.6 row FB-D1: `SettleRider` (#8) gains `fiscalize?: boolean`, passed to each key's inner close (FB-1 rules, the same permission for an override). One choice per settle; the RiderSettle screen shows the two buttons. Built with #8, which waits for lane-10's `CloseSplit` change; see the lane-10 request note. |
| **FB-8** client | Desk PayCol, takeaway PayPanel and the bill screen: when available, **two buttons** "Final with {AUTHORITY}" and "Final bill". The default button (FB-1) is the primary, and the other is shown only to holders of `close-bill-system-only` when the default is Final with PRA. When not available, one button "Final bill" (today's "Close" label renamed). `FISCAL_NOT_AVAILABLE` gets en / ur error strings. The owner Billing page relabels `fiscalize_by_order_type` (FB-1). |
| **FB-9** owner view | 07 v0.9.13 row FB-O1: the day money and the branch card add "Sent to {AUTHORITY}" and "System only" (gross and tax) from `ZReportIssued.report.sales.by_fiscal` (open day: the hub's live money read, the same split), plus a **year-to-date** total of both for the owner ("totals for the lawyer"). The cloud stores both per day; the year-to-date total is a sum over days (no new hub statement). |

### Errors (§9 append; foundation §6.2 append, no bump)

| Code | Status | When |
|---|---|---|
| `FISCAL_NOT_AVAILABLE` | 422 | FB-1 (a): `fiscalize: true` on a branch whose adapter is `none` or before `switched_at`. Details `{ adapter_key }`. |

### Migrations

None on the hub (events only; the projections read `fiscal` from the event payload already). Cloud: the grant in `0035` (FB-5). Owner view: per-day `sent` and `system_only` columns on the cloud's day table. This is 07's migration, numbered at build after lane-10's 07 v0.9.12 migration.

### Tests (05 §10 append)

- **⚠️ Floor (lead ruling 2026-12-20):** the Final bill close, the Final with PRA close and `FiscalizeLater` take every invoice number through `nextInvoiceNumber` (05 v1.0.97 B-1; no new MAX+1 site); each has a test that its number is never below the stored floor (`invoice_number_floors`).

| # | Test |
|---|---|
| FB-t1 | Close without `fiscalize`: byte-identical to v1.0.100 for each order type and setting (fixtures from the existing close-split tests), `fiscal.choice` set only when available. |
| FB-t2 | `fiscalize: true` on a default-off order type → `required`, outbox row `pending`, the receipt's fiscal block; on adapter `none` → 422 `FISCAL_NOT_AVAILABLE`, nothing written. |
| FB-t3 | `fiscalize: false` on a default-on order type without the permission → 403, nothing written; with it → `required: false`, `choice: 'system_only'`, `PAYMENT_MODE_NOT_FISCAL` not raised, taxes equal to the fiscalized close of the same split (same `computeSplit` output), audit `bill_closed_system_only` with gross and tax. |
| FB-t4 | Reopen / return of a system-only invoice: the credit copies `choice`; FB-3 nets it under System only. |
| FB-t5 | X and Z `by_fiscal` lines: sums equal Σ invoices by kind; `ZReportIssued` parses; a day with adapter `none` and no sent invoice prints today's X/Z byte-identical. |
| FB-t6 | Receipt goldens (03c FB-R1): system-only en and ur; no-authority receipt unchanged. |
| FB-t7 | Client: two buttons when available, primary = default, override hidden without the permission; one "Final bill" when not available. |
| FB-t8 | 12 #8 with `fiscalize: false` (with #8). |

### Build order and file owners

Files that one of the `lane-10/*` branches changed since its merge-base (checked 2026-12-20, `git diff` per branch) are **lane-10's**. They are built by lane-10, or by lane-05 after lane-10 merges, as the owner chose for `close-split.ts` (12 v1.5 S-4, the lane-10 request note).

| Step | Files | Owner |
|---|---|---|
| 1 | `packages/events/src/events/bill/invoice-parts.ts` (FB-2 `choice`), `packages/events/src/events/hub/ZReportIssued.v1.ts` (FB-3 `by_fiscal`), `packages/domain/src/permissions.ts` (FB-5), `@pos/domain/src/errors.ts` + en / ur strings (`FISCAL_NOT_AVAILABLE`) | ours |
| 2 | `packages/domain/src/billing/report.ts` (FB-3 X / Z lines), `packages/domain/src/billing/docs.ts` (FB-4 bar; FB-3 report blocks) and their goldens | ours |
| 3 | `apps/hub/src/billing/commands/close-split.ts` (FB-1 input, checks, `choice`) | **lane-10** |
| 4 | `apps/hub/src/billing/lanes/day-close.ts` (Z `by_fiscal` written by the day-close appender, if `buildReport` alone does not cover it), `apps/hub/src/billing/projections/billing.ts` (only if a read of `choice` is needed; FB-3 reads the payload) | **lane-10** |
| 5 | `apps/hub/src/audit/*` audit map row (FB-6) | ours |
| 6 | cloud `0035` grant (FB-5) and its pins | ours (lane-local migration) |
| 7 | client desk PayCol / BillCol, takeaway PayPanel, `features/billing/BillScreen.tsx`, `features/billing/errors.ts` (FB-8); `features/billing/api.ts` and `contracts.ts` are **lane-10's** (the `fiscalize` field goes on the close call there) | ours, except the two lane-10 files |
| 8 | owner view: `apps/hub/src/owner-view/push.ts` / `worker.ts`, `apps/cloud/src/modules/owner-view/ingest.ts` / `reads.ts`, `apps/client/src/features/owner-view/*` (FB-9) | **lane-10** (07 v0.9.12 changed them) |
| 9 | 12 #8 `fiscalize` (FB-7) | with #8, after step 3 |

Steps 1, 2, 5, 6 and the parts of step 7 that are ours can be built now. Steps 3, 4 and 8 wait for lane-10, as `SettleRider` does. Until step 3 lands, the client shows today's single button (no seam with fake behaviour).

### Open questions (docs/OPEN-QUESTIONS.md 05-Q1 – 05-Q5)

Each has a recommended answer; they do not block steps 1–2.

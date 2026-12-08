# Hostile review — QA round 14 DINE

- **Spec(s):** `docs/specs/02a_Tables_Spec_v1.1.20.md` (DN-57 – DN-62); `02b_Ordering_Spec_v1.0.48.md` (DN-B53 – DN-B55); `03b_KDS_Pass_Spec_v1.0.29.md` (KQ14-1, KQ14-2); `03c_Printing_Spec_v1.0.26.md` (PQ14-1).
- **Compared against:** 02a v1.1.19, 02b v1.0.47, 03b v1.0.28, 03c v1.0.25; the binding lead rulings in `docs/reviews/00-qa14.md` (DINE rows QA14-7, -13, -14, -20, -22, -25, -26 and the NITs); the working tree of `lane-05/dine-qa14-fix` on `a586e248`.
- **Date:** 2026-12-08
- **Reviewer:** fresh-context hostile review (read only; no tests run by the reviewer)

**Verdict: NOT APPROVED → fixed, see dispositions — 0 BLOCKER, 4 MAJOR, 7 MINOR, 2 NIT.** QA14-14 cancelled food other guests paid for on amount / equal splits (H-1), missed lines split across invoices (H-2) and consumed stock for dishes never cooked (H-3); QA14-7's Discard could drop an order the hub already had (H-4). All four are fixed with tests. The reviewer agreed that leaving out the BBQ-round NIT is correct (escalated, below).

## Findings and dispositions

| # | Sev | Row | Finding | Disposition |
|---|---|---|---|---|
| H-1 | MAJOR | KQ14-1 | "Returned in full" was decided per invoice. An amount / equal split's invoices each carry every line at full units, so returning one guest's half closed all the unserved food. | **Fixed:** decided per **bill** (`billReturnedInFull`, 1 statement): every live sale invoice of the bill has all its units returned, this return included. Test "[hostile H-1] equal split in 2". |
| H-2 | MAJOR | KQ14-1 | An items split puts one line's units on two invoices; a per-invoice test never closed it. | **Fixed** by H-1's bill-level rule (units summed over the bill's live invoices). Test "[hostile H-2] items split". |
| H-3 | MAJOR | KQ14-1 | `ItemServed` on a line never started consumes its reserved stock (03a §3.7) — stock spent on a dish never cooked. | **Fixed:** a never-started line's reservations are released first (`ItemRemoved`'s releases, `StockReleased { reason: 'removed', alert_id }`) and its serve consumes nothing. Test "[hostile H-3]" (fail-first verified). |
| H-4 | MAJOR | DN-B53 | The banner showed "1 order not sent" before the hub read answered, and a read with no answer counted as "not sent", so Discard could drop an order the kitchen had. | **Fixed:** `keptIsOnHub` → `on_hub` / `not_sent` / `unsure` (reads throw on no answer). "Checking 1 order…" until it answers; no answer or offline → "Not sure 1 order was sent · Check again / Send" (no Discard; Send is the same ids, D32); Discard reads again first. 2 new dine-u2 tests. |
| H-5 | MINOR | DN-B53 | Seated (not free-table) rounds kept in the command queue still drain by themselves after a reload. | **Escalated to the lead:** the command queue is NET's (`lane-05/net-hardening`); not edited here. QA14-7's ruling covers the free-table kept cart this lane owns. |
| H-6 | MINOR | DN-B53 | The banner's Send cleared the banner even when `sendFree` returned early (nothing sent). | **Fixed:** the banner is cleared inside `sendFree`, once the send really starts. |
| H-7 | MINOR | KQ14-1 | A day-closed or carried order (not in the engine) would get `ItemServed`. | **Fixed:** orders the engine no longer holds (`isOrderInEngine`) are skipped. |
| H-8 | MINOR | DN-60 | For the taker the legend's bill chip counts every asked seating on the floor, while Needs you lists only theirs. | **Accepted, documented:** the legend counts the floor its filter shows (every state, pre-existing for all chips); Needs you is the personal list. No change. |
| H-9 | MINOR | DN-57 | "Drinks ready" is decided by `is_counter` only. | **Accepted:** the ruling words it "counter drinks ready = Drinks ready"; counter lines are drinks in the pilot menus. |
| H-10 | MINOR | KQ14-1 | The "Refunded · don't cook" notes live in memory; a reload loses them. | **Accepted, documented in KQ14-1:** the rows are gone either way and the REFUNDED paper slip is the record. |
| H-11 | MINOR | KQ14-1 | Missing tests: splits, items split, stock, partial then rest. | **Added** (6 tests in `qa14-refund-cancel.int`). Partial-then-rest also found that the tile's money test (net ≤ 0) misses a bill returned in two steps (two credits round separately: Rs 307 + Rs 1,989 of Rs 2,297); **fixed:** DN-58's tile mark now tests units, as the close does. No amount changes. Day-closed skip is a one-line guard, not separately tested. |
| H-12 | NIT | DN-B55 | The 99 note checked the new line's quantity, not the merged sum. | **Fixed:** `mergeInto` + the sum; cart test. |
| H-13 | NIT | KQ14-1 | `refundedText` dropped "1 ×" for one unit. | **Fixed:** always "N × item"; `RefundedNotes.test.ts`. |

## Escalations to the lead

1. **BBQ round = one ticket (QA14 NIT).** Pulling a round's later lines onto the first fire's ticket broke 18 print tests that encode owner-approved 03c P1 (one ticket per order per station per fire), v1.0.15 #1b and PQ2-2. The cause is staggered fire (Chicken Tikka 14 min vs Seekh 12 min fire at different times). Needs an owner ruling on 03c P1; not built.
2. **H-5:** seated queued rounds drain by themselves after a reload: NET-owned queue code.

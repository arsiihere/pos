# 16 Stock shortage on the owner's phone: module spec (DRAFT)

| | |
|---|---|
| Module | 16: story S-8 of 08e |
| Version | **v0.1** (2026-12-29), DRAFT: not reviewed yet; pictures 65 and 66 wait for the owner's OK |
| Extends | 07 (owner day document, owner app), 08 (the closed sheet, S13, E3-8 to E3-19) |
| Owner's words (2026-12-29) | "The five biggest shortages in rupees for each day, and clearly 'sheet not closed' where it was not. Show unreliable lines as unreliable, never as a loss." |

## 1. Words

**Shortage**: more was used than the recipes say; the sheet's flag `over`. No text says theft or loss. "Less used" (`under`) is not a shortage and is not shown here.

## 2. Rules

- **K-1 Only the closed sheet.** Every figure is copied from `DailySheetClosed`; nothing is worked out again, on the hub or in the cloud. The sheet and the phone can never disagree.
- **K-2 The list.** Items with `flag = 'over'`, by rupees, the biggest first, equal ones by name. The first five with name, quantity and rupees; the others as one line with their number and sum. The day's sum holds all of them. An item inside the branch's limits (3 % and Rs 500 unless changed) is no shortage, as on the sheet.
- **K-3 Which end.** An item with `high` (E3-9) shows the end nearer to zero with "at least", and that end is in the sum: the phone never names more than is certain.
- **K-4 Unreliable.** Items with `flag = 'unreliable'` stand apart: "Not reliable (1), not in the sum", each with its name and its first reason in the sheet's words. No rupees and no quantity beside them. An item without a cost is one of them (`no_cost`). When all items are unreliable for one reason, one line says so.
- **K-5 States of a day, each in words:** the day is open; closed and the sheet is not closed; the sheet is closed, with a shortage, with none, or with nothing reliable; the hub is older and sends nothing ("not known yet"). "No shortage" is said only when at least one item was reliable; unreliable ones are still named under it. Never a 0 for something not known.
- **K-6 When it arrives.** A sheet is closed after its day, or days later. The hub's worker takes a closed day whose sheet is newer than its document before the 14-day refresh, so that the phone has it after the next tick (about a minute).
- **K-7 The document (07).** Optional `shortage` in the owner day: `null` = no sheet yet; else `{ closed_at, value_minor, count, top: [{ stock_item_id, qty, stock_unit, value_minor, at_least? }] (≤ 5), unreliable: [{ stock_item_id, reason }], items }`. Names come from `meta.names.stock_items`. Absent = an older hub. The cloud goes out before any hub that writes it. A day before the update gets it when its document is built again (14 dates).
- **K-8 The page.** "Stock shortage" in the owner app, one branch, the last 14 business dates, newest first; two sessions on one date stand apart with their number. The home page has one row for the newest closed day, which opens it. With several branches chosen, the home page has a row per branch.
- **K-9 Rights.** Whoever sees Leakage in the owner app sees this; a person of one branch sees only that branch.
- **K-10** Read only: no command, no push message, no change to the sheet.

## 3. Tests

| # | What |
|---|---|
| K-T1 | 7 over: five, then two as one line, the sum of all seven; equal rupees; fewer than five; none |
| K-T2 | unreliable with a big value: not in the list, not in the sum, no figure; all unreliable; one reliable and exact, the rest unreliable |
| K-T3 | `high`: the end nearer to zero, "at least"; `under` never shown |
| K-T4 | open; closed without a sheet; sheet closed two days later arrives with the next tick, before older refreshes |
| K-T5 | document with and without the key against the cloud's schema; an old document reads "not known yet" |
| K-T6 | rights: another branch's person; a person without the owner's figures |
| K-T7 | phone, tablet, laptop; English and Urdu; the rupees equal the branch's sheet to the paisa |

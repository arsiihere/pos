# 16 Stock shortage on the owner's phone: module spec

| | |
|---|---|
| Module | 16: story S-8 of 08e |
| Version | **v0.2** (2026-12-29), **READY**: the first review (1 BLOCKER, 5 MAJOR, 6 MINOR) is fixed here; pictures 65 and 66 (`docs/design/08e/phase-s8/`) approved by the owner on 2026-12-29 |
| Extends | 07 (owner day document, owner app), 08 (the closed sheet, S13, E3-6 to E3-19) |
| Owner's words (2026-12-29) | "The five biggest shortages in rupees for each day, and clearly 'sheet not closed' where it was not. Show unreliable lines as unreliable, never as a loss." |

## 1. Words

**Shortage**: more was used than the recipes say, above the branch's limits: the sheet's flag `over`. No text says theft or loss.

## 2. Rules

- **K-1 Only the closed sheet.** Every figure is copied from `DailySheetClosed`; nothing is worked out again, on the hub or in the cloud.
- **K-2 The list.** Items with `flag = 'over'`, by rupees, the biggest first, equal ones by id. The first five with name, quantity and rupees; the others as one line with their number and sum. The day's sum holds all of them.
- **K-2a The limits are said.** `over` needs more than the percent **and** more than the rupees of the sheet's own `settings`, so Rs 2,900 at 2.9 % is not in it. Beside the sum: "Above your limits: 3 % and Rs 500", with the limits that sheet was closed with. A day with none reads "Nothing above your limits", never "No shortage".
- **K-3 Which end.** An `over` row with `high` (E3-9) has its own figures at the end nearer to zero; that end is shown and summed, with "at least". If any `over` row has `high`, also the sum, the "more items" line and the home row say "at least".
- **K-4 Unreliable.** Items with `flag = 'unreliable'` stand apart: "Not reliable (1), not in the sum", each with its name and one reason, no rupees and no quantity. The reason is the first of the sheet's own, else the first doubt of the opening (a row can have only a doubt). Closed list: `baseline`, `coverage`, `estimated`, `no_cost`, `cooked_excluded`, `cooked_partial`, `usage_partial`, `moves_after_count`, `sales_after_count`, `link_changed`, `late_count`, `opening_estimated`, `opening_used_after`, `opening_incomplete`. The texts hold no quantity. When all items share one reason, one line says so. A reason never says that a night was not counted when only its sheet was not closed (PS8-04): with no opening for any item the page says "First sheet: there was no count the night before" only on the branch's very first day, "First sheet: there was no opening count" when only days without a sheet stand before it, and "The sheet before this one was not closed" when that is the reason.
- **K-4a The sheet's own warnings travel along.** A row the sheet marks "may be one of the items not in this calculation" or "some had no bill amount" says so on the phone too.
- **K-5 States of a day, each in words:** open; closed, sheet not closed; closed sheet with a shortage, with nothing above the limits, or with nothing reliable; a sheet without items; "not known" (an older hub sent the day). When some items are unreliable, "Nothing above your limits" names how many it speaks for: "in 1 of 40 items; 39 not reliable". A day before the newest closed sheet can not be closed any more: it reads "Sheet was not closed", without a hint to do it.
- **K-5a The branch is offline.** While 07 shows the branch as not live, a day without a sheet reads "Not closed when the branch last reported, 23:50".
- **K-5c An open page follows (PS8-01).** The page and the home row are read again every minute while they are seen, and at once when they are seen again. A later read that fails keeps the days; a right taken away takes them away.
- **K-5b Stock not set up.** A branch without items to count every day has no home row; its page says that no item is counted every day and where to set it. The menu entry stays: hiding it would need a read on every page.
- **K-6 When it arrives.** The worker takes a closed day whose `daily_sheets.seq > owner_days.built_seq` after its picks 1 to 3 and before pick 4: normally with the next tick; after an update or several late sheets one day per tick.
- **K-7 The document (07).** Optional `shortage` in the owner day. `null` = no sheet; else `{ closed_at, items, limits: { pct_bp, value_minor }, value_minor, count, at_least?: true, top: [{ stock_item_id, qty, stock_unit, value_minor, at_least?: true, unpriced?: true, maybe_left_out?: true }] (≤ 5), unreliable: [{ stock_item_id, reason }], under }`. `items` = rows of the sheet; `under` = the number of rows used less. Money is an integer here, as elsewhere in the document; the event's decimal string is converted exactly. `unreliable` has no cap: 200 rows are about 15 KB. Absent = an older hub; no schema version bump. **The cloud goes out before any hub that writes it.** 07 gets its version bump and "Changed by" mark.
- **K-8 The page.** "Stock shortage" in the owner app, one branch, the last 14 business dates, newest first; two sessions on one date stand apart with their number. The home page of one branch has one row for the newest closed day, which opens the page; with several branches chosen there is no row. Under the list one line "1 item: less used than the recipes say", without rupees, since a miscount shows as more one night and less the next.
- **K-9 The read.** One cloud route selects only `shortage`, the state and the date of the days, with `assertBranchAllowed`; names come from `stock_items` by id, archived ones included. It is in the owner app only, never on the hub's pages.
- **K-10** Read only: no command, no push message, no change to the sheet.

## 3. Tests

| # | What |
|---|---|
| K-T1 | 7 over: five, then two as one line, the sum of all seven; equal rupees; fewer than five; none, with the frozen limits |
| K-T2 | unreliable with a big value: not in the list, not in the sum, no figure; a row with only an opening doubt has a reason and the cloud takes the day; all unreliable; 1 of 40 reliable |
| K-T3 | `high`: the end nearer to zero; "at least" on the sum also when that row is the sixth; `under` counted, no rupees |
| K-T4 | open; closed without a sheet; a sheet closed two days later is picked before older refreshes; a skipped day; two sessions on one date |
| K-T5 | document with and without the key against the cloud's schema; an old document reads "not known" |
| K-T6 | another branch's person is refused; an archived item keeps its name |
| K-T7 | branch offline; no items to count; the sheet's two warnings |
| K-T8 | phone, tablet, laptop; English and Urdu; the rupees equal the branch's sheet to the paisa |

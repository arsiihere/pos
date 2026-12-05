# DRAFTS for the desk lead — 05 / 05a / 01d (no version)

**Status: decided by the desk lead on 3 Dec** (each draft's status is under its heading). Drafts were not numbered and are not applied here. The desk lead decides whether and where each lands (05 after v1.0.60; 05a after v1.0.11; 01d after the fix lane's v1.3.20). Each cites the 02a-dine GAPS row it serves. Nothing here is a ruling except where an owner ruling is named.

---

## D1. 05a — "Order taker tablet" preset (GAPS DN-G1)

**Status (desk lead, 3 Dec): APPROVED → 05a v1.0.12, written inside the U2 code lane (not in this spec lane).**


> **Order taker tablet preset.** The device form (05a §6.3, form defaults) gains a preset **"Order taker tablet"**: hardware `tablet`, access `everyone`, screens **`['dine_in']`** only. The owner may add screens afterwards. The existing `tablet` default (`dine_in` + `manager`) stays for other tablets. A profile whose only screen is `dine_in` is shown by the client without a tab bar (02b §8, client only). Deep links to a screen the device lacks (`#/orders/…`, `#/desk`) keep §… M-11's fallback to the inbox. No command, event or migration; no change to `SetDeviceProfile` validation (`['dine_in']` is already a valid list).
>
> Tests: the preset fills the form with `['dine_in']`; a device saved with it signs in to Dine in with no tab bar; a `#/orders/x` link on it opens the inbox.

## D2. 05 — desk row "+ new items" after a kept ask (GAPS DN-G5; owner ruling 3 Dec C-1)

**Status (desk lead, 3 Dec): APPROVED → 05 v1.0.62, built in U3** (4 Dec: the desk qa8 lane takes 05 v1.0.61; was v1.0.61).


> **The ask is kept after a new round.** From 02a v1.1.14, `OrderPlaced` / `OrderLinesAdded` no longer clear `bill_requested_at` (02a §3.1). The `open-bills` row of a BILL_REQUESTED seating keeps its `asked_at` and its place in the queue (DB-13). The row shows **"+ new items"** while the bill holds any line whose order was placed (or whose lines were added) after `asked_at` — from the bill's orders already read by `openBills` (no new statement). The flag clears when the cashier opens the bill (the bill view shows the new lines marked "new since asked"). **Nothing prints** on the ask or on the new round (R7-4); the cashier's Check bill prints the updated bill.
>
> **Paid-twice guard (unchanged rules, restated):** a round sent while the cashier holds the bill joins the same open bill (S6b-5 `bill_order_id`); if the bill was paid meanwhile, the round is refused `409 BILL_NOT_OPEN` and stays on the tablet (S6b-6). The "+ new items" flag is how the cashier sees that the total changed before taking money.
>
> Tests: ask at t1 → round 2 → row keeps t1 and order, shows "+ new items"; open the bill → flag cleared, new lines marked; a round after Paid → `BILL_NOT_OPEN`, no "+ new items"; no print job on ask or round.

## D3. 05 — tablet "Print check bill" (GAPS DN-G19; R7-4) — confirmation only

**Status (desk lead, 3 Dec): APPROVED.** The tablet's "Print check bill" is a **deliberate tap** and sends the **same `bill_ref`** the desk's Check bill sends for that seating (read from the desk's call; no new form). The desk then shows "Check bill printed" (S9).


> The tablet's table sheet sends **`PrintCheckBill { bill_ref }`** for the seating's open bill (05 §6.3, `take-order`, as built). It prints at `billPrinterFor` (the zone / floor bill printer), appends `CheckBillPrinted { source: 'manual' }` and the T-4 tile mark. The result's `printer_name` is shown in the tablet toast ("Printed at Counter printer"); `printed: false` → "No bill printer — ask the counter". No change to 05 is needed; the desk lead only confirms the `bill_ref` form the tablet should send for a seating.

## D4. 01d — `ready_to_serve` names the table; the waiter phone serves (GAPS DN-G4; QA D1-11)

**Status (desk lead, 3 Dec): APPROVED → 01d v1.3.21, in U3.** 01d numbers (4 Dec): fix lane v1.3.20 (reserved, not used by the fix lane — whether it stays reserved is pending the desk lead, GAPS), U3 v1.3.21, desk lane v1.3.22.


> `ready_to_serve`'s display carries the table label (03b identifier, incl. the DN-G11 party label) and the holder's name: "G2 · 3 dishes · Bilal's table". The toast, the inbox row and the waiter's phone use it. The phone's **"I served G2"** sends 02b `MarkServed { order_item_ids }` for the alert's lines (permission `mark-served`; the alert closes by the existing 03b `pass_closures` tick). If the fix lane's 01d v1.3.20 already names the table (D1-11), only the phone action is left. Ready always comes from the Pass (owner ruling 3 Dec #9; no `station_done` setting in the pilot).
>
> Tests: Pass marks G2 ready → toast and inbox read "G2 · 3 dishes"; the phone's I served → `MarkServed` with exactly those lines; the alert closes; a merged seating reads "T5 + T6".

## D5. 05 — collect and carry (GAPS DN-G6) — post-pilot

**Status (desk lead, 3 Dec): POST-PILOT.**


> Not drafted. Kept as written in GAPS DN-G6 for when the owner brings it back.

## D6. 05 (+ 02a fold) — a reopened bill brings the ask back with its original time (GAPS DN-G5; owner answer 3 Dec Q-1) — moved here from the 02a draft

**Status (desk lead, 3 Dec): DECLINED for the pilot — post-pilot.** 05 T-3 stays: a reopen clears the ask (`SeatingReopened` sets `bill_requested_at = NULL`). The text below is kept for history only.


> Moved out of the 02a v1.1.14 text (`02a-v1.1.14-ready.md`) on 3 Dec: it **reverses 05 T-3** (05's reopen path, `SeatingReopened`, sets `bill_requested_at = NULL` today — 02a §3.1 NEEDS_CLEANING bullet and §6.19 fold, both "⚠️ Changed by 05 (row T-3)"), so it is the desk lead's call, landing as a 05 row with its 02a R26 fold.
>
> **Draft rule.** A reopened bill brings the ask back: `SeatingReopened` no longer sets `bill_requested_at = NULL`; it clears `bill_closed` and re-runs the state fold, so a seating that had asked returns to **BILL_REQUESTED with its original asked time** (its old place in the desk queue, DB-13), not the reopen time and not "no ask". For that to work, Paid (`BillClosed`) must **keep** the stored time (it does today: NEEDS_CLEANING is checked first in the fold and hides it; 02a v1.1.14 states this). A seating that never asked reopens to ORDERED / FOOD_ON_TABLE as today.
>
> **Questions for the desk lead:** (1) Is "back at the top of the queue at its old time" right for a full-edit reopen (05 H2-27), or should a reopen show as its own queue reason ("Reopened")? (2) Any 05 reader that assumes `bill_requested_at` is null after a reopen (the desk queue, the T-4 tile marks, the "reprint after the ask is cleared" To-05 row)?
>
> Tests (if adopted): Paid at t2 on a seating asked at t1 → NEEDS_CLEANING, no ask shown; `SeatingReopened` → BILL_REQUESTED with `bill_requested_at` = t1 (not null, not the reopen time); a seating that never asked → reopen gives no ask; replay gives the same time.

## D7. 02b §8 / 02a §8 — "Ask for bill" = one tap + a 5 s Undo toast, no confirm (QA D1-14; R7-4; owner 3 Dec: proposal, QA7-20 stands for now)

**Status (desk lead, 3 Dec): APPROVED, as amended.** Ask for bill = **one tap**, no confirm; the ask goes to the hub **at once**; **Undo within 5 s cancels it** (the desk row disappears); nothing prints either way. This replaces the proposal below, which held the ask unsent for 5 s. Written into `02a-v1.1.14-ready.md` §C3 / §C8 (DN-19b). **OPEN, owner:** a sent ask that Undo cancels needs a hub command that clears `bill_requested_at`, which conflicts with the owner's 3 Dec ruling "no cancel-ask command in the pilot" (02a ready DN-5c, test DN-T17c). The hub half is not specified until the owner rules. Supersedes 02b v1.0.41 QA7-20 in the next 02b version.


> **Proposal, not a ruling.** 02b v1.0.41 **QA7-20** keeps a confirm on "Ask for bill", spread across the whole action row. It stays until the desk lead decides. The 02a-dine frames (SheetBill P/L, Bill slot) are drawn one-tap and marked "one-tap pending desk lead (QA7-20)".
>
> **Rule.** "Ask for bill" is **one tap with no confirm**. It shows a toast for 5 s, "Bill asked for G5 · Undo", and `RequestBill` is sent only when those 5 s are up. This works like the takeaway hand-over undo (02b §8): on `visibilitychange` to hidden and on `pagehide` it is sent at once. Undo within the 5 s cancels it **unsent**: nothing reaches the hub, nothing reaches the desk queue, and no event is written. This needs no cancel-ask command, and the pilot has none (owner 3 Dec). Once sent, the ask ends only as 02a v1.1.14 §3.1 says (Paid, or every order cancelled).
>
> **Why.** Since R7-4 the ask **never prints**. A mis-tap only puts the table in the cash-desk queue, and Undo takes it back before it is sent. The confirm guarded against a wasted print, and that no longer exists. Dropping it also removes the squashed-confirm problem (QA D1-14) and the action-row reflow QA7-15 / QA7-20 work around.
>
> **Offline.** `RequestBill` is queueable (02b §3.12), so after the 5 s it goes to the device queue as today. Undo works the same offline.
>
> **Changes if adopted.** It supersedes 02b QA7-20 (a 02b §8 row in the next 02b version) and adds a 02a §8 client bullet. No hub change, no event, no error code.
>
> **Tests (if adopted).** Tap Ask for bill → toast, nothing sent for 5 s, then `RequestBill` once. Undo within 5 s → no command and the table is not in the desk queue. Page hidden within 5 s → sent at once. A second tap on an asked table → "asked · n min", nothing sent (D1-40). Offline → queued after 5 s.


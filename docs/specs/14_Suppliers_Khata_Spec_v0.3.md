# 14 Suppliers and khata: module spec

| | |
|---|---|
| Module | 14: whom the branch buys from, what it owes them, what it paid; 08e Phase 7 (N-3) |
| Version | **v0.3** (2026-12-28), both reviews done: v0.1 + round 1 (4 BLOCKER, 16 MAJOR, 12 MINOR) + round 2 (1 BLOCKER, 8 MAJOR, 11 MINOR), all fixed. **READY**: the owner approved pictures 35 – 47 on 2026-12-28 (`docs/design/08e/phase-7/`); a design change after that is a new decision. P-47 added (D-10, lead 2026-12-29). P-39: the agreed line names its amount (D-11, owner 2026-12-29); P-36 the preset amount, P-42 Urdu words on the English paper (lead 2026-12-29). The build starts when 08e Phase 6 is on `main` |
| Sources | `docs/stories/14-suppliers-khata-g1-decisions.md` (G1-K, K-1 – K-13), `docs/stories/14-suppliers-khata-rules.md` (KR-1 – KR-34, KO-1 – KO-3). Every name, date and amount here is invented |
| Inherits | Foundation v1.22 §6; not redefined here |
| Depends on | 08 v1.4.9 Part D (`GoodsReceived`, `ReceiptPriced`, S19, E5-1 – E5-21, E6-2); 05 (`petty_cash`, the approval kind, DG-6 "own open shift", the Z); 01b, 05a (screens give rights); 07 (the hub's push); 01a (config snapshot) |
| Rigor | T2. Races: two tablets pay one debt; an approval that comes late; closed by the hub's single writer, `seen_seq` and one transaction |
| Parts | **7A**: suppliers, bills, payments, the statement, its print and copy, the owner app. **7B**: "Settle up" (§3.9). 7A is merged before 7B is; 7B is built beside it while 7A is in QA (owner 2026-12-28) |

## 1. Not in this module

Bill photos (no field), purchase orders, daily wages, comparing suppliers, a bank book, profit and loss, tax, one payment over two branches (it is two entries, KR-26). Joining an old petty cash entry to its goods is Phase 8 (R22); §3.6 only keeps it possible.

## 2. Words

| Word | Meaning | On the screen |
|---|---|---|
| line | one entry of a supplier's page; it changes the debt up, down or not at all | "debt up", "debt down" |
| balance | the **sum of the lines**, nothing else (KR-31) | above 0: "We owe Rs 9,500"; below 0: "**They have Rs 5,000 of ours (advance)**"; 0: "Nothing owed" |
| bill | a line that raises the debt: a delivery, a typed bill, a bill of the opening entry | "Delivery", "Bill" |
| counter | cash out of an open drawer | "From the counter" |

No screen says debit, credit, ledger, or a minus number for an advance.

## 3. Rules

### 3.1 Suppliers

- **P-1 One list per branch, one id (G1-K5, KR-14, KR-15).** The owner edits it in the owner app: `name` (1 – 60), `phone` (optional), `cadence` (`daily` \| `weekly` \| `monthly`), `late_after_days` (1 – 365; preset 2 / 7 / 30), `active`. The hub gets it in the config snapshot as `suppliers: [{ supplier_id, name, cadence, late_after_days, active }]`, **never the phone** (as 08c's meal people).
- **P-2 A new supplier at the door.** `AddSupplier { name }` on the hub makes the id at once; it can be picked and owed the same second, with no internet. It goes up with the push (§3.8); the cloud inserts it only when it does not know the id, moves the branch's config version only then, and from there on the snapshot carries it. Until then the hub's list = snapshot ∪ its own `SupplierAdded`; where both have the id, the snapshot wins. `cadence` and `late_after_days` are `null` until the owner completes it: never late, and the owner app says "Complete this supplier".
- **P-3 The same name** (trimmed, one space, case folded) in one branch is refused on both sides: `409 SUPPLIER_NAME_TAKEN { supplier_id }`; an inactive one counts too, and the screen offers it. Two that arose while the internet was away (one here, one in the owner app) are both kept; the owner app shows "Two suppliers have this name". Nothing is merged by itself.
- **P-4** A rename keeps the id. **Inactive**: not offered for new goods or bills; its page stays, and it stays in "Whom we owe" and payable while its balance is not 0.
- **P-5** 08's E6-2 compares by `supplier_id` first, then by the typed name.

### 3.2 Lines and the balance

- **P-6 Lines are never changed or deleted.** An undo is a line of its own, and the undone line stays, struck through, with a link both ways.
- **P-7** Kinds of line (`debt` = what it adds to the balance):

| kind | from | debt | date |
|---|---|---|---|
| `opening` | `EnterOpeningBalance`, one per bill | + | the bill's date |
| `delivery` | a delivery with a supplier | + its amount; 0 when to follow or already paid | the delivery's business date |
| `amount_written` | `ReceiptPriced`, the first whole amount | + | the delivery's business date |
| `amount_changed` | `ReceiptPriced` after that, or a correction of the delivery | ± the difference | the delivery's business date |
| `bill` | `AddSupplierBill` | + | the typed date |
| `paid` | a payment: counter, owner, bank | − | the date it was paid |
| `reduced` | `ReduceSupplierBill`: `sent_back`, `let_off` | − | the typed date, preset today |
| `money_back` | the supplier gives money back: counter, owner, bank | + | the date it came |
| `advance_before` | `EnterOpeningBalance`: money they already had of ours | − | the opening entry's date |
| `moved_out`, `moved_in` | `ChangeDeliverySupplier` | ∓ | the delivery's business date |
| `undone` | the undo of a line, or of a delivery | the opposite of what still stands | the date of what it undoes |
| `agreed` (7B) | `AgreeSupplierBalance` | 0 | the day agreed up to |

  **A line's date is the day it is about, not the day somebody wrote it**: a 8,900 of 28 Dec undone on 5 Jan leaves 28 Dec, so the balance of 31 Dec becomes the true one and can be agreed (P-36). When the two days differ the row says "written on 5 Jan". The business day a line was written in (P-46) comes from the last `BusinessDayOpened` / `BusinessDayClosed` before it, in the projection. Every line also keeps `recorded_at` and who wrote it (KR-22). **No date is after today** (P-13, P-15, P-16, P-26).
- **P-7a What a line knows.** Besides `debt_minor`, each line of a bill carries `bill_id`, `bill_date` (the delivery's or typed date, also after a move), `settle`, and `amount_minor`: the bill's amount after this line, `null` = to follow. So `settleBills`, lateness and "2 bills without an amount" need the lines alone, on the hub and in the cloud. "After this line" includes the reductions: Rs 9,000 less Rs 1,000 is Rs 8,000; an undone line keeps the `reason` of the entry it takes back.
- **P-7b Already paid from petty cash (KR-4, R21):** while a bill's `settle` is `petty_cash`, every line made from 08's amounts (`delivery`, `amount_written`, `amount_changed`, `moved_*`, `undone`) has debt **0** and shows its amount beside it. Written later, corrected or undone, it never becomes a debt or an advance. Such a bill cannot be reduced.
- **P-8 The balance is `SUM(debt)`**, computed on each read from the lines, on the hub, in the owner app and on paper. No column, cache or document stores a balance; the Z stores the figure it printed, as the Z does with every figure. Test T-1 holds it over random histories, and after a rebuild.
- **P-9 An amount has one home (T3-11, KR-12).** A delivery's amount is 08's: `bill_total_minor`, else the sum of its lines when all have an amount, else "to follow". 14 takes it from 08's events and never asks for it again. `amount_changed` = 08's new amount − 08's old amount, never measured from what the reductions left. An amount taken away → `amount_changed` for the whole of it and "to follow" again; money already paid stands as an advance. **While a bill is to follow its reductions wait** (the same line takes them out of the debt, and `amount_written` puts them back): 10,000 less 2,000, taken away: 0; 10,000 written again: 8,000. The amounts before and after an event are folded from that receipt's own stream up to that event, never from an `inventory_*` table, which in a rebuild is already at its end.
- **P-10 A correction of a delivery (S19) is one bill (KR-5).** The bill's id is the **first** receipt's event id and follows `replaces_event_id`. The reversal of a correction says `replaced: true` (I-1) and makes no line; the replacement makes the one line. Same supplier: `amount_changed` with the difference, none when it is 0. Another supplier in the correction: first `amount_changed` on the old page, then `moved_out` / `moved_in`. The replacement carries the supplier and `settle` as they stand **now** (after P-17 too), not as the first receipt had them. An **undone** delivery: `undone` for all that still stands of the bill; its payments stay, and before the tap the screen says "Rs 22,000 is already paid. It stays as money the supplier has of ours." A waiting counter payment that names a bill which is undone, moved or, for a typed or opening bill, taken back is withdrawn by the system.

### 3.3 Which bill is paid

- **P-11** One pure function, `settleBills(lines)` in `@pos/domain`, for the hub, the owner app and the tests. It gives each bill's `open` amount, state (`to_follow`, `open`, `part_paid`, `paid`, `gone`) and the advance. **Always: the sum of what is open − the advance = the balance** (T-3). A reduction belongs to its bill, and what a bill falls below 0 joins the other money; a payment with picked bills pays those, in bill order, never above what they are open; **all other money** (payments without a pick, the rest of a pick, `advance_before`, less `money_back`) pays the oldest bill first by (`bill_date`, order written). If more money came back than there was, the rest stands as an open bill of its own, "Money back, 20 Dec". What then remains is the advance. It is worked out anew from all lines at every read, so an older bill entered late, or an undo, never leaves an old answer behind (KR-19). The balance never depends on it.
- **P-12 Late (G1-K2, KR-20):** a bill with an open amount, `late_after_days` known, and today ≥ its `bill_date` + `late_after_days`. Today is the open business day's date, else the calendar date of the branch. 16/12 weekly is late from 23/12. A bill to follow is not late; when its amount is written it can be late at once.

### 3.4 Opening balance

- **P-13** `EnterOpeningBalance { supplier_id, bills: [{ date, amount_minor }] (0 – 30), advance_minor?, note? }`, at least one bill or an advance, once per supplier (`409 SUPPLIER_OPENING_EXISTS`). To change it: undo it whole with a reason, enter it again.
- **P-14 Nothing is counted twice (KR-8).** The page lists what is already on the supplier's page and says "Enter only older bills"; beside one to follow: "Its amount comes by itself. Do not enter it." A delivery **dated or written** before the supplier's opening entry, and not on its page when that was entered, never comes onto the page later, whatever way it takes (its supplier given or changed, a correction, `counted_day_id`): `409 SUPPLIER_BILL_IN_OPENING`, "It is older than the opening balance. Add it there, or type a bill." Until the opening is entered the statement carries **every** bill of the page (up to 500), paid ones too; after it the open ones and those of the period. A correction of a delivery from before the list of suppliers keeps that delivery's place in time.

### 3.5 Bills

- **P-15** `AddSupplierBill { supplier_id, date, amount_minor, what (1 – 60), confirm_same? }` for gas, charcoal, a repair. A bill of the same supplier with the same amount within 1 day, delivery or typed, without the confirm → `409 SUPPLIER_BILL_SAME { bill_id }`: "Already there: 22,000 on 20 Dec. Add again?" (KR-9). No open day needed. The same question is asked by `ReceiveGoods` with a supplier, by the first amount written to a delivery, and by P-17, each with `confirm_same`, against **typed** bills within 1 day and other deliveries of the **same** day only: milk for 2,000 every morning asks nothing.
- **P-16 "Reduce the bill" (KO-2, KR-27).** `ReduceSupplierBill { bill_id, amount_minor, reason: 'sent_back' \| 'let_off', date (from the bill's date to today), note (1 – 200) }`, at most what the bill amounts to after earlier reductions (a paid bill may be reduced; the money then stands as an advance). It moves money only. An older paid bill is found by picking its dates on the page; the form says so.
  - `sent_back` on a **delivery whose day has no sheet**: the screen first offers "**Correct the delivery**" (08's form), which lowers stock **and** bill; then there is nothing to reduce.
  - Otherwise, after saving: "**The stock has not changed.**" with "**Take the goods out of the stock**" → 08's Waste form with the reason "**Sent back to the supplier**" (I-3). It opens only where the person may record waste; else the text names what is left to do. **After a typed bill (P-15)** the app cannot know whether its goods were ever in the stock: bad goods that never came in were not (15 O-26), those of an older delivery typed as a bill were (P-14). There the text asks instead of telling: "**The stock has not changed. Did these goods come into your stock? Then take them out, or tonight's count will show them as missing. If they never came in, there is nothing to do.**" Urdu: "اسٹاک نہیں بدلا۔ کیا یہ مال اسٹاک میں آیا تھا؟ تو اسے نکالیں، ورنہ رات کی گنتی میں کم نکلے گا۔ آیا ہی نہیں تھا تو کچھ نہیں کرنا۔" The same button stays, under the same right (lead, 2026-12-30, P8B-40).
  - **Never twice for the same goods.** A delivery that a correction already lowered: the form says "This delivery was already corrected: Rs 22,000 → Rs 19,800" and Save asks once more. A correction that lowers a delivery with a "sent back" reduction: 08's form says "Rs 2,200 was already taken off for goods sent back" and asks once more. Both facts come with the bill; the sums themselves cannot tell which goods were meant.
  - A delivery entered twice and found after its sheet: 08 cannot undo it. "Reduce the bill" to 0 is the way out, and the form's text says so.
- **P-17** `ChangeDeliverySupplier { receipt_event_id, supplier_id, note, settle? }` (KR-13): also after its sheet; also for a delivery without a supplier, where the form asks "Pay later" or "Already paid from petty cash" (`settle`, required then). No stock and no price moves. **What moves is what stands after reductions**; a reduction of a moved bill can no longer be undone (P-30). Payments stay with who got the money; the screen says so and names them, and P-30 moves one that went to the wrong page. A picked payment loses its pick.
- **P-18 A delivery without a supplier** owes nothing and stands under "No supplier" on the Suppliers screen, from the update on; older ones are not listed.

### 3.6 Receiving

- **P-19** Receive picks the supplier from the list (search, "New supplier: Ali"); it replaces the typed name for new deliveries, old ones keep theirs. Without a supplier the four choices are not shown. With one and an amount, one of:

| Choice | What happens |
|---|---|
| **Pay later** (preset for weekly and monthly, and when the cadence is not known) | the bill stands |
| **Pay from the counter** (preset for daily) | the bill is marked **to pay at the counter** (P-21). When the person has an own open shift and may record petty cash, the same tap then sends P-22 for this bill (KR-1); if that fails or waits for approval, the mark stays |
| **Owner paid** | the delivery and a `paid` line, source `owner`, in one transaction, for what is open of **this** bill (an advance they hold comes off first), and it picks this bill; a note is asked, as in P-26 |
| **Already paid from petty cash** (R21, KR-4) | no debt and no drawer movement; the line says "Goods Rs 2,600, paid from petty cash"; not in "Paid to suppliers today" |

  With an amount to follow only "Pay later" and "Already paid from petty cash" are offered (KR-24). A correction does not ask again; the choice stays with the bill. The answer of `ReceiveGoods` gains `bill_id` and `seen_seq`, for the second step of "Pay from the counter".
- **P-20** `GoodsReceived` carries `supplier_id?` and `settle?: 'later' \| 'counter' \| 'owner' \| 'petty_cash'`. "Already paid" has room for the petty cash entries it belongs to: Phase 8 adds an event that names them, no field now.

### 3.7 Money

- **P-21 To pay at the counter (KR-1).** A mark on the bill, set at receiving or on the Suppliers screen (`MarkSupplierBill { bill_id, to_pay: boolean }`). Marked bills stand on the Cash desk under petty cash, "**To pay: 2 suppliers**", for whoever may record petty cash. The mark outlives shift and day; it goes when the bill is paid, undone or unmarked. A bill to follow takes no mark (KR-24). One's own payments of the shift, with their Undo, stand under "Paid" (picture 41 drew them under "To pay", where they would push the guests' bills out of sight). Moved to another supplier (P-17) the mark goes along while something of the bill is open.
- **P-22 From the counter:** `PaySupplierFromCounter { supplier_id, amount_minor, bill_ids? (≤ 20), seen_seq, confirm_advance?, note? }`, permission `record-petty-cash`, device session, approvable, on the caller's **own** open shift (DG-6). One transaction writes `SupplierPaid` and 05's `PettyCashOut` with the same `entry_id`, `supplier_id` and the fixed category `supplier_payment` (KR-18: not in the settings' list, so nobody can switch it off; `RecordPettyCash` refuses it; reports know its name). Both events carry the request's `alert_id`, null when none was needed.
- **P-23 The limit (G1-K1, KR-2, KO-1, KO-3).** Asked for approval when the permission's grant asks, or when **(counter payments to this supplier in this business day that no approval passed and that are not undone in their shift) + this one > `petty_cash_limit_minor`**, over all bills, shifts and people. An advance counts like any payment. An approved payment does not count: 22,000 approved in the morning leaves the day's 10,000 whole; 6,000 + 5,000 asks. 05's own sum of a shift's cash out leaves supplier payments out, and this sum leaves the other petty cash out.
- **P-24 The approval** is 05's `petty_cash` request; its values gain `supplier_id`, `bill_ids`, `confirm_advance`. Supplier's name, what is owed and the bills are read when the card is shown (`requests-to-answer`, as a drop's drawer), so no name is in the alert's event. Nothing is written before it. On approve, in one transaction: the shift is still open (05's rule), every picked bill still has that much open and the whole still fits what is owed or was confirmed as an advance (else `409 SUPPLIER_CHANGED`, the card says so, and the answerer rejects or the asker withdraws). Declined, withdrawn, or cancelled by the shift's close: the bill is to pay again, with "Declined by Hamza" or "The shift closed", shown for 7 days (as long as closed requests are kept). The card's note is read from `supplier_texts`. `last_refused` stands on the supplier's page and on the Cash desk, with the reason the request was closed for; it does not change afterwards.
- **P-25 One waiting payment per supplier (KR-10).** While it waits, another payment, money back or opening entry of that supplier → `409 SUPPLIER_PAYMENT_WAITING { alert_id }`. Bills and deliveries go on.
- **P-26 Owner or bank:** `RecordSupplierPayment { supplier_id, source: 'owner' \| 'bank', amount_minor, paid_on, bill_ids?, reference? (bank: 1 – 40, required), seen_seq, confirm_advance?, note (owner: 1 – 200, required) }`. No drawer, no shift, no open day, no approval.
- **P-27 More than is owed (KO-1):** an amount above the balance without `confirm_advance` → `409 SUPPLIER_OVERPAID { advance_minor }`; the second tap says "Rs 5,000 more than we owe. It stays as an advance." The next bill uses it by P-11.
- **P-28 Two tablets:** `seen_seq` is the supplier's last line the form saw. A newer line → `409 SUPPLIER_CHANGED`; the form reads again, keeps what was typed and shows the new balance. A repeat of the same command is one entry (00's command id). After `SUPPLIER_CHANGED` a ticked bill stays ticked while it is open. After a lost answer the boxes are locked and the next tap sends the same entry, until an answer is here.
- **P-29 The supplier gives money back (KR-29):** `money_back`. Into the counter: `TakeSupplierMoneyBack { supplier_id, amount_minor, seen_seq, note? }`, permission `record-petty-cash`, own open shift, writes 05's `PettyCashIn` with the same `entry_id` and category; above the limit it asks, as 05's "in" does; it never lowers P-23's sum. Approved, it is written whatever the advance is by then. To the owner, cash or bank: `RecordSupplierPayment` with `direction: 'back'`. At most what they have of ours: above it → `409 SUPPLIER_BACK_TOO_MUCH { advance_minor }`; if a bill was lowered, that is entered first. When the payment behind it is undone later, P-11 keeps the sums whole.
- **P-30 Undo (K-10, KR-3):** `UndoSupplierEntry { entry_id, note (1 – 200) }`, once (`409 SUPPLIER_ENTRY_UNDONE`), for `opening` (whole), `bill`, `paid`, `reduced`, `money_back`. A delivery is undone in 08.
  - A counter entry **whose shift is open**: the same transaction writes the opposite petty cash entry (`reverses_entry_id`), without an approval; the drawer's expected cash is right again and P-23's sum is free. Only the shift's own person, with `record-petty-cash` and also without the Suppliers screen (the Cash desk shows Undo on that entry), or a holder of `close-shift-for-others`.
  - **Shift closed** (counted or handed over included): only the supplier's page changes; drawer, shift, Z and P-23's sum do not. The screen says "The drawer of 20 Dec does not change." Needs `close-shift-for-others`. This undo may carry the right entry, `correct: { supplier_id, amount_minor, seen_seq, confirm_advance? }` (P-25, P-27, P-28 hold for it): Rs 9,000 for the 8,900 that was typed, or the right supplier. It writes a `paid` line, source `counter`, with the old date, on no drawer and in no limit, and stands in P-33's list.
  - An approved payment: needs `close-shift-for-others`, open shift or not.
  - A bill, or a delivery undone in 08, takes its reductions with it; undoing one of them later → `SUPPLIER_ENTRY_UNDONE`. Money paid on it stays as an advance.

### 3.8 The owner app

- **P-31** Bills, payments and opening balances are written on the hub only (KR-6). The owner app edits the list of suppliers and **reads** the rest, "as of 14:05".
- **P-32 The way up:** the hub's push (07 §7.2) gains optional `suppliers`: `{ added: [...], lines: [...], head }`: new suppliers first, then the lines after the last one the cloud confirmed, in order, at most 2,000 a push and inside 07's 512 KB; `head` = the hub's last line. `added` and `lines` are `unknown[]` in the envelope and checked apart: **a bad batch is not confirmed and logs ids only, and the days are stored as always**. The cloud stores each line once by `(branch, generation, line_id)` and answers `supplier_ack`, **only to a push that had `suppliers`**, so an old hub never sees an unknown key. A reset of the owner sync starts the lines again under the new generation; until `head` is there the page says "Still loading"; when it stays behind for more than 1 hour, "Some entries did not arrive". "As of" is the time of the last push whose `head` the cloud holds. The cloud goes out before any hub. A pushed line at or below the last stored one that is not the stored one (the day written apart) means the hub was restored from a backup: nothing of the batch is stored and 07's reset is asked for, so the lines start again under the next generation.
- **P-33** Pages: **Suppliers** (the list, its edit, whom we owe), a supplier's **statement** (§3.10, read only), and **"Debt lowered, no cash from the drawer"** (KR-28): owner paid, bank, reductions, undone bills and deliveries, amounts lowered or taken away, changed suppliers, deliveries marked already paid, a counter payment put right after its shift, money back to the owner; who, when, supplier, amount, reason; newest first, by period. No approval, just visible. The Dashboard does not change in this phase.
- **P-34 Texts:** notes, a typed bill's `what` and a bank reference are free text: `hashOmit`, not in events, in the hub's own table `supplier_texts` (hub state: never reset by a rebuild). For P-33 the **note and `what`** go up with their line, digits of 7 and more cut as E6-2 does; the bank reference and phones never do. A phone number typed with a supplier's name is cut, on the hub and in the cloud; a number alone is no name (`VALIDATION_FAILED`).

### 3.9 "Settle up" (7B, KR-32)

- **P-35** On the page, "Settle up": a day (preset yesterday) and "What does the supplier say we owe?". The screen shows our balance at the end of that day, theirs and the difference in words ("They say Rs 2,200 more"), and the lines since the last agreed day (from the day of the oldest entry that was added after it, when there is one; the last three months when nothing was agreed yet). When they have money of ours that day, the box asks which it is: we owe, or an advance with them.
- **P-36** Difference 0 → "**Agreed up to 31 Dec**": `AgreeSupplierBalance { supplier_id, up_to, claimed_minor, seen_seq }` writes an `agreed` line. Not 0 → it cannot be marked; the page offers "Add a bill", "Reduce the bill" and "Owner or bank paid", each with its own date up to that day, which are how a difference is put right. "Owner or bank paid" opened from here starts with the difference when they say less than we do, and empty when they say more. `up_to` not after today and after the last agreed day; `claimed_minor` below 0 is an advance and must be the balance of that day, else `400`; a line written meanwhile is `SUPPLIER_CHANGED`. A payment that waits for an approval does not stand in the way: it is on no page yet.
- **P-37** A line dated on or before an agreed day and written after it is allowed; it carries "**Added after you agreed**", and the head says "1 entry was added after 31 Dec was agreed: Rs 2,200".
  The last agreed line that stands counts; a line that changes nothing (0) is not one of them, and a late amount is dated and counted with its delivery's row.
- **P-38** The agreed line can be undone (P-30, no drawer); the one before it counts again.

### 3.10 The statement (K-11, KR-30, KR-33)

- **P-39** One row per line: date, what happened in words, debt up, debt down, balance after it. A period (this month, last month, last 3 months, from – to); its first row is "**Balance before 1 Dec**". Order: date, then as written. An `amount_written` line is shown in its delivery's row ("written on 21 Dec"); the sums do not change by it. The balance column is summed over the rows **as shown**, in their order, so each row follows from the one above it. **The agreed line names the amount that was agreed (D-11)**: "Agreed up to 28 Dec: Rs 12,200", an advance as "Rs 5,000 advance", nothing owed as "Rs 0"; Urdu "28 دسمبر تک حساب برابر: Rs 12,200"; its undo "No longer agreed: up to 28 Dec, Rs 12,200". The amount is the one of the `agreed` line, never a balance of now; its debt columns are empty and the balance after it stays, on the screen and on paper: no "0" beside it or beside its undo; in the copied text the line ends with the amount. The same words on the tablet, in the owner app, on paper and in the copied text. The last row = the balance at the period's end, and the head = the balance now.
- **P-40** A balance below 0 reads "Rs 5,000 advance", in its own colour **and** word.
- **P-41** A tap opens: who, when, the delivery's items or the bill's words, the reason, which bills it paid, its undo, and the actions the person may take.
- **P-42 Print and copy.** "Print": `PrintSupplierStatement { supplier_id, from, to, lang }`, on the report printer, Urdu as a picture (as the rider's slip). On 80 mm an English paper with a name or words typed in Urdu is a picture too, those words as typed; the 58 mm paper takes no picture and says "(Urdu)" where it leaves words out. "Copy for WhatsApp": plain text in the clipboard, English or Urdu chosen there: name, period, balance before, each row on a line, the balance. Both have the same rows as the screen, an undone line and its undo included, so the paper adds up. Neither shows who wrote it, notes or our reasons: it goes to the supplier. More than 100 rows: print asks for a shorter period. The hub is plain HTTP in the restaurant, so the copy must work there; where the browser refuses, the text stands selected.

### 3.11 Rights (KR-16, KR-23)

- **P-43** A new device screen **`suppliers`** (05a: on `cashier_kiosk` and `tablet`; a profile may carry it only when the device is listed) gives everyone who signs in there the new permission `manage-suppliers`, as `inventory` gives its five (S1b-1); "Never allow" keeps one person out. It covers every command and page here, except cash in and out of the counter (`record-petty-cash` and the own shift) and what P-30 asks for. `AddSupplier` is also open to `receive-stock` (a new supplier at the door, KR-14); it and `UndoSupplierEntry` are checked in their handler (H-1). ⚠️ Changed by 15 v0.3 (S-4, 08e Phase 8A): `AddSupplier` and the list `suppliers` are open to `order-stock` as well; who only orders sees no balance.
- **P-44** The Inventory screen sees supplier names and the four choices, no balance and no payment, except what is already paid of a delivery that is being undone or moved (P-10). The Cash desk sees the marked bills: supplier, amount, waiting or not. Receiving with "Owner paid" needs `receive-stock` only; it is in P-33's list. The Cash desk's answer has no balance; above what is owed the hub says only by how much (P-27).
- **P-45** Too little cash in the drawer is not refused (05); the count shows it.

### 3.12 The day (K-12, KR-17, KR-21)

- **P-46** X, Z and "Today so far" gain a block "**Suppliers**": inside petty cash "of which to suppliers Rs 9,500" (only entries that have a petty cash entry; one put right after its shift stands apart: "Put right from an earlier shift: 8,900 → 9,000"); apart, "Not from the drawer: owner Rs 100,000, bank Rs 50,000"; "Money back"; "We owe now Rs 465,000 + 2 bills without an amount". What was **recorded** in that business day, or since the one before it closed; net of what was undone in the same day; advances stand apart and are never taken off what we owe. A closed Z never changes. No payment enters food cost.
- **P-47 An old date is asked about once (D-10).** On the screen only; the hub accepts what it accepted before, no new error code. Forms: an old bill (P-13, each of its dates), a typed bill (P-15), the owner's or bank's payment (P-26 `paid_on`). When the date is more than one year before today (earlier than the same day of last year; 29 Feb counts as 28 Feb), Save asks first, with the full date and its year: "29 December 2006, sure?" / "29 دسمبر 2006، پکا؟", with "Yes, save" and "Change the date". Yes sends the entry as typed, once; "Change the date" keeps everything typed and goes back to the date. Several old dates in one old-bill form: one question that names each of them. A changed date is asked about again. The retry after a lost answer does not ask again. "Reduce the bill" (P-16) does not ask: its date cannot be before the bill's. The question comes before the hub's own questions (same bill again, advance).

## 4. Changes to other specs

| Row | Spec | Change |
|---|---|---|
| F-1 | Foundation v1.23 (owner's OK with this spec) | `stream_type` gains `'supplier'` (stream id = `supplier_id`) |
| I-1 | 08 | `GoodsReceived` gains optional `supplier_id`, `settle`; `InventoryEntryReversed` gains optional `replaced`. 08's own projection reads none of these. `ReceiveGoods` and `PriceReceipt` take `confirm_same` (P-15) |
| I-2 | 08 E5-8 | the replacement carries `supplier_id`, `settle` as they stand now in 14; `GET /queries/receipts` returns them, what was taken off (P-16) and what is paid of that bill (P-10) |
| I-3 | 08 S4 | waste reason `sent_back`, raw only: the stock goes down as with any waste, and the day's entries name it. No sheet or cost field: no figure today gives raw waste a rupee value |
| I-4 | 08 E6-2 | P-5, with the supplier as it stands now |
| M-1 | 05 §6.20 | petty cash events gain optional `supplier_id`, `reverses_entry_id`; the shift's sum leaves supplier entries out, in the command **and** in the shift view that tells the screen whether it will ask; the request's values (P-24) and its note's source; the fixed category |
| M-2 | 05 §6.25, §6.26 | P-46's block, optional in the stored report |
| H-1 | 00 HPA | `HANDLER_CHECKED_COMMANDS` gains `AddSupplier`, `UndoSupplierEntry` |
| A-1 | 04 | audit actions for every command here (ids and amounts) |
| R-1 | 01b, 05a | `manage-suppliers`, screen key `suppliers` (the 9th) |
| C-1 | 01a | snapshot key `suppliers` |
| O-1 | 07 §7.2, §7.3 | `suppliers`, `supplier_ack`; the texts of P-34 are the second named exception after 08 v1.4.9's |

## 5. Data

- **Hub** (one migration): `supplier_lines` (projection: `line_id` PK = event `seq` + line number, `supplier_id`, `bill_id`, `bill_date`, `settle`, `amount_minor`, `kind`, `debt_minor`, `date`, `recorded_at`, `business_day_id`, `actor_id`, `source`, `entry_id`, `undoes_entry_id`, `picks_json`, `approved`), indexes by supplier and by business day; `supplier_bills` (projection: `bill_id`, `supplier_id`, `receipt_event_id`, `date`, `settle`, `to_pay`); `suppliers_added` (projection); `supplier_texts` (hub state: `subject_id`, `field`, `text`); `supplier_push` (hub state: the last confirmed line); `petty_cash` + `supplier_id`, `reverses_entry_id`. Old deliveries give no line.
- **Cloud** (one migration): `suppliers` (tenant, branch, id, name, name key, phone, cadence, late days, archived), `supplier_lines` (as the hub's, + generation, texts).
- **Events** on `supplier`: `SupplierAdded`, `SupplierOpeningEntered`, `SupplierBillAdded`, `SupplierBillReduced`, `SupplierPaid`, `SupplierMoneyBack`, `SupplierEntryUndone`, `SupplierBillMarked`, `DeliverySupplierChanged`, `SupplierBalanceAgreed` (7B). The projection also reads `GoodsReceived`, `ReceiptPriced`, `InventoryEntryReversed`. All carry ids and amounts, no name (but `SupplierAdded`), no phone, no free text.

## 6. Queries (hub)

| Query | Who | Answer |
|---|---|---|
| `suppliers` | `manage-suppliers` or `receive-stock` | names, active, cadence; no money |
| `suppliers-owed` | `manage-suppliers` | per supplier: balance, bills open, late, to follow, waiting; oldest open bill first; total owed, total advances apart |
| `supplier-statement?supplier_id&from&to` | `manage-suppliers` | balance before, lines with texts, bills by P-11, `seen_seq`, agreed up to; at most 500 lines, else `400` |
| `suppliers-to-pay` | `record-petty-cash` | marked and waiting bills, `seen_seq` |

Statements fixed, whatever the number of suppliers or lines. Budget: 200 suppliers, 20,000 lines: `suppliers-owed` ≤ 100 ms in `test:perf`.

## 7. Errors (new, appended to Foundation §6.2)

`SUPPLIER_NOT_FOUND` 404; `SUPPLIER_BILL_NOT_FOUND` 404; `SUPPLIER_INACTIVE`, `SUPPLIER_NAME_TAKEN`, `SUPPLIER_OPENING_EXISTS`, `SUPPLIER_BILL_IN_OPENING`, `SUPPLIER_BILL_SAME`, `SUPPLIER_CHANGED`, `SUPPLIER_PAYMENT_WAITING`, `SUPPLIER_OVERPAID`, `SUPPLIER_BACK_TOO_MUCH`, `SUPPLIER_ENTRY_UNDONE` 409. No open shift stays 05's `SHIFT_NOT_OPEN`.

## 8. Screens

| Where | What |
|---|---|
| Suppliers (device) | "We owe Rs 465,000"; one card per supplier: name, balance or advance, "2 bills, 1 late" in red with the word, "to follow", "waiting for approval"; "No supplier (3)"; "Add a bill", "New supplier" |
| A supplier's page | the balance; "Pay", "Add a bill", "Settle up", "More" (reduce, money back, opening balance, change supplier); the statement; print, copy |
| Receive (Inventory) | the supplier picker, the four choices under the bill |
| Cash desk | "To pay: 2 suppliers"; pay sheet: amount (preset what is open), which bills, "This will ask for approval" before the tap |
| Approval card, X, Z, Today so far | P-24, P-46 |
| Owner app | P-33 |

Three sizes, English and Urdu, right to left, as Phases 1 – 6. No text names a role. Every number that has a colour also has a word.

## 9. Tests

| # | What |
|---|---|
| T-1 | balance = sum of lines: random histories of every kind, with undo, correction, late amounts; live = rebuild; hub = cloud after the push; statement's last row = head |
| T-2 | the page of the stories: 465,000; charcoal 42,000 with only 20,000 late on 24/12; late days 14/01, 23/12, 27/12 |
| T-3 | `settleBills`: open − advance = balance over random histories; money back and then its payment undone; a reduction larger than the later price; picks, part payment, older bill entered later, undo, advance used by the next bill, reduction of a paid bill |
| T-4 | limit: 6,000 + 5,000 over two bills, two shifts, two people asks; 22,000 approved then 500 passes; an advance counts; undone in the shift frees it, after the shift does not; two suppliers of 6,000 do not ask; other petty cash untouched |
| T-5 | approval: approved, declined, withdrawn, shift closed, debt changed meanwhile; nothing written before it |
| T-6 | undo of a counter payment: open shift, closed shift, handed over, approved, another person's; put right after the shift closed: the drawer and the limit do not move |
| T-7 | delivery paid, then corrected 22,000 → 20,900, undone, another supplier, amount taken away; reduce, then undo the delivery, then the reduction; moved after a reduction; corrected after a move stays with the new supplier; one line per correction, live and rebuilt; both warnings of "sent back"; reduce, take the amount away, write it again: 8,000 |
| T-8 | the four choices, with and without an own shift; "Already paid" to follow, written 2,600, corrected 2,400, undone: 0 at every step, no drawer, not in the day's figure; a delivery without a supplier given to one as "already paid" stays 0; milk every morning asks nothing |
| T-9 | opening: twice, undone, with an advance; an older delivery without a supplier, moved from another one, through `counted_day_id`; the same bill typed first and received after |
| T-10 | two tablets pay; the same command twice; no internet; a supplier added at the door reaches the cloud once; the same name on both sides |
| T-11 | money back: counter, owner; above the advance; above the limit |
| T-12 | rights: each command without the screen, denied, without a shift; no balance on Inventory or the Cash desk's query; a new supplier from Inventory; one's own undo from the Cash desk |
| T-13 | "sent back" leaves the stock and stands in the day's entries |
| T-14 | push: 450 lines in three pushes, lost answer, reset; an old hub and a new cloud; a bad line leaves the days stored |
| T-15 | privacy: no phone in snapshot, event, log, print; the bank reference stays on the hub |
| T-16 | X, Z and Today so far add up; a closed Z does not change; one put right after its shift is not in petty cash |
| T-17 | 7B: the agreed line with its amount (owed, advance, 0, undone; a bill dated after it changes nothing in it) on screen, paper and in the text, both languages; difference in words, agreed only at 0, a line added later is marked; 465,000 against 460,000 put right by a reduction of that day; bill 100,000, 8,900 typed for 9,000 and put right on 5 Jan: 91,000 on 31 Dec |
| T-18 | browser: receive with each choice, pay under and over the limit, the statement, print and copy; three sizes, English and Urdu |

## 10. Build order

7A: domain (`settleBills`, words) → events and migration → 08 rows → hub commands and queries → 05 rows → device screens → cloud list and snapshot → push and owner app → print and copy. 7B after 7A is merged.

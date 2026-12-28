# 14 Suppliers + Khata: rules after the attack on the stories (Phase 7, N-3)

2026-12-28. A fresh reviewer attacked `14-suppliers-khata-g1-decisions.md` (5 BLOCKER, 14 MAJOR, 9 MINOR, 3 owner questions). The owner's decisions there stay as they are; this file fills what they leave open. Every name and amount is invented. The spec (`14`) is written from both files.

What petty cash does today (05, read in the code): the limit counts per **shift**, not per supplier or day; the person needs their **own open shift**; a payment above the limit waits for an approval, which a shift close cancels; a cash out cannot be undone; the drawer's balance is not checked.

## Rules (technical, decided by the lead)

| # | Rows | Rule |
|---|---|---|
| KR-1 | K-3, K-4 | Who receives usually has no drawer. "Pay from the counter" then marks the bill **"to pay at the counter"**; whoever has the open shift taps "Paid" and only then the drawer moves. With an own open shift both happen at once. The mark survives a shift close. |
| KR-2 | G1-K1 | Counter payments are summed by supplier and **business day**, over all bills, shifts and people. Supplier payments are not in the shift's sum of other expenses, nor the reverse. Check and write in one transaction. A waiting payment is not counted. |
| KR-3 | K-10 | Undo of a counter payment: its shift still open → the cash is back in the expected drawer and the limit is free again. Shift closed → only the khata is corrected; drawer, shift and Z do not move, the limit stays used. |
| KR-4 | §4, R21, R22 | A fourth choice when receiving: **"Already paid from petty cash"**: no debt, no drawer movement, not in "paid to suppliers today". The shape can hold several petty cash entries with an amount each, for Phase 8; no screen for that now. |
| KR-5 | K-10, 08 S19, E5-8 | A corrected delivery keeps its bill (it follows `replaces_event_id`). An undone delivery takes its bill away, **never** the payment: it stands as "supplier owes us", and the screen says so before the tap. A waiting approval of that bill is cancelled. |
| KR-6 | K-2, K-8 | Bills, payments and opening balances are written on the hub only; the owner app shows them "as of 14:05". The cloud has no way to write to a hub. |
| KR-7 | K-2, K-6 | The opening balance is one entry per supplier with **one or more dated bills**, so lateness is right. A second entry is refused; a change is an undo with a reason. |
| KR-8 | K-2, K-13 | A delivery from before the supplier's opening entry never makes a bill, nor does its correction or late amount. |
| KR-9 | K-5 | A bill with the same supplier and amount within 1 day of another asks "Already there. Add again?". |
| KR-10 | K-7, K-8 | A payment carries the balance it saw; changed since → refused, shown again. An approval checks the bill again. A bill with a waiting payment takes no second one. |
| KR-11 | K-4 | Declined, withdrawn or cancelled by the shift's close: the bill is "to pay" again, with the reason. No payment is stored before the approval; payment and petty cash out are written together. The approval card names supplier and bill. |
| KR-12 | G1-K8, E5-5 | The bill always reads the delivery's one amount. Changed after payment: the difference is owed or paid too much. Taken away: "amount to follow" again, the payment stands as paid ahead. |
| KR-13 | K-3 | "Change supplier" on a bill, with a reason, also after the sheet closed; no stock and no price moves; its payments stay with who got the money unless each is moved too. |
| KR-14 | K-1, 08f | The hub may add a supplier by name at the door; the owner completes it later. One list, one id. A delivery without a supplier makes no debt; it stands under "No supplier" and can be given one later. |
| KR-15 | K-1, G1-K5 | The same name in one branch, apart from case and spaces, is refused. A rename keeps the id. Inactive: visible and payable until the balance is 0, not to be picked for new goods. Phase 6's "same supplier" (E6-2) compares the id first, then the typed name. |
| KR-16 | §2 | A new screen "Suppliers" gives: see debts, add a bill, record an owner or bank payment, undo. Cash from the counter keeps 05's right and own shift. The Inventory screen shows no balances. Undo of an approved payment, or of one from a closed shift, needs `close-shift-for-others`. |
| KR-17 | K-12 | Day close: counter payments as "of which to suppliers" inside petty cash; owner and bank apart, "not from the drawer". A payment is never food cost; only the delivery is. |
| KR-18 | §2 | A fixed category "Supplier payment" that nobody can switch off. |
| KR-19 | G1-K7 | Picked bills keep their payment; the rest is worked out again oldest first on every change. The balance does not depend on it. Bills without an amount are skipped until filled. |
| KR-20 | G1-K2, G1-K8 | Late **from** bill date + N days. The bill date is the delivery's business date, or the typed one. An amount filled in late counts from the bill date, so it can be late at once. |
| KR-21 | K-12 | Bank payments get a story of their own and stand in the day close too. |
| KR-22 | all | Owner and bank payments, hand bills and opening balances work with no open day or shift; "paid on" and "recorded on" are both kept. A closed Z never changes. |
| KR-23 | §2 | Not enough cash in the drawer: as 05, not refused; the count shows it. |
| KR-24 | K-13 | With "amount to follow" there is no "Paid now". "Total owed" says "+ 2 bills without an amount". |
| KR-25 | privacy | Events, logs, Z and cards carry the supplier's id and amounts, never a phone number. |
| KR-26 | G1-K5 | One payment for two branches is two entries. |

N-3's "chicken Rs 21,680 from the counter, khata 0" is true only after the approval, at a limit of Rs 10,000.

## Answered by the owner (2026-12-28, "khata: teeno a")

| # | Question | The owner's answer |
|---|---|---|
| KO-1 | Paying more than is owed | "Paying more than is owed is allowed after a second tap; the rest stands as an advance and the next bill uses it. An advance paid from the counter follows the same limit and approval as any other counter payment." |
| KO-2 | Goods sent back, or the seller lets something off | "Build 'Reduce the bill' now, with a reason, money only." |
| KO-3 | Does an approved payment use up the day's limit? | "A payment that was approved does not use up the day's limit. 6,000 + 5,000 still asks." |

## Added by the owner (2026-12-28)

| # | Rows | Rule |
|---|---|---|
| KR-27 | KO-2 | "Reduce the bill" has two reasons, **"Sent back"** and **"Price let off"**. On "Sent back" the screen says that the stock has not changed and leads to the right stock entry. A delivery that was itself corrected already lowered its bill (KR-5, KR-12): the same goods never lower it twice. |
| KR-28 | K-8, K-10, KO-2 | What lowers a debt without money leaving the drawer (owner paid, bank payment, "Reduce the bill", undo of a bill) stands in a list of its own in the owner app: who, when, supplier, amount, reason. No approval, just visible. |
| KR-29 | KO-1, KR-5 | The supplier gives money back. Cash into the counter goes through 05's petty cash in; cash or bank to the owner leaves the drawer alone. Either way what the supplier owes us goes down by the amount. |
| KR-30 | K-11 | The supplier's page is a statement: one line per entry with date, what happened, debt up, debt down, balance after it; a period, starting with the balance brought forward; an advance is shown as an advance, not as a minus; simple words, no "debit" or "credit"; a tap shows who, when, the delivery or bill, the reason; an undone entry stays visible with its undo. |
| KR-31 | K-11 | The balance is always the sum of the lines, never a number stored on its own; a test holds it. |
| KR-32 | K-11 | **"Settle up":** type the balance the supplier claims, see the difference and the lines of the period, then mark "agreed up to 31/12". A later entry dated before that day is allowed, and shown clearly. It may be a second part of Phase 7. |
| KR-33 | K-11 | Print the statement, or copy it as text for WhatsApp, in Urdu or English. |
| KR-34 | all | No full accounting now: no bank book, profit and loss or tax. |

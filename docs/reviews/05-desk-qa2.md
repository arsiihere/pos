# 05-DESK hostile Chrome QA, round 2 (2026-11-30)

Claude in Chrome on the local kit (`lane-05/qa-local-setup` with module-02b-tk @ be30c95e), localhost. Pasted verbatim by the cash-desk lead. Attack 28 (slips) pending.

I'll run QA round 2 against your POS on localhost: first I'll open each device and sign in, then re-test the round-1 findings, then run the Part 2 attacks. I'll stop and ask you when I reach the hub stop/start (Attack 22) and the slips (Attack 28).

I ran Part 1, most of Part 2 and Attack 22 against localhost, and I found 3 blockers. One will lose real money at a counter: two counters can take the same bill, one by card and one in cash. Attack 28 (slips) still needs you to paste the files. About a third of Part 2 isn't run yet; the list is in section 3.

Screenshots: I took them during the run but didn't save them to files. If you want images for the log, I can re-run any repro below as a GIF.

### 1. Round-1 re-test

| Finding | Result | Note |
|---|---|---|
| F1 | PASS | Card on Counter 1 shows the machine picker. But see R2-3: the picker disappears when the machine is wrongly locked. |
| F2 / F11 / F53 | PASS | Every total, due and change I checked was whole rupees and matched round(base × 1.16 / 1.05). Settlement matched: Counter 1 machine Rs 2,846, Counter 2 machine Rs 8,925. Average bill still shows paisa (R2-17). |
| F8 | PASS | T9 cash Rs 777, customer gave Rs 1,000. The cash line went from Rs 11,229 to Rs 12,006 (+777). |
| F9 | PASS | Zain on Counter 1 was refused ("Sana's shift is open on this drawer"), but only after he tapped Open (R2-18). |
| F10 | PASS | Ali's "Card · my shift" was Rs 6,079 (card only), not counting his Rs 5,000 cash. |
| F13 | PASS* | After a reload, opening T2 asks "Was the card charged?". But the To pay list loses the "On card machine" tag on every counter (R2-12). |
| F15 | PASS | Removing service charge after reprinting the check bill made a manager request. Imran rejected it and the Rs 78 stayed. |
| F16 / F17 | **REGRESSION** | Wrong device on trail rows, missing rows, and log rows with no bill (R2-13). |
| F21 | PASS | While the T12 void waited, the tablet showed Rs 2,660, the same as the cash desk items. |
| F26 | **REGRESSION** | TX10007 again is refused, but tx10007 and tx-10007 are accepted (R2-5). |
| F27 / F28 / F33 / F48 | **REGRESSION** | Confirm, reason and trail row all work. Counts don't, and the bill goes back to the wrong group (R2-6, R2-14). |
| F30 | PASS | Imran never sees the request for his own advance; Nadia gets it. |
| F31 | **REGRESSION** | The first card says "Advance · Imran · Rs 2,000". The reminder card says only "Petty cash" (R2-8). |
| F34 | PASS | Family 2: Rs 5,000 cash, then Rs 6,079 card. By hand: 10,100 − 5,000/1.16 = 5,789.66, × 1.05 = 6,079. |
| F35 | **REGRESSION** | The search box doesn't take typing, so keys fire hotkeys (R2-4). |
| F37 | NOT RUN | |
| F39 | PASS | Day close lists both open shifts as must-fix. |
| F40 | PASS | Settlement shows machine names. |
| F42 | **REGRESSION** | PRA status disagrees between screens (R2-11). |
| Minors F3 to F52 | NOT RE-TESTED | The sheet lists their IDs but not what they were, so I couldn't check them. Send the round-1 list and I'll do them. |

### 2. New findings

All amounts below are as seeded or worked out by hand from the base.

| ID | Sev | Where | Steps | Expected → Actual | Freq |
|---|---|---|---|---|---|
| R2-1 | **BLOCKER** | Counter 1 + Counter 2 | 1. Counter 2: T7 → Card → Counter 2 machine. 2. Counter 1: open T7 → Cash → Exact → Paid. (Same the other way round with T2: card on Counter 1, cash on Counter 2.) | Expected: the second counter is warned the bill is on a card machine, and its Paid is blocked. Actual: no warning. T7 is paid Rs 6,415 cash while Counter 2 still shows "On the card machine, to pay Rs 0". On T2 the cashier said "Yes, it was charged" and typed a code; Paid then did nothing, silently. The customer is charged Rs 3,812 by card plus Rs 4,211 cash, and the card charge is recorded nowhere (not in the trail, not in the log). | 2/2 (seen a 3rd time on T12) |
| R2-2 | **BLOCKER** | Counter 1 return | Family 2 (cash + card) → Return an item → 1 Mutton Karahi → Imran approves → "Gave back Rs 4,808". | Expected: refund completes and a credit note prints. Actual: red error "Not paid — nothing was taken · Enter the reference", and the cashier can't leave the screen with Enter. Today so far already shows sales of Rs 42,030 (46,838 − 4,808), while the Cash line and the Total on the same screen still show Rs 27,632 and Rs 46,838. | 2/2 taps |
| R2-3 | **BLOCKER** | Counter 1 card | After R2-1, T2 was paid in cash, but Counter 1's machine still says "Card machine is with T2 · 2:50". | Expected: the machine frees up, or the cashier can pick another one. Actual: T4 + T5 can only take cash or wait, and there's no machine picker. Card is dead on Counter 1. | Persistent |
| R2-4 | MAJOR | Counter 1 search | Click the search box, type "12" (or "/"). | Expected: it searches for T12. Actual: the search box isn't a real text field, so "12" became Customer gave Rs 12 and "/" picked Cash. | 2/2 |
| R2-5 | MAJOR | Wallet | Token 7: reference tx-10007. Token 8: tx10007. (TX10007 is already used today.) | Expected: refused as duplicates. Actual: both accepted. To verify now shows 3 Easypaisa rows with the same reference and no flag. | 2/2 |
| R2-6 | MAJOR | Today so far | Mark #8 (Rs 1,680) and then #7 (Rs 1,323) as Not received. | Expected: Bills paid goes 20 → 19 → 18. Actual: it stays at 20, Average bill stays at Rs 2,492.05, and Ali's "Bills · my shift" still counts #8. | 2/2 |
| R2-7 | MAJOR | Return | Same return as R2-2. | Expected: one amount everywhere, refunded split back to cash and card. Actual: the cashier was shown Rs 4,424 before asking, while the manager card and the give-back said Rs 4,808. The whole refund goes out as cash although Rs 6,079 of the bill was paid by card. | 1/1 |
| R2-8 | MAJOR | Advance approval | Sana asks for a Rs 2,000 advance for Imran. | Expected: the card names the recipient and amount. Actual: the counter says "Sent to Imran (manager)", but Imran is the recipient and can't approve it. When the reminder fires, Nadia's card turns into plain "Petty cash" with no name or amount, and she approved it blind. The advance doesn't appear in Today so far either (Petty cash Rs 0). | 1/1 |
| R2-9 | MAJOR | Customer display | Put T4 + T5 on the JazzCash QR, then sign Sana out. | Expected: the display clears. Actual: it still shows the JazzCash QR for Rs 2,541, including after Sana signs back in. A customer could pay with no cashier there to record it. | 1/1 (checked 3×) |
| R2-10 | MAJOR | Cash | T4 + T5 is Rs 2,807; type 28070 as customer gave. | Expected: a confirm step for an amount 10× the bill. Actual: change of Rs 25,263 shown and Paid enabled; the only hint is "Check the 5,000 note". | 1/1 |
| R2-11 | MAJOR | PRA | Pay any bill. | Expected: one status everywhere. Actual: the footer says "PRA connected · invoice number prints on the receipt", while the receipt panel and Today so far say "PRA invoice: Not needed". | 2/2 |
| R2-12 | MAJOR | To pay list | Put a bill on the card machine, then reload or look from the other counter. | Expected: the list marks it as on the card machine. Actual: the tag is gone and the list shows the cash price. This is what makes R2-1 possible. | 3/3 |
| R2-13 | MAJOR | Money trail / Activity log | Family 2 discount, T12 service charge. | Expected: one trail row per tap with bill and device. Actual: the discount row says it was asked from "Imran phone" (Sana asked on Counter 1). The two "service charge added" taps have no rows, although the toast says "written in the money trail". Activity log "Payment added" rows have no bill. | 1/1 each |
| R2-14 | MAJOR | Not received | Same steps as R2-6. | Expected: the bill goes back to Waiting to pay. Actual: it lands under "Still eating · no bill asked", and the To pay count leaves it out. | 2/2 |
| R2-15 | MINOR | Bill footer | Several bills. | Labels and sums don't add up. The Rs 0 bill from R2-1 shows "Sales tax · card 5%" with the cash tax figure. Family 2 (mixed) shows "Sales tax · cash 16%". In part-pay, 10,100 + 505 − 5,000 is shown as a card total of Rs 6,079. | 2/2 |
| R2-16 | MINOR | Customer display | Cash or card payment. | The display stays on "Welcome"; it shows an amount only for QR payments. | 2/2 |
| R2-17 | MINOR | Today so far | | Average bill shows paisa (Rs 1,739.71). | 2/2 |
| R2-18 | MINOR | Open shift | Zain on Counter 1 (Sana's drawer). | He gets the full open-shift panel; he's only refused after tapping Open. | 1/1 |
| R2-19 | MINOR | "Paid · my shift" | Sana's view. | It lists Ali's bills (Family 2, T2). | 1/1 |
| R2-20 | MINOR | Service charge | Add service charge after the 2:34 check bill, then remove it. | The trail row reads "Service charge off ⚑ after bill printed · no approval needed". The later removal request was sent with reason "Other", which Sana never picked. | 1/1 |
| R2-21 | MINOR | Hub offline | Counter 2 with the hub stopped. | Paid looks enabled but does nothing, with no message. "PRA connected" stays on screen while offline. | 1/1 |
| R2-22 | MINOR | Counter 2 | Any payment on Counter 2. | Says "Receipt printing on Counter 1". | 3/3 |
| R2-23 | MINOR | Part cash, part card | | Typed digits go into search instead of the amount. The card remainder isn't shown until the cash part is committed. | 1/1 |
| R2-24 | MINOR | Phone / tablet | | "Running late" alerts stay up for T2, T7 and T9 after they're paid. | 2/2 |
| R2-25 | MINOR | Activity log | | Text is 12–13 px (rule is ≥ 14 px). | 1/1 |
| R2-26 | MINOR | Petty cash | | Tapping the amount box doesn't focus the field; only the small box on the right does. | 2/2 |
| R2-27 | MINOR | Void | Approve the T12 void after its check bill was printed. | The total drops from Rs 3,086 to Rs 1,810 with no prompt to reprint the check bill. | 1/1 |
| R2-28 | NIT | Header and day close | | "Shift since 2:34 PM · drawer": the drawer name is missing. | 3/3 |
| R2-29 | NIT | Urdu | | Money stays LTR. The title overlaps the "Customer screen" button, and the last bill row is clipped by the stats. | 1/1 |
| R2-30 | NIT | Approvals | | Reads "Remove service charge · T12 · T12". The waiting request shows "waiting min" with no number. | 1/1 |
| R2-31 | NIT | Tablet 1 | | The roster lists all 8 staff, not just Bilal and Owais. Order-takers see "No shift open — cash can't be taken". | 1/1 |
| R2-32 | NIT | Customer display | | The JazzCash QR is missing the "Open … and scan" line that Easypaisa has. | 1/1 |
| R2-33 | NIT | Cash | | The "Customer gave" box gets squashed when the round-the-change tip appears. | 2/2 |

### 3. Summary

**Counts:** 3 blockers, 11 major, 13 minor, 6 nit.

**Passed clean:**
- **Cash:** exact and under (under blocks Paid); triple Enter makes one payment.
- **Card:** wrong-length code refused.
- **Wallet:** exact duplicate TX10007 refused.
- **Bill rules:** a waiting void blocks payment.
- **Approvals:** a withdrawn request vanishes from the phone live; asking twice makes one request.
- **Advances:** to yourself and over the cap are both blocked.
- **Returns:** returning more than was bought is capped.
- **Attack 22 (hub stop/start):** both counters said "Hub offline". Nothing was half-taken, and both bills paid once after restart (Ali's card Rs 6,079 → 7,799; still-to-pay 23,094 → 19,999).
- **Day close:** settlement totals per machine are correct.
- **Screen rules:** no banned words found; counter buttons all ≥ 56 px.

**Not run yet:**
- split 3 ways
- undo (own, after 2 min, someone else's)
- reopen → change → close, and the Rs 0 bill (F37)
- returns on a plain cash or card bill, and returning again
- petty cash at, over and under the limit
- cash drop
- blind close and handover
- actually closing the day
- per-device offline via the control page
- scanner junk / POSB codes
- closing the tab mid-payment
- a waiter adding an item mid-payment

**Top 3 "will lose money at a real counter" risks:**
1. **R2-1 + R2-12:** one bill can be taken on two counters, card on one and cash on the other. The customer is double-charged and the card money isn't recorded anywhere.
2. **R2-2 + R2-7:** returns. The cashier and manager see different amounts, a mixed bill is refunded all in cash, and the payout gets stuck after sales have already been reduced.
3. **R2-4 + R2-10:** typing a table number into search enters it as cash received, and a 10× typo goes through with no check. Either one means wrong change from the drawer.

**For Attack 28:** reply with the newest slip files from `/home/arslan/pos/qa-local/slips/`. The ones I need most are T9 (QAS000015), T2 (16), T7 (17), Family 2 (18) plus credit note QAC000003 if it printed, Token 7 and 8 (19, 20), LEA 4471 (21), T12's card receipt, and the T12 check bill printed at 2:44. I'll check each against the screen and add the results here.

Data has changed a lot since the reset, and Counter 1's card machine is still locked by T2 (R2-3). Run `qa.sh rush` before any round-3 re-test, but only after you've sent the slips.
## Attack 28 addendum (slips), 2026-11-30 15:14

I checked the 75 slips against the screens. Every amount and change on the 8 receipts from my run matches the screen. The slips turned up one new major finding and changed what I knew about two existing ones.

### Attack 28: slips vs screen

| Check | Result | Detail |
|---|---|---|
| Total, change, method, approval code | PASS | All 8 receipts from my run match the screen:<ul><li>T9 (QAS000015): Rs 777, gave Rs 1,000, change Rs 223</li><li>T2 (16): Rs 4,211</li><li>T7 (17): Rs 6,415</li><li>Family 2 (18): Rs 5,000 cash + Rs 6,079 card, code 48K291</li><li>Token 7 and Token 8 (19, 20): Rs 1,323 and Rs 1,680</li><li>LEA 4471 (21): Rs 1,195, change Rs 805</li><li>T12 (22): Rs 1,720, code 77Q123</li></ul> |
| PRA line | **FAIL** | No slip has a PRA line or PRA invoice number, but the screen footer says "invoice number prints on the receipt". This confirms R2-11 / F42. |
| DUPLICATE #n | **Inconsistent** | T13's only reprint printed as "DUPLICATE #2", but the screen offers "Print again (DUPLICATE #1)" for a bill that was never reprinted. I didn't reprint anything live, so this needs one repro. |
| No customer phone on token slips | PASS | Token slips show names (Kamran, Ayesha…), no phone numbers. |
| Kitchen ticket: table/token, items, notes | PASS, with one major (R2-34) | Table/token and items are right. None of the seeded orders have notes, so I couldn't check notes. |
| Credit note after a return | Amount PASS | QAC000003 (Family 2) is Rs 4,808, which is correct. Items Rs 4,600 − discount Rs 216.98, then the tax split cash/card the way the bill was paid. This confirms the cashier's pre-approval figure of Rs 4,424 (R2-7) was wrong. |
| Day report = what I did | NOT RUN | I never closed the day. |

### What the slips changed

**R2-2 (stuck refund):** credit note QAC000003 did print at 2:52, and only once even though I pressed twice. So the return is on record. The cashier's screen still says "Not paid — nothing was taken" and won't move on. The Cash line on Today so far still doesn't show the Rs 4,808 going out of the drawer. It stays a blocker, now for a different reason: a cashier who believes that error will pay the customer a second time.

**R2-15 (tax labels):** the Family 2 receipt splits the tax correctly (16% cash Rs 689.66 + 5% card Rs 289.48). The screen shows the same Rs 979.14 as a single "Sales tax · cash 16%" line. The screen is wrong, the slip is right.

**R2-27 (check bill not reprinted after the void):** the old T12 check bill (Rs 3,086) and the new one (Rs 1,900) carry the same scan code, POSB:SPQT9V29F. A customer holding the old slip has nothing to tell them it's out of date.

### New findings from the slips

| ID | Sev | Detail | Freq |
|---|---|---|---|
| R2-34 | MAJOR | Kitchen tickets print for bills that are already paid and closed:<ul><li>T2, paid 2:40: Tandoor 6 × Naan at 2:55</li><li>T7, paid 2:41: Seekh Kabab at 2:48, Paye at 2:57, 6 × Naan at 2:58</li><li>Family 2, paid 2:46: 10 × Roghni Naan at 3:01</li></ul>These customers paid for food that hadn't gone to the kitchen yet, and the cash desk gave no warning. If the scenario holds courses on a timer on purpose, the bug is still that a bill can close with items not yet sent to the kitchen. | 3/3 bills |
| R2-35 | MINOR | Token receipts printed at 2:47 say "Ready ~2:37 PM", a time already past. The token slips for the same orders say ~2:51. | All 9 token receipts |
| R2-36 | MINOR | DUPLICATE numbering disagrees between screen and slip (see the table above). | 1 example, needs a live repro |
| R2-37 | NIT | On credit note QAC000003 the lines add up to Rs 4,807.99, not 4,808. The rounding line should be +0.08, not +0.07. | 1/1 |
| R2-38 | NIT | Wallet receipts label the wallet reference "Approval code". Kitchen tickets split "CHICKEN KARAHI -" and "FULL" across two lines. | Every time |

### Updated totals

- **Counts:** 3 blockers, 12 major, 15 minor, 8 nit.
- **Attack 22:** passed clean (hub stop and restart).
- **Attack 28:** done except the day report.
- **Top 3 risks:** unchanged, but R2-2 is now sharper. The system issues the credit note and cuts sales, then tells the cashier the refund failed. That is how a refund gets paid twice.

Everything from round 2 is in: Parts 1–3, the 33 findings in the earlier table plus these 5, and the not-run list. That's still split 3 ways, undo, reopen and the Rs 0 bill (F37), returns on plain cash and card bills, petty cash and cash drop limits, blind close and day close, per-device offline, and scanner junk. I can run those next. The round-1 minors (F3 to F52) still need the descriptions from your round-1 list.
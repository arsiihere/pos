# 05 Cash desk — QA round 8 (hostile Chrome QA, rush, 4 Dec 2026, ~55% coverage)

Tested build: module-02b-tk @ a10a51df (05 v1.0.60). Result: 2 BLOCKER · 8 MAJOR · 13 MINOR · 9 NIT; 8 regressions. Stopped before day close (no DR-0001 / Day 2).
Ledger: every "Today so far" reading and both drawers matched the hand ledger exactly, except R8-2's paisa.
Pattern: the regressions sit NEXT to the paths fixed and tested: cash-bill credit note fixed, card-bill one not (R8-2); code box fixed, "Customer gave" cash box not (R8-7); desk labels fixed, activity log / kitchen ticket not (R8-8, R8-20).
Fix lane: **lane-05/qa8-fix** (one lane) — 05 v1.0.61, 01d v1.3.21, 03c v1.0.19 if needed (check what's free first).

## Lead rulings (binding)
- **R8-2 (root rule):** EVERY money amount that leaves the hub (credit notes, refunds, give-backs, drawer expected, differences, sign-off cards, the log, slips) is whole rupees, from ONE rounding function, for every method. A card-bill credit note at 44.10 → Rs 44 with its rounding line, exactly like a cash one. Add a guard test that scans every money field of every read model / slip for paise.
- **R8-1:** reopening a card bill with returns must work (find the 500, fix the root). Any 500 on answer-request leaves the request open AND tells the approver why, never "Something went wrong".
- **R8-3:** "Don't know" is a valid reason only WITH a typed note; the note is stored and shown. The manager card shows "Extra Rs 62" / "Short Rs …" + the reason + the note, on every path (desk close, phone, handover).
- **R8-4:** a rejected drop / petty / any request tells the asker on their screen ("Rejected by Imran · <reason>") and the dialog doesn't silently reset.
- **R8-5:** a request dialog's waiting state belongs to ONE bill; the waiting list names the bill.
- **R8-6:** day close is blocked only by requests that need a manager's ANSWER (01d manager request kinds). Running-late and other notices never block it and never show a raw code.
- **R8-7 / R8-12 / R8-18:** keyboard rule R7-6 covers EVERY field the cashier types into, including the custom "Customer gave" cash box and the keypad. A refused character is ignored; it never wipes what was typed. A method switch clears the cash box.
- **R8-9 (printer):** when a kitchen / bill printer can't print, every screen that sent to it says so (the counter at Paid, the tablet "Sent to kitchen" becomes "Not printed · <printer>"), and the job is queued and printed when the printer comes back. The KDS still gets the line. Check whether the Paye reached the KDS (R4-4 itself).
- **R8-8 / R8-20:** labels everywhere come from one label helper: the activity log (drops = "Cash to safe", refunds = "Given back", no raw codes, spaced targets) and kitchen tickets ("TOKEN 4", never "#4").
- **R8-13:** "Ready to serve" never lists paid bills (inbox and strip; one rule).
- **R8-10:** check whether the seed or the engine raised the early "Running late"; if the engine, fix it (03a).
- **R8-14 (tablet "Check bill printed" chip):** belongs to the dine-in floor (U1) — sent to the dine-in lead.
- **R8-17:** the done screen after a return shows the bill total and the credit note line separately; the paid list keeps the invoice amount. Fine as designed if both are labelled.
- **R8-11:** closing the tab ends the hold within ~10 s (heartbeat), not 60 s.

## Process (binding)
ONE lane. Before fixing, extend the golden day (UI-driven) with QA8's paths: card-bill return twice → reopen → re-close; a drop rejected; a printer offline at Paid; "-" / "/" typed in Customer gave; a shift close with "Don't know" + note; day close with running-late alerts present. Fail first, then fix. For every finding, list the sibling paths you checked (other method, other screen, slip, log, phone).

---

# QA Round 8 report: QA Desi POS, go / no-go before the pilot

**Session:** 4 Dec 2026, 1:19–1:56 AM, scenario "rush" on demo data.
**Devices used:** Counter 1 (Sana), Counter 2 (Nadia), Imran's phone, Tablet 1 (Bilal), Tablet 2 (Owais), the kitchen screen and the customer display.
**Coverage:** about 55% of the brief. Day close, DR-0001/DR-0002 and Day 2 were not reached. Everything else that didn't run is listed in section 4.
**Evidence:** I didn't save R8-n screenshot or GIF files this session. Each finding names the screen and the exact text I saw, so it can be reproduced.

**Verdict: Not ready for a real counter.** Three reasons: card-bill credit notes carry paisa into the drawer ledger (money is wrong); a card bill with returns can't be reopened, and the stuck request blocks day close; a held round on a paid bill never reaches the kitchen, and nobody is told.

---

## 1. Re-test table

### Part 1: round 7 items

| id | result | note |
|---|---|---|
| R7-1 | PARTIAL | Imran marked Token 4 Not received after Sana's shift closed. No new request appeared on Imran, Nadia or Sana's screens (Ali and Arsalan not checked), and day close isn't blocked by it. Today so far shows "Wallet not received · 1 · Rs 1,080", but no "After close · Imran" line appears anywhere. DR-0001 not made yet. |
| R7-2 | PASS (display part) | After LEB 118 was paid, Token 7 showed its own total (Rs 1,389), then "Thank you · Rs 1,389" for about 5 s, then idle. The T14 return + re-close and the sign-out parts were not run. |
| R7-3 | **REGRESSION** | See R8-3. |
| R7-4 | **REGRESSION** | Printing passes: "Ask for bill" on T14 logs only "Bill asked for", and the slips contain no check bill from it. The tablet chip fails (R8-14). |
| R7-5 | PASS | Rs 18,047 against a drawer of Rs 18,046: "Sent to a manager" at the counter, and the approval refused it. The cashier never sees the drawer amount. |
| R7-6 | PASS, with R8-12 | Typing `AB-/*` in the card code never switched the method. Only the card code was tested, not the wallet reference. |
| R7-7 / R7-13 | NOT RUN | |
| R7-8 | NOT RUN | Day close not reached. |
| R7-9 | NOT RUN | |
| R7-10 / R7-21 | PARTIAL | T11's split close shows the full bill total "Paid · Rs 2,168", not the last part. After a return, the headline shows the after-return amount (R8-17). |
| R7-11 / 12 / 19 / 22 | NOT RUN | |
| R7-14 | **REGRESSION** | See R8-13. |
| R7-15 / 16 / 20 | PASS | The "Ask for bill" confirm lays out properly. The offline banner pushes the bill lines down (NIT). |
| R7-17 | NOT RUN | |
| R7-18 | PASS (desk) | 16 rows = count 16, and later 7 = 7. Desk-vs-phone comparison not done. |
| R7-23 | PASS | "Needs you" lists T4 + T5 once. |
| R7-25 / 26 / 28 | NOT RUN | |
| R7-27 | **REGRESSION** | The log updates live, but labels are broken (R8-8). |

### Part 2: regression sweep (rounds 4–6)

| id | result | note |
|---|---|---|
| R4-1 hold freeze within 2 s | PASS | |
| R4-2 drop over the drawer refused | PASS | Refused at approval 2 times: Rs 18,047 and Rs 20,445. |
| R4-4 held round fires "PAID" | **REGRESSION** | See R8-9. |
| R4-6 "Card · HBL" in full | PASS | On screens and slips. |
| R5-1 round after Paid refused | PASS (screen only) | A paid table offers only "Mark clean". The open-screen race was not tested. |
| R5-2 credit note to the nearest rupee | **REGRESSION** | See R8-2. |
| R5-3 footers = lines | PASS on receipts | The check bill fails (R8-21). |
| R5-6 split = one hold | NOT RUN | Not checked from the second counter. |
| R5-8 waiting request blocks payment, Split too | PASS | Family 2: all methods and Split are blocked. |
| R5-18 "Token 7" | **REGRESSION** on kitchen tickets | Screens pass; kitchen tickets fail (R8-20). |
| R5-39 expected cash = cash only | PASS | Should be Rs 18,774, wallets excluded. |
| R5-41 junk refused | PASS | |
| R5-54 one ready time | PASS | Slip, receipt and ticket agree. |
| R6-1 service charge snapshot | NOT RUN | |
| R6-2 offline tablet round | NOT RUN | |
| R6-3 Paid list by invoice payer | PASS | |
| R6-9 extra needs sign-off | PASS | The card itself is wrong (R8-3). |
| R6-16 kitchen without approval cards | PASS | |

---

## 2. New findings

### Blockers

**R8-1 BLOCKER, NEW-DEPTH: reopening a card bill with returns fails with HTTP 500**
- **Device:** Counter 1 and Imran's phone.
- **Steps:** Token 7 (QAS000016, Card · HBL, Rs 1,389) → return 1 Naan, approve → return 1 more Naan, approve → Reopen, "Wrong item billed" → Imran approves.
- **Expected:** the bill reopens.
- **Actual:** the phone says "Something went wrong. Try again." `POST /commands/answer-request` returns 500. The request stays open and blocks day close until Sana withdraws it.
- **How often:** 3 of 3.
- **Control:** reopening T9 (cash, no returns) returns 200 and works.

**R8-2 BLOCKER, REGRESSION (R5-2): card-rate credit notes aren't rounded, so the drawer ledger is off**
- **Device:** Counter 1, phone, slips, log.
- **Steps:** return 1 Naan on Token 7 (a card bill), twice.
- **Expected:** a Rs 44 credit note, since 42 × 1.05 = 44.1 rounds to 44.
- **Actual:**
  - The counter says Rs 44 and the cashier gives back Rs 44.
  - The phone card, the activity log, and the printed notes QAC000001/002 ("TOTAL CREDIT Rs 44.10", no rounding line) say Rs 44.10.
  - Sana's sign-off reads "Should be Rs 18,773.80 · Rs 62.20", while the counter showed Rs 18,774 / Rs 62.
- **How often:** 2 of 2.
- **Cash-bill control:** the T4 + T5 return gives QAC000004 at Rs 49 with a rounding line, which is correct.

### Majors

**R8-3 MAJOR, REGRESSION (R7-3): the cash-difference sign-off loses Extra/Short and the reason**
- **Device:** Counter 1 and phone.
- **Steps:** count Rs 18,836 against Rs 18,774 expected → pick the "Don't know" chip → type a note → close the shift.
- **Expected:** a typed reason is required, and the manager card shows "Extra Rs 62" plus that reason.
- **Actual:**
  - "Don't know" alone unlocks "Yes, close shift" with an empty note.
  - The card says only "Cash difference · Rs 62.20", with no Extra/Short label and no reason.
  - The log stores "Shift difference explained · unknown"; the typed note is lost.
- **How often:** 1 shift close.

**R8-4 MAJOR, NEW-DEPTH: a rejected cash drop is silent on the counter**
- **Device:** Counters 1 and 2.
- **Steps:** ask a drop → Imran rejects it.
- **Expected:** the cashier is told it was rejected.
- **Actual:** the dialog quietly resets to "Drop Rs X · open drawer", inviting a re-send. The bell's history labels the Rs 18,047 cash-to-safe rejection "Petty cash".
- **How often:** 3 of 3 (Sana twice, Nadia once).

**R8-5 MAJOR, NEW-DEPTH: the reopen dialog's waiting state leaks across bills**
- **Device:** Counter 1.
- **Steps:** with Token 7's reopen waiting, open T9 → Reopen.
- **Expected:** a fresh dialog.
- **Actual:** T9's dialog shows "Sent to Imran (manager) · Waiting for manager". The waiting list shows "— · Reopen bill · Sana" with no bill name.
- **How often:** 1 of 1. Not re-run because R8-1 blocks the setup.

**R8-6 MAJOR, NEW-DEPTH: day close is blocked by items the manager can't answer**
- **Device:** phone, Close the day.
- **Expected:** day close lists the same open requests as the Requests list (2).
- **Actual:** "4 waiting for a manager", which adds "Token 10 · slip_warning" and "LED 909 · slip_warning". Those two show as read-only "Running late" cards on the phone. The raw code `slip_warning` is on screen.

**R8-7 MAJOR, REGRESSION (no shortcuts while typing): `-` in the cash box switches to QR**
- **Device:** Counter 2, T7.
- **Steps:** cash → click "Customer gave" → type `70` then `-`.
- **Expected:** `-` is refused or ignored.
- **Actual:** the method switches to QR / wallet (Easypaisa), and the following digits go into the wallet reference box.
- **How often:** 2 of 2.

**R8-8 MAJOR, REGRESSION (R7-27): the activity log mislabels money**
- **Device:** phone, Activity log.
- **Actual:**
  - The approved drops (Rs 400, Rs 44, Rs 20,000) are logged as "Petty cash". The petty-cash total stays Rs 0, so only the log is wrong.
  - Refunds are logged as "Payment added · Cash Rs 44.10 / Rs 49".
  - Raw codes appear: `wrong_item_billed`, `cold`, `drop`, `unknown`.
  - Targets run together: "T7Cash", "T4 + T51 × Naan".

**R8-9 MAJOR, REGRESSION (R4-4 / S6): the held round on a paid bill never printed in the kitchen**
- **Steps:** T14 with Owais's held 2 × Paye → paid by Card · Meezan (QAS000022).
- **Expected:** a "PAID" kitchen ticket for the Paye.
- **Actual:** the tablet says "Sent to kitchen", but the slip dump has no Paye ticket. Only 5 kitchen tickets exist, all from 1:09, and none is marked PAID. The hub has had a "Kitchen printer · Not printing" alert since 1:33, yet nothing failed or queued shows, and the counter gave no warning.

**R8-10 MAJOR, NEW-DEPTH: false "Running late" alerts (check whether they're seeded)**
- Token 10 (ready by 1:40) and LED 909 (BBQ ready by 1:21) were flagged "Running late" at 1:11, before their ready times.
- These are the same two items that block day close (R8-6).

### Minors

| id | type | finding |
|---|---|---|
| R8-11 | NEW-DEPTH | Closing the Counter 2 tab mid-payment doesn't end the hold. The other counter shows "· offline" after about 20 s, and the bill is released only at 60 s idle. Nothing was charged. |
| R8-12 | NEW-DEPTH | In the card code box, one bad character wipes the good ones: `AB` then `-` leaves it empty. 2 of 2. |
| R8-13 | **REGRESSION** (R7-14) | The inbox's "Ready to serve" lists paid bills: Tokens 1–7, LEB 118 and LEC 2210. |
| R8-14 | **REGRESSION** (R7-4) | The tablet shows a "Check bill printed" chip on bills with no check bill: T2 and T14 right after Paid; also T11, T12, Family 2 and T4 + T5. The slips prove only T7 printed one. |
| R8-15 | NEW-DEPTH | The customer display shows "Card · HBL" before any card is picked. |
| R8-16 | NEW-DEPTH | The return dialog ("Card Rs 1,389") and the phone's return card don't name the card. |
| R8-17 | needs your decision | After a return, the done screen shows "Paid · Rs 1,345" and then "Rs 1,301", while the paid list keeps Rs 1,389. |
| R8-18 | NEW-DEPTH | The cash box keeps its old amount across a method switch; new digits are added on (Rs 700,070, change Rs 693,334). The typo guard caught it. |
| R8-19 | NEW-DEPTH | The automatic jump to the next bill swaps the screen under a tap: my tap on the banner's "Cash drop" opened T4 + T5's "More" menu. |
| R8-20 | **REGRESSION** (R5-18) | Kitchen tickets print "TAKEAWAY #4" and "TAKEAWAY #10". |
| R8-21 | NEW-DEPTH | T7's check bill prints "Service charge 276.50" with no rounding line: 5,530 + 276.50 + 929.04 = 6,735.54 against "CASH Rs 6,736". |
| R8-22 | NEW-DEPTH | The T9 re-close receipt (QAS000018) prints "Cash given 816", though no new cash was taken. |
| R8-23 | NEW-DEPTH | The tablet's "Waiting: N new" toast covers the bottom-right button. |

### NITs
- The keypad jumps about 100 px when the change line appears.
- The paid list puts T11 (1:09) above the 1:20 and 1:21 rows.
- The drop refusal tells the manager to "ask a manager".
- The discount card's 4.7% is worked from the Rs 10,600 subtotal, but the card names the Rs 12,911 cash total.
- Today so far has no line for returns or cash to safe.
- The offline banner and the over-limit banner push the bill lines down.
- The second credit note's "Why?" leaves out the item.

---

## 3. Ledger against screens and slips

My first report's Rs 51,234 was a slip in my own arithmetic: I left out T11's final Rs 633. The correct figure is below.

**Sana, Counter 1 (closed 1:34)**
- Opening cash: Rs 5,000.
- Cash taken: T1 2,107, Token 1 1,681, T8 1,303, Token 3 853, T13 4,312, T11 part 1,535, LEB 118 1,255, T9 816 → Rs 13,862.
- Given back: 2 × Rs 44 = Rs 88.
- Expected: Rs 18,774, matching the counter. The hub says Rs 18,773.80 (R8-2).
- Counted: Rs 18,836, so Extra Rs 62 (the hub says Rs 62.20).
- Card: HBL Rs 4,377, Meezan Rs 2,988.
- Wallets: Easypaisa Rs 2,315, JazzCash Rs 3,891, Raast Rs 1,599. Token 4 (Rs 1,080) marked Not received.

**Nadia, Counter 2 (still open)**
- Opening cash: Rs 5,000.
- Cash taken: T7 6,736, T2 4,421, Family 1 4,287, T4 + T5 2,948, T11 316 + 317 → Rs 19,025.
- Given back: Rs 49.
- Drops approved: Rs 400 + 44 + 20,000 + 1,000 = Rs 21,444.
- Drawer: Rs 2,532, matching the phone's "Drawer has Rs 2,532".
- Card: Meezan Rs 3,947 (T14).

**Day so far**

| Method | Amount (Rs) |
|---|---|
| Cash | 32,750 |
| Card · HBL | 4,377 |
| Card · Meezan | 6,935 |
| Easypaisa | 2,315 |
| JazzCash | 3,891 |
| Bank / Raast | 1,599 |
| **Sales after returns** | **51,867** |

- Still open: Rs 24,970 over 7 bills (T12, Family 2, Token 8, Token 9, LEA 4471, Token 10, LED 909).
- Every Today-so-far reading I took (Rs 25,572, 28,944 and 44,388) matched my hand ledger exactly.
- **Slips:** 25 receipts plus 1 duplicate, 4 credit notes, 10 token slips, 5 kitchen tickets and 1 check bill. All totals and change match, except the two Rs 44.10 credit notes (R8-2) and the missing Paye ticket (R8-9).
- **DR-0001 and DR-0002:** not produced.

---

## 4. Counts and what didn't run

**Severity:** 2 blockers, 8 major, 13 minor, 9 NITs.
**Regressions:** 8 (R8-2, R8-3, R8-7, R8-8, R8-9, R8-13, R8-14, R8-20), plus R7-1 partial. This supersedes my interim tallies earlier in the chat.

**Part 3, never run before**

| Test | Result |
|---|---|
| 60 s idle closes both pay panels | PASS |
| Take-over, and cash to safe during it | PASS |
| Enter pressed 5 times | PASS (one charge) |
| Paid on both counters at once | PASS (one payment) |
| Return twice, no rupee drift | PASS |
| 10× typo in the cash box | PASS (guard caught it), with R8-18 |
| Return on a card bill | PARTIAL: cash back works, the card isn't named |
| Reopen twice | Blocked by R8-1 |
| Close the tab mid-payment | R8-11 |
| Customer display "· offline" | NOT RUN |
| Parking "Ready to serve" names the car | NOT RUN on screen; the kitchen ticket does name it |
| Urdu: money stays left-to-right | NOT RUN |

**Part 4, with your help**

| Test | Result |
|---|---|
| Drawer limit Rs 20,000: over / at / under / over the drawer | All PASS; banner at Rs 20,444, gone at exactly Rs 20,000 |
| Drawer limit set back to Rs 100,000 | Done |
| Restart mid-split | PASS (outage seen, about 10 s) |
| Restart mid-return | PASS |
| Restart mid-cash and mid-drop | Money correct (one charge, one drop), but I never saw the outage on screen. Timing unconfirmed. |
| Mid-day slip dump | Checked against screens and ledger |
| End of Day 1 and Day 2 slip dumps | NOT RUN |

**Not run, and why.** You asked for the report before day close, so the following are missing:
- Close-the-day items: day close, card totals, DR-0001, Day 2, DR-0002, R7-8, R7-9, and the post-close part of R7-1.
- Round 7 items not reached: R7-7/13, R7-11/12/17/19/22, R7-25/26/28.
- Regression-sweep items not reached: R5-6, R6-1, R6-2.
- Display and language checks: offline network tests, display "· offline", Urdu, and the screen side of parking "Ready to serve".

---

## 5. Top 3 risks
1. **Card-bill credit notes carry paisa (R8-2).** Every card-bill return puts the drawer ledger and the printed note out of step with the cash actually handed back.
2. **A card bill with returns can't be reopened (R8-1).** The request is stuck until withdrawn, and it blocks day close.
3. **Food can silently miss the kitchen (R8-9).** A held round on a paid bill shows "Sent to kitchen" but produced no ticket.

I left the POS tabs open for Counter 1, Counter 2, Imran's phone, both tablets and the customer display, so the next round can pick up at day close.
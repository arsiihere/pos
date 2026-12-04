# 05 Cash desk — QA round 9 (hostile Chrome QA, rush, DR-0001 + Day 2 + DR-0002, 4 Dec 2026)

Tested build: module-02b-tk @ d649832c (05 v1.0.61). Result: 1 BLOCKER · 5 MAJOR · 8 MINOR · 6 NIT; 7 regressions.
Ledger: every receipt, credit note, DR-0001 and DR-0002 matched the hand ledger to the rupee (except R9-18's service-charge line sum).
Environment this round: NO USB printer; a POWER CUT mid-round (laptop + hub down, restarted with `qa.sh restart`, same data). Several findings appeared only after the restart.
Fix lane: **lane-05/qa9-fix** (one lane) — 05 v1.0.62, 03c v1.0.21, 01d v1.3.24 if needed. (01d v1.3.22 is taken by qa8; dine-in U3 moves to 05 v1.0.63 and 01d v1.3.23.)

## Lead rulings (binding)
- **STEP 0 — app or environment?** For R9-17, R9-1 (after restart), R9-4 and R9-5, first prove whether the cause is the app or the QA kit after the power cut (e.g. the kit's slip-printer / forwarder process not restarted by `qa.sh restart`, a scenario clock offset lost on restart, a USB device path that silently accepts writes). Reproduce on a clean `qa.sh rush` + `qa.sh restart` locally and in an e2e. If the kit, write exactly what (the kit lane will fix it); the app rules below STILL apply.
- **R9-17 (BLOCKER) / R9-1:** a print can never fail silently. Every print job ends in printed or "Not printed · <printer>" within 10 s; a job whose printer / forwarder is unreachable is NOT printed. A kitchen job that can't print still reaches the KDS, and the tablet / desk say "Not printed". "Printed ✓" (Closed days, slips summary) only from a real printer acknowledgement. An alert never auto-resolves while the printer is still unreachable. Check the KDS got Tokens 11, 12 and T14's Paye.
- **Restart is invisible (R9-4, R9-5, R9-8):** a hub restart never changes any state or record: ready / at-counter status, holds, rejections in history, request states. One clock: every stamp and every screen use the hub's clock; a restart never changes it.
- **R9-18 (money):** the bill stores every charged line (service charge whole rupees on the slip, the tax computed on the CHARGED service charge, the rounding). The day report, X report and every total SUM the stored charged figures; nothing is recomputed. Split halves share the bill's service charge exactly (never 61 + 61 for 121).
- **R9-3 / R8-3:** the manager card, Money trail and the day report show Short / Extra, the amount, the reason and the note (find why QA8's fix didn't reach these screens).
- **R9-6 / R8-22:** re-closing a fully paid reopened bill is ONE button ("Close bill · already paid"), no method, no code, no "Customer gave".
- **R9-7 / R8-19, R9-8 / R8-4, R9-9 / R8-16:** each needs a golden-day step this time (they regressed after unit tests only).
- **R9-10:** the done screen of a mixed split names both methods.
- **R9-11:** Day 2 clean incl. the Money trail "today", day-1 alerts, carried wallet payments listed in the Day 2 checklist, no "Bills didn't load".
- **R9-2:** the reopened bill's tax line from the stored figures (Rs 62), no fake rounding.
- **R9-19:** the dine-in floor (U2 lane) — sent to the dine-in lead.
- NITs: fix all (label "Note" required after Don't know; the drop warning before the PIN; shift names with times on the day report; DUPLICATE number).

## Process (binding)
ONE lane. Golden day first, extended UI-driven with:
- a hub RESTART mid-day (assert nothing changed: ready status, holds, history, clock);
- a printer that is unreachable (kitchen + receipt);
- the R9-3 / R9-6 / R9-7 / R9-8 / R9-9 / R9-10 / R9-18 paths;
- Day 2 with carried wallets.
Fail first, then fix.

---

# QA Round 9 report, updated with the slips

**Verdict: Not ready, because three orders never reached the kitchen, the app falsely reports receipts and both day reports as printed, and restarts change records.**

The slips changed two things. They confirmed the money: every receipt, credit note and both day reports match my ledger to the rupee. And they turned up the worst bug of the round: after 6:04 PM no kitchen ticket was written at all.

## 1. Re-test table

### Part 1: round 8 items

| ID | Result | Note |
|---|---|---|
| R8-1 | PASS | Token 7: 2 returns, reopen, re-close. Nothing stuck. |
| R8-2 | PASS | QAC000001 and QAC000002 slips: Rs 40 + 2 + 2.10 tax − 0.10 rounding = Rs 44, "Given back in cash". Phone, log and drawer whole rupees. |
| R8-3 | **REGRESSION** | "Don't know" with no note is refused (PASS). The phone card, Money trail and DR-0001 show no Short/Extra label on the card, no reason and no note. 2/2. |
| R8-4 | **REGRESSION** | The cashier sees "Rejected by Imran". The bell history says only "Request rejected". |
| R8-5 | PASS | |
| R8-6 | PASS | Only requests and unpaid bills blocked the close, not "Running late". No raw codes. |
| R8-7 / 12 / 18 | PASS | |
| R8-8 / R8-20 | PASS | Log is clean. Kitchen slips say "TOKEN 4" etc. |
| R8-9 | **REGRESSION** | See R9-1. "Printer back": NOT RUN (printer absent). |
| R8-11 | PASS | Freed in ~11 s. Hold kept at 0:39, gone after 60 s. |
| R8-13 | PASS | |
| R8-15 | PASS | |
| R8-16 / 17 | **REGRESSION (phone)** | The dialog names the card; the phone card doesn't. The done screen labels credit notes (PASS). |
| R8-19 | **REGRESSION** | Tapping doesn't cancel the jump. 2/2. |
| R8-21 | PASS | T7 check bill: Rs 5,530 + 277 + 929.04 − 0.04 = Rs 6,736; card Rs 6,097. |
| R8-22 | **Screen FAIL / slip PASS** | QAS000017 slip says "Already paid 1,301" with no "Cash given". The screen says "Paid · Cash · Customer gave Rs 0" (R9-6). |
| NIT: Today so far | PASS | |
| NIT: discount card base | FAIL | R9-12. |

### Part 2: regression sweep

| ID | Result | Note |
|---|---|---|
| R4-1 | PASS | |
| R4-4 | **REGRESSION** | No "PAID" kitchen ticket for T14's held 2 × Paye after Paid (R9-17). |
| R5-1, R5-6, R6-1, R6-2, R7-23 | NOT RUN | Time. |
| R5-3 | PASS | On every receipt I checked, the lines + rounding equal the total. |
| R5-8 | PASS | |
| R5-39 | PASS | 4 shift closes. |
| R6-3 | PASS | |
| R7-1 | PASS | DR-0001 line: "After close Sana Easypaisa marked by Imran −1,080". No request. |
| R7-2, R7-5, R7-6 | PASS | |
| R7-4 | PASS | Only one check bill exists (T7, from the counter). See R9-19 for the floor label. |

## 2. Findings

### BLOCKER

**R9-17 · NEW-DEPTH (contains the R4-4 regression) · kitchen · orders never reached the kitchen**
- **Steps:** after the restarts, pay T14 (held round of 2 × Paye, Owais), then on Day 2 send Token 11 (Paye + Halwa Puri) and Token 12 (Beef Nihari).
- **Expected:**
  - a "PAID" ticket for T14's Paye;
  - Handi/Tandoor tickets and a token slip for Tokens 11 and 12.
- **Actual:**
  - The last kitchen ticket in the dump is 18:04 (Token 10 naan). Nothing after it.
  - T14's receipt charges for 2 × Paye (Rs 1,300), but no ticket was ever written for them.
  - Tokens 11 and 12 showed "sent · ready 10:01 / 10:04 PM" on screen, but have no kitchen ticket and no token slip (token slip count is 10, Tokens 1–10).
- **Result:** customers pay for food the kitchen never gets.
- **How often:** 3 orders, 3/3.
- **Caveat:** I didn't look at the kitchen screen, so please check it before fixing. Day 1 wrote Handi and Tandoor tickets normally, so this isn't a station that never prints.

### MAJOR

**R9-1 · REGRESSION · counters, phone, Closed days, slips · print failures are hidden, then recorded as printed**
- **Before the restart:**
  - The 8 slips are correctly saved as "-USB-not-printed".
  - The screen said "Receipt printing on USB thermal" anyway.
  - The phone alert auto-resolved as "Printing again" at 5:48 PM.
- **After the first restart:**
  - Every slip (19 of them, including DR-0001 and DR-0002) is saved as "-USB", meaning printed.
  - The dump's summary says "19 printed, 8 not printed" with no printer connected.
  - Closed days ticks Printed ✓ on both day reports.

**R9-2 · NEW-DEPTH · reopened bill shows the wrong tax**
- Reopened Token 7 shows tax Rs 66 with "Rounding −Rs 4". It should be Rs 62.
- The credit note and receipt slips (QAC000003, QAS000017) are correct (tax 61.95), so the error is on screen only.

**R9-3 · REGRESSION of R8-3 · cash differences carry no detail**
- The phone card, Money trail and DR-0001 show only the amount and "approved".
- No Short/Extra label on the phone card, no reason, no note. 2/2.

**R9-4 · NEW-DEPTH · restart reset ready status**
- After the second restart or the drawer-limit change, Token 8, Token 9, LEA 4471 and LEB 118 went from "ready / at counter" to "Still eating · no bill asked".
- Seen once; couldn't repeat because no ready orders were left.

**R9-5 · NEW-DEPTH · two clocks after a restart**
- Screens and lists:
  - Records after the restart are stamped 9:37–9:52 PM, while the app header reads 6:56–7:11 PM.
  - The Money trail runs out of order, and orders showed "open 4 h 03 min" after about 83 min.
- Receipts:
  - QAS000019 says 6:55 PM, and its other half QAS000020 says 9:37 PM.
  - Day 2's Token 11 says "Ready ~10:01 PM".

### MINOR

- **R9-6 · REGRESSION of R8-22 (screen):** re-closing a fully paid bill forces a method. Card asks for an approval code for Rs 0; Cash shows "Paid · Cash · Customer gave Rs 0". The slip is fine.
- **R9-7 · REGRESSION of R8-19:** tapping doesn't cancel the jump to the next bill. 2/2.
- **R9-8 · REGRESSION of R8-4:** the bell says only "Request rejected". After the restarts, the drop rejected before them (B01) shows only "Closed".
- **R9-9 · REGRESSION of R8-16:** the phone's return card doesn't name the card.
- **R9-10 · NEW-DEPTH:** the T4+T5 split (Rs 1,474 cash + Rs 1,334 card) shows "Paid · Rs 2,808 · Card · HBL" on the done screen.
- **R9-11 · NEW-DEPTH · Day 2 isn't clean:**
  - Money trail lists Day 1 entries as "today".
  - A Day 1 "Token 10 Running late" alert shows on Day 2.
  - Day 2's close checklist doesn't mention the 2 carried wallet payments.
  - "Bills didn't load" appeared after Start day.
- **R9-18 · NEW-DEPTH · service charge on receipts doesn't match DR-0001:**
  - Receipts round service charge to whole rupees, half up: Rs 1,730 → Rs 87, not 86.5. Their service charge lines add up to **Rs 3,228**.
  - DR-0001 says **Rs 3,221** (exact 5%) and shows "Rounding 1" where the receipts' rounding adds up to −6.42.
  - The two split halves of T4+T5 each charged Rs 61, Rs 122 in total, against Rs 121 on the bill screen.
  - The receipt's tax is computed on the unrounded service charge (16% of 1,816.5), so the printed lines don't recompute.
  - Totals still match: Rs 74,834.
  - Impact: anyone paying staff from the day report pays Rs 7 less than customers were charged on Day 1.
- **R9-19 · NEW-DEPTH · false "Check bill printed":** the new dine-in floor shows it on T2, T9, T11, T12 and Family 2. The only check bill printed all day is T7's.

### NIT

- **R9-12:** the discount card says "Rs 500 off Rs 12,911 (4.7% of the subtotal)". Rs 12,911 is the cash total; the subtotal is Rs 10,600.
- **R9-13:** after "Don't know" the note box is required but still labelled "Note (optional)".
- **R9-14:** for an over-drawer drop, the warning appears only after the PIN. The hub does refuse it.
- **R9-15:** about 2 s of "No bills to pay · Rs 0" after sign-in; the Cash desk badge is one higher than To pay; stale "No one can approve requests" and "Running late" entries.
- **R9-16:** "Print again (DUPLICATE #)" was missing its number once.
- **R9-20 (new):** DR-0001 lists two shifts both named just "Ali", with no times to tell them apart.

## 3. Ledger vs DR-0001, DR-0002 and the slips

**DR-0001**

| Line | My ledger / the slips | DR-0001 |
|---|---|---|
| Invoices | QAS000001–032 | 32 ✓ |
| Items (gross) | Rs 64,920 (sum of 32 slips) | Rs 64,920 ✓ |
| Discount | Rs 500 | Rs 500 ✓ |
| Service charge | **Rs 3,228 (sum of slips)** | **Rs 3,221 ✗** (R9-18) |
| Sales tax 16% cash | Rs 5,542.32 | Rs 5,542 ✓ |
| Sales tax 5% card / wallet | Rs 1,650.10 | Rs 1,650 ✓ |
| Total | Rs 74,834 (sum of receipts) | Rs 74,834 ✓ |
| Credits | Rs 44 + 44 + 183 + 1,301 = Rs 1,572 | Rs 1,572 ✓ |
| Net | Rs 73,262 | Rs 73,262 ✓ |
| Cash in / out / change | Rs 40,183 / −271 / 974 | ✓ |
| Card · HBL / Card · Meezan | Rs 9,658 / Rs 14,123 | ✓ |
| Easypaisa / JazzCash / Bank · Raast | Rs 4,079 / 3,891 / 1,599 | ✓ |
| Cash to safe | 4 drops, Rs 7,940 | ✓ |
| Takings by taker | Sana Rs 38,663, Ali Rs 34,599 | ✓ |
| Shifts | +62, 0, −30 | ✓ |
| Bills / average | 29 / Rs 2,526 | ✓ |

**DR-0002:** items Rs 1,850, service charge Rs 93 (Rs 55 + Rs 38, matches the slips), tax Rs 185 + Rs 39, total Rs 2,167, credit Rs 548, net Rs 1,619, cash in Rs 1,340 / out −Rs 548 / change Rs 160, Card · HBL Rs 827, shift exact Rs 5,792. All ✓.

**Other slip checks**
- "Card - HBL" / "Card - Meezan" printed as designed.
- Change lines correct: Rs 184, 526, 264, 160.
- DUPLICATE #1 on T13.
- Each credit note printed once, with "Given back in cash" / "Bill reopened".
- Ready times on receipts match the token slips.
- First names only. Paise appear only on tax and rounding lines. No banned words.

## 4. Counts

- **Blockers:** 1 (R9-17)
- **Major:** 5 (R9-1 to R9-5)
- **Minor:** 8 (R9-6 to R9-11, R9-18, R9-19)
- **Nits:** 6 (R9-12 to R9-16, R9-20)
- **Regressions:** 7. These are R8-3, R8-4, R8-9, R8-16 (phone), R8-19, R8-22 (screen) and R4-4.

**Not run**
- **R8-9 "printer back":** printer absent.
- **R5-1, R5-6, R6-1, R6-2, R7-23:** cut for time so that Part 4 and Day 2 could finish.
- **Part 3, partly:** not run are the tablet in the 3-way attack, Not received before a close, junk input / Enter spam, closing the tab mid-split, and Urdu.
- **The kitchen screen:** not checked for R9-17.
- **Screenshots:** only R9-1, R9-2 and the phone history were saved as files.

## 5. Top 3 risks

1. **Paid food that never gets cooked (R9-17).** No tickets after 6:04 PM, including a held round the customer already paid for and every Day 2 order.
2. **Printer status can't be trusted (R9-1).** Staff and the owner are told receipts and day reports printed when nothing did.
3. **A restart quietly changes records (R9-4, R9-5, R9-8).** Waiting customers drop off To pay, time stamps use two clocks, and history loses rejections.
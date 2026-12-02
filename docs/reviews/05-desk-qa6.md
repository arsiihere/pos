# 05 Cash desk — QA round 6 (hostile Chrome QA, rush, DR-0001, 2 Dec 2026)

Tested build: module-02b-tk @ 71913205 (05 v1.0.56). Result: 1 BLOCKER · 17 MAJOR · 16 MINOR · 15 NIT.
Ledger vs day report: every line matched to the rupee (first time). The money behind the screens is right; screens, slips, lists and one setting are wrong.
Fix lanes: **lane-05/qa6-money** (05 v1.0.57, 02b v1.0.40, 01d v1.3.18) and **lane-05/qa6-screens** (05 v1.0.58, on top of v1.0.57).

## Lead triage (binding)

### Rulings
- **R6-1 (R3-34 restated):** a bill keeps the service charge % (and tax rates) it was OPENED with: snapshot on the bill at open. A settings change affects only bills opened after it, in both directions. Every view (desk open pane, check bill, customer display) reads the bill's snapshot.
- **R6-2 (S6b):** a queued offline round refused on sync is NEVER dropped. The tablet shows "This bill was paid — round not added" with Discard / Start a new bill, and the round stays in the tablet's list until the waiter chooses.
- **R6-3:** the Paid list is built from INVOICES (one row per invoice: its payer, its amount, its paid time). Never from the bill. "Paid · my shift" = invoices paid into my shift.
- **R6-4 / R6-5 / R6-6 / R6-25 / R6-26:** every footer, done screen and part-paid view renders the hub summary (v1.0.54) with no client math. A paid bill shows "Paid in full", never "Left". Already paid shows as "−Rs 500". The rounding line is only the bill's real rounding.
- **R6-9:** ANY non-zero cash difference (short OR extra) needs a reason and a manager sign-off, and appears under DIFFERENCE SIGN-OFFS.
- **R6-10:** a closed, signed-off shift never changes. A wallet Not received after the shift closed is an "After close" line on that shift: the old figures stay, the new line is listed separately and needs its own manager sign-off, and the day report shows it.
- **R6-13:** drops waiting for approval count against the drawer. The drop dialog shows the drawer amount and capped quick amounts (R5-22). Refusals say why ("More than the drawer holds: Rs …"), never "Something went wrong".
- **R6-14 / advance card:** petty and advance cards say In / Out and name the person ("Advance · Imran · Rs 1,000").
- **R6-15:** opening a bill never prints. Only the Check bill tap prints.
- **R6-16 (01d):** kitchen screens never show approval / "No one can approve" alerts.
- **R6-18:** a reopen is not a give-back. The reopen document says "Bill reopened", never "Given back in cash". Receipts always add up (cash given, refund, change).
- **R6-20 / R6-21 / R6-22:** QA5-11 and QA5-34 must hold. When a hold idles out, the pay panel closes on BOTH counters.

### Process (binding, both lanes)
1. **Golden-day e2e first.** Before any fix, write `e2e/05-golden-day.spec.ts` on the RUSH seed (not fixture menus): two cashiers on two counters, a tablet and the phone play QA6's day (splits, mixed, part pay, returns, reopen, not received before and after a close, drops with one pending, discount replace, setting change, day close). It asserts every screen figure (footers, done screens, Paid list per invoice, my shift, day close, trail) against a ledger computed in the test, and the slips via the text printer. It must FAIL on today's code, then pass. It runs in lane-e2e from now on.
2. Sweep and guards as in QA5. Each finding lists the places swept.

---

Checking one thing the slips make possible: POSB search with a real code from T12's check bill.

Verdict: **not ready for a real counter.** One blocker and 17 major findings, though the money itself always added up.

Testing is done. I checked every slip against the screens and my ledger. The day report matches my ledger to the rupee, and so do both drawer counts. The problems are wrong amounts on screens and slips, a settings change that re-prices open bills, and orders that get silently lost.

**Correction to earlier messages:** the slips show the seed really printed check bills at 1:34 for T2, T7, T9, T4+T5, T11, T12 and Family 2. So the "Check bill printed" labels and "Print the new check bill" were right. The real gap is that the activity log doesn't record those prints (now R6-34). T2's extra check bill at 1:50 with no tap is confirmed by slip 039.

## 1. Re-test table

| ID | Result | Note |
|---|---|---|
| Part 0 / R5-25 | **REGRESSION** | Kitchen showed 7 "No one can approve requests" cards before a manager signed in (R6-16) |
| R5-1 | PASS online / **REGRESSION offline** | A queued round is lost silently on sync (R6-2) |
| R5-2 | PASS | Credit note Rs 548, nearest rupee, printed once, "Given back in cash"; reopen → re-close left Rs 0 due. See R6-6 and R6-18. |
| R5-3 | **FAIL** | R6-4, R6-5, R6-25. Mixed-payment footer is correct. |
| R5-4/43/27 | **REGRESSION** | R6-3 |
| R5-5 | PASS | Un-froze within about 2 s; "I'll take it" readable |
| R5-6 | PASS | |
| R5-7 | **REGRESSION** | R6-12 |
| R5-8 | **REGRESSION** | The Split route bypasses the block (R6-7) |
| R5-9 | **REGRESSION** | R6-8 |
| R5-11 | **REGRESSION** | R6-20 |
| R5-12/47 | **REGRESSION** | R6-19 |
| R5-13 | NOT RUN | Window can't be resized |
| R5-14 | **REGRESSION** | T2 printed at 1:50 with no tap (R6-15) |
| R5-15 | PASS | "· offline" takes about 35 s (R6-28) |
| R5-16/36 | PASS | Drops and the T14 return are in the trail |
| R5-17 | Screens PASS / slips **FAIL** | R6-31 |
| R5-18 | PASS | |
| R5-19 / 20 / 21 | PASS / **FAIL** / PASS | R6-23 |
| R5-22 | **FAIL** | R6-13 |
| R5-23 | PASS with note | "Food is late" shows on Ready and paid rounds |
| R5-29 | PASS | At this window size only |
| R5-30 | PASS desk + tablet | Phone NOT RUN |
| R5-31 / 32 | PASS | |
| R5-33 | **FAIL** | R6-26 |
| R5-34 | **FAIL** | R6-21 |
| R5-35 / 37 / 38 | PASS | "Hub offline" shown, never "To pay 0" |
| R5-39 | **PARTIAL** | Expected drawer is cash only, the not-received line is separate, Extra Rs 62 is right. The "why is there extra cash" question never appeared (R6-9). |
| R5-40 | PASS | The preview is wrong (R6-11) |
| R5-41 | PASS | Refused; leaves a misleading tail in the box (R6-24) |
| R5-42 | PARTIAL | "Running late" names the bill; parking "Ready" cards don't (R6-29) |
| R5-44 / 45 / 46 / 49 / 50 / 51 / 52 | PASS | R5-50: DUPLICATE #1 only on the reprint. R5-52: split receipts print "1/2 Paye 325". |
| R5-53 | PASS | Report file name ends in "-na" (nit) |
| R5-54 | PARTIAL | Slip, receipt, kitchen ticket and tablet all agree (Token 10 at 2:05, Token 11 at 2:41). The customer display shows no ready time. The 10-minute reprint wasn't run. |
| S3 | PASS on a mixed bill | No remove control on a split |
| S6 | PASS | Kitchen ticket "TABLE 14 · PAID · 2 x PAYE" |
| R4-21 / R4-23 / R4-26 | PASS | |
| R4-22 (return on a card bill) | NOT RUN | |
| Advance rules | PASS | Cap Rs 5,000; Imran can't approve his own. The card names the person only as "Petty cash · Sana". |
| Reopen → close incl. Rs 0 | PASS | |
| Customer display | PASS: follows holder, never shows a frozen bill | Clear on sign-out NOT RUN |
| Service charge setting | **BLOCKER** | R6-1 |
| POSB search / junk text | PASS | `POSB:S771QMDZP` opened T12 |
| Close tab mid-payment | PASS | Hold ended in about 3 s, nothing taken |
| 10× typo / Enter spam | PASS | |
| Hub restarts (cash, card, split, return, drop) | PASS | Typed card code dropped without a notice (R6-33) |
| Drawer limit 20,000 | PASS | Over, at and under all correct; see R6-13 |
| Not received after the shift closed | Runs; day report adds up | The closed shift changes (R6-10) |

## 2. Findings

**BLOCKER**
- **R6-1 · Changing the service charge re-prices bills that are already open.**
  - At 5% → 10%: T12 went from Rs 3,240 to Rs 3,394, and LEB 118 from Rs 1,255 to Rs 1,314.
  - Setting it back moved Token 11 (opened at 10%) from Rs 332 to Rs 317.
  - Counter 1's open pane kept showing Rs 1,314 until a payment method was picked.
  - Seen on 3 bills, in both directions. Screenshots saved.

**MAJOR**
- **R6-2 · Offline tablet rounds vanish.** If the bill gets paid while the round is queued, it disappears on sync with no refusal message and no Discard / Start a new bill choice. Not on the desk, not in Held, not in the inbox. 2 of 2 (T2, T11).
- **R6-3 · Paid lists rewrite part payments under whoever finishes the bill,** at full bill amount and finish time.
  - QAS000015: Sana's Rs 408 at 1:47 shows as Ali, Rs 816, 1:49.
  - QAS000014: Sana's Rs 1,535 shows as Ali, Rs 2,168, 1:58.
  - QAS000026: Ali's Rs 500 is folded into "Sana · Rs 950".
  - QAS000025 shows 2:04, but the receipt says 2:08.
  - Each cashier's "my shift" list contains the other's invoices. The day report's "takings by taker" is correct.
- **R6-4 · Done screens show the wrong money.**
  - "Left: cash Rs X" after full payment on T9, T4+T5, T11 and Token 8.
  - T2, paid by card, shows "Total in cash Rs 4,421" with cash tax.
  - Token 9 shows "Rounding −Rs 388, Total Rs 500".
- **R6-5 · Open part-paid mixed bill, before a method is picked:** "Rounding −Rs 388" and "Already paid Rs 500" with no minus sign, on both counters.
- **R6-6 · T14 after return + reopen:** "After the return Rs 3,264"; it should be Rs 3,812. The credit note is subtracted twice.
- **R6-7 · Split holds a blocked bill.** On a bill with a discount waiting, Split (button or S) freezes the other counter, and no reason is shown first. 2 of 2.
- **R6-8 · Day close leaves out the waiting discount.** Only voids are listed.
- **R6-9 · Extra cash isn't questioned.** Extra Rs 62 asks nothing, day close says "All signed off", and the report's DIFFERENCE SIGN-OFFS section is empty.
- **R6-10 · A closed shift changes after the fact.** "Not received" after Sana's close changed her signed-off −Rs 3,031 to −Rs 3,318.
- **R6-11 · Discount preview is wrong.** It shows "New total Rs 4,933" when the real total is Rs 11,693. The approver's card doesn't say the new discount replaces the Rs 500 one.
- **R6-12 · Removing someone else's payment is unclear.** The phone card has no bill and no payer. The dialog calls Ali's cash "a card payment", and the request is missing from the cashier's waiting list.
- **R6-13 · Cash drops.**
  - The desk ignores drops still waiting for approval: Rs 28,000 was accepted while Rs 2,000 was pending, against a Rs 28,720 drawer.
  - The approver card showed a stale "drawer has Rs 14,884". The hub refused with only "Something went wrong. Try again."
  - The dialog has no drawer amount or quick amounts. Its refusal message reveals the expected drawer, which undercuts the blind count.
- **R6-14 · Petty cash approval card doesn't say whether money goes in or out.**
- **R6-15 · Check bill printed with no tap.** T2 printed at 1:50 when Counter 2 opened it (slip 039 and the log). Seen once.
- **R6-16 · Kitchen shows manager alerts.** 7 "No one can approve requests" cards. 2 of 2.
- **R6-17 · My shift panel isn't live.** It kept showing "3 to verify · Rs 4,630" until reload. 2 of 2.
- **R6-18 · Reopen slips mislead.**
  - Credit note QAC000002 (the reopen) prints "Given back in cash Rs 3,812", but no cash was given back.
  - Receipt QAS000023 reads "Cash given 5,000 / Cash refund −548" with no change line, so it doesn't add up to Rs 3,812.

**MINOR**
- R6-19: request strip and bell counts lag or are wrong.
- R6-20: the screen moves under the finger. Picking a method shifts the pay panel 57 px, banners push the screen 54–63 px, and a Discount tap landed on a banner.
- R6-21: Esc doesn't leave the pay screen.
- R6-22: when a hold idles out, both counters show a live pay panel. The first tap wins, so there's no double charge.
- R6-23: search Enter opens the top bill of the current tab; "0 FOUND" appears above 2 results.
- R6-24: a rejected card code or wallet reference leaves a code-looking tail ("AB12CD"), and the error stays until the box is emptied.
- R6-25: the open-bill tax line shows "16% · 5%" with no amount, so the lines don't add up.
- R6-26: "1 people left · Rs 2,144" (the cash figure) next to "Left: card Rs 1,941".
- R6-27: the customer display has no ready time and no service charge or tax lines.
- R6-28: "· offline" appears after about 35 s.
- R6-29: tablet and inbox display issues:
  - Parking "Ready to serve" cards don't name the car.
  - T4+T5 appears twice on the tablet.
  - "Food is late" shows on rounds that are Ready or paid.
- R6-30: Today so far shows petty cash as "0 · Rs 0" while Rs 19,281 was cashed in. The day report is correct.
- R6-31: receipts show paise on service charge lines (86.50) and discount lines (−500.06 / −499.94).
- R6-32: signing into hub admin on Counter 2's address signed Ali out.
- R6-33: a card code typed before the restart was dropped without a notice.
- R6-34: the activity log is missing the 1:34 check-bill prints, and Money trail flags T14's reopen "after bill printed" though T14 had no check bill.

**NIT (15)**
- Wording:
  - "1 people left", "1 orders", "All paid this at…", "Seekh Kabab ×6 ×1"
  - "Token after sending" on a dine-in order
  - "Cash to safe · 0"
  - "Print again (DUPLICATE #)" with no number
  - "Discounts (2)" for one replaced discount
  - "Rules in force since 0001-01-01"
  - Day report file name ends in "-na"
- Data:
  - "QA Test" printed as "QA" on token slips
  - "Wallet" printed as the customer name on Tokens 4–6
  - Cash-in shows cash-out reasons
- Display:
  - Header clock one minute off from banner times
  - Unstyled input boxes

## 3. Ledger vs day report (DR-0001)

| Line | My ledger | Day report |
|---|---|---|
| Net sales | 74,155 | 74,155 ✓ |
| Cash in / refunds / change | 55,299 / −548 / 1,455 | ✓ |
| Cash to safe | 39,501 (4 drops) | ✓ |
| Petty cash in | 19,281 | ✓ |
| Card HBL / Meezan | 4,322 / 6,990 | ✓ |
| Easypaisa / JazzCash / Bank–Raast | 2,602 / 3,891 / 1,599 | ✓ |
| Wallet not received | 3,318 (3) | ✓ |
| Discounts / voids / credits | 1,000 / 1,100 / 4,360 | ✓ |
| Sana: expected / counted | 29,719 / 29,781, +62 | ✓ |
| Ali: expected / counted | 14,812 / 14,812, 0 | ✓ |
| Takings: Sana / Ali | 60,341 / 13,814 | ✓ |

## 4. Counts and what wasn't run

**Counts:** BLOCKER 1 · MAJOR 17 · MINOR 16 · NIT 15.

**Not run:**
- Phone at 390×844 (R5-13, phone sizes, phone and day close in Urdu): the window can't be resized and the app can't be framed.
- Exact 1456×816 and 1920×1080 checks: the window is fixed at 2133 px wide.
- R4-22, a return on a card bill.
- Customer display clearing on sign-out.
- Cash to safe during a take-over.
- Paid on both counters at the same second, and return-twice / reopen-twice (each done once).
- R5-54 reprint after 10 minutes.

## 5. Verdict

**Not ready for a real counter**, because changing the service charge re-prices bills customers already have, a waiter's offline order can vanish without a word, and several screens and slips show wrong money even though the totals behind them are right. Top 3 risks:
1. R6-1: customers charged a different amount from their check bill or token slip.
2. R6-2: lost food orders and angry tables.
3. R6-3 / R6-4 / R6-18: cashiers and managers misled about who took what and what's still owed.

Screenshots and the R6-3 and R6-6 recordings are in your Downloads folder. If you'd like this report as a shareable doc, say so and I'll make one.
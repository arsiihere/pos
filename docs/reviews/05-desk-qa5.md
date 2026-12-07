# 05 Cash desk — QA round 5 (hostile Chrome QA, rush, DR-0001, 1 Dec 2026)

Tested build: module-02b-tk @ b731d2c3 (05 v1.0.53). Result: 3 BLOCKER · 21 MAJOR · 24 MINOR · 4 NIT.
Fix lanes: **lane-05/qa5-money** (hub, money, print — 05 v1.0.54, 02b v1.0.39, 01d v1.3.17) and **lane-05/qa5-screens** (client screens — 05 v1.0.55).

## Lead triage (binding)

### Rulings
- **R5-39 (S5 clarified):** the drawer's expected cash counts CASH only. A wallet "Not received" is its own line on the shift and the day report ("Wallet not received Rs 3,031"). It is never added to expected cash or to the cash difference. The shift's total shortage = cash difference + wallet not received, shown as two lines.
- **R5-2:** credit notes round to the NEAREST rupee (548.10 → 548), the same as sales. No return can give back more than the paid share of that line.
- **R5-1 (S6b extended):** an order is always tied to the bill the tablet saw. If that bill is paid or closed when the round arrives (Send, Hold or a queued offline submit), the hub refuses it with 409 BILL_NOT_OPEN. The tablet shows "This bill was paid — round not added" with Discard / Start a new bill. A new bill is only ever made by an explicit "Start a new bill".
- **R5-40:** one discount per bill. Changing it is a manager request that REPLACES the old one. No round-down helper (S4).
- **R5-41:** code and reference boxes never clean input silently. Anything outside letters and digits is refused with "Only letters and digits".
- **R5-17:** screens, the trail and the day report use whole rupees. On printed slips only the tax and rounding lines may show paise; every total is whole.
- **R5-55:** WITHDRAWN. With PRA "Not needed" there is no PRA line on the slip, by design (R2-11).
- **R5-14:** a check bill prints ONLY when someone taps Check bill. "Check bill printed" / "Print the new check bill" only after a real print of THAT bill.
- **R5-5 / R5-6:** take-over state ends with the hold. A split is one hold for the whole bill until the bill is Paid or the holder leaves; Person 2 on another counter needs "I'll take it".
- **R5-44:** blind close = count → show the difference → confirm close. The shift closes only on the confirm.
- **R5-24** (tablet zones, doubled tile): 02a — not in these lanes.

### Process (both lanes, binding)
1. **Sweep, don't patch.** For every finding, list EVERY place that thing shows: desk, done screen, phone, tablet, kitchen screen, customer display, slips, day report. Fix all of them; the report must include that list.
2. **One source.** Bill money (lines, tax per method, service charge, rounding, footers, left to pay) comes from ONE hub-computed summary. Every screen and slip renders it, and nobody recomputes.
3. **Global guard tests** (fail CI on any new leak):
   - banned words (X, Z, tender, variance, float, machine) in i18n, slip templates, the day report output and user-visible strings;
   - token label helper: "#<n>" for a token anywhere visible fails;
   - money formatter: decimals on screens fail;
   - no request card / toast covers the pay panel or a phone list (layout test).
4. Every BLOCKER / MAJOR gets a Playwright e2e replaying QA's steps with QA's Rs amounts. A unit test alone is not enough.

---

# QA Round 5 — Restaurant POS cash desk (scenario: rush, 1 Dec 2026)

**Verdict: Not ready, because the money records are wrong in three places. The day report logged a −Rs 2,969 cash shortage when the drawer was really Rs 62 over. A credit note overpaid by Rs 1. And a tablet round sent after Paid opened new bills.**

Top 3 risks
1. **Wrong money records.** Wallet "Not received" is added to the expected cash (R5-39). The credit note rounds up by Rs 0.90 (R5-2). Rounds sent from the tablet after Paid open new bills (R5-1).
2. **Footers don't add up.** On mixed, split, part-paid and after-return bills, the footer total is not the sum of its lines, and the tax labels are wrong (R5-3). Cashiers will say the wrong amount.
3. **Holds and approvals are unreliable.** The split hold drops between people (R5-6). "Ask a manager" sends nothing (R5-7). Check bills print silently (R5-14). Scanner junk becomes an approval code (R5-41).

Counts: **BLOCKER 3 · MAJOR 21 · MINOR 24 · NIT 4**. R5-10 is withdrawn and R5-48 is merged into R5-14.

My running totals compared with Day report DR-0001:

| | Mine | Report |
|---|---|---|
| Sales after returns | 75,058 | 75,058 ✓ |
| Card · HBL / Meezan | 4,493 / 15,886 | ✓ |
| Wallets (Easypaisa / JazzCash / Raast) | 2,315 / 5,280 / 1,599 | ✓ |
| Cash (net of the Rs 549 refund) | 45,485 | ✓ |
| Change given | 91 + 50 + 67 = 208 | ✓ |
| Cash to safe | 16,791 + 20,000 | 36,791 ✓ |
| Sana's expected drawer | **12,738** | **15,769 ✗** (R5-39) |
| Ali's expected drawer | 5,956 | 5,956 ✓ |
| Bills / invoices | 31 / 33 | ✓ |
| Slips on the USB printer | 25 | 25 printed, 0 not printed ✓ |

---

## 1. Re-test table

| ID | Result | Note |
|---|---|---|
| R4-1 | PARTIAL | Counter 2 freezes within 2 s, starting payment there is refused, take-over freezes Counter 1 live, and 60 s idle closes the pay screen. But see R5-5 (stale lock) and R5-6 (the split hold drops). Starting with Card from Counter 1 alone was not run separately. |
| R4-2 | PASS | Rs 16,792 refused with "drawer should have only Rs 16,791". Exactly Rs 16,791 approved. Day report: Cash to safe (2) = 36,791. |
| R4-3 | REGRESSION | Removing your own payment takes one tap and leaves one trail row ✓. Someone else's: "Ask a manager to change it" sends no request (R5-7). The Family 2 flow is blocked (R5-8). |
| R4-4 | PARTIAL | Held lines are in the total ✓. Send to kitchen works ✓. The "PAID" ticket prints (slip 042) ✓. Resuming after Paid ✗: it makes a new bill (R5-1). |
| R4-5 | REGRESSION | R5-3 |
| R4-6/14 | PARTIAL | "Card · HBL" / "Card · Meezan" shown in full on the paid list and the done screen ✓, and nothing is pre-selected ✓. Slips print "Card   HBL" with no "·". Check bills say "By card hbl" (R5-51). |
| R4-7 | PASS | "The bill stays paid. Rs 1,951 becomes a shortage on Sana's shift." |
| R4-8 | PASS | "Cash to safe · Rs 16,791 · drawer has Rs 16,791" |
| R4-9 | NOT TESTABLE | Blocked by R5-39: a Rs 62 extra showed as "Short −Rs 2,969", so the "extra" question never appears. |
| R4-10 | PASS | |
| R4-11 | REGRESSION | R5-12, R5-13 |
| R4-12 | FAIL | Day report slip prints "Float", "Variance" and "VARIANCE SIGN-OFFS". The app code contains "difference = machine − POS" (R5-49). |
| R4-13 | PARTIAL | The receipt goes up only on a reprint ✓. The credit note printed DUPLICATE #1 without a reprint (R5-50). |
| R4-15 | FAIL | T2 correct ✓. A brand-new bill (T4+T5 #2) said "Print the new check bill" (R5-14). |
| R4-16 | PASS | Esc → "Staying on this bill". Earlier misses were me pressing too late (R5-10 withdrawn). |
| R4-17 | PARTIAL | One row per split ✓ and Not received marked ✓. Header says "PAID TODAY" ≠ tab name. Rows credited to the wrong person (R5-4, R5-43). |
| R4-18 | PASS | |
| R4-19 | REGRESSION | Floating cards, "#7", and "Running late" rows with no table (R5-13, R5-18, R5-42). |
| R4-20 | PASS | |
| R4-21 | NOT RUN | |
| R4-22 | PARTIAL | A cash bill says cash ✓. Return on a card bill not run. |
| R4-23 | NOT RUN | |
| R4-24 | REGRESSION | R5-15 |
| R4-25 | PASS | |
| R4-26 | PARTIAL | The duplicate-reference error clears on a wallet switch ✓. "2× Naan" on the customer display not checked. |

### Part 2

| Item | Result | Note |
|---|---|---|
| Urdu desk at 1456 | FAIL | R5-29 |
| Urdu at 1920×1080, phone and day close in Urdu | NOT RUN | |
| Measure | FAIL | R5-30 |
| Wrap long names at 1456 | PASS (spot check) | |
| Method lines add up to the total | FAIL | R5-3 |
| Service-charge removal trail row | PASS | Shown in paise (R5-17) |
| Advance rules | NOT RUN | |
| Scanner junk stays text | FAIL | R5-41 |
| Waiter adds an item while paying | FAIL | R5-1 |
| Reopen → change → close (incl. Rs 0) | NOT RUN | |
| Not received on Token 5 then Token 4 (Rs 3,031) | PASS | Shortage recorded, but see R5-39 |
| Customer display clears on method change | PASS | QR changes |
| Customer display clears on sign-out | NOT RUN | |
| One PRA status everywhere | FAIL | R5-55 |
| Receipt names the counter's printer | FAIL | The screen says "USB thermal". The slip names no printer. |
| "Ready ~" never in the past | FAIL | R5-23, R5-54 |
| Credit note lines sum exactly | PASS, but the rounding is wrong | R5-2 |
| Phone day close updates live | PASS | |
| Rail never jumps | FAIL | The requests block inserts mid-rail. No GIF recorded. |
| Customer display doesn't show a bill frozen elsewhere | NOT RUN | |
| Changing the service-charge setting affects new bills only | NOT RUN | |
| Shift close with difference 0 has no sign-off line | PASS | |
| POSB codes as bill lookup | NOT RUN | |
| Close the tab mid-payment | NOT RUN | |
| Offline mid-payment on Counter 2, then restore | PASS | Except "· offline" (R5-15) |

### Part 3

| Attack | Result | Note |
|---|---|---|
| Take-over / tablet on the same bill | Run | R5-1, R5-5, R5-6 |
| Paid on both counters at the same second | Run on two different bills | Each paid once |
| Cash to safe at exactly the drawer / Rs 1 over | PASS | |
| Cash to safe during a take-over | NOT RUN | |
| Remove your own payment after a take-over | Blocked | Counter is frozen (consistent with the rules) |
| Enter ×3 on Paid | PASS | Paid once |
| 10× typo | NOT RUN | |
| Wallet reference duplicates (case, dash, spaces) | PASS | |
| Discount twice | FAIL | R5-40 |
| Void waiting → approved → paid | PASS | Rs 1,900 |
| Return twice on one item | PASS | Item no longer listed |

### Part 4

| Step | Result | Note |
|---|---|---|
| drawerlimit 20000 | PASS | Banner above the limit; over the drawer refused; Rs 20,000 approved, banner cleared |
| restart mid-cash, mid-card, mid-split | PASS | "Hub offline", Paid disabled, input kept, each paid once afterwards |
| Slips | Checked | Below |
| Day closed | Done | Matches except R5-39 |

---

## 2. Findings

### BLOCKER
- **R5-1 · Tablet + desk · A round sent after Paid makes a new bill.**
  - Steps: tablet (Owais) starts a round on T4+T5 → the desk pays → tablet taps Send to kitchen.
  - Result: "Sent" and a new bill. It happened twice: **QAS000019 Rs 548** (Halwa Puri) and **QAS000031 Rs 792** (Paye).
  - Expected: "This bill was paid — round not added".
  - Seen 2/2.
- **R5-2 · Return / credit note · Rounding goes up by Rs 0.90.**
  - QAC000001: Mix Sabzi 450 + service charge 22.50 + tax 75.60 = 548.10, then **Rounding +0.90 → Rs 549**. Expected Rs 548.
  - Garlic Naan on the same bill gives Rs 146, which is correct.
  - Slips 048 and 049.
- **R5-39 · Shift close / day report · The wallet shortage is counted again as cash.**
  - Sana's real drawer: 5,000 + cash 44,529 − drops 36,791 = **Rs 12,738**. I counted Rs 12,800, so Rs 62 over.
  - The app expected **Rs 15,769**, which is mine + the Rs 3,031 wallet not-received. It said "Short −Rs 2,969", and Imran approved that on the day report.
  - The same Rs 3,031 is also listed under "Wallet not received". So it is counted twice and a false cash shortage is recorded.

### MAJOR
- **R5-3 · Footer ≠ the sum of its lines** (Counter 1, Counter 2, done screens):
  - T9 done: "Total in cash Rs 408"; lines = 777.
  - Family 2 part payment: "Total in cash Rs 5,000"; lines = 12,911.
  - T4+T5 done: "Left: card Rs 1,763"; lines = 1,668 (the cash tax line is missing).
  - T14 after the return: "Rs 4,360"; lines = 4,909.
  - Mixed bills show "Total in cash" with a "Sales tax · card" label.
  - Note: the printed receipts are correct.
- **R5-4 · The paid list credits the wrong person and amount on splits.**
  - QAS000015 (Sana, Card · HBL Rs 369) shows as "Ali · Rs 777".
  - QAS000016 (Ali, cash Rs 408) appears in Sana's "Paid · my shift".
  - Slips 038 and 039 are correct, so this is display-only.
- **R5-5 · The take-over lock outlives the hold.**
  - After the hold idled out, Counter 1 kept "Taken over by Ali… Don't take money" for about 20 minutes, even after a reload.
  - The only control was an "I'll take it" button with white text on white.
  - Seen on T7 and T4+T5.
- **R5-6 · The split hold drops between people.** After Person 1 paid on Counter 1, Counter 2 started Person 2 without a take-over (T9).
- **R5-7 · "Ask a manager to change it"** (someone else's part payment, T4+T5, Rs 1,000) creates no request. 2/2.
- **R5-8 · Family 2 part payment is a dead end.** The flow lets you enter an amount and tap "Take", then Paid is disabled with "discount waiting".
- **R5-9 · Day close says "Void requests ✓ None waiting"** while the T12 void was waiting. It also said "2 to fix" while 3 items were red.
- **R5-11 · The layout jumps under the finger.**
  - When the "Pick the card's bank first" banner disappears, the keypad moves. My tap meant for the code field landed on "8", and the code became **8HB100** (T9).
  - The service-charge dialog re-centres, and my tap landed on "Other".
- **R5-12 · The request strip counts kitchen alerts.** 16 / 14 / 16 shown with 2 requests open.
- **R5-13 · Floating cards on the phone** cover the day-close card totals and trail rows.
- **R5-14 · Check bills print by themselves.**
  - T9 at 7:35 (slip 037): printed after Enter on a refused card payment.
  - Family 2 at 8:02 (slip 059): I didn't tap Check bill.
  - A brand-new bill (T4+T5 #2) showed "Check bill printed" and "Print the new check bill".
- **R5-15 · A hold by an offline counter** shows no "· offline". Counter 2 was offline for 60 s on Token 8.
- **R5-16 (+R5-36) · The Money trail is missing** both cash drops and the T14 return.
- **R5-35 · The cash drop request is labelled "Petty cash · Sana"** in the desk rail. 2/2.
- **R5-40 · The Discount dialog offers "Round down to Rs 12,300 · Rs 2 off"**, which is a rounding helper and breaks S4. It also allows a second discount on Family 2, which already had one approved.
- **R5-41 · Scanner junk becomes an approval code.** `]C1POSB<>&"';9x` was silently trimmed to **C1POSB** and accepted.
- **R5-42 · "Running late" requests on the phone** don't name the table in 2 of 3 cases.
- **R5-49 · Banned words.** The day report slip has "Float", "Variance" and "VARIANCE SIGN-OFFS". The app code also has the strings "variance sign-offs are still pending", "difference = machine − POS" and "variance = counted − expected".
- **R5-50 · The credit note printed twice.** The original (048), then "DUPLICATE #1" (049) 8 seconds later when I tapped "Gave back · print credit note". There was no reprint.
- **R5-51 · Check bills print "By card hbl (tax 5%)".** That's lowercase and names one bank for every card. Receipts print "Card   HBL" with the "·" lost.
- **R5-52 · Split-by-person receipts show the full quantity at half price.** For example "1 Halwa Puri 225" and "2 Chai 110" (QAS000015/16).

### MINOR
- **R5-17 · Paise on screen, slips and the day report.** Rs 276.50, 929.04, +0.46, 181.50; trail "By person Rs 1,818.50" (2,000 − 181.50); day report "Rounding 1.48" and every figure has ".00".
- **R5-18 · "#7" instead of "Token 7"** on the phone (Today so far, To verify, trail, day close), in the desk inbox and on the kitchen screen.
- **R5-19 · Paid list header "PAID TODAY"** while the tab says "Paid · my shift". The T11 row has no time.
- **R5-20 · Search only looks in the current tab.** "Family 2" on the Paid tab says "Nothing matches".
- **R5-21 · After Enter opens a bill, the cursor stays in search.** "/5000" goes into the search box.
- **R5-22 · Cash drop dialog.** Quick amounts are Rs 20,000 / 50,000 / 80,000 even when the drawer has Rs 16,791. The bag number isn't shown to the approver. The drawer amount isn't shown in the dialog.
- **R5-23 · Times in the past and stale tags.** Tablet "Food at 7:23 PM" in the past. A stale "Held" tag on the T14 done screen.
- **R5-24 · Tablet layout.** The T4+T5 tile shows twice in the grid and in "Needs you". Every zone says "No zone".
- **R5-25 · The kitchen screen shows the discount and void manager requests.**
- **R5-26 · The trail filled in the payment-removed reason "Wrong amount"** without asking.
- **R5-27 · "Bills · my shift" counts shared bills on both shifts.**
- **R5-29 · Urdu.**
  - Keyboard hints overlap: the "Enter … رسید پرنٹ" line runs into "S تقسیم".
  - The check-bill banner text runs into its button.
  - Done-screen labels collide with their values.
  - Untranslated: "Counter 1", "Paid", "USB thermal".
  - "میز2" has no space.
- **R5-30 · Sizes below the minimum.**
  - Desk search box: 393×25.
  - Tablet menu search: 178×20.
  - "Print the new check bill": 190×44.
  - Phone trail filter chips: 48 px tall.
  - 13 px text: desk header subtitle, badges, the "S" keyboard hint, tablet header, "3 items" counts.
- **R5-37 · The drop dialog stays on "Waiting for manager"** for about 4 seconds after approval.
- **R5-38 · During the outage Counter 1 showed "To pay 0"** with a blank icon. Counter 2 said "Bills didn't load".
- **R5-43 · The paid list rewrote QAS000014** as "8:01 PM · Rs 2,168". It was Rs 1,535 at 7:15 (slip 026).
- **R5-44 · "Count done — show the difference" closes the shift first.**
- **R5-45 · The approver can't see the cashier's reason or note** for the cash difference.
- **R5-46 · Negative money is written two ways:** "Rs -2,969" and "−Rs 2,969".
- **R5-47 · The request bell still showed 1 or 2** after every request was answered.
- **R5-53 · The day report leaks internal codes and has no number.**
  - Raw ID "Sales tax 16% cash 01M8RZAE8S0FJ3K8NMR967NBHR" and raw keys "regular_customer", "cold".
  - Filename "Day-report-na", and the screen says "Day report no. is printing" with no number.
- **R5-54 · Ready times disagree.**
  - Token slips say 7:19–7:46, but the receipts for Tokens 1–6 all say "Ready ~7:18".
  - Token 10's kitchen ticket says 7:43; its slip says 7:46.
- **R5-55 · No PRA line on any receipt.** The screen says "PRA invoice: Not needed".
- **R5-56 · The credit note has no refund-method line** (no "Cash"). The reprinted receipt after the return has no credit-note reference.

### NIT
- **R5-31** · A frozen counter still shows a disabled "Paid · print receipt".
- **R5-32** · "Pick the card's bank first" shows before the cashier does anything.
- **R5-33** · "2 people left · Rs 777" adds a card share and a cash share.
- **R5-34** · Esc doesn't leave the pay screen. The receipt panel says "USB thermal".

---

## 3. Slip check (66 files)

| What I checked | Result |
|---|---|
| Receipt totals, change, method and reference labels | Correct on every receipt |
| Mixed receipt QAS000018 | Lines add up ✓ |
| "PAID" on the held-round kitchen ticket (042) | ✓ |
| Customer phone on token slips | None ✓ |
| DUPLICATE #n on receipts | Correct ✓ |
| DUPLICATE #n on the credit note | ✗ (R5-50) |
| Credit note | ✗ (R5-2) |
| Check bills | Two printed by themselves ✗ (R5-14) |
| PRA line | ✗ (R5-55) |
| Ready times | ✗ (R5-54) |
| Day report | ✗ (R5-39, R5-49, R5-53) |
| Extra bills from tablet rounds after Paid | QAS000019 / QAS000031 (R5-1) |
| USB printer | 25 slips sent, 25 printed, 0 not printed ✓ |

## 4. Not run

**Why:** time ran out in one session, and some items need prep.

- **Round-4 items:**
  - R4-21: petty cash over the limit.
  - R4-23: hand-over list.
  - R4-22: return on a card bill.
  - R4-26: "2× Naan" on the customer display.
- **Part 2:**
  - Urdu at 1920×1080, and the phone and day close in Urdu.
  - Phone at a real phone size. The phone tab ran at desktop width, about 2133 px.
  - Advance rules.
  - Reopen → change → close (including Rs 0).
  - Customer display clearing on sign-out, and not showing a bill frozen elsewhere.
  - Changing the service-charge setting.
  - POSB scan as bill lookup.
  - Closing the tab mid-payment.
- **Part 3:** cash to safe during a take-over, and the 10× typo.
- **R4-9:** blocked by R5-39.

No GIFs were recorded. Screenshots are only in the browser session.
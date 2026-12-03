# 05 Cash desk — QA round 7 (hostile Chrome QA, rush + day 2, DR-0001 / DR-0002, 2 Dec 2026)

Tested build: module-02b-tk @ a41c3029 (05 v1.0.58). Result: 1 BLOCKER · 12 MAJOR · 13 MINOR · 2 NIT; 12 regressions.
Ledger: both drawers, DR-0001 and DR-0002 matched to the rupee. Part 4 (slips, restarts) not run yet.
Pattern: everything the golden day covers held (R6-1, R6-2, R6-3, footers, R5-39). Every regression is in a place the golden day does NOT drive through the UI (phone cards, customer display, sign-off enforcement, tablet "Ask for bill", day 2).
Fix lanes: **lane-05/qa7-money** (05 v1.0.59, 01d v1.3.19) and **lane-05/qa7-screens** (05 v1.0.60 on top, 02b v1.0.41).

## Lead rulings (binding) — SIMPLER rules where a feature keeps breaking
- **R7-1 (simplify):** a wallet Not received is always marked by a manager, so that manager IS the sign-off. No separate request is ever created. After the shift's close, it is recorded as an "After close" line on that shift and on the day report, naming the manager. The day close lists every open request, and any open request blocks the close.
- **R7-5 (simplify):** the cashier's Cash to safe is NEVER refused at request time, whatever the amount; it always goes to a manager ("Sent to a manager"). Only the approval checks against the drawer (the hub refuses there; the manager's card shows the drawer). The cashier gets no oracle.
- **R7-3 / R6-9:** a shift with ANY difference can't close until a reason is typed; then the manager sign-off. The manager card shows short / extra, the amount and the reason.
- **R7-4 / R6-15:** "Ask for bill" (tablet or desk) NEVER prints and never logs "Check bill printed". Only a Check bill tap prints. Fix the seed's log too.
- **R7-2 (simplify the customer display):** it shows ONE thing: the bill the counter is currently paying (its total in the picked method, the method, and the QR for wallets), else the idle welcome. No bill lines. On Paid: "Thank you · Rs X" for 5 s, then idle. On sign-out: idle. It reads the holder's live hold, never a cached bill.
- **R7-6:** keyboard shortcuts (/, *, -, S, digits for methods) NEVER fire while a text box has focus.
- **R7-8 (day 2):** a new day starts clean: card totals empty, no previous-day tokens in Ready / hand over (previous-day unpaid tokens appear only under "From yesterday"), no previous-day Running-late alerts or toasts.
- **R7-7 / R7-13 (02b):** a tablet's table panel shows only the CURRENT bill's orders. A refused-round notice is tied to its bill_id: when that bill is no longer the one it was refused on, or the notice was handled, it disappears; stale notices never block or queue ahead.
- **R7-10 / R7-21:** the done screen headline = the bill total (Rs 907, not the last part); returns show their credit note line.
- **R7-11 / R7-12 / R7-19 / R7-22:** phone cards carry every fact: "Replaces the Rs 500 discount" with % of the bill AFTER it; the payer and the method on remove-payment; In / Out on advance and petty; the Not received copy names the right place ("After close on Sana's shift").
- **R7-28:** a setting reaches the counters within a minute; the owner app says so after Save.

## Process (binding)
1. **Golden day 2, UI-driven.** Extend the golden day with QA7's steps, played through the UI (not the API) for:
   - every phone approval card (assert its text);
   - the customer display through a pay, a mixed and a sign-out;
   - shift close with ±difference;
   - tablet "Ask for bill";
   - the shortcut keys inside the code box;
   - the after-close Not received;
   - a full Day 2 (close day → start day → pay → close).
   It must fail on today's code first, then pass.
2. "Fixed" means the golden day replays it through the UI. Unit tests alone don't count.

---

I'll run Round 7 as written, starting with the device tabs (Counter 1 first) and then going through Part 1 in order.

Now checking Token 11 on the desk (should keep 10%), plus LEB 118 and the customer display.

Round 7 verdict: **not ready for a real counter.** I found 28 issues: 1 blocker, 12 major, 13 minor and 2 nits. 12 of them are things that were fixed in rounds 4–6 and broke again. The money itself matched my hand ledger to the rupee on both counters and in both day reports, DR-0001 and DR-0002. The failures are in the controls around the money: sign-offs, the customer screen, the blind count, check-bill printing and day-2 carry-over. The slip checks (Part 4) still need you to run the scripts; the ask is at the end.

## 1. Re-test table

| ID | Result | Note |
|---|---|---|
| R6-1 | PASS | T12 stayed Rs 3,240 and LEB 118 Rs 1,255 (5%). Token 12 and 13 kept 10% after going back to 5%. A setting change takes about a minute to reach the counters, so Token 11, created about 30 s after saving 10%, got 5% (R7-28). |
| R6-2 | PASS | T2 (Tablet 1) and T4+T5 (Tablet 2) were refused with Discard / Start a new bill; Start a new bill created the Rs 792 bills. See R7-13 for old refusals stuck on Tablet 1. |
| R6-3 | PASS | T9 split: Sana QAS000019 Rs 408, Ali QAS000020 Rs 408. T11 rest by Ali on card, Token 9 by Sana. "my shift" lists only mine. The count can differ from the rows (R7-18). |
| R6-4/5/25/26 | PASS | "Paid in full" on T9, T4+T5, T11 and Token 8. T2 by card shows card tax (Rs 662). Token 9 has no rounding line. "Already paid −Rs 500" shows. Tax lines carry amounts. "1 person left" works. The headline problem is R7-21. |
| R6-6/18 | **REGRESSION** | The Rs 548 credit is taken off once (Rs 3,812). The re-closed done screen is wrong (R7-10). The "Bill reopened" slip still needs the slip dump. |
| R6-7 | PASS | Split button and S key blocked, reason shown, C2 not frozen. |
| R6-8 | PASS* | The T12 void and T2 discount were listed. *It missed an open after-close sign-off (R7-1). |
| R6-9 | **REGRESSION** | +Rs 62 closed without asking a reason (R7-3). |
| R6-10 | **REGRESSION** | Sana's closed figures stayed the same and "Wallet not received" got its own line. The after-close sign-off is stuck where nobody can answer it (R7-1). |
| R6-11 | **REGRESSION** | The preview is right (Rs 11,693 / 11,936) but the phone card never says "Replaces…". Seen 2 of 2 times (R7-11). |
| R6-12 | **REGRESSION** | The dialog shows "Cash · Rs 1,000 · taken by Ali" and the request is on Sana's waiting list. The phone card has no payer. Seen 2 of 2 times (R7-12). |
| R6-13 | PASS* | No drawer figure, quick amounts are 5k/10k/20k, over-limit refused with no figure, manager card shows "drawer has Rs 28,722". *But the drawer can be probed (R7-5). |
| R6-14 | **REGRESSION** | The advance card names Bilal but has no In/Out (R7-19). |
| R6-15 | **REGRESSION** | "Ask for bill" logs "Check bill printed", including while C2 had T2 open (R7-4). |
| R6-16 | PASS | Kitchen screen clean before and after managers signed in. |
| R6-17 | PASS | The shift panel updates live; the count lags behind on part-paid bills. |
| R6-19–24 | **REGRESSION** | Strip/bell not exact (R7-14), layout shifts (R7-15), a toast covers the pay panel (R7-16). Esc leaves pay ✓, search Enter opens the best match ✓, "!" is refused ✓, but "-" in the code box switches the payment method (R7-6). Idle hold not run. |
| R6-27/28/29 | **REGRESSION** | The customer display never shows the bill (R7-2). "· offline" and the parking car name not run. |
| R6-30/31/34 | PASS / pending | Today so far shows "Petty cash in Rs 200". The activity log records prints but only updates on reload. Paise on receipts needs the slip dump. |
| R6-32/33 | PASS | Hub admin in its own tab kept Ali signed in. Card code LE44 survived a network cut. |
| Parked | Reproduced | "T4+T5 twice" (R7-23) and "Wallet customer" as a name (R7-24). |
| R4-1 | PASS | Frozen with "I'll take it" and no Paid button. |
| R4-2 | PASS | Drop over the drawer refused. |
| R4-3 | PASS | Own Rs 500 removed in one tap (wording in the trail not checked). |
| R4-4 | PASS (screen) | The held Paye on T14 went out on Paid. The "PAID" ticket needs the slip dump. |
| R4-5, R5-3 | PASS | Footers add up, except R7-10. |
| R4-6 | PASS | "Card · HBL" in full. |
| R5-1 | PASS | Round after Paid refused. |
| R5-2 | PASS | Credit note Rs 548 (= 450 × 1.05 × 1.16). |
| R5-5 | PARTIAL | C1 un-froze with "Ali paid this…". I didn't test the "I'll take it" take-over itself. |
| R5-6 | PASS | Split = one hold. |
| R5-8 | PASS | A waiting request blocks payment. |
| R5-14 | **REGRESSION** | Check bill prints on "Ask for bill" (R7-4). |
| R5-18 | PASS | "Token 7" format. |
| R5-25 | PASS | Kitchen screen has no manager cards. |
| R5-39 | PASS | Expected Rs 7,622 is cash only. |
| R5-41 | **REGRESSION** | "-" typed in the code box switches the method (R7-6). |
| R4-13, R5-49, R5-54 | Not verified | Need the slip dump. |

## 2. New findings

**BLOCKER**
- **R7-1 · After-close sign-off is stuck and the day closes anyway (REGRESSION of R6-10).**
  - Steps: close Sana's shift, then on Imran's phone mark Token 4 (Easypaisa Rs 1,080) Not received.
  - This creates a "Cash difference · from Imran" request with no amount or bill on it.
  - Imran doesn't see it. Nadia and Arsalan see a bell showing 1 but "You can answer 0". Ali gets "not your team".
  - The day-close checklist said "None waiting / All signed off" and DR-0001 closed. The request was still open on Day 2.
  - Seen from 4 accounts, every time.

**MAJOR**
- **R7-2 · Customer display shows the wrong money (REGRESSION).**
  - While Token 7 (Rs 1,535) was being paid, it still showed the previous bill: "Paid · Total Rs 1,255".
  - After the T14 re-close it showed "Paid · Total Rs 0".
  - It never shows the bill lines or ready time, and it didn't clear when Sana signed out.
  - Seen 3 times.
- **R7-3 · Cash difference closes without a reason (REGRESSION).** Rs 62 extra: "Yes, close shift" went straight through. The manager card shows only "Rs 62", with no reason and no short/extra.
- **R7-4 · "Ask for bill" prints a check bill (REGRESSION).** The activity log shows "Bill asked for · Check bill printed" for Family 1 at 11:01 and T2 at 11:32 (while C2 had T2 open). Seen 2 of 2 times. The seeded T2, T9, T4, T11, T12 and Family 2 entries show the same.
- **R7-5 · The blind count can be beaten (NEW-DEPTH).** In Cash to safe, with Rs 20,000 already pending, Rs 8,722 was accepted and Rs 8,723 refused. A cashier can find the drawer total (Rs 28,722) to the rupee.
- **R7-6 · "-" in the card code box switches the payment method (NEW-DEPTH).**
  - On T11 (Card · HBL), typing "AB-" in the approval code switched to QR / Easypaisa.
  - It wiped the code and hid the Person 1/2 rows.
  - "/" and "*" would do the same for Cash and Card.
  - Seen 2 of 2 times. GIF: R7-dash-in-card-code-switches-to-QR.gif.
- **R7-7 · Tablet adds a paid bill's items to the new bill (NEW-DEPTH).** The new T2 bill is Rs 792 on the desk, but the tablet panel shows "2 orders · Rs 4,280", including Round 1 from the already-paid QAS000017.
- **R7-8 · Day-1 data shows up on Day 2 (NEW-DEPTH).**
  - The Day 1 card slip totals (6,461 / 4,057) were already filled in and the check showed green: "All card totals entered", with Extra Rs 5,965 / 4,057.
  - The takeaway "Ready — hand over" list showed 9 Day-1 tokens.
  - Day-1 "Running late" items appeared ("from 2 Dec", plus a Token 10 toast), and the stuck request from R7-1 carried over.
- **R7-9 · Takeaway screen doesn't know the day started (NEW-DEPTH).** After Start day it kept saying "The day hasn't started" and only offered Start day; each tap just toasted "Day started". It took a page reload.
- **R7-10 · Wrong done screen after return → reopen → re-close (REGRESSION).** QAS000026 says "Paid · Rs 3,812" but "Paid by Cash Rs 4,360 · gave Rs 5,000 · change Rs 640". There is no credit note line, and the header chip says "Paid · Rs 0".
- **R7-11 · Replacement discount card is wrong (REGRESSION).** No "Replaces the Rs 500 discount". The list line says "Rs 1,000 off Rs 12,911 (9.4%)", which uses the pre-discount total.
- **R7-12 · Remove-payment card lacks payer and method (REGRESSION).** It shows bill, amount and note only.
- **R7-13 · Old refusals stuck on Tablet 1 (NEW-DEPTH).**
  - At sign-in: "Order · T2 · This bill was paid" while T2 was unpaid with Rs 4,421 due.
  - Then "T11 … paid" while T11 still had Rs 633 due.
  - "Start a new bill" on these did nothing, and they queued ahead of the real T2 refusal.
  - GIF of the Tablet 2 flow that worked: R7-refused-round-start-new-bill-T4T5.gif.

**MINOR**
- **R7-14 (REGRESSION):** Strip/bell not exact. The bell shows 1 with an empty list, and paid bills (LEB 118, LEA 4471, Token 8, Token 9) still appear as "Ready to serve".
- **R7-15 (REGRESSION):** Things move under the finger.
  - The offline banner shifts the pay panel about 15 px.
  - On Tablet 1 the table panel reflowed when the network came back, and my tap on Add items hit Call waiter.
- **R7-16 (REGRESSION):** The "Only letters and digits" toast covers the top of the pay panel, hiding the split rows.
- **R7-17 (NEW-DEPTH):** A discount with reason "Other" and no note fails with "Not paid — nothing was taken" (payment wording in a discount dialog).
- **R7-18 (NEW-DEPTH):** The "Paid · my shift" count doesn't match the rows: Ali showed 15 for 16 invoices, and at the start the desk said 13 while the phone said 14.
- **R7-19 (REGRESSION):** The advance card has no In/Out wording.
- **R7-20 (NEW-DEPTH):** The "Ask for bill" confirm is squeezed into the button, one letter per line, and pushes the panel down. Seen 2 of 2 times.
- **R7-21 (NEW-DEPTH):** On mixed bills the done-screen headline shows only the last part ("Paid · Rs 407" on a Rs 907 bill).
- **R7-22 (REGRESSION):** After the close, the Not received dialog says "becomes a shortage on Sana's shift", though her shift is closed.
- **R7-23 (parked, reproduced):** Owais on Tablet 2 → Dine in: "Needs you" lists T4+T5 twice and counts 4. It happens again after T4+T5 is paid.
- **R7-24 (parked, reproduced):** "Wallet customer" shows as the customer name for Tokens 4 and 6 in the takeaway Ready list.
- **R7-25 (NEW-DEPTH):** Card on the takeaway screen asks for "Last 4 digits / slip no. 0/60" instead of the 6-character code.
- **R7-26 (NEW-DEPTH):** New bills on T2 and T4+T5 show "open 38 min", the old bill's age.

**NIT**
- **R7-27:**
  - The activity log only updates on reload.
  - Raw names in the log: "PARKING LEC 2210 SEDAN", "×6 ×1".
  - "T4" instead of "T4 + T5" on the phone.
  - Menu names wrap mid-word on the C1 takeaway grid.
  - A POSB code in search gives no "not found".
- **R7-28:** The owner app's setting takes about 60 s to reach the counters (R6-1 note).

Screenshots were captured in the browser session but not exported as R7-n files. The two GIFs are in your Chrome downloads.

## 3. Ledger vs day reports

| Item | My ledger | App |
|---|---|---|
| C1 Sana expected | 5,000 + 11,791 seeded + 1,255 + 1,535 + 4,421 + 408 + 500 + 4,360 − 548 − 20,000 − 300 − 1,000 + 200 = **7,622** | Should be 7,622 ✓; counted 7,684, +62 |
| C2 Ali expected | **41,122** | 41,122 ✓ |
| Card · HBL / Meezan | 6,461 / 4,057 | ✓ / ✓ |
| DR-0001 | Sales 78,167 = cash 59,844 + card 10,518 + wallets 7,805 | ✓, diff +62 |
| DR-0002 | 792 cash + 496 card = 1,288; drawer 8,476 | ✓, diff 0, starts at DR-0002 ✓ |

## 4. Counts and what wasn't run

**Totals:** 1 blocker, 12 major, 13 minor, 2 nits; 12 regressions.

**Not run:**
- **All of Part 4 (needs you):** drawer limit, restarts, and the slip dump. Because of that, none of the slip checks are done: DUPLICATE, PAID tickets, credit notes, "Bill reopened", ready times, paise, banned words, and the DR printouts.
- **Ran out of time:**
  - 60 s idle hold.
  - "I'll take it" take-over, including cash to safe during a take-over.
  - Display "· offline" and the parking car name.
  - Return on a card bill.
  - Return twice and reopen twice.
  - Closing the tab mid-payment.
  - The 10× typo test.
  - Urdu money direction.
- **Paid on both counters at the same second:** only one shift was open by then.
- **Fixed sizes (1456 / 1920 / phone):** skipped as instructed.

## 5. Verdict
**Not ready**: sign-offs can be skipped or get stuck, the customer screen shows the wrong amount, and the drawer total can be found by trial.
Top 3 risks:
1. After-close sign-off is stuck while day close shows green (R7-1).
2. The customer display shows a stale or Rs 0 total while money is being taken (R7-2).
3. The blind count can be beaten (R7-5), and a cash difference closes without a reason (R7-3).

---
**Owner help, please (I'll wait for your reply):**
1. Run `qa-local/dump-slips.sh` and paste `slips-all.txt`. I'll check every slip against this ledger.
2. After that, run `qa-local/qa.sh drawerlimit 20000`, and tell me when it's done. I'll ask for `qa-local/qa.sh restart` at the right moments (mid-cash, mid-split, mid-return, mid-drop). At the end, run `qa-local/qa.sh drawerlimit 100000` to set it back.

Both days are closed now, so the restart tests may need a fresh scenario. Tell me if `qa.sh restart` doesn't reseed. I've left all the device tabs open for the next part.
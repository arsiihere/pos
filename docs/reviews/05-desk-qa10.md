# 05 Cash desk — QA round 10 (hostile Chrome QA, rush, DR-0001 + Day 2 + DR-0002, 5 Dec 2026)

Tested build: module-02b-tk @ 18e0038d (05 v1.0.63). Result: **0 BLOCKER** · 5 MAJOR · 8 MINOR · 5 NIT; 5 regressions.
Ledger: ~70 money figures checked across both days and both day reports — none wrong. All 140 slips checked; printer off / on: 8 late, 0 lost, 0 doubled.
Pattern: 3 of the 5 regressions are on the MANAGER PHONE (R10-3, R10-4, R10-5): the desk was fixed, the phone's own copy of the same card / list was not.
Fix lane: **lane-05/qa10-fix** (one lane) — 05 v1.0.65; 01d v1.3.26, 03c v1.0.22 if needed; 03b: take the next number free on origin at the time (the dine-in lanes may hold v1.0.24). Dine-in U3 is running in parallel (05 v1.0.64, 01d v1.3.25).

## Lead rulings (binding)
- **Phone = desk (R10-3, R10-4, R10-5):** a request card's text (cash difference: Short / Extra + amount + reason + note; return / reopen: the payment method by name) and the "Ready to serve" list come from ONE place used by the desk, the phone and the inbox. Delete the phone's own copies. Golden-day steps assert the PHONE's text, not only the desk's.
- **R10-1 (chip) + the desk's open-bills H6-9 rule:** "Check bill printed" (tablet chip, desk row, tile marks, open-bills query) only from a printer ACKNOWLEDGEMENT of that bill's check bill. A tap that doesn't print sets nothing; the counter shows "Not printed · Counter printer". The stamp is the print time.
- **R10-2 / R10-9 / R10-10:** every surface that shows a print state (kitchen screen card, counter toast, tablet, Pass) shows printed / "Not printed · <printer>" and updates LIVE when the state changes (printed late, reprinting done). A toast never just disappears without a final state.
- **R10-6 / R10-7 (Day 2):** a wallet payment still to verify from an earlier day is listed in the new day's checklist ("To verify · from <day>") and on that day's report until verified or marked Not received; the checklist is never green while one is open. Day-1 unpaid bills sit in a "From yesterday" group. The day report's "carried over" list = bills unpaid AT THAT day's close (DR-0002 must not list Token 8 / 9, paid on Day 2). No "Bills didn't load" after Start day.
- **R10-8:** unpaid bills DO block the day close until paid or carried (by design). The Close button must not look enabled first; it shows "N to fix" from the start.
- **R10-11:** a PAID ticket for a held round prints the READY BY of the moment it is fired, not the held round's old time.
- **R10-12:** a typed customer name is kept on the order record (full, for staff screens); slips keep printing the first name only.
- **R10-13:** check whether 03a raised "Running late" 20 min early for Tokens 11 / 12 (after a restart / printer off); fix if the engine.
- **R6-1 not run:** QA found no service-charge % setting. Tell me where it is (owner app / hub admin) or whether it's missing; don't build one.
- NITs: fix R10-15 … R10-18 (cashier sees no "Answer" on her own requests; "1 ticket"; closed-day rows open on the phone; By person keeps a removed payment and a short apart; difference stamped at count time).

## Process (binding)
ONE lane. Golden day first, UI-driven, extended with: the counter printer off at Check bill (no chip anywhere), the kitchen printer off (the KDS card says Not printed, then updates when printed), the PHONE cards for a cash difference and a card-bill return / reopen, the phone's Ready to serve, a Day 2 with a carried unverified wallet and a DR-0002 carried list. Fail first, then fix.

---

Both day reports and all Day 2 slips are now checked. Closing the extra device tabs I opened (all data lives on the hub) and wrapping up the task list.

# QA Round 10 report: go / no-go

**Verdict: Not ready for a real counter.** The money itself is exact. I checked about 70 money figures by hand across both days and both day reports, and found no rupee wrong. What isn't ready: the printing status misleads staff in two places, Day 2 loses track of an unverified wallet payment, and DR-0002 wrongly lists two paid bills as "carried over".

## 1. Re-test table

**Part 1 (round 9 fixes)**

| ID | Result | Note |
|---|---|---|
| R9-17 / R9-1 | **FAIL** | Every job printed once, late, after the printer came back: 8 jobs, none left unprinted, and T14's ticket says PAID. But the kitchen screen never says "Not printed" (R10-2), and the tablet says a check bill printed when it didn't (R10-1). |
| R9-2 | PASS | Token 7 after 2 returns and a reopen: 120 + 6 + tax 20.16, rounding −0.16 = Rs 146. No fake rounding line. |
| R9-3 | **FAIL, REGRESSION** | The Money trail and DR-0001 both show Extra +62 and Short −33 with reason and note. The phone's approval card doesn't (R10-3). |
| R9-4 / R9-5 | PASS | After the restart: ready status, the held order, request times and the rejection all survived. A new record's stamp (10:14) matched the header clock. Keeping a live payment hold through the restart: NOT RUN. |
| R9-6 | PASS | One "Close bill · already paid" button. Receipts QAS000020 and QAS000021 say "Already paid". |
| R9-7 | PASS | A tap during the countdown gives "Staying on this bill". |
| R9-8 | PASS | "Cash to safe · Rejected by Imran" in the bell, before and after the restart. |
| R9-9 | **FAIL** | The phone's return and reopen cards for card bill T3 don't name the card (R10-4). |
| R9-10 | PASS | The done screen reads "Paid · Rs 2,808 · Cash + Card · HBL". |
| R9-11 | **FAIL** | Passes: Money trail starts at 0, no day-1 alerts, card totals start empty. Fails: no "From yesterday" group, the carried wallet payment is missing, and "Bills didn't load" showed (R10-6). |
| R9-18 | PASS | The T4+T5 split shares service charge 61 + 60. All receipts are whole-rupee and recompute. DR-0001's service charge (3,094) equals the sum of the 31 receipts. |
| R9-19 | **FAIL, REGRESSION** | The tablet chip shows on unprinted check bills (R10-1). |
| NITs | PASS | "Note (required)" (and a note of only spaces is refused); the over-drawer warning shows before the PIN; DR shifts are named with times; DUPLICATE #1 is numbered. |

**Part 2 (regression sweep)**

| ID | Result | Note |
|---|---|---|
| R8-1, R8-2, R8-7, R8-15, R5-1, R5-6, R5-8, R6-2, R7-1, R7-4, R7-23 | PASS | R7-1: DR-0001 shows "After close Sana Easypaisa marked by Imran −1,080". |
| R8-6 | PASS | Running late doesn't block the day close (but unpaid orders do; see R10-8). |
| R8-11 | PASS | Hold release after 60 s idle works. After a network cut, "· offline" appears at about 7 s, then the hold releases. |
| R8-13 | **REGRESSION** | Correct on the counter; wrong on the manager phone (R10-5). |
| R6-1 | NOT RUN | I found no service-charge % setting in the Owner app or Hub admin. |

## 2. New findings

The screenshots were taken during the run. A few are saved on disk, but they aren't named R10-n and I haven't sent them to you; I can do that if you want them.

**BLOCKER: none.**

**MAJOR**

- **R10-1 (REGRESSION of R9-19). The tablet says "Check bill printed" when nothing printed.**
  - Where: Tablet 2 floor and Counter 1.
  - Steps: turn the counter printer off, then tap Check bill on Family 1, then on T11.
  - Expected: "Not printed · Counter printer", and no chip.
  - Actual: the green chip appears on both tables. The counter shows no status at all. The header stamp is the tap time (10:09), not the real print time (about 22:11).
  - Reproduced 2 out of 2.
- **R10-2 (NEW-DEPTH). The kitchen screen is silent on tickets that didn't print.**
  - Steps: turn the kitchen printer off, then send Token 11 and Token 12.
  - Actual: the lines do reach the screen, but neither card says "Not printed · Kitchen printer". Token 10 next to them still says "Printed", so the cook can't tell paper is missing.
  - Reproduced 2 out of 2.
- **R10-3 (REGRESSION of R9-3). The phone's cash-difference card hides the details.**
  - Actual: it shows only "Rs 62" or "−Rs 33". There's no Extra/Short label, no reason and no note, so the manager approves blind.
  - Reproduced 2 out of 2.
- **R10-6 (REGRESSION of R9-11). Day 2 carry-over.**
  - The carried Token 6 payment (Bank / Raast Rs 1,599, still unverified) is missing from the Day 2 checklist ("Wallet payments to verify" shows a green tick) and from DR-0002. Manager tools still counts it as 1 to verify.
  - The day-1 bills are mixed into the normal lists; there's no "From yesterday" group.
  - The phone showed "Bills didn't load" until a manual reload.
- **R10-7 (NEW-DEPTH). DR-0002 lists Token 8 and Token 9 as "carried over".** Both were paid on Day 2 (QAS000032 and QAS000033). The list looks copied from DR-0001. Seen once, since there was one Day 2.

**MINOR**

- **R10-4 (REGRESSION of R9-9).** The phone's return and reopen cards for a card bill don't name the card. Seen on two cards, both on T3.
- **R10-5 (REGRESSION of R8-13).** The manager phone's "Ready to serve" lists paid bills: LEA 4471, LEB 118, Tokens 1–7 and LEC 2210. The counter's list is correct. Reproduced 2 out of 2.
- **R10-8.** Unpaid orders block the day close until someone taps "Carry to tomorrow". The rule says only requests that need a manager's answer may block. The Close button is enabled at first, then flips to "1 to fix", and the page says "everything must be green". Reproduced 2 out of 2.
- **R10-9.** With the kitchen printer off, the counter's "Slip printing" toast disappears without a final status. Reproduced 2 out of 2.
- **R10-10.** Print status doesn't update on a view that's already open. Two cases: the tablet kept showing T14 as "Not printed" after it printed, and the kitchen kept "Reprinting… when the printer is back".
- **R10-11.** T14's PAID kitchen ticket says "READY BY 9:20 PM" but printed at 10:04 PM, a stale time from the held round.
- **R10-12.** A typed customer name ("Hamza Khan", "Bilqis Ahmed") is shown in full on the counter's toast and header, then dropped from the order record. The slips correctly use the first name only. Reproduced 2 out of 2.
- **R10-13.** Tokens 11 and 12 got escalated "Running late" alerts 2 minutes after sending, about 20 minutes before their promised times. Reproduced 2 out of 2.

**NIT**

- **R10-14.** Slip file names use "na" where the table or bill number should be. The DR files are named "…-Token-10-carried-over". This is in the kit's slip naming; you're aware.
- **R10-15.** A cashier's inbox shows "Answer" on her own requests, which then say "You can't approve this — not your team".
- **R10-16.** "Reprinting 1 tickets".
- **R10-17.** Closed-day rows don't open on the phone.
- **R10-18.** Money trail "By person" nets Ali's removed payment against his short (Rs 467). Cash differences are stamped at approval time, not count time.

## 3. Ledger vs DR-0001, DR-0002 and the slips

Every figure below matched my hand ledger exactly.

| | Ledger | DR / screen |
|---|---|---|
| **DR-0001** sales after returns | 67,874 (68,292 − credit notes 1,554) | 67,874 |
| Cash in / out / change | 32,988 / −1,554 / 911 | ✓ |
| Card · HBL / Card · Meezan | 7,278 / 21,356 | ✓, both typed and matched |
| Wallets | 7,806 | ✓; Not received −1,080 shown after close |
| Cash to safe | 14,901 (13,901 + 1,000) | ✓ |
| Shifts | Sana expected 20,900, counted 20,962 (+62); Ali expected 5,633, counted 5,600 (−33) | ✓ |
| Service charge | 3,094 (sum of 31 receipts) | ✓ |
| **DR-0002** sales after returns | 2,410 (950 + 1,764 − 304) | ✓; service charge 119; Zain 20,962 → 21,608, difference 0 |

- **Slips:** all 140 checked. Totals, change, "Card - HBL" and "Card - Meezan", credit notes QAC000001–6 each printed once, DUPLICATE, "Already paid", "PAID" tickets. Printed-late files match the switch-offs exactly: 8 late, 0 left unprinted.
- **Banned words:** none of X/Z, tender, variance, float or machine appear anywhere.

## 4. Counts and what wasn't run

- **Counts:** BLOCKER 0, MAJOR 5, MINOR 8, NIT 5.
- **Regressions:** 5 (R10-1, R10-3, R10-4, R10-5, R10-6).
- **Not run:**
  - **R6-1:** no service-charge setting found.
  - **Live payment hold through the restart:** holds end after 60 s, and the restart round trip took longer.
  - **S3, someone else's part payment:** split bills offer no "remove" path.
  - **Most of Part 3, cut for time as your brief allows:** two counters plus a tablet on one bill, a restart in the middle of a split, a 5-bill printer rush, return twice plus reopen twice, 10× typos, scanner junk and POSB codes. The Urdu money direction only got a light check (customer display: LTR, fine).
  - **The exact 1456 / 1920 sizes and the phone at 390×844:** skipped as instructed.
- **Seen once, not logged:** a manager approval took about 8 s to reach the counter, and "Hub offline" flashed for about 3 s at sign-in.

## 5. Top 3 risks

1. **Staff trust a print status that lies** (R10-1, R10-2). Waiters tell tables their bill is coming, and cooks miss tickets.
2. **Unverified wallet money drops out of Day 2** (R10-6). Rs 1,599 that nobody has checked could go unreconciled.
3. **Managers approve cash differences and returns without the facts** (R10-3, R10-4), and DR-0002 misreports carried bills (R10-7).

I closed the device tabs I opened; all the data is on the hub.
---

## Fix — lane `lane-05/qa10-fix` (05 v1.0.65, 03c v1.0.22, 01d v1.3.26; 03b rows KQ10-1/2 pending as 03b v1.0.25 after dine-in U1b's v1.0.24)

Golden day extended first (UI-driven, `apps/client/e2e/05-golden-day.spec.ts`); `GD_FAIL_FIRST=1` on the lane's base
(18e0038d) marks the 7 QA10 steps `test.fail` and all 7 fail there; the plain run (27 steps) passes on the lane.

| R10 | The one place | Golden-day step | Surfaces checked |
|---|---|---|---|
| R10-1 (+ H6-9) | hub `billing/check-printed.ts` `CHECK_PRINTED_AT` (the printer's ack) + `checkBillPrintHook`; desk `checkPrintState` | 19 | desk row, tablet tile chip, tile marks, open-bills, bill view, check-bill toast |
| R10-2 | hub `ws/print-catch-up.ts` (`not_printed_lines`, catch-up `not_printed`); client `print/register.ts` line tag | 20 | KDS card, Pass card |
| R10-3 | client `features/alerts/request-facts.tsx` (phone's own copies deleted) | 7, 11 | phone approval card, phone + counter inbox, answer sheet, Manager home, desk |
| R10-4 | the same + hub request-note `paid_by` on reopen | 12 (return, reopen) | as R10-3 |
| R10-5 | `StaffApp` `readyRule` → Inbox `toPay` | 15b (phone) | counter inbox, phone inbox |
| R10-6 | hub `desk-money.ts` (`from_business_date`, earlier day session), `open-bills.ts` (`from_earlier_day`); desk rail group; DayClose verify row | 10 → 11 | desk rail, phone day close, X, DR |
| R10-7 | hub `reports.ts` `carriedBills` (unpaid at that close, once) | 10 (DR-0001), 11 (DR-0002) | DR, X |
| R10-8 | `day-check.ts` (red from the start) | 10 | phone + desk day close |
| R10-9 | client `print/follow.ts` | 20 | slip toast, check-bill toast |
| R10-10 | `print_job` frame; `printed.ts`; table-view / desk refetch | 19, 20 | KDS, Pass, tablet, desk |
| R10-11 | hub `print/render/jobs.ts` | — (hub test) | kitchen ticket |
| R10-12 | hub `open-bills.ts`, `bills-today.ts` `customer_name` | — (hub test) | desk header, rail, Paid list |
| R10-13 | not changed — 03a `slipItem` raises on the kitchen target, not the promise; needs a 03a ruling / repro | — | — |
| R10-14 | kit (slip naming) | — | — |
| R10-15 – R10-18 | `answerableIds` / `print.reprinting_one` / `ClosedDays` `DayReport` / `MoneyTrail` per kind + `counted_at` | — (client / hub tests) | inbox; KDS, Pass; phone, desk; Money trail |
| R6-1 | exists: owner app → Billing → "Service charge" (switch + "Service charge rate (%)") | — | — |

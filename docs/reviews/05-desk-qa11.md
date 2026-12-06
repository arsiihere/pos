# 05 Cash desk — QA round 11 (hostile Chrome QA, rush, DR-0001 + Day 2 + DR-0002, 6 Dec 2026)

Tested build: module-02b-tk @ cbb32533 (05 v1.0.65). Result: **0 BLOCKER (2nd round in a row)** · 3 MAJOR · 7 MINOR · NITs; 5 regressions (all MINOR except R11-2).
Ledger: both days matched to the rupee; 125 slips checked; 7 printed late, each once, none lost.
Fix lane: **lane-05/qa11-fix** — 05 v1.0.68 (sysmap-desk holds v1.0.67, U4 may hold v1.0.66). R10-13 / R11-10 (running late ~20 min early) goes to the dine-in lead (03a).

## Lead rulings (binding)
- **R11-6:** the day report's "Brought forward" and "Carried forward" = the count and the money of the bills carried in / out (from the same carried list that is already right). Never 0 when bills were carried.
- **R11-1:** desk search on Enter opens ONLY an exact bill-number / token / table match; with no exact match it opens nothing (shows the results). Opening a bill from search never starts a hold by itself. The search text never vanishes on its own.
- **R11-2:** the counter's slip toast ends in a final state ("Printed" / "Not printed · <printer>"), the same print-state rule the KDS card uses (R10-2). No toast just disappears.
- **R11-9:** a check bill printed late for a bill that changed since the tap prints the CURRENT amount (or is marked "Old amount — print again") — the tablet chip and the desk both show it.
- **R11-7 / R10-11:** a PAID ticket's READY BY = the time it fired (check the held-round path).
- **R11-8 / R10-6:** no "Bills didn't load" between days; Try again clears it; "To verify · from <day / DR number>" labels the carried wallet (use the DR number when both days share a date).
- **R11-4 / R11-5:** the Money trail's after-close Not received row is labelled "After close" and keeps the note; the day report says "marked by Imran", never "asked Sana, approved Imran".
- **R11-3:** a tap ANYWHERE on the done screen stops the jump.
- NITs: fix all (no duplicate "Cold"; "Cash to safe" not "drop"; "Token 10" / "Parking · LEB 118" in the carried list; no stray "Reopened"; no "ordering" on a paid table; an offline tablet's Orders list shows the last known orders).

## Process
ONE lane, golden day first (UI-driven): carried bills → DR brought / carried forward; desk search Enter with an exact and a partial match; the kitchen printer off → counter toast final state; a late check bill after the bill changed. Fail first, then fix.

---

# QA Round 11: go / no-go report

**Verdict: Not ready, because the day reports show Rs 0 carried forward while Rs 26,798 of bills was carried, and typing a bill number in the desk search can open (and hold) the wrong bill.** The money itself was right everywhere: 0 BLOCKER, and every total matched my hand ledger on both days.

## 1. Re-test table

| id | result | note |
|---|---|---|
| R10-1 | PASS | With the counter printer off, nothing said "Check bill printed". After it came back, the chip read "Check bill printed 3:40 AM" (the print time; the request was at 3:36). |
| R10-2 / 9 / 10 | **FAIL** | Kitchen screen and tablet: "Not printed · Kitchen printer", then they switched to Printed on their own. The counter toast never showed a final state (see R11-2). The Pass card wasn't checked: I found no Pass view. |
| R10-3 | PASS | +62 and −33, each with "Don't know" + the note, on the phone card, the Money trail and DR-0001. |
| R10-4 | PASS | The return and reopen cards both say "Paid by Card · HBL". |
| R10-5 | PASS | The phone's "Ready to serve" dropped Token 7 and LEA 4471 once they were paid. |
| R10-6 | **REGRESSION** | "Bills didn't load" appeared before Day 2 started (2 of 2 times). Token 6 had no "from 6 Dec" label (both days are 6 Dec in this kit). "From yesterday · 9" was OK, and the checklist wasn't green. |
| R10-7 | PASS | DR-0002 carried over 7 bills. Tokens 8 and 9, paid on Day 2, are not listed. |
| R10-8 | PASS | "2 to fix" showed from the start, and "Carry to tomorrow" worked. |
| R10-11 | **REGRESSION** | T14's PAID ticket fired at 3:44 but says READY BY 3:49. |
| R10-12 | PASS | "Rashid Mehmood" in full on staff screens; "Rashid" on the slips. |
| R10-13 | **FAIL** | "Running late" fired about 20 min early (Token 11 at 3:38 with ready by 3:59; Token 12 at 3:39 with ready by 4:02). |
| R10-15 / 17 / 18 | PASS | No "Answer" on her own requests. The closed-day row opens on the phone. "By person" keeps the removed payment apart from the short. The difference is stamped at count time. |
| R10-16 | NOT RUN | |
| R9-17, R9-18 (61 + 60), R9-6, R9-8 | PASS | |
| R8-1, R8-2, R8-7, R8-11 (60 s) | PASS | The 10 s "offline" hold was NOT RUN. |
| R5-6, R5-8, R6-2, R7-4, "+ new items" | PASS | |
| R7-1 | PASS in DR-0001 / **REGRESSION** in the Money trail | See R11-4. |
| R7-23 | NOT RUN | T4 + T5 was paid before I checked "Needs you". |

## 2. New findings

| id | sev | type | where | what | how often |
|---|---|---|---|---|---|
| R11-6 | **MAJOR** | NEW-DEPTH | DR-0001 / DR-0002 on the phone | "Brought forward 0" and "Carried forward 0", while 9 bills (Rs 26,798) and then 7 bills (Rs 23,899) were carried. | 2/2 |
| R11-1 | **MAJOR** | NEW-DEPTH | Counter desk search | Typing `QAS000002` and pressing Enter opened Token 3 (QAS000009) the first time; the second time the text disappeared and Enter opened and **held** T11. | 2/2 |
| R11-2 | **MAJOR** | REGRESSION (R10-2) | Counter takeaway toast | With the kitchen printer off, the toast says "Slip printing", then disappears within 6 s and never says "Not printed". | 2/2 (Token 11, Token 12) |
| R11-8 | MINOR | REGRESSION (R10-6) | Phone · Manager tools | "Bills didn't load" between days; Try again doesn't clear it. No "To verify · from <day>" label. | 2/2 |
| R11-9 | MINOR | NEW-DEPTH | Late-printed check bill | Family 1's check bill printed at 3:40 showing Rs 4,471; the bill had been Rs 6,480 since 3:37. The desk warns, but the tablet chip just says "Check bill printed". | 1/1 |
| R11-7 | MINOR | REGRESSION (R10-11) | Kitchen PAID ticket | READY BY 3:49 instead of 3:44, the time it fired. | 1/1 |
| R11-10 | MINOR | REGRESSION (R10-13) | Inbox | "Running late" fires about 20 min early. | 2/2 |
| R11-4 | MINOR | REGRESSION (R7-1) | Money trail | The after-close "Not received" row has no "After close" label and dropped the typed note. | 1/1 |
| R11-5 | MINOR | NEW-DEPTH | DR-0001 on the phone | "Wallet not received … asked Sana, approved Imran"; Imran marked it himself. | 1/1 |
| R11-3 | MINOR | NEW-DEPTH | Counter, after a card payment | Tapping the bill area doesn't stop the jump to the next bill. Tapping the right panel does. | 2/2 |
| NITs | NIT | NEW-DEPTH | — | "Cold" appears twice on the phone's return card. "drop" label in Money trail "By person". "#10" and "PARKING LEB 118" in the carried list. A stray "Reopened" tag on T11, and "Bilal ordering" on T11 after it was paid. An offline tablet shows an empty Orders list. | — |

I reproduced each finding twice where the scenario allowed it; the 1/1 items above had only one occurrence. I didn't save screenshots for the findings, and none are named R11-n. Only one was saved: the R11-1 wrong-bill screen.

## 3. Ledger vs reports and slips

**Day 1 (DR-0001), all matching:**
- Sales Rs 53,285, 22 bills.
- Cash Rs 26,989 (in Rs 27,154 − back Rs 165).
- Card · HBL Rs 5,458 · Card · Meezan Rs 6,935.
- Easypaisa Rs 8,412 · JazzCash Rs 3,892 · Bank Rs 1,599.
- Cash to safe 2 · Rs 7,524. The Rs 50,000 drop was blocked and showed "Rejected by Imran".
- Nadia expected Rs 5,633 / counted Rs 5,695. Sana expected Rs 23,832 / counted Rs 23,799.
- The receipts' service-charge lines add up to Rs 2,387, the same as the report.

**Day 2 (DR-0002), all matching:**
- Sales Rs 2,627: Token 8 Rs 1,949 cash + Token 9 Rs 860 Card · HBL − Rs 182 credit note (QAC000003 = 1,949 − 1,767).
- Expected Rs 6,767 = counted Rs 6,767.
- Service charge 80 + 39 = 119.

**Slips (125):**
- Every total and change line checks out, as do "Card - HBL", the credit notes, "Already paid" and DUPLICATE #1.
- 7 slips printed late, each exactly once, matching the printer switches. None was lost or doubled.
- "Ask for bill" printed nothing.

## 4. Counts and what wasn't run

- **Severity:** BLOCKER 0 · MAJOR 3 · MINOR 7 · NIT 1 group.
- **Regressions:** 5 (R11-2, 4, 7, 8, 10).
- **Not run:**
  - Most of Part 3 (two counters + a tablet on one bill at once, a restart in the middle of a split / return / drop, "printer off all" for a 5-bill rush, return twice + reopen twice, scanner and POSB junk). It was cut first, as the brief allows.
  - The 10 s offline hold with "I'll take it" (R8-11).
  - R7-23, R10-16, and the Pass card.

## 5. Top 3 risks

1. **Carried-forward money is invisible in both day reports** (R11-6).
2. **The desk search can open and hold the wrong bill** (R11-1).
3. **Printing status misleads cashiers** (R11-2 toast, R11-9 out-of-date check bill).

The four device tabs (Counter 2, Tablet 1, Imran's phone, Kitchen screen) are still open and signed in, ready for the next round.

---

## Fix lane `lane-05/qa11-fix` (05 v1.0.68, 03c v1.0.23)

Golden day first (UI-driven, `GD_FAIL_FIRST=1` marks each QA11 step `test.fail` — run on the base it shows each failing; the plain run is the gate).

| QA11 id | Result | Golden-day step | Tests |
|---|---|---|---|
| R11-6 | fixed — Brought / Carried forward = count + money of the carried bills (same list) | 10 (DR-0001 "Carried forward (2 bills)"), 11 (DR-0002 "Brought forward (2 bills)" / "Carried forward (1 bill)") | `report.test.ts`, `docs.test.ts`, `ReportsScreen.test.tsx`, `reports.int.test.ts` |
| R11-1 | fixed — Enter opens only an exact bill no. / token / table / plate; the jump keeps the search text; a key stops a pending jump | 15e | `model-qa6.test.ts`, `desk-flows.test.tsx` |
| QA7-2 flake (lead, with R11-1) | fixed in the product — in a rush the rail never listed "not asked" bills (a pay-later token whose food is not ready), so the row found by the search vanished once the search was cleared; with the search empty every open bill is on the rail | — (05-qa7-screens QA7-2) | `desk-screen.test.tsx` "clear search → full list" |
| R11-2 | fixed — "Token N · Not printed · Kitchen printer", then "Token N · Printed" (03c PQ11-1) | 20 | `print/follow.test.ts` |
| R11-9 | fixed — "Old amount — print again" on the desk and the tablet tile; printing again clears it | 19 | golden day |
| R11-7 | fixed — PAID ticket READY BY = fire time (03c PQ11-2) | — (hub render) | `render.int.test.ts` "PQ11-2" |
| R11-8 | fixed — no "Bills didn't load" between days; "To verify · from DR-0001" when both days share a date | 11 | `parts-qa11.test.ts`, `docs.test.ts` |
| R11-4 | fixed — "After close · <reason> · <note>" | 7 (note typed), 10 (trail) | `manager-live.test.ts`, `audit/queries.int.test.ts` |
| R11-5 | fixed — "Wallet not received (N) marked by Imran" | 10 | `docs.test.ts`, `ReportsScreen.test.tsx` |
| R11-3 | fixed — a tap on the bill area stops the jump (and a typed key) | 15e | golden day |
| NIT "Cold" twice | fixed | — | `manager-live.test.ts` (`withoutReason`) |
| NIT "drop" | fixed | — | `manager-qa3.test.tsx` |
| NIT "#10" / "PARKING LEB 118" | fixed | 10 | `docs.test.ts`, `ReportsScreen.test.tsx` |
| NIT "Bilal ordering" on paid T11 | fixed (no lock line on a paid / NEEDS_CLEANING tile) | — | `FloorTile.test.tsx` |
| NIT offline Orders empty | fixed (last known list, "Updated <time>") | — | `open-orders.test.tsx` |
| NIT stray "Reopened" on T11 | not reproduced — the tag is set only by a real reopen (`reopen_count` grows only in the BillReopened fold); needs the kit's T11 history | — | — |
| R11-10 / R10-13 | dine-in lane (03a v1.2.17, module a469254c) | — | — |


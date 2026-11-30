# 05-DESK hostile Chrome QA, round 3 (2026-11-30)

Pasted verbatim by the cash-desk lead. Owner tasks pending: hub stop/start, slips dump.

## POS cash desk — QA round 3 report (hostile)

Run: Mon 30 Nov 2026, 10:09–10:51 PM, scenario `rush`. Devices: Counter 1 (Sana), Counter 2 (Ali → Nadia → Ali → Zain), Imran phone, Tablet 1 (Bilal), Counter 1 customer display.
Day was closed at the end (report no. Z-0001). **Still needed from the owner:** hub stop/start (R2-21 + Part 3 hard tests), and the `dump-slips.sh` output for Part 4.

---

### 1. Re-test table

| ID | Result | Note |
|---|---|---|
| F1 | PASS | Picker shows both machines before Paid; T2 paid QA1234 Rs 3,812 |
| F2 | PASS | T9 704, T2 3,812, Family 2 11,130→11,135, LEA 1,082 — whole rupees |
| F3 | PASS | Enter → "No, fix the amount" focused; Esc closes (also in Urdu) |
| F4 | PASS | Exact → no round-the-change tip (empty "Give:" label left behind) |
| F5 | PASS | Toasts never over Paid — but see R3-20 (they cover other things) |
| F6 | PASS | Names wrap; but "More" button clipped at 1456 px (R3-37) |
| F7 | PASS | Rail shows 3,812 on card |
| F8 | PASS | Token 7 cash 2,000 → cash line +1,462 exactly; double-tap + Enter×3 = one payment |
| F9 | PASS | "Shift since 10:12 PM · Counter 2 drawer" |
| F10 | **REGRESSION** | My shift "Card Rs 23,491" = card 13,973 + wallets 9,518 (R3-9); Today so far doesn't mark unverified wallets |
| F11 | PASS | Method lines sum to Total (41,094; 44,457) |
| F12 | PASS | Today so far updates by itself |
| F13 | NOT RUN | Reload-while-on-machine not done |
| F14 | PASS | "Paid · my shift" label; shows 0 after close (old shift's bills not reachable there) |
| F15 | PASS | SC on → print check bill → Remove → "manager approves on own phone". See R3-34 for the other path |
| F16 | PASS | Second Remove tap → no duplicate request |
| F17 | **REGRESSION** | Void T12 trail row: asked by Sana · **Imran phone** (asked from Counter 1). Discount row OK |
| F18 | PASS (trail) | Labels in Money trail; Activity log still shows `regular_customer` (R3-38) |
| F19 | NOT VERIFIED | |
| F20 | PASS | 4.7 %; text "Rs 500 off Rs 12,296" quotes the cash total (nit) |
| F21 | PASS | Tablet Rs 2,660 "void waiting · still on bill"; desk 3,086 |
| F22 | PASS | Void approved → 1,810 / change 3,190 live; phone added Paye → 2,564 / change 2,436 live |
| F23 | PASS | Own requests listed with Take back |
| F24 | **REGRESSION** | Two "Running late" with no table; "T12 Running late 10:29" after T12 paid 10:27 |
| F25 | PASS | |
| F26 | PASS | Same app refused; see R3-22 cross-app |
| F27 | PASS | Token 8 Not received: sales 40,330→38,650, back in To pay |
| F28 | PASS | Confirm + reason |
| F29 | PASS | "Paid · Rs 1,082 · JazzCash" |
| F30 | PASS | Imran never sees his own advance; "Sent to Arsalan, Nadia" |
| F31 | PASS | "Advance · Imran · Rs 2,000" |
| F32 | **REGRESSION** | "Request approved" toast never names the approver (3/3) |
| F33 | **REGRESSION** | Two rows: "Not received #8" + "Reopen #8 — Payment not received"; Today so far "Bills reopened · 1 · Rs 1,680" |
| F34 | PASS | Family 2: 5,000 cash then 6,609 card, closed |
| F35 | PASS | Junk stays in search ("phone ending 9999") |
| F36 | PASS | Withdrawn shown, Approve/Reject disabled |
| F37 | PASS | Day sales −174 exactly; but paid-list row wrong (R3-12) |
| F38 | PASS | Reopened T13 appears on Counter 2 live |
| F39 | **REGRESSION (display)** | Server blocks correctly, but day-close page showed "All counted" while Sana had a shift open (stale) |
| F40 | PASS | Rows name Counter 1 / Counter 2 machine |
| F41 | PASS | 4 open bills fit (12 not tried) |
| F42 | PASS | "Not needed" on bill, day close, Today so far |
| F43 | **REGRESSION** | T13 row "4× Soft drink Rs 600 · 1 returned", footer 4,106 vs header 3,932; Family 2 footer 11,609 vs 6,571 |
| F44 | PASS | "1 × Mutton Karahi — Full · Cold" |
| F45 | **REGRESSION** | "Day report no. **Z-0001**"; Short wording OK ("Short −Rs 476") |
| F46 | PASS | Count again resets rows |
| F47 | PASS | "Last counted Rs 6,380" suggested |
| F48 | PASS | 5 = 5 |
| F49 | **REGRESSION (nit)** | Phone "Open my shift" 153×44 px; toast text 10–12 px; badges 13 px |
| F50 | **REGRESSION (minor)** | Urdu: "More" clipped at left; "تقسیم" label misaligned with S key |
| F51 | PASS | |
| F52 | PASS | Split parts listed |
| F53 | PASS | 13069.5 → "Whole rupees only — no paisa" |
| R2-1 | PASS | Blocked both ways, banner names counter + time; Paid disabled |
| R2-2 | PASS | "Credit note issued · give back Rs 5,038"; cash moved only on record |
| R2-3 | PASS | Release frees the machine — but see R3-1 |
| R2-4 | PASS | "12/" stays in search |
| R2-5 | PASS | Normalised within an app; cross-app accepted (R3-22) |
| R2-6 | PASS | Bills 21→20, average 1,933 |
| R2-7 | PASS | One amount Rs 5,038 everywhere; cash 2,170 + card 2,868 with reference |
| R2-8 | PARTIAL | Routed to Nadia, cap enforced; reminder not observed; trail row has no recipient |
| R2-9 | PASS (sign-out) | QR cleared on sign-out; other triggers not all run |
| R2-10 | PASS | 64,150 / 28,070 → confirm required |
| R2-11 | PASS (screen) | "Not needed" everywhere on screen; slip pending |
| R2-12 | PASS | Tag on both counters with card price (reload variant not run) |
| R2-13 | **REGRESSION** | Void row names the approver's device |
| R2-14 | PASS | |
| R2-15 | **REGRESSION** | "Left: 7,302 cash or 6,609 card" OK, but footer during part-pay doesn't add up (one tax, wrong totals) |
| R2-16 | PASS | Card amount on customer display |
| R2-17 | **REGRESSION** | Average bill stale after returns (2,393 shown; 47,453 ÷ 22 = 2,157) 3/3 |
| R2-18 | PARTIAL | Nadia refused "Ali's shift is open on this drawer"; Zain-on-C1 not run |
| R2-19 | PASS | |
| R2-20 | **REGRESSION** | First "Service charge off" row has no reason ("Customer asked" picked) |
| R2-21 | NOT RUN | Needs owner to stop hub |
| R2-22 | UNCLEAR | Both counters say "Receipt printing on USB thermal" |
| R2-23 | PASS | |
| R2-24 | **REGRESSION** | "T12 Running late" after T12 paid |
| R2-25 | PASS | Log text ≥ 14 px |
| R2-26 | PASS | |
| R2-27 | PASS (prompt) | Old-code scan not run |
| R2-28 | PASS | |
| R2-29 | PARTIAL | 1456 Urdu: More clipped; 1920 not run |
| R2-30 | PASS | |
| R2-31 | PASS | |
| R2-32 | PASS | |
| R2-33 | PASS | |
| R2-34 | NOT CONFIRMED | Held 2× Raita on T14 from phone; desk showed nothing and Paid closed T14 with no prompt |
| R2-35 | NOT RUN | Slips pending |
| R2-36 | PASS (screen) | #1 → #2; slip pending |
| R2-37 | PENDING | Slips — and see R3-7 |
| R2-38 | PENDING | Slips |

---

### 2. New findings

| ID | Sev | Device / screen | Steps | Expected vs actual | Repro |
|---|---|---|---|---|---|
| R3-1 | **BLOCKER** | C2 + phone + C1 | C2 puts T7 on Counter 2 machine → phone Manager tools → Card machines → **Release** (one tap, no confirm) → C1 takes T7 cash 7,000 (paid 6,415) → C2 types code ZZ9999 → Paid | C2 should be told "released / paid elsewhere" and blocked. Actual: C2 still shows "On the card machine 0:00", To pay Rs 0; Paid accepted → "Card charge of Rs 5,807 recorded on a bill that was already paid". Customer charged **6,415 cash + 5,807 card**. Repeat: LEB 118 1,195 cash + 1,082 card | 2/2 |
| R3-2 | MAJOR | C1 Family 2 part pay | Take 5,000 cash first → "Undo · 1:59 left" → Undo | Undo within 2 min. Actual: POST /commands/remove-payment → 400, banner "Not paid — nothing was taken · Check the fields and try again" | 4/4 |
| R3-3 | MAJOR | C1 T4 + T5 | Split → Equal 3 (935/935/937) → "Split into 3" / Enter; also 2 | Bill splits. Actual: nothing, no request sent. T11 (single table) splits fine | 4/4 |
| R3-4 | MAJOR | C1 Petty cash | Cash out 5,000 (Supplies) → again 5,000 (Rickshaw) | 2nd should need a manager (limit 5,000). Actual: both taken at once → Rs 10,000 out, no approval; petty cash not in Money trail | 2/2 |
| R3-5 | MAJOR | C2 stale bill | C2 opens T2 cash, Exact (customer gave 4,211); C1 pays T2 by card | C2 should refresh/close the bill. Actual: C2 "To pay Rs 0 · Give change **Rs 4,211**" in green, Paid enabled (server refuses with "Sana paid this at 10:14 PM") — cashier can hand back 4,211 first. T7 same pattern | 2/2 |
| R3-6 | MAJOR | C1 T9 card | T7 already on Counter 2 machine → C1 T9 Card → pick Counter 2 machine → Paid AB1234 | Busy machine refused. Actual: accepted silently; lock list said "Counter 1 machine · T9"; settlement counts T9 on Counter 2. C1 then remembers Counter 2 machine as default (Family 2) | 1/1 |
| R3-7 | MAJOR (pending slips) | C1 returns | Record give-back for Family 2 / T13 / T2 | Credit note prints. Actual: POST /commands/print-bill-document → **404** after every record-return-refund | 3/3 |
| R3-8 | MAJOR | Phone Close the day | Leave the T7 and LEB 118 "card charged on a paid bill: refund" requests open → close the day | Outstanding customer refunds block or appear on the checklist. Actual: not listed; day closed with Rs 6,889 un-refunded | 1/1 |
| R3-9 | MAJOR | C1 My shift | Open My shift | "Card" = card only (13,973). Actual: "Card Rs 23,491" (card + wallets 9,518) | 2/2 |
| R3-10 | MAJOR | Phone day close | Type exact machine totals (13069 / 10439), Tab | Row goes green. Actual: stays red "1 to fix"; only Enter inside each box saves. No button, no hint | 2/2 |
| R3-11 | MINOR | Phone day close | Close the day | No banned words. Actual: "Day report no. Z-0001" (also in Closed days) | 1/1 |
| R3-12 | MAJOR | C1 Paid list | T13 return 174 → reopen → Rs 0 → Paid | Row Rs 3,932. Actual: "T13 · Reopened · Rs 3,758" (return subtracted twice); day sales correct | 1/1 |
| R3-13 | MINOR | C1 Bills · my shift | Part-pay, split persons, returns | Counts bills. Actual: counts parts and credit notes (21→22→23→25…); list header "PAID TODAY 22" vs tab 25 | many |
| R3-14 | MINOR | Phone day close | Close shifts, reopen a shift | Page live. Actual: "2 still open" after both closed; "All counted" while Sana open (server still refused) | 2/2 |
| R3-15 | MINOR | C1 cash desk | Sign in; banner "No one can approve…" and toast disappear | No layout jump. Actual: rail jumps ~58 px; tap meant for T2 opened T7 | 1/1 |
| R3-16 | MINOR | Phone + C1 | Urgent/escalated toasts | Never cover data. Actual: cover To verify rows, day-close checklist, C1 stats tiles and Take back | many |
| R3-17 | MINOR | C1 search | Type "token 7" | Finds Token 7. Actual: 0 found ("7" works) | 1/1 |
| R3-18 | MINOR | C1 wallet | Token 9 JazzCash `tx-10007` while Token 4 Easypaisa `TX10007` exists | Your call: accepted (dedupe per app only) | 1/1 |
| R3-19 | MINOR | C1 paid wallet bill | Open paid Token 8 | Shows reference and "to verify". Actual: neither | 1/1 |
| R3-20 | MINOR | Phone requests | Look at the cards | Each names bill + type. Actual: void row without table; "— · Card charged on a paid bill · Zain"; "PARKING LEB 118" card has no type; Cash difference card has no reason / counted / expected | many |
| R3-21 | MINOR | Phone Money trail | After advance | Row names recipient. Actual: "Advances — Rs 2,000"; "By person" sums on+off+on as Rs 1,590 | 1/1 |
| R3-22 | MINOR | C1 pay screen | Phone adds Paye while C1 shows change | Notice that the bill changed. Actual: 1,810 silently becomes 2,564 | 1/1 |
| R3-23 | MINOR | C1 | Paid T12; paid split part on T11 | No banner. Actual: "The total changed after the check bill was printed · Print the new check bill" on a paid bill and after a split part | 2/2 |
| R3-24 | MINOR | Phone close shift | Close someone's shift | Whole rupees. Actual: "Rs 29,777.00" | 1/1 |
| R3-25 | MINOR | Phone Closed days | After close | Closed by Imran; header closed. Actual: "Closed by —"; header still "Day 30 Nov · open" | 1/1 |
| R3-26 | MINOR | Customer display | T7 on C2 machine (5,807), C1 picks cash | One amount. Actual: C1's display shows Rs 6,415 | 1/1 |
| R3-27 | MINOR | C1 Family 2 | SC toast "Remove" after printing the check bill | Starts removal. Actual: toast just closes | 1/1 |
| R3-28 | MINOR | C1 1456 px | Any bill | All action buttons visible. Actual: "More" clipped (en and ur) | 2/2 |
| R3-29 | MINOR | Activity log | Read | Labels. Actual: `regular_customer`, tokens as "#6", payment rows without method | 1/1 |
| R3-30 | MINOR | C1 | Esc on done screen / after paid T13 | Stays put. Actual: Esc doesn't stop "Next bill" auto-open; paid T13 shown as payable "Rs 0" pay panel | 2/2 |
| R3-31 | NIT | Phone | Manager phone header | No cashier banner. Actual: "No shift open — cash can't be taken / Open my shift" | always |
| R3-32 | NIT | Phone inbox | Open | 7× "No one can approve requests right now" | 1/1 |
| R3-33 | NIT | Customer display | Dine-in card bill / idle | "Ready by" with no time; idle screen says "see your token slip" | 2/2 |
| R3-34 | NIT | C1 Family 2 | SC added after an earlier check bill, removed before reprint | Applied without approval but trail flags "⚑ after bill printed" | 1/1 |
| R3-35 | NIT | Phone | Reload Imran phone | Signs the manager out | 1/1 |
| R3-36 | NIT | C1 shift close | Diff 0 | Screen still says "A manager signs off this difference" | 2/2 |
| R3-37 | NIT | C1 return dialog | Return again on T2 / mixed Family 2 | Header stale "Card Rs 3,812"; mixed shows "Paid by cash · give back cash" before picking | 2/2 |

Screenshots for R3-1 and R3-5 are saved in the session; no GIF recorded.

---

### 3. Counts and coverage

- New findings: **BLOCKER 1 · MAJOR 10 · MINOR 19 · NIT 7**. Regressions: F10, F17, F24, F32, F33, F39 (display), F43, F45, F49, F50, R2-13, R2-15, R2-17, R2-20, R2-24.
- MUST RUN passed clean: 3 (reopen, with R3-12 caveat), 4 (returns), 7 (blind close / wrong count / handover), 9 (junk), 10 (sign-out mid-payment), 11 (waiter adds while paying).
- MUST RUN with failures: 1 (T11 split cash/card/wallet OK; merged T4+T5 split dead, R3-3), 2 (undo broken, R3-2), 5 (limit bypass, R3-4), 8 (day closed, but R3-8, R3-10, R3-11), 12 (release → double charge, R3-1).
- MUST RUN not possible: 6 — no cash-drop feature exists (Open drawer = no-sale; Petty cash = out/in/advance).
- Not run: hub stop/start (needs owner), F13, R2-21, R2-35, offline control page, 1920×1080 Urdu, POSB codes for real check bills (format unknown), Part 4 slips (needs owner).

### 4. Verdict

**Not ready, because a manager's one-tap "Release" can make the system record a second card charge on a bill already paid in cash (customer double-charged, 2/2), and several money flows (undo, split on merged tables, card settlement save) break or mislead.**

Top 3 risks:
1. Double charge via Release + stale counter screens (R3-1, R3-5, R3-6).
2. Cash control gaps: petty limit bypass by splitting, no undo, no cash drop, refunds not on day close (R3-4, R3-2, R3-8).
3. Numbers that disagree across screens: shift "Card" includes wallets, paid-list amounts after return, footers, stale average (R3-9, R3-12, R2-15, R2-17).
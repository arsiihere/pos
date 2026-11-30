# Round-3 findings (R3-1 – R3-37 + the 15 regressions) — re-test list for QA round 4

From `docs/reviews/05-desk-qa3.md` (hostile Chrome QA round 3, fixed in 05 v1.0.50). Run `qa.sh rush` first. One line
each: **what to do** → **what you should see**. `qa.sh prompt` pastes this table into the round-4 prompt.

| ID | Sev | What to do | Expected |
|---|---|---|---|
| R3-1 | BLOCKER | C2: T7 on Counter 2 machine → phone Manager tools → Card machines → Release → C1 pays T7 cash → C2 types a code → Paid | Release asks to confirm with a reason. C2's card screen closes at once: "Released by Imran at …. Don't charge this card." C2's Paid is refused; nothing is recorded; no second charge. |
| R3-2 | MAJOR | C1 Family 2: take 5,000 cash → Undo within 2 min | The 5,000 payment is removed; the bill is back to its full due. |
| R3-3 | MAJOR | C1 T4 + T5: Split → Equal 3 → Split into 3 (also 2, also Enter) | The bill splits into 3 parts (935 / 935 / 937). |
| R3-4 | MAJOR | C1 Petty cash: out 5,000 (Supplies) → again 5,000 (Rickshaw) | The second asks a manager (the shift's total over the limit). Both entries are rows in the Money trail. |
| R3-5 | MAJOR | C2 opens T2 cash, Exact; C1 pays T2 by card | C2's pay panel closes by itself: "Sana paid this at …". No Paid, no Give change for it. |
| R3-6 | MAJOR | T7 on Counter 2 machine → C1 T9 Card → try the Counter 2 machine | The picker shows "Busy · T7 · Counter 2" and can't pick it. C1's default machine stays its own. |
| R3-7 | MAJOR | Record a give-back (Family 2, T13, T2) | A credit note prints each time; no error. |
| R3-8 | MAJOR | Leave a "card charged on a paid bill" refund open → Close the day | Close the day is blocked: the checklist lists the refund with Refund / Mark refunded. |
| R3-9 | MAJOR | C1 My shift; Today so far | "Card" = card only (no wallets). Wallets are their own line; unverified wallets marked "to verify". |
| R3-10 | MAJOR | Phone day close: type each machine total, Tab | Saves on Tab / leaving the box; a Save button exists; the row turns green as soon as it matches. |
| R3-11 | MINOR | Close the day; Closed days | "Day report no. 1" / "DR-0001". No "Z" or "X" anywhere. |
| R3-12 | MAJOR | C1 T13: return 1 item → reopen → pay Rs 0 → Paid list | The row shows the same total as the bill (return subtracted once). |
| R3-13 | MINOR | Part-pay, split, returns → Bills · my shift | Counts bills, not parts or credit notes; the Paid list header and tab agree. |
| R3-14 | MINOR | Phone day close open; close / reopen shifts on the counters | The page updates by itself; never "All counted" while a shift is open. |
| R3-15 | MINOR | Sign in on C1; wait for the banner / toast to go | The rail doesn't jump. |
| R3-16 | MINOR | Let urgent toasts arrive on the phone and C1 | They never cover rows, the checklist, the stats tiles or Take back. |
| R3-17 | MINOR | C1 search "token 7" | Finds Token 7. |
| R3-18 | MINOR | Token 9 JazzCash tx-10007 while Token 4 Easypaisa TX10007 exists | Accepted (the duplicate check is per app — lead ruling). |
| R3-19 | MINOR | Open a paid wallet bill (Token 8) | It shows its reference and "to verify". |
| R3-20 | MINOR | Phone requests | Every card names the bill, the type and the recipient; the cash-difference card shows reason, counted, expected. |
| R3-21 | MINOR | Phone Money trail after an advance; By person | The advance row names who got it; By person sums right. |
| R3-22 | MINOR | C1 shows change on a bill; the phone adds an item | Banner "The bill changed: Rs … → Rs …"; amounts refresh. |
| R3-23 | MINOR | Pay T12; pay a split part on T11 | No "total changed after the check bill" banner on a paid bill or after a split part. |
| R3-24 | MINOR | Phone: close someone's shift | Whole rupees (no ".00"). |
| R3-25 | MINOR | Phone Closed days after the close | "Closed by Imran"; the header no longer says the day is open. |
| R3-26 | MINOR | T7 on C2's machine; C1 picks cash on T7 | C1's customer display shows C1's own amount (cash), one amount. |
| R3-27 | MINOR | Family 2: service-charge toast → Remove (after the check bill) | The removal starts (it asks a manager). |
| R3-28 | MINOR | C1 at ~1,456 px, en and ur, any bill | Every bill button visible ("More" not clipped). |
| R3-29 | MINOR | Activity log | Labels (never `regular_customer`), "Token 6" (not "#6"), payment rows show the method. |
| R3-30 | MINOR | C1 Esc on the done screen; open a paid T13 | Esc stops the next-bill auto-open; a paid bill never shows a pay panel. |
| R3-31 | NIT | Manager phone header | No "No shift open — cash can't be taken" banner. |
| R3-32 | NIT | Phone inbox | "No one can approve requests right now" at most once. |
| R3-33 | NIT | Customer display: dine-in card bill; idle | "Ready by" only with a time; no token text on dine-in or idle. |
| R3-34 | NIT | Family 2: SC added after an earlier check bill, removed before the reprint | Flagged "after bill printed" (lead ruling: the flag is about paper, not approval). |
| R3-35 | NIT | Reload Imran's phone | Still signed in (within the session rules). |
| R3-36 | NIT | C1 shift close with difference 0 | No "A manager signs off this difference". |
| R3-37 | NIT | Return again on T2; return on mixed Family 2 | The dialog header is fresh; mixed shows its cash / card split before picking. |
| F10 | REGRESSION | = R3-9 | Card only; wallets their own line; unverified marked. |
| F17 / R2-13 | REGRESSION | Void T12 asked on Counter 1, approved on Imran phone → Money trail | The row names Counter 1 (the device it was asked from). |
| F24 / R2-24 | REGRESSION | Pay T12; wait past its ready time | No "Running late" for a paid bill; every running-late alert names its table. |
| F32 | REGRESSION | Get a request approved | The "Request approved" toast names who approved it. |
| F33 | REGRESSION | Token 8 Not received → Money trail; Today so far | One trail row; "Bills reopened" doesn't count it. |
| F39 | REGRESSION | = R3-14 | The day-close page is live. |
| F43 | REGRESSION | = R3-12; also Family 2 part pay | Row, footer and head show the same total. |
| F45 | REGRESSION | = R3-11 | "Day report no. 1". |
| F49 | REGRESSION | Phone | Buttons ≥ 56 px tall; toast text and badges ≥ 14 px. |
| F50 | REGRESSION | = R3-28 (Urdu) | "More" not clipped; the Split label lines up with its S key. |
| R2-15 | REGRESSION | Family 2 part pay: 5,000 cash then card | The footer adds up: each method's own tax line. |
| R2-17 | REGRESSION | Returns, then Today so far | The average bill = sales ÷ bills after returns. |
| R2-20 | REGRESSION | Remove service charge with "Customer asked" | The first "Service charge off" row shows "Customer asked". |
| R2-34 | REGRESSION | Phone holds 2× Raita on T14 → C1 Paid | Paid asks: Send now / Void them / Pack them. |
| Cash drop | MUST RUN 6 | C1 dock → "Cash to safe" (also in My shift) | Always there; opens the cash-to-safe sheet; a manager confirms. |

# Round-3 findings (R3-1 – R3-37 + the 15 regressions) — re-test list for QA round 4

From `docs/reviews/05-desk-qa3.md` (hostile Chrome QA round 3), fixed or superseded by 05 v1.0.50 ("DESK simplify + QA
round 3", owner 2026-11-30). Run `qa.sh setup` once (new card methods and service charge), then `qa.sh rush` (or
`qa.sh lowlimit` for cash to safe). One line each: **what to do** → **what you should see**. `qa.sh prompt` pastes this
table into the round-4 prompt.

**What changed (simplify, S1 – S9):** no card machines — "Card · HBL" and "Card · Meezan" are payment methods (Card → code
→ Paid); one bill, one counter — a bill being paid on one counter is frozen on the others ("I'll take it"); no 2-minute
undo (the counter paying removes its own part payment with one tap while the bill is open); no round-the-change tip;
Not received keeps the bill closed and books a shortage on the shift; Paid on a dine-in bill sends any unsent items to
the kitchen ("PAID" on the ticket); the service charge is one branch setting (ON: every bill, 5 %) — only a manager can
take it off one bill; returns give the money back in cash; no "total changed" banner on scanning.

| ID | Sev | What to do | Expected |
|---|---|---|---|
| R3-1 | BLOCKER — superseded by S1 + S2 | C2 opens T7 and taps Card; C1 opens T7 | C1 sees T7 frozen: "Counter 2 (Ali) is taking payment · 0:12" + "I'll take it". Take over → confirm ("…If they already charged a card on the machine, ask them first.") → C2 freezes at once: "Taken over by Sana at …. Don't take money for this bill." C2's Paid is refused. No card machines, no Release. |
| R3-2 | MAJOR — superseded by S3 | C1 Family 2: take 5,000 cash → Remove it | One tap removes your own part payment while the bill is open (no 2-minute timer); a trail row. Someone else's payment → a manager request. |
| R3-3 | MAJOR | C1 T4 + T5 (cash Rs 2,948): Split → Equal 3 → Split into 3 (also 2, also Enter) | The bill splits into 3 parts that add up exactly to the bill (the last part takes the odd rupee). |
| R3-4 | MAJOR | C1 Petty cash: out 5,000 (Supplies) → again 5,000 (Rickshaw) | The second asks a manager (the shift's total over the limit). Both entries are rows in the Money trail. |
| R3-5 | MAJOR | C2 opens T2 cash (Exact); C1 tries T2 | T2 is frozen on C1 while C2 pays. If C1 takes over and pays, C2's panel closes: "Sana paid this at …. If you charged a card, void it on the machine now." |
| R3-6 | MAJOR — superseded by S1 | Pay T9 by card | No machine picker: pick "Card · HBL" or "Card · Meezan", type the code, Paid. |
| R3-7 | MAJOR | Record a give-back (Family 2, T13, T2) | A credit note prints each time; no error. |
| R3-8 | MAJOR — superseded by S1 | Close the day | No "card charged on a paid bill" refunds exist any more; the card check asks one total per card method. |
| R3-9 | MAJOR | C1 My shift; Today so far | "Card" = card methods only (no wallets). Wallets are their own line; unverified wallets marked "to verify". |
| R3-10 | MAJOR — superseded by S1 | Phone day close: type each CARD METHOD's total, Tab | Saves on Tab / leaving the box; a Save button; the row turns green when it matches; a difference needs a reason; close is blocked until each is typed. |
| R3-11 | MINOR | Close the day; Closed days | "Day report no. 1" / "DR-0001". No "Z" or "X" anywhere. |
| R3-12 | MAJOR | C1 T13: return 1 item → reopen → pay Rs 0 → Paid list | The row shows the same total as the bill (return subtracted once). |
| R3-13 | MINOR | Part-pay, split, returns → Bills · my shift | Counts bills, not parts or credit notes; the Paid list header and tab agree. |
| R3-14 | MINOR | Phone day close open; close / reopen shifts on the counters | The page updates by itself; never "All counted" while a shift is open. |
| R3-15 | MINOR — v1.0.51 QE-1 | Sign in on C1; let a request / alert arrive and go | The rail never jumps: the strip at the top of the rail is always there (fixed height, empty or not). |
| R3-16 | MINOR — v1.0.51 QE-1 | Let urgent requests arrive on C1 and on the phone | C1: nothing floats over rows, the bill or the pay column; a one-line strip at the top of the rail says "2 requests · Open" (red when urgent); Open shows the cards in a sheet, answerable there. Phone / Manager tools keep their stack, never covering rows, the checklist, stats tiles or Take back. |
| R3-17 | MINOR | C1 search "token 7" | Finds Token 7. |
| R3-18 | MINOR | Token 9 JazzCash tx-10007 while Token 4 Easypaisa TX10007 exists | Accepted (the duplicate check is per app — kept). |
| R3-19 | MINOR | Open a paid wallet bill still to verify (Token 4, Easypaisa TX10007) | It shows its reference and "to verify". |
| R3-20 | MINOR | Phone requests | Every card names the bill, the type and the recipient; the cash-difference card shows counted and expected. |
| R3-21 | MINOR | Phone Money trail after an advance; By person | The advance row names who got it; By person sums right. |
| R3-22 | MINOR — superseded by S2 | C1 shows change on a bill; the phone adds an item | Banner "The bill changed: Rs … → Rs …"; amounts refresh. |
| R3-23 | MINOR | Pay T12; pay a split part on T11 | No "Print the new check bill" prompt on a paid bill or after a split part. |
| R3-24 | MINOR | Phone: close someone's shift | Whole rupees (no ".00"). |
| R3-25 | MINOR | Phone Closed days after the close | "Closed by Imran"; the header no longer says the day is open. |
| R3-26 | MINOR — superseded by S2 | T7 frozen on C1 (C2 paying) | C1's customer display doesn't show T7; it follows the counter that holds the bill. |
| R3-27 | MINOR — superseded by S7 | Try to take the service charge off a bill on the counter | The cashier can't; it's a manager request (reason, approved on the manager's phone), one bill only, a trail row. |
| R3-28 | MINOR | C1 at ~1,456 px, en and ur, any bill | Every bill button visible ("More" not clipped). |
| R3-29 | MINOR | Activity log | Labels (never `regular_customer`), "Token 6" (not "#6"), payment rows show the method. |
| R3-30 | MINOR — superseded by S2 | C1 Esc on the done screen; open a paid T13 | Esc stops the next-bill auto-open; a paid bill never shows a pay panel. |
| R3-31 | NIT | Manager phone header | No "No shift open — cash can't be taken" banner. |
| R3-32 | NIT | Phone inbox | "No one can approve requests right now" at most once. |
| R3-33 | NIT | Customer display: dine-in card bill; idle | "Ready by" only with a time; no token text on dine-in or idle. |
| R3-34 | NIT — superseded by S7 | Change the branch's service charge setting | Only bills opened after the change follow it; open bills keep theirs; no "after bill printed" flags. |
| R3-35 | NIT | Reload Imran's phone | Still signed in (within the session rules: same tab). |
| R3-36 | NIT | C1 shift close with difference 0 | No "A manager signs off this difference". |
| R3-37 | NIT — superseded by S8 | Return an item on mixed Family 2, then on T2 again | One amount everywhere; the money goes back in cash; the dialog is fresh each time. |
| F10 | REGRESSION | = R3-9 | Card methods only; wallets their own line; unverified marked. |
| F17 / R2-13 | REGRESSION | Void T12 asked on Counter 1, approved on Imran phone → Money trail | The row names Counter 1 (the device it was asked from). |
| F24 / R2-24 | REGRESSION | Pay T12; wait past its ready time | No "Running late" for a paid bill; every running-late alert names its table. |
| F32 | REGRESSION | Get a request approved | The "Request approved" toast names who approved it. |
| F33 | superseded by S5 | Token 4 Not received → Money trail; Today so far; shift close | One trail row; the bill stays paid; Bills paid / average unchanged; the shift close shows "Wallet not received Rs 1,080" in its difference. |
| F39 | REGRESSION | = R3-14 | The day-close page is live. |
| F43 | REGRESSION | = R3-12; also Family 2 part pay | Row, footer and head show the same total. |
| F45 | REGRESSION | = R3-11 | "Day report no. 1". |
| F49 | REGRESSION | Phone | Buttons ≥ 56 px tall; toast text and badges ≥ 14 px. |
| F50 | REGRESSION | = R3-28 (Urdu) | "More" not clipped; the Split label lines up with its S key. |
| R2-15 | REGRESSION | Family 2 part pay: 5,000 cash then card | The footer adds up: each method's own tax line. |
| R2-17 | REGRESSION | Returns, then Today so far | The average bill = sales ÷ bills after returns. |
| R2-20 | superseded by S7 | Ask a manager to take the service charge off a bill | The trail row names who asked, who approved and the amount. |
| R2-34 | superseded by S6 | Dine-in bill with items not yet sent → Paid | No question: Paid sends them to the kitchen; their ticket says "PAID". |
| Cash drop | MUST RUN 6 | C1 dock → "Cash to safe" (also in My shift); `qa.sh lowlimit` reaches the drawer limit fast | Always there; opens the cash-to-safe sheet; a manager confirms. |
| Two counters | S2 | C1 and C2 open the same bill; one taps Cash | The other sees it frozen with "I'll take it"; the hold ends on Paid, leaving the panel, sign-out, or 60 s idle. |

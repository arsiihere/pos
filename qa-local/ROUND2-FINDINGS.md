# Round-2 findings (R2-1 – R2-38) — re-test list for QA round 3

From `docs/reviews/05-desk-qa2.md` (hostile Chrome QA round 2 + the attack-28 slips addendum), fixed in 05 v1.0.48
(QB-1 – QB-19) and v1.0.49 (QC-1 – QC-5). Run `qa.sh rush` first. One line each: **what to do** → **what you should see**.
Amounts are the `rush` scenario's.

**Rules, not bugs:** money stays left-to-right in Urdu · unsent kitchen items only ask on dine-in / parking (a paid-first
takeaway is never blocked) · "Send now" exists only as a choice on Paid (no separate "Send to kitchen" button).

| ID | Sev | What to do | Expected |
|---|---|---|---|
| R2-1 | BLOCKER | Counter 2: T7 → Card → Counter 2 machine (don't finish). Counter 1: open T7 → Cash → Exact → Paid | Counter 1 is blocked: "This bill is on Counter 2's card machine since {time}"; Paid refused (409 CARD_ON_MACHINE). Same with T2 the other way round. |
| R2-2 | BLOCKER | Family 2 (cash + card) → Return 1 Mutton Karahi → Imran approves → give-back screen | Says "Credit note issued · give back Rs {credit}" with the action; never "Not paid — nothing was taken". Enter / Esc work. Today so far's cash line moves when the refund is recorded, not before. |
| R2-3 | BLOCKER | After a card lock (R2-1), close / cancel the bill, or Manager tools → Card machines → Release | The machine frees, the picker comes back on that counter; card works again. |
| R2-4 | MAJOR | Click search, type `12`, then `/` | Search finds T12; "/" is text in the box. Neither becomes Customer gave or picks Cash. |
| R2-5 | MAJOR | Pay Token 7 by wallet with `TX10007`, then Token 8 with `tx-10007`, then LEA 4471 with `tx 10007` | The 2nd and 3rd are refused as duplicates (references compared upper-case, without dashes / spaces). |
| R2-6 | MAJOR | To verify: mark Token 8 then Token 7 Not received | Bills paid drops by 2, the average and "Bills · my shift" drop too. |
| R2-7 | MAJOR | Same return as R2-2 | One amount before asking, on Imran's card and on the give-back (Rs 4,808 for 1 Mutton Karahi Full on Family 2); refunded by the original methods (cash part cash, card part card, reference asked for the card part). |
| R2-8 | MAJOR | Sana asks a Rs 2,000 advance for Imran; wait for the reminder | Counter says it was sent to Nadia (not Imran). Nadia's first and reminder card both say "Advance · Imran · Rs 2,000". Today so far shows it under petty / advances once approved. |
| R2-9 | MAJOR | Put T4 + T5 on the JazzCash QR, then sign Sana out (also: change method, close the bill, wait 2 min) | The customer display clears each time; a QR never stays up without a cashier. |
| R2-10 | MAJOR | T4 + T5 (Rs 2,807): type 28070 as customer gave | "Is that right?" confirm (change > Rs 5,000); Paid needs the confirm. |
| R2-11 | MAJOR | Pay any bill; compare footer, receipt panel, Today so far, the slip | One PRA status everywhere ("Not needed" here); never "connected · invoice prints" when not required or offline. The slip has no PRA line when not required. |
| R2-12 | MAJOR | Put T2 on Counter 1's card machine, reload Counter 1, look at Counter 2 | The "On card machine" tag stays on both counters' To pay rows, with the card price. |
| R2-13 | MAJOR | Family 2 discount asked on Counter 1; add service charge on T12 twice; pay a bill → Money trail / Activity log | Discount row says Counter 1 (the asking device); one row per service-charge tap; payment rows name the bill. |
| R2-14 | MAJOR | Not received on Token 8 | The bill goes back under Waiting to pay and is counted in To pay. |
| R2-15 | MINOR | Family 2 part-paid (Rs 5,000 cash) → bill footer and pay panel | "Left: Rs {x} cash or Rs {y} card" per method, labelled; the tax label follows the method used; a mixed bill shows both taxes. Never a bare sum. |
| R2-16 | MINOR | Pick Cash, then Card, on T2 | The customer display shows the amount for cash and card too (not only QR). |
| R2-17 | MINOR | Today so far | Average bill in whole rupees. |
| R2-18 | MINOR | Zain on Counter 1 (Sana's drawer) → open shift | Refused before the open-shift panel, naming Sana. |
| R2-19 | MINOR | Sana → "Paid · my shift" | Only Sana's shift's bills (none of Ali's). |
| R2-20 | MINOR | Service charge on after the check bill, then off | Trail rows "Service charge on" / "Service charge off"; the removal reason is what Sana picked (no default "Other"). |
| R2-21 | MINOR | Owner stops the hub; look at Counter 2 | Paid disabled with a message; no "PRA connected" while offline. |
| R2-22 | MINOR | Pay a bill on Counter 2 | The receipt line names Counter 2's own printer. |
| R2-23 | MINOR | T7 → Part cash, part card → type digits | Digits go into the cash-part amount; the card remainder shows live. |
| R2-24 | MINOR | Phone / tablet after paying T2, T7, T9 | No "Running late" alerts for paid bills. |
| R2-25 | MINOR | Activity log | Text ≥ 14 px. |
| R2-26 | MINOR | Petty cash → tap anywhere in the amount box | The field focuses. |
| R2-27 | MINOR | T12: print check bill → Imran approves the void | The desk prompts "Print the new check bill"; scanning the old code shows "Total changed since the check bill: Rs {old} → Rs {new}". |
| R2-28 | NIT | Header and day close | The drawer name shows ("Shift since … · Counter 1 drawer"). |
| R2-29 | NIT | Urdu at 1456 × 816 and 1920 × 1080 | The title doesn't run under "Customer screen"; the last rail row is fully above the stats. Money stays LTR (rule). |
| R2-30 | NIT | Approvals on the phone | No doubled identifier ("T12 · T12"); "waiting 3 min" with a number. |
| R2-31 | NIT | Tablet 1 / Tablet 2 roster; sign in Bilal | Only Bilal and Owais are listed; no "No shift open — cash can't be taken" for an order taker. |
| R2-32 | NIT | JazzCash QR on the customer display | Has the "Open … and scan" line, like Easypaisa. |
| R2-33 | NIT | Cash with a round-the-change tip | The Customer gave box keeps its size. |
| R2-34 | MAJOR | Dine-in / parking bill with items not yet sent to the kitchen → Paid | Desk shows "6 × Naan not sent to the kitchen yet"; Paid asks Send now / Void them (manager) / Pack them. Send now fires them and closes; Pack closes and the ticket says "PAID · PACK" (one trail row). A paid-first takeaway is never blocked. |
| R2-35 | MINOR | Pay a takeaway token; compare receipt and token slip | "Ready ~" time is never in the past; receipt and slip show the same time. |
| R2-36 | MINOR | Reprint a receipt once (e.g. T1) | Screen "Print again (DUPLICATE #1)" and the slip both say #1; the next is #2. |
| R2-37 | NIT | Return → credit note slip | Its lines sum exactly to its total (the rounding line takes the paisa). |
| R2-38 | NIT | Wallet receipt; Karahi kitchen ticket | The wallet reference is labelled "Reference"; "CHICKEN KARAHI - FULL" stays on one line (wraps at a word, no dangling "-"). |

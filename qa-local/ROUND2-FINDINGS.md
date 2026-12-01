# Round-2 findings (R2-1 – R2-38) — re-test list for QA round 4

From `docs/reviews/05-desk-qa2.md` (hostile Chrome QA round 2 + the attack-28 slips addendum), fixed in 05 v1.0.48
(QB-1 – QB-19) and v1.0.49 (QC-1 – QC-5). Run `qa.sh rush` first. One line each: **what to do** → **what you should see**.
Amounts are the `rush` scenario's.

**Rules, not bugs:** money stays left-to-right in Urdu · Paid on a dine-in / parking bill sends unsent items itself (S6; a
paid-first takeaway is never blocked) · no "Send to kitchen" button on the desk.

**Superseded rows** (05 v1.0.50 simplify, S1 – S9; v1.0.51 QE-1) say which rule now applies and what to expect under it. Amounts are today's `rush` (service charge ON, 5 %, on every bill).

| ID | Sev | What to do | Expected |
|---|---|---|---|
| R2-1 | BLOCKER — superseded by S1 + S2 | Counter 2 (Ali): T7 → Card (don't finish). Counter 1 (Sana): open T7 | Counter 1 sees T7 frozen: "Counter 2 (Ali) is taking payment · 0:xx" + "I'll take it" (no pay panel, no keypad). Take over → confirm → Counter 2's panel closes live. No card machine, no CARD_ON_MACHINE. |
| R2-2 | BLOCKER — superseded by S8 | Family 2 (part cash + part card) → Return 1 Mutton Karahi → Imran approves → give-back screen | "Credit note issued · give back Rs {credit} in cash" (always cash, from the drawer); never "Not paid — nothing was taken". Enter / Esc work. Today so far's cash line moves when the give-back is recorded, not before; a credit note prints. |
| R2-3 | BLOCKER — superseded by S2 | Counter 2 starts paying T7, then cancels / leaves the pay panel / signs out / waits 60 s | The hold ends each time; Counter 1 can pay T7 without "I'll take it". There is no Release button and no Card machines card. |
| R2-4 | MAJOR | Click search, type `12`, then `/` | Search finds T12; "/" is text in the box. Neither becomes Customer gave or picks Cash. |
| R2-5 | MAJOR | Pay Token 7 by Easypaisa with `tx-10007`, then Token 8 by Easypaisa with `TX 10007` (Token 4 already has Easypaisa TX10007); then LEA 4471 by JazzCash with `TX10007` | Both Easypaisa ones are refused as duplicates (upper-case, without dashes / spaces). The JazzCash one is accepted: the check is per app (R3-18). |
| R2-6 | MAJOR — superseded by S5 | To verify: mark Token 5 then Token 4 Not received | Bills paid, the average and "Bills · my shift" do NOT change; the shift gets a shortage of Rs 3,031 (1,951 + 1,080) shown as "Wallet not received" on the shift close. |
| R2-7 | MAJOR — superseded by S8 | Same return as R2-2 | One amount (the hub's return preview) before asking, on Imran's card, on the give-back and in the Paid list; the money goes back as cash only (no per-method refund, no card reference asked). |
| R2-8 | MAJOR | Sana asks a Rs 2,000 advance for Imran; wait for the reminder | Counter says it was sent to Nadia (not Imran). Nadia's first and reminder card both say "Advance · Imran · Rs 2,000". Today so far shows it under petty / advances once approved. |
| R2-9 | MAJOR | Put T4 + T5 on the JazzCash QR, then sign Sana out (also: change method, close the bill, wait 2 min) | The customer display clears each time; a QR never stays up without a cashier. |
| R2-10 | MAJOR | T4 + T5 (cash Rs 2,948): type 29480 as customer gave | "Is that right?" confirm (change > Rs 5,000); Paid needs the confirm. |
| R2-11 | MAJOR | Pay any bill; compare footer, receipt panel, Today so far, the slip | One PRA status everywhere ("Not needed" here); never "connected · invoice prints" when not required or offline. The slip has no PRA line when not required. |
| R2-12 | MAJOR — superseded by S2 | Counter 1 starts paying T2 (taps Cash); reload Counter 2 and open T2 | T2 is frozen on Counter 2 with "Counter 1 (Sana) is taking payment" + "I'll take it"; it stays frozen after the reload. No "On card machine" tag (S1). |
| R2-13 | MAJOR | Family 2 discount asked on Counter 1; a manager-approved service-charge removal on T12; pay a bill → Money trail / Activity log | Discount row says Counter 1 (the asking device); one row for the service-charge removal (who asked, who approved, amount — S7); payment rows name the bill. |
| R2-14 | MAJOR — superseded by S5 | Not received on Token 4 | The bill stays closed — it does NOT go back to Waiting to pay or To pay; the shortage lands on the shift. |
| R2-15 | MINOR | Family 2 part-paid (Rs 5,000 cash) → bill footer and pay panel | "Left: Rs {x} cash or Rs {y} card" per method, labelled; the tax label follows the method used; a mixed bill shows both taxes. Never a bare sum. |
| R2-16 | MINOR | Pick Cash, then Card, on T2 | The customer display shows the amount for cash and card too (not only QR). |
| R2-17 | MINOR | Today so far | Average bill in whole rupees. |
| R2-18 | MINOR | Zain on Counter 1 (Sana's drawer) → open shift | Refused before the open-shift panel, naming Sana. |
| R2-19 | MINOR | Sana → "Paid · my shift" | Only Sana's shift's bills (none of Ali's). |
| R2-20 | MINOR — superseded by S7 | Ask a manager to take the service charge off one bill (reason picked), approve on Imran's phone | The cashier has no add / remove button; one trail row naming who asked, who approved, the amount and the reason Sana picked. |
| R2-21 | MINOR | Owner stops the hub; look at Counter 2 | Paid disabled with a message; no "PRA connected" while offline. |
| R2-22 | MINOR | Pay a bill on Counter 2 | The receipt line names Counter 2's own printer. |
| R2-23 | MINOR | T7 → Part cash, part card → type digits | Digits go into the cash-part amount; the card remainder shows live. |
| R2-24 | MINOR | Phone / tablet after paying T2, T7, T9 | No "Running late" alerts for paid bills. |
| R2-25 | MINOR | Activity log | Text ≥ 14 px. |
| R2-26 | MINOR | Petty cash → tap anywhere in the amount box | The field focuses. |
| R2-27 | MINOR — superseded by S9 | T12: print check bill → Imran approves the void | The desk shows "Print the new check bill" until reprinted. Scanning the old code shows no "total changed" banner (removed). Never the prompt on a paid bill or after a split part (R3-23). |
| R2-28 | NIT | Header and day close | The drawer name shows ("Shift since … · Counter 1 drawer"). |
| R2-29 | NIT | Urdu at 1456 × 816 and 1920 × 1080 | The title doesn't run under "Customer screen"; the last rail row is fully above the stats. Money stays LTR (rule). |
| R2-30 | NIT | Approvals on the phone | No doubled identifier ("T12 · T12"); "waiting 3 min" with a number. |
| R2-31 | NIT | Tablet 1 / Tablet 2 roster; sign in Bilal | Only Bilal and Owais are listed; no "No shift open — cash can't be taken" for an order taker. |
| R2-32 | NIT | JazzCash QR on the customer display | Has the "Open … and scan" line, like Easypaisa. |
| R2-33 | NIT — superseded by S4 | Cash on any bill | No round-the-change tip at all; the Customer gave box keeps its size. |
| R2-34 | MAJOR — superseded by S6 | Dine-in / parking bill with items not yet sent to the kitchen → Paid | No question (no Send now / Void / Pack): Paid sends every unsent line to the kitchen at once and the ticket says "PAID". A paid-first takeaway is unchanged. |
| R2-35 | MINOR | Pay a takeaway token; compare receipt and token slip | "Ready ~" time is never in the past; receipt and slip show the same time. |
| R2-36 | MINOR | Reprint a receipt once (e.g. T1) | Screen "Print again (DUPLICATE #1)" and the slip both say #1; the next is #2. |
| R2-37 | NIT | Return → credit note slip | Its lines sum exactly to its total (the rounding line takes the paisa). |
| R2-38 | NIT | Wallet receipt; Karahi kitchen ticket | The wallet reference is labelled "Reference"; "CHICKEN KARAHI - FULL" stays on one line (wraps at a word, no dangling "-"). |

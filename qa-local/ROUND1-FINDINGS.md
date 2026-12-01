# Round-1 findings (F1 – F53) — re-test list for QA round 3

From `docs/reviews/05-desk-qa1.md` (hostile Chrome QA round 1, fixed in 05 v1.0.47). Run `qa.sh rush` first. One line
each: **what to do** → **what you should see**. Amounts are the `rush` scenario's.

**Superseded rows** (05 v1.0.50 simplify, S1 – S9; v1.0.51 QE-1) say which rule now applies and what to expect under it. Amounts are today's `rush` (service charge ON, 5 %, on every bill).

| ID | Sev | What to do | Expected |
|---|---|---|---|
| F1 | BLOCKER — superseded by S1 | Counter 1: T2 → Card → pick "Card · HBL" (or "Card · Meezan") → code QA1234 → Paid | It pays. No card machine and no machine picker anywhere (S1: a card is a payment method). |
| F2 | MAJOR | Pick Card / QR on T9, T2, Family 2, LEA 4471 | Whole rupees everywhere (T9 card 739, T2 card 4,002, LEA 4471 card 1,136); the figure shown = the figure sent. |
| F3 | MINOR | Cash: type 7,770 for 777 → "Is that right?" → press Enter / Esc | Focus is in the dialog; Enter presses the safe button; Esc closes it. |
| F4 | MINOR — superseded by S4 | Cash: Exact, then any amount over the bill | No "take Rs x more → give back" tip at all (S4 removed the round-the-change helper). |
| F5 | MINOR — superseded by QE-1 | Let a request arrive (Imran / Nadia ask) while paying on Counter 1 | Nothing floats over the Paid button: the one-line strip at the top of the rail counts it ("1 request · Open", red if urgent); Open shows the cards in a sheet. |
| F6 | NIT | At ~1,456 px wide, open Family 2, T2, T12 | Long item names wrap; no row overlaps the next. |
| F7 | MINOR | T2 → pick Card | The rail row shows the card price, not the cash price. |
| F8 | BLOCKER | Pay Token 7 (cash 1,535) cash, customer gives 2,000 | Today so far's cash line rises by exactly 1,535; change 465. |
| F9 | MAJOR | With Sana's shift open on Counter 1, Ali on Counter 2 → open shift | Counter 2 names its own drawer ("Counter 2"); a held drawer is refused with who holds it. |
| F10 | MAJOR | Compare "Card · my shift" with the manager's card total | Card only; wallets are their own line, unverified ones marked. |
| F11 | MINOR | Today so far: add the method lines | They add up to the total exactly. |
| F12 | MINOR | Leave Today so far open, pay a bill on a counter | It updates by itself. |
| F13 | MAJOR — superseded by S1 + S2 | Counter 1 starts paying T2 (taps Card) → reload Counter 1 → open T2 on Counter 2 | No "Was the card charged?" (S1). Counter 2 sees T2 frozen "Counter 1 (Sana) is taking payment · 0:xx" + "I'll take it" until Counter 1 pays, leaves, signs out or 60 s pass (S2). |
| F14 | MINOR | Look at the Paid tab after closing a shift | Labelled "Paid · my shift" and lists this shift's bills. |
| F15 | BLOCKER — superseded by S7 | Family 2 → try to remove the service charge on the counter (before and after Check bill) | The cashier has no add / remove; removing it from this one bill is a manager request (reason, approved on Imran's phone). |
| F16 | MAJOR — superseded by S7 | Manager approves "remove service charge" on one bill → Money trail | Exactly one row naming who asked, who approved and the amount. |
| F17 | MAJOR | Money trail: service charge and discount rows | Each row shows its bill and the device it was asked from. |
| F18 | MINOR | Money trail reasons | Labels ("Customer changed mind", "Regular customer"), never codes. |
| F19 | MINOR | Approve a void → Manager tools | The Money trail badge counts today's rows. |
| F20 | MINOR | Ask a 500 discount | The card's % is on the pre-tax base (4.7 %). |
| F21 | MAJOR | T12 with a void waiting: tablet panel vs cash desk | Both keep the waiting void on the total. |
| F22 | MINOR | Show change on T12, then add an item from the phone | The amount / change on screen refresh by themselves. |
| F23 | MINOR | Cashier's own void / discount waiting | Listed on the desk with Take back. |
| F24 | MINOR | Phone → For your information | No "Running late" for paid bills; each names its table. |
| F25 | MINOR | Imran's own phone → Manager tools | No "this kiosk is shared"; he can answer. |
| F26 | MAJOR | Pay Token 7 by Easypaisa with `tx-10007` (Token 4 already has Easypaisa TX10007) | Refused as a duplicate (same app; compared upper-case without dashes / spaces). The same code on JazzCash is accepted (R3-18). |
| F27 | BLOCKER — superseded by S5 | To verify: Token 4 Easypaisa 1,080 → Not received (confirm + reason) | The bill stays closed (it does not go back to To pay); Sana's shift gets a shortage of Rs 1,080 ("Wallet not received" on the shift close); Bills paid and the average don't change. |
| F28 | MAJOR | Tap Not received | A confirm with a reason first; nothing happens on one tap. |
| F29 | MINOR | Pay by Easypaisa | The done screen names Easypaisa, not "QR / wallet". |
| F30 | BLOCKER | Staff advance → Imran Rs 1,000 → Imran tries to approve | He can't (he's the recipient); another manager gets it. |
| F31 | MAJOR | The advance request card | "Advance · Imran · Rs 1,000" (also on the reminder). |
| F32 | MINOR | After an approval | The toast names the approver ("by Imran"). |
| F33 | MAJOR — superseded by S5 | After Not received → Money trail | One "Not received" row; the shift difference includes the Rs 1,080. |
| F34 | MAJOR | T7 → Part cash, part card | Cash part, then the rest by card; the bill closes. |
| F35 | MAJOR | Type `x7#@!ZZq 99999 ;DROP` + Enter into search | It's text in the search box; no hotkey (no Discount sheet). |
| F36 | MINOR | Phone: open a request, it's withdrawn, go elsewhere | The dialog closes. |
| F37 | BLOCKER | T13: return 1 Soft drink (approved; give back cash, S8) → Reopen (approved) → due Rs 0 → Paid | The bill closes; day sales = before − the credit note amount (one figure everywhere). |
| F38 | MINOR | Reopen T13 on Counter 1; look at Counter 2 | It appears without a reload. |
| F39 | BLOCKER | Two shifts open → Close the day | Blocked, naming both shifts; never "All counted". |
| F40 | MAJOR — superseded by S1 | Close the day → card check | One row per card method (Card · HBL, Card · Meezan), each with its own typed total; no machines. |
| F41 | MINOR | Close the day with 12 open bills | The row wraps; nothing runs off the page. |
| F42 | MAJOR | A paid bill whose PRA isn't needed | "Not needed" on the bill, day close and report alike. |
| F43 | MINOR | T13: return 1 of 4 drinks | Only that unit is marked; row and header show the same total. |
| F44 | MINOR | The return request card | Names the item ("1 × Soft drink"). |
| F45 | MINOR | Read menus, tiles, toasts (en + ur) | No "float" / "فلوٹ" / "variance"; "Short Rs 468". |
| F46 | MINOR | Blind close → "Count again" | Really recounts (the rows reset). |
| F47 | MINOR | Close a shift (counted 17,000), open a new one | (Hub detail pending) the last counted amount is suggested. |
| F48 | MINOR | After Not received | Cashier's and manager's To verify counts agree. |
| F49 | NIT | Measure buttons and text | Targets ≥ 56 px, text ≥ 14 px. |
| F50 | MINOR | Urdu | No clipped or overlapping rows (Family 2). |
| F51 | NIT | Open a shift on Counter 1 | The header stays in view. |
| F52 | NIT | Paid today after a split bill | Every invoice is listed (a split's too). |
| F53 | BLOCKER | Close the day → type each card method's POS figure exactly as shown | Matches (no "Extra Rs 1"); a dot is refused on screen. |

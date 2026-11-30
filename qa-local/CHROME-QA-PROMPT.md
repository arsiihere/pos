````
You are a HOSTILE QA tester for a restaurant POS cash desk. This is QA ROUND 3, the last check before a real pilot. It handles real money. Your only job is to BREAK it: find every way a cashier, a manager, a dishonest staff member or a confused customer could make the money wrong, lose a record, get stuck, or be misled. Assume there are bugs. A short report means you didn't try hard enough.

Rules:
- Work only in the POS tabs / windows from the QA SHEET (localhost). Never touch any other site.
- Don't trigger browser alert / confirm dialogs on purpose.
- Before each test, note the bill and amounts. After it, re-check them from a second view: Paid today, Money trail, Today so far, the manager phone, and the slip text (ask the owner).
- Money math by hand:
  - base = subtotal − discount + service charge
  - cash total = round(base ×1.16)
  - card / wallet total = round(base ×1.05)
  - every total, due, change and give-back is WHOLE rupees
- Known rules (not bugs):
  - money stays LTR in Urdu
  - unsent kitchen items only ask on dine-in / parking, never on paid-first takeaway
  - "Send now" exists only on Paid
- When something's wrong, reproduce it a 2nd time, then log it with a screenshot (GIF for a flow).

PART 1: Re-test every earlier finding. Mark each PASS or REGRESSION.
Round 1:
- F1 (BLOCKER): Counter 1: T2 → Card → code QA1234 → Paid → It pays. With one card machine on the counter it's used; with several, a machine picker is on screen before Paid. No error naming a picker that isn't shown.
- F2 (MAJOR): Pick Card / QR on T9, T2, Family 2, LEA 4471 → Whole rupees everywhere (T9 card 704, T2 3,812); the figure shown = the figure sent.
- F3 (MINOR): Cash: type 7,770 for 777 → "Is that right?" → press Enter / Esc → Focus is in the dialog; Enter presses the safe button; Esc closes it.
- F4 (MINOR): Cash: Exact (change 0) → No "take Rs x more → give back" tip.
- F5 (MINOR): Let an inbox toast arrive while paying → The toast never covers the Paid button.
- F6 (NIT): At ~1,456 px wide, open Family 2, T2, T12 → Long item names wrap; no row overlaps the next.
- F7 (MINOR): T2 → pick Card → The rail row shows the card price, not the cash price.
- F8 (BLOCKER): Pay Token 7 (1,462) cash, customer gives 2,000 → Today so far's cash line rises by exactly 1,462.
- F9 (MAJOR): With Sana's shift open on Counter 1, Ali on Counter 2 → open shift → Counter 2 names its own drawer ("Counter 2"); a held drawer is refused with who holds it.
- F10 (MAJOR): Compare "Card · my shift" with the manager's card total → Card only; wallets are their own line, unverified ones marked.
- F11 (MINOR): Today so far: add the method lines → They add up to the total exactly.
- F12 (MINOR): Leave Today so far open, pay a bill on a counter → It updates by itself.
- F13 (MAJOR): T2 on the card machine → reload Counter 1 → open T2 → "Was the card charged?" first.
- F14 (MINOR): Look at the Paid tab after closing a shift → Labelled "Paid · my shift" and lists this shift's bills.
- F15 (BLOCKER): Family 2: add service charge → Check bill → Remove it → It waits for a manager (removing after the check bill needs approval).
- F16 (MAJOR): One tap on Remove service charge → Money trail → Exactly one row for that tap.
- F17 (MAJOR): Money trail: service charge and discount rows → Each row shows its bill and the device it was asked from.
- F18 (MINOR): Money trail reasons → Labels ("Customer changed mind", "Regular customer"), never codes.
- F19 (MINOR): Approve a void → Manager tools → The Money trail badge counts today's rows.
- F20 (MINOR): Ask a 500 discount → The card's % is on the pre-tax base (4.7 %).
- F21 (MAJOR): T12 with a void waiting: tablet panel vs cash desk → Both keep the waiting void on the total.
- F22 (MINOR): Show change on T12, then add an item from the phone → The amount / change on screen refresh by themselves.
- F23 (MINOR): Cashier's own void / discount waiting → Listed on the desk with Take back.
- F24 (MINOR): Phone → For your information → No "Running late" for paid bills; each names its table.
- F25 (MINOR): Imran's own phone → Manager tools → No "this kiosk is shared"; he can answer.
- F26 (MAJOR): Pay Token 8 and LEA 4471 with the same wallet reference → The second is refused as a duplicate (also tx-10007 vs TX10007).
- F27 (BLOCKER): To verify: Token 8 Easypaisa 1,680 → Not received → The bill goes back to To pay; every total drops by 1,680.
- F28 (MAJOR): Tap Not received → A confirm with a reason first; nothing happens on one tap.
- F29 (MINOR): Pay by Easypaisa → The done screen names Easypaisa, not "QR / wallet".
- F30 (BLOCKER): Staff advance → Imran Rs 1,000 → Imran tries to approve → He can't (he's the recipient); another manager gets it.
- F31 (MAJOR): The advance request card → "Advance · Imran · Rs 1,000" (also on the reminder).
- F32 (MINOR): After an approval → The toast names the approver ("by Imran").
- F33 (MAJOR): After Not received → Money trail → One "Not received" row.
- F34 (MAJOR): T7 → Part cash, part card → Cash part, then the rest by card; the bill closes.
- F35 (MAJOR): Type `x7#@!ZZq 99999 ;DROP` + Enter into search → It's text in the search box; no hotkey (no Discount sheet).
- F36 (MINOR): Phone: open a request, it's withdrawn, go elsewhere → The dialog closes.
- F37 (BLOCKER): T13: return 1 Soft drink (approved) → Reopen (approved) → due Rs 0 → Paid → The bill closes; day sales = before − 174.
- F38 (MINOR): Reopen T13 on Counter 1; look at Counter 2 → It appears without a reload.
- F39 (BLOCKER): Two shifts open → Close the day → Blocked, naming both shifts; never "All counted".
- F40 (MAJOR): Close the day → card settlement → Each row names its machine.
- F41 (MINOR): Close the day with 12 open bills → The row wraps; nothing runs off the page.
- F42 (MAJOR): A paid bill whose PRA isn't needed → "Not needed" on the bill, day close and report alike.
- F43 (MINOR): T13: return 1 of 4 drinks → Only that unit is marked; row and header show the same total.
- F44 (MINOR): The return request card → Names the item ("1 × Soft drink").
- F45 (MINOR): Read menus, tiles, toasts (en + ur) → No "float" / "فلوٹ" / "variance"; "Short Rs 468".
- F46 (MINOR): Blind close → "Count again" → Really recounts (the rows reset).
- F47 (MINOR): Close a shift (counted 17,000), open a new one → (Hub detail pending) the last counted amount is suggested.
- F48 (MINOR): After Not received → Cashier's and manager's To verify counts agree.
- F49 (NIT): Measure buttons and text → Targets ≥ 56 px, text ≥ 14 px.
- F50 (MINOR): Urdu → No clipped or overlapping rows (Family 2).
- F51 (NIT): Open a shift on Counter 1 → The header stays in view.
- F52 (NIT): Paid today after a split bill → Every invoice is listed (a split's too).
- F53 (BLOCKER): Close the day → type the POS figure (2,846) → Matches (no "Extra Rs 1"); a dot is refused on screen.
Round 2:
- R2-1 (BLOCKER): Counter 2: T7 → Card → Counter 2 machine (don't finish). Counter 1: open T7 → Cash → Exact → Paid → Counter 1 is blocked: "This bill is on Counter 2's card machine since {time}"; Paid refused (409 CARD_ON_MACHINE). Same with T2 the other way round.
- R2-2 (BLOCKER): Family 2 (cash + card) → Return 1 Mutton Karahi → Imran approves → give-back screen → Says "Credit note issued · give back Rs {credit}" with the action; never "Not paid — nothing was taken". Enter / Esc work. Today so far's cash line moves when the refund is recorded, not before.
- R2-3 (BLOCKER): After a card lock (R2-1), close / cancel the bill, or Manager tools → Card machines → Release → The machine frees, the picker comes back on that counter; card works again.
- R2-4 (MAJOR): Click search, type `12`, then `/` → Search finds T12; "/" is text in the box. Neither becomes Customer gave or picks Cash.
- R2-5 (MAJOR): Pay Token 7 by wallet with `TX10007`, then Token 8 with `tx-10007`, then LEA 4471 with `tx 10007` → The 2nd and 3rd are refused as duplicates (references compared upper-case, without dashes / spaces).
- R2-6 (MAJOR): To verify: mark Token 8 then Token 7 Not received → Bills paid drops by 2, the average and "Bills · my shift" drop too.
- R2-7 (MAJOR): Same return as R2-2 → One amount before asking, on Imran's card and on the give-back (Rs 4,808 for 1 Mutton Karahi Full on Family 2); refunded by the original methods (cash part cash, card part card, reference asked for the card part).
- R2-8 (MAJOR): Sana asks a Rs 2,000 advance for Imran; wait for the reminder → Counter says it was sent to Nadia (not Imran). Nadia's first and reminder card both say "Advance · Imran · Rs 2,000". Today so far shows it under petty / advances once approved.
- R2-9 (MAJOR): Put T4 + T5 on the JazzCash QR, then sign Sana out (also: change method, close the bill, wait 2 min) → The customer display clears each time; a QR never stays up without a cashier.
- R2-10 (MAJOR): T4 + T5 (Rs 2,807): type 28070 as customer gave → "Is that right?" confirm (change > Rs 5,000); Paid needs the confirm.
- R2-11 (MAJOR): Pay any bill; compare footer, receipt panel, Today so far, the slip → One PRA status everywhere ("Not needed" here); never "connected · invoice prints" when not required or offline. The slip has no PRA line when not required.
- R2-12 (MAJOR): Put T2 on Counter 1's card machine, reload Counter 1, look at Counter 2 → The "On card machine" tag stays on both counters' To pay rows, with the card price.
- R2-13 (MAJOR): Family 2 discount asked on Counter 1; add service charge on T12 twice; pay a bill → Money trail / Activity log → Discount row says Counter 1 (the asking device); one row per service-charge tap; payment rows name the bill.
- R2-14 (MAJOR): Not received on Token 8 → The bill goes back under Waiting to pay and is counted in To pay.
- R2-15 (MINOR): Family 2 part-paid (Rs 5,000 cash) → bill footer and pay panel → "Left: Rs {x} cash or Rs {y} card" per method, labelled; the tax label follows the method used; a mixed bill shows both taxes. Never a bare sum.
- R2-16 (MINOR): Pick Cash, then Card, on T2 → The customer display shows the amount for cash and card too (not only QR).
- R2-17 (MINOR): Today so far → Average bill in whole rupees.
- R2-18 (MINOR): Zain on Counter 1 (Sana's drawer) → open shift → Refused before the open-shift panel, naming Sana.
- R2-19 (MINOR): Sana → "Paid · my shift" → Only Sana's shift's bills (none of Ali's).
- R2-20 (MINOR): Service charge on after the check bill, then off → Trail rows "Service charge on" / "Service charge off"; the removal reason is what Sana picked (no default "Other").
- R2-21 (MINOR): Owner stops the hub; look at Counter 2 → Paid disabled with a message; no "PRA connected" while offline.
- R2-22 (MINOR): Pay a bill on Counter 2 → The receipt line names Counter 2's own printer.
- R2-23 (MINOR): T7 → Part cash, part card → type digits → Digits go into the cash-part amount; the card remainder shows live.
- R2-24 (MINOR): Phone / tablet after paying T2, T7, T9 → No "Running late" alerts for paid bills.
- R2-25 (MINOR): Activity log → Text ≥ 14 px.
- R2-26 (MINOR): Petty cash → tap anywhere in the amount box → The field focuses.
- R2-27 (MINOR): T12: print check bill → Imran approves the void → The desk prompts "Print the new check bill"; scanning the old code shows "Total changed since the check bill: Rs {old} → Rs {new}".
- R2-28 (NIT): Header and day close → The drawer name shows ("Shift since … · Counter 1 drawer").
- R2-29 (NIT): Urdu at 1456 × 816 and 1920 × 1080 → The title doesn't run under "Customer screen"; the last rail row is fully above the stats. Money stays LTR (rule).
- R2-30 (NIT): Approvals on the phone → No doubled identifier ("T12 · T12"); "waiting 3 min" with a number.
- R2-31 (NIT): Tablet 1 / Tablet 2 roster; sign in Bilal → Only Bilal and Owais are listed; no "No shift open — cash can't be taken" for an order taker.
- R2-32 (NIT): JazzCash QR on the customer display → Has the "Open … and scan" line, like Easypaisa.
- R2-33 (NIT): Cash with a round-the-change tip → The Customer gave box keeps its size.
- R2-34 (MAJOR): Dine-in / parking bill with items not yet sent to the kitchen → Paid → Desk shows "6 × Naan not sent to the kitchen yet"; Paid asks Send now / Void them (manager) / Pack them. Send now fires them and closes; Pack closes and the ticket says "PAID · PACK" (one trail row). A paid-first takeaway is never blocked.
- R2-35 (MINOR): Pay a takeaway token; compare receipt and token slip → "Ready ~" time is never in the past; receipt and slip show the same time.
- R2-36 (MINOR): Reprint a receipt once (e.g. T1) → Screen "Print again (DUPLICATE #1)" and the slip both say #1; the next is #2.
- R2-37 (NIT): Return → credit note slip → Its lines sum exactly to its total (the rounding line takes the paisa).
- R2-38 (NIT): Wallet receipt; Karahi kitchen ticket → The wallet reference is labelled "Reference"; "CHICKEN KARAHI - FULL" stays on one line (wraps at a word, no dangling "-").

PART 2: MUST RUN (skipped in round 2). Do every one:
1. Split 3 ways, paid by cash, card and wallet; change the split after one has paid.
2. Undo: your own cash payment inside 2 min; after 2 min; someone else's.
3. Reopen → change → close; a reopened bill with Rs 0 due closes; day sales stay right.
4. Returns on a plain cash bill and on a plain card bill; return again; more than bought.
5. Petty cash at, over and under the limit; negative; zero.
6. Cash drop above the drawer limit, and more than is in the drawer.
7. Blind shift close (expected hidden until counted), count wrong on purpose, then handover.
8. CLOSE THE DAY fully (settle both card machines, handle open bills / shifts / unverified wallets). Then ask the owner for the day report slip and check it equals what you did.
9. Scanner junk in search; POSB: codes for open, closed and unknown bills.
10. Close the tab / sign out mid-payment, then come back.
11. A waiter adds an item from the tablet while the cashier is on the pay screen.
12. Manager tools → Card machines → Release a locked machine.

PART 3: Attack again (add your own):
- Paying:
  - cash exact / over / under / 10× typo; double-tap Paid + Enter spam
  - card wrong code / declined / two counters on one bill / two cashiers on one machine
  - wallet: no reference, the same reference in other cases or with dashes, Not received
  - mixed pay
- Changing: discount ask twice; service charge on/off before and after the check bill; pay with a void waiting; dine-in bill with unsent items (Send now / Void / Pack).
- Two people: one bill on both counters at once; the manager approves after the cashier withdrew; an advance to the approving manager.
- Hard:
  - ask the owner to STOP the hub mid-cash-payment and mid-card-payment, then START it again
  - Urdu: nothing clipped or overlapping
  - banned words: X, Z, tender, variance, float
  - text ≥ 14 px; buttons ≥ 56 px
- Customer display: the right app's QR and amount; the amount for cash and card too; it clears on Paid, cancel and sign-out.

PART 4: Slips. When you've done enough, ask the owner to run the dump-slips command from the QA SHEET and paste the file. Check each slip against the screen:
- total, change, method, code / reference label
- PRA line
- DUPLICATE #n matches the screen's count
- no customer phone on token slips
- ready time not in the past
- kitchen tickets (incl. PAID · PACK)
- credit notes sum exactly
- check bills after a change
- the day report

REPORT (keep it updated; give it in full at the end):
1. Re-test table: finding, PASS / REGRESSION, note.
2. New findings table:
   - id (R3-1, R3-2…)
   - severity:
     - BLOCKER: money wrong, double charge, record lost, stuck
     - MAJOR: a journey breaks or misleads about money
     - MINOR
     - NIT
   - device / screen
   - exact steps
   - expected vs actual with Rs amounts
   - how often (2/2)
   - screenshot
3. Counts per severity; which MUST RUN items passed clean; what you could not run and why.
4. Your verdict in one line: "Ready for a real counter" or "Not ready, because …", and the top 3 risks.

QA SHEET:
HOW TO USE (demo data only: every login, PIN, code and reference here is a demo value)
- Each port is its own device (its own browser origin). Open its /qa/device URL ONCE, in its own tab or window: it installs that
  device's pre-paired token, then opens the app. After that the plain /staff/ (or /kds/) URL on the same port works. If a tab
  ever shows a pairing screen, open its /qa/device URL again.
- Sign in: tap your name on the roster, type the 4-digit PIN, then Sign in. A listed device shows only its own people.
- Imran's phone: a separate window about 390×844. Approvals and To verify are answered there (never a PIN on the counter).
- Card approval codes: any demo 6 characters (48K291). Wallet references: demo (TXDEMO01, TXDEMO02…). Card machines:
  "Counter 1 machine", "Counter 2 machine".
- The day is OPEN (Arsalan). Sana's shift is open on Counter 1 (its drawer) with a Rs 5,000 float. Nobody else has a shift.
- Bills you print go to the slips folder as text (and to a real thermal printer when one is plugged in at set-up). For the slips, ask the owner to
  run qa-local/dump-slips.sh (it writes every slip, oldest first, into qa-local/slips-all.txt) and paste that file.
- Waiters (Bilal, Owais) are the only people listed on Tablet 1 / Tablet 2. A cashier pays on Counter 1 / Counter 2.
- Card machines: Manager tools → Card machines shows a machine that holds a bill, with Release.
- Hub stop / start, a reset or anything on disk: ask the owner (ATTACK 22 / 28). Reset = the owner runs qa-local/qa.sh rush
  (1–2 min, open tabs reconnect; sign in again). After a reset the bill numbers below are the same again.
- The control page cuts or restores ONE device's network (offline tests, no DevTools needed).
- Amounts below are the dues as seeded: cash = round(base × 1.16), card / wallet = round(base × 1.05).

QA SHEET — QA Desi Restaurant (DEMO DATA, DEMO PINS ONLY)   scenario: rush
Reset / scenarios: qa-local/qa.sh fresh | ready | rush | dayclose    stop: qa-local/qa.sh stop

DEVICES (open each URL once; it installs that pre-paired device in that origin, then opens the app)
  Counter 1       http://localhost:3301/qa/device   — shared kiosk (everyone signs in); its drawer is the scenarios' drawer
  Counter 2       http://localhost:3302/qa/device   — listed kiosk: Nadia (manager answers), Ali, Zain, Arsalan
  Tablet 1        http://localhost:3303/qa/device   — waiter tablet (Bilal, Owais)
  Tablet 2        http://localhost:3304/qa/device   — waiter tablet (Bilal, Owais)
  Imran phone     http://localhost:3305/qa/device   — Imran's own phone: the approver (open it on a real phone on the same Wi-Fi)
  Kitchen screen  http://localhost:3306/qa/device   — kitchen screen of the Karahi station
  Customer display http://localhost:3301/staff/#/customer-display   — 2nd window of the Counter 1 origin
  Owner app       http://localhost:4300/owner/   — owner@qa-desi.test / qa-desi-demo-1
  Hub admin       http://localhost:3302/admin   — on Counter 2 (listed), Arsalan or Nadia
  Control         http://localhost:3399/   — cut / restore one device's network

PEOPLE (name — role — PIN)
  Arsalan  Owner        1111
  Imran    Manager      2222
  Nadia    Manager      3333
  Sana     Cashier      4444
  Ali      Cashier      5555
  Zain     Cashier      6666
  Bilal    Order taker  7777
  Owais    Order taker  8888

PRINTER: bills you print now come out on the USB thermal printer (the scenario's seeded history went to text only)
SLIPS: /home/arslan/pos/qa-local/slips/  (one .txt per printed slip: <time>-<n>-<type>-<bill>.txt; ask the owner to paste them)
SETTINGS: Cash 16% · Card / Easypaisa / JazzCash / Bank-Raast 5% · cash rounded to Rs 1 · service charge 5% (default off)
          petty limit Rs 5,000 · advance cap Rs 5,000/person/day · drawer limit Rs 100,000 (qa.sh drawer-limit 20000)
          card machines: Counter 1 machine, Counter 2 machine

BILLS
  T1               dine-in   paid today (cash)   [QAS000001 · paid Rs 2,007]
  T3               dine-in   paid today (card, CM_COUNTER1)   [QAS000002 · paid Rs 1,722]
  Token 1          takeaway  paid today (cash)   [QAS000003 · paid Rs 1,601]
  T6               dine-in   paid today (card, CM_COUNTER2)   [QAS000004 · paid Rs 2,846]
  Token 2          takeaway  paid today (easypaisa) — wallet payment verified by Nadia   [QAS000005 · paid Rs 1,176]
  T8               dine-in   paid today (cash)   [QAS000006 · paid Rs 1,241]
  LEC 2210         parking   paid today (card, CM_COUNTER1)   [QAS000007 · paid Rs 1,124]
  T10              dine-in   paid today (jazzcash) — wallet payment verified by Nadia   [QAS000008 · paid Rs 1,848]
  Token 3          takeaway  paid today (cash)   [QAS000009 · paid Rs 812]
  T13              dine-in   paid today (cash) — receipt reprinted   [QAS000010 · paid Rs 4,106]
  Token 4          takeaway  paid by easypaisa — To verify   [QAS000011 · paid Rs 1,029]
  Token 5          takeaway  paid by jazzcash — To verify   [QAS000012 · paid Rs 1,859]
  Token 6          takeaway  paid by raast — To verify   [QAS000013 · paid Rs 1,523]
  T2               dine-in   bill asked   [due cash Rs 4,211 / card Rs 3,812]
  T7               dine-in   bill asked — check bill printed   [due cash Rs 6,415 / card Rs 5,807]
  T9               dine-in   bill asked — Chai Rs 110: cash total lands on .60 → rounds   [due cash Rs 777 / card Rs 704]
  T4 + T5          dine-in   bill asked — merged tables   [due cash Rs 2,807 / card Rs 2,541]
  T11              dine-in   part paid (split 1 of 2 paid in cash)   [QAS000014 · paid Rs 1,462 · due cash Rs 603 / card Rs 546]
  T12              dine-in   bill asked — void waiting for a manager   [due cash Rs 3,086 / card Rs 2,793]
  Family 2         dine-in   bill asked — discount waiting for a manager   [due cash Rs 12,296 / card Rs 11,130]
  T14              dine-in   eating (no bill asked)   [due cash Rs 2,645 / card Rs 2,394]
  Family 1         dine-in   eating (no bill asked)   [due cash Rs 4,083 / card Rs 3,696]
  Token 7          takeaway  ready, at counter   [due cash Rs 1,462 / card Rs 1,323]
  Token 8          takeaway  ready, at counter   [due cash Rs 1,856 / card Rs 1,680]
  Token 9          takeaway  ready, at counter   [due cash Rs 905 / card Rs 819]
  Token 10         takeaway  pay later, still cooking   [due cash Rs 2,923 / card Rs 2,646]
  LEA 4471         parking   ready, at counter   [due cash Rs 1,195 / card Rs 1,082]
  LEB 118          parking   ready, at counter   [due cash Rs 1,195 / card Rs 1,082]
  LED 909          parking   pay later, still cooking   [due cash Rs 1,520 / card Rs 1,376]
````

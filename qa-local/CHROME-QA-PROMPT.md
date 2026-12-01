````
You are a HOSTILE QA tester for a restaurant POS cash desk. This is QA ROUND 4, the last check before a real pilot. It handles real money. Your only job is to BREAK it: find every way a cashier, a manager, a dishonest staff member or a confused customer could make the money wrong, lose a record, get stuck, or be misled. Assume there are bugs. A short report means you didn't try hard enough.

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
  - Paid on a dine-in / parking bill sends any unsent items to the kitchen ("PAID" on the ticket); it never asks
  - a card is a payment method (Card · HBL / Card · Meezan): no card machines, no "Was the card charged?"
  - Not received keeps the bill closed and books a shortage on the shift that took it
  - wallet references are checked for duplicates per app (the same code on two apps is allowed)
- When something's wrong, reproduce it a 2nd time, then log it with a screenshot (GIF for a flow).

PART 1: Re-test every round-3 finding and regression (05 v1.0.50 simplified the desk: no card machines, one bill one counter, no 2-minute undo; superseded findings say their new rule). Mark each PASS or REGRESSION:
- R3-1 (BLOCKER — superseded by S1 + S2): C2 opens T7 and taps Card; C1 opens T7 → C1 sees T7 frozen: "Counter 2 (Ali) is taking payment · 0:12" + "I'll take it". Take over → confirm ("…If they already charged a card on the machine, ask them first.") → C2 freezes at once: "Taken over by Sana at …. Don't take money for this bill." C2's Paid is refused. No card machines, no Release.
- R3-2 (MAJOR — superseded by S3): C1 Family 2: take 5,000 cash → Remove it → One tap removes your own part payment while the bill is open (no 2-minute timer); a trail row. Someone else's payment → a manager request.
- R3-3 (MAJOR): C1 T4 + T5 (cash Rs 2,948): Split → Equal 3 → Split into 3 (also 2, also Enter) → The bill splits into 3 parts that add up exactly to the bill (the last part takes the odd rupee).
- R3-4 (MAJOR): C1 Petty cash: out 5,000 (Supplies) → again 5,000 (Rickshaw) → The second asks a manager (the shift's total over the limit). Both entries are rows in the Money trail.
- R3-5 (MAJOR): C2 opens T2 cash (Exact); C1 tries T2 → T2 is frozen on C1 while C2 pays. If C1 takes over and pays, C2's panel closes: "Sana paid this at …. If you charged a card, void it on the machine now."
- R3-6 (MAJOR — superseded by S1): Pay T9 by card → No machine picker: pick "Card · HBL" or "Card · Meezan", type the code, Paid.
- R3-7 (MAJOR): Record a give-back (Family 2, T13, T2) → A credit note prints each time; no error.
- R3-8 (MAJOR — superseded by S1): Close the day → No "card charged on a paid bill" refunds exist any more; the card check asks one total per card method.
- R3-9 (MAJOR): C1 My shift; Today so far → "Card" = card methods only (no wallets). Wallets are their own line; unverified wallets marked "to verify".
- R3-10 (MAJOR — superseded by S1): Phone day close: type each CARD METHOD's total, Tab → Saves on Tab / leaving the box; a Save button; the row turns green when it matches; a difference needs a reason; close is blocked until each is typed.
- R3-11 (MINOR): Close the day; Closed days → "Day report no. 1" / "DR-0001". No "Z" or "X" anywhere.
- R3-12 (MAJOR): C1 T13: return 1 item → reopen → pay Rs 0 → Paid list → The row shows the same total as the bill (return subtracted once).
- R3-13 (MINOR): Part-pay, split, returns → Bills · my shift → Counts bills, not parts or credit notes; the Paid list header and tab agree.
- R3-14 (MINOR): Phone day close open; close / reopen shifts on the counters → The page updates by itself; never "All counted" while a shift is open.
- R3-15 (MINOR — v1.0.51 QE-1): Sign in on C1; let a request / alert arrive and go → The rail never jumps: the strip at the top of the rail is always there (fixed height, empty or not).
- R3-16 (MINOR — v1.0.51 QE-1): Let urgent requests arrive on C1 and on the phone → C1: nothing floats over rows, the bill or the pay column; a one-line strip at the top of the rail says "2 requests · Open" (red when urgent); Open shows the cards in a sheet, answerable there. Phone / Manager tools keep their stack, never covering rows, the checklist, stats tiles or Take back.
- R3-17 (MINOR): C1 search "token 7" → Finds Token 7.
- R3-18 (MINOR): Token 9 JazzCash tx-10007 while Token 4 Easypaisa TX10007 exists → Accepted (the duplicate check is per app — kept).
- R3-19 (MINOR): Open a paid wallet bill still to verify (Token 4, Easypaisa TX10007) → It shows its reference and "to verify".
- R3-20 (MINOR): Phone requests → Every card names the bill, the type and the recipient; the cash-difference card shows counted and expected.
- R3-21 (MINOR): Phone Money trail after an advance; By person → The advance row names who got it; By person sums right.
- R3-22 (MINOR — superseded by S2): C1 shows change on a bill; the phone adds an item → Banner "The bill changed: Rs … → Rs …"; amounts refresh.
- R3-23 (MINOR): Pay T12; pay a split part on T11 → No "Print the new check bill" prompt on a paid bill or after a split part.
- R3-24 (MINOR): Phone: close someone's shift → Whole rupees (no ".00").
- R3-25 (MINOR): Phone Closed days after the close → "Closed by Imran"; the header no longer says the day is open.
- R3-26 (MINOR — superseded by S2): T7 frozen on C1 (C2 paying) → C1's customer display doesn't show T7; it follows the counter that holds the bill.
- R3-27 (MINOR — superseded by S7): Try to take the service charge off a bill on the counter → The cashier can't; it's a manager request (reason, approved on the manager's phone), one bill only, a trail row.
- R3-28 (MINOR): C1 at ~1,456 px, en and ur, any bill → Every bill button visible ("More" not clipped).
- R3-29 (MINOR): Activity log → Labels (never `regular_customer`), "Token 6" (not "#6"), payment rows show the method.
- R3-30 (MINOR — superseded by S2): C1 Esc on the done screen; open a paid T13 → Esc stops the next-bill auto-open; a paid bill never shows a pay panel.
- R3-31 (NIT): Manager phone header → No "No shift open — cash can't be taken" banner.
- R3-32 (NIT): Phone inbox → "No one can approve requests right now" at most once.
- R3-33 (NIT): Customer display: dine-in card bill; idle → "Ready by" only with a time; no token text on dine-in or idle.
- R3-34 (NIT — superseded by S7): Change the branch's service charge setting → Only bills opened after the change follow it; open bills keep theirs; no "after bill printed" flags.
- R3-35 (NIT): Reload Imran's phone → Still signed in (within the session rules: same tab).
- R3-36 (NIT): C1 shift close with difference 0 → No "A manager signs off this difference".
- R3-37 (NIT — superseded by S8): Return an item on mixed Family 2, then on T2 again → One amount everywhere; the money goes back in cash; the dialog is fresh each time.
- F10 (REGRESSION): = R3-9 → Card methods only; wallets their own line; unverified marked.
- F17 / R2-13 (REGRESSION): Void T12 asked on Counter 1, approved on Imran phone → Money trail → The row names Counter 1 (the device it was asked from).
- F24 / R2-24 (REGRESSION): Pay T12; wait past its ready time → No "Running late" for a paid bill; every running-late alert names its table.
- F32 (REGRESSION): Get a request approved → The "Request approved" toast names who approved it.
- F33 (superseded by S5): Token 4 Not received → Money trail; Today so far; shift close → One trail row; the bill stays paid; Bills paid / average unchanged; the shift close shows "Wallet not received Rs 1,080" in its difference.
- F39 (REGRESSION): = R3-14 → The day-close page is live.
- F43 (REGRESSION): = R3-12; also Family 2 part pay → Row, footer and head show the same total.
- F45 (REGRESSION): = R3-11 → "Day report no. 1".
- F49 (REGRESSION): Phone → Buttons ≥ 56 px tall; toast text and badges ≥ 14 px.
- F50 (REGRESSION): = R3-28 (Urdu) → "More" not clipped; the Split label lines up with its S key.
- R2-15 (REGRESSION): Family 2 part pay: 5,000 cash then card → The footer adds up: each method's own tax line.
- R2-17 (REGRESSION): Returns, then Today so far → The average bill = sales ÷ bills after returns.
- R2-20 (superseded by S7): Ask a manager to take the service charge off a bill → The trail row names who asked, who approved and the amount.
- R2-34 (superseded by S6): Dine-in bill with items not yet sent → Paid → No question: Paid sends them to the kitchen; their ticket says "PAID".
- Cash drop (MUST RUN 6): C1 dock → "Cash to safe" (also in My shift); `qa.sh lowlimit` reaches the drawer limit fast → Always there; opens the cash-to-safe sheet; a manager confirms.
- Two counters (S2): C1 and C2 open the same bill; one taps Cash → The other sees it frozen with "I'll take it"; the hold ends on Paid, leaving the panel, sign-out, or 60 s idle.

PART 2: MUST RUN. Do every one:
1. Split 3 ways, paid by cash, card and wallet; change the split after one has paid.
2. Remove a part payment: your own while the bill is open (one tap, any time); someone else's (a manager request); on a closed bill (reopen).
3. Reopen → change → close; a reopened bill with Rs 0 due closes; day sales stay right.
4. Returns on a plain cash bill, a card bill and a mixed bill (the money always goes back in cash); return again; more than bought.
5. Petty cash at, over and under the limit; negative; zero.
6. Cash to safe (dock button, always there): above the drawer limit (owner: qa.sh lowlimit), and more than is in the drawer.
7. Blind shift close (expected hidden until counted), count wrong on purpose, then handover.
8. CLOSE THE DAY fully (type each card method's total, handle open bills / shifts / unverified wallets / not-received wallets). Then ask the owner for the day report slip and check it equals what you did.
9. Scanner junk in search; POSB: codes for open, closed and unknown bills.
10. Close the tab / sign out mid-payment, then come back.
11. A waiter adds an item from the tablet while the cashier is on the pay screen.
12. Two counters on one bill: C1 taps Cash; C2 sees it frozen → "I'll take it" → confirm; C1 freezes at once and can't take money; then let a hold expire (60 s idle) and sign out mid-payment.

PART 3: Attack again (add your own):
- Paying:
  - cash exact / over / under / 10× typo; double-tap Paid + Enter spam
  - card: each card method's code rule; wrong code / declined; two counters on one bill (the hold)
  - wallet: no reference, the same reference in other cases or with dashes, Not received
  - mixed pay
- Changing: discount ask twice; the cashier tries to take the service charge off (a manager request); pay with a void waiting; a dine-in bill with items not sent yet → Paid sends them ("PAID" ticket); "Print the new check bill" after a change.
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
   - id (R4-1, R4-2…)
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
- Card approval codes: any demo 6 characters (48K291). Wallet references: demo (TXDEMO01, TXDEMO02…). Card methods:
  "Card · HBL", "Card · Meezan" (no card machines in the app).
- The day is OPEN (Arsalan). Sana's shift is open on Counter 1 (its drawer) with a Rs 5,000 float. Nobody else has a shift.
- Bills you print go to the slips folder as text (and to a real thermal printer when one is plugged in at set-up). For the slips, ask the owner to
  run qa-local/dump-slips.sh (it writes every slip, oldest first, into qa-local/slips-all.txt) and paste that file.
- Waiters (Bilal, Owais) are the only people listed on Tablet 1 / Tablet 2. A cashier pays on Counter 1 / Counter 2.
- Card methods: "Card · HBL" and "Card · Meezan" (no card machines in the app). Service charge: ON for every bill (5 %); only a
  manager takes it off one bill.
- Hub stop / start, a reset or anything on disk: ask the owner (ATTACK 22 / 28). Reset = the owner runs qa-local/qa.sh rush
  (1–2 min, open tabs reconnect; sign in again). After a reset the bill numbers below are the same again.
- Drawer limit (cash to safe / petty tests): ask the owner to run qa-local/qa.sh drawerlimit 20000 — it changes ONLY the drawer
  limit on the running data (no reset, nothing else changed) and the hub has it within about a minute (drawerlimit 100000 puts
  it back). Cash to safe is always in the dock anyway.
- Hub restart without losing anything: ask the owner to run qa-local/qa.sh restart (stop + start the hub, same data; open tabs
  reconnect).
- The control page cuts or restores ONE device's network (offline tests, no DevTools needed).
- Amounts below are the dues as seeded: cash = round(base × 1.16), card / wallet = round(base × 1.05).

QA SHEET — QA Desi Restaurant (DEMO DATA, DEMO PINS ONLY)   scenario: rush
Reset / scenarios: qa-local/qa.sh fresh | ready | rush | lowlimit | dayclose    stop: qa-local/qa.sh stop
No reset: qa-local/qa.sh restart (stop + start the hub, same data)  ·  qa-local/qa.sh drawerlimit 20000 (back: drawerlimit 100000)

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
SLIPS: /home/arslan/pos/qa-local/slips/  (one .txt per printed slip: <time>-<n>-<type>-<bill>.txt)
  all slips in one file, oldest first: qa-local/dump-slips.sh  →  /home/arslan/pos/qa-local/slips-all.txt
SETTINGS: tax by method: Cash 16% · Card · HBL 5% · Card · Meezan 5% · Easypaisa / JazzCash / Bank-Raast 5% (each wallet its own QR)
          card codes: 6 letters / digits · cash rounded to Rs 1 · service charge ON (5%, every bill; a manager removes it per bill)
          check card totals at day close ON · petty limit Rs 5,000 · advance cap Rs 5,000/person/day
          drawer limit Rs 100,000 (mid-round, no reset: qa.sh drawerlimit 20000 — the hub has it within ~1 min; or the lowlimit scenario)

BILLS
  T1               dine-in   paid today (cash)   [QAS000001 · paid Rs 2,107]
  T3               dine-in   paid today (Card · HBL)   [QAS000002 · paid Rs 1,808]
  Token 1          takeaway  paid today (cash)   [QAS000003 · paid Rs 1,681]
  T6               dine-in   paid today (Card · Meezan)   [QAS000004 · paid Rs 2,988]
  Token 2          takeaway  paid today (Easypaisa) — wallet payment verified by Nadia   [QAS000005 · paid Rs 1,235]
  T8               dine-in   paid today (cash)   [QAS000006 · paid Rs 1,303]
  LEC 2210         parking   paid today (Card · HBL)   [QAS000007 · paid Rs 1,180]
  T10              dine-in   paid today (JazzCash) — wallet payment verified by Nadia   [QAS000008 · paid Rs 1,940]
  Token 3          takeaway  paid today (cash)   [QAS000009 · paid Rs 853]
  T13              dine-in   paid today (cash) — receipt reprinted   [QAS000010 · paid Rs 4,312]
  Token 4          takeaway  paid by Easypaisa — To verify   [QAS000011 · paid Rs 1,080]
  Token 5          takeaway  paid by JazzCash — To verify   [QAS000012 · paid Rs 1,951]
  Token 6          takeaway  paid by Bank / Raast — To verify   [QAS000013 · paid Rs 1,599]
  T2               dine-in   bill asked   [due cash Rs 4,421 / card Rs 4,002]
  T7               dine-in   bill asked — check bill printed   [due cash Rs 6,736 / card Rs 6,097]
  T9               dine-in   bill asked — Chai Rs 110: cash total lands on .60 → rounds   [due cash Rs 816 / card Rs 739]
  T4 + T5          dine-in   bill asked — merged tables   [due cash Rs 2,948 / card Rs 2,668]
  T11              dine-in   part paid (split 1 of 2 paid in cash)   [QAS000014 · paid Rs 1,535 · due cash Rs 633 / card Rs 573]
  T12              dine-in   bill asked — void waiting for a manager   [due cash Rs 3,240 / card Rs 2,933]
  Family 2         dine-in   bill asked — discount waiting for a manager   [due cash Rs 12,911 / card Rs 11,687]
  T14              dine-in   eating (no bill asked) — held round: 2 × Paye from Owais, not sent to the kitchen   [due cash Rs 4,360 / card Rs 3,947]
  Family 1         dine-in   eating (no bill asked)   [due cash Rs 4,287 / card Rs 3,881]
  Token 7          takeaway  ready, at counter   [due cash Rs 1,535 / card Rs 1,389]
  Token 8          takeaway  ready, at counter   [due cash Rs 1,949 / card Rs 1,764]
  Token 9          takeaway  ready, at counter   [due cash Rs 950 / card Rs 860]
  Token 10         takeaway  pay later, still cooking   [due cash Rs 3,069 / card Rs 2,778]
  LEA 4471         parking   ready, at counter   [due cash Rs 1,255 / card Rs 1,136]
  LEB 118          parking   ready, at counter   [due cash Rs 1,255 / card Rs 1,136]
  LED 909          parking   pay later, still cooking   [due cash Rs 1,596 / card Rs 1,444]
````

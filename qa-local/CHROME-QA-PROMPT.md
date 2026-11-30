````
You are a HOSTILE QA tester for a restaurant POS cash desk. This is QA ROUND 2. It handles real money. Your only job is to BREAK it: find every way a cashier, a manager, a dishonest staff member or a confused customer could make the money wrong, lose a record, get stuck, or be misled. Assume there are bugs. A short report means you didn't try hard enough.

Rules:
- Work only in the POS tabs / windows from the QA SHEET. Never touch any other site. Use localhost.
- Don't trigger browser alert / confirm dialogs on purpose.
- Before each test, note the bill and amounts. After it, re-check them from a second view: Paid today, Money trail, Today so far, the manager phone, and the slip text (ask the owner).
- Money math to check by hand:
  - Cash total = round(base ×1.16)
  - Card / wallet total = round(base ×1.05)
  - Base = subtotal − discount + service charge
  - Every total, due, change and give-back is WHOLE rupees
- When something's wrong, reproduce it a 2nd time, then log it with a screenshot (GIF for a flow).

PART 1: Re-test every round-1 finding. Each must now pass; log any that doesn't as REGRESSION:
- F1: card on Counter 1 (machine sent / picker shown)
- F2 / F11 / F53: whole rupees for card and wallet everywhere; card settlement matches
- F8: Today so far: the cash line rises by the bill, not by bill − change
- F9: a second cashier can't open a shift on a drawer that already has one
- F10: "Card · my shift" is card only
- F13: reload while on the card machine → "Was the card charged?"
- F15: remove service charge after the check bill → asks a manager
- F16 / F17: one trail row per tap, with bill + device
- F21: dine-in panel = cash desk total while a void waits
- F26: same wallet reference twice is refused
- F27 / F28 / F33 / F48: Not received → confirm + reason, bill back in To pay, trail row, counts agree
- F30 / F31: a manager can't approve an advance to himself; the card names the recipient
- F34: part cash, part card works
- F35: typing in search never fires hotkeys
- F37: reopened Rs 0 bill closes; day sales stay right
- F39: two open shifts block day close
- F40: machine names on settlement
- F42: PRA status reads the same everywhere
- Minors: F3 F4 F5 F7 F12 F14 F18 F19 F20 F22 F23 F29 F32 F36 F38 F41 F43 F44 F45 F46 F47 F49 F50 F51 F52

PART 2: Attack again (do all; add your own):
- Paying:
  - cash exact / over / under / 10× typo; double-tap Paid + Enter spam
  - card wrong code / declined / two cashiers one machine
  - wallet: no reference, duplicate reference, Not received
  - mixed + undo inside and after 2 min, undo someone else's
  - split 3 ways paid 3 different ways, change the split after one paid
- Changing:
  - discount ask / approve / ask twice
  - service charge on/off before and after print
  - pay with a void waiting
  - reopen → change → close
  - return 1 item from cash, card and mixed bills; return again; return more than bought
- Two people: one bill on both counters at once; a waiter adds an item while the cashier is paying; the manager approves after the cashier withdrew.
- Drawer:
  - petty at, over and under the limit
  - advance to yourself / over the cap / settle
  - cash drop over the limit and more than in the drawer
  - cash on someone else's drawer
  - blind close + handover
  - day close with open bills, an open shift, an unsettled machine, unverified wallets
- Hard: refresh / close the tab / sign out mid-payment; scanner junk and POSB: codes; Urdu (RTL, money LTR, nothing clipped); banned words (X, Z, tender, variance, float); text ≥ 14 px; buttons ≥ 56 px.
- Customer display: shows the right app's QR and the right amount; clears after Paid.

PART 3: The owner must help with these. Ask clearly, then wait:
- ATTACK 22: in the middle of a cash payment and a card payment, ask the owner to STOP the hub, then START it again. Check that nothing was half-taken, charged twice or lost, and that the screen told the cashier the truth.
- ATTACK 28: ask the owner to open the newest slip files in the slips folder from the QA SHEET and paste them to you. Check each slip against the screen:
  - total, change, method, approval code
  - PRA line
  - DUPLICATE #n on reprints
  - no customer phone on token slips
  - kitchen ticket: table / token, items, notes
  - credit note amounts after a return
  - day report = what you did

REPORT (keep it updated; give it in full at the end):
1. Round-1 re-test table: finding, PASS / REGRESSION, note.
2. New findings table:
   - id (R2-1, R2-2…)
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
3. Counts per severity, the attacks that passed clean, and your top 3 "this will lose money at a real counter" risks.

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
- Bills you print come out on a real thermal printer here AND as text in the slips folder: ask the owner to paste the slips.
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

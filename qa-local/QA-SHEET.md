````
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
- Hub stop / start, a reset or anything on disk: ask the owner. Reset = the owner runs qa-local/qa.sh rush
  (1–2 min, open tabs reconnect; sign in again). After a reset the bill numbers below are the same again.
- Drawer limit (cash to safe / petty tests): ask the owner to run qa-local/qa.sh drawerlimit 20000 — it changes ONLY the drawer
  limit on the running data (no reset, nothing else changed) and the hub has it within about a minute (drawerlimit 100000 puts
  it back). Cash to safe is always in the dock anyway.
- Restart without losing anything (e.g. after a power cut): ask the owner to run qa-local/qa.sh restart. It restarts everything
  the kit runs (hub, device forwarder, slip printers), same data; open tabs reconnect. The owner can paste qa-local/qa.sh health:
  hub, forwarder, printers, LAN address and the hub's clock against the laptop's.
- Printer unplugged / back: ask the owner to run qa-local/qa.sh printer off, then qa-local/qa.sh printer on (no reset). While off,
  bills and kitchen tickets must show "Not printed"; after on, they print. A bill's text copy is "printed" ONLY when the printer
  acknowledged it (-USB.txt; -USB-printed-late.txt when it printed after coming back); otherwise -USB-not-printed.txt.
  A kitchen ticket (or counter slip) the hub could not print gets a -not-printed.txt file at once; when it prints after
  "on", that file becomes -printed-late.txt with the paper's text.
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

PRINTER: no USB thermal printer at set-up: bills go to text only
SLIPS: /home/arslan/pos/qa-local/slips/  (one .txt per printed slip: <time>-<n>-<type>-<bill>.txt)
  all slips in one file, oldest first: qa-local/dump-slips.sh  →  /home/arslan/pos/qa-local/slips-all.txt
SETTINGS: tax by method: Cash 16% · Card · HBL 5% · Card · Meezan 5% · Easypaisa / JazzCash / Bank-Raast 5% (each wallet its own QR)
          card codes: 6 letters / digits · cash rounded to Rs 1 · service charge ON (5%, every bill; a manager removes it per bill)
          check card totals at day close ON · petty limit Rs 5,000 · advance cap Rs 5,000/person/day
          drawer limit Rs 100,000 (mid-round, no reset: qa.sh drawerlimit 20000 — the hub has it within ~1 min; or the lowlimit scenario)

BILLS
  T1               dine-in   paid today (cash)   [QAS000001 · paid Rs 2,108]
  T3               dine-in   paid today (Card · HBL)   [QAS000002 · paid Rs 1,808]
  Token 1          takeaway  paid today (cash)   [QAS000003 · paid Rs 1,681]
  T6               dine-in   paid today (Card · Meezan)   [QAS000004 · paid Rs 2,988]
  Token 2          takeaway  paid today (Easypaisa) — wallet payment verified by Nadia   [QAS000005 · paid Rs 1,235]
  T8               dine-in   paid today (cash)   [QAS000006 · paid Rs 1,304]
  LEC 2210         parking   paid today (Card · HBL)   [QAS000007 · paid Rs 1,180]
  T10              dine-in   paid today (JazzCash) — wallet payment verified by Nadia   [QAS000008 · paid Rs 1,940]
  Token 3          takeaway  paid today (cash)   [QAS000009 · paid Rs 853]
  T13              dine-in   paid today (cash) — receipt reprinted   [QAS000010 · paid Rs 4,312]
  Token 4          takeaway  paid by Easypaisa — To verify   [QAS000011 · paid Rs 1,080]
  Token 5          takeaway  paid by JazzCash — To verify   [QAS000012 · paid Rs 1,952]
  Token 6          takeaway  paid by Bank / Raast — To verify   [QAS000013 · paid Rs 1,599]
  T2               dine-in   bill asked   [due cash Rs 4,422 / card Rs 4,003]
  T7               dine-in   bill asked — check bill printed   [due cash Rs 6,736 / card Rs 6,097]
  T9               dine-in   bill asked — Chai Rs 110: cash total lands on .64 → rounds   [due cash Rs 817 / card Rs 739]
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
  LED 909          parking   pay later, still cooking   [due cash Rs 1,596 / card Rs 1,445]
````

````
QA SHEET:
READ FIRST, before you test or log anything: qa-local/DESK-KNOWN.md and qa-local/DINEIN-KNOWN.md. They list the
by-design rules and the known / post-pilot items. Anything in them is NOT a new finding: log it only if the app behaves
differently from what is written there.

HOW TO USE (demo data only: every login, PIN, code and reference here is a demo value)
- Each port is its own device (its own browser origin). Open its /qa/device URL ONCE, in its own tab or window: it installs that
  device's pre-paired token, then opens the app. After that the plain /staff/ (or /kds/) URL on the same port works. If a tab
  ever shows a pairing screen, open its /qa/device URL again.
- Sign in: tap your name on the roster, type the 4-digit PIN, then Sign in. A listed device shows only its own people.
- Imran's phone: a separate window about 390×844. Approvals and To verify are answered there (never a PIN on the counter).
- Card approval codes: any demo 6 characters (48K291). Wallet references: demo (TXDEMO01, TXDEMO02…). Card methods:
  "Card · HBL", "Card · Meezan" (no card machines in the app).
- The day is NOT started and nobody has a shift (scenario fresh): a manager starts the day, a cashier opens a shift with a float.
- Bills you print go to the slips folder as text (and to a real thermal printer when one is plugged in at set-up). For the slips, ask the owner to
  run qa-local/dump-slips.sh (it writes every slip, oldest first, into qa-local/slips-all.txt) and paste that file.
- Waiters (Bilal, Owais) are the only people listed on Tablet 1 / Tablet 2. A cashier pays on Counter 1 / Counter 2.
- The Pass: the Pass tablet (port 3311), Kashif (role Pass, PIN 9999) marks food Ready there; Imran and Arsalan can too.
- Card methods: "Card · HBL" and "Card · Meezan" (no card machines in the app). Service charge: ON for every bill (5 %); only a
  manager takes it off one bill.
- Hub stop / start, a reset or anything on disk: ask the owner. Reset = the owner runs qa-local/qa.sh fresh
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

RE-TESTS FROM QA11 (QA12 could not run them). Do each one; log PASS / FAIL with the bill numbers.
R11-3  Done screen: a tap stops the jump.
  1. Have at least 2 open bills on the counter. Pay one by card (Card · HBL, code 48K291).
  2. The done screen shows and counts down to jump to the next bill. Tap the BILL AREA (the left side, not the right panel).
  3. Must: the jump stops and the done screen stays. Repeat with a typed key instead of a tap: it stops too.
R11-4 / R11-5  After-close "Not received" (Money trail + day report).
  1. Day 1: pay a bill by Easypaisa (reference TXDEMO11). Do NOT verify it: it stays "To verify".
  2. Close the day (it is carried). Then, on Imran's phone, mark that wallet payment "Not received" and TYPE A NOTE.
  3. Must (Money trail): the row reads "After close · <reason> · <your note>" (the note kept).
  4. Must (the day report on the phone): "Wallet not received (1) marked by Imran"; never "asked Sana, approved Imran".
R11-7  A PAID kitchen ticket's READY BY = the time it fired.
  1. Tablet: a table with a held line (e.g. Naan held), the rest sent. Ask for bill, pay it at the counter.
  2. Paying fires the held line: a kitchen ticket marked PAID prints.
  3. Must: that ticket's READY BY = the time on the ticket (when it fired), not a later time. Check it in the slips dump.
R11-8  Between days: no "Bills didn't load"; carried wallets say where they came from.
  1. Leave a wallet payment To verify, close the day, start the next day (same date).
  2. On Imran's phone open Manager tools. Must: no "Bills didn't load" (if it shows, Try again must clear it).
  3. Must: the carried wallet payment says "To verify · from DR-000n" (the DR number, since both days share a date).
R11-9  A check bill that prints late shows the current amount.
  1. A dine-in table with food. Ask the owner to PULL THE USB PRINTER'S CABLE (check bills print there).
  2. Print the check bill: it shows Not printed. Then add an item on the tablet (the bill changes).
  3. Ask the owner to plug the cable back in. The check bill prints late.
  4. Must: either the paper shows the CURRENT amount, or the desk AND the tablet tile say "Old amount — print again".
     Printing it again clears that. The tablet chip must never just say "Check bill printed" for an old amount.

QA SHEET — QA Desi Restaurant (DEMO DATA, DEMO PINS ONLY)   scenario: fresh
Reset / scenarios: qa-local/qa.sh fresh | ready | rush | lowlimit | dayclose    stop: qa-local/qa.sh stop
No reset: qa-local/qa.sh restart (stop + start the hub, same data)  ·  qa-local/qa.sh drawerlimit 20000 (back: drawerlimit 100000)

DEVICES (open each URL once; it installs that pre-paired device in that origin, then opens the app)
  Counter 1       http://localhost:3301/qa/device   — shared kiosk (everyone signs in); its drawer is the scenarios' drawer
  Counter 2       http://localhost:3302/qa/device   — listed kiosk: Nadia (manager answers), Ali, Zain, Arsalan
  Tablet 1        http://localhost:3303/qa/device   — waiter tablet (Bilal, Owais)
  Tablet 2        http://localhost:3304/qa/device   — waiter tablet (Bilal, Owais)
  Imran phone     http://localhost:3305/qa/device   — Imran's own phone: the approver (open it on a real phone on the same Wi-Fi)
  Kitchen screen  http://localhost:3306/qa/device   — kitchen screen of the Karahi station
  Pass tablet     http://localhost:3311/qa/device   — the Pass (assembler): Kashif; Imran, Arsalan too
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
  Kashif   Pass         9999

PRINTER: bills you print now come out on the USB thermal printer (the scenario's seeded history went to text only)
SLIPS: /home/arslan/pos/qa-local/slips/  (one .txt per printed slip: <time>-<n>-<type>-<bill>.txt)
  all slips in one file, oldest first: qa-local/dump-slips.sh  →  /home/arslan/pos/qa-local/slips-all.txt
SETTINGS: tax by method: Cash 16% · Card · HBL 5% · Card · Meezan 5% · Easypaisa / JazzCash / Bank-Raast 5% (each wallet its own QR)
          card codes: 6 letters / digits · cash rounded to Rs 1 · service charge ON (5%, every bill; a manager removes it per bill)
          check card totals at day close ON · petty limit Rs 5,000 · advance cap Rs 5,000/person/day
          largest discount 20 % of the bill (max_discount_pct; the same cap on every path, own PIN or manager)
          Counter station is "Ready at once" (is_counter): Chai / Kashmiri Chai are done the moment they are sent
          drawer limit Rs 100,000 (mid-round, no reset: qa.sh drawerlimit 20000 — the hub has it within ~1 min; or the lowlimit scenario)
````

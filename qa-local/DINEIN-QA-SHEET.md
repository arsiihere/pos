```
DINE-IN QA SHEET — QA Desi Restaurant (DEMO DATA, DEMO PINS ONLY)   scenario: dinein, seeded 20:12:49
Commands: qa-local/qa.sh dinein (RESET + re-seed)  ·  qa-local/qa.sh restart (hub stop + start, NO reset)  ·  qa-local/qa.sh stop
          qa-local/qa.sh prompt-dinein (this sheet, localhost URLs)  ·  qa-local/qa.sh sheet (this sheet, LAN URLs)  ·  qa-local/dump-slips.sh

DEVICES (open each URL once; it installs that pre-paired device in that origin, then opens the app)
  Counter 1        http://localhost:3301/qa/device            cashier kiosk, everyone; Sana's shift + drawer (pays the bills)
  Customer display http://localhost:3301/staff/#/customer-display 2nd window of the Counter 1 origin
  Tablet 1         http://localhost:3303/qa/device            Bilal (Main + Family zones) — Bilal is SIGNED IN here (holds T3's lock); listed: Bilal, Owais
  Tablet 2         http://localhost:3304/qa/device            Owais (Upper zone); listed: Bilal, Owais
  Imran's phone    http://localhost:3305/qa/device            Imran, manager: approvals, force-release a lock, force-move a table
  KDS Karahi       http://localhost:3306/qa/device            station Karahi (Karahi items)
  KDS BBQ          http://localhost:3307/qa/device            station BBQ (BBQ items, fish, wings)
  KDS Tandoor      http://localhost:3308/qa/device            station Tandoor (naan, kulcha — batch station)
  KDS Handi        http://localhost:3309/qa/device            station Handi (handi, daal, breakfast)
  KDS Drinks       http://localhost:3310/qa/device            station Drinks (Fresh Lime, Mint Margarita)
  Pass tablet      http://localhost:3311/qa/device            the Pass (assembler): Kashif; listed: Kashif, Imran, Arsalan
  Counter 2        http://localhost:3302/qa/device            listed kiosk: Nadia, Ali, Zain, Arsalan; hub admin: http://localhost:3302/admin
  Owner app        http://localhost:4300/owner/               owner@qa-desi.test / qa-desi-demo-1
  Control          http://localhost:3399/                     cut / restore one device's network (offline tests)
  Counter items (Raita, Salad, soft drinks, chai, lassi, desserts) are served from the counter at once: no kitchen screen.

PEOPLE (name — role — PIN — team / zones)
  Arsalan  Owner        1111
  Imran    Manager      2222   lead of Bilal
  Nadia    Manager      3333   lead of Owais
  Sana     Cashier      4444   
  Ali      Cashier      5555   
  Zain     Cashier      6666   
  Bilal    Order taker  7777   team Imran (reports to Imran); zones Main + Family
  Owais    Order taker  8888   team Nadia (reports to Nadia); zones Upper
  Kashif   Pass         9999   
  Teams are the reports-to tree (no team entity in 01b): Bilal → Imran, Owais → Nadia. Assignments are per zone (02a / 01b B-2).

FLOOR (as seeded; bill so far incl. 5% service charge and tax: cash 16% / card 5%)
  zones: Main = Main Hall T1–T7 · Upper = Upper Hall T8–T14 (+ T15 archived) · Family = Family Hall Family 1–2
  T1        Main     4 seats  eating — round 2 cooking   holder: Bilal   [cash Rs 4,263 / card Rs 3,859]
              hub now: ORDERED, holder Bilal, locked by Bilal
              round 1 (cooked, served): 1 × Chicken Karahi — Half (Hot), 4 × Naan (Add butter), 1 × Raita, 2 × Soft drink
              round 2 (cooking): 1 × Seekh Kabab ×6 (Extra chutney), 2 × Garlic Naan
              note: CALL WAITER (water) raised by Sana at the counter → Bilal; it closes by itself after 5 min
  T2        Main     4 seats  eating — HELD round not sent   holder: Bilal   [cash Rs 2,205 / card Rs 1,996]
              hub now: ORDERED, holder Bilal, locked by Bilal
              round 1 (cooked, served): 1 × Daal Mash, 2 × Roghni Naan, 2 × Lassi — Sweet
              round 2 HELD (on the bill, not sent to the kitchen): 2 × Kheer, 1 × Gulab Jamun ×2
  T3        Main     4 seats  seated, LOCKED by Bilal on Tablet 1   holder: Bilal
              hub now: SEATED, holder Bilal, locked by Bilal
              nothing ordered yet
              note: test it FIRST from Tablet 2 (Owais) or Counter 1: ANY sign-in on Tablet 1 ends Bilal's seeded session and releases ALL his locks (T1, T2, T3, T4, T5, Family 1). Re-make: Bilal on Tablet 1 opens T3. Lock timeout 30 min; idle sign-out 15 min
  T4        Main     4 seats  ordered — cooking   holder: Bilal → Owais (handover PENDING: Owais accepts / declines)   [cash Rs 6,845 / card Rs 6,196]
              hub now: ORDERED, holder Bilal, locked by Bilal
              round 1 (cooking): 1 × Mutton Karahi — Full (Medium), 4 × Roghni Naan, 2 × Mint Margarita
  T5 + T6   Main    10 seats  MERGED — food READY at the Pass, not served   holder: Bilal   [cash Rs 4,860 / card Rs 4,399]
              hub now: ORDERED, holder Bilal, locked by Bilal
              round 1 (ready to serve): 1 × White Karahi (Mild), 2 × Chicken Tikka (Extra onions), 6 × Naan, 4 × Fresh Lime
  T7        Main     6 seats  FREE   holder: —
  Family 1  Family  10 seats  eating (large party, 10)   holder: Bilal   [cash Rs 15,225 / card Rs 13,781]
              hub now: FOOD_ON_TABLE, holder Bilal, locked by Bilal
              round 1 (cooked, served): Fish (per kg) 1500 g, 1 × Mutton Karahi — Half (Hot), 1 × Chicken Karahi — Full (Mild), 10 × Roghni Naan, 4 × Lassi — Salted, 4 × Fresh Lime
  Family 2  Family  12 seats  FREE   holder: —
  T8        Upper    4 seats  ordered — RUNNING LATE   holder: Owais   [cash Rs 1,096 / card Rs 992]
              hub now: ORDERED, holder Owais, no lock
              round 1 (cooking on the BBQ screen since the seed, 1-min item, never bumped): 1 × Chicken Wings ×6 (Less spicy)
              note: red late on the BBQ KDS ~1 min after the seed; the late alert (slip warning) reaches Owais ~2 min after the seed (T1 and T4 get one too: their cooking rounds pass their target)
  T9        Upper    4 seats  BILL ASKED — check bill printed (by Bill asked)   holder: Owais   [cash Rs 4,604 / card Rs 4,167]
              hub now: BILL_REQUESTED, holder Owais, no lock
              round 1 (cooked, served): 1 × Chicken Karahi — Full (Medium), 6 × Naan, 2 × Raita, 4 × Soft drink
  T10       Upper    4 seats  NEEDS CLEANING (paid in cash by Sana)   holder: Owais   [paid Rs 1,937]
              hub now: NEEDS_CLEANING, holder Owais, no lock
              round 1 (served, paid): 1 × Chicken Handi (Medium), 3 × Naan, 1 × Mineral water
  T11       Upper    4 seats  ordered — cooking   holder: Owais   [cash Rs 706 / card Rs 639]
              hub now: ORDERED, holder Owais, no lock
              round 1: Fish (per kg) (WAITING FOR WEIGHT), 1 × Daal Chana, 3 × Kulcha
              note: the fish line waits for a weight: a cashier (Sana) weighs it (set-line-weight; order takers cannot)
  T12       Upper    6 seats  FREE   holder: —
  T13       Upper    6 seats  FREE   holder: —
  T14       Upper    8 seats  FREE   holder: —
  T15       Upper    4 seats  ARCHIVED (owner app) — must not show anywhere   holder: —
  Mergeable: any two tables (no adjacency rule); merging another waiter's table needs the force-release permission (manager).

MENU (Rs, before tax; station; modifiers; stock)
  Paye                     650                        Handi                             available
  Beef Nihari              750                        Handi                             OFF (86, hub admin: Arsalan)
  Halwa Puri               450                        Handi                             available
  Chicken Karahi — Half    1,450                      Karahi   Spice level              available
  Chicken Karahi — Full    2,700                      Karahi   Spice level              available
  Mutton Karahi — Half     2,400                      Karahi   Spice level              available
  Mutton Karahi — Full     4,600                      Karahi   Spice level              available
  White Karahi             1,650                      Karahi   Spice level              available
  Seekh Kabab ×6           1,100                      BBQ      BBQ extras               available
  Chicken Tikka            650                        BBQ      BBQ extras               available
  Malai Boti               950                        BBQ      BBQ extras               available
  Reshmi Kabab ×6          1,200                      BBQ      BBQ extras               available
  Chicken Boti             900                        BBQ      BBQ extras               available
  Daal Mash                450                        Handi                             available
  Daal Chana               400                        Handi                             available
  Chicken Handi            1,350                      Handi    Spice level              available
  Mix Sabzi                450                        Handi                             available
  Naan                     40                         Tandoor  Naan                     available
  Roghni Naan              80                         Tandoor  Naan                     available
  Garlic Naan              120                        Tandoor                           available
  Kulcha                   60                         Tandoor                           available
  Raita                    120                        Counter                           available
  Salad                    150                        Counter                           available
  Lassi — Sweet            250                        Counter                           available
  Lassi — Salted           250                        Counter                           available
  Soft drink               150                        Counter                           available
  Mineral water            120                        Counter                           available
  Chai                     110                        Counter                           available
  Kashmiri Chai            180                        Counter                           available
  Kheer                    250                        Counter                           available
  Gulab Jamun ×2           200                        Counter                           available
  Fresh Lime               200                        Drinks                            available
  Mint Margarita           350                        Drinks                            available
  Fish (per kg)            3,200/kg (weighed, g)      BBQ      BBQ extras               available
  Chicken Wings ×6         900                        BBQ      BBQ extras               available
  Modifier groups (optional, 0 to max): Spice level: Mild / Medium / Hot · BBQ extras: Extra chutney +50 / Extra onions / Less spicy · Naan: Add butter +20
  Counter = ready at once (serve now). Everything else is timed by the engine (sync: a table's round lands together).

SETTINGS that matter
  Service charge 5% ON for every bill (a manager removes it per bill) · tax by method: Cash 16% · Card · HBL / Card · Meezan / wallets 5%
  Cash rounded to Rs 1; card and wallet totals whole rupees
  Table lock timeout 30 min (QA kit; product default 10 min); a lock also ends with its session; manager: force release
  Handover: the holder asks a signed-in waiter; the receiver accepts / declines; reminder at 60 s, the sender's lead told at 120 s; never expires
  Call waiter: to the table's team (minus the caller), closes by itself after 5 min
  Running late: the KDS shows red "late" past the planned ready time; the late alert (slip warning) fires 2 min over the target (slip threshold, default)
  Pass: Kashif marks Ready; the waiter serves (Served) · kitchen tickets print per station on each fire (kitchen printer :9302 → slip files)
  Slips: /home/arslan/pos/qa-local/slips/ (kitchen tickets, check bills, receipts as text)
```

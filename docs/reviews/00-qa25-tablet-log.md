# QA25 · waiter Bilal · Tablet 1 (real TCL tablet, app 0.1.48)

17:55 · — · device tester online; checking the tablet, waiting for the day to start
17:56 · — · signing in as Bilal on Tablet 1 (app)
17:56 · — · signed in as Bilal. WAITING: day start (tablet shows 'Day not started'). Measuring layout meanwhile
17:56 · — · layout check in landscape (still waiting for day start)
18:03 · — · day is open on the tablet. Starting service: seating T1
18:04 · T1 · tap T1 tile (seat, 2-round table)
18:04 · T1 · 3 guests, ordering round 1: Paye + Halwa Puri
18:05 · T1 · send round 1 (Paye, Halwa Puri)
18:05 · T2 · seat 2 guests, round 1 with a kitchen note
18:06 · T2 · send round 1: Chicken Karahi Half Medium (note 'Less oil, no green chilli') + Chicken Tikka
18:06 · T3 · seat 2, build a round and HOLD it
18:07 · T3 · HELD round 1 (Daal Mash, Mix Sabzi) as 'Keep it for T3' — not sent yet
18:07 · T6 · seat 8, family order 9+ dishes incl. Handi + Tandoor
18:10 · T6 · send family round: 11 lines/14 items (Mutton Karahi Full, White Karahi, Seekh, Malai Boti, Reshmi, Chicken Boti, Chicken Handi, Daal Chana, 4 Naan, Garlic Naan, Roghni) — Pass card will have 11 rows (QA24-1 retest)
18:10 · T4 · seat 2, quick order (for Ask for bill + new bill later)
18:11 · T4 · FOUND: category chips Sides/Drinks/Desserts cut off in portrait, row won't swipe; trying Search
18:11 · T4 · FOUND: Android Back on the order screen closed the app (home screen). Reopening; checking the T4 cart
18:12 · T3 · app restart lost the held T3 draft + T4 cart; redoing T3 held round
18:13 · T3 · held round resumed via '1 order not sent · Resume' banner, sending it now (Daal Mash, Mix Sabzi)
18:13 · T4 · seat 2 again, Chai x2 + Kashmiri Chai + Halwa Puri
18:14 · T2 · note: Bilal's tablet got 'ACTION Token 3 Bag ready — hand over at the counter' (takeaway) at 18:14
18:14 · T1 · got 'Food handed to you · T1'. Checking tile/sheet/Needs you, then Served all
18:15 · T1 · Served all 2 to T1 (Paye, Halwa Puri) — after Pass handed over
18:16 · T1 · Add round 2 (landscape)
18:16 · T1 · FOUND: landscape item dialog clips Spice level (can't pick Mild/Medium/Hot). Sending round 2: Chicken Karahi Half (no spice)
18:17 · T2 · Chicken Tikka 'Ready at the Pass' -> tapping 'Served (I took it)'
18:18 · T1 · comp request on served Paye
18:19 · T1 · WAITING: comp request T1 Paye Rs 650, reason Quality — please approve on Imran's phone
18:20 · T6 · FOUND MAJOR: table sheet doesn't scroll (tv__b overflow hidden) — T6 lines 5-11 unreachable. Void request on Malai Boti (row 4) instead
18:21 · T2 · WAITING: void request T2 Chicken Karahi Half (printed, cooking) Rs 1,450, reason Customer changed mind, Wastage — please answer on Imran's phone
18:22 · T1 · WAITING: comp request (a) T1 Chicken Karahi Half Rs 1,450, reason Late (sent 18:22; Halwa Puri's Comp button was hidden under the action bar so used the karahi)
18:23 · T5 · seat 2, build round (Beef Nihari + Halwa Puri) for the Wi-Fi off test
18:23 · T5 · Wi-Fi OFF 60 s now; the tablet taps Send to T5 itself ~5 s after Wi-Fi drops (offline send test)
18:25 · T5 · NEED NEW PORT — adb did not come back after Wi-Fi off (wireless debugging port changed?). Waiting
18:54 · T5 · adb back on :40069; checking T5 offline send
18:57 · T5 · adb back (port 42043). Checking T5 offline send
18:58 · T5 · result: offline send on a not-yet-seated table was blocked ('Needs the hub to seat T5', Send disabled) while banner said 'Send still works — it waits here'
18:58 · T1 · day is closed; serving T1/T3/T6 which show 'With you'
18:59 · T1 · Served all 1 to T1 (Chicken Karahi, handed by Pass)
19:00 · T3 · Serve button (2 ready) opened nothing in landscape; using Served all 2 to T3
19:02 · T6 · Served all 14 to T6 (family table, all handed by the Pass)
19:02 · T6 · Start a new bill on paid T6 (look only; day closed, won't send)
19:02 · — · sleep test: screen OFF for 5 min (18 day closed, nothing pending)
19:10 · — · woke after ~8 min: still signed in, Live, no stale state. Switching to Urdu
19:11 · — · switched to اردو (only reachable from landscape header menu; button 53x40 dp). 10 min Urdu work
19:15 · — · Urdu pass done (floor, sheets, order screen, item dialog, leave guard, inbox, takeaway, parking, person menu); back to English
19:15 · — · Bilal signing out — device tester done
19:17 · — · DONE. Report: qa-local/slips/device/qa25-device-report.md (0 BLOCKER, 6 MAJOR, 12 MINOR, 7 NIT). Bilal signed out.

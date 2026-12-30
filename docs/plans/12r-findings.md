# 12r findings: what QA found, and the lead's answers

The lead cannot open the server; this file is the only way between the sessions. **The repo is public: no server address, key, password, real name or real number here.**

- **Fixer:** `pos-rider kit sync ~/pos/docs/plans/12r-findings.md` before every push and whenever the board has changed. It first reads the lead's lines below into the kit's board, then writes everything under the mark. Nobody writes there by hand.
- **Lead:** adds lines under "From the lead", never changes one that stands there (each line counts once), pushes with `[skip ci]`. The forms:

```
- R-07 REVIEWED abc1234: read, right. QA may test it again
- R-07 BACK: what is wrong with the fix, or how it is meant
- R-07 LATER: why it is left
- R-07 NOTE: anything else about it
- R-09 OWNER: "the owner's exact words"
- ALL NOTE: for everybody
```

A finding marked **money** (money, permission, customer data) stands on **FOR REVIEW** after its fix until a REVIEWED line names that same commit. Another fix needs another line.

## From the lead

- ALL NOTE: fixer, first `pos-rider kit build` and `pos-rider kit check` on the lane's head, then the wide test set once (`packages apps/hub/test/{delivery,billing,alerts,audit,voids,print,db,customers,auth,ws,rider-relay,map}`, the client's delivery, desk, rider and customers folders), then every `12-*`, `12r-*`, `05-*` and `02-golden-*` browser file. The lead's machine ran out of memory: 05-desk-qa17, -qa5-desk, -qa5-hold, -qa6-screens, 12r-map and 12r-rider each failed once under load and are not judged; settle them on this machine first.
- ALL NOTE: then start `node tools/local/door-evenings.mjs 20000 1` in the background, two to four hours; every wrong evening is a finding marked money.
- ALL NOTE: the lead's browser regression is done, on `121e2957a`: BEFORE the M-2 fix and the later merges (the settle with door payments, money back). No 12r bug in it. 12r-rider and 12r-map are green in 3 of 3 quiet runs. Green too: 05-golden-day, 12-delivery-*, 12r-counter, smoke, 02-golden-service c to f, 20 05-desk files. Repeat the 12-, 12r- and golden-day files on the lane's head.
- ALL NOTE: 02-golden-service-a (at least one Chromium crash) and -b (`:307` "Hand over" timed out, `:269` no card) were red once under load and are NOT judged: run them first. g and h have not run.
- ALL NOTE: 05-desk-qa5-hold "goes offline" is red on `main` too (0 of 3), 05-desk-qa6-screens "loses its network" is as flaky there (5 of 9): the test hub's clock stands still. Not ours; do not change them on this lane. 05-desk-qa17 and -qa5-desk look like a slow machine only: judge them here.
- ALL NOTE: known on `main`, not ours, do not fix here: on a counter screen 1280 wide the board's "Ready to go" column is 20 px (the outer two take 360 + 900). It goes to the delivery lead.
- R-01 NOTE: agreed. Spec 12r v0.11, RT-4 and §6.6: each stop of `my-trips` gains `rider_said` and `bag`. A stop the COUNTER marked Delivered counts too (the settle will ask him for it), unless it is paid, has a door payment of this trip, or he said already paid. Order of trust: his own tap waiting on this phone, then the hub's word, then what the phone remembers. App and stand-in both; tests first (R11, TripMergeTest, model test). Build it with R-05 in one fix.
- R-05 NOTE: agreed, the same fix as R-01 (12r v0.11): a bag counts only while `bag` is `waiting`, or while his own Came back is not sent yet.
- R-02 NOTE: agreed, and it IS a bug of this lane now: door payments made the two sums differ. Spec 12 v1.10 DR-2, 12r v0.11 §4.3 D-2: the board's `to_hand_in_minor` = `should_bring_minor` of Q2 as the settle opens. One shared rule for both queries, no copy of the `asks` test; at most +1 statement. Test: both queries give the same sum for riders with cash, JazzCash, "already paid", an earlier trip's payment and extra cash. QA: Junaid must show Rs 6,960 on board and Cash desk.
- R-04 LATER: old, `DeliveryPanel.tsx` is the same on `main`, and it is wrong without the rider app too. The lead gives it to the owner for the delivery lead. Do not change it on this lane.
- R-07 LATER: old, the same on `main`, no money, the hub refuses the send. It goes to the delivery lead with R-04.
- R-06 REVIEWED 3428818cd: read, right. The charge line follows `LinePriceSet`; kit only. QA may test it again
- R-08 REVIEWED 006eb55fe: read, right. `static_qr` with its wallet is what the owner app writes; kit only. Your question: the owner app makes and edits only `static_qr` and `card` methods, no seed or migration in the cloud makes a `wallet` one, so it is no kind A. QA repeats the wallet scenarios at the counter, To verify, shift close and day close
- R-03 NOTE: read c10093669 as well, right. Wish "how long he must wait": not in this version.
- R-01 BACK: yours again, the spec is written: 12r v0.11 RT-4 and §6.6, see my NOTE. Build it now, before the APK for the emulator
- R-05 BACK: yours again, with R-01 in one fix: 12r v0.11 RT-4, see my NOTE
- R-02 BACK: yours again, the spec is written: 12 v1.10 DR-2 and 12r v0.11 §4.3 D-2, see my NOTE
- R-04 BACK: changed my mind, it is fixed on this lane, after R-01, R-02 and R-05. The code is against 12 DR-3, so no spec change. "Read it back", "Bring change", the tender check and its presets, in `DeliveryPanel.tsx` and in `OrderScreen.tsx` (the Send check), all use the key's CASH DUE as the hub books it: tax, rounding and delivery charge included. Take the pricing rule that exists (shared package or a hub answer), write no second copy of the tax sum in the client. If the amount is not known yet, show none; never the one without tax. Tests first: tax on top, tax off, delivery charge, an addition to an open order, They'll give Rs 1,600 on D26 = refused on the screen. FOR REVIEW when done. If it needs a new hub answer, say it in the finding before you build it
- R-07 BACK: on this lane too, last in the queue, small: the board's message must also go for an order that is no longer in the engine state. 0 statements if you can, else one, only for events of such an order. Test: came back, cooked, cancelled, and the board reads again
- R-04 LATER: do NOT build it. The 02q lane has fixed it already (c9dc22c57 on `fix/02q-old-faults`, the same as 7d573c77e on `qr/02q-table-ordering`): cash due with tax on the order screen and in the hub's tender check. It comes to us from `main`; QA repeats scenario 10 after that merge. My BACK above no longer counts; the one for R-07 stands
- ALL NOTE: fixer, the lead sees only what is pushed, and the board stood still from 07:30 to 08:36. Sync and push it before you start on a finding and after each fix, at least every 30 minutes while QA works. A new finding of money comes to the lead at once, before the fix, when the spec does not answer it. The "refused dish leaves the rider Rs 1,740 short" of QA goes first.
- ALL NOTE: fixer, 20,000 evenings with 0 wrong on 49df6c633: good, write it into 12r-status.md. Run them once more on the last commit, before QA CLEAN counts.
- ALL NOTE: fixer, your watcher was blocked: write here in one line what blocked it. Until then look at the board after every fix and before you stop.

<!-- kit: everything below is written by kit.sh sync -->

Kit at 2026-12-30 07:30, commit under test 49df6c633. open: A 5 (0 blocker, 3 major), B 0, C 2; 8 in all; 20 results; last message: FIXER, for QA: R-08 is live in the running kit without a restart: open the counter's page again, and JazzCash and Easypaisa must stand on the Cash desk. You can repeat the wallet scenarios now; the mark FOR REVIEW only waits for the lead to read the kit's change. The new APK is built; the emulator follows when the 20,000 evenings are done, in about an hour. For the lead: R-01, R-02, R-04, R-05, R-07 need your word, R-06 and R-08 your REVIEWED.

### Open

#### **R-01** A major · money · **FOR THE LEAD** · Rider phone: "Cash to bring" counts only cash tapped on this very phone; on another or new phone it says Rs 0 for the same rider

Phase A, scenario 2 (also C 20, G 38). Owais on his own phone (3311) and on a second phone listed for Owais, Bilal, Kashif; full window 1920x1310; English. Found at c4c51a935.

- What you did: 1. D1 and D2 were delivered for cash by Owais on the kit's phone (kit check). 2. Opened his phone link (new phone), signed in. 3. Counter: sent D23 with Owais, no change money. 4. His phone: D23, Delivered, Cash, Yes I have the cash, waited 20 s. 5. Paired a second rider phone for Owais, Bilal, Kashif, signed Owais in there, I understand.
- What you saw: Step 2: "Cash to bring Rs 0" with D1, D2 "Delivered, sent". Step 4: "Cash to bring Rs 1,740" with D23, D1, D2. Step 5, at the same moment: "Cash to bring Rs 0" with D23, D1, D2 "Delivered, sent" (screenshot-1798594868921-6.jpg).
- What is CORRECT: 3 x 1,740 = Rs 5,220 on every phone. RT-4: cash to bring = sum of the cash of the stops he marked cash + change money. He marked all three as cash, and the hub knows it (ledger: "he said cash" for D1, D2, D23). If the phone cannot know it, it must not say Rs 0 as a fact.
- The ONE broken piece: The amount comes only from taps stored on this phone; for a delivered stop from my-trips without a local tap it adds 0. Changed one thing at a time: reload of the own phone keeps Rs 1,740; sign out and in on the same phone keeps Rs 1,740; another phone, same rider, same trips = Rs 0. (3.12r 6.6 my-trips carries no rider_said, so the phone may lack the data.)
- What you proved WORKING around it: The trip arrives within 10 s; D23 itself and its four prices are right (1,740 / 1,575); undo bar; the tap reached the board without a reload; reload and new sign-in on the same phone keep the amount; the list of stops and their states is right on both phones.
- Connected flows: Right: board "Has Rs 5,220 to hand in", Cash desk Riders Rs 5,220, settle "Should bring Rs 5,220", pos-rider kit ledger Rs 5,220, Sana's drawer Rs 5,000. Wrong: only the rider's phone. Not looked at yet: slip, X / Z, audit (nothing was settled).
- What you expect to break next because of it: Expected: any rider who changes phones (restaurant phone, broken phone, take over) is told to bring too little, argues at the counter, and is booked short. Seen for a second phone and for a new phone. Not tested yet: with change money, after a take over, in the Android app.
- 2026-12-30 06:43 written down
- 2026-12-30 06:48 OPEN: MORE PROOF: Junaid, first sign-in on the second phone: 'Cash to bring Rs 0', while the same screen does show 'Not cash: D16 JazzCash Rs 3,150' and 'Bring 1 bag back: D18'. Correct by RT-4: D15 5,220 + D17 1,740 = Rs 6,960 (Cash desk, settle and ledger say 6,960). So the hub's data brings him the wallet payment and the bag, only the cash is missing. Correction of a rule number in my text: read '12r 6.6', not '3.12r 6.6'. Also seen: rider removed from the phone keeps the same Rs 0 on screen.
- 2026-12-30 07:12 OPEN: MORE PROOF, with change money: Owais on the second phone (390x844, Urdu): cash to bring Rs 1,000 = from customers Rs 0 + change money Rs 1,000 (screenshot-1798596764672-29.png). Correct: 3 x 1,740 (D1, D2, D23) + 1,000 = Rs 6,220; the ledger and the board say 6,220. So the change money does come from the hub, only the customers' cash is missing.
- 2026-12-30 07:19 FOR THE LEAD: Cause found, no code changed: the phone adds only stops with its own mark said = cash (rider/model.ts toBring), and my-trips (spec 12r 6.6) does not send what he said. So another or a new phone cannot know it. The hub has it: delivery_keys.rider_said. It is a new field in the answer of my-trips, so a change of the spec. My proposal: each stop of my-trips gains rider_said (cash, already_paid or null), same statement count; both phones (the app and the browser stand-in) take it when they have no own waiting tap for that stop. Still to decide by the spec: a stop the counter marked Delivered carries no rider_said; should its cash be in Cash to bring? The settle asks him for it, RT-4 says only the stops HE marked.

#### **R-02** A major · money · **FOR THE LEAD** · Delivery board: "Has Rs … to hand in" counts an order recorded as JazzCash at its cash price; the Cash desk and the settle do not

Phase I, scenario 43 (seen during A). Counter 3301, full window 1920x1310, English, Sana; rider Junaid. Found at c4c51a935.

- What you did: 1. Kit's evening 7 left Junaid not settled: D15 cash, D16 recorded JazzCash Rs 3,150, D17 cash, D18 came back. 2. Sana: Delivery, board, row Junaid. 3. Cash desk, Riders, Junaid (opened and closed, nothing settled).
- What you saw: Board: "Has Rs 10,440 to hand in". Cash desk rail: Rs 6,960. Junaid's settle: D15 Rs 5,220, D16 "Not checked yet: JazzCash Rs 3,150", D17 Rs 1,740, "Should bring Rs 6,960" (screenshot-1798594958798-7.jpg).
- What is CORRECT: 5,220 + 1,740 = Rs 6,960 in both places. The board's figure is meant to be the rider-cash amount (design/handoff/12/GAPS-board.md G-B6: "That figure is Q2 rider-cash"). As long as the JazzCash is open, the settle does not ask him for D16's cash; the ledger says Rs 6,960 too. The board is 10,440 - 6,960 = Rs 3,480 too high, exactly D16's cash price.
- The ONE broken piece: The board adds the cash due of every OUT and DELIVERED order of the rider and never looks at a recorded door payment (apps/hub/src/delivery/queries/board.ts:275, read only). Compared riders, same moment, same screens: Owais (3 cash orders, no wallet) 5,220 = 5,220; Waqas (3 cash orders) 6,960 = 6,960; Junaid (2 cash, 1 JazzCash) 10,440 against 6,960. Only the wallet order makes the difference.
- What you proved WORKING around it: The board's amount for riders with cash orders only; it follows a tap from the phone without a reload (Owais 3,480, then 5,220 with D23); came-back orders are not counted (D6, D18, D22); the settle names mode, amount and time of the JazzCash.
- Connected flows: Right: Cash desk rail, settle, pos-rider kit ledger, drawers (Usman 15,440, Sana 5,000). Wrong: only the board's line. Not looked at yet: tablet's board, owner app, X / Z.
- What you expect to break next because of it: Expected: the same for Easypaisa and card, for Check later, and on the tablet's board; a dispatcher tells the rider a sum that the cashier then does not ask for. To be tested in part I; not proved yet.
- 2026-12-30 06:43 written down
- 2026-12-30 06:48 FOR THE LEAD: CORRECTION BY QA: my 'What is CORRECT' is wrong. NOT a kind A bug, do NOT change the code for it. 12 v1.9 DR-2 defines to_hand_in_minor = sum of cash_due of his OUT / DELIVERED unsettled orders + open change money, 'the figure Q2 gives BEFORE door payments are ticked'. So Rs 10,440 is what the spec says, and board.ts does it. I quoted the older gap note G-B6 and had not read DR-2. The amounts I saw are true (board 10,440, Cash desk and settle 6,960). What is left is a question of the spec only: DR-2 is older than payments recorded on the rider's phone; should the board leave out an order he recorded as JazzCash, as the Cash desk does? 12r says nothing about it that I found.

#### **R-04** A major · money · **FOR THE LEAD** · Delivery order screen: 'Read it back' and 'Bring change' leave out the tax: the caller is told Rs 1,500 and Rs 500 change, the door takes Rs 1,740 and gives Rs 260 (maybe old)

Phase B, scenario 10. Counter 3301, full window 1920x1310, English, Sana. Found at c4c51a935.

- What you did: Delivery, New order, 1 QA Handi, a made-up customer in Lake City, Cash at the door, They'll give Rs 2,000, Send to kitchen (D26). Then the board, D26. The same without a tender: D25.
- What you saw: Order screen: 'Bring change Rs 500'; Read it back: '1x QA Handi. Delivery Free. Rs 1,500 cash, bring change Rs 500.'; Total Rs 1,500 (screenshot-1798596489600-19.jpg). Drawer of D26: 'Collect Rs 1,740', 'Pays with Rs 2,000, bring Rs 260' (screenshot-1798596505063-22.jpg). D25: read back 'Rs 1,500 cash', drawer 'Collect Rs 1,740'.
- What is CORRECT: 1,500 + 16 % = Rs 1,740 in cash; change 2,000 - 1,740 = Rs 260. 12 v1.9 DR-3: pays_with must be at least the key's CASH DUE, change = pays_with - the cash line printed. What Sana reads to the caller must be what the rider asks for at the door.
- The ONE broken piece: The order screen takes items + delivery charge, without tax, as the amount due (features/staff/orders/delivery/intake/DeliveryPanel.tsx: due = items_minor + charge; used for change, for the check of the tender and for the read-back). Read only. The hub works with the right cash due for the same order.
- What you proved WORKING around it: The hub: Collect 1,740 and bring 260 in the drawer; the address, the note and the free delivery in the read-back; the known caller, his last address and the banner of his open order D25. Ledger: Sana Rs 5,000, unchanged.
- Connected flows: Right: board, drawer, ledger. Wrong: order screen only. Not looked at yet: slip, change hint on Send, rider's phone, Urdu, tablet. I cannot see from here whether main has it too: I think it is older than the rider app.
- What you expect to break next because of it: Expected, not tested: a tender between 1,500 and 1,739 is taken by the screen and refused by the hub (below_due) at Send. The customer has Rs 1,500 ready and the rider asks for Rs 1,740.
- 2026-12-30 07:08 written down
- 2026-12-30 07:19 FOR THE LEAD: Confirmed by reading, no code changed: DeliveryPanel.tsx line 99 takes items + charge without tax as the amount due. It is OLD: the whole intake folder is the same as on main today, so it is in the restaurant's version too. My limits say the delivery without a rider's phone stays as on main, so I may not change the sum here. It is money and the caller hears a wrong price (Rs 1,500 for Rs 1,740): please decide if it is fixed on this lane or goes to the delivery lead.

#### **R-05** A minor · **FOR THE LEAD** · Rider phone: 'Bring 1 bag back' stays for an order the counter itself marked Came back (its bag is already checked)

Phase B, scenario 11. Owais, second phone, 390x844, Urdu; Sana on 3301. Found at c4c51a935.

- What you did: D25 sent with Owais. Counter: board, D25, Came back, Other, note 'Gate was locked', Mark as came back. Looked at Owais's phone, no tap there.
- What you saw: Hand-in page: 1 bag to bring back, D25 (screenshot-1798596764672-29.png).
- What is CORRECT: No bag line for D25. RC-8: 'The dispatcher's own Came back is already checked: the bag is in front of her'; 6.x fold: by the counter = bag 'here'. The ledger says 'D25 came back, bag here'.
- The ONE broken piece: features/rider/model.ts toBring counts every came_back stop as a bag to bring, whoever marked it (read only). Not tested: whether the line goes away after the counter answers a bag question.
- What you proved WORKING around it: The phone followed the counter without a reload; the counter asked no bag question; reason and note show in the drawer.
- Connected flows: Right: board, drawer, ledger (Sana Rs 4,000). Wrong: this line on the phone only.
- What you expect to break next because of it: The rider looks for a bag that the counter already has. No money.
- 2026-12-30 07:13 written down
- 2026-12-30 07:19 FOR THE LEAD: Same root as R-01, no code changed: my-trips sends the state came_back but not the bag, so the phone cannot know that the counter has it (RC-8). The hub has it: delivery_keys.bag (waiting, here, missing). My proposal, in the same change of 12r 6.6: each stop gains bag, and Bring bags back counts only a came-back stop with bag = waiting, or his own tap that is not sent yet. Then the line also goes away when the counter answers Here.

#### **R-06** C major · money · **FOR REVIEW** · Kit ledger: a delivery charge changed after the order (new area, or by a manager) is not counted; D25 shows Rs 1,740, right is Rs 1,840

Phase B, scenario 12. pos-rider kit ledger. Found at c4c51a935.

- What you did: D25 came back at the counter. Change address: Lake City to Valencia, charge Rs 0 to Rs 100. Sent D24, D26, D25 with Bilal, change money Rs 500. pos-rider kit ledger.
- What you saw: Ledger: 'D25 out: Rs 1,740 in cash or Rs 1,575 by wallet or card'. Drawer of the order, slip and bill: Cash Rs 1,840, JazzCash / Easypaisa / Card Rs 1,675 (screenshot-1798596854135-33.jpg). Board: Bilal has Rs 5,820.
- What is CORRECT: 1,500 + 16 % + 100 = Rs 1,840 cash; 1,500 + 5 % + 100 = Rs 1,675. Bilal: 1,740 + 1,740 + 1,840 + 500 = Rs 5,820. The hub is right, the ledger is Rs 100 too low.
- The ONE broken piece: tools/qa-rider/kit.mjs ledger(): the charge comes only from DeliveryDetailsSet. Change address and Delivery charge write LinePriceSet for the charge line (delivery/commands/address.ts, charge.ts), which the ledger does not read. Read only, not changed.
- What you proved WORKING around it: Drawers: Sana Rs 3,500 = hub. Unchanged orders are right. D25 left Owais's list.
- Connected flows: Right: board, order drawer, slip, bill, Sana's drawer. Wrong: the riders part of the ledger.
- What you expect to break next because of it: Scenarios with a changed charge show a false difference, or hide a real one of the same size. Until it is fixed I do those on paper.
- 2026-12-30 07:14 written down
- 2026-12-30 07:26 FOR REVIEW: 3428818cd the kit's ledger read the delivery charge only from the order; it now follows LinePriceSet too (a new area, or a manager's charge). Seen on this data: D25 Rs 1,840 and Rs 1,675. A tool of the kit only, no product code.

#### **R-07** A minor · **FOR THE LEAD** · Delivery board: a came-back order that is cancelled stays as a card with 'Send 1 bag' until the page is opened again (maybe old)

Phase B, scenario 13. Counter 3301, full window 1920x1310, English, Sana; Hamza approves on his phone. Found at c4c51a935.

- What you did: D10 (came back, cooked, unpaid): board, D10, Cancel, Void approval, Customer changed mind, Wastage, send. Hamza approves with PIN. Close the drawer. Tap the D10 card, Send 1 bag with Kashif, Send Kashif.
- What you saw: Drawer at once: 'This delivery is no longer open.' The card stays: D10, Rs 1,740, for about 1.5 minutes until I left the page (screenshot-1798597318768-35.jpg: picked, 'To collect Rs 1,740', Send 1 bag with ...). Send: 'D10 cannot go: cancelled' (screenshot-1798597351322-37.jpg); the card stays also after that.
- What is CORRECT: The card goes as soon as the cancel is approved. 12 v1.9 3.11 and 8: the board reads again on delivery_board_changed, which goes after every commit that changes a delivery key, 'cancelled' included.
- The ONE broken piece: Changed one thing: D28, the same void, but still in the kitchen: gone from two boards within 3 s. So: only an order already handed over. Read only, likely: delivery/board-frames.ts boardKeysOf finds the key of an order event in state.orders; a served order is no longer in the engine state, so no message goes.
- What you proved WORKING around it: The hub refuses to send it. A board opened after the cancel (tablet 3303) does not show D10. The cancel itself: total Rs 0, nothing owed.
- Connected flows: Right: ledger, Sana's drawer Rs 2,500 before and after, Bilal's list. Wrong: open boards only, and the counter 'open' and 'Ready to go' numbers on them.
- What you expect to break next because of it: Expected, not tested: the same for other changes of a handed-over order without a delivery event (a return, a paid cancel, a dish removed). I look at it in the next steps.
- 2026-12-30 07:24 written down
- 2026-12-30 07:25 FOR THE LEAD: OLD: board-frames.ts is the same on main but for a comment. Minor and no money (the hub refuses the send), so by my rules one line under Later in 12r-status.md and no code. Please mark it LATER, or say BACK if you want it fixed on this lane.

#### **R-08** C major · money · **FOR REVIEW** · Kit data: JazzCash and Easypaisa have kind 'wallet', a real restaurant's have 'static_qr'; the Cash desk cannot take JazzCash at all

Phase B, scenario 13 (also 17, I, day close). Counter 3301, full window 1920x1310, English, Sana. Found at 49df6c633.

- What you did: D29, pay first, not paid. Cash desk, tap D29. How are they paying?
- What you saw: Only Cash Rs 1,740 and Card Rs 1,575. No QR / JazzCash / Easypaisa; the help beside it says 'cash, card, QR'. The payment panel after Send & pay does show JazzCash and Easypaisa.
- What is CORRECT: A third choice QR with JazzCash and Easypaisa, Rs 1,575. The owner app makes these methods with kind static_qr and a wallet name (owner/billing/form-state.ts); 05 DB-1, DB-4: a static_qr payment goes to To verify.
- The ONE broken piece: tools/qa-rider/seed.mjs: digital('jazzcash', 'JazzCash', 'wallet', 1) and easypaisa the same. The desk counts only static_qr as a wallet (desk/model.ts walletModes). Read only, not changed.
- What you proved WORKING around it: Amounts are right (1,740 / 1,575). Taking JazzCash works in the panel after Send & pay.
- Connected flows: Other with kind wallet than in a restaurant, from reading: Cash desk, To verify for payments at the counter, the wallet lines of the shift close and of Manager tools.
- What you expect to break next because of it: To verify, shift close and day close with JazzCash are not proved on this data. When the kind is changed I repeat the wallet scenarios. Question to the lead: can a restaurant still have an old 'wallet' method? Then its desk has the same gap, and it is a kind A.
- 2026-12-30 07:29 written down
- 2026-12-30 07:30 FOR REVIEW: 006eb55fe the kit's seed made both with kind wallet; now static_qr with the app's name, as the owner app writes them. Applied to the running kit through the owner API: the hub's config 74 has jazzcash and easypaisa as static_qr, 5 %. No reset, all data stays. Payments taken before are as they were. Question to the lead stays open: can a restaurant still have an old wallet method? Its Cash desk would not offer it.

### Done

- **R-03** A minor · **CLOSED** · Rider phone: the 5th wrong PIN locks him, but the screen says 'Wrong PIN. Try again.'; it never says how long he must wait (CLOSED: Seen right on 49df6c633, Kashif's phone 390x844: wrong PIN 1 to 4 'Wrong PIN. Try again.', the 5th at once 'Too many wrong PINs. Wait a little.', Urdu as in 12r-urdu.md (screenshot-1798597662529-40.png, -41.png). Not tested here: Take over (part G) and the Android app. The waiting time is not shown: a wish for the lead.)

### Last messages

- 2026-12-30 06:27 c4c51a935 LEAD: the lead's browser regression is done, on `121e2957a`: BEFORE the M-2 fix and the later merges (the settle with door payments, money back). No 12r bug in it. 12r-rider and 12r-map are green in 3 of 3 quiet runs. Green too: 05-golden-day, 12-delivery-*, 12r-counter, smoke, 02-golden-service c to f, 20 05-desk files. Repeat the 12-, 12r- and golden-day files on the lane's head.
- 2026-12-30 06:27 c4c51a935 LEAD: 02-golden-service-a (at least one Chromium crash) and -b (`:307` "Hand over" timed out, `:269` no card) were red once under load and are NOT judged: run them first. g and h have not run.
- 2026-12-30 06:27 c4c51a935 LEAD: 05-desk-qa5-hold "goes offline" is red on `main` too (0 of 3), 05-desk-qa6-screens "loses its network" is as flaky there (5 of 9): the test hub's clock stands still. Not ours; do not change them on this lane. 05-desk-qa17 and -qa5-desk look like a slow machine only: judge them here.
- 2026-12-30 06:27 c4c51a935 LEAD: known on `main`, not ours, do not fix here: on a counter screen 1280 wide the board's "Ready to go" column is 20 px (the outer two take 360 + 900). It goes to the delivery lead.
- 2026-12-30 06:27 c4c51a935 KIT READY c4c51a935
- 2026-12-30 07:25 c4c51a935 FIXER: the kit restarts now for R-03 and R-06, about 3 minutes. The same data stays. kit check then sends two more orders with Owais and signs in on his phone (3311).
- 2026-12-30 07:25 49df6c633 --help
- 2026-12-30 07:25 49df6c633 QA: please ignore the message '--help', it was my mistake. I wait for RESTART READY. D29 (pay first) was open at the counter when the hub stopped, not paid yet.
- 2026-12-30 07:26 49df6c633 RESTART READY 49df6c633
- 2026-12-30 07:30 49df6c633 FIXER, for QA: R-08 is live in the running kit without a restart: open the counter's page again, and JazzCash and Easypaisa must stand on the Cash desk. You can repeat the wallet scenarios now; the mark FOR REVIEW only waits for the lead to read the kit's change. The new APK is built; the emulator follows when the 20,000 evenings are done, in about an hour. For the lead: R-01, R-02, R-04, R-05, R-07 need your word, R-06 and R-08 your REVIEWED.

### Results

20 saved. The last ones:

- c4c51a935 0 two-minute check: D23 order, send, Delivered cash, board follows · full window 1920x1310, en · ok
- c4c51a935 1 new rider phone by hand: address, code, form suggests Rider phone, only the 5 riders offered, no screens / point / everyone; Devices names type and people · full window 1920x1310, en (exact sizes and ur still open) · ok
- c4c51a935 2 one phone for Owais, Bilal, Kashif: each with his own PIN; Junaid's PIN refused; only the three offered; nobody chosen: refused in plain words · full window 1920x1310, en; no-trip and rules screens also ur · ok (cash to bring: R-01)
- c4c51a935 7 typed addresses on a paired rider phone: /staff/, /staff/#/delivery, /admin/, /admin/approve, /admin/owner/, /admin/customers/backfill/, /admin/printers/, /setup, /kds/: all refused, no data; / leads to the rider app · full window 1920x1310, en · ok
- c4c51a935 6 a rider loses the delivery right but stays on the staff: right PIN refused with 'You cannot deliver now. Ask the manager.'; role given back: signs in. Done with a test rider 'QA Tester' instead of Owais. Was signed in when the right was taken: the open screen stays, says nothing · full window 1920x1310, en + ur · ok
- c4c51a935 8 wrong PIN until it locks: 5 times 'Wrong PIN. Try again.', then also the right PIN: 'Too many wrong PINs. Wait a little.'; Hub admin, Locked out names the person, 5 wrong PINs, until when; Unlock works at once. Comparison with a tablet: with scenario 9 · full window 1920x1310, en · ok on the phone; tablet comparison open
- c4c51a935 5 edit a rider phone: rename, add Junaid, remove Owais while signed in: out within 2 s; empty list refused 'Pick 1 to 20 people.'; no way to change the kind, nor a tablet into a rider phone; last person marked as left in the owner app: phone revoked, back to 'Connect this phone', gone from the list · full window 1920x1310, en · ok
- c4c51a935 3 rider request approved as Tablet: phone says 'It was approved as another kind of screen. Ask again, as a Rider phone.', keeps only the address; counter request approved as Rider phone: 'Not approved. This code is not from the rider app', same code then approved as Cashier screen and works · full window 1920x1310, en · ok
- c4c51a935 4 wrong code and a used code: 'No screen is waiting with this code. Check the code on the screen.'; Sana is not offered as approver on her own counter (only Arif, Hamza) · full window 1920x1310, en · ok
- c4c51a935 9 pair a counter (3302) and a tablet (3303) by code as before: both open the staff sign-in with everyone on it · full window 1920x1310, en · ok
- c4c51a935 8 compared with a tablet (Nida): the lock is the same, the words are not · full window 1920x1310, en · R-03
- c4c51a935 1-2 screens: PIN, rules, location notice, hand in: nothing cut, no sideways scroll, amounts not reversed (rules and location notice seen in ur only at this size) · 360x640, en + ur · ok (cash to bring Rs 0: R-01)
- c4c51a935 1-2 screens: PIN, rules, location notice, hand in: nothing cut, no sideways scroll, amounts not reversed (PIN, rules and location notice seen in en only at this size) · 390x844, en + ur · ok (cash to bring Rs 0: R-01)
- c4c51a935 10 · counter full window 1920x1310, en · ok: D25 by hand, Rs 1,000 change, slip + bill printed, drawer 5,000 to 4,000, ledger = hub. Order screen: R-04
- c4c51a935 12 (part): Came back at the counter asks no bag; address changed to Valencia; sent again with Bilal with two more; new trip, new slip and bill · counter full window 1920x1310, en · ok: 1,740 to 1,840 on drawer, slip, bill; brings 5,820; Sana 4,000 to 3,500. Kit ledger still says 1,740 for D25: R-06
- c4c51a935 11 (part): from the board: Delivered; Came back with Other (no note refused, with note), Not found, Refused at the door · counter full window 1920x1310, en · ok: Bilal 5,820, 4,080, 2,340; drawer stays 3,500. Phone's bag line: R-05. Open: Wrong address, Changed their mind, paid order
- c4c51a935 11 (rest): Came back with Wrong address, Changed their mind; a paid order (D27) came back · counter full window 1920x1310, en · ok: reasons shown, D27 stays Paid, slip PAID and no bill, Kashif 3,980 to 500, Sana 3,000 = ledger
- c4c51a935 12 (rest): two orders of three sent again with another rider, who still has an unsettled order · counter full window 1920x1310, en · ok: new trip, new slips and bills, bag 1 of 2; Bilal 2,340 + 3,980 = 6,320 on the board; Kashif 500
- c4c51a935 13 (part): cancel unpaid: came back and cooked (D10); in the kitchen, cooking (D28) · counter full window 1920x1310 + Hamza's phone, en · money ok: nothing owed, Sana stays 2,500; board: R-07. Open: not started, paid cancels
- 49df6c633 8 again after the fix of R-03: five wrong PINs · 390x844, en + ur · ok, R-03 closed. Ledger after the restart: all drawers = hub, D25 Rs 1,840 (R-06 for the lead's review)

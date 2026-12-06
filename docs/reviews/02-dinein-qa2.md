# Dine-in — live QA round 2 (hostile Chrome QA, dinein scenario, 6 Dec 2026)

Sheet checked first: "seeded 17:23:50", floors Ground / Rooftop / Family Hall, Bilal's phone on :3312. All matched.
Tested 17:27–17:44; idle restart check 18:55; slips checked 18:57. Devices used: Tablet 2 (Owais), Tablet 1 (Bilal), Bilal's phone :3312, Counter 1 (Sana), the Pass (Kashif), KDS Karahi / BBQ / Tandoor / Drinks, and Control.

**Verdict: Not ready.** Counts: BLOCKER 5 · MAJOR 14 · MINOR 15 · NIT 5 · QUESTION 4. Three things would hurt a real floor most:
1. A paid table's next bill opens already marked "Bill asked", and it shows up at the counter as waiting to pay (D2-2).
2. The order screen can go into a state with no table, Send turned off, and no way back to the floor (D2-5).
3. Running late is counted from the kitchen target, not from the time promised to the customer, so the minutes on the floor are wrong everywhere (D2-1).

**Big limit on this run:** Chrome would not resize, so every screen was tested at about 1917×1078 CSS px. resize_window had no effect, and the app refuses to load in an iframe because of its frame headers, which is good security. This means the portrait / landscape / rotation tests, the 390×844 phone layout and D2-0c weren't run. See section 5.

---

## 1. Part 0: round 1 re-check

| D1 | Status | How I checked |
|---|---|---|
| D1-1 multi-qty leftovers | FIXED (seed) | The Pass showed T5+T6 with every line done. Family 1, T9 and T10 had no leftover cards. Tandoor "Later 3" was T11's 3× Kulcha. I didn't cook a fresh 4× Naan all the way through. |
| D1-2 pay frees the table | CHANGED | After T7 was paid with naan still cooking, the tile went to "Late", not Free. Clean with food pending wasn't run. |
| D1-3 held + paid → station | NOT RUN | – |
| D1-4 split moves every round | FIXED (1 run) | Joined T1+T3 (Rs 3,500), then split Round 2 to T3. T1 was left with Rs 2,110 and BBQ relabelled the kebab T3 at once. MOVED slip 042 printed "T1 -> T3". |
| D1-5 late on wrong tables | STILL BROKEN | See D2-1 and D2-13: lateness counts from the kitchen target, the counter Lassi counts, and the fish waiting for a weight shows late. |
| D1-6 Ask for bill prints | FIXED | No slip at the 5:37 ask; the one check bill (037) came from my tap at 5:38 |
| D1-7 modifiers on bill | STILL BROKEN | See D2-18. |
| D1-8 free another's table | FIXED | Owais → T3 → "Guests left" was refused with a "Bilal's table" toast. |
| D1-9 fish weight | PARTLY FIXED | KDS shows "Weigh first". The fish still runs late (D2-13). Weighing wasn't run. |
| D1-10 order screen names table | FIXED, but see D2-5 | Header reads "Table T7 · Ground · 4 guests · Bilal". It is lost in the D2-5 state. |
| D1-11 alerts name table | FIXED (seen) | "Served 4 to T7", "Bill asked for T7", "1 order moved to T3". |
| D1-12 held lines on Pass | STILL BROKEN | See D2-3. |
| D1-13 Pass ready while waiting | STILL BROKEN / CHANGED | See D2-4. The dialog warns, but lets you mark uncooked items Done. |
| D1-14 squashed confirm | FIXED | Ask for bill is now one tap. |
| D1-15 KDS Done confirm | STILL BROKEN | My first Done taps on Karahi and Drinks didn't register ("Done already? … tap again"). |
| D1-16 Tandoor banner | NOT RUN | – |
| D1-17 three different times | STILL BROKEN | See D2-9. |
| D1-18 notes visible in cart | FIXED | The order note and kitchen note both show in the cart. |
| D1-19 counter item "Sent to kitchen" | STILL BROKEN | See D2-14. |
| D1-20 qty cap | NOT RUN | – |
| D1-21 Urdu font | CHANGED | Urdu now joins properly on the KDS and tablet. The mixed-direction quotes are wrong (D2-26). |
| D1-22 Undo resets timer | LIKELY STILL BROKEN | After an Undo at the Pass, Fresh Lime showed 0:00. Seen once. |
| D1-23 table-level Served | FIXED | "Served all 4 to T7". |
| D1-24…D1-28 | NOT RUN (desk / slips) | – |
| D1-29 "Tap Start first" | STILL BROKEN | Reproduced on the counter Soft drink at the Pass. |
| D1-30 toast covers buttons | STILL BROKEN | See D2-16. |
| D1-31 held shown as Later | FIXED | Lines now read "held — after karahi". The label itself is wrong (D2-7). |
| D1-32 T5+T6 two cards | FIXED | One wide tile. |
| D1-33 / D1-34 | NOT RUN | – |
| D1-35 | NOT RUN | – |
| D1-27 broken "?" bullets | FIXED | Slips use "- Hot" and "- NOTE:". Non-Latin text still turns into "??" (D2-39). |
| D1-36 paise on bills | STILL BROKEN | Slip 037: "668.64", "Rounding +0.36" (D2-42) |
| D1-37 no guest count on tickets | FIXED | "Bilal - 4 guests" on every ticket |
| D1-38 "1 x" on its own line | STILL BROKEN | Slips 002, 015, 023, 031 (D2-41) |
| D1-39 | NOT RUN | – |
| D1-40 Ask stays enabled | FIXED | Shows "Asked again? Nothing to send". |
| D1-41 Call waiter | NOT RUN | – |
| D1-42 offline round | NOT VERIFIED | The test was mixed up with D2-5; see that finding. |
| D1-44 Give me more | CHANGED | Each pull takes 1 unit. "Later 3 → 0" after one pull, so Later counts items, not tickets. |
| D1-46 "x" multiplier | STILL "1 x" on KDS / Pass | The floor uses "×". |
| D1-48 Later counts | FIXED | The counts match the visible orders. |

## 2. What I ran

| Part | Step | Result |
|---|---|---|
| Setup | T3 tested first from Tablet 2 | PASS: view only, "Bilal is taking an order here". Bill on an empty table: "No orders on this table yet". Free refused. |
| 1.1 | Seat 4 at T7, back out, still free | PASS (checked on both tablets) |
| 1.1 | Karahi Full Hot + note, 4× Naan Add butter "After karahi", 2× Fresh Lime, Soft drink, order note → "Send to T7" (double-tapped) | PASS: one round, Karahi on Karahi KDS, Lime on Drinks, nothing on Tandoor. FAIL: the held naan showed up on the Pass (D2-3). |
| 1.2 | Cook → Pass → Ready → Served → served-by | FAIL at the Pass (D2-4). After the workaround: tile "Ready · 4", Needs you "Food ready · 4 dishes", "Served all 4", "Served · Bilal" PASS. Tile then went to "Cooking" (D2-8). |
| 1.2 | Send naan (double-tapped) | PASS: one round, "Food at 5:47". |
| 1.3 | Quick add "aur 4 naan" in two taps | FAIL: there's no Naan in quick add (D2-11). Sent 2× Garlic Naan instead (PASS, Rs 3,730). |
| 1.4 | Ask → Undo within 5 s → counter empty | PASS (the counter showed only T9). The sheet text was misleading during the window (D2-15). |
| 1.4 | Ask again → counter gets it, nothing prints | PASS: Rs 4,544. Hand math gives Rs 4,543 (D2-6). |
| 1.4 | Round after the ask → counter "+ new items" | PASS (Rs 4,848) |
| 1.4 | Print check bill → "Check bill printed" | PASS: one check bill (slip 037), printed by this tap only. |
| 1.4 | Pay → clean → free | Pay PASS (Rs 4,848 cash). Clean NOT RUN: the table was reopened by D2-12. |
| 1.5 | Owais on Rooftop at the same time | NOT RUN |
| 2 | Move | NOT RUN |
| 2 | Join same floor → one tile, one bill | PASS ("T1 + T3", Rs 3,500 subtotal). Other floors: "Tables on other floors can't be joined" PASS. |
| 2 | Split back | PASS (1 round to T3, BBQ relabelled). Split offers other floors and zones (D2-24). |
| 2 | Give / T4 handover / clean with food in kitchen / Imran | NOT RUN |
| 2 | Owais Cancel / Clean on Bilal's table | PASS for "free" (refused). More hides Move / Join / Give (D2-29). |
| 2 | T15 archived | PASS: not on either tablet floor, the kiosk floor or the join / split lists |
| 3 | Seeded T8 late | Tile "Late 1 min · due 5:27" at 5:28 matches. KDS showed +8 at the same time (different base). |
| 3 | Late vs promise | FAIL (D2-1) |
| 3 | "Food together" the same everywhere | FAIL (D2-9) |
| 3 | T11 fish weight | KDS "Weigh first" PASS. Late while unweighed FAIL (D2-13). Weighing NOT RUN. |
| 4 | Double-tap Send / Send naan / Served all | PASS (no duplicates) |
| 4 | Double-tap Ask for bill | NOT RUN separately |
| 4 | Network cut mid-sheet | Offline banner, sheet stays on T1, "Updated 5:40": PASS. Queued round: NOT VERIFIED (D2-5). |
| 4 | Kill the tab inside 5 s | NOT RUN |
| 4 | Paid while cart open | PASS: "This bill was paid — round not added" with Discard / Start a new bill, button uncovered. Start a new bill FAIL (D2-12). |
| 4 | Browser Back with an unsent cart | PASS: "This order isn't sent · Hold it / Throw away / Stay here". Held → Resume reopened it on T1. |
| 4 | Two waiters on the same table | Partly: the phone's Add on T7 while the tablet held it gave "You're ordering on T7 on another screen" PASS |
| 4 | Qty 99, reload, sign-out, rotate | NOT RUN |
| 4 | Urdu note / emoji | PASS through to the KDS. Direction of quotes FAIL (D2-26). |
| 4 | Urdu UI (floor, menu) | RTL PASS. CSS text ≥ 14 px and every button ≥ 56 px PASS (measured with JS). Clipping FAIL (D2-27). |
| 5 | Rush / kiosk "Floor now" | Partly: kiosk shows only bills and cleaning (T9, T7 wrongly, T10). Late, ready and approvals are missing. As Sana, that may be by design. Imran's view NOT RUN. |
| 6 | qa.sh restart (idle, ~18:55, not timed to a Send or an open sheet) | PASS for idle: after the restart the Counter 1 floor matched my state list table for table (T7 still "Bill asked" = D2-2 persists; T10 still D2-17). Counter: To pay 2 (T9, T7), Paid · my shift 2. Sana was signed out, most likely the 15-min idle sign-out, not the restart. Restart mid-Send / mid-sheet: NOT RUN. |
| 6 | dump-slips (42 slips) | Checked against my list, see section 4b. Tickets, PAID labels, MOVED slip and check bill are right. FAIL: the Urdu/emoji note prints as "??" (D2-39). |

## 3. Findings

Device = the device where I saw it, at about 1917×1078 CSS. Language EN unless stated.

### BLOCKER

**D2-2: After a paid table gets a new bill, the new bill is born "Bill asked" and goes straight into the counter's Waiting to pay**
Tablet 1 + Counter 1.
Steps:
1. T7 asks for the bill at 5:37.
2. Pay at the counter, Rs 4,848 cash.
3. On Tablet 1, where a T7 cart was open (Halwa Puri), tap Send. You get "This bill was paid".
4. Tap Start a new bill.

Expected: a new, un-asked bill.
Actual:
- The T7 sheet says "Bill asked 5:37 PM · the counter has it · waiting 1 min" over a single new Halwa Puri round.
- The counter lists "Table 7 · asked 1 min · + new items · Rs 549" under WAITING TO PAY.
- The floor shows T7 "Late 5 min" and "Bill asked" in Needs you. The kiosk Floor now shows "T7 Bill asked 5 min".

The "open since 5:31" seating time carries over too. Once.
Evidence: D2-2a/b/c.

**D2-3: A held "after karahi" naan shows on the Pass with a fire button and "Ready to serve" before Send naan**
Pass (Kashif).
At 5:33 T7's 4× Naan (held) appeared as its own "T7 · 4 x Naan · waiting" card with fire / ✓ / Ready to serve. Send naan was tapped at 5:36.
That breaks the binding ruling (held lines never on the Pass or a KDS until sent). The Pass could fire or serve naan before the karahi.
Seen on the T7 card through 5:34. Tandoor correctly didn't have it.
Evidence: D2-3.

**D2-5: The order screen ends up with no table, Send turned off and no way back**
Tablet 1.
Steps:
1. Join T1 + T3, then split Round 2 to T3.
2. Within seconds, on T1's sheet, tap Add.
   - It opens the full order screen with no "Table T1" header.
   - It shows "This table changed. Go back to the tables to take the order."
   - The button reads "Send to kitchen" and is disabled.
   - The toast says "This table changed — refreshed".
3. There is no Floor / back button anywhere (checked with find: only Requests / Inbox / Bilal).

It stayed like this after the network round-trip. Only the browser's Back (leave guard → Hold it) got out. A tablet in kiosk mode has no browser Back.

The Held screen also has no back button, and it lists the draft as "Table order · Round 2" with no table name (D2-25).

The Control cut was made during this, so the offline-queue behaviour (D1-42) is not verified.
Once (the Held screen dead end seen twice).
Evidence: D2-5a/b/c.

**D2-6: Bills are Rs 1 higher than the stated formula (service rounded before tax)** (BLOCKER as "wrong bill"; may be a spec question)

| Bill | Subtotal | Formula | App | Δ |
|---|---|---|---|---|
| T7 | 3,730 | base 3,916.5 → cash 4,543, card 4,112 | 4,544 / 4,113 | +Rs 1 each |
| T7 new bill | 450 | cash 548 | 549 | +Rs 1 |

The app does round(3,730 × 5%) = 187 → 3,917 × 1.16. Seeded totals happen to agree either way.
The paper confirms the rule: the T10 receipt (slip 028) has service 1,590 × 5% = 79.50 printed as 80, then tax 267.20 on 1,670.
Twice (two bills).
Evidence: D2-6.

**D2-39: The kitchen ticket prints an Urdu/emoji note as question marks**
Kitchen printer, slip 031.
T7's karahi note "kam namak 🌶️ نمک کم" printed as "NOTE: kam namak ?? ??? ??". The KDS shows it correctly. A cook working from paper loses the instruction. If it were an allergy written in Urdu, the wrong food goes out. That's why this is a BLOCKER: what the paper tells the kitchen is wrong.
Once (the only non-Latin note sent).
Evidence: slips-all.txt, slip 031.

### MAJOR

**D2-1: Running late is counted from the kitchen target, not the customer's promise, and the minutes differ on every screen**
Both tablets, kiosk, KDS.

At 5:29:
- T1 "Late 3 min · Food was due 5:38 PM"
- T4 "Late 3 min · Food was due 5:58 PM"

By 5:42, T3 (after the split) showed:
- tile "Late 16 min · due 5:38"
- T1 + T3 sheet at 5:40: "2 min late · was due 5:38 PM", while the tile said "Late 14 min"
- BBQ KDS: "+6 min late"

That's three numbers for one kebab. T7's new Halwa Puri round showed "Late 5 min · due 5:43" at 5:39, triggered by a counter Lassi.
Every check, 10+ times.
Evidence: D2-1a–d.

**D2-4: The Pass can't hand over finished food while a counter item is unstarted, and the dialog lets you mark uncooked food Done**
Pass.
- The T7 karahi and limes were done. "Ready to serve (3)" gave "Nothing is done yet to hand over" (twice).
- It only worked after the counter Soft drink was Started (fire) and ✓'d twice.
- Before that, the same dialog let me tick the uncooked karahi: "Not cooked yet… Marking them ready also marks them Done". That breaks D1-13.

Evidence: D2-4a/b.

**D2-7: Every held round is labelled for naan**
Tablet 1.
Seeded T2's held round is 2× Kheer + Gulab Jamun, yet it shows "Held · after karahi", "held — after karahi", a "Send naan" button, the tile "Naan waiting", and Needs you "Naan waiting for you". There's no karahi or naan on T2.
Always.
Evidence: D2-7.

**D2-8: A held round keeps the tile on "Cooking" after everything is served**
T7: all of round 1 was "Served · Bilal" with only the held naan left, and the tile read "Cooking · 4 min · Naan waiting". Seeded T2 shows the same: everything served, tile "Cooking".
The sheet header says "Ordered". Nobody shows "Eating".
Twice.
Evidence: D2-8.

**D2-9: "Food together" differs between tile, sheet, round and Sent dialog**
- Sent dialog: "Food together at 5:59", karahi line 5:56, lime 5:56.
- After Send naan, on the same Tablet 1: tile "Food 5:45 PM", sheet "Food together at 5:47 PM", Round 2 "Food at 5:48 PM".
- After round 3: sheet "5:55", tile still "5:45".

The phone sheet said 5:47.
The paper disagrees too:
- Slip 031 (karahi): READY BY 5:59, while the tablet lines said 5:56.
- Slip 038 (naan): READY BY 5:41, while the tablet said "Food at 5:47 / 5:48".

3+ times.
Evidence: D2-9a/b/c.

**D2-11: Quick add can't do "aur 4 naan"**
T7's quick add lists Fresh Lime, Soft drink, Lassi, Kulcha, Raita, Garlic Naan, Lassi Sweet, Kheer. There's no Naan, though the table ordered 4. The list also reorders between openings: on the second open I hit Lassi — Salted ×1 where Kulcha had been.
Twice.
Evidence: D2-11.

**D2-12: "Start a new bill" sends the cart to the kitchen at once, on a table that was never cleaned**
One tap sent Halwa Puri with "Sent · Food together at 5:50". There was no guest question; it reused 4 guests and the 5:31 seating, and led straight into D2-2.
Once.
Evidence: D2-12.

**D2-13: The fish waiting for a weight is shown late**
T11: BBQ "+3 min late" on a "Weigh first" line, and the kiosk tile "Late 10 min". The rule says weight-waiting items are never late.
Twice.
Evidence: D2-1c.

**D2-14: Counter items are treated as kitchen items**
- The Lassi line reads "Sent to kitchen · Food at 5:43 PM" and made T7 "Late".
- The Soft drink needed Start + ✓ ✓ at the Pass ("Tap Start first") and blocked the hand-over (D2-4).
- The Pass shows "Counter · No screen" lines as "waiting".

Evidence: D2-14.

**D2-15: During the 5 s Undo, the sheet already says "Bill asked 5:37 PM · the counter has it"**
That's untrue until the 5 s pass; Undo worked and the counter got nothing.
Twice.
Evidence: D2-15.

**D2-16: The "Waiting: n new · Open inbox" toast sits over "Seat a table" (all floor screens), and vanishes under the tap**
On Bilal's phone, tapping Open inbox opened "Seat a table" because the toast left first. That's the D1-30 pattern.
Seen on 3 devices; mis-tap once.
Evidence: D2-16.

**D2-17 (D2-0b): A paid table's tile reads "Bill asked · Bill n min"**
T10 (paid, NEEDS CLEANING) reads "Bill asked · Bill 4…19 min" on Tablet 2, Tablet 1 (Everyone view) and the Counter 1 kiosk floor. Needs you / Floor now correctly say "To clean".
Other paid tables: T7 after payment carries "Bill asked" too (D2-2).
Always.
Evidence: D2-17a/b.

**D2-18 (D1-7 still): The counter bill drops modifiers**
"4× Naan Rs 240" with no "Add butter +20" (looks like Rs 60 naan), and the karahi has no "Hot". Same on the check bill (slip 037) and receipt (slip 039).
Evidence: D2-18.

**D2-19: Kiosk "Open orders" on the Dine in floor jumps to the Parking tab ("No open orders", Takeaway / Parking only)**
You can't list dine-in open orders there. D2-0c couldn't be checked on the phone layout (section 5).
Evidence: D2-19.

### MINOR

- **D2-20:** The "After karahi" chip on the cart naan line is clipped at the right edge ("After karah…").
- **D2-21:** Family 1's tile shows "Fam…" on every floor view, in both languages. T3 "No order 15 mi" is clipped.
- **D2-22:** Merged T1 + T3 shows "4 guests · 8 seats"; T3's 3 guests are dropped.
- **D2-23:** The Join sheet says "Join a free table to T1" but lists only occupied tables.
- **D2-25:** The Held list:
  - has no table name ("Table order · Round 2 · 1 item Rs 650 by Bilal")
  - squashes into one word per line
  - says "Everyone on this counter sees these" on a waiter tablet.
- **D2-26:** Bidi: the note "kam namak 🌶️ نمک کم" shows its quotes in the wrong places in the cart and on the Pass.
- **D2-27:** In Urdu:
  - the header alert line is cut off
  - the "Seat a table" label (میز پر بٹھائیں) is clipped at the bottom of the button
  - floor names stay English (Ground / Rooftop / Family Hall; probably data).
- **D2-28 (D1-15 still):** On the KDS, Done → "Done already? 0:46 of 25:00 — tap again" shifts the layout. First taps miss, and three times my Done didn't land.
- **D2-29:** On another waiter's table the More slot says "move · join · give", but the sheet offers only Call a helper and a greyed "Guests left".
- **D2-30:** The tablet's "Bill so far" (Rs 1,810 on T2) is the pre-service, pre-tax subtotal; the counter says Rs 2,205. The label doesn't say so.
- **D2-31:** "Mine":
  - shows the other zone's free tables ("for Owais")
  - the header "your 8 tables" counts zone tables
  - Seat a table offers Owais's T12–T14 to Bilal.
- **D2-32:** The Sent dialog lists karahi / lime / soft drink but says nothing about the 4 naan being held.
- **D2-40:** One ordered line of 2× Fresh Lime printed as two Drinks tickets, "1 x FRESH LIME" each (slips 034 and 035, 5 s apart, one per "Give me more" pull). A barman can read the second one as a repeat or a new order.
- **D2-41 (D1-38 still):** Long items print "1 x" on its own line above the name: slips 002, 015, 023, 031.
- **D2-42 (D1-36 still):** The check bill and receipt print paise and a rounding line ("668.64", "Rounding +0.36") on whole-rupee bills.

### NIT

- **D2-33:** KDS / Pass still print "1 x" (D1-46).
- **D2-34:** "Food ready · 4 dishes" counts drinks as dishes.
- **D2-35:** The Control page calls :3306 "Kitchen screen"; the sheet calls it "KDS Karahi".
- **D2-43:** The MOVED slip is filed as type "first ticket BBQ table" (file `…042-first-ticket-BBQ-table.txt`). Its own text is right: "MOVED Seekh Kabab x6 T1 -> T3".
- **D2-36:** The legend chips (Free / Seated / Cooking / Eating / Bill asked / To clean) have no Late or Ready, so they don't add up to the tiles (Cooking 7 includes late and ready tables).

### QUESTION

- **D2-24:** Split offers T12 / T13 / T14 (Rooftop, Owais's zone) and Family 2 as targets. Move and Join are "same floor only". Is a cross-floor, cross-waiter split intended?
- **D2-37:** Seeded T1 round 2 "2× Garlic Naan (cooking)" was never on the Tandoor KDS; the Pass shows it done. Seed or app?
- **D2-44:** The seeded Family 1 fish was weighed at 1,500 g and served, but slip 016 prints "1 x FISH (PER KG)" with no weight. D1-9's ruling says the station reprints with the weight. Is that a seed shortcut or the app?
- **D2-38:** Karahi shows "about 20 min" on the menu, but the promise at Send was 28–29 min out (5:31 → 5:59). Is the padding intended?

### Desk (known QA11 check pending)

I didn't open 05-desk-qa11.md, so D2-6 (rounding) and D2-18 (modifiers on bill) may already be there. Please mark them "known QA11" if so.

## 4. State list vs screens; order list vs bills

| Table | Expected now | Screens |
|---|---|---|
| T1 | Eating, Rs 2,110 subtotal (round 1 only) | Tablet 1 "Eating" ✓ |
| T2 | Eating + held desserts | "Cooking · Naan waiting" ✗ (D2-7 / D2-8) |
| T3 | Kebab ×6 cooking (moved), 3 guests | Tile "Late 16 min" ✗ (D2-1); BBQ "T3" ✓; guests missing on the tile |
| T4 | Cooking, promise 5:58 | "Late 16 min" ✗ |
| T5+T6 | Ready at Pass since 5:23 | ✓ on every screen; never served (left) |
| T7 | Paid Rs 4,848, naan rounds 2 / 3 still in kitchen; new bill Halwa Puri Rs 450 not asked | "Late", "Bill asked", counter Waiting to pay Rs 549 ✗ (D2-2) |
| T8 | Late (promise 5:27) | Tablet ✓ (1 min at 5:28), KDS +8 different base |
| T9 | Bill asked Rs 4,604 | ✓ everywhere (3,780 → 4,604 cash ✓) |
| T10 | Paid, to clean | Tile "Bill asked" ✗ (D2-17) |
| T11 | Cooking, fish waiting for weight | "Late 10 min" ✗ (D2-13) |
| T12–T14, Family 2 | Free | ✓ |
| T15 | Hidden | ✓ |

T7 order list:
- Round 1:
  - 1× Chicken Karahi Full Hot, note "kam namak 🌶️ نمک کم" (2,700)
  - 2× Fresh Lime (400)
  - 1× Soft drink (150)
  - order note "Birthday table - jaldi please"
- Round 2 (held → sent 5:36): 4× Naan + Add butter (240)
- Round 3: 2× Garlic Naan (240)
- Round 4: 1× Lassi Salted (250)

Subtotal 3,980 → service 199 → cash 4,848 ✓ / card 4,388 ✓. The 4,543 / 4,544 mismatch from D2-6 was at the 3,730 stage.

KDS checks:
- Karahi: T7 with Hot, note and order note ✓.
- Drinks: Fresh Lime ✓.
- Nothing on Tandoor before Send naan ✓.
- The counter Soft drink on the Pass as "waiting" ✗.

## 4b. Slips (dump-slips, 42 slips: 38 kitchen tickets, 2 receipts, 1 check bill, 1 MOVED)

| What I did | Expected slip | Actual | |
|---|---|---|---|
| T7 R1 karahi Full Hot + note | Karahi ticket, Hot, note, order note, 4 guests | 031 ✓, but the note prints "??" | D2-39 |
| T7 R1 soft drink | Counter ticket | 032 ✓ | |
| T7 R1 2× Fresh Lime | One Drinks ticket, 2× | 034 + 035, 1× each | D2-40 |
| T7 R2 4× Naan held | Nothing until Send naan | Nothing at 5:31 ✓. Printed 5:38 as **PAID** (038, Add butter ✓). That's the PAID fire from the ruling, because payment came before the timed fire. | ✓ |
| T7 R3 2× Garlic Naan | Tandoor ticket | 040 PAID at 5:38 ✓ (same reason) | ✓ |
| T7 R4 Lassi Salted | Counter ticket | 036 ✓ | |
| Ask for bill 5:37 (twice, one undone) | No print | No slip ✓ (D1-6 FIXED on paper) | ✓ |
| Print check bill 5:38 | One check bill, Rs 4,848 / 4,388 | 037 ✓, totals ✓, no modifiers | D2-18 |
| Pay cash | Receipt QAS000002 Rs 4,848 | 039 ✓ | |
| New bill Halwa Puri | Handi ticket | 041 ✓, printed for an uncleaned, already-paid table | D2-12 |
| Split kebab T1 → T3 | MOVED slip | 042 "MOVED Seekh Kabab x6 T1 -> T3" ✓ | D2-43 (type name) |
| Seed | Tickets for seeded fired rounds; nothing for T2's held desserts | ✓. Guest counts on every ticket (D1-37 FIXED). "- " bullets, no "?" bullets (D1-27 FIXED). | |

No banned words, no "#7" labels, every table named on every ticket.
Printer summary: 0 slips printed late, 0 not printed.

## 5. Counts and not run

**Counts:** BLOCKER 5 · MAJOR 14 · MINOR 15 · NIT 5 · QUESTION 4 (43). D2-0b is logged as D2-17. D2-0c is not run.

**Not run, and why:**
- Every viewport test: 800×1280 portrait, 1280×800 landscape, rotate mid-flow, kiosk 1920×1080, phones 390×844. Chrome ignored resize_window, and the app's frame headers block an iframe harness. This includes the waiter-phone "Food ready / I served" list in its phone layout and D2-0c (T5 + T6 twice under Open orders).
- Owais's parallel Rooftop service (1.5), Move, Give / T4 handover accept / decline, Clean with food in the kitchen (Imran), Cancel table, Owais adding on a locked table.
- Kill the tab inside 5 s; qty 99; reload / sign-out mid-order; two tablets on the same second.
- A clean offline queued round (mixed up with D2-5); Send naan offline.
- Weighing the fish; late clearing on Served / paid; alert-toast timing vs tile.
- Part 5 rush with 10+ tables; Imran's Floor now.
- qa.sh restart while a Send or sheet is open (only an idle restart was run).
- Desk QA11 cross-check.

**Evidence:** screenshots named by finding are in `dinein-qa2-evidence.zip`. No GIFs: the GIF recorder wasn't used in this run. Most MAJOR / BLOCKER items were seen twice. D2-2, D2-5 and D2-12 were seen once.

**State left behind:**
- T7 has an open, unpaid Halwa Puri bill marked asked.
- T1 / T3 are split.
- T7's naan rounds 2 / 3 are cooking for a paid bill.
- Counter 1 is signed in as Sana, Pass as Kashif, Tablet 1 as Bilal.
- Re-seed before round 3.

## 6. The 5 things a waiter would hate most

1. The floor says "Late 9 min" when the food isn't due for another 3 minutes, so they apologise to tables that are on time.
2. They tap "Start a new bill" and the food goes to the kitchen at once, and the counter already thinks the new guests asked for the bill.
3. They tap "aur 4 naan" and there's no naan.
4. A table that has eaten everything still says "Cooking · Naan waiting" because of held desserts.
5. The toast slides away just as they tap, so they land in "Seat a table".

## 7. Verdict

**Not ready for a real floor:** bills open in the wrong state at the counter (D2-2), the order screen can get stuck with no way back (D2-5), and every late number is wrong (D2-1).
Top 3 risks: D2-2, D2-5, D2-1. Next in line are D2-39 (Urdu notes lost on paper), D2-3 and D2-6.
---

## 8. Owner + desk-lead rulings (6 Dec 2026, binding for the dine fix lane)

**Late (03a v1.2.18, approved by the desk lead, replaces the projected-land rule of v1.2.17):** every waiter-facing "late" (floor tile, table sheet, round line, waiter phone, the Running-late alert, and the desk / phone takeaway "late") is late only when NOW > P (the promise the customer was shown); minutes = now − P; the alert fires at P + slip_threshold_ms (default 2 min). Projection is used only inside kitchen priority. The KDS timer stays on the kitchen target (kitchen view). One shared function in @pos/domain; a test that tile, sheet and alert minutes are equal. Held, not-fired, served, counter-only and weight-pending lines are never late. Covers D2-1, D2-13, the late half of D2-14, and "Food is late" in table-view/Round.tsx.

**Bill ask (D2-2, D2-17, D2-0b, D2-12):** the ask lives on the BILL, not the seating. Paid clears it. A new bill (Start a new bill) is never born asked. DN-5 stays: on an UNPAID bill the ask survives a new round and a merge. A paid / to-clean table's tile never shows "Bill asked". Golden service covers both cases. "Start a new bill" still sends at once (guests often order chai after paying).

**Other rulings:**
- D2-3: held lines never reach the Pass or any KDS until sent.
- D2-4 / D2-14: counter items are done at fire: never "waiting" on the Pass, never need Start, never block a hand-over, never late, never "Sent to kitchen". The Pass can't mark uncooked kitchen food Done; it hands over what is done.
- D2-5 / D2-25: every order-screen state has a visible way back to the floor; "table changed" keeps the cart as a draft named with its table. The Held screen has a back button and table names.
- D2-39: a non-Latin note prints its Latin part plus a bold "NOTE IN URDU — SEE SCREEN" line; never "??". Printing Urdu as an image is post-pilot.
- D2-7 / D2-8: "after karahi" / "Send naan" only for a naan-after-karahi round; other held rounds say "Held" / "Send now". All served except a held round → tile "Eating · Held".
- D2-9: one promise time everywhere (tile, sheet, round, Sent dialog, slip READY BY).
- D2-11: Quick add = this table's own items first (by quantity), then branch top items; stable order.
- D2-15: during the 5 s it reads "Asking… · Undo", not "the counter has it".
- D2-16: a toast never sits over an action button and never moves under a tap.
- D2-24: Split targets are same floor only, like Join / Move.
- D2-6: by design (05 v1.0.63: service charge rounded to whole rupees first, then tax). No action.
- D2-18 / D1-7, D2-42 / D1-36: desk lane (05 v1.0.69). The dine lane does not touch bill / check bill / receipt rendering.
- D2-38: post-pilot.

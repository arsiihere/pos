# Dine-in — live QA round 1 (hostile Chrome QA, dinein scenario, 3 Dec 2026)

Tested build: module-02b-tk @ a41c3029 + kit `qa.sh dinein`. Result: 4 BLOCKER · 9 MAJOR · 18 MINOR · 9 NIT · 8 QUESTION.
Good: routing to stations, allergy notes on every ticket, double-tap Send, offline Send once, round to a paid bill refused, comp with manager, every bill amount matched the hand math, station-offline shown on the Pass, restart lost nothing.
Fix lane: **lane-05/dinein-qa1** (lane-05/ prefix so push CI runs) — spec versions 02a v1.1.13, 03a v1.2.16, 03b v1.0.23, 03c v1.0.19; Phase 2 only: 02b v1.0.42, 01d v1.3.20.

## Lead rulings (binding)
- **D1-1 FIRST CHECK:** every D1-1 sighting is on SEEDED data. First reproduce on a FRESH order through the UI (4× Naan → cook → Pass → Served). If only the seed is wrong, report it (the kit gets fixed separately) and still add the guard below. Rule either way: a line is done / served only when ALL its units are; a unit of a line that was Served or whose table was cleaned NEVER fires or prints again. Slot stations may cook units in batches, but the Pass and the tablet show "3 of 4 done".
- **D1-13 / D1-12:** the Pass can mark Ready to serve only when every FIRED line on the card is done; held and not-yet-fired lines never appear on the Pass or a KDS until sent.
- **D1-2:** paying a table does NOT free it. While any item is not served or handed over, the table is "Paid · food coming". "Mark clean" with food pending says "N items still in the kitchen" and needs a manager. Running late never fires for a cleaned table.
- **D1-3:** a held round fired by Paid reaches its station screen LIVE, labelled "PAID", and shows on the Pass with a PAID mark.
- **D1-4:** the split dialog moves EVERY ticked round (or refuses with a reason; never a silent partial). When an order changes table after its ticket printed, the station prints a short "MOVED · Seekh Kabab ×6 · T7 → T1" slip, and the KDS / Pass label follows at once. A table stays a valid split target until it has no rounds left to move back.
- **D1-5:** running late only for FIRED lines not done past their target. Never for held, not-yet-fired, served, paid-and-served, counter-only items (no station) or items waiting for a weight. The alert names the table and goes to the table's holder.
- **D1-6:** in cashier lane A (R7-4). Not this lane.
- **D1-8:** "Clean anyway" on another waiter's seated, locked table needs a manager.
- **D1-9:** a weighed line shows "Weigh first" on the KDS and ticket until weighed; on weigh, the station reprints that line with the weight; the bill shows "Waiting for weight" (not Rs 0); Served is blocked until weighed.
- **D1-41:** Call waiter goes to the table's holder; if the holder is away, to ANY waiter on the floor (any team), then a manager. Never "Nobody else is working" while someone is.
- **D1-42:** offline, a waiter can add a full round to an already-open table; it queues as "Not sent yet" and sends on reconnect. Opening a NEW table offline stays blocked (it needs the hub's lock), with a clear message.
- **D1-43:** by design (the desk auto-opens the next bill; Esc stops it).
- **D1-46:** the banned "X" is the X / Z report name, not the multiplication sign. Screens use "×"; printed slips may print "x" as the multiplier.
- **D1-20:** qty > 20 asks "Are you sure? 99 × Naan"; max 99 per line.
- **D1-47:** kit seed text; fixed with the kit.
- **D1-48:** re-check after D1-1.

## Process (binding)
1. **Golden service e2e first,** driven through the UI (clicks, not API), on a dine-in fixture shaped like the kit's dinein scenario: two tablets (two waiters), at least 3 stations + the Pass, the counter.
   - Order with modifiers, multi-qty, a note; cook all units; Pass; Served; Ask for bill; pay; clean.
   - Hold → Paid; merge → split back; a weighed item; running late; Call waiter across teams.
   - Assert every KDS / Pass / tablet / bill / ticket text against a list kept in the test.
   - It must fail on today's code first (test.fail + D1 id), then pass plain, and run in lane-e2e.
2. Sweep each finding (every screen and slip it shows on); list the places in the report.

---

# DINE-IN QA ROUND 1: Final report

QA Desi Restaurant, dine-in scenario. Seeded at 20:12; tested 20:18–20:42, 3 Dec 2026.
Devices used: Tablet 1 (Bilal), Tablet 2 (Owais), Counter 1 (Sana), Imran's phone, the five kitchen screens (Karahi, BBQ, Tandoor, Handi, Drinks), the Pass (Kashif), Control, and the slip dump.

**Verdict: Not ready, because** the kitchen gets tickets for food that was already served, paid tables are freed while their food is still cooking, and splitting a merged table sends food and charges to the wrong table.
**Top 3 risks:** D1-1, D1-2 / D1-3, D1-4.

---

## 1. What I ran (PASS / FAIL)

| Part | Step | Result | Finding |
|---|---|---|---|
| Setup | T3 lock tested from Owais's tablet first | Ordering blocked: **PASS**. Freeing the table: **FAIL** | D1-8 |
| 1.1 | Bilal, free T7, 2 rounds, modifiers, qty, notes, Send | Routing to stations: **PASS**. Bill: **FAIL** | D1-7 |
| 1.2 | Start / Done, Pass Ready, Served, tablet follows live | **PASS** on T8. T7 not finished (lines timed to fire later) | D1-13, D1-15 |
| 1.3 | Third round; remove before / during cooking | **NOT RUN** | – |
| 1.4 | Ask for bill (no print), counter check bill, pay, clean, free | **FAIL** (a print happened). Pay and clean: **PASS** | D1-6 |
| 1.5 | Owais orders on T12 at the same time | Routing and bill: **PASS**. After paying: **FAIL** | D1-2 |
| 2 | Move a table | **NOT RUN** (I opened Join by mistake) | – |
| 2 | Merge, then split back | Merge total: **PASS**. Split back: **FAIL** | D1-4 |
| 2 | Take over Bilal's locked table | Only "Clean anyway" was possible: **FAIL** | D1-8 |
| 2 | Handover: accept | **PASS**, Bilal is told live | – |
| 2 | Handover: decline / expire | **NOT RUN** | – |
| 2 | Lock idle timeout, two tablets editing at once | **NOT RUN** | – |
| 2 | Call waiter | **QUESTION** | D1-41 |
| 2 | Archived T15 | **PASS**: not on the floor or in join / split lists | – |
| 3 | Done the wrong item, then Undo | **PASS** (Undo resets the timer) | D1-22 |
| 3 | Done on the wrong station | **NOT RUN** | – |
| 3 | Give me more | **QUESTION** | D1-44 |
| 3 | Station screen offline | **PASS**: the Pass shows "Screen offline" per station | – |
| 3 | Out of stock | Beef Nihari shows "Not available": **PASS**. Going out of stock after ordering: **NOT RUN** | – |
| 3 | Weighed item | Bill: **PASS**. Kitchen: **FAIL** | D1-9 |
| 3 | Running late | **FAIL** | D1-5 |
| 3 | Comp | **PASS**: needs a manager + PIN, Rs 0 on the bill, total correct | – |
| 4 | Double-tap Send | **PASS**, no duplicate | – |
| 4 | Send with the network cut, then restore | **PASS**, sent once | D1-26 |
| 4 | Send to a table just paid | **PASS**: refused, with Discard / Start a new bill | – |
| 4 | Hold a round, then Send to kitchen | Counter's "Send to kitchen" button exists but wasn't tapped: **NOT RUN** | – |
| 4 | Hold, then the counter pays | Bill and PAID tickets: **PASS**. Station screen: **FAIL** | D1-3 |
| 4 | Qty 99, long note, emoji / Urdu | Accepted. Problems found | D1-20, D1-21 |
| 4 | Two waiters on the same table at the same second | **NOT RUN** | – |
| 4 | Reload / back / sign-out mid-order | **NOT RUN** | – |
| 4 | App in Urdu | **NOT RUN** | – |
| 5 | `qa.sh restart` during cooking | **PASS**: nothing lost or doubled. It also made D1-3's missing line appear | D1-3 |
| 5 | `qa.sh restart` during a Send | **NOT RUN** | – |
| 5 | `dump-slips.sh`: check tickets and bills | Done, see section 3 | D1-1, D1-6, D1-27, D1-28 |

---

## 2. Findings

"Seen" says how many times I saw each one. The plan asks for two repeats before logging; most findings below were seen once.

### BLOCKER

**D1-1: Bumping a line with qty > 1 finishes only 1 unit; the rest stays in the kitchen and gets re-cooked**
- **Where:** all kitchen screens, the Pass, the kitchen printer, both tablets.
- **Steps:** Open the Pass and the Tandoor / Drinks / BBQ screens after the seed. Look at the rounds marked "cooked, served" or "ready". Then merge T1 into T7 and read the lines on the tablet.
- **Expected:** served or ready lines have left the kitchen completely.
- **Actual:**
  - Every multi-qty line still has its qty minus 1 waiting.
  - Family 1 (served): 9× Roghni Naan, 3× Lassi and 3× Fresh Lime waiting.
  - T9 (bill asked): 5× Naan waiting.
  - T10 (paid): 2× Naan, already "PULLED" on Tandoor.
  - T5+T6: 1 Tikka done, 1 waiting; 1 Fresh Lime done, 3 waiting; 1 Naan done, 5 waiting.
  - T1, after the merge: "Naan 1× Served" next to "Naan 3× Later".
  - The kitchen printed tickets for all this: slips 009, 015, 031–034, 036.
  - On a real floor that's about 15 naan and 3 drinks nobody ordered, plus false late alerts (D1-5).
- **Seen:** on every seeded multi-qty line (7 tables). Not yet repeated on a fresh order: T7's 4× Naan hadn't fired by the time I stopped.

**D1-2: Paying a table sends it straight to "To clean", then Free, while its food is still in the kitchen**
- **Where:** Tablet 2, Counter 1, the Pass, BBQ.
- **Steps:** T12 had round 1 still cooking and round 2 held. Pay at the counter in cash, Rs 5,262. On Tablet 2, tap Mark clean, then confirm.
- **Expected:** the table stays occupied until the food is served, or at least Mark clean warns that food is pending.
- **Actual:**
  - Right after paying, the table showed "Bill paid · waiting for cleaning".
  - Mark clean showed no warning, and T12 became **Free**.
  - The Pass still held two T12 orders: Chai, Daal Mash, Roghni Naan, Tikka, Kheer.
  - After the restart, BBQ was cooking a T12 Chicken Tikka for a free table.
- **Seen:** once (T12). The seeded T10 shows the same pattern: a PAID naan ticket for a table that's waiting to be cleaned.

**D1-3: A held round that's paid prints its PAID ticket, but the line doesn't reach the station screen**
- **Where:** BBQ screen, the Pass, slips.
- **Steps:** On T12, Hold round 2 (Kheer, Chicken Tikka with Extra chutney). Pay T12 at the counter.
- **Expected:** a PAID ticket, and the line on the BBQ screen at once, marked PAID.
- **Actual:**
  - Slip 029 (BBQ, PAID, 8:31) printed correctly.
  - The BBQ screen didn't show the tikka under Now, Next or Later for about 10 minutes.
  - It only appeared after `qa.sh restart`, labelled "PULLED" instead of "PAID".
  - The Pass card has no PAID mark.
- **Seen:** once.

**D1-4: After merging and splitting back, one of T1's rounds stays on T7: wrong bill, wrong table in the kitchen**
- **Where:** Tablet 1, Counter 1, BBQ, slips.
- **Steps:** On T7, open More → Join a table → T1 → Join. The merged bill is Rs 11,449 (correct). Then More → Split the party → target T1 → tick Round 1 and Round 2 → Split.
- **Expected:** both of T1's rounds go back.
  - T1: Rs 4,263 cash.
  - T7: Rs 7,186 cash.
- **Actual:**
  - The toast said "1 order moved to T1".
  - T1 shows Rs 2,570.
  - T7 shows Rs 7,290 subtotal, Rs 8,879 cash. It's carrying T1's Seekh Kabab ×6 (Extra chutney, Rs 1,150) and 2× Garlic Naan (Rs 240): Rs 1,390 extra.
  - With the comp, T7 is Rs 8,636, against Rs 6,943 expected.
  - The BBQ screen labels T1's kebab **T7**, while its paper ticket (slip 001) says **TABLE 1**.
  - T1 is no longer offered as a split target, so a waiter can't fix it.
- **Seen:** once. My second tick may have missed, but the dialog let a 2-tick split move only one round without saying so.

### MAJOR

**D1-5: Running-late alerts go to the wrong tables**
- **Where:** both tablets, Imran's phone, BBQ.
- **Steps:** Watch the alerts and floor badges for 25 minutes after the seed.
- **Expected:** T8 (wings bumped only now, +12 min late) alerts Owais around 2 minutes after the seed. Served, billed and held tables never alert.
- **Actual:**
  - T8 never alerted.
  - Alerts did fire for T11 (fish waiting for weight), T9 (bill asked, "5× Naan"), T2 (held round, "1× Roghni Naan"), Family 1 (served) and T5+T6.
  - T7 was flagged "5 min late" at 8:27, though its target was 8:53 and nothing had fired. The counter's Raita appears to count.
- **Seen:** throughout the session, on 6 or more tables.

**D1-6: "Ask for bill" prints a check bill**
- **Where:** Tablet 2, Counter 1, the USB printer.
- **Steps:** On T8, tap Ask for bill → Ask. Don't touch the counter.
- **Expected:** nothing prints. Only the counter's Check bill tap prints.
- **Actual:**
  - The floor card and the counter both said "Check bill printed 8:29" straight away.
  - Slip 021 (20:29:34) came from Ask for bill. Slip 023 (20:29:54) came from my later Check bill tap.
  - So T8 got two check bills.
- **Seen:** once. The seeded T9 matches this pattern.

**D1-7: Modifiers aren't shown on the counter bill, check bill or receipt, though they're charged**
- **Where:** Counter 1 and printed bills.
- **Steps:** Open T7's or T12's bill; read the T8 check bill and the T12 receipt.
- **Expected:** the modifiers appear, e.g. "Malai Boti + Extra chutney +Rs 50", "Add butter +Rs 20", Hot, Less spicy.
- **Actual:**
  - "2× Malai Boti Rs 2,000" (that's 2 × 1,000) and "4× Naan Rs 240" (4 × 60), with no modifier lines.
  - T12 receipt: "Chicken Tikka 700" with no Extra chutney.
  - T8 check bill: wings with no Less spicy.
- **Seen:** on every bill (T7, T8, T12).

**D1-8: Any waiter can free another waiter's locked, seated table**
- **Where:** Tablet 2 (Owais).
- **Steps:** Open T3 (locked by Bilal, seated, Main zone) → Mark clean → Clean anyway.
- **Expected:** blocked, or a manager is needed.
- **Actual:** T3 became Free. Bilal's draft order is orphaned, with no permission check.
- **Seen:** once.

**D1-9: The fish weight never reaches the kitchen; unweighed fish can be served and shows Rs 0**
- **Where:** BBQ, Counter 1, slips.
- **Steps:** Look at the T11 fish on BBQ and on the counter bill. On the counter's Dine in screen, enter weight 1.25 kg.
- **Expected:**
  - The ticket and screen show the weight, or "waiting for weight".
  - The bill marks the line as pending.
  - Serving is blocked until it's weighed.
- **Actual:**
  - The screen and ticket (slip 011) say "1× Fish (per kg)" with no weight, before and after weighing. No reprint.
  - The counter bill shows Rs 0 with no label.
  - "Mark served" is offered before weighing.
  - The bill updated correctly once weighed: Rs 4,000.
- **Seen:** once.

**D1-10: The ordering screen never says which table you're ordering for**
- **Where:** both tablets.
- **Steps:** Open any table → Add items.
- **Expected:** the table name in the header.
- **Actual:** only "Order · Round N". An alert toast that moved under my tap put me into T4's ordering screen without my noticing.
- **Seen:** always.

**D1-11: Some alerts and requests don't name the table**
- **Where:** Tablet 2, Imran's phone.
- **Steps:** Mark T8 ready on the Pass; look at the toast and the inbox. Ask for a comp; look at the manager card.
- **Expected:** the table is named on each.
- **Actual:**
  - Toast: "Ready to serve · 1× Chicken Wings ×6". The Today list says the same.
  - Manager card: "Comp · Guest · Bilal".
- **Seen:** always.

**D1-12: Held lines show on the Pass as "Cooking"**
- **Where:** the Pass.
- **Steps:** Look at T2 (round 2 held: 2× Kheer, Gulab Jamun ×2).
- **Expected:** not visible in the kitchen until Send to kitchen.
- **Actual:** a "Cooking" card with "Ready to serve" enabled.
- **Seen:** for the whole session.

**D1-13: The Pass can mark a card ready while lines are still waiting**
- **Where:** the Pass.
- **Steps:** Look at the T1, T2, T5+T6, Family 1, T9 and T10 cards.
- **Expected:** "Ready" only once all lines are done.
- **Actual:** green "Ready" badges on cards with waiting lines, and "Ready to serve" works on any card.
- **Seen:** always.

### MINOR

- **D1-14** *(Tablet 2, Ask for bill confirm):*
  - The confirm box is squashed, with one word per line ("Ask / for / the / bill…").
  - Cancel overlaps the text.
  - The buttons are about 30 px, under the 56 px minimum.
- **D1-15** *(KDS, all stations):*
  - Done → "Done already?" grows the button under your finger, so the first confirm taps miss. Seen 3 times.
  - Its text is cut off: "0:05 of 32:0… tap aga".
- **D1-16** *(Tandoor):* the banner said "One tap started the whole load (3 lines)" while 2 cards were highlighted.
- **D1-17** *(Tablet 1, slips):*
  - T7's karahi has three times: the Sent header says "Food together 8:53", the lines say 8:50, and the ticket says "READY BY 8:49".
  - T12 has the same mismatch: 8:58 vs 8:55.
- **D1-18** *(both tablets):*
  - The order note isn't shown in the cart before Send.
  - The Kitchen note button shows nothing once a note is saved.
- **D1-19** *(both tablets):* Raita, a counter item with no kitchen screen, is labelled "Sent to kitchen" and seems to count toward running late.
- **D1-20** *(Tablet 2):* no quantity cap. 111× Naan was accepted (Rs 4,440); I tested with 99.
- **D1-21** *(Tablet 2, note field):* Urdu is shown in a monospace font, so the letters don't join (e.g. م ک ھ ن), and mixed Urdu/English text reorders oddly.
- **D1-22** *(Karahi):* Undo after Done resets the cooking timer to 0:00 and loses the real start time.
- **D1-23** *(both tablets):* "Mark served" is only reachable by tapping an individual line; there's no button at table level.
- **D1-24** *(Counter, Enter weight):* an off-step weight (1.21 kg) disables Save with no reason shown.
- **D1-25** *(Tablet 2, handover):* the card shows "Running total Rs 5,620", an unlabelled pre-tax amount, while the counter shows Rs 6,845.
- **D1-26** *(Tablet 2, offline):*
  - The table panel hides the round already sent.
  - The queued round is labelled "Round 1" when it's round 2.
- **D1-27** *(kitchen printer):*
  - Every modifier and note line prints with a broken bullet: "? Extra chutney", "? NOTE: less oil, no ginger".
  - A cook could read it as a question.
- **D1-28** *(slips):* T10's check bill shows service charge 79.50 but its receipt shows 80. The totals agree (Rs 1,937).
- **D1-29** *(the Pass):* tapping Start on a line that hasn't fired does nothing, and "Tap Start first" stays.
- **D1-30** *(Tablet 1):* the T2 running-late toast covers T7's "Add items" button.
- **D1-31** *(both tablets):*
  - Held lines show "Later" on the tablet, not "Held"; only the round header says Hold.
  - The counter does show "Held".

### NIT

- **D1-32** *(floor):* T5+T6 appears as two identical cards.
- **D1-33:* naming is inconsistent: the late header says "T1 + T7" while the card says "T7 + T1".
- **D1-34** *(Imran's phone):* T5+T6's late alert is labelled just "T5".
- **D1-35** *(Counter):* tapping Check bill gives no feedback.
- **D1-36** *(slips):* check bills show paise (151.20, 635.04) even though bills are meant to be whole rupees.
- **D1-37** *(slips):* tickets for tables opened during the test print the waiter's name with no guest count.
- **D1-38** *(slip 022):* "1 x" prints on its own line, above the item name.
- **D1-39** *(the Pass, Tandoor):* batch labels like "round 3 / 4 / 7 / 8" are confusing on single-round tables.
- **D1-40** *(tablets):* "Ask for bill" stays enabled after the bill has been asked.

### QUESTION

- **D1-41** Call waiter from Owais on T11 says "Nobody else is working". Bilal is on the floor, but he's on Imran's team. Is that intended?
- **D1-42** Offline, a waiter can't open a table or add a round, and only a Send already in progress gets queued. Is that intended?
- **D1-43** After a payment, the counter opens the next bill automatically after 2 seconds.
- **D1-44** "Give me more" says "Nothing to pull right now" while the station shows "Later: 1".
- **D1-45** The kitchen screens' "Coming up" chips repeat items already under Now.
- **D1-46** "x" is used as the multiplier everywhere ("1 x", "Seekh Kabab x6"). Does the banned word "X" cover this?
- **D1-47** The sheet says T9's check bill was printed "by Bill asked", which contradicts the rule that Ask for bill never prints.
- **D1-48** Tandoor "Later: 32" and Drinks "Later: 11" don't match the visible orders. Probably the D1-1 leftovers.

---

## 3. State checks and order list vs tickets / bills

**Hand-worked bills vs the screens**
- All seeded bills match the sheet: T1 4,263, T2 2,205 (held lines included), T4 6,845, T5+T6 4,860, Family 1 15,225, T8 1,096, T9 4,604, T10 1,937, T11 706.
- My own bills match too:
  - T7: 7,186 cash / 6,505 card.
  - T12: 5,262 / 4,763.
  - T7 + T1 merged: 11,449.
  - T7 after the comp: 8,636, which is correct for what's on the bill; that bill is wrong because of D1-4.
  - T11 after weighing: 4,580 subtotal.

**Table states vs the screens**
- These are wrong wherever D1-1, D1-2 and D1-4 apply: T12 is free with food cooking; T9 and Family 1 are flagged late; T1 has lost a round to T7.
- Bilal's floor, Owais's floor and the counter agreed with each other at every check.

**Slips:** 33 kitchen tickets, 4 check bills, 3 receipts.

| Table | Ordered | Tickets | Bill |
|---|---|---|---|
| T7 round 1 | Chicken Karahi Half (Hot, "less oil, no ginger"), 2× Malai Boti (Extra chutney), 4× Naan (butter), 2× Fresh Lime, Raita; order note "Guest allergic to peanuts" | Karahi 022 ✓, BBQ 035 ✓, Counter 017 ✓; all carry the allergy note. Naan and Fresh Lime hadn't fired by 8:42 | Lines ✓, modifiers missing (D1-7) |
| T7 round 2 | Seekh Kabab ×6 (Extra onions, Less spicy), 2× Garlic Naan, Mint Margarita | 025 ✓, 039 ✓, 037 ✓ | ✓ |
| T12 | Mutton Karahi Half (Medium), 2× Roghni Naan, Daal Mash, 2× Kashmiri Chai; held Kheer + Chicken Tikka (Extra chutney) | 019 ✓, 020 ✓; 026–029 print "PAID" ✓ | Receipt 030, Rs 5,262 ✓, no modifiers |
| T8 (seeded) | Wings, Less spicy | 006 ✓ | Check bills 021 + 023 (D1-6); receipt 024, Rs 1,096 ✓ |
| T11 | Fish 1.25 kg, Daal Chana, 3× Kulcha, then 99× Naan with an Urdu/emoji note | 011 (no weight: D1-9), 013 ✓, 018 ✓. The 99× Naan hadn't fired, so the Urdu note on paper wasn't checked | Rs 4,580 ✓ |
| Already-served food | – | 009, 015, 031–034, 036 (D1-1) | – |
| T1's kebab after the split | – | 001 says TABLE 1; screen and bill say T7 (D1-4) | – |

No banned words (tender, variance, float, machine, Z) and no "#7"-style labels anywhere in the slips. "x" is open as D1-46.

---

## 4. Counts and what wasn't run

- **Counts:** BLOCKER 4 · MAJOR 9 · MINOR 18 · NIT 9 · QUESTION 8 (48 in total).
  - These replace my earlier rough counts. I numbered every minor, nit and question, which added some.
- **Not run:**
  - Moving a table
  - Third round, and removing items before / during cooking
  - Holding a round, then sending it to the kitchen
  - Done on the wrong station
  - Manager take-over, force release and force move
  - Lock idle timeout (30 minutes, too long for this session)
  - Handover decline and expiry
  - Two waiters on the same table at the same second
  - Reload, back or sign-out in the middle of an order
  - The app in Urdu
  - An item going out of stock after it was ordered
  - Running late clearing after payment
  - Restart in the middle of a Send
  - Repeating D1-1 on a fresh order, and repeating D1-4
- **Evidence:**
  - Screenshots are saved for only part of the findings: D1-2, D1-4, D1-14, D1-21, and the Pass / BBQ states.
  - They aren't named D1-n.
  - No GIFs were recorded.
  - Most findings were seen once rather than the two times the plan asks for.
- **State left behind:**
  - T3, T8 and T12 were freed; T4 was handed to Owais.
  - T7 has a comp and T1's kebab.
  - T11 has a weight and a 99× Naan round.
  - Re-seed with `qa-local/qa.sh dinein` before round 2.
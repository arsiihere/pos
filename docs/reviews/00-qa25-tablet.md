# QA25 report · real tablet · waiter Bilal on Tablet 1 (Arif Chatkhara pilot)

**When:** laptop 17:55 to 19:16, 12 Dec. Service ran 18:03 to 18:25 while the Chrome tester's day was open. adb was down from 18:25 to 18:57 after the Wi-Fi-off test. Serving, sleep and Urdu ran from 18:57 to 19:15, after the day was closed (hub clock about 15:12 to 15:30).
**Device:** TCL 9198S, Android 11, 1200 × 2000 px at 320 dpi. The app's WebView is 600 × 928 CSS px in portrait and 1000 × 528 in landscape, with dpr 2, so 1 CSS px = 1 dp. App 0.1.48-584/merge (debug APK from lane-05b/crash-fix), hub 192.168.18.176:3300/staff/.
**Method:** taps and screenshots by adb (`tools/qa/device.sh`). Sizes, overflow and timings come from the WebView over CDP. Screenshots are in `qa-local/slips/device/<YYMMDD-HHMMSS>.png`. Change no code: none was changed.

## Summary

| BLOCKER | MAJOR | MINOR | NIT |
|---|---|---|---|
| 0 | 6 | 12 | 7 |

- **Five of the six MAJORs only show on the real 600 dp screen** or on Android itself. They are QA25T-1 to -4 and -6. In Chrome at 1568 px the content fits and Back is the browser's. QA25T-5 (the offline send) has no Chrome equivalent from this round.
- **Done:** T1 two rounds and a kitchen note; T2 kitchen note; T3 held round (resumed and sent); T6 family round with 11 lines / 14 items (Handi and Tandoor); 2 comp requests and 1 void request on a printed line; "Served all" on T1, T3 and T6; "Served (I took it)" on T2; "Start a new bill" on paid T6 (looked only, nothing sent).
- **Not done:** Ask for bill (the tester paid the tables). I asked for comp (b) on T2/T6 because the kit operator requested it, but couldn't send it while adb was down. A 10 min Urdu session with orders wasn't possible (no day open), so I did about 5 min of every screen a waiter can reach without one.
- **Pass hand-over for a family table works:** T6's 14 dishes were all handed over and came back as "With you · 14 dishes". QA24-1 looks fixed from the waiter's side.

## Findings

### MAJOR

**QA25T-1 · MAJOR · Tablet · The table sheet doesn't scroll. On a family table, lines past about row 4 can't be reached, and line actions open under the action bar**
1. T6 has 11 lines. Open its sheet in portrait.
2. Swipe up on the order list. I tried three swipe speeds and dragged the sheet handle.

**Expected:** the list scrolls to all 11 lines (Reshmi, Chicken Boti, Handi, Daal, the naans).
**Actual:**
- `.tv__b` is 425 px tall, its content is 845 px, and `overflow: hidden`. scrollTop stays 0 after every swipe.
- In landscape it is worse: 150 px tall with 858 px of content.
- Tapping row 4 (Malai Boti) opens its Void / Comp row below the action bar. On T1, Halwa Puri's Comp button is covered by `dn-slots` (its center isn't hittable, only a 23 px strip shows), and tapping that strip did nothing.
- I had to put the void on T2 and comp (a) on T1's karahi because of this.
- Screens: 181943, 182049, 182041, 182222, 182229.

**Pointer:** `packages/ui-kit/components/pulse-02.css:112` `.tv__b { … overflow: hidden }`.

**QA25T-2 · MAJOR · Android · Back closes the app. The waiter is signed out and the unsent cart is lost**
1. T4 has 2 × Chai in the cart, not sent. Press Android Back once (I wanted to close the keyboard, which had already closed).

**Expected:** Back closes the open sheet or keyboard, or goes back one screen. It never leaves the POS.
**Actual:**
- The app closed to the home screen. Reopening was a cold start: "Who is signing in?", and T4 came back as "Seat at T4" with no cart.
- A held draft (T3, "Keep it for T3") did survive. It reappears as "1 order not sent · Resume" inside an order screen.
- It happened again at 19:11 when I pressed Back to close the person menu.
- Device health shows "Locked to the app: No".
- Screens: 181120, 181140, 181208, 191122/191141.

**QA25T-3 · MAJOR · Tablet portrait · Sides, Drinks and Desserts can't be reached from the category chips**
1. On the order screen in portrait, swipe left on the chips (Breakfast … Tandoor, "Side…").

**Expected:** the row scrolls to Sides, Drinks and Desserts.
**Actual:**
- The row is 532 px wide and holds 734 px of chips. It has `overflow: hidden` and scrollLeft stays 0.
- Sides is half visible, and Drinks and Desserts can't be reached at all.
- Search ("chai") is the only way to add a drink.
- Screens: 181030, 181043, 181107.

**Pointer:** `packages/ui-kit/components/pulse-staff.css:388` `:where(.pu) .pills { overflow: hidden }`. Only the kiosk overrides it (`staff-02b-tk.css:624` `.osc--tk .menu > .pills { overflow-x: auto }`).

**QA25T-4 · MAJOR · Tablet landscape · The item dialog hides the choice groups (Spice level), and they can't be scrolled**
1. Landscape, order screen › Chicken Karahi (also White Karahi, Chicken Handi).

**Expected:** Mild / Medium / Hot are visible or can be scrolled to.
**Actual:**
- `.dlg__b` is 100 px tall with 178 px of content, `overflow: hidden`. The Spice heading is cut in half and the Mild button's center is covered.
- A swipe doesn't scroll it.
- Spice is "Up to 1" here, so I could still add the karahi without it. An item with a required choice could not be added in landscape.
- The same shows in Urdu.
- Screens: 181620, 181639, 191316.

**Pointer:** `packages/ui-kit/components/pulse-02.css:159` `.dlg__b { … overflow: hidden }`.

**QA25T-5 · MAJOR · Tablet offline · The first round on a free table can't be queued, while the banner says Send still works**
1. T5 is Free. Seat 2, add Beef Nihari and Halwa Puri (Rs 1,200).
2. Wi-Fi off for 60 s (18:23:30 to 18:24:31). The tablet tapped Send by itself 6 s into the outage, and its own screenshots were taken at 18:23 and 18:24.

**Expected (brief):** the round is queued, sent when the hub is back, nothing lost, and the banner says what is waiting.
**Actual:**
- The banner said "Reconnecting… · Send still works — it waits here".
- At the same time the cart said "Needs the hub to seat T5", and "Send to T5" was disabled. Nothing was queued.
- Later (after the app was signed out) T5 was Free and the cart was gone.
- I did not get to test an offline round on an already seated table. The Wi-Fi test kills wireless adb, so the kit operator asked me not to repeat it.
- Screens: 261212-1823-qa-off1.png and 261212-1823-qa-off2.png (taken by the tablet).

**QA25T-6 · MAJOR · Tablet landscape · Needs you shows none of its rows**
1. Landscape floor at 18:58 and 19:15. The badge reads "Needs you 4".

**Expected:** the 4 rows (T1/T3/T6 "With you · serve now", T2 "To clean") are readable.
**Actual:**
- The list `.dn-ny__b` is 16 px tall with 344 px of rows. The status legend (205 px) and the dock (Open orders / Held / New order, which goes off screen at y 562) take the rest.
- On a 1000 × 528 screen the waiter sees only the badge number.
- Screens: 185856, 191536.

### MINOR

**QA25T-7 · Tile, sheet and Needs you disagree (QA24-4 area)**
- 18:14: T2 tile "Ordered · 7 min", while the sheet header and both lines read "Cooking" (181428).
- 18:15: portrait tiles T3/T6 read "Ordered", while the landscape tiles at the same minute read "Cooking · Food 6:34 / 7:07".
- 18:18: T1 header "Cooking" while its only open line reads "Sent to kitchen" (181834).
- 19:00 to 19:15: tiles T1/T2/T3/T6 read "Paid" (broom icon), while Needs you and the legend read "To clean" (190024, 191536).
- Agreement was correct at: T1 "With you · serve now" on tile, sheet and Needs you (18:15) → "Eating" everywhere after Served all; T2 after "Served (I took it)" → Eating, Needs you "All your tables are fine"; T1/T3/T6 after Served all → "To clean" in Needs you and the legend.

**QA25T-8 · T2 sheet: "Food ready at the pass · 1 dish · Take these now", while the Serve tile reads "nothing ready"**
18:17, Chicken Tikka Done and not handed over. The blue "Ready at the Pass · Served (I took it)" box was right below it (181715).

**QA25T-9 · Comp: the "Waiting for approval — Rs 650 comp" box lands under the action bar**
It sits at y 778 behind `dn-slots` (from 762). The void's waiting box shows at the top of the sheet (181911 vs 182128).

**QA25T-10 · A held round is invisible on the floor, and portrait has no Hold**
- T3's draft ("Keep it for T3") left the tile reading "Free" (180748).
- It only shows as a "1 order not sent · Discard · Resume" banner after you open an order screen (181313).
- The portrait Cart has no Hold button. Landscape has one (181606).
- The portrait "Open orders" page read "No open orders" (181228).

**QA25T-11 · Landscape layout at 1000 × 528**
- Floor: header, banner and chips take about 250 px, so only 1½ rows of tiles show (175659).
- Order screen: 175 px item cards cut names and times ("Beef Ni", "Halwa I", "abou"). In RTL it cuts the start ("f Nihari", "wa Puri") (181606, 191258).
- Table sheet: about 1 order row visible, plus an empty band under the action bar (181757).
- Order header in Urdu: "PM" spills out of the box (191258).

**QA25T-12 · The "Day not started" banner is squeezed at 600 px**
It has three columns. The middle "· QA Desi Restaurant · 5:56 PM" wraps to 3 lines in 121 px (175624, measured: 244 / 121 / 131 px spans in a banner 87 px tall).

**QA25T-13 · A waiter got a takeaway ACTION**
At 18:14 Bilal's tablet showed "ACTION · Token 3 · Bag ready — hand over at the counter", over the open T2 sheet (181414).

**QA25T-14 · No language switch in portrait, and the avatar does nothing**
- The portrait Me page has no Language row.
- The avatar "B" is a 48 × 48 span with no button, and tapping it did nothing (191044).
- اردو / English are only in the landscape header menu, as 54 × 40 and 82 × 40 buttons (under 48 dp).

**QA25T-15 · Landscape: the "Serve · 2 ready" tile opened nothing**
T3 at 19:00. The button only took focus, so no Mark served sheet was seen. I used "Served all 2 to T3" (190024). Mark served pre-ticks were therefore not checked.

**QA25T-16 · Handed-over lines read "Not tracked"**
T1, T3 and T6 after day close at 18:58 to 19:01. Every handed-over line showed the chip "Not tracked" instead of Ready / With you.

**QA25T-17 · Device health page (Me)**
- Labels and values run together ("Alert serviceConnected").
- The "Turn off" button overlaps the row below.
- "Last message from the hub 1614 s ago" (and 1507 s at 19:12) while it shows "Connected".
- "Alert sound pos_status_v1: No · Fix" (181242).

**QA25T-18 · "Start a new bill" on a paid table opens "Order · Round 2" (T6) or "Round 3" (T1) on the same seating**
I expected a new bill. Round numbering continues, and the cart's empty-state icon is clipped (190227). This is a question for the lead.

### NIT
- **QA25T-19** · "Quick add…" is a 132 × 30 link inside the Add tile (under 48 dp).
- **QA25T-20** · The "Comped ×1" pill stretches across the line under "Paye" (182229).
- **QA25T-21** · T6: the green box says "14 dishes", the round says "Served · 11 items" (lines vs units).
- **QA25T-22** · Promises jump: T2's cart went from 6:29 to 6:49 when I added a Chicken Tikka. The family cart showed naans 7:03 under "Food together 7:06". Menu chips read "about 40 min" for a karahi while the held-draft banner was up, then 20 min.
- **QA25T-23** · With the keyboard up (Search), the cart bar and tab bar ride above it, leaving about 170 dp for results (181107).
- **QA25T-24** · Takeaway in Urdu, landscape: the cart's top line is cut off at the top edge, and the header "نیا ٹیک او…" is truncated (191359).
- **QA25T-25** · The line actions open without scrolling the sheet, so even rows 3–4 open half under the action bar (same root cause as QA25T-1).

## Touch and layout (CDP, CSS px = dp)
- **Portrait floor:** hall chips, Mine and Open orders are 56 dp tall; tiles 267 × 161; New order 568 × 64; tab bar 142 × 60; Inbox 56 × 56. All are 48 dp or more. The avatar is a 48 × 48 span, not a button.
- **Portrait sheet:** action tiles 135 × 100. "Quick add…" is 132 × 30 (QA25T-19). The sheet body doesn't scroll (QA25T-1).
- **Landscape:** header tabs are 54–85 × 56; person menu 126 × 56; language buttons 54/82 × 40 (QA25T-14). Needs you is 16 px (QA25T-6). Dialog and sheet bodies are clipped (QA25T-4, QA25T-1).
- **No overlaps** were found by center hit-testing, apart from the ones listed (dn-slots over line actions; Turn off on Device health).

## Tap → screen change (CDP: pointerdown → first frame with the target text)

| Action | ms |
|---|---|
| Send round T1 (2 items) | 368 |
| Send T2 (2 items) | 309 |
| Send T6 (11 lines) | 298 |
| Send T3 held round | 328 |
| Send T1 round 2 (landscape) | 258 |
| Open a table sheet | 62 / 70 |
| Open the inbox | 51 |
| Comp ask → "Waiting for approval" | 188 |
| Served all → "nothing ready" (T1 / T3 / T6) | 508 / 578 / 401 |

Opening sheets and dialogs is instant. Serving waits for the hub (about 0.4–0.6 s).

## Sleep / wake
- 19:02:41: screen-off key. The power state read Awake again from 19:03:50 to 19:06:58, then Dozing from 19:08 to 19:10. I didn't catch what woke it; the app holds a `pos:alerts` partial wakelock. adb and the WebView stayed connected ("Live", no "Reconnecting").
- 19:10: wake. It went straight into the app (no lock screen is set on the tablet), still signed in, "Live", and the tiles were current. There was no stale state.
- The day was closed, so no alerts were sent during sleep. How alerts arrive with the screen off is **not tested**.

## Urdu (اردو)
- Covered: floor, Needs you and legend, table sheets, line actions, order screen, item dialog, leave guard, inbox, Takeaway, Parking, person menu.
- English left: only data. That is the restaurant name, hall names (Main Hall, Upper Hall, Family Hall, Family 1 / 2), table codes, staff names, menu categories and dish names, and the option groups ("Half · Full", "Spice level", "Mild / Medium / Hot", "Add butter"). No UI string was left in English.
- RTL layout: item cards clip the start of names, the order header spills "PM", and the Takeaway cart's top line is cut off (QA25T-11, -24).

## Real tablet vs Chrome (only seen on the device)
1. The sheet, dialog and chip rows that don't scroll (QA25T-1, -3, -4) and the collapsed Needs you (QA25T-6). Chrome at 1568 × 665 has room, so `overflow: hidden` never mattered there.
2. Android Back closes the app, signs the waiter out and drops the live cart (QA25T-2). In Chrome, Back is the browser's.
3. The 600 dp portrait layout: the squeezed "Day not started" banner, no language switch, and the avatar that isn't a button (QA25T-12, -14).
4. The real keyboard: the note sheet sits nicely above it, but the search results shrink to about 170 dp (QA25T-23).
5. Rotation: Android ignored adb rotation changes until the app was sent home and reopened. The WebView kept 1000 × 528 for a while after a turn to portrait. That is a kit / TCL quirk, but it means a real user turning the tablet may briefly see the wrong layout.
6. The Wi-Fi drop turns off Android's wireless debugging (a kit limit). The first-round offline send is blocked (QA25T-5).

## Test notes and limits
- adb was down from 18:25 to 18:57. The new ports given (40069, 39059, 39531) refused connections; a scan found the live port 42043. The pairing code was not needed and pairing changed nothing.
- Comp (b) for the desk tester (QA24-3 Manager tools route) was not sent. adb was down, and then the day was closed.
- Not tested: Ask for bill from the tablet, Mark served sheet pre-ticks (QA25T-15), an offline round on a seated table, alerts with the screen off, and about 5 of the 10 Urdu minutes (no open day).
- Nothing was changed in code, and nothing was committed or pushed. The tablet ended signed out, in English and landscape, with CDP forwards removed. I closed nothing I didn't open. T1, T2, T3 and T6 are paid and still marked to clean, because the day had already been closed by the Chrome tester.

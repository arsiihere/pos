# QA26 report · real tablet · waiter Bilal on Tablet 1 (Arif Chatkhara pilot)

**When:** laptop 20:11 to 21:03, 13 Dec. Day 1 opened by the Chrome tester at 20:14. Service ran 20:16 to 21:01 (about 45 min) on T1, T2, T3, T4 and T6.
**Device:** TCL 9198S, Android 11, 1200 × 2000 px at 320 dpi. The WebView is 600 × 928 CSS px in portrait and 1000 × 528 in landscape, with dpr 2 (1 CSS px = 1 dp). App 0.1.53 (lane-05/tablet-app-qa25), staff bundle index-Bw7EoDBr.js (checked over CDP), hub 192.168.18.176:3300/staff/.
**Method:** adb taps and screenshots (`tools/qa/device.sh`). Sizes, overflow and tap timings come from the WebView over CDP. Screenshots are `qa-local/slips/device/261213-HHMMSS.png` (named below by HHMMSS). Log: `qa-local/slips/device/qa26-waiter-log.md`. No code was changed.

## Summary

| BLOCKER | MAJOR | MINOR | NIT |
|---|---|---|---|
| 0 | 2 | 5 | 6 |

- **QA25T retest: 15 FIXED, 4 PARTLY, 3 NOT FIXED, 3 not seen** (table below). All four QA25T layout MAJORs (-1, -3, -4, -6) and both app MAJORs (-2, -5) are fixed on the real tablet.
- **New MAJOR QA26T-1:** the portrait **cart** doesn't scroll by touch, so lines past about the 6th can't be reached before Send (a nested-scroller bug from the QA25T fix).
- **New MAJOR QA26T-2:** after an Android **force-stop**, the alert service never reconnected. It stayed "Not connected / Down" for 40+ min and through a sign-out and sign-in. The "Alerts are not reaching this tablet" banner sat on every screen from 20:22 to the end.
- **Done:** T1, 2 rounds (round 2 sent offline) and a paid bill. T2, a paid bill, then "Start a new bill" (looked only). T6, a family round of 15 lines (Handi, Tandoor, BBQ, Karahi, Sides, Drinks, Desserts): I removed the last line, the comp was approved by Imran at 20:41, and the table was paid. T4: its first round waited for the hub, then was sent, served and its bill asked. T3: a held round, shown on the tile, then dropped as the Chrome tester asked. Two 60 s hub stops (Q25 20:45:00–20:46:00 and Q26 20:49:00–20:50:00, kit operator). The Wi-Fi was never touched.

## Findings

### MAJOR

**QA26T-1 · MAJOR · Tablet portrait · The cart doesn't scroll by touch. On a family order, the lines past the first screen can't be reached**
1. Portrait, T6 order screen with 15 lines in the cart. Open the Cart tab.
2. Swipe up on the lines (I tried 4 swipes at different x and speeds).

**Expected:** the cart scrolls to all 15 lines (Kheer … Malai Boti) so any line can be changed before Send.
**Actual:**
- `.ph-body` (overflow auto, 330 px / 1317 px of content) keeps scrollTop 0. Setting `scrollTop = 300` from JS works and sticks, so only touch is broken.
- The touch trace shows touchstart, 35 touchmoves and a `pointercancel` (the browser took the pan) with no scroll.
- Cause: the inner `.lines` box is also `overflow: auto; overscroll-behavior: contain`, but it isn't overflowing (1293 / 1293). The pan latches on `.lines`, which can't scroll, and `contain` stops it from chaining to `.ph-body`.
- Only the first 6 lines (the counter items) could be seen. The kitchen lines, Handi, Tandoor, BBQ and Karahi, were out of reach. I sent the round anyway.
- Screens: 203332, 203347.

**Pointer:** `packages/ui-kit/components/staff-qa25t-tablet.css:12` puts `overflow:auto; overscroll-behavior:contain` on both `.ph-body` and the nested `.lines` (and others in the same list, e.g. `.tv__b` and `.lcard__b`, `.dlg` and `.dlg__b`). In landscape `.lines` is the real scroller (164 / 276) and works. The layout gate (600 × 928) should swipe, not only measure overflow.

**QA26T-2 · MAJOR · Android · After a force-stop the alert service never reconnects; the tablet gets no background alerts for the rest of the shift**
1. 20:20, the T1 cart is unsent. `adb shell am force-stop pk.arifchatkhara.pos`, which is the same as Settings › Apps › Force stop. Reopen the app and sign in.
2. Open Me › Device health. Tap "Check again". Later, sign out and sign in again (21:02).

**Expected:** reopening the app restarts the alert service and its socket. The banner clears within seconds.
**Actual:**
- Device health showed "Alert service · Not connected" and "Alert connection · Down" from 20:22 to 21:03.
- The native health JSON read `"service_connected":false,"alert_socket":"down","paired":null` every 20 s. Before the force-stop it read `service_connected:true, alert_socket:"up", paired:true` (20:14:34).
- The `:alerts` process was running (pid 23065, answering `health` IPC calls), but it never reconnected.
- A sign-out and sign-in at 21:02 didn't help.
- The red banner "Alerts are not reaching this tablet — open Me to check it" stayed on every screen, in both orientations and both languages.
- In-app updates (floor, sheet, inbox) kept working.
- Screens: 202228, 202726, 202742, 210233.
- The tablet was left in this state. A reboot or another restart may be needed before the next round. I didn't try one, to keep the evidence.

### MINOR

**QA26T-3 · MINOR · Android (real RAM) · Pressing Home lets Android kill the POS; reopening is a cold start and the waiter signs in again**
- At 20:14 I pressed Home with Bilal signed in. The low-memory killer killed `pk.arifchatkhara.pos` (oom_adj 700, "critical pressure", MemFree 73 MB of 3.4 GB) 2.4 s later.
- Reopening loaded "Who is signing in?".
- The separate `:alerts` process survived. An unsent cart comes back as a held round (see QA25T-2), so nothing was lost, but a waiter who checks WhatsApp mid-order must sign in again.
- A second Home at 20:26 did not kill it. Whether the app can keep a higher priority (e.g. a foreground service in the main process) is the lead's call.
- Logcat 20:14:37–20:14:41.

**QA26T-4 · MINOR · Urdu · The alert banner and the whole Device health card stay English**
- In Urdu, "Alerts are not reaching this tablet — open Me to check it" and every Device health label and value stay in English: "Device health", "Alert service", "Not connected", "Down", "Notifications allowed", "Yes", "Keep awake", "Turn off", "Check again" and the others.
- Everything else I saw was translated.
- Screens: 202829, 202842, 205528.

**QA26T-5 · MINOR · Tablet landscape · The header brand block is squeezed: "Alerts: Bilal — pauses at 10:12 PM" wraps into 4 lines**
- `.brand` is 539 px wide, but its text column is 171 px.
- `span.bind` "Alerts: Bilal — pauses at 10:12 PM" breaks into "🔔Alerts: / Bilal / — pauses at / 10:12 PM" and makes the header 152 px tall. That costs a row of tiles on a 528 px screen.
- Same in Urdu.
- Screens: 201300, 203904, 205528.

**QA26T-6 · MINOR · Search · No clear (×), a category tap doesn't leave search, and in landscape the keyboard leaves no room for results**
- After typing "chai", there is no clear button. Tapping BBQ kept the list on the chai results (input still "chai"). I had to delete the letters with the keyboard.
- In landscape with the keyboard up, the WebView is 256 px tall. The header (104) and the alert banner (68) leave no visible results. See also QA25T-23.
- Screen: 202338.

**QA26T-7 · MINOR · Tablet landscape · The banner says "open Me", but landscape has no Me page**
- The landscape person menu holds Switch user, Lock screen, My shift, Language and Sign out. It has no Device health and no Me.
- The only way to the check the banner asks for is to turn the tablet to portrait.
- Screens: 201333, 202228.

### NIT
- **QA26T-8** · Long dialogs don't pin their action. In the landscape item dialog, "Add to order" / "Kitchen note" start 16 px from the bottom (dialog 16–512, buttons 496–568), so a swipe is needed every time. In Mark served with 14 lines, "Mark 14 served" is about 700 px down (dialog 496 / 1212). It all scrolls, so nothing is blocked (201829, 205240).
- **QA26T-9** · The Remove sheet opens at the top while the pre-ticked line (the last, Malai Boti) is off-screen. "Remove 1" doesn't say which line (203635 vs 203653).
- **QA26T-10** · "Discard" on a held round (T3, 20:53) threw it away at once, with no confirmation and no undo.
- **QA26T-11** · Offline in landscape, the two banners push "Send to T4" 8 px past the bottom edge (button bottom 536 in a 528 viewport) (204915).
- **QA26T-12** · RTL tiles: the time reads "8:57 کھانا PM" with "PM" split from its time (202842).
- **QA26T-13** · Small wording and state slips:
  - The inbox badge reads 1 while Inbox › Open is 0 (210124).
  - A paid table's sheet still says "Bill so far · before service charge and tax" (205502).
  - A Cooking line offers "Mark served" (Reshmi Kabab, 203801).
  - The landscape Bill panel covers the sheet and cuts the "Bill asked 8:40 PM · the counter has it" box in half (204135).
  - The portrait order screen header says "Dine in", not the table. The table only shows in "Send to T6" (202945).

## QA25T retest

| Item | Result | Evidence |
|---|---|---|
| -1 sheet doesn't scroll | **FIXED** | T6 15 lines: `.tv__b` 403 / 1094, swiped to the last line (Malai Boti); its actions open above the action bar (203534, 203601, 203615) |
| -2 Back closes the app | **FIXED** | Back closed the person menu, table sheet, item dialog, keyboard; went from order screen to floor (with the leave guard when the cart had items, 204655) and from Me to Dine in; Back on the floor does nothing; the app never left (mResumedActivity checked each time). Force-stop with an unsent cart: the cart came back as a held round ("1 held" on the tile, "1 order not sent · Resume"), all 4 lines and "+ Hot" kept, Rs 6,130 (202112, 202139, 202155). The waiter signs in again. See the new QA26T-2 for what the force-stop broke. |
| -3 chips to Sides / Drinks / Desserts | **FIXED** | `.pills` overflow-x auto 532 / 734, swipe → scrollLeft 202, all three tappable (202945) |
| -4 item dialog hides Spice level | **FIXED** | Spice level fully visible, Hot picked; required size choice (Mutton Karahi Full) picked; the whole dialog scrolls (201829, 201857, 201944). Action below the fold: QA26T-8 |
| -5 offline first round | **FIXED** | Seated T1: "Reconnecting… 1 order waiting to send · Send still works — it waits here", arrived as Round 2 at 8:46 with all 3 Lassi (204509, 204515). Floor: "Hub offline — a round on an open bill waits here…; a new table needs the hub" (204548). Free T4: "Seating a new table needs the hub", "Needs the hub to seat T4", Send disabled, cart kept; Send enabled by itself at 20:50:14 and sent (204915) |
| -6 Needs you empty in landscape | **FIXED** | `.dn-ny__b` 184 / 184, 2 rows readable (203904) |
| -7 tile / sheet / Needs you disagree | **PARTLY** | Paid = "To clean" on tile, sheet and Needs you (T1, T2, T6 ✓, 205141, 205502). Seated → Cooking → With you → Eating → Bill asked agreed on T1, T2, T4, T6. Still off: T6 "Counter ready" with 6 dishes "Take it now" on the tile and sheet, but not in Needs you (badge 2: T1, T2) (203904, 203534); free T3 with a held round: tile "1 held", Seat sheet silent (205355); T2 Needs you row has a flame icon while the tile says ✓ With you (203904) |
| -8 Food-ready box vs Serve tile | **FIXED** | T2 "4 ready", T6 "6 ready" matched their green boxes (203925, 203534) |
| -9 comp waiting box under the action bar | **FIXED** | "Waiting for approval — Rs 1,200 comp · Withdraw" fully inside the sheet (203801) |
| -10 held round invisible, no portrait Hold | **FIXED** | Portrait Hold present and works; T3 tile "1 held" (203844); T1 tile "1 held" after the kill (202124). Open orders page not rechecked |
| -11 landscape layout | **PARTLY** | Order screen fixed: full-width cards, full names (201809). Floor still shows about 1½ rows of tiles under header + banner + chips (203904); table sheet orders band is thin when the green box shows (203925) |
| -12 "Day not started" banner squeezed | **PARTLY** | Portrait still puts "· QA Desi Restaurant · 8:12 PM" in a middle column that wraps to 2 lines (201244); landscape fine (201300) |
| -13 takeaway ACTION on the waiter tablet | **NOT FIXED** | 20:28 "Token 6 · بیگ تیار — کاؤنٹر پر حوالے کریں · 1 × Seekh Kabab ×6 · Kheer ×1" card on Bilal's floor (202842). Logcat shows two `reportShown` alerts at 20:23 and 20:25 |
| -14 no portrait language, avatar dead | **FIXED** | Avatar is a 56 × 56 button and opens Me; Me has Language English / اردو (84 × 48, 64 × 48); landscape menu buttons also 84 × 48 / 64 × 48 (202726, 201333) |
| -15 landscape Serve tile opens nothing | **FIXED** | Opens Mark served; all Ready lines pre-ticked (T2 3/3, T6 14/14) (203942, 205240) |
| -16 handed-over lines "Not tracked" | not seen | Day not closed during my session; handed lines read "With you" / "Served" |
| -17 Device health layout | **FIXED** | Label and value separate, "Turn off" doesn't overlap (202742). New: untranslated in Urdu (QA26T-4); rows sit flush to the card edge (no side padding) |
| -18 "Start a new bill" | **FIXED** | Paid T2 → "New bill · Round 2" (205201). The empty-cart ring is still cut at the bottom |
| -19 Quick add < 48 dp | **FIXED** | 132 × 48 |
| -20 Comped pill stretch | not seen | |
| -21 lines vs units | **NOT FIXED** | T2: "Served all 4 to T2" and "Serve · 4 ready" vs "Mark 3 served" (203925, 203942) |
| -22 promises jump | **PARTLY** | T1's cart read "All ready by 9:15 PM" at 20:20 and "8:56 PM" after the restart / Resume at 20:21; sent as 8:57 |
| -23 keyboard squeezes results | **NOT FIXED** (worse in landscape) | Landscape WebView 256 px with the keyboard; no results visible (202338). Portrait not rechecked |
| -24 takeaway Urdu landscape | not seen | |
| -25 line actions open under the action bar | **FIXED** | The sheet scrolls the tapped last line into view, with Remove / Comp above the bar (203615) |

Count: FIXED 15 (-1, -2, -3, -4, -5, -6, -8, -9, -10, -14, -15, -17, -18, -19, -25), PARTLY 4 (-7, -11, -12, -22), NOT FIXED 3 (-13, -21, -23), not seen 3 (-16, -20, -24).

## Touch and layout (CDP, CSS px = dp)
- No button or link under 48 dp on the portrait floor, portrait table sheet, landscape floor, landscape sheet or landscape order screen (scan of every visible button, link and input). Tiles, slots and chips are 56–111 dp tall.
- No `overflow:hidden` box clipping content on those screens. The off-screen items found are all inside scrollers.
- Clipped: QA26T-11 (Send 8 px past the bottom while offline), and the dialog footers (QA26T-8, they scroll).
- Urdu: portrait Me and floor, landscape floor. Data stays English (hall names, dishes) as in QA25; UI text is English only in QA26T-4.

## Tap → screen change (CDP: pointerdown → first frame with the target text)

| Action | ms |
|---|---|
| Add to order (Chicken Karahi Half, Hot) | 76 |
| Send T1 round 1 (4 lines, after Resume) | 554 |
| Send T2 (4 items) | 383 |
| Send T6 family round (15 lines) | 285 |
| Send T4 (after the hub came back) | 387 |
| Remove 1 (Malai Boti) | 24 |
| Mark served / Served all, Ask for bill | the screen changes at once (optimistic); "Bill asked" was on the tile within 2 s |

## Real tablet vs Chrome (only seen on the device)
1. **Touch scroll chaining (QA26T-1).** A finger pan latches on the first `overflow:auto` box under it; `overscroll-behavior: contain` on a box that doesn't overflow swallows it. At 1568 px in Chrome the cart fits, and a wheel never meets it.
2. **Android process life (QA26T-2, -3).** A force-stop kills the main and `:alerts` processes; the alert service didn't come back. With 73 MB free, Home lets the low-memory killer take the POS. Neither exists in a browser tab.
3. **Back** is now handled by the app on every screen I tried (QA25T-2 fixed). The leave guard comes up for an unsent cart.
4. **The real keyboard** in landscape leaves a 256 px WebView (QA26T-6, QA25T-23).
5. **TCL rotation policy (kit note).** The TCL system turns auto-rotate back on each time the POS comes to the front (`VZWSettingsObserver accelerometer_rotation 0 → 1`), so the tablet followed its sensor. I could only force portrait or landscape with `wm set-fix-to-user-rotation enabled` plus `user_rotation`. Restored at the end (`default`, auto-rotate on). A real waiter turning the tablet gets the sensor's orientation, which is fine.
6. **Hub stop instead of Wi-Fi off** kept wireless adb alive. Both offline cases worked.

## Test notes and limits
- Coordination: every action is in `qa26-waiter-log.md`. The comp request went as "WAITING: comp sent 20:37:59", approved at 20:41 and paired with Sana's cash drop (relay Q27). I answered the Chrome tester's question in the log: I removed Malai Boti myself at 20:37 (free removal, not cooking yet), as the "last line" test.
- "Void and comp the last line": the last line (Malai Boti) was not cooking yet, so the app offered Remove (free), not Void. I removed it, then comped the new last line (Reshmi Kabab, Rs 1,200). A Void on a printed last line was not done. The app offers "Void · Needs approval" on printed lines (203635).
- My first Back on T1's Seat sheet (20:17) seemed not to close it (my check may have caught the closing animation). The later Backs on sheets closed them, so I don't count it.
- I typed Lassi (2 sweet, 1 salted) as T1's round 2, not the Kashmiri Chai written in one log line.
- Not tested: sleep / alerts with the screen off (the alert service was down, QA26T-2), a Void on a printed line, the portrait keyboard, Open orders page, Urdu takeaway, the day close ("Not tracked").
- State left: T1, T2 and T6 are paid, "To clean". T4's bill is asked (Rs 549 cash). T3 and T5 are free. The tablet is signed out, auto-rotate restored, CDP forwards removed. The alert service on the tablet is still down (QA26T-2). No code was changed, nothing was committed or pushed.

## Lead rulings (13 Dec)

| Item | Severity | Lane |
|---|---|---|
| QA26T-1, QA26T-5, -6, -8, -9, -11, -12, -13 (layout parts), QA25T-11, -12, -21, -23 | MAJOR / MINOR / NIT | tablet-layout-qa26 |
| QA26T-2, -3, -4, -7, -10, -13 (state parts), QA25T-7, -13, -22 | MAJOR / MINOR / NIT | tablet-app-qa26 |

- QA26T-1 (class rule, replaces part of the QA25T layer): one scroll container per axis in a region. Never put overflow:auto or overscroll-behavior:contain on a box nested inside another scroller on the same axis; the outer box scrolls. The layout gate must SWIPE (CDP touch pan) every scroll region at 600 × 928 and 1000 × 528, en and ur, and reach the last item; measuring overflow alone is not enough.
- QA26T-2: the alert service heals itself. After any app start (cold start, force-stop, update, reboot) the main process binds / starts the service and the socket reconnects with backoff; the health check that finds it down restarts it. Gate: force-stop → reopen → "connected" within 10 s, on the real tablet.
- QA26T-3: the POS stays alive and signed in. A foreground service keeps the main process above the low-memory killer while a waiter is signed in, and the sign-in survives a cold start until the normal idle timeout (device-bound token).
- QA25T-13 (second time): fix the class, both the hub's alert targeting and the native alert path; an order-taker tablet gets no takeaway alert of any kind. Test from the hub's targeting to the device.
- QA25T-21: one unit everywhere (portions): "Served all n", "Serve · n ready", "Mark n served" and "n dishes" count the same thing.

# 02a-DINE floor — build vs frames (lane U1a)

Build shots in this folder carry the frame's name (`design/screens/<name>.png` ↔ `build-shots/<name>.png`).
They come from `apps/client/playwright.dine-shots.config.ts` (a demo hub per scene, `e2e/dine-shots/dine-demo.ts`).

## Owner rulings on the U1a report (binding)

| # | Difference from the frames | Ruling |
|---|---|---|
| 1 | Default floor filter | **Mine** on an order taker's one-screen Dine in tablet; **Everyone** on the kiosk, for a manager (branch-wide force release), and on a many-screen tablet. Each device remembers its last choice (browser storage, per device). |
| 2 | Portrait: the legend is a row over the map (the frame has none there) | Kept: one line, never wraps, 56 px tall, scrolls sideways inside the row; its fixed height never pushes the tiles. |
| 3 | Landscape: Held + Seat a table (or New order) under the legend in the side column (the frame has none) | Kept. |
| 4 | The "Dine in · {floor} · your N tables" context only on a one-screen Dine in device; other tablets and the kiosk keep the brand block (so FloorKiosk shows the brand, not "Dine in") | Kept. |
| 5 | Tiles show minutes seated / Bill n min / No order n min where the frames show promise times ("Food 9:12 PM", "Naan 9:15 PM") | Kept until U1b. |
| 6 | Q-25 (02a v1.1.6) | Spec behaviour kept: the zone heading names the assignee when every tile there has the same one; the tile shows the holder's full name; a taken tile whose assignee differs gets the hollow avatar; a FREE tile shows its assignee muted ("for Bilal" / "for you"). |

## Frame → build shot

| Frame (`design/screens/`) | Build shot (`build-shots/`) |
|---|---|
| Floor__800x1280__en.png | Floor__800x1280__en.png |
| Floor__1280x800__en.png | Floor__1280x800__en.png |
| FloorRush__800x1280__en.png | FloorRush__800x1280__en.png |
| FloorRush__1280x800__en.png | FloorRush__1280x800__en.png |
| FloorEmpty__800x1280__en.png | FloorEmpty__800x1280__en.png |
| FloorEmpty__1280x800__en.png | FloorEmpty__1280x800__en.png |
| FloorOffline__800x1280__en.png | FloorOffline__800x1280__en.png |
| FloorOffline__1280x800__en.png | FloorOffline__1280x800__en.png |
| Floor__800x1280__ur.png | Floor__800x1280__ur.png |
| Floor__1280x800__ur.png | Floor__1280x800__ur.png |
| FloorKiosk__1920x1080__en.png | FloorKiosk__1920x1080__en.png |

## Fixed in the shot review

- "Check bill printed" ran past the tile's edge in landscape: tile marks now wrap inside the tile.
- The context's sub line ("All floors · your 7 tables") was hidden under 1500 px (a rule that makes room for tabs);
  the one-screen bar has no tabs, so it shows.
- Portrait: "Dine in" was cut to "Din…" by the alerts line (01d #57) beside it; the alerts line now sits under it.
- Urdu portrait: the three Nastaliq lines overlapped in the 80 px bar; the bar grows on that screen only.
- Targets under 56 px: Mine / Everyone (48 / 52 px) and the legend buttons (44 px landscape, 55 px portrait) are 56 px.
- "Check bill printed" / "Reopened" showed in English in Urdu (05's `tables.mark.*` have no Urdu): the tile uses
  `dn.t.printed` / `dn.t.reopened` (urdu-todo.md).

## Other differences

- The kiosk frame sets floors side by side (Ground | Family Hall); the build gives each floor the full width, in rows.
- The kiosk shows its brand block (ruling 4), not "Dine in · 20 tables · 13 seated"; the kiosk's brand block is cut
  at the top ("Main" / "Main · Cashier kiosk" / "Customer screen" in 80 px). That block belongs to the shell / desk
  lanes and is not changed here (open).
- "Check bill printed" on G4 / F4 (Floor, FloorOffline, FloorKiosk, Urdu) comes from today's base, where Ask for bill
  still records a print. Once lane qa7-money (05 R7-4) lands, Ask for bill records none, so these tiles show the mark
  only after a real Check bill tap; the frames show none. The tile only reads the printed time (no change here).
- The build's numbers differ where the demo data differs (e.g. "your 7 tables" vs the frame's 9).

## Data the hub does not send today → U1b

- Food ready (G2 "Ready · 3", Needs you "Food ready · Serve"), Naan waiting / Send naan, Paid · food coming: not built (U1b).
- Late on a tile and in Needs you comes only from the holder's own slip warnings; the demo hub raises none, so the shots show F3 as Cooking where the frame shows Late 6 min.
- The demo hub's floors have no zones, so the headings are floor names only (the build shows a zone after the floor when there is one, never "No zone").

## U3 sheet (02a v1.1.15 DN-22)

Build shots from `apps/client/e2e/dine-shots/sheet.shots.ts` (scene `SHEET` in that file: real orders with lines through
02b's fixture `appendOrder`, real 03b stage events, the naan round and Owais's lock as real `SubmitOrder { hold }` /
`OpenTable` commands, the void as 04's `raiseVoid`, the phone's rows as real `MarkReadyToServe`). Each shot first
asserts the frame's behaviour (slot order Add · Serve · Bill · More, the one promise box, the frame's own strings).

| Frame (`design/`) | Build shot (`build-shots/`) |
|---|---|
| SheetCooking__800x1280__en / __1280x800__en / __800x1280__ur / __1280x800__ur | SheetCooking__{800x1280,1280x800}__{en,ur}.png |
| SheetReady__{800x1280,1280x800}__en | SheetReady__{800x1280,1280x800}__{en,ur}.png |
| SheetLate__{800x1280,1280x800}__en | SheetLate__{800x1280,1280x800}__{en,ur}.png |
| SheetNaan__{800x1280,1280x800}__en | SheetNaan__{800x1280,1280x800}__{en,ur}.png |
| SheetBill__{800x1280,1280x800}__en | SheetBill__{800x1280,1280x800}__{en,ur}.png (the ask just tapped: the 5 s "Bill asked for G4 · Undo" toast) |
| SheetLocked__{800x1280,1280x800}__en | SheetLocked__{800x1280,1280x800}__{en,ur}.png |
| SheetApproval__{800x1280,1280x800}__en | SheetApproval__{800x1280,1280x800}__{en,ur}.png |
| QuickAdd__{800x1280,1280x800}__en | QuickAdd__{800x1280,1280x800}__{en,ur}.png |
| OrderNaanAfter__{800x1280,1280x800}__en | OrderNaanAfter__{800x1280,1280x800}__{en,ur}.png |
| WaiterReady__390x844__{en,ur} | WaiterReady__390x844__{en,ur}.png |
| WaiterEmpty__390x844__en | WaiterEmpty__390x844__en.png |

Not shot: SheetMore, SheetOffline, RotateSheet (not in the U3 brief's list).

### Layout

- Portrait 800×1280: fixed in this lane — the U3 sheet is now a bottom sheet (80 %, `.tv.tv--u3`), as the frames and
  Quick add. (The first shots drew it as a 600 px side panel.)
- Landscape: the frame keeps the floor live beside the sheet (Mine / Everyone, tiles with promise times); the build dims
  the map under the scrim.
- The header is the existing sheet header (code, "Your table" / "Owais's table", state word, "Open n min · since",
  guests · seats, the lock pill), not the frame's one-line "Table G1 · Ground / 4 guests · Bilal · seated 8:39 PM (25
  min)" with the state pill beside the close button.
- The four slots are fixed-width buttons centred in the footer (landscape: ~118 px each with space either side); the
  frames stretch them over the full width. Icons differ (Add: a bowl, not "+"; More: a chevron, not "···"). An empty
  row is kept under the slots (the offline slot, QA7-15).
- Rounds: the build lists the newest round first and calls them "Round 2 / Round 1" with a "Food at 9:17 PM" corner;
  the frames list "1st order" first and show the round's time alone. A served round is folded ("Served · 3 items")
  where the frames open its lines (SheetBill, SheetApproval).
- An unfired line reads "Later" (the frames: "Cooking"). A slot-station quantity is split into one-unit lines by the
  hub (02b STAB-5), so F1 + F2's "2× Raita" is two lines (one served, one later).
- SheetBill: the bill part sits in the footer above the slots, so with it open the rounds get little room (landscape:
  the round header is cut under the footer). The frame shows the totals under the promise box with the round below
  and only Print check bill above the slots; the build also shows Ask for bill (greyed after the tap) beside Print.
  The frame's counter line names the cashier ("Sana has G4 at the top of her queue"); the build has no such data.
- OrderNaanAfter: the "after karahi · you send it" mark stretches the line's width (the frame: a small chip); the naan
  line shows "–" where the frame shows "~8:29 PM"; the cart has no "Food together at · tell the table" box and no
  "Naan: you tap Send naan…" line in the build; the quantity chips' "×n" sits at the chip's left edge (also in Quick
  add), the frames centre it.

### Data and behaviour

- The promise box keeps the spec's priority (Late → Ready → Bill asked → Food together at): SheetCooking's frame
  shows "Food together at" with "Serve · 1 ready", which the build never draws together — the demo's G1 has nothing at
  the pass so the box reads "Food together at". "in 8 min · on time" is "in 13 min" (no "on time" part).
- SheetReady: "Take it now, or let Owais (free) take it" is "Take it now." (no free-colleague data).
- SheetLate: "Kitchen now says 9:10 PM" is not drawn (the late box has no new kitchen time); "Hurry the kitchen" and
  "Send what's ready (salad)" are not built — the build shows the normal "Served all 1 to F3" bar for the ready line.
- SheetNaan: "Naan takes 3 min — send it now and it comes hot with the karahi" is "Naan waits — send it when the
  karahi is close." The held round has no "held — after karahi" sub-line per line, and its Send naan is a plain
  button in the round header (the frame: an orange button on the line).
- SheetLocked: "on Tablet 2 · since 9:01 PM" is not drawn (the map tile has no lock device / time).
- SheetApproval: "Waiting for Imran · void 1 seekh kabab / He answers on his own phone…" is "Void waiting · 1 Naan /
  Asked by Bilal · a manager answers on their own phone." (the card names the asker, not the approver); the line's
  "1 of 2 to void · price kept until approved" is the orders header's "Rs 30 void waiting · still on the bill until a
  manager approves".
- QuickAdd: there is no hub `top-items` route yet, so the sheet lists only this table's items (no Chai / Kheer
  "dessert time" rows); the sum line is "6 items · Rs 280", not "4 naan + 2 drinks · naan 9:09 PM".
- WaiterReady: the demo phone is Bilal's, so both rows read "your table" (the frame: Owais's phone with "Bilal's table"
  and "your table"); "I served … / Bilal sees 'Served by Owais'" shows only on a colleague's table. The phone has no
  "Owais · Ground + Family Hall" sub-title (the build: "Live · 9:04 PM") and no "Naan coming" row. The 01d "Waiting: 2
  new · Open inbox" banner (the two ready alerts) sits over the list.
- Money and item names are the demo menu's (Chicken Karahi Rs 1,200, Naan Rs 30, Water, Raita), not the frames'.
- Urdu: "Open n min", "since 8:39 PM" (sheet header) and "Food at 9:17 PM" (round corner) show in English
  (`sheet.open_for`, `sheet.since`, `tv.food_at` wait in 02a / 02b `urdu-todo.md` for a native check; the i18n guard keeps
  them out of `ur.ts` until then). The slots' Nastaliq word and sub-line overlapped in the first shots; fixed in this
  lane (Urdu slot line-height), tight but readable.

### Seen in the shots

Fixed in this lane (shots retaken): Print check bill's sub-line now sits under its label inside the button; a held
round shows no kitchen time (02a §6.17: `next_promise_ms` skips held orders), so SheetNaan's held header fits on one
line. Left (reported to the lead, 01d top bar, not this lane):

- OrderNaanAfter portrait: the top bar's "Alerts: Bilal — pauses at 11:04 PM" runs under the "Live" pill.

## U4 More, pickers, Give, CleanWarn, offline (02a v1.1.16 DN-23 – DN-29)

Build shots from `apps/client/e2e/dine-shots/more.shots.ts` (scene `U4` in that file: real orders with lines through
02b's fixture `appendOrder`, real 03b stage events; G7's bill closed with its karahi and 4 naan still cooking; Owais
signed in on his own tablet; CleanWarn from the hub's real `409 TABLE_HAS_UNSERVED` to the tablet's own Mark clean;
SheetOffline from the page's socket closed and the network refused, the round sent from G1's order screen while offline
and the Ask for bill queued). Each shot first asserts the frame's behaviour and its words (tr(), en and ur).

| Frame (`design/`) | Build shot (`build-shots/`) |
|---|---|
| SheetMore__{800x1280,1280x800}__en | SheetMore__{800x1280,1280x800}__{en,ur}.png |
| MovePick__{800x1280,1280x800}__en | MovePick__{800x1280,1280x800}__{en,ur}.png |
| JoinPick__{800x1280,1280x800}__en | JoinPick__{800x1280,1280x800}__{en,ur}.png |
| GiveTable__{800x1280,1280x800}__en | GiveTable__{800x1280,1280x800}__{en,ur}.png |
| CleanWarn__{800x1280,1280x800}__en | CleanWarn__{800x1280,1280x800}__{en,ur}.png |
| SheetOffline__{800x1280,1280x800}__en | SheetOffline__{800x1280,1280x800}__{en,ur}.png |

Not shot: Split back (asserted in the golden service, `02-golden-service.spec.ts` step 3: `.mt[data-split-off]` "T1 ·
split off · 2 orders"); the TABLE_NOT_YOURS message (golden service step 7).

### Differences from the frames

- SheetMore: G5 has no order, so Cancel is not drawn (spec DN-23: "a seating with no order: Cancel is not drawn"); the
  frame draws it. Icons differ (Join: a branch, not "H"; Split: chevrons; Guests left: a check, not a broom; Call a
  helper: a hand, not a bell). The close is a square-ish bordered button, not the frame's round grey one.
- MovePick: every free table is listed (the demo floor has 14 free); the frame shows a few. Too-small tables keep the
  normal tile border with "· too small" in the sub-line; the frame greys the whole tile.
- JoinPick: the demo's F1 has 4 seats, so "Join F1 + F2 · 8 seats" (the frame: 9). The lead is "Join a free table to F1
  · same floor only" (the frame: "… next to F1 …"). The hint is plain muted text (the frame: a boxed info line).
- GiveTable: shot as the holder (sub "your table"); the frame is the manager's Force move ("Bilal's table · you are the
  manager"). The hub's candidates include Imran and Owner ("not signed in"), the demo directory's people. The picked
  row is a tinted row without the frame's check mark.
- CleanWarn: the count is the hub's units (karahi 1 + naan 4 = "5 items"; the frame: "2 items"), the lines "Chicken
  Karahi, 4 Naan" without "(cooking)". The sub-line is the holder's name only (the frame: "Paid 8:59 PM · Owais"). The
  frame's kitchen-ticket party note is post-pilot (DN-G11b) and not drawn. "A manager must approve…" is plain muted text
  (the frame: a boxed line). The one button is OK; the frame's "Ask a manager to clean G7" is a line above it (spec).
  The v1.1.14 "To clean" sheet stays drawn behind it (portrait: its header shows above the bottom sheet; landscape: a
  40 px strip of it beside the side panel); the frame shows the floor behind.
- SheetOffline: the rounds read before the drop and the queued round are drawn, Add is live (fixed in 55e1c4e3). The header is the U3
  sheet's ("Your table · Ordered · Open 25 min"), not "Table G1 · Ground"; the box is orange on cream (the frame:
  red on pink). The as-of time reads 9:04 PM (the demo goes offline at the frame minute).
- Urdu: floor names ("Ground", "Family Hall") and staff / item names stay Latin (config data).

### Seen in the shots

- Fixed by the lead (55e1c4e3, 02a v1.1.16 DN-29): the sheet re-opened offline drew only the queued round (now the
  rounds this device last read for the seating stay), and Add was greyed "Needs the hub" (now live on my own table:
  the order screen opens without the lock and its Send queues).
- Not a bug: SheetMore landscape, Urdu — the seating line ends on "نہیں", whose final letter reads like a cut glyph;
  the line fits (checked against the string).

## Lane U1b — tile numbers, Floor now, the Ready label, the phone

Shots: `floor.shots.ts` (Floor, FloorOffline, FloorKiosk on the seeded `floor-scene.ts` TILES scene: real orders,
so each number comes from the hub; FloorKiosk is the manager, Imran, + a new `FloorKiosk__1920x1080__ur`),
`ready.shots.ts` (`ReadyInbox__800x1280__en/ur`, `ReadyInbox__390x844__en`: no frame, the inbox's "G2 · 3 dishes"),
`topbar.shots.ts` (`TopBarOrder__800x1280__en/ur`: no frame, the order bar of OrderNaanAfter), and the U3
`sheet.shots.ts` WaiterReady / WaiterEmpty retaken. FloorRush and FloorEmpty keep U1a's scenes.

Closed: ruling 5 above (tiles now show "Food 9:13 PM", "Ready · n", "Late 6 min", "Bill 6 min", "No order 4 min");
"Paid · food coming" (G-row "Paid · food coming · n items" then "To clean", one row per seating); the WaiterReady
sub-title ("Bilal · Ground + Family Hall"); the OrderNaanAfter top bar (the alerts line is the pill's third line).

Left, against the frames:

- "Ready · 2" where the frame reads "Ready · 3": `ready_lines` counts LINES (02a §6.17, 03b v1.0.24 DN-K); the frame
  and the toast ("G2 · 3 dishes", 01d DN-16a: Σ quantity) count dishes. Karahi + 2 naan is 2 lines, 3 dishes.
- F1 + F2 reads "Cooking · 24 min" where the frame reads "Eating · Naan 9:15 PM": the held naan round keeps the tile's
  state COOKING (02a state, not this lane), and its own time is U4's (DN-G25: a held round's promise_ms).
- The phone's floors are the floors of the tables the waiter holds (the client has no assigned-floor list).
- Floor now lists more rows than the frame (every Bill asked and To clean); the approval row is below the fold at 1080.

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

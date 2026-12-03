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

## Other differences (data the hub does not send today → U1b)

- Food ready (G2 "Ready · 3", Needs you "Food ready · Serve"), Naan waiting / Send naan, Paid · food coming: not built (U1b).
- Late on a tile and in Needs you comes only from the holder's own slip warnings; the demo hub raises none, so the shots show F3 as Cooking where the frame shows Late 6 min.
- The demo hub's floors have no zones, so the headings are floor names only (the build shows a zone after the floor when there is one, never "No zone").

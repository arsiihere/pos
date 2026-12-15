# Pass round 3, part 2 — built screens

The rush as built on `lane-05/pass-r3b` (03b v1.0.46 KR3-16 to KR3-21), next to `../../Final.webp` and
`../../FinalUrdu.webp`. Made by `apps/client/e2e/03b-r3b-shots.spec.ts` with `R3B_SHOTS=<this folder>`:

| File | Window | Language |
|---|---|---|
| `rush-1333x728-en.png` | 1333 × 728 (the TCL Pass tablet) | English |
| `rush-1333x728-ur.png` | 1333 × 728 | Urdu |
| `rush-1280x800-en.png` | 1280 × 800 (the e2e tablet) | English |
| `rush-1280x800-ur.png` | 1280 × 800 | Urdu |

The orders: T1, T2 cooking (T2's Seekh Kabab cooking past 1.5 × its cooking time: soft orange row + ⏱), T3 past its
ready-by (orange edge, ⏱ in the head), T5 ready and not collected (soft orange card, ⏱ beside Hand over), T6 with 15
Pass dishes over 5 stations, Token 1 paid and ready, Token 2 unpaid. The Tandoor's screen is offline (red strip with
"Give me more"); Counter and Handi have no screen.

## Dishes shown per card (logged by the spec)

| Window | T1 | T2 | T3 | T5 | T6 | Token 1 | Token 2 |
|---|---|---|---|---|---|---|---|
| 1333 × 728, part 1 (9-dish T6) | 2/2 | 3/3 | 2/2 | 1/1 | **3/9** | 1/2 | 2/2 |
| 1280 × 800, part 1 (9-dish T6) | 2/2 | 3/3 | 2/2 | 1/1 | **4/9** | 2/2 | 2/2 |
| 1333 × 728, part 2, en and ur | 2/2 | 3/3 | 2/2 | 1/1 | **15/15** | 2/2 | 2/2 |
| 1280 × 800, part 2, en and ur | 2/2 | 3/3 | 2/2 | 1/1 | **15/15** | 2/2 | 2/2 |

Every card is as tall as its dishes; no card scrolls. T6 spans 3 of the 4 columns with 3 dish columns by station, and
all 15 rows fit on one screen once the page is scrolled to it. The screenshots are taken at the top of the page, so
T6's last rows are below the fold there.

## Same as the design

- Four columns (~316 px at 1333, ~302 px at 1280); T6 grows sideways into station columns.
- Rows 48 px; the station heading over its rows; Start / Done 38 px pills; the not-printed and offline marks.
- Dish late (a): a soft orange row with "⏱ minutes"; a next-round dish shows "⏲ h:mm", orange "due now" when its time
  comes.
- Hand over opens the waiter names inside the card (table's waiter first), no sheet over the screen.
- No takeover panel; the red strip carries the offline station and "Give me more".
- Nothing under the cards when the band is empty.

## Remaining differences

1. **Card order.** Cards keep their slot from arrival (KR3-16 keeps the slot rule), so T6 sits where it arrived, under
   the first row, not top-left as in the design. Tidy packs the columns; it never re-orders by size.
2. **Empty space beside a wide card.** A short card's column ends above the next wide card (under T1 / T2 here); the
   design's cards happen to fill the rows. That space is kept rather than moving cards (slot rule).
3. **Truncated names in a wide card.** In a ~300 px dish column with two pills ("Start" and "Done", owner ruling KR3-1),
   long names end in "…" ("Chicken Kar…"). The design shows one pill, so it has room.
4. **Next-round dishes** show Start + Done and the ⏲ time (owner ruling: Start / Done on every dish); the design shows
   ⏲ only.
5. **Quantities.** The kit's T6 has separate lines (two Naan, two Seekh) where the design writes "×n"; and "0 of 15
   done" where the design has "7 of 15 done" (the kit's dishes are all still cooking).
6. **"Ready 7:04 PM"** keeps AM / PM (the app's clock format).
7. **Avatar and inbox** are today's (initial circle, neutral badge), not the design's square.
8. **Station names** come from set-up and stay English in Urdu.

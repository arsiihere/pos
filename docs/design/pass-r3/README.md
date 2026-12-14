# Pass redesign · Round 3 (owner-approved 14 Dec 2026)

Design source: Claude Design artifact "Pass screen redesign" (https://claude.ai/artifact/8tkpDWbwNe98VyB9c6mQkK), Round 3 frames.
The pictures here are local renders of those frames (same HTML, fonts from @fontsource). `src/` holds each frame's HTML: static markup with inline styles, so exact sizes, colours and the SVG icon paths can be read from it.

Target device: the Pass tablet (TCL, landscape, **1333 × 728 CSS px**, Android "Display size: smallest"), on the pass counter or in Kashif's hands, ~40–60 cm away. Portrait < 761 px wide shows a "Turn the tablet sideways" screen (empty-state component, new text).

| Picture | What it shows |
|---|---|
| `Final.webp` / `FinalUrdu.webp` | The rush screen, en / ur: the target |
| `Late3.webp` | The three late levels beside a calm card |
| `Icons.webp` | Icon legend: every icon, its colour, when it shows (en + ur) |
| `Motion.webp` | Motion, buzz and sound per trigger, before / during / after |
| `Taps3.webp` | Tap table: every task same as today or fewer |
| `WordsIcons.webp` | One card before / after (words → icons) |
| `States-round1.webp` | Every card state (round 1 wording; icons per `Icons.webp` win) |

## What the design decides (owner rulings)

1. **Every dish row of every order is visible on its card, always.** No folding, no "+n more", no scrolling inside a card. Rows never move inside a card.
2. **Taps never more than today** (`Taps3.webp`). Start / Done on the dish row; Ready → Hand over → waiter, picked inside the card; Bag ready → Handed to customer; Reprint = printer icon in the card corner.
3. **Layout (c): four columns of cards as tall as their dishes.** A card keeps its slot from arrival to hand-over; a finished card leaves a gap; **Tidy** packs the columns (1 tap, shown only when there is a gap). An order with more dishes than one column holds (~8) grows sideways: the 15-dish T6 spans 3 columns with dish columns grouped by station.
4. **Dish row**: state icon at the row start:
   - ring = waiting;
   - amber flame = cooking;
   - muted tick = done; all ticks turn green together when the whole order is ready.
   Then name + quantity (16 px; bold while not done, muted when done). At the row end, only when needed: Start / Done pill, or Undo m:ss (dashed, 30 s), or one icon + number. Rows 48 px.
5. **Icons replace words** (`Icons.webp`):
   - printed = no mark;
   - not printed = orange printer-with-slash;
   - next round = ⏲ 8:00;
   - due now = orange ⏲ + Start;
   - dish late = ⏱ 18;
   - order late = ⏱ 6;
   - waiting at pass = ⏱ 9;
   - refunded = red ⊘ + struck-through name.
   Words stay only on buttons, "Due Rs …", IDs and dish names.
6. **Late at three levels** (orange family; red only for "don't cook" and the offline strip):
   - a. dish row soft orange + ⏱ minutes (cooking past **1.5 × its usual cooking time**) or ⏲ due now with Start;
   - b. order past its ready-by and still cooking: orange card edge + ⏱ minutes in the head;
   - c. ready and not collected past the restaurant's ready window (default 5 min): soft orange card + ⏱ minutes beside the main button.
7. **Card head**:
   - ID 26 px;
   - type icon + "Dine-in / Takeaway · Paid / Unpaid";
   - minutes since placed, or "Ready 7:12" in green;
   - "7 of 15 done" only on the long card;
   - printer icon 48 × 48.
   Station headings in small caps; an offline station's heading is red with ⚠.
8. **Station offline**: one red strip under the top bar ("Karahi screen is offline — cook its dishes from here"), and that station's dishes get Start / Done on the cards themselves. The strip also says which stations have no screen and which have their own. (Replaces the takeover panel under the cards.)
9. **Unpaid takeaway**: "Due Rs 3,118 · Pays at counter" panel + "Ask a manager" at the card foot, in the main button's place.
10. **Top bar**:
    - A · Pass · point;
    - filter segment with counts;
    - Live · clock · inbox · user.
    No "Alerts: … pauses at" line.
11. **Motion** (`Motion.webp`). One meaning each; nothing ever moves a card or button; ≤ 3 at once; no loops; "reduce motion" = colour only.
    - becomes late (dish / order / left waiting): 1 s flash + ±2 px shake + **150 ms buzz** (+ optional sound);
    - becomes ready: 1.2 s green glow;
    - new order: 0.3 s fade.
    Vibration and sound are restaurant settings; sound off by default.
12. **Urdu**: same icons and numbers, RTL. English dish names align to the icon side. Single-line Urdu labels at line-height 1.65. Everything fits 1333 × 728.

## Must-keep rules this changes (spec rows needed, owner approved the design)

- The fixed equal-height card grid (`PASS_GRID`, `fixedCardHeight`, card-height floor 260; contract M1–M6) becomes layout (c). Kept: slot stability, gaps, Tidy-only packing, new order → first free slot.
- "Long cards scroll inside" (M9-adjacent) → no inner scroll; long orders grow sideways.
- The station takeover panel under the cards (M16) → the red strip + Start / Done on the cards.
- The fixed status strip / footer boxes inside a card → the card foot holds the main button (+ ⏱), the Due panel, or nothing.
- New: dish late at 1.5 × usual cooking time (needs started_at + cook_ms on Pass rows; KDS already has both in LineDetail / LineTimer `plannedDoneMs`). Due-now for next-round dishes. Vibration / sound settings.

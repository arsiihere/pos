# Pass round 3, part 1 — built screens

The rush as built on `lane-05/pass-r3a` (03b v1.0.45 KR3-1 to KR3-15; re-shot after the density follow-up KR3-10 – KR3-15), next to `../Final.webp` and `../FinalUrdu.webp`.
Made by `apps/client/e2e/03b-r3a-shots.spec.ts` with `R3A_SHOTS=<this folder>`:

| File | Window | Language |
|---|---|---|
| `rush-1333x728-en.png` | 1333 × 728 (the TCL Pass tablet) | English |
| `rush-1333x728-ur.png` | 1333 × 728 | Urdu |
| `rush-1280x800-en.png` | 1280 × 800 (the e2e tablet) | English |
| `rush-1280x800-ur.png` | 1280 × 800 | Urdu |

The orders on the dine hub: T1 and T2 cooking, T3 past its ready-by (b: orange edge and ⏱ in the head), T5 ready and
not collected (c: soft orange card and ⏱ beside Hand over), T6 with 10 dishes ("0 of 9 done"), Token 1 paid and its
bag ready, Token 2 unpaid (third row: the area scrolls to it). The Tandoor's screen dropped (red strip; its dishes get
Start / Done; its heading red with ⚠). Counter and Handi have no screen; Karahi, BBQ and Drinks have their own.

## Same as the design

- Top bar 56 px: brand "Pass · Main", the filter segment with counts on every tab, Live, clock, inbox, person.
- The strip: the red "{Station} screen is offline — cook its dishes from here", then "…: no screen" and "…: own screens".
- Dish rows 48 px, one track, the icon, name and pill centred (Urdu too); the station heading 22 px over its rows and no
  other gap. Names read "Chicken Karahi · Half".
- No grey scroll-shadow bars; a card whose dishes scroll shows a soft fade at its bottom edge only.
- Tab counts plain numbers; the inbox badge neutral (cream), not red.
- Dish rows 48 px: ring / amber flame / tick at the start, "Name ×n" 16 px (bold until done, muted when done),
  38 px pills at the end, Undo m:ss dashed, the not-printed printer-with-slash beside the pills.
- Card head: ID 26 px, type icon + "Dine-in" / "Takeaway · Paid", minutes or "Ready h:mm" in green, "n of m done" on a
  long card, the 48 × 48 printer (Reprint). Station headings in small caps; an offline station's red with ⚠.
- Foot: one green main button only when it can act; the Due panel + Ask a manager for an unpaid takeaway.
- Late b and c as `Late3.webp`. Urdu: the same icons and numbers, RTL, English dish names on the icon side.

## Dishes visible per card (wholly, without scrolling; logged by the spec)

| Window | Card height | T1 | T2 | T3 | T5 | T6 | Token 1 | Token 2 |
|---|---|---|---|---|---|---|---|---|
| 1333 × 728, before | 243 px | 2/2 | 2/3 | 2/2 | 1/1 | **2/9** | 1/2 | 1/2 |
| 1333 × 728, after | 274 px | 2/2 | 3/3 | 2/2 | 1/1 | **3/9** | 1/2 | 2/2 |
| 1280 × 800, before | 279 px | 2/2 | 2/3 | 2/2 | 1/1 | **2/9** | 1/2 | 1/2 |
| 1280 × 800, after | 310 px | 2/2 | 3/3 | 2/2 | 1/1 | **4/9** | 2/2 | 2/2 |

Urdu: the same after (before, 1333 × 728 Urdu was worse: 54 px rows, T1 1/2, T2 1/3, T6 1/9). Token 1's second dish at
1333 × 728 is under its Ready Undo strip for its 30 s.

## Differences (part 1 keeps today's grid and slot rules, as asked)

1. **Card size and layout.** The design's cards are as tall as their dishes, four columns, T6 spanning three columns
   with dish columns by station. Built: today's fixed grid (every card one computed height, 3 columns at these widths,
   a long card's dishes scroll inside it). That is part 2's layout.
2. **One reserved bottom row (52 px).** The cards end at the always-reserved banner band (alerts, toasts; KQ26-2), which
   now also holds the dock's items (the offline bar, Refunded, "handed to customer · Undo") in its end lane. The
   design has no bottom row. Tidy is in the strip, only with a gap ("Tidy · 2"), as in `Taps3`.
3. **Status strip in the card.** It shows only while it holds something (the Ready's Undo, the part Ready words, card
   messages); in the design the Undo sits in the row / foot.
4. **Due now (a) and the dish-late soft row (⏱ 18)** do not show: the Pass has no due time for a dish not fired yet and
   no planned-ready time per dish (see the spec's "Data not on the Pass"). A not-fired dish shows ⏲ without a time.
5. **"Ready 7:04 PM"** carries AM / PM (the app's clock format); the design writes "Ready 7:12".
6. **Brand initial** is the person's ("P" for Pass) in today's avatar circle, not the design's "A" square.
7. **Station names** come from the branch's set-up (English on this kit), so the Urdu headings read "Handi", "Karahi";
   the design shows them in Urdu script.
8. **Inbox** shows its unread count (neutral cream badge, today's component) over the icon; the design shows the icon
   alone.
9. The **takeover panel** under the cards stays until part 2 removes it with its spec.
10. **Start and Done on every station** (owner ruling 14 Dec 2026, STAB-3 kept): a waiting dish shows Start and Done side
    by side on every station (no screen, screen offline, its own working screen), a cooking dish Done in the same place.
    `Final.webp` shows one pill per row and none on a waiting dish of a station with its own screen.

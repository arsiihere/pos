# Tap counts — before vs this design

**Before:**
- **Landscape** is the Chrome QA run of 30 Nov (Tablet 1 at 1704×958, landscape layout, `qa-local` rush kit).
- **Portrait** wasn't measured by the QA. The before-count is from the code (`FEATURES-AUDIT.md` c). Portrait has the same taps plus +2 to check the cart.

**After:** counted from these frames. A tap is a touch; typing is counted apart. Every count starts on the floor (Dine in) with the table visible.

| # | Journey | Before · landscape (QA) | Before · portrait (code) | After · portrait | After · landscape | Saved |
|---|---|---|---|---|---|---|
| J1 | **Seat a family of 6 + first order** (1 Full Mutton Karahi, 6 Roghni Naan, 2 Raita, 6 Soft drinks) | **25** · 0 typing · 4 screens, and the table seated on the first tap (ghost) | ≈ 23 | **12** — G3 · 6 · Start order · Full (on the karahi tile) · Roghni naan · ×6 · Raita · ×2 · Drinks · Soft drink · ×6 · Send to G3. With the companion hint: **11** | **12** (same path) | −13; guest count recorded; no ghost seat |
| J2 | **Second order: "aur 4 naan, 2 drinks"** | **12** · 3 screens | ≈ 12 | **5** — tile · Add · Roghni naan ×4 · Soft drink ×2 · Send to G1 · 2nd order | **5** | −7; the bill stays asked if it was |
| J3 | **Food ready → waiter alerted → served** | not possible on the tablet (no ready signal, no visible served control; QA D8) | not possible | **1** — "Serve" on the Needs you row (or the waiter's phone "I served G2 · 3 dishes"); from the tile **2** (tile · Served all 3 to G2) | **1** / **2** | from impossible to 1 |
| J4 | **Bill asked → guest pays at the counter** (pilot, ⚠️ changed 3 Dec) | ask **3** (and it printed: D1-6) | ask 3 | Ask **2** (tile · Bill — nothing prints, R7-4; the sheet shows cash and card totals and "Pay at the counter") · paper only if wanted: **+1** Print check bill (prints at the counter printer) · the guest pays at the desk as 05-DESK | same | −1; no print on the ask; both totals said before anyone pays |
| J4-pp | *Post-pilot:* paid at the table by card with code (collect and carry) | — | — | Bill 2 · **3** at the table (Guest is paying · Card · Taking the card to the counter) · desk **2** + 6-character code (row · Paid) | same | post-pilot |
| J4c | *Post-pilot:* same, **cash** with change | — | — | Bill 2 · **4** (Guest is paying · Cash · 10,000 · Taking Rs 10,000) · desk **2** (row · Paid: cash and 10,000 are pre-filled) · **1** Change given | same | the change is shown in notes on the tablet |
| J5 | *Post-pilot:* **split 3 ways at the table, cash + card + cash** | not possible on the tablet (QA) | not possible | **5** at the table (Guest is paying · Split · 3 · person 2 Card · Taking…) · desk **≈ 6** (row · 3× Paid with the methods pre-picked · 2 note taps) | same | from impossible; split agreed at the table |
| J6a | **Move the party to a bigger table** | **5** · 2 screens; the target list allowed a 4-seat table for 6 | 5 | **5** — tile · More · Move to another table · F5 · Move to F5 | **5** | same taps; too-small tables off, grouped by floor |
| J6b | **Family of 9: join two tables, then order** | **8** before the first item (seat-then-join detour; cross-floor allowed) | 8 | **7** — F1 · 9 · Seat now · More · Join a table · F2 · Join F1 + F2 (then Add). "Seat together" before seating is a Suggestion | **7** | −1; same floor only; no ghost |
| R | **Release a table nobody ordered at** | 4 (tile · More · Mark clean · confirm), wording "clean" | 4 | **3** — tile · More · Guests left — free the table | 3 | right word; ghost seats rarely exist (DN-G2) |
| T | **"Kitna time?" at the table** | open the cart and read the ring | same | **0** — Food together at 8:27 PM on the tile, the sheet and the cart | 0 | — |

Rotation mid-journey (cart, sheet, bill sheet) costs **0** taps and loses nothing (RotateCart, RotateSheet, RotatePay).

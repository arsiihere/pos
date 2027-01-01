# Kitchen round: what QA tests

Spec: `docs/specs/03b_KDS_Pass_Spec_v1.0.55.md`, rows KR4-1 to KR4-12. Branch `claude/kitchen-round`. Start only when the kit says **KIT READY** for this round.

**How.** Real taps in Chrome. No product code, no commit. Every result into the kit as soon as it is done: number, size, language, result, commit. Sizes: 1280x800, 1920x1080, upright 800x1280. English and Urdu (the kitchen screen as it is built). A new session continues at the first line with no result.

**What becomes a repair** (owner, 31 December): a wrong amount or stock, an order or data lost, a wrong dish or a missed allergy, staff who cannot finish their job, or one of the 12 rows below not doing what it says. Everything else is one line on the "After the trial" list in `docs/plans/08e-status.md`.

**Must stay as it is** (report 3, section 4): early Done brings the next dish at once; a tap on one screen shows on the others in 1 to 2 seconds; offline texts and the return; a second hand-over refused; another table's dish refused; "Send what's ready"; 30 s Undo of Done; "3 of 5 done"; a held round and a later pickup are never late too early; karahi, seekh and naan ready together.

## The 12 rows

| # | Do | Must be |
|---|---|---|
| 1 | Karahi (20 min) started, seekh of the same table done, wait past 25 min | The card has the late edge although the seekh is ready; it stays late until the karahi is done |
| 2 | The same minute on the kitchen screen, the Pass and the waiter's table and sheet | One number everywhere: "Karahi 8 min late". Also with two late dishes (the latest one), with a takeaway, after a reload. The clock sign never stands for anything else; "Priority" has no minutes |
| 3 | Karahi 20 min: look at 24, 25, 29, 30. Drink 1 min: 2, 3, 4. Change a time in the owner app, sync, order again | Orange at 25 and at 3, alert at 30 and at 4. The drink says "not served yet", never "cooking". The new time counts. The owner can change the time of every item, also of a drink |
| 4 | Do not press Start for 2 minutes | The dish is orange, "Press Start", on the kitchen screen and the Pass. New dishes keep coming |
| 5 | Let an order run late | "Running late" names the dish, the minutes and the station, and the same minutes as the card, also a few minutes later |
| 6 | Order where the naan waits for the karahi, tandoor empty | "4 Naan, waiting for the Karahi, start 1:46". The naan starts at that time. With two reasons two lines. Next and the cards stay in reach |
| 7 | 8 cards, turn the tablet upright and back. Then let a dish become late | No card moves by itself. Tidy shows while the cards stand in one column; one tap spreads them |
| 8 | Scroll down, tap each filter | The first cards of the filter show at once |
| 9 | Allergy note on a dish, on the order, from the table QR chip, in Urdu. And a plain note "less spicy" | The allergy is large, purple, the same on the three screens, never under a button. The plain note stays small |
| 10 | Dish done and not sent: 1, 4, 5 minutes | The plate and the minutes, orange from 5. Takeaway too |
| 11 | Send a dish back to be made again | "Made again", the new ready time, and how long the guest waits, the same on Pass and waiter |
| 12 | Hand over to a waiter with a long list, English and Urdu | The waiter's message is whole, in two lines |

## The tandoor, on the real screens (owner)

Tandoor "slot", 40 places. A: 2 roti, started. B: 18 roti takeaway one minute later. C: 18 roti one minute later. D: 5 naan.

1. A, B, C go in at once; of D 2 at once and 3 wait.
2. A done: 2 more of D; the last at the next free place.
3. Every roti is late by its own time.
4. D stays one row: "2 cooking, 3 waiting".
5. Again with A done late, and again with one roti of B done early.

Write down what you see and the times, also where it is not as expected. What the engine plans is not repaired without the owner (`docs/reviews/kitchen-round-causes.md`, a and b).

## Last

One rush with delivery on (dine-in, takeaway, delivery together, about an hour of the kit's clock), then the end of the day: the money of the day is right, no order is lost. Then **QA CLEAN** with the commit.

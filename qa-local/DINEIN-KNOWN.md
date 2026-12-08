# Dine-in QA: known / by design (read before logging)

Hand this list to every dine-in QA round. Anything here is NOT a new finding: log it only if it behaves differently from what is written.

## By design (closed)

| ID | What you see | Why it's right | Ruling |
|---|---|---|---|
| D2-42 / D1-36 | Paise on the check bill / receipt ("668.64", "Rounding +0.36") | Paise appear only on the tax and rounding lines; every total is whole rupees, and the paper adds up | 05 QA5-17, P14, QA8-21, SC-2 (desk lead, 6 Dec) |
| D2-6 | A bill is Rs 1 above round((subtotal × 1.05) × tax) | The service charge is rounded to whole rupees (half up) first, then tax is on that amount | 05 v1.0.63 |
| KDS timer | The KDS "+n min late" differs from the floor's "Late n min" | The KDS is the kitchen's view and counts from the kitchen target; every waiter-facing screen counts from the customer's promise | 03a v1.2.18 L-3 |
| Start a new bill | After a table pays, "Start a new bill" sends the cart at once, without a guest question | Guests often order more after paying; the new bill must NOT be "Bill asked" (that part is a bug if seen) | owner, 6 Dec (QA2 §8) |
| Refunds | A return on a card bill gives the money back in cash; the credit note says "Card bill refunded in cash" | Refunds are cash only for the pilot (no card machine in the app) | QA12-7 (lead, 7 Dec) |
| BBQ round on two tickets | One BBQ round can print as two kitchen tickets | Each line fires at its own time (timing engine), and a ticket prints per firing | 03c P1 (lead, QA14) |
| Queued order | Send tapped while offline: the order waits, shown as "1 waiting to send", and sends by itself when the network is back | The command queue replays queued orders on reconnect, no tap needed | NET hardening #623 (QA14) |
| Cart after "Not sent" | A cart kept after "Not sent" stays in the cart and never sends without a tap | Only a queued Send replays; a cart the queue gave back needs the waiter / cashier to send it again | NET hardening #623 (QA14) |

## Known, being fixed (don't re-log; check it on its fix)

| ID | What | Lane |
|---|---|---|
| D2-18 / D1-7 | FIXED in module a5d94ab1 (#614, 05 v1.0.69): modifiers by name under their line ("+ Add butter", "+ Hot") on the desk bill, check bill, receipt, credit note and reprint; no extra amount. RE-CHECK it; log only if missing | desk lane dine2-desk (merged) |
| D2-1 … D2-44 | Everything else in docs/reviews/02-dinein-qa2.md (branch lane-02/dinein-qa2-report) | lane-05/dine-qa2-fix |

## Post-pilot (don't log)

| ID | What |
|---|---|
| D2-38 | The menu's "about 20 min" differs from the promise at Send |
| D2-39 (part) | Urdu text printed as an image on kitchen slips (the pilot prints "NOTE IN URDU — SEE SCREEN") |
| DN-G33 | Split doesn't offer a split-off table after its table was moved / detached |
| D5 | Collect and carry (money taken at the table) |
| DN-G9 | The order taker's Bluetooth printer |

## Test limits

- Claude in Chrome can't resize the window: portrait 800×1280, landscape 1280×800, rotation and the 390×844 phone layouts are checked with Playwright shots, not in Chrome.

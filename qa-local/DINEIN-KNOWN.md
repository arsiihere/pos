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
| Next bill skips a bill being paid (QA16-6) | Next bill / auto-open skips a bill another counter is paying. Opening it by hand is allowed and shows "<counter> (<name>) is taking payment" | Two counters never land on the same bill by themselves; a cashier who picks it on purpose sees who has it | QA16-6 |
| Served line by line (QA16-2) | A part can be served line by line. A card / tile / bag reads Ready only when every line is done ("n of m ready", button off). Takeaway: "Hand over 1 of 2 · X missing" with a confirm; the missing line stays on the Pass | Ready means the whole part; a partial hand-over is a deliberate, confirmed choice | QA16-2 |
| "Prints when started" (QA16-26) | A Tandoor / Handi line whose ticket isn't out yet shows the neutral "Prints when started". The warning style is only for a real print failure | The ticket prints when the line fires; waiting for that is not a fault | QA16-26 |
| Short outage on the pay panel (QA6-33) | An outage under 10 s keeps the pay panel and the typed card code. 10 s or more closes the panel, keeps a local draft and restores it on reconnect if the bill is still free; else "<name> is paying this · if you charged a card, cancel that charge" | A blip must not lose a payment; a long outage must not let two people take the same bill | QA6-33 |
| Seat now, order later (QA16-14) | "Seat now, order later" holds no table lock | Nobody is editing an order yet, so others can open the table | QA16-14 |
| Credit notes | One credit note per return; a reprint says DUPLICATE. Refunds are cash only for the pilot | One document per return; a copy is marked so it can't be used twice | QA16 (lead); QA12-7 |
| Pay hold (QA17) | The pay hold lasts while the pay panel is open; after 3 min with no input it asks "Still taking payment?" | Nobody else can take the bill mid-payment, and a forgotten panel doesn't hold it forever | QA17 (lead) |
| Day close: kitchen still working (QA17) | Day close is blocked while paid food hasn't been fired yet ("Kitchen still working") | A day can't close with food the customer paid for still to be made | QA17 (lead) |
| Paying doesn't fire food (QA17) | Paying never fires food, except the pay prompt's "Send now" | Sending to the kitchen is a deliberate choice, not a side effect of paying | QA17 (lead) |
| One ticket per round per station (QA17) | One kitchen ticket per round per station | Each round prints once at each station | QA17 (lead); 03c P1 |
| DONE AT PASS (QA17) | A line already done at a printer-only station prints "DONE AT PASS · CHECK BEFORE MAKING" | The cook sees it was finished at the Pass and checks before cooking it again | QA17 (lead) |
| Alert banner (QA17) | The banner shows the urgent alert first; "{n} more new" opens the Inbox | One banner line at a time, the rest are one tap away | QA17 (lead) |
| Manager phone banner (QA18) | The manager's phone shows one banner card: the most urgent; the rest are in "{n} more new" → Inbox | A phone screen holds one card; nothing is lost, the rest are one tap away | QA18 (lead) |
| Pass: start early (QA18) | The Pass can start a line that isn't due yet: "Due <time> · Start now?" | Starting early is a deliberate, confirmed choice | QA18 (lead) |
| "No ticket · done on screen" (QA18) | A kitchen job cancelled because the line was done on a screen shows "No ticket · done on screen" | Nothing is left to cook, so no paper; not a print failure | QA18 (lead) |
| Split receipt service charge (QA18) | A split part's receipt says "Service charge (share)" | Each part carries its share of the bill's service charge | QA18 (lead) |
| Join a table (QA18) | "Join a table" lists the free tables and your own seated tables | Joining parties: you can join a table you're already serving | QA18 (lead) |
| Desserts on the Counter station (QA18) | Desserts (Kheer, Gulab Jamun) sit on the Counter station | Menu data (the restaurant's choice), not a bug | QA18 (lead) |
| Kitchen timing (QA18) | A fire never passes the promise. A freed slot fills at once with queued food (finish-together, pickups and held rounds keep their time). "Not started" notice 2 min after the fire to the station's KDS / Pass; a manager notice per station after the cook time; "cooking long". Start is never assumed: a Tandoor / BBQ / Handi line waits for its Pass tap | The timing engine's rules (03a) | QA18 (lead) |
| Removing a printed line (QA19) | Removing a line after its kitchen ticket printed (or after Start) is a void: it needs a manager's approval and shows in Money trail / reports. Before the ticket printed, removing it is free | Food the kitchen may have made is accounted for | QA19 (lead) |
| Offline round refused, bill paid (QA19) | A round queued offline and refused because its bill was paid meanwhile is kept: card "bill was paid · not sent · Start a new bill / Discard", tile "1 order not sent", Held until someone decides | An order is never dropped silently | QA19 (lead) |
| Pass grid and banner (QA19) | The Pass grid never changes columns for a banner: the banner docks at the bottom over the cards, and the list scrolls so no card stays hidden | The cards don't jump while the cook reads them | QA19 (lead) |
| Tablet banner (QA19) | On tablets one banner card shows (the most urgent); "{n} more new" opens the Inbox. With a table sheet open the card sits at the bottom of the dimmed floor | Same as the manager phone: one card, the rest one tap away | QA19 (lead) |
| Day close card totals (QA19) | Day close doesn't ask for card totals of a card type with no sales | Nothing to count | QA19 (lead) |
| Takeaway tile time (QA19) | The takeaway tile's time comes from the same plan as the cart | Tile and cart always agree | QA19 (lead) |
| Owner app sales view (QA17-5) | The owner app has no sales view yet | A later module | QA17-5 |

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

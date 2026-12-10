# Desk QA: known / by design (read before logging)

Hand this list to every desk QA round, together with DINEIN-KNOWN.md. Anything here is NOT a new finding: log it only if
it behaves differently from what is written.

## By design (closed)

| Topic | What you see | Why it's right | Ruling |
|---|---|---|---|
| Paise | Paise on a slip ("668.64", "Rounding +0.36") | Paise appear only on the tax and rounding lines; every total is whole rupees, and the paper adds up | 05 QA5-17, P14, QA8-21, SC-2 |
| Service charge rounding | A bill is Rs 1 off a hand formula such as round((subtotal × 1.05) × tax) | The service charge is rounded to whole rupees first (half up), then tax is worked out on that amount | 05 v1.0.63 (D2-6) |
| Blind count | The cashier never sees the drawer's expected amount before counting; no cash amount on the shift strip | A blind count stops anyone from typing the expected amount instead of counting | R6-13, B6.5 |
| No void at the counter | The desk has no Void for a line | Dine-in voids are done on the tablet, not at the counter | owner |
| Ask for bill | "Ask for bill" prints nothing | It only marks the table "Bill asked". The check bill prints when someone prints it | owner |
| Check bill printed | "Check bill printed" shows only after the printer acknowledges the bill | Until the printer's ack it says not printed. That is correct, not a lag | owner |
| Customer display | It shows the payment method, the amount and "Thank you", never the bill lines | The customer display follows the payment, not the bill | QA7-2 |
| Modifiers | "+ Add butter", "+ Hot" by name under their line, with no amount of their own | The line's amount already includes the modifier | 05 v1.0.69 |
| Late | "Late" = now is past the promise time shown to the customer. The KDS timer ("+n min late") counts from the kitchen target, so it can differ from the floor's "Late n min" | Waiter and desk screens count from the customer's promise. The KDS counts from the kitchen target | 03a v1.2.18 |
| Counter station | Chai / Kashmiri Chai are done the moment they are sent: never late, never waiting on the Pass or a KDS | The Counter station is "Ready at once" (is_counter: true) | 01a v2.15 CS-2 |
| Discount cap | A discount above 20 % of the bill is refused, also with the cashier's own PIN on a shared counter | The kit sets max_discount_pct = 20. The cap is the same for every path | 05 v1.0.67 |
| Refunds | A return on a card bill gives the money back in cash; the credit note says "Card bill refunded in cash" | Refunds are cash only for the pilot (no card machine in the app) | QA12-7 (lead, 7 Dec) |
| BBQ round on two tickets | One BBQ round can print as two kitchen tickets | Each line fires at its own time (timing engine), and a ticket prints per firing | 03c P1 (lead, QA14) |
| Queued order | Send tapped while offline: the order waits, shown as "1 waiting to send", and sends by itself when the network is back | The command queue replays queued orders on reconnect, no tap needed | NET hardening #623 (QA14) |
| Cart after "Not sent" | A cart kept after "Not sent" stays in the cart and never sends without a tap | Only a queued Send replays; a cart the queue gave back needs the waiter / cashier to send it again | NET hardening #623 (QA14) |
| One Chrome for every device | Opening every device in ONE Chrome can make a reopened offline counter show Chrome's error page | The device pages share one /staff/ service worker in one Chrome; real devices are separate. Not a finding | QA15-12 |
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

## Printers in this kit

- Bills print on the real USB printer AND as text copies (real paper is a bonus check). To read the slips, ask the owner to
  run `qa-local/dump-slips.sh` and paste `qa-local/slips-all.txt`.
- Printer-off tests use the fake kitchen / counter printers (Kitchen :9302, Counter :9301): the owner runs
  `qa.sh printer off kitchen` (or `off counter`). While a fake printer is OFF, "Not printed" on what it prints (kitchen
  tickets, counter slips) is CORRECT. They print after `qa.sh printer on kitchen` (the file becomes `-printed-late.txt`).

## After the pilot (don't log)

| Topic | What |
|---|---|
| B10.5 (Day 2) | Separate tax for card vs wallet |
| Refund to card | Giving a card bill's money back to the card (QA12-7) |
| Owner app sales / day view | The owner app has no sales / day view yet: a later module (QA17-5) |
| B10.3 | Renaming a branch |
| Cross-floor move | Moving a table to another floor from the hub |

# Order changes: status

Way of working: `08e-loop.md`, with the order and the PRs of `20-order-changes-plan.md`. The fixer writes this file on the working branch with every push.

**State: BUILD. Step 2 (Part 2, type change, move, pack), branch `qr/21-order-change`.**

Step 1 is on `main` since 2027-01-02: PR #773, merge `79eab141c`, CI green on `4d3c0bab8`; QA CLEAN on `0eeaf518cc95`.

This file is line A. Line B (late times, hand-over, cooked and ready) belongs to the inventory lead; see the plan.

| Step | State |
|---|---|
| A1. Prices by order type (spec 20 v0.4) | DONE, on `main` (PR #773) |
| A2. Type change, move, pack, with its kitchen screens (spec 21) | spec 21 v0.5 READY; FIXER 02q builds: "Step A2, tasks" in the plan |

## Tasks of step 1

| # | Task | State |
|---|---|---|
| 0 | The "nothing set" proof | done: `apps/cloud/test/type-prices/nothing-set.int.test.ts`, the bytes of the demo restaurant's three branches (own prices at two of them) from before any change; golden files untouched |
| 1 | Rows for the other specs | done: 01a v2.30, 01c v1.9, 02b v1.0.78, 02q v1.3, 08 v1.4.13, 12 v1.12, the index |
| 2 | `typePrice()` | done, with `typePricer()` (P-3, P-8, P-9 for one branch's set): the builder and the owner's page use the same |
| 3 | `type_prices`, `configForType()` | done |
| 4 | Cloud: migration 0053, `GET` and `PUT /v1/admin/type-prices` | done: 6 statements to read, the same number for 8 and for 308 things |
| 5 to 11 | | – |

## Tasks of step 2

| # | Task | State |
|---|---|---|
| 0 | The "nobody uses it" proof | done: `apps/hub/test/orders/change/nobody-uses-it.int.test.ts`, a whole day (tables, tokens, a car, deal, weight, hold, comp, discount, split, remake, Pass, Z) against `main`'s events, lines, bills, papers and answers; deliveries stay with `rider-app-off-evening` |
| 1 | Rows for the other specs | done: 13 specs, the index, the four codes. 03b and 03c come with task 11 |
| 2 | **R** The engine fold `OrderLinesMoved` | done: `abbf20b37`, one commit alone; `ENGINE_STATE_VERSION` 7; read by a fresh agent, its five findings repaired or ruled on (03a v1.2.31) |
| 3 | **R** Events, migration 0067, the folds, `added_order_id` in every reader | done: random days with pieces, money, comps, voids, prices and rebuild (`orders/change/random-moves`); every reader after two moves (`moved-everywhere`); a source test forbids the old form; read by a fresh agent: 0 blockers, 5 major, 4 minor, all repaired with a test each. `inventory/` is its own small commit |
| 4 | **R** One function for the preview and `ChangeOrder`, the right `change-order`, R-20 | done: `apps/hub/src/orders/change/`; 16 pairs of types in 3 states, every reason not to, random evenings through the real commands (shown total = bill, rebuild = live); read by a fresh agent: 0 blockers, 6 major, 9 minor; repaired with tests but points 20 to 22 below |
| 5 | `OrderEmptied` wherever a cancellation is shown or refused; the log line (R-24) | done: `orders/change/not-cancelled`; bill, slip, rider slip, dispatch, carry over answer `ORDER_MOVED`; the table's rounds and the guest's phone do not show it; `order-view` says `moved_to`; the takeaway book; "Order changed" in the log, its filter and the export, in both languages. The whole hub suite runs on `bb016ad4f`, numbers follow |
| 6 to 12 | | – |

## From the lead

2027-01-02: start with task 0 of Step 1 in the plan. Questions for the lead: under "FOR THE LEAD" here, push, and go on with what does not depend on it.

2027-01-02, second note: **refresh QA's folder now** (prompt, spec 20 v0.4, pictures), QA waits for it to work out the paper sums.

2027-01-02, third note: **tasks 0 to 4 read by the lead, good work.** Your five points: all yes, as built (the exponent, `currency_code` and `categories` in `GET`, `kind: 'category'` in `sleeping`, the answer of `PUT`, `branches.hub_features`). Go on with 5. At the merge the migration number and the audit list (`config_audit_entity_check`) are made again over what is on `main` then: line B adds `order_rule` to the same list.

2027-01-02, fourth note: **the code of A1 up to `0eeaf518c` read by the lead**: the price rule, the snapshot, the hub's two readers, the owner's save, food cost. No finding. Your three notes after task 7 and 4 to 6 of tasks 8 to 11: all yes, as built. The decisions:

- **Point 7 (QA's T-3): leave it as built, not a bug.** P-17 asks for the right that changes menu prices today, and the server gives that to an owner of one branch for their own branch. Another branch stays closed to them, also as the target of "Copy to another branch": QA looks at that once.
- **Point 1:** stays as built; the line is in P-12 now.
- **Points 8 and 9: LATER**, they stand in the plan. None of them counts against CLEAN.
- **Before READY FOR MERGE:** merge `origin/main` in; migration number and audit list over what is there then. Line B has no PR open today.

2027-01-02, fifth note, step 2: **`abbf20b37` read by the lead, no finding**, line B's lead has the hash. Your points 1, 4 and 5: yes, as built. 2 (the boost) and 3 (a pickup for 9:00 sits down at 8:00): **yes, as you recommend**; spec 21 is v0.6 for it, and the confirm sheet says "Cooking starts now". Go on with 3.

2027-01-02, sixth note, step 2: **task 4 read by the lead** (`2275c1435`: `change.ts`, `carry.ts`, `price.ts`, `facts.ts`, `dishes.ts`, `blockers.ts`, `target.ts`). One function for the preview and the command, totals from the bill itself: right. Points 11 to 23: yes, as built. The decisions and what I found:

- **20, the minimum of a delivery:** not refused, shown, as for a new delivery today. R-19 says it now.
- **21:** in spec §4 now.
- **Found, for task 9:** a change of a bill with two rounds writes the same whole `fall_minor` into **both** `OrderLinesMoved`. Right as a fact, but a plain sum counts it twice. The sum of small steps takes each `change_id` once; a test with two and three rounds at the exact limit.
- **After B2 is in:** a dish whose serving was taken back is asked about (R-4) also when its price would not change and when its setting lets it go, and the log names who took it back. `Kitchen.unsure` knows only the stage today.
- **Now, before task 6:** the whole hub suite once on the present head; it has not run since the repairs of the engine commit. The numbers here.
- **B2 goes into `main` before A2** (A2 waits for it anyway). So A2 takes the next hub migration number and the next engine state version after B2's, with its fixtures made again.

**Two lines now:** files and who goes first stand in the plan. For A1: nothing in `packages/engine`, `features/kds/`, `features/pass/`, `hub/src/kds/`, `hub/src/print/`; task 10 (food cost) is one small commit.

## FOR THE LEAD

### Step 2

Nothing here stops me; built as written unless you say otherwise.

0. **The engine commit for line B's lead to read: `abbf20b37`.** Nothing else of step 2 touches `packages/engine/`.
1. **What I added to the event (21 §4 left `groups` open):** a group is `{ group_id, from_group_id, target_land_ms, promise_ms | null, order_item_ids }`, and `replan: [order_item_id]` names R-12's lines. The times stand in the event, so a replay never plans them anew; the hub gets them from `planMove()`, the same calculation as the fold. `station` may also come with the same station and only another way (`carry_ms`) to the new Pass point. An unknown field is refused, so no name or phone can slip in.
2. **§4 "`boosted` is carried" against R-12:** a boosted order that goes to a pickup at 9:00 would be cooked now. I follow R-12: the boost ends when the target has a later time of its own; else it is carried.
3. **Please decide, R-12 the other way round:** a token with pickup at 9:00 sits down at a table at 8:00. By the letter of R-12 its dishes stay planned for 9:00, and the guests wait an hour. I recommend: when the source had a time of its own and the target has none, not started dishes are planned for now. The engine can do it already; it is one condition in task 4. I build it so, unless you say no.
4. A dish on the cook's screen and not started (no ticket) goes back behind the screen when the target's time is later: R-5 and R-12 read together.
5. Foundation: only the four codes are added to §6.2 (v1.25, no bump). The three events in §4.2 would need a bump with the owner's word; they stand in 02b v1.0.79.

After task 3:

6. **One column more than §4 lists: `orders.moved_from_order_id`.** Readers that need a dish's events from before the change follow it back (A → B → C), in one query.
7. **A line of several pieces, some given free, gets a new price** (only counter lines): the ledger of 02b §3.4 knows one share per line, so its free, voided and removed pieces are put at the new share too. The guests pay the new price for exactly the pieces they pay for. R-7 "a comped dish keeps its price" holds as written for a dish that is free as a whole: task 4 sends no price for it.
8. **"Removed after check bill" and "Old amount, print again" follow a dish** to its new table: what was on table 1's paper still counts when it is removed at table 2, and a paper made before the dish came never counts. Else a change would have hidden exactly what the owner looks for.
9. For task 11, line B's file: `print/fallback.ts:73` reads the ticket's old order.
10. For task 5, in no list of §4's: `audit_orders` is filled only by `OrderPlaced`, so a moved round has no table in the audit. I do it there.

After task 4 (the money part is for you to read: `change.ts`, `carry.ts`, `price.ts`, `facts.ts`):

11. **The preview with a blocker has no new totals** (`null`): nothing is worked out that cannot happen.
12. **"Staff chooses" (R-6):** each price answer has its own `seen`, totals, reasons and lines. One of the two can be `null`: the customer's cash covers only the other.
13. More in the preview than §5 lists: `lines[].units`, and `table { table_id, served }` for R-21's tick. `reasons` are codes: `prices`, `service_charge`, `delivery_charge` (with its side), `cooking_now`, `other_station`, `check_printed`.
14. **R-21:** served there → "To clean", unless the staff says the guests stay. Nothing served → free only when ticked, else the guests wait there. **A table that paid a round before always goes back to "To clean"**, whatever is ticked: it was so before the last round, and paid food may still be on its way.
15. A table without a bill yet, where food was served, gets a bill that is opened and closed empty: only so does it reach "To clean".
16. A new table needs `take-order` beside `change-order`, as opening one does today. An occupied table that somebody else has open refuses (`TABLE_ALREADY_LOCKED`), as for a new round; the change takes no lock itself. The table the dishes leave is not checked for a lock, only for its holder.
17. Name and phone go along only when everything goes; an open token or delivery keeps its own.
18. A car whose bill of today is paid starts a new bill, as a new order does. A delivery whose bill was reopened after it was handed over counts as gone with the rider (R-4).
19. A bill open only for corrections refuses its own dishes; the newer bill of the same table goes on.
20. **Please decide: the minimum order of a delivery.** R-19 names it among the checks, but the hub has never checked it, the tablet only shows it. I leave it so and show it in task 10. Say so if the hub shall refuse.
21. **`from.order_ids` names the bill, not the rounds:** `lines: 'all'` takes every unpaid round of it. A single round goes by its dishes. A line in §5 would help.
22. The number of statements grows with the rounds of a bill, not with its dishes. Left so; no test holds it.
23. `needs_ok` is always `null` until task 9; the settings answer with their defaults from one place until task 8.

After task 5:

24. **One more thing in the event:** the first `OrderLinesMoved` of a change carries `log { from, to, lines, settings }` (labels, old and new totals, the settings of §0 that decided), for R-24's line. No name, no phone. The other rounds of the same change carry none, so a change is one line in the log.
25. The log line says who took the order first beside who changed it. Who took a serving back (R-4) comes with B2.
26. **One small change in line B's folder:** `hub/src/print/commands/print-takeaway-slip.ts`, the refusal `cancelled` only (§4 names it). Line B's lead is asked to look.
27. `tables/sheet/TableSheet.tsx` learns the two events with task 10.

### Step 1

Nothing here stops me. From the two reviews after task 7:

1. **P-12 "the order is never refused for it" has one exception today:** a delivery on cash where the customer "gives Rs 1,500" (12 DR-3). The tablet shows 1,450 with old prices, the hub reckons 1,570: `400 … pays_with_minor: below_due`, as for any bill above the note. I leave it (the note really is too small); the screen then shows that refusal, not the P-12 sentence. Say so if you want it otherwise, and a line in P-12 would help.
2. **For the owner, only with paisa or cents in a menu price:** whole-unit rounding (P-6) can turn the direction: 1.25 with +10 % is 1.00, 1.80 with −5 % is 2.00. A menu in whole rupees never does this. Built as P-6 says.
3. **Small additions of mine:** a category with nothing sold at the branch sleeps too, and so does an extra that no dish there offers (else a save could lose them without a word). `GET` has 7 statements (8 allowed).

From tasks 8 to 11, built so unless you say otherwise:

4. An upright tablet (below 1024 px) shows one type at a time, like the phone: five price columns beside the menu are wider than the page there.
5. A deal's surcharges stand as quiet rows under the deal and count in the summary before Save. Prices of things not sold here now: one sentence, they stay.
6. `by_type[].sales_minor` of the food cost is a text like `revenue_minor`. Five icons were added to the owner app. The Urdu nav items may take two lines.

7. **QA T-3, please decide (P-17):** an owner of one branch only can change that branch's prices by order type. QA expects a closed page, because the item form is closed for that person. Built like 01c's general rule ("branch-level writes need the branch in `allowed_branch_ids`"): the server takes an item's own branch price from that person today, and in the deal form and the choice group form the branch rows are open to them; only the item form is closed. I recommend to leave it. If you want it closed: the page read only and a `403` on `PUT`, a small change.

8. **QA T-6, please decide:** the cashier's search box says "Type item — e.g. 4 naan", the key hint "half karahi", also in a cafe or a shop. Old words of the takeaway screen, used by its browser tests; not of this step. I recommend LATER, as its own small change with words that fit every business.
9. **QA T-7, the rest of its list of looks:** not done, I recommend LATER for all: the column names scroll away with a long table; the line in the item, deal and choice forms shows the saved prices, not the one being typed; the branch box cuts a long Urdu name at 1280 (shared by all owner pages); the "Prices changed" word at the desk is a short toast, and the guest's phone changes a price without a word; the menu has both "Prices by order type" and "Delivery prices" (stock), easy to mix up: if you want another name for one of them, say which. "50 % more" on 3,517.50 → 3,518 is as P-19 says (a little more than half).

(Your yes to the five points of tasks 0 to 4: read, thank you.)

## Build, A1 (the fixer writes)

| Task | State |
|---|---|
| 0 to 4 | done, read by the lead |
| 5 Snapshot | done: final prices, only those that differ; + 1 statement for the builder, always (the bounds of the config tests moved by one, the reason beside each) |
| 6 `features=type_prices` | done: in the UPDATE of the hub's times, no more statements; odd names are left out, never a refusal |
| 7 Hub, money | done: `configForType` in `buildSubmit` and the guest menu, `food_total_minor`; the evening of 31 deliveries kept from `main` gives the same bytes but for that one added field. Two fresh reviews: no blocker, no major; five small points repaired |
| 8 Order screens | done: tablet, counter, delivery, parking, one source for the prices (`type-prices-source.test.ts` keeps it so); "Prices were changed" by the hub's own sum |
| 9 Owner page | done: pictures 01 to 03b, looked at in 4 sizes and both languages (`e2e/owner-audit/type-prices.spec.ts`) |
| 10 Food cost | done: a dish opens into one row per type; the same 5 statements; nothing set = the same answer, byte for byte |
| 11 Browser story | done: `e2e/20-type-prices.spec.ts`, 7 tests, `20-` in the shard list; all 320 looks of the owner app green |
| Last review | done by a fresh reader, rule by rule: no blocker, no wrong price; one major repaired ("Use mine" after a dish left the branch blocked every save) and four small ones (the marks of a copy, "Prices changed" after Resume); the tests it missed are there but one: a queued round replayed against a real hub with new prices (QA's B6) |
| Kit | the kitchen, a cafe, a shop where nothing is cooked; a second branch with its own menu prices; two owner apps (4000, 4001); `before` and `after` switch between main's build `9b28d3d57` and this one, the same restaurant and clock |

## QA, step 1 (kit, phase 20)

Results so far on `a8df07a10aca`: A (nothing set, the same evening on both builds: everything the same), B1 to B7 and B9 done, all sums as on QA's paper.

| Bug | Class | State |
|---|---|---|
| T-1 delivery read-back says "750×" for 0.75 kg (older than this step) | A minor | CLOSED by QA |
| T-2 a wrong percentage was not shown | A major | CLOSED by QA |
| T-3 an owner of one branch may change its prices | question | CLOSED: the lead, as built (P-17) |
| T-4 no X in the sheets, the list opened scrolled down, no icons on the tabs | A major | CLOSED by QA |
| T-5 a held delivery and a delivery in Open orders were called Takeaway (older) | A minor | CLOSED by QA |
| T-6 "e.g. 4 naan" in a cafe (older) | question | LATER (the lead) |
| T-7 twelve small looks | A minor | six repaired, to re-test: Enter takes the fixed price, steady columns, the line under the price in the deal and choice forms, the red "cannot be reached" goes when the cloud is back, a copy says under which types prices are replaced, a surcharge far off is marked; the rest: LATER (the lead) |

The build in the kit is `0eeaf518cc95`; QA does its last round on it. `origin/main` was looked at on 2027-01-02: nothing there that is not in this branch.

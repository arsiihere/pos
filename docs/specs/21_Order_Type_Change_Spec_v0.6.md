# 21 Change the type of an order, move a dish, pack: module spec

| | |
|---|---|
| Module | 21: Part 2 of "Order changes" |
| Version | **v0.6 READY** (2027-01-02; v0.6 from the build of the engine: R-12 the other way round, the boost): the owner's decisions are settings (§0, spec 23); its hostile review of v0.4 had 15 findings, all taken. Three reviews in all: `docs/reviews/20-22_order_changes_reviews.md` |
| Tier | T2 |
| Extends | 02a v1.1.39, 02b v1.0.77, 03a v1.2.30, 03b v1.0.55, 03c, 04 v1.0.19, 05 v1.0.119, 12 v1.11, 02q v1.2, 20 v0.4, 23 v0.2 |
| Examples | invented |

## 0. The principle (owner, 2027-01-02; the same words in 20, 21 and 22)

**Every business decision is a setting with a sensible default.** Levels: restaurant, branch, category, item; **the nearest one wins**. Nobody has to open a setting: the defaults work. **Fixed in code is only the safety of money and data:** nothing lost, nothing doubled, everything in the log, a paid bill never changed silently. Dishes, numbers and examples in this spec are examples, never rules. How settings are stored, found and shown: **spec 23**.

| Setting of this part | Choices | **Default** | Levels | Rule |
|---|---|---|---|---|
| The guest has eaten a part, the rest is packed | one bill · separate bill · staff chooses | **staff chooses, one bill first** | restaurant, branch | R-4 |
| Food the guest already has may go to a takeaway or parking bill | no · yes | **no** | all four | R-4 |
| Price of a dish already started when the type changes | keeps · takes the new one · staff chooses | **keeps** | all four | R-6 |
| A change needs an OK | never · always · when the total falls by more than an amount | **never** | restaurant, branch | R-23a |
| Who gives that OK | roles | **everybody who holds "Approve cancellations" (`approve-void`)** | restaurant, branch | R-23a |

## 1. Words

**Bill group**: the orders that one bill collects: a table's seating, a takeaway token with its additions, a car of the day, a delivery with its additions. **Dish**: one line as staff sees it ("5 Naan"), which is usually five one-piece lines (02b v1.0.23). **Started**: the cook has it in hand, §2 R-5. **Target**: the bill group the dishes go to, existing or new.

## 2. Rules

### One thing, three names

- **R-1** There is **one** operation: dishes go from one bill group to a target. "Change the type" is: all dishes go to a new target of another type. "Move a dish" is: some dishes go to an existing or new target. Same checks, same preview, same log.
- **R-2 Pack** is something else: a mark on dishes of a dine-in or parking order, "put this in a box". It changes no bill, no price, no charge. May be set and taken off until the dish is served, also on a paid bill.
- **R-3 Any type to any type**: dine-in, takeaway, delivery, parking; also the same type (table 4 → table 9, token 12 → token 15).
- **R-4 Food the guest already has stays a table bill, unless the owner set otherwise.** A served dine-in dish may go to another **table** (rung at the wrong one). To takeaway or parking it goes only where the setting says yes for that dish (a closed bottle, a cafe without a service charge). To delivery never: nobody can deliver what was eaten. When a guest has eaten a part and says "pack it", the setting decides: **one bill** = Pack the rest (R-2); the hub then refuses dishes of a table with served food for a **new** takeaway or parking bill (way out: Pack), to another table or an open token they may still go; **separate bill** = a takeaway bill for the rest; **staff chooses** = both with their totals, one bill first. Dishes already handed over as takeaway or in a car may go to a table (the guest sat down) and to another token or car; not to delivery. Dishes a rider delivered go nowhere (R-16).
  **Ready counts as served until somebody says no** (not asked where the setting lets served dishes go): when a table's order goes to another type and has dishes that are done at the Pass but not marked served, or dishes no kitchen makes (a cola), the sheet asks once: "Does the guest have these already?" No → they may go, and the answer stands in the log. Yes → they are marked served **at once**, by the normal "Served", and the sheet looks again; closing it changes nothing any more. Where the setting lets served dishes go, it is asked only if the answer changes a price (a dish no kitchen makes, R-5). **Served, then taken back** (line B's "take back a wrong hand-over"): always asked, whatever the stage, and the log line names who took it back. What the Pass has already handed to the waiter counts as served without a question. So a guest cannot eat and lose the service charge because a waiter forgot a tap.

### Price

- **R-5 Started** = the engine's stage is cooking, done or served, **or** its kitchen ticket is printed (the rule of "Remove", 02b QA19-7). Dishes no kitchen makes: started when served.
- **R-6** A started dish follows the setting: **keeps** its price (default); **takes the new one**, like a dish not started; or **staff chooses**: the sheet has "Old price · New price" for all such dishes together, old first, with both totals. A dish not started takes the target type's price of this moment (20 P-3). If the type stays the same, **no** price changes, not even when the owner changed the menu since.
- **R-7** A dish with its extras, and a deal with its parts, is one thing: if one piece of it is started, all of it counts as started (the setting of the dish, for a deal of its category; a deal has no setting of its own). A deal is asked once, as a whole. "Keeps" keeps the deal's price **and** the share of every part; "new" works out both by 20 P-9. A comp and a price typed by a person are kept in every setting. A comped dish keeps its price and its comp.
- **R-8** A weight still missing: the new price per kg counts when it is not started; the weight is entered as always.
- **R-9 Charges follow the target.** Service charge: as a new bill of that type opens (05 SM-1). Delivery charge: worked out again for **every** delivery that gets or loses dishes, by the same rules as for a new one (also "free above"); it never falls because dishes **leave**; a price a manager typed and a charge given free stay; leaving delivery altogether it is taken off. Example: food 3,100 is free above 3,000; a dish of 500 goes out → 2,600 and the charge 150 comes, in the preview. Tax and fiscal handling by the type at the close.
- **R-10 The staff sees it first:** old total, new total and why ("2 dishes at the delivery price", "Service charge off", "Delivery charge Rs 150"), for both bills when only some dishes go. Nothing happens before "Confirm".

### Kitchen

- **R-11 Nothing is cooked twice, nothing is lost.** A dish keeps its identity, its stage, its place on the stove or in the tandoor, its taken ready pieces and its time.
- **R-12** Dishes not started stay in their place, too, with two exceptions: the target has its own time (pickup at 9:00, delivery for 8:30) → they are planned for it; the station for that type is another one (01a alternates) → they go there, only if no ticket of theirs is printed. **The other way round:** the old order had a time of its own and the target has none (a pickup for 9:00 sits down at a table at 8:00) → they are planned for now, and the confirm sheet says it: "Cooking starts now". A dish on the cook's screen that nobody started goes back behind it when the new time is later. "Cook it now" (`boosted`) goes with the dishes, but ends when the target has a later time of its own.
- **R-13 What the cook sees.** Dishes that go stand under the new name at once: "Token 12", small "was T7", with **PACK** on dishes that now need a box. PACK shows when a dish goes from dine-in or parking to takeaway or delivery, or has R-2's mark. In the other direction PACK goes away. Counts do not change.
- **R-14 Paper.** A slip prints only where a ticket of a not finished dish was printed or waits at the printer, and only when name or PACK changed. Everything goes: "CHANGE: T7 is now TOKEN 12. PACK" with the dishes and "Do not cook again". A part goes: "CHANGE: 2 NAAN of T4 go to T9. 3 stay on T4." Price, charge, phone or address: no slip. Dish not printed yet: its ticket simply comes out with the new name.
- **R-15 Pass and waiter.** The card moves with its ticks; a bag that was called ready is asked again if a dish came or went. The waiter of a table that got or lost a dish by somebody else gets one line in the inbox.

### When not

- **R-16** Refused, with the reason and the way out:

| Situation | Text, way out |
|---|---|
| The bill is paid | "This bill is paid. A manager reopens it first." |
| Money is on the bill (part paid, or reopened and not given back) | "Rs 500 is on this bill. Take the payment off first." |
| A part of a split is closed | as money on the bill: a manager reopens it first |
| A discount is on the whole bill | "Take the discount off first, then give it on the new bill." |
| Any request to a manager is open on an order **or the bill** of either side (cancel, comp, discount, taking off a charge or a payment, return, reopen, hand over unpaid, change …: all of `MANAGER_REQUEST_KINDS`) | "Waiting for the manager's answer." |
| The cashier is taking the money just now | "The counter is taking the payment." |
| The rider is gone, or the money of this delivery is not settled | "The rider has it. Mark it 'came back' first." |
| It came back and the bag is not checked | 12r's bag check first |
| The target's bill is paid, or has money or a discount on it | the same sentences, for the target |
| No open day; no connection to the hub | as today; the buttons are grey with the reason |

  Who may reopen, and what happens with the money, stays 05 §3.10. A bill that can only be reopened for corrections does not change its type.
- **R-17** A split **plan** that is not paid is dropped for the dishes that leave; a split by amount is dropped whole. The preview says so.
- **R-18 Rounds on hold.** Table to table and to a car they stay on hold. To takeaway and delivery there is no hold: the sheet asks "Send now" or "Leave out"; left out means removed as today. As takeaway or delivery a changed order is **never** on hold, also not as a delivery that pays first: part of it may be on the fire. The money is asked for when the rider takes it, as today.

### Target

- **R-19 New takeaway:** name and phone as in a new takeaway, both optional; the next token. **New delivery:** the normal delivery form with the customer, area and address; every check of a new delivery counts, no more and no fewer (area open, blacklist; the area's minimum is shown, not refused, as for a new delivery). Cash on delivery or paid before the rider leaves; a dish already started is never held back for the money. **Table:** a free one (asks for the guests) or an occupied one: a new round of its bill. **Car:** number and kind; the same car on the same day is the same bill.
- **R-20 The old number** is not used again. Somebody who searches token 12 finds "Token 12 is now Table 4", once nothing of token 12 is left. As long as any round of it lives, token 12 is token 12 and takes additions, also when its first round has gone.
- **R-21 The old table** is asked about in the same sheet: "Table 7 is free now", ticked when nothing was ever served there; otherwise it goes to "To clean". Not ticked: the guests wait there, the table stays theirs without an order.
- **R-22 The customer** (13) goes with the order; a delivery's address does not go to a table.

### Who, and the log

- **R-23 Right from the screen.** New permission `change-order`, given by the screens Dine-in, Takeaway, Parking, Delivery and Cashier of the device (the way of 08 S1b-1); a role cannot give or need it, a personal "Never allow" still blocks. For a table also 02a's rule: holder, or who may order anywhere.
- **R-23a OK by somebody else.** Setting: never; always; or when **the total falls by more than an amount**.
  - **The fall** = both bills together, before less after, before the bill's own rounding. A dish that only goes to another table with the same charge is no fall; a service charge that goes away is one, also when the target table's charge was taken off by a manager. An existing target keeps its own state of the charge, a new one opens with the branch's.
  - **Small steps count together:** the falls of earlier changes without an OK are added for the same dishes and bill on that business day; an OK sets the sum to zero. So four moves of Rs 75 need the same OK as one of Rs 300.
  - Pack (R-2) never needs an OK.
  - **Who:** people with one of the roles set; none set = everybody who holds `approve-void`. On a device on the list they confirm directly; on any other device with their own PIN, as with a discount; else it is a request. Everybody else sends a request: the sheet says "Needs an OK: the bill falls by Rs 67", the answer comes on the approver's own device, always with the PIN.
  - **While it waits** nothing changes: the kitchen cooks on, the bill may be paid. One request for each bill group, source or target; a second one is refused with the name of the first. It can be taken back. It ends by itself, with a line to the asker, when one of its two sides is paid (also in part), closed, cancelled or changed. Like a request to cancel it must be answered before the day is closed.
  - **At the yes** the hub works it out again. It goes through when dishes, target, price choice and both totals are what the approver saw, or the fall is smaller now; that a dish was **started** meanwhile is no reason to refuse unless it changes a total. Otherwise the approver sees the new numbers and says yes or no to those; the request stays open.
- **R-24 Log:** who, when, where from, where to, which dishes, old and new total, pack on and off. From both orders' histories, with the person who first took the order (who stays its waiter on screen and paper). It can be filtered by "Order changed". Taking a service charge off this way is so always visible. The log line names the settings that were used.
- **R-25 Back again** is the same operation once more. A dish may always go back to the type it was **served in**, so a token put on a table by mistake becomes a token again, without the table's charge: R-4 asks where the dish was served, not where it stands now. No special undo. Dishes that started meanwhile keep the price they have.

## 3. Examples

Delivery +10 %; service charge 5 % at the table; delivery charge 150; prices without tax.

**1. "Pack it", nothing served.** T7: Karahi 1,200 cooking, 4 Naan 140 not started. To takeaway (takeaway has no percentage): food 1,340 → 1,340; service charge 67 → 0. **1,407 → 1,340.** Cook: "T7 → Token 12, PACK". T7 free.

**2. The same to delivery.** Karahi started, stays 1,200. Naan 35 → 39, × 4 = 156. Delivery charge 150. 1,407 → **1,506**: naan + 16, service charge − 67, delivery charge + 150.

**3. Half eaten.** T3: Karahi 1,200 and 4 Naan 140 served, Biryani 450 cooking. Pack the rest, one bill: 1,790 + 5 % (89.50) = **1,879.50**, unchanged, Biryani with PACK. Separate bill: T3 pays 1,340 + 67 = 1,407, token 13 pays 450: together 1,857.

**4. Two of five.** T4 has 5 Naan, one in the tandoor. Two go to T9: the two that are least far. T4 keeps 3 with the one in the tandoor.

**5. Takeaway sits down.** Token 15: 800. To T2: 800 + 40 service charge = **840**.

**6. The wrong table.** 2 Cola (300) were served on T5, rung on T6. They go to T5 as served; no slip; T6 − 300, T5 + 300, each with its service charge.

## 4. Mechanism

**A new round at the target.** For each source order with chosen dishes the hub mints one **new order** (a round) in the target group; the lines go there and keep their `order_item_id`. The first round of a new takeaway or delivery is its root, the others are its additions. Reasons: no order changes its type or key in place, so folds, tokens, billed history and credit notes of the old order stay true; no round is mixed into another one's times. The new round carries `placed_at` = now (its bill's rates are today's, 05 P1) and `first_placed_at` = the old one's (minutes on screens, turn in the kitchen).

**Event `OrderLinesMoved` v1**, stream `order`, id = the **new** order:
`{ order_id, from_order_id, change_id, order: { first_placed_by, order_type, table_key, bill_key, adds_to_order_id | null, table_id?, seating_id?, token | null, parking?, business_date, held, pickup_at_ms | null, first_placed_at_ms }, lines: [{ order_item_id, from_units, units, new_order_item_id?, stage, price?: { price_minor, extra_price_minor, allocated_price_minor, options: [{ option_id, price_minor, charge_minor }], line_total_minor | null }, point_id, station?: { station_id, carry_ms, alternates } }], groups, pack: [order_item_id] }`.

- `price` only on lines whose price changes; `station` only on lines that change station (R-12); the Pass point always, it depends on the type.
- **The `ItemAdded` copy stays on the old stream.** `order_lines` gains `added_order_id` and `added_order_item_id` (another id only for a divided line), set once, never changed; a divided line also keeps its `added_seq`. Every reader of `ItemAdded`, `ItemReturned` and the like by `stream_id = l.order_id` (weight, return, void, running-late names, sale cost `is_remake`, inventory usage) uses it; a source test forbids the old form. The price in force is read from `order_lines`, which gains the price columns.
- **A dish with its remakes** (`return_of` chain) moves as a whole, also links with no piece left.
- **A part of one line** (more than one piece in one line: from a zone counter, without a kitchen): `new_order_item_id` and `units`; money by the shares of 04's partial void, the rest stays. Such a line is never in the engine. A weighed piece and a deal unit are not divided.
- **Which pieces go** when 2 of 5 are chosen: of each stage as the staff picks; "2 of 5" without a stage takes the least far first.
- The old order with no live line left: `OrderEmptied` v1 `{ order_id, moved_to_order_id, change_id }`. Its folds set the **existing** `cancelled_at` / `cancelled` columns, so the many places that ask "is it live?" (bill, seating, delivery board, open keys, day close) are right without a change, plus `moved_to_order_id`. Only the places that **show** or **refuse** a cancellation are taught: cancelled orders, void report, cancel slip, log line, token search, the table's rounds, order view, takeaway book, guest rounds (hidden), the refusals of takeaway slip and bill (`ORDER_MOVED` instead), and the dispatch check for a partly cancelled delivery, which must not stop a delivery whose addition moved away. A delivery left empty: state `cancelled` with `moved_to_order_id`, its rider's assignment ends. Its bill, if one was opened: `BillClosedEmpty`, with `seating_id: null` when the guests stay (R-21), else the table would go to cleaning.
- **Food flags on both sides:** 02b's `OrderFoodCleared` at a source with nothing left to wait for, `OrderFoodServed` at a target that got served food.
- **Event `LinesPackSet` v1** `{ order_id, order_item_ids, pack }`.
- Contact and delivery details: the existing `OrderContactSet`, `DeliveryDetailsSet`; the charge line: `ItemAdded` at the target, `ItemRemoved` at the source with the new optional field `cause: 'order_change'` (the staff's list of void reasons stays as it is), and `LinePriceSet` with the new reason `order_change` where only the amount changes (a comped charge is not touched; typed by a manager = its latest `LinePriceSet` has reason `manager`). For a round that stays on hold: `OrderHeld` with its `after` at the new order. Table: 02a's own open, clean and free events.

All of it is one write transaction; `change_id` ties it together.

**Engine:** a new order object whose `placed_at` is `first_placed_at_ms` (a dish 20 minutes old does not fall behind newer ones); carried as they are: stage, load, booking, reservation, `boosted`, `follow_up`, `promise_ms`, a group's `priority_land_ms` and `priority_delay_ms`. Group ids become `<new order>:n`, in loads and `priority_due` too. `ENGINE_STATE_VERSION` + 1, replay list + 1. The plan is made again only for R-12's lines.

**Folds that learn the events:** orders, tables, billing (split plan rows), delivery, pass, print tickets (R-14, the `first` job pattern of a moved table, slip `order_changed`), customers, guest visits, audit, owner view. Sale cost and usage follow the line, with `added_order_id` for what happened before. **Hooks** before and after the commit learn them too: the bag-ready check takes `from_order_id` with the event's own order (one of three dishes leaves a ready token: its bag is asked again), the guest visits likewise. A test runs over the lists of all folds **and hooks** on stream `order` and fails for one that has not named these events.

**Alerts of the old order:**

| Alert | When all leaves | When a part leaves |
|---|---|---|
| ready to serve, bag ready | closed as obsolete; raised at the target when it is ready there | worked out again for both |
| running late, not started, slip warning | closed; the next tick raises it at the target if still true | the same |
| "Call waiter" | stays with the table | stays |
| "Bill please" | closed with the empty bill | stays |
| money a rider has to give back | never closed by this | never |
| any other kind | closed | stays |
| requests to the manager | R-16: first answered | R-16 |

**Printed tickets** are found, and printed **again**, through the lines' present order, not the ticket's, since one ticket may now belong to two orders: a reprint after the move says "TOKEN 12, PACK", never "T7"; a ticket shared by T4 and T9 gets a heading for each. Jobs still waiting at the printer count too.

**Hub migration (next free):** `orders` + `first_placed_at`, `moved_to_order_id` (`placed_by` is written from `first_placed_by`, who changed it is the event's actor); `order_lines` + `added_order_id`, `added_order_item_id`, `pack`, `served_as` (the type at the serving, set once), price columns; table `order_change_drafts`; `delivery_orders` + `moved_to_order_id` (its list of states does not change). Projections can be built again from the events.

**Read `POST /queries/order-change-preview`** and **command `ChangeOrder`** share one function. Body: `{ from: { order_ids }, lines: 'all' | [{ order_item_id, units? }], to: { table?: { table_id, seating_id? , party_size? } | takeaway?: { order_id? , customer_name?, phone?, pickup_at_ms? } | parking?: {…} | delivery?: { order_id? } | {…12's form} }, held?: 'send' | 'drop', free_table?: boolean, guest_has_not?: [order_item_id], started_price?: 'old' | 'new', pin? }` (`started_price` only where the setting is "staff chooses"; the **command** without it there, or with it elsewhere → `ORDER_CHANGE_INVALID { reason: 'price_choice' }`). `from.order_ids` names the **bill**, by any of its rounds: `lines: 'all'` takes every unpaid round of it; a single round goes by its dishes. Dishes that R-4 asks about and that are missing in `guest_has_not` come back as a blocker with their list, so the hub holds the rule, not the screen.
Preview answers `{ needs_ok: null | { fall_minor }, price_choice?: { old: { totals, needs_ok }, new: { totals, needs_ok } }, seen, source: { old_total, new_total }, target: { old_total | null, new_total }, reasons: [...], lines: [{ order_item_id, started, old_minor, new_minor }], drops_split_plan, blockers: [...] }`. Totals come from the bill's own function (05 `billView`), with service charge and tax as that screen shows them. `seen` is a hash of everything shown.
Command: the same body + `command_id`, `seen`, new ids. Online only (`not_queueable`).

**The OK (R-23a)**, in 01d's request frame, with what that frame allows:
- New kind `order_change_request`, in `MANAGER_REQUEST_KINDS`, `needs_pin: 'always'`. New `right_mode: 'roles'` in the next version of `AlertRaised`: the answerer has one of the stored `approver_role_ids`, has a PIN and is not the asker; no roles set = the existing mode `holders` with `approve-void`. `mayAnswer`, the recipients, "waiting for …", the day close's list and `no_approver` read the same rule. (The existing `approval` mode asks the **asker's** grant, and `change-order` comes from the screen: nobody could answer.)
- **No free text, phone or address in an event.** The alert holds ids, codes and amounts. What the delivery form or the takeaway's name field holds lies in a hub table `order_change_drafts` under the request's id, goes to the order at the yes, and is deleted at no, taken back or ended.
- **The yes:** an answer may only check and return events of its own request. So every id is minted at the request; the answer writes `OrderChangeApproved` v1 `{ alert_id, change_id, asked_by, approved_by, fall_minor }`, and a before-commit hook (as `voids/lanes/handover-close.ts`) runs the shared function in the same transaction and writes the rest. If it throws, the answer is rolled back too: never approved without the change, never changed twice (`change_id` is unique).
- New numbers → `409 ORDER_CHANGED` to the approver with the fresh preview; their yes to those comes with `decision_values: { seen }`.
- `OrderLinesMoved` + `fall_minor`, `ok_alert_id | null`, `guest_has_not: [order_item_id]`; the sum of small steps is read from these. `fall_minor` is the fall of the **whole change** and stands in every round's event of it: the sum takes each `change_id` once.
- The hook that ends a request (`obsolete`) listens to payment, close, cancellation and change on both sides. Paying is never blocked by a request.

**Settings** are read in the one shared function of preview and command, from the applied snapshot (23). A setting changed while a sheet is open is another `seen`.

**Two people at once.** The command works everything out again. Another result than `seen` (a dish started, a round came, somebody else moved it) → `409 ORDER_CHANGED` with the fresh preview; the sheet shows what is different and asks again. No lock is held while a sheet is open.

**Late news for an old order.**

| Arrives | Answer |
|---|---|
| A round for a table or token that has moved (cart open, or sent offline) | `409 ORDER_MOVED { to }`; the cart is kept, one tap "Send to Token 12" (with that type's prices, shown first) |
| "Served" from an offline tablet | counted on the line wherever it is now |
| Start and Done of the kitchen | by line, as today |
| A guest's phone at the old table (02q) | its visit ends with the table; while the table stays, it sees only what stayed |
| A cart on another tablet for the same table | a line on top: "Bilal changed this order to Token 12" |

| Error | When |
|---|---|
| `409 ORDER_CHANGED { preview }` | above |
| `409 ORDER_MOVED { to_order_id, order_type, label }` | above |
| `409 ORDER_CHANGE_BLOCKED { side: 'source' \| 'target', blocker, … }` | R-16 |
| `422 ORDER_CHANGE_INVALID { reason: 'served_at_table' \| 'same_target' \| 'not_dividable' \| 'nothing_left' \| 'price_choice' \| 'one_bill' }` | R-4, wrong body |

These four are appended to Foundation §6.2 and `errors.ts`. All other refusals are those of the target's own module (12's area and blacklist, 02a's lock, `PICKUP_TIME_INVALID`).

## 5. Screens

Staff only; nothing on guests' pages. Pictures 05 to 12.

- **Where it starts.** Table sheet → More: "Change type", "Move a dish", "Pack". The same three on a token, a car and a delivery. At the counter in the order's menu.
- **Change type:** four big buttons, its own type grey → the few fields of the target → the confirm sheet. "Pack it" with nothing served = three taps.
- **Pack with food served:** the two ways of R-4 with their totals side by side.
- **Move a dish:** the dishes with − / + and their state; then where to: tables of the floor, open tokens, cars, deliveries, or new.
- **Confirm sheet:** from → to, old total → new total in large figures, the reasons, what the kitchen will see, the table's tick, one button: "Change to takeaway · Rs 1,340".

| English | Urdu (to confirm) |
|---|---|
| Change type | آرڈر کی قسم بدلیں |
| Move a dish | ڈش دوسرے آرڈر میں ڈالیں |
| Pack | پیک |
| Pack the rest, one bill | باقی پیک کریں، بل ایک ہی |
| Separate takeaway bill for the rest | باقی کا الگ ٹیک اوے بل |
| Before · After | پہلے · اب |
| Already started, keeps its price | بننا شروع ہو چکا، قیمت وہی |
| Service charge off | سروس چارج ہٹ گیا |
| Delivery charge | ڈیلیوری چارج |
| Table {t} is free now | ٹیبل {t} اب خالی ہے |
| The kitchen sees: {a} is now {b}, PACK | کچن کو نظر آئے گا: {a} اب {b} ہے، پیک |
| This bill is paid. A manager reopens it first. | یہ بل ادا ہو چکا ہے۔ پہلے مینیجر اسے دوبارہ کھولے۔ |
| Does the guest have these already? | کیا یہ مہمان کو مل چکے ہیں؟ |
| {name} asked for this already. Waiting for the OK. | {name} پہلے ہی پوچھ چکے ہیں۔ منظوری کا انتظار ہے۔ |
| Cooking starts now | اب بننا شروع ہوگا |
| Needs an OK: the bill falls by Rs {n} | منظوری چاہیے: بل {n} روپے کم ہو رہا ہے |
| Waiting for the OK | منظوری کا انتظار ہے |
| Old price · New price | پرانی قیمت · نئی قیمت |
| Something changed meanwhile. Look again. | اس دوران کچھ بدل گیا۔ دوبارہ دیکھیں۔ |
| {name} changed this order to {b}. | {name} نے یہ آرڈر {b} کر دیا ہے۔ |
| Send to {b} | {b} میں بھیجیں |

**Kitchen screens and the Pass:** what they must show is R-13 to R-15, in the look of 03b v1.0.55 (on `main` since 2027-01-02). Built as the second half of this part, after line B's B1 and B2 are on `main`; both halves go into `main` in one PR.

**Only what the branch uses:** an order type that is off at the branch is not offered (a cloud kitchen has no tables, a bar no delivery). With one type only, "Change type" is not shown.

## 6. Hard cases

| Case | What happens |
|---|---|
| Deal with one dish cooking | goes whole, keeps its price; its parts are not divided over two bills |
| A dish sent back and being made again | goes together with its first dish |
| One of five pieces goes, the row was one dish | a row is (order, `part_of`): each side shows its own count |
| Takeaway that needs a manager's OK to go out unpaid, turned into a table and served | as at any table; the change stands in the log under "Order changed" |
| The customer's history | everything goes: the visit is the new order, the old one is not counted; a part goes: it stays with the old one |
| A dish taken off or comped earlier | a removed one stays in the old order's history; a comped one goes with its comp |
| Ready pieces already taken for the dish | stay taken (R-11) |
| Dish from a zone counter | the counter's count does not change |
| Joined tables T1 + T2 | one bill group, goes whole |
| Two rounds, different times | two rounds at the target, each with its time |
| A carried-over delivery from yesterday | its dishes go to an order of today; yesterday's list shows it as moved |
| Day close | the old, empty order does not hold it; the new one does, like any open order |
| Check bill was printed | the preview says "The printed bill is no longer right. Print it again." |
| Target token is being handed over | the target is then paid or served: R-16, or a new round if it is open |
| Everything leaves table T7, a waiter's cart is open | `ORDER_MOVED`, the cart is kept |
| Pay-first delivery, not paid, still held | becomes takeaway or dine-in: R-18's question "Send now?" |
| To a pay-first delivery, food half cooked | goes on cooking; the rider gets the bag after the money |
| Same dish moved by two people | the first wins, the second sees the new preview |
| No kitchen at all (a bar, a shop) | no slip, no PACK on a screen nobody has; the pack mark stands on the order and the bill's copy for the counter |
| Buffet: a price per person | a dish no kitchen makes, started when served: it stays with the table (R-4); the extra dishes may go |
| Several settings in one change | each dish by its own setting; the sheet shows the sum |
| The approver is not there | the request waits and can be taken back; 01d's reminder as with a cancellation |
| Crash in the middle | one transaction: all or nothing |

## 7. Rows for other specs (task 1 of the build)

Foundation §4.2, §6.2; 00 (command list); 01b and 05a (`change-order`, five screens); 02a (freeing in one step); 02b (events, `ORDER_MOVED`, MarkServed by line); 02q; 03a (fold, state version); 03b and 03c (after the kitchen round); 04 (value of a moved line); 01d (`order_change_request`, `right_mode: 'roles'`); 05 (split plan, empty close, `billView` for a draft); 07 (type of a moved order); 12 (charge, dispatch check); 13.
Whole-append statement pins: no new projection, so no change.

## 8. Tests

- **Property, the heart:** random days of submit, start, done, serve, move, pack, void, comp, pay. Always: the pieces of each dish in the kitchen = pieces sent; the sum of all bills = the sum of the lines in force, with charges by R-9; replay gives the same state; no line in two orders; no station over its capacity because of a move.
- 4 × 4 types, each with nothing started, some started, all served. Every row of R-16, §4 "Late news" and §6.
- After each move: weigh it, send it back, remake it, comp it, cancel it, serve it; food cost and usage as without the move.
- Two commands at the same time; `seen` outdated by Start; offline replay before and after the move.
- Slip or no slip for each of R-14's cases, as text.
- The OK: into each of the four types; the yes after a Start, after a new round, after a part payment, twice at the same moment; every way of cutting a change into steps needs an OK when the whole does (property); a device not on the list; an address never in an event.
- Each setting with each choice, and the default without any row; a dish's own value over its category's; the OK by amount at the exact limit (a fall of 100 with limit 100 needs none).
- Nobody uses it → the golden day has the same events, texts and papers.
- Browser: examples 1 to 6 by taps; tablet both ways and phone; English and Urdu.

## 9. Not in this version

Moving money from bill to bill; changing a paid order without reopening; joining two deliveries; a discount that goes along.

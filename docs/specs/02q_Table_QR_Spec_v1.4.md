# 02q Table QR ordering: module spec

## Changing an order: its type, a dish, pack (21 v0.5 §7) — v1.4

**v1.4 — READY (2027-01-02, with 21 v0.5 READY; "Order changes", step 2).** On v1.3. The rules and their reasons are in [21](21_Order_Type_Change_Spec_v0.5.md); where a row here and an older rule below differ, the row counts.

| Row | Change |
|---|---|
| CO-1 | **A guest's phone at a table whose order changed:** it shows what is still on the table. What moved away is not shown, and not as cancelled. The visit ends with the table, as today; while the table stays, the guest may order on. |
| CO-2 | A guest's round that waits for the staff's yes is not touched by a change; "Call waiter" stays with the table, "Bill please" ends with an empty bill (21 §4). |

## Prices by order type (20 v0.4 §7) — v1.3

**v1.3 — READY (2027-01-02, with 20, approved by the owner the same day; "Order changes", step 1).** On v1.2. The rules and their reasons are in [20](20_Prices_By_Order_Type_Spec_v0.4.md); "⚠️ Changed by 20 v0.4" stands at each changed rule. With no type price set nothing of this is seen, sent or stored (20 P-1).

| Row | Change |
|---|---|
| TP-1 | **Table QR is dine-in (20 P-13).** The guest's menu, the quote, the cart and the send read `configForType(config, 'dine_in')`. A dine-in price that changes while a guest's cart is open is `price_changed`, as a menu price is (§6, step 5). The page says nothing about other types. |


## 1. Header

| | |
|---|---|
| Module | **02q**: guests order from their own phone by scanning the QR of their table |
| Version | **v1.3** (2027-01-02, ⚠️ Changed by 20 v0.4): the guest sees and pays the **dine-in** prices (row TP-1); the rest is v1.2. **v1.2** (2026-12-28; build row B-37, 2026-12-30: T-20's second run, for comparison only; build row B-36, 2026-12-30: 2 400 sockets, the PDF's drawer loaded at the door's start, T-20's pass mark, §7.1, §7.2, T-20; build rows B-34, B-35, 2026-12-29: the PDF and the owner's report as built, §3.12 PDF, X-10; build row B-33, 2026-12-29: the sums by name as built, §3.8; build row B-32, 2026-12-29: the videos as built, §3.14 P-4, §5.4; build row B-31, 2026-12-29: the dishes of the day, the most ordered one and the screen after the meal as built, §3.12 G-3, §3.15 PR-4, PR-6, §6.2; build row B-30, 2026-12-29: the suggestions as built, §3.12 G-1, G-2, G-4; build row B-3, 2026-12-29: `qr_party_joins`, V-6, V-8a, V-9a as built; build row B-18, 2026-12-29: B-3c, §3.11; build row B-17, 2026-12-29: photos from the owner app, §5.4; build row B-16, 2026-12-29: `for_card`, §6.5; build row B-15, 2026-12-29: the owner's settings, `serves` and the table cards as built, §5.3, §6.4; build row B-14, 2026-12-29: `table-guests` `calls`, §6.4; build row B-13, 2026-12-29: design A as built, §3.14, §5.4, §6.1 (1), §8.1; build row B-12, 2026-12-29: the two reviews of Phase 4, §3.6, §3.11 B-3b, V-6; build row B-11, 2026-12-29: the frame `guests`, Done in the table's sheet, X-9 receipt, X-10a, §6.5, §8.2, §10; build row B-10, 2026-12-29: the status as built, §3.6; build row B-8, 2026-12-29: calls and the ask as built: §3.11 B-3a (what Done, Paid and Clean end), §5.1 `qr_visits.bill_mode_id`, §6.1 a paused table may ask for its bill, §6.2 `calls` and `bill_asked`; build row B-9, 2026-12-29: §5.1 the 30-day clean-up as built, §6.4 `table-guests`, §8.2 "Phones at this table"; build row B-4, 2026-12-29: §6.1 the menu's ETag, §6.2 `availability.menu` and `day_open`, §7.1 the question "Are you together?" costs the table no join; V-4 `guest_visit` is the visit's id, query `table-guests`; build row B-5, 2026-12-29, after the review of Phase 2: V-1a the answer names the visit it was asked about, V-1 a repeated join, V-1b what does not fit stays, C-2 `step` in place of `set_quantity`, §6.1 `off` and the known phone, §6.2 `replaced`; build row B-6, 2026-12-29: M-2 in the words of 05 R6-1, §3.4 (1) the quote's answer, §6.1 the answers of `send`, §6.2 `pending`, `notice`, `rounds`, §6.4 `table-map.guest`, `guest_name`, V-1b, §6.3 (5) and §6.5 after the review of tasks 9 and 10, §9 `QR_ITEMS_REFUSED`): v1.1 + build row B-2 (H-4: the running-late alert needs one named person, so it asks the assigned order taker, else a manager; H-3: `CleanTable` counts among the commands that work on a table of nobody); v1.1 = v1.0 + build row B-1 (H-3 made simpler: only the commands that need the holder claim; `own_tables` covers a table of nobody for the rest); v1.0 = v0.9 + the owner's OK to V-1a (D-49), his timeout (D-50, V-9b) and his go-ahead for the build (D-51); v0.9 = v0.8 + hostile run 4 (`docs/reviews/02q_v0.8_hostile_run4.md`, K-1 – K-16; §12.5). **§3.2 is rewritten and shorter**: a visit belongs to one party of one seating, whether it may send is worked out from the table and never stored, and after joining tables everybody scans once more. Checked by a model (`docs/reviews/02q_visit_model.py`: every order of actions to depth 9, 610 356 states, and 12 000 000 random steps, no failure); v0.8 = v0.7 + D-45 (O-3: staff may pause one table, V-12), not reviewed; v0.7 = v0.6 + hostile run 3 in a separate session (`docs/reviews/02q_v0.6_hostile_run3.md`, H-1 – H-22; §12.4 says where each is answered; these answers were not reviewed again); v0.6 = v0.5 + hostile run 2 (`docs/reviews/02q_v0.5_hostile_run2.md`, Q-1 – Q-14, all answered; the answers themselves not reviewed again) and D-41 (design approved); v0.5 = v0.4 + owner rows D-38 – D-40 (quiet prices, no amount after sending, honest selling; §3.15, §5.3, §5.4, T-23), not reviewed; v0.4 = v0.3 + owner rows D-35 – D-37 (two templates, live item time, "for n people", where video plays; §3.14, §5.3, §5.4, §6.2, §8.1, T-22), not reviewed; v0.3 = v0.1 + hostile run 1 (`docs/reviews/02q_v0.1_hostile_run1.md`) + the recheck of v0.2 (`docs/reviews/02q_v0.2_recheck.md`), all findings fixed. Pictures approved (D-41). Nothing is built before the owner says so |
| Sources | `docs/stories/02q-g0.md` (D-1 – D-51, T-1 – T-8), `docs/stories/02q-stories.md` v0.9 (R1-1 – R13-6), `docs/reviews/02q-stories-hostile_run1.md` (F-01 – F-25). Code read at `ff9ca44b` |
| Inherits | Shared Standards of Foundation v1.22 §6; not redefined here |
| Depends on | 00 HPA v1.25 (M97 – M100, not built), 01a v2.23, 01d v1.3.45, 02a v1.1.37, 02b v1.0.70, 03a v1.2.26, 03b v1.0.50, 03c v1.0.42, 04 v1.0.13, 05 v1.0.104, 07 v0.9.13 |
| Rigor | T2. Real races: two phones send at once; a guest and an order taker open one table; stock, payment, move or day close inside the 5 s undo. All are closed by the hub's single writer and one transaction |
| In scope | Scan, visit, live shared cart, send, status, bill and PDF, calls, suggestions, photo and video, owner settings, table cards, staff side, the guest port |
| Out of scope | Payment by phone, takeaway / parking / delivery QR, ordering from outside the branch's Wi-Fi, AI, automatic discounts, rush / stock / margin policies, Urdu dish names, splitting a bill from the phone |
| Slices | **A**: guest port, scan, visit, menu with photos, cart, send, status, on-screen bill, calls, staff side, settings, cards, both templates, item time, prices (PR-1 – PR-3, PR-5). **B**: suggestions, highlights, "most ordered", the after-meal screen (PR-4, PR-6), video, PDF, per-name sums. A is usable alone |

## 2. Existing architecture that must not change

- One hub per branch; SQLite; one writer; events are the record; commit, then swap engine state, then publish (F §5).
- **`SubmitOrder`'s order building, stock reservation, engine plan and event batch are the only way an order comes to exist.** A guest round goes through the same function, not a copy.
- The main listener keeps the guest-network guard on every route except `/health` (M63, `auth/guards.ts`).
- Money comes only from `computeBill` (05). No phone adds up money.
- Removal, void and "back to stock" stay 02b `RemoveItems` and 04 `VoidItems`, unchanged except one reason code (§4.3).

## 3. Rules

### 3.1 Decisions

| # | Decision | Failure it prevents |
|---|---|---|
| Q-1 | **Reserved actor ids, no nullable columns.** `GUEST_ACTOR_ID = 'guest'` is the envelope `actor_id` of what a guest causes; `UNCLAIMED_HOLDER = 'unclaimed'` is a `holder_staff_id`. Both live in `@pos/domain/ids.ts`; neither is a ULID, so neither can equal a staff id. `device_id` = `'guest'` | `orders.placed_by` and `seatings.holder_staff_id` are `NOT NULL` and read in about 60 places; borrowing an order taker's id would record him for food he never touched (F-02) |
| Q-2 | **The cart and the visit are state tables, not events.** What reaches the kitchen, the bill or an alert is an event | Every tap as an event would put thousands of rows a night in the audit log and the cloud push (F-18) |
| Q-3 | **The undo is 5 s on the hub, in memory**, one pending send per visit | A phone that dies must not lose the order; a restart must not send an old one (R4-4, R4-7) |
| Q-4 | **Server-sent events down, plain `POST` up** on the guest port | Phones only need pushes one way; no second WebSocket protocol, no ws auth on a public port |
| Q-5 | **Each push carries the whole visit view**, no diffs | A cart is ≤ 40 lines; diffs would need gap repair on bad Wi-Fi |
| Q-6 | **The table code is random and stored on the hub** (`TableQrCodeSet`), not an HMAC | One card can be replaced alone (R12-4), and the codes come back with a restore |
| Q-7 | **No limit on what a guest may order, no approval** (D-21). The rate limits of §7.1 guard the hub, not the restaurant | Owner's ruling |

### 3.2 Visit

A **visit** is one party's stay, a **member** is one phone in it. A **party** is a seating plus a number (`party_no`): the same seating gets a new number when staff take an order on it after it was paid, and when tables are joined.

| Stored state | Meaning | Ends by |
|---|---|---|
| `CHOOSING` | phones at a table, no order of theirs yet; belongs to the **table** | its timeout (V-9b), "not together" (V-1a), staff open the table for others (V-4), a party moved, joined or split onto it (V-5 – V-7), a staff order on a paid table (V-8a), day close |
| `SEATED` | belongs to a **party** | Clean, a new party on the seating, a join of tables |
| `ENDED` | only its bills can be read, for 2 h | – |

**What a visit may do now** is worked out on every request and every view, never stored:

| Shown | When | Send |
|---|---|---|
| open | `CHOOSING` on a FREE table; or `SEATED`, the seating is open, and the bill a new order would join is the party's own (or the party has no bill yet) | yes |
| being cleaned | `CHOOSING` on a `NEEDS_CLEANING` table | no; B-4 calls once |
| with the order taker | `CHOOSING` on a table that is open only because an old bill was reopened, or whose bill is another party's | no; no cleaning call (K-7) |
| paid | `SEATED`, and every bill of the party is closed | no, no cart; the bill |
| removed | as "paid", but none of its bills was ever paid (`BillClosedEmpty`) | no; "Your order was removed. Please order with the order taker" (K-8) |
| paused | V-12 | no |

- **V-1 Scan** (`POST /g/v1/join`, called only by the page at `/q/:code`) with the code of table T. Read from the top:

| T is | The phone |
|---|---|
| unknown code, or archived | `404 QR_CODE_INVALID` |
| any, and its token is a member (not removed) of T's `CHOOSING` visit or of the `SEATED` visit of T's present party | stays the same member, same name and cart (R1-5); nothing is raised |
| open, and the bill a new order would join was never closed (or there is none, and the party has none) | joins the party's `SEATED` visit, made if there is none |
| anything else (FREE, `NEEDS_CLEANING`, open by a reopened bill) | joins T's `CHOOSING` visit, made if there is none, after V-1a |

**A join whose answer was lost (B-5).** The page makes the token itself (`new_token`, 32 random bytes as hex) and keeps it before it calls. The same `new_token` again is the same phone (row 2): nobody new, no question, nothing brought twice.

At most 50 phones not removed in a visit; the next → `409 QR_NOT_ALLOWED { reason: 'phones_full' }`.

- **V-1a "Are you together?"** (O-4) A new phone that would join a `CHOOSING` visit with another phone in it gets `{ ask: { visit_id, name, items } }` and is not a member yet: "Ali is choosing here (3 items). Are you together?" It calls again with `together` and `asked` = that `visit_id`; an answer about a visit that is not the table's any more counts as none, and it is asked again (B-5). A visit whose phones have all left is ended without a question, so the next guests get neither its cart nor its party size (B-5). Yes → joins. No → that visit is ended, its phones read "Someone else is at T7 now. Scan again if you are still there", and the new phone gets a visit of its own. A No (or a Yes) about a visit that the staff have seated since: No joins nothing and answers `409 QR_NOT_ALLOWED { reason: 'ask_staff' }`, "Please ask the order taker"; Yes joins that party (B-7, QA P2-5). Asked once per phone, only before the first order; never at a table that has an order. While a send of that visit is pending, the answer waits for it (`cart_locked`, the page tries again).
- **V-1b What comes along.** A phone that joins another visit and holds the token of a `CHOOSING` visit, or of one that ended without being paid in the last 15 min, brings **the unsent lines it added itself**, up to C-3; what does not fit, and the rest of that cart, stays there (B-5: nothing is thrown away). It leaves the `CHOOSING` visit: that token is dead, so it never follows that table's next party (K-2). A `SEATED` visit is not left by scanning elsewhere. While an order of the `CHOOSING` visit waits its five seconds, the phone cannot leave it (`cart_locked`, B-6): only a phone of that table could take the order back.
- **V-2** One `SEATED` visit per seating, one `CHOOSING` visit per table (unique indexes, §5).
- **V-3 A phone that comes back.** After `join` the page replaces its address with `/q`, which has no code. Opening `/q` (refresh, back, reopened browser) only reads the stored token (`GET /g/v1/me`) and never joins (R3-4, R10-1). Only scanning a card moves a phone. The page keeps the tokens of paid visits until `bill_until` and lists them on every screen after the scan: "Your bill from T7" (K-4).
- **V-4 Seating.** Scanning never seats a table (R1-4). When staff open T (`OpenTable`, or `SubmitOrder` with `open_table`) while it has a `CHOOSING` visit, the tablet asks "2 phones are choosing here (Hamza, 3 items). Same guests?", with "**just pressed Send**" when a send is pending, and passes `guest_visit` = the `visit_id` it asked about for "same", nothing for "other" (B-4: with the id, a visit that ended meanwhile is never mixed up with the next guests). The question is read with `GET /queries/table-guests?table_id=` when the seat sheet opens. Same → the visit becomes the party's `SEATED` visit, a pending send goes on. Other, or no answer (old or offline tablet) → it is ended (V-10a).
- **V-5 Move.** The party's visit follows, a pending send too. A `CHOOSING` visit on the new table is ended.
- **V-6 Join of two seatings.** Both visits are ended, and the joined seating gets a new `party_no`; its open bills belong to the new party, and the old parties read the new party's bills too (`qr_party_joins`: a bill that is first stored after the join has no link to them otherwise; build row B-3). The phones read "T7 and T8 are one table now. Scan a card once more", keep seeing their bill, and bring their unsent lines (V-1b). Nobody can see a bill that was closed before the join on the other side (K-1). A FREE table that joins: its `CHOOSING` visit is ended.
- **V-7 Split.** Members and cart stay with the original seating. The new seating has no visit until a scan; a `CHOOSING` visit on its table is ended.
- **V-8a A new order on a paid table.** `OrderPlaced` on a seating whose present party has had its bill, when that bill takes no more orders (paid, or open for corrections only), starts a new party (build row B-3: found by T-3b; "waits for cleaning" missed a table where an old bill was open for corrections): the old visit and the table's `CHOOSING` visit are ended, "scan again". The system does not guess for whom the order was taken; the same family scans too (D-42).
- **V-8b What a phone may see.** The bills of the **parties** its visits belong to, with their rounds and names, and nothing else; a removed member sees nothing. A reopened bill keeps its party, so it shows to that party only.
- **V-9 Clean.** `TableCleaned` ends the party's visit. T's `CHOOSING` visit needs no change: the table is FREE, so it may send. A visit's bills can be read until 2 h after the last of them was closed (R9-6).
- **V-9b It ends by itself (D-50).** `choosing_timeout_min` (owner, 5 – 60, default 15) = N. A `CHOOSING` visit ends when none of its phones has had the page open for N minutes, or when nobody has touched an open page for 2 N. Two minutes before the second one the page asks "Still choosing?"; one tap keeps it. The page reports a touch or scroll at most once a minute (`POST /g/v1/here`, memory only). An ended visit reads "Scan the card again"; within 15 min a scan brings the phone's own lines back (V-1b). A pending send is let go first. **A visit with an order never times out**: it ends by Clean, a new party or a join.
- **V-9a Where these rules run.** In one `addBeforeCommit` hook of the writer, which sees the projections of the same transaction, inside a `SAVEPOINT`: a failure rolls back the savepoint only, is logged `error { qr_fold_failed }` and marks the table for repair before the next guest request on it; **it never fails the staff's command**. It runs with QR off too, so the parties are right on the day it is switched on. It writes only `qr_*` tables and appends no event. It reads: `OrderPlaced` → V-8a; every bill event, by its `bill_id` → the row in `qr_bills` is made with the seating's present party when the bill is first stored, and `first_closed_at` / `last_closed_at` follow `bills.state` (never `BillClosed`, which names no bill and is not always written, K-3); `TablesMerged`, `TableMoved`, `SeatingSplit`, `TableOpened`, `TableCleaned` as above. `addAfterCommit` only notes the ids and returns: a throw there would skip the later hooks and the publish of a saved command. Memory changes, views and calls run after it in a `setImmediate`, inside `try / catch` with the same log line and mark. At boot and for a marked table `reconcileVisits()` ends every `SEATED` visit whose seating is closed or whose `party_no` is not the present one, sets `table_id` to the seating's primary table, and adds missing `qr_bills` rows. A seating that was paid and is in use again, with no bill of its present party open, gets a new party: nobody is let into a bill that may not be his (build row B-3).
- **V-10 Names.** 0 – 20 characters, control characters stripped, else "Guest n" (n = join order). A second equal name gets " 2". Party size: asked of the first member only, while the visit and the seating have none; optional, stored `null`, never guessed (R1-3).
- **V-10a A visit that ends or is paid with a send pending** (K-5): the order is not sent. Phones: "Not sent: please order with the order taker"; staff: "T7's order did not go: 1 karahi, 6 naan". When it was ended unpaid the lines stay for V-1b; when it was paid they are dropped.
- **V-11** An order taker can remove a member (R11-7): its token answers `401 GUEST_TOKEN_INVALID`. This is a nudge, not a block: the phone can scan the card again, and the tablet says so. The block is V-12.
- **V-12 Pause one table (D-45).** `PauseGuestOrders` stops phone orders at a **table**, with or without a visit on it (K-12): no cart, quote or send, a pending send comes back "Not sent"; calls, "bill please", status and bill go on. "Please order with the order taker". Scanning again, or a new visit, does not help. The same button allows it again; `TableCleaned` and day close end it. It moves with the party; joined tables are paused when one of them is. Only a person sets it, never the system (D-21).

### 3.3 Cart

- **C-1** One cart per visit, held in hub memory, written to `qr_carts` at most once a second when changed, and always before a send is accepted. `cart_json` holds `{ lines, pending: [{ send_id, lines }] }`: the order's own transaction deletes its pending entry, and at boot an entry still there goes back into `lines`, so a restart neither loses a cart nor sends food twice. A power cut loses at most the last second (R13-6).
- **C-2** Operations: `add` (`item_id`, or `deal_id` with `deal_choices`; options, note; a new line, or +n on the same key), `step` (`line_id`, `by` −99 to 99, relative; at 0 the line is gone; B-5, was `set_quantity`), `remove`, `set_note`, `set_weight`. Each has an `op_id`; a repeated `op_id` changes nothing. `add` and `step` are relative, so two +1 make +2 (R3-3). A step down and `remove` always work, also for a dish that has left the menu. A weighed item is always a line of its own: two times 1 kg are two lines, in the cart and in V-1b; it has `wanted_g` and no quantity. `step` up on a line somebody has just removed brings it back with what was added (R3-3); on one the hub does not know, and `set_note`, `set_weight`: `409 QR_LINE_GONE`. The chips' `en` texts and the note together are ≤ 80 characters, checked here (`kitchen_note`'s limit).
- **C-3** At most 40 lines (`SubmitOrder`'s limit), 99 of one line and **200 kitchen units** in one cart, counted as `expandParts` would split them, **a deal as 1 + its parts** (K-13), else `422 QR_CART_FULL`; checked again in quote and in `submitGuestRound`. The unit limit protects the hub: `expandParts` writes one line per unit, and 40 × 99 stopped the writer for 5 s in run 3's measurement. It does not limit ordering (D-21): the page says "Send these first, then add more". The number is confirmed or lowered by T-20a.
- **C-4** Every line keeps who added it, who changed it last, and per-member unit counts (§3.8).
- **C-5** Availability is not copied into the cart. The view marks a line `sold_out`, `off` or `out_of_hours` from the same checks as `eta-preview` (R3-6).
- **C-6** The order taker's own unsent order stays on his tablet and never mixes (R3-7). The map shows "2 phones choosing" (R3-5).

### 3.4 Send

1. **Quote** (`POST /g/v1/quote`) opens the popup: the frozen lines with names, refusals, "Sara is still choosing" (a member changed the cart in the last 20 s), and **this order's** totals (§3.7). It returns `promise_ms` only when it is asked for the popup (`for: 'popup'`) and `show_promise` is on: that one runs the planner as `eta-preview` does; the cart screen never does and shows no time. It returns `quote_hash` over the lines, the config version and the totals. The cart screen asks for the same quote 500 ms after the last change and shows its totals small; with `confirm_popup` false that screen is the confirmation: totals as PR-2, the "only the staff can remove an item" text above Send, and Send stays off while the quote is older than the cart. `QR_QUOTE_CHANGED` then refreshes the screen in place.
2. **Send** (`POST /g/v1/send { send_id, quote_hash, serve }`):
   - a pending send exists → `{ state: 'pending', by, remaining_ms }` of that one: "Ali sent it" (R4-3);
   - the hash no longer matches → `409 QR_QUOTE_CHANGED`: the popup shows the new content;
   - any refusal → `409 QR_ITEMS_REFUSED { lines }`: "Raita is finished, send the rest?"; one tap removes them and quotes again (R4-8);
   - else a `PendingSend { send_id, visit_id, by, lines }` **takes the lines out of the cart**, a monotonic 5 s timer starts, and all phones show Undo with `remaining_ms`. The cart is locked until it ends.
3. **Undo** by any member before the timer ends → the lines are back in the cart.
4. **When the timer ends**, whatever the phones do, one writer transaction runs `submitGuestRound` (§6.3). Its result is one of:

| What happened in the 5 s | Result | Phones | Staff |
|---|---|---|---|
| nothing | the order exists; other lines in the cart stay | "Order received" | tile, `guest_order` alert |
| an item sold out, off, or its price changed | nothing sent, the lines are back | "Not sent: raita is finished" | "T7's order did not go" |
| bill paid | nothing sent | "The bill is paid. Call the order taker" | same |
| staff opened the table for others or gave no answer; the tables were joined; a new party (V-10a) | nothing sent, the lines wait for a scan | "Not sent: please order with the order taker" | "T7's order did not go: 1 karahi, 6 naan" |
| the table was paused | nothing sent | "Please order with the order taker" | — |
| the day was closed (after the close has succeeded), QR switched off | nothing sent | the reason | — |
| the party was moved | the order goes to its seating | "Order received" | as usual |
| the hub restarted | nothing sent, cart open | "Not sent, please send again" | — |

- **S-1 Idempotent.** `send_id` is the `command_id`. A sent round writes its `processed_commands` row in the same transaction: `device_id 'guest'`, `session_id` null, `command_type 'GuestSend'`, `payload_hash` of `{ quote_hash, serve }` (no visit id: a merge changes it); the same `send_id` with another type or hash → `400 VALIDATION_FAILED`. `send_id` is looked up before the state and cart checks. Undone and refused sends keep their outcome in memory (the last 20 of a visit), so a late repeat never starts a new send.
- **S-1a At the desk.** ⚠️ As built (B-11): the socket frame `guests` (no event; also the catch-up part `guests`) carries `[{ table_id, seating_id, phones, sending }]`, the whole list when it changed, looked at once a second, to every staff socket. The desk shows it on the row and over the open bill. While a send of a seating is pending, its bill at the desk shows "T7 is sending an order", so the cashier can wait 5 s before charging a card. When a guest round changes the due of a bill a cashier holds, it says "+4 naan just now". The payment itself is safe already: a changed due is refused (05).
- **S-2 One round.** The whole cart goes as one order, `serve_mode` for all: `sync` or `immediate` (R4-6).
- **S-3** The page says "Order received" only from a view that contains the order (R4-7). After a lost connection it shows what the next view says. No phone re-sends by itself.

### 3.5 Who holds a table a guest opened

- **H-1** `submitGuestRound` on a FREE table opens the seating in the same transaction: holder = `assignedOrderTaker(table_id)` when that person has a live staff session, else `UNCLAIMED_HOLDER`. No `TableLocked` is written (T-1).
- **H-2 Claim.** `ClaimTable` by anyone who **may claim** (an `allowed` `take-order` grant of `branch`, of `own_tables`, or of `my_floors` with this floor) makes them the holder of an unclaimed seating (`TableHolderChanged`, new reason `claimed`). The first wins; the next gets `409 TABLE_ALREADY_CLAIMED`.
- **H-3** ⚠️ Changed by B-1 (v1.1). `claimIfUnclaimed(ctx, seating)` is called before the holder check of the commands that need the holder: `OpenTable`, `requireLock` (an order, a removal), `MoveTable`, `MergeTables` (both seatings) and `SplitSeating`. When the seating is nobody's, the call is live and the caller may claim (H-2), the claim is the first event of his batch and he passes as the holder; a queued replay never claims. **Everything else claims nothing**: for `RequestBill`, `CallWaiter`, `MarkServed`, `Handover` and the bill commands and queries, the scope `own_tables` covers his own tables and nobody's (`coversOwnTable`). So a cashier who prints or takes payment never becomes the holder (K-6), and nobody is refused at a table that has no holder.
- **H-4** For an unclaimed seating the target `table_team` resolves to the present staff who may claim it (`own_tables` holders count when the floor is among their floors); none → managers. The engine's running-late alert (`slip_warning`) needs one named person who answers it: the table's assigned order taker if signed in, else a manager who is signed in, else the first manager, instead of `placed_by`; managers are told again at its `escalate_ms` (R8-4; B-2, was: the whole `table_team`). So every existing alert of the table (food ready, late, call waiter) reaches someone.
- **H-5 Both at once (R11-3).** A guest round that finds the table just opened joins that seating. A staff `open_table` that finds a guest's seating gets `TABLE_NOT_FREE` with `guest: { seating_id, line_count, name }`; the tablet keeps the draft and offers "Ali has ordered 7 items. Add yours to it?" when this person may order there (holder, may claim, or `take-order-anywhere`); else "Bilal has this table. Pass him your 6 items?", with the draft kept.

### 3.6 Status shown to the guest

One function, `guestLineStatus(line)`, in `@pos/domain`:

| Shown | When |
|---|---|
| Removed | the line's live units are 0 |
| From the counter | an unserved line of an `is_counter` station, or served with `source: 'zone'` |
| Served | served with `source: 'tap'` |
| Ready | `ReadyToServe` at the Pass, or `ItemDone { source: 'tap' }` |
| Cooking | `ItemStarted` by a tap |
| In the kitchen | the station has only a printer, or the last step was inferred (`ItemDone 'inferred'`, `ItemServed 'estimated'`) |
| In the queue | everything else (the message right after Send is "Order received", S-3) |

The engine state and `order_lines` keep no source of Start and Done. The sources come from **one statement over `events`** (index `events_stream`) for the visit's orders; `ItemDoneUndone` and `ReadyToServeUndone` cancel their step. A counter line's inferred Start is not "Cooking". Guest lines never set `from_zone`: a zone's own stock is the order taker's. Inferred steps are never shown as Ready or Served (R5-1). A held staff round reads "Not sent yet". Promise time: `promise_ms` of the line's group only when the setting is on and it is in the future; after that "A little longer" (R5-3). A removed line stays on the page, struck through (R11-8).

As built (B-10): the view's `rounds[]` carry `promise_ms` (the round's one promise, as the tablet reads it; null with the setting off or once nothing waits any more) and `lines[].status`. With `show_status` off every status is null but `removed`. The parts of a split line are one line again where they are equally far; a deal is as far as its slowest part, and what comes from the counter does not hold it back. A dish taken off in part shows both: what is left, and what was taken off. A round of a phone that the staff cancelled stays, all of it taken off; a cancelled round of the staff goes. The rounds are read once after each commit, not at a cart tap. ⚠️ B-12: a dish that somebody has tapped Ready stays "Ready" when the system guesses that it was served (the row "In the kitchen" is for a guess with no tap before it); Done taken back takes Ready back too; a dish made again: see below.

A dish made again (`return_of`; the lead, 30 Dec 2026, QA P6-14): the plate that went back is not shown any more, the new line stands in its place with `again: true`, "made again", and the time is the new plate's own plan. In the bill (M-4) the first line keeps its amount and the new one says "made again, no charge" instead of 0 (`lines[].again`).

### 3.7 Money

- **M-1** The popup shows **this order's** total: `computeBill` over these lines alone, dine-in, with the branch's service charge, tax and rounding, one figure per payment mode that differs. Prices with tax inside or outside follow `prices_include_tax`; tax off shows none (D-29).
- **M-2** ⚠️ Reworded by B-6. A seating with rounds is priced as 05 prices its bill: the tax rates and the service charge of its first order (R6-1), whether a bill is opened or not; an opened bill also keeps its price mode and rounding, and a removed service charge stays removed. A paid table, or one whose bill is open for corrections only, gets a new bill, priced as of now. The quote does not know a discount already on the bill, and the bill rounds its service charge (whole currency units) and its total once. So the promise is: with no discount, the bill for the same mode grows by the popup's figure ± one step of each (test T-9).
- **M-3** Weighed lines are outside the figure and listed as "+ mutton, priced after weighing".
- **M-4** The guest's bill is `billView` of the seating (05), reduced by an allow-list: lines, quantity, amounts, discount, service charge, tax, totals by mode, paid, state, invoice number. No staff name, note to staff, cost, buyer data or other table (R13-2, F-17). More than one bill → a list. ⚠️ As built (QA P8-8, P8-3; the lead, 2026-12-30): the parts of a deal, and a free option that is a dish itself, stand among the options of their line ("4 Roghni Naan"), without a price of their own; the numbers of invoices only once all is paid.

### 3.8 Per-name sums (slice B)

Each unit belongs to the member whose tap added it; a −1 takes the last added unit. The sum is before tax and is hidden once the bill has a discount or a removed line. The counts travel with the order from slice A on (`ItemAdded.guest_units`), so whoever pressed Send does not get everything. When `expandParts` splits a line, the units are dealt to the parts in the order they were added, on a deal to the header only; their sum is the line's units. It says "Added by Sara", never "Sara owes" (R9-4).

⚠️ B-33, as built: `GET /g/v1/bill` `bills[].by_name: [{ name, minor }] | null`, dishes only, as the lines of the bill stand there; `name` null = taken down by the staff. Null, so nothing on the page, with a discount, a dish taken off a round that is on the bill, given away or returned, a weight that is awaited, or one name only. A round that was removed whole is not on the bill and hides nothing. On the bill's page it is closed until it is asked for ("Who added what").

### 3.9 Weighed items (D-33)

A guest picks ½, 1 or 2 kg. The line goes as `SubmitOrder` takes it today (no quantity) plus `wanted_g`: the kitchen reads "ABOUT 1 KG", the weight dialog says it ("The guest asked for 1 kg") and stays empty (B-6: filled in, one tap would bill a dish nobody has weighed), and the bill waits for the real weight as today (`weight_pending`).

### 3.10 Notes

Chips come from the owner (`en`, `ur`, `allergy`); the ticket prints the `en` text. Free text ≤ 80 characters becomes `kitchen_note`. A note the printer's code page cannot print is printed as a **picture of the line** (the bundled Nastaliq font, `@resvg/resvg-js`, already used for customer slips) instead of "NOTE IN URDU - SEE SCREEN" (built as 03c v1.0.43 NP-1). An allergy chip is repeated in the `guest_order` alert (R2-7).

### 3.11 Calls and the bill

- **B-1 Shortcut `call`**: raises `guest_call`. The same shortcut of the visit while its alert is open: under 5 min → the first one with its time (R8-3); older → the old alert closes `obsolete` and a new one rings. After **Done** a new tap always rings. Works before any order (R8-4). Done shows on the phone (R8-5).
- **B-2 Shortcut `order`**: adds its item and quantity to the cart. It costs money, so it always passes the popup.
- **B-3 "Bill please"** with a payment mode of the branch: writes `BillRequested` as `RequestBill` does (the desk queue works unchanged) and `GuestBillAsked { mode_id }`; the last choice wins: another mode closes the open alert `obsolete` and raises a new one, the same mode follows B-1's repeat rule. It records no payment (R9-3). No orders yet → `409 TABLE_NO_ORDERS`.
- **B-3a** ⚠️ Added by B-8. What a guest asked for ends when it is answered: **Done** closes it; **Paid** closes the call for the bill, not one for water; **Clean** closes every call of that party, and the one of B-4. A paused table asks for its bill like an open one. The desk's rows show the mode that was chosen; the staff's own "Ask for bill" has none.
- **B-3b** ⚠️ Added by B-12. A party that moves takes its open calls along: they ring anew at the new table. A visit that ends ends its calls; but guests whose table was joined still get their water (the ask for the bill ends: it is another bill now), and what did not go or is still dirty stays. Clean also ends the calls from before the party was seated and those of the tables joined into it, also with phone ordering switched off. "Clean it" rings once per table. The staff's own ask takes the guests' mode away.
- **B-3c** ⚠️ Added by B-18 (QA P4-28). A table that gets another holder (handover accepted, moved by a manager): its open calls and `guest_order` rows ring anew at the new holder, as in B-3b. Claiming nobody's table does not do it.
- **V-6, V-8b as built** ⚠️ B-12: after a join the old phones keep reading the joined bill (`bill_until` runs on while it is open, then two hours).
- **B-4 Waiting on a dirty table**: the first member shown "being cleaned" raises "Clean T7, guests are sitting", once per visit (R1-6).

### 3.12 PDF (slice B)

One page, made on the hub from M-4's data: SVG → PNG with the existing renderer → a one-image PDF written by a small function in `print/` (no new library). Unpaid: "PROVISIONAL - NOT A TAX INVOICE". Paid: "COPY", the invoice number, and the fiscal number when there is one (D-34). Cached by bill version; one render at a time.

⚠️ B-34, as built: `GET /g/v1/bill.pdf`, one page for each bill of the party, drawn by 03c's picture of a slip at twice the dots, on another thread (`renderAsync`); the last 20 are kept. Head: the restaurant's name, address and phone of its receipt, the table, the time of the first look (a paid bill: the time its last invoice was issued, as on the printed receipt; QA P8-5); the owner's own header lines and logo are not on it. An Urdu name stands on a line of its own. The page fetches it with its token and hands it to the phone as `bill.pdf`; an address alone opens nothing. `bills[].fiscal: string[]` is new in M-4's allow-list.

### 3.13 Suggestions and highlights (slice B)

- **G-1** `companions` of an item as specified in 01a CP-1 – CP-4 (only the cloud table exists; API, snapshot field and owner form are built here).
- **G-2** The phone shows at most one at a time, after an add; not when the item is already in the cart or ordered, sold out, off, or refused once in this visit. It never covers Send.
- **G-3** Highlights: ≤ 6 items with `availability_windows`-shaped times.
- **G-4** "Shown" is a counter per day and pair, written every 10 s. "Taken", units and rupees are read from the order lines (`suggested_from` on `ItemAdded`), so removed lines drop out by themselves.
- ⚠️ **B-31, as built.** `availability` carries `special: item_id[]` (in the owner's order, in their hours, to be had now) and `most_ordered: size group or item id | null`; the units are counted once a minute, the tag goes at once when the dish cannot be had. The view carries `after_meal: 'served' | 'over' | null` (PR-6; with `show_status` off never `served`) in place of `again`; the menu's `settings` carry `repeat_category_ids` and `after_meal_item_id`. A dish of the day stands in its own place too. The owner sets all of it on Restaurant → Table QR; what was archived meanwhile leaves the document with his next save.
- ⚠️ **B-30, as built.** The owner's form of a dish holds up to 4 companions in order, each with "how many for one of it" (1 – 20); the menu read of the cloud returns `companions: [{ item_id, quantity }]`, names and "archived" come from the same menu (01a CP-3 named them in the answer). A new companion must be sold by the piece, not archived and not the dish itself; one that is stored stays when it is archived and is left out of the snapshot. The phone offers the first that the table has neither chosen, nor ordered, nor refused in this visit and that can be had now; the quantity follows the added quantity (a weight counts as one). It stands under the menu, over the tabs, with the price of all of it; the cart and its Send never show it. A dish with a required option opens its page. What a suggestion added brings no other. Only pairs the owner has made are counted (hub 0058). `GET /g/v1/menu` `items[].with`, `rounds[].lines[].item_id`.

### 3.14 Templates, item time, video (D-35 – D-37)

- **P-1** Two templates of one page: `bands` (A, default) and `plain` (C). Same data, routes, rules and texts; only layout and styles differ. A second template may not add or hide information. Band colours come from a fixed set of eight pairs, each ≥ 4.5 : 1, given out by category order.
- **P-1a As built** ⚠️ B-13: a dish with a photo is a band across the page; one without is a small card, two in a row (150 dishes as whole bands would be a page nobody scrolls). A category starts at its own colour and its cards go on from there, as in the approved pictures. The sizes of one dish are one card. A dish that goes from the cart keeps its place for 1.5 s, so that the list never moves up under a finger.
- **P-2 Item time** (only with `show_item_time`): `wait_ms` of the item's station (the figure staff tiles use, 03a) + `prep_buffer_ms` + `cook_time_ms` + the carry and padding the engine adds to a promise; a deal takes its slowest part. Nothing is planned or reserved. Waits are read once per station at most every 30 s, only while a guest phone is connected. Rounded up to 5 min above 10. A paused station or no open day → no time. An estimate for one dish; the popup uses the quote's `promise_ms` (§3.4), the status the order's own promise.
- **P-3** `items[].serves: { min, max } | null` (1 – 20) is a new owner field; empty = not shown. A variant is an item of its own (`variant_group_id`), so each size has its own. The group's card shows the smallest `min` to the largest `max`.
- **P-4 Video.** The first highlight on the menu plays by itself: muted, looped, only while visible, never with "reduce motion" or data saver. Everywhere else a tap: the dish page, and the waiting screen, which offers the video of the longest-cooking dish of the visit that has one. Without a video the photo stands there; without a photo, the name on its band.

### 3.15 Prices and selling (D-38 – D-40)

- **PR-1 Quiet price.** Browsing screens (menu, dish page, cart lines, suggestions) show the price as a bare number, 16 – 17 px, no larger than the time beside it, contrast ≥ 4.5 : 1. **Every control that adds an item shows its price**: +, an `order` shortcut ("4 roti 80"), a suggestion, and "Add to our order" (with the chosen size and paid options). One notice, on the menu and the dish page, built from the settings: "Prices in {currency}"; + "tax is extra" when `tax_enabled` and not `prices_include_tax`; + "service charge n%" when it is on. The currency's name and sign come from the tenant, not from the text (D-3). The menu bar shows the item count, not a sum.
- **PR-2 One clear total.** The popup shows this order's total with the currency sign, in the largest figure on it; with `confirm_popup` false the cart does (§3.4). The bill page is always in full.
- **PR-3 After sending** the status screen shows no amount. While `show_bill` is on, "Bill" is always there as a word and opens the bill with one tap (M-4); off → "Call the order taker". A removed line still says so (R11-8).
- **PR-4 Most ordered today:** among the categories in `best_seller_category_ids` (owner; empty = no tag; O-2), the item with the most live units (sent − removed) in this branch in the open business day. Sizes of a group count together; a deal, its parts and option items do not count. At least 10; a tie → no tag; not available → no tag. Counted by one statement over `order_lines` once a minute, only while a guest phone is connected.
- **PR-5 Size.** A group's card shows "from" and its cheapest available size; + opens the size choice, where "for n people" stands before the price and nothing is preselected. "N each when n share" = that size's price ÷ `serves.max`, rounded up to the currency's whole unit, only when `serves.max` > 1, with "before tax" / "before tax and service" as in PR-1's notice.
- **PR-6 After the meal.** Shown when at least one line is Served by a tap and every other live line is Served, From the counter, or inferred as served, and nothing is pending. "Everything is on the table" only when every live line is Served by a tap; else only "Enjoy your food". Then at most 2 repeats: items of this visit in `repeat_category_ids`, not weighed, in the quantity last sent, with their price; and `after_meal_item_id` when it is available. An item that needs a size, a weight or a required option opens its dish page instead of going straight to the cart. "Ask for the bill" is a full button there; it opens the bill page, where the payment mode is chosen (B-3); with `show_bill` off it asks for the mode alone.
- **PR-7 Never:** invented counts or scarcity, countdown pressure, a preselected paid extra, a hidden charge, wording that shames a "no".

## 4. Contracts

### 4.1 Consumes

`buildSubmit`, `expandParts`, `submitBuildCtx`, `soldOutDetails` (02b); `openSeatingForSubmit`, `seatingOf`, `requireLock`, `assignedOrderTaker` (02a); `reserveStock`, `planOrder` (03a); `computeBill`, `billView`, invoices (05); `alerts.raise` (01d); `writer.run`, `onCommit`, `publisherFor` (00); the config snapshot (01a).

### 4.2 Exposes

`visitOfSeating(db, seating_id)`, `guestPresence(table_ids[]) → Map<table_id, { phones, choosing, visit_state }>` for `table-map`; `GUEST_ACTOR_ID`, `UNCLAIMED_HOLDER`, `isRealStaffId(id)`, `guestLineStatus`.

### 4.3 Changes to other specs (each is a version bump of that spec, R26)

| Row | Spec | Change |
|---|---|---|
| X-1 | Foundation | `actor_id` / `device_id` may be the reserved `guest`; the guest listener serves ordering as well as the status page; §6.2 codes of §9; folders `apps/hub/src/guest/`, `apps/client/guest/` |
| X-2 | 00 HPA | M97 – M100 become the **guest listener**: config `guest: { enabled, address, port, wifi? }`; HPA's `nat_router_ipv4` is deferred, so the guest network must be routed, not hidden behind one address in place of `public_status` (never built, so no migration); the route list of §6; the limits of §7.1; CSP gains `img-src 'self'`, `media-src 'self'`; `/t/*` stays reserved on this port |
| X-3 | 01a | snapshot key `table_qr` (§5.3); `items[].media`, `items[].serves` (cloud columns `serves_min`, `serves_max` on the item, both or neither, 1 – 20, min ≤ max); CP-1 – CP-4 built; media upload |
| X-4 | 01d | kinds `guest_order`, `guest_call` (§6.5) |
| X-5 | 02a | `openSeatingForGuest`; `ClaimTable`; `TableHolderChanged.reason` + `claimed`; `TABLE_NOT_FREE.details.guest`; `claimIfUnclaimed` (H-3) in the eight commands; `OpenTable.guest_visit`; `table-map.guest.pending`; `table_team` for an unclaimed holder (H-4); `table-map` tiles gain `guest`; `RequestBill`'s fold also from B-3 |
| X-6 | 02b | `SubmitOrder.open_table.guest_visit` (V-4); the core of `SubmitOrder` becomes `submitRound(ctx, input, seat)` used by both callers, with no change of behaviour for staff; `OrderPlaced.guest?: { visit_id, member_id }`; `ItemAdded.wanted_g?`, `.suggested_from?`, `.guest_units?`; "QR" on rounds |
| X-7a | 03a | `slip_warning` receiver of an unclaimed seating (H-4) |
| X-7 | 03b, 03c | "QR" mark and "ABOUT 1 KG" on screens and tickets; a note as a picture; the table card page; `Handover` claims (H-3) |
| X-8 | 04 | reason code `wrong_qr_order`; audit words for the new events; actor "Guest (Ali)" |
| X-9 | 05 | `billView` reader without a staff session (allow-list M-4); desk rows show the mode asked for; a reader of a bill's frozen pricing for the quote (M-2); `claimIfUnclaimed` in `billAccess` (H-3); the desk's "is sending" and "just now" lines (S-1a); a receipt whose first order is a guest's names the seating's holder, and nobody when unclaimed |
| X-10a | 07 | slice A: the owner's day shows one line, QR rounds and rupees (K-16). As built (B-11): the day document's `sums.qr?` = `{ rounds, sales_minor }`, only on a day with a round from a phone; rupees by Food cost's rule (charged, after discounts, without tax); a line under Sales → Order type. **The cloud is deployed before a hub that writes it** (as 07 FB-O1) |
| X-10 | 07 | owner reports show `guest` as "QR"; the day document gains `qr: { rounds, sales_minor, suggestions[] }`. As built (B-35): `suggestions?: [{ from_item_id, item_id, shown, units, sales_minor }]`, at most 200, best sellers first, in the reads of the labels (no new statement); units and rupees by Food cost's rules, so what was taken off does not count; the five best stand under the QR line on Sales. **The cloud before the hub**, as X-10a |

## 5. Data model

### 5.1 Hub migration `NNNN_table_qr.sql`

```sql
CREATE TABLE table_qr_codes (            -- projection of TableQrCodeSet
  table_id TEXT PRIMARY KEY,
  code     TEXT NOT NULL UNIQUE,         -- 12 Crockford base-32 characters (60 bits)
  set_at   INTEGER NOT NULL
);
CREATE TABLE qr_visits (                 -- state, not a projection
  visit_id       TEXT PRIMARY KEY,       -- ULID
  table_id       TEXT NOT NULL,          -- CHOOSING: the table; SEATED: the seating's primary table
  seating_id     TEXT,                   -- NULL while CHOOSING
  party_no       INTEGER,                -- NULL while CHOOSING
  state          TEXT NOT NULL CHECK (state IN ('CHOOSING','SEATED','ENDED')),
  end_reason     TEXT,
  party_size     INTEGER CHECK (party_size BETWEEN 1 AND 50),
  bill_mode_id   TEXT,                   -- B-3: the payment mode the guests chose last
  created_at     INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL,
  ended_at       INTEGER
);
CREATE UNIQUE INDEX qr_visits_seating ON qr_visits (seating_id) WHERE state = 'SEATED';   -- V-2; visitOfSeating
CREATE UNIQUE INDEX qr_visits_table ON qr_visits (table_id) WHERE state = 'CHOOSING';     -- V-2; join
CREATE TABLE qr_parties (                -- V-8a, V-6; a seating without a row is party 1
  seating_id     TEXT PRIMARY KEY,
  party_no       INTEGER NOT NULL
);
CREATE TABLE qr_party_joins (            -- V-6: after a join of tables the old parties also read the joined party's bills
  seating_id      TEXT NOT NULL,
  party_no        INTEGER NOT NULL,
  into_seating_id TEXT NOT NULL,
  into_party_no   INTEGER NOT NULL,
  PRIMARY KEY (seating_id, party_no)
);
CREATE TABLE qr_bills (                  -- which parties a bill belongs to (V-8b)
  bill_id         TEXT NOT NULL,
  seating_id      TEXT NOT NULL,
  party_no        INTEGER NOT NULL,
  first_closed_at INTEGER,               -- V-1 row 3
  last_closed_at  INTEGER,               -- readable until + 2 h
  PRIMARY KEY (seating_id, party_no, bill_id)
);
CREATE INDEX qr_bills_bill ON qr_bills (bill_id);
CREATE TABLE qr_pauses (                 -- V-12
  table_id TEXT PRIMARY KEY, by_staff_id TEXT NOT NULL, paused_at INTEGER NOT NULL
);
CREATE TABLE qr_members (
  member_id  TEXT PRIMARY KEY,
  visit_id   TEXT NOT NULL REFERENCES qr_visits (visit_id),
  token_hash BLOB NOT NULL UNIQUE,       -- SHA-256 of 32 random bytes; every request
  name       TEXT,                       -- NULL 30 days after the visit ended
  n          INTEGER NOT NULL,           -- join order: "Guest n"
  joined_at  INTEGER NOT NULL,
  left_at    INTEGER,                    -- V-1b: left a CHOOSING visit
  removed_at INTEGER
);
CREATE INDEX qr_members_visit ON qr_members (visit_id);
CREATE TABLE qr_carts (
  visit_id   TEXT PRIMARY KEY REFERENCES qr_visits (visit_id),
  cart_json  TEXT NOT NULL,              -- validated by Zod on load
  updated_at INTEGER NOT NULL
);
CREATE TABLE qr_suggestion_shown (       -- slice B
  business_date TEXT NOT NULL, from_item_id TEXT NOT NULL, item_id TEXT NOT NULL, shown INTEGER NOT NULL,
  PRIMARY KEY (business_date, from_item_id, item_id)
);
ALTER TABLE orders ADD COLUMN guest_member_id TEXT;       -- OrderPlaced.guest; name on rounds and tiles
ALTER TABLE order_lines ADD COLUMN wanted_g INTEGER;
ALTER TABLE order_lines ADD COLUMN suggested_from TEXT;
ALTER TABLE order_lines ADD COLUMN guest_units_json TEXT;  -- [{ member_id, units }]
```

The four new columns are filled by the `orders` projection; its checkpoint is not reset, as no old event carries the fields. Visits, members and carts are in the nightly backup, and they need not survive a restore: a guest scans again. `ENDED` visits older than 30 days are deleted with their carts and members, once a day with the other clean-ups; a member whose order is kept stays without a name, and so does the row of its visit, which names nobody (B-9).

### 5.2 Events

| Event (stream) | Payload |
|---|---|
| `TableQrCodeSet` v1 (`table`) | `{ table_id, code, by_staff_id }` |
| `GuestBillAsked` v1 (`table`) | `{ table_id, seating_id, visit_id, mode_id }` |
| `GuestOrdersPaused` v1 (`table`) | `{ table_id, paused, by_staff_id }`, for the audit log (V-12) |
| `OrderPlaced` + | `guest?: { visit_id, member_id }`; the name is not in the event |
| `ItemAdded` + | `wanted_g?`, `suggested_from?`, `guest_units?: [{ member_id, units }]` |
| `TableHolderChanged` + | reason `claimed`, `from_staff_id: 'unclaimed'` |

Calls and notices are 01d alerts and need no event of their own.

### 5.3 Snapshot key `table_qr` (optional; absent = off)

```json
{
  "enabled": true, "template": "bands", "after_meal_item_id": null, "best_seller_category_ids": [], "repeat_category_ids": [], "confirm_popup": true, "show_item_time": false, "show_promise": false,
  "choosing_timeout_min": 15, "show_status": true, "show_bill": true, "default_serve": "sync",
  "shortcuts": [
    { "shortcut_id": "01J…", "kind": "call",  "name_en": "Water", "name_ur": "پانی", "icon": "water" },
    { "shortcut_id": "01J…", "kind": "order", "name_en": "4 roti", "name_ur": "۴ روٹی", "icon": "bread", "item_id": "01H…", "quantity": 4 }
  ],
  "note_chips": [ { "chip_id": "01J…", "en": "Less spicy", "ur": "کم مرچ", "allergy": false } ],
  "highlights": [ { "item_id": "01H…", "windows": [] } ]
}
```

⚠️ B-15, as built: one document per branch (`table_qr_settings`, cloud 0043), `GET` / `PUT /v1/admin/branches/:branch_id/table-qr` with `expected_version` (`CONFIG_STALE`); a new branch's page starts from four calls and four notes, seen before they are saved. `items[].serves` is sent only where it is said.

Limits: 8 shortcuts, 12 chips, 6 highlights. Defaults of a new branch: `enabled` false, both times false, the rest true. A shortcut, highlight, after-meal item or category that is archived is left out by the snapshot builder.

### 5.4 Media

Cloud table `menu_media (tenant_id, media_id, item_id, kind 'photo' | 'video', content_type, sha256, bytes, data BYTEA, created_at)`, at most one of each kind per item. The browser shrinks a photo to ≤ 1 280 px WebP before upload. Limits: photo 400 KB, video 8 MB (1.5 MB for one that is a highlight: only those play by themselves), 300 MB per tenant, over → `413 PAYLOAD_TOO_LARGE`. The server checks the size and the file signature (WebP, JPEG, PNG, MP4); the owner's browser checks that the video plays and is ≤ 15 s. The snapshot carries `items[].media: [{ kind, sha256, content_type, bytes }]`; the hub fetches each file once into `<data_dir>/media/<sha256>`, checks the hash, and deletes files no config names after 7 days. Until a file is there the menu leaves it out.

⚠️ B-32, as built (videos): cloud 0045, `menu_media.kind = 'video'` beside the photo, `GET` / `PUT` (the MP4 file itself is the body, `video/mp4`) / `DELETE /v1/admin/menu-videos/:target_id`. **The cloud, not the owner's browser, looks at the file:** a whole MP4, H.264 (what an iPhone writes by itself, HEVC, stays black on many Android phones), ≤ 15 s, ≤ 8 MB; else `400 VALIDATION_FAILED { field: 'video', reason: not_mp4 | codec | too_long }`, and the form says what to do. No limit of 1.5 MB on saving: a bigger one of a dish of the day is kept and plays by a tap; only one up to 1.5 MB moves by itself. The hub keeps videos on the disk, never in memory, and answers byte ranges (206 / 416). `GET /g/v1/menu` `videos: [{ target_id, sha256, small }]`, the longest-cooking dish first; the waiting page offers the first of them that is awaited. A video that a phone cannot play leaves the photo there.

⚠️ B-17, as built (photos; a video comes with slice B): cloud 0044 `menu_media (tenant_id, target_id, kind, sha256, content_type, data, updated_at)`, `target_id` = a dish or a deal. `PUT` / `DELETE` / `GET /v1/admin/menu-photos/:target_id` (whole tenant, as the menu; the same photo again writes nothing) in place of the two `media` routes of §6.6. The owner's browser makes it ≤ 1 280 px and ≤ 400 KB (WebP, JPEG where the browser writes none). The snapshot names the files in `table_qr.media[]: { target_id, kind, sha256, content_type, bytes }`, read in the same statement. The hub looks every minute, fetches what it lacks from `GET /v1/sync/media/:sha256` into `<data_dir>/media/files/<sha256>` (whole or not at all; the cloud away: asked again at the next look), and holds the photos in memory.

⚠️ B-13: where the owner has none for a dish, one put on the hub by hand counts, `<data_dir>/media/items/<item_id or deal_id>.webp` (or jpg, png), at most 400 KB each. The hub looks at the folder every minute, checks size and signature, holds the photos in memory and serves them by their hash, as above.

## 6. Endpoints, commands, events

### 6.1 The guest listener

`http://<guest.address>:<guest.port>`; `guest.address` is the hub's private IPv4, checked at boot against its own addresses (else the listener does not start). JSON, F §6.1 envelope. `Authorization: Bearer <token>` on all but routes 1 – 4. No cookie. Bodies ≤ 4 KB.

| # | Route | Does |
|---|---|---|
| 1 | `GET /q/:code`, `GET /q` | the page (static build of `apps/client/guest`); with a code it joins, without one it never does (V-3) |
| 2 | `GET /g/assets/*` | its files, immutable names |
| 3 | `POST /g/v1/join { code, token?, new_token?, name?, party_size?, together?, asked? }` | V-1, V-1a, V-1b → `{ token, member_id, view }` or `{ ask: { visit_id, name, items } }` |
| 4 | `GET /g/v1/media/:sha256` | file, `Cache-Control: immutable`, byte ranges (iOS needs them for video) |
| 5 | `GET /g/v1/menu` | the menu, `ETag` = config hash + business date (B-4: what is sold out comes by the stream only); gzip |
| 6 | `GET /g/v1/stream` | server-sent events (§6.2) |
| 7 | `GET /g/v1/me`; `PATCH /g/v1/me { name?, party_size? }` | V-3 → `{ view }` or `{ ended: true, bill_until }`; V-10 |
| 7a | `POST /g/v1/here` | V-9b; answers 204 |
| 8 | `POST /g/v1/cart { op_id, op }` | §3.3 → `{ cart: { version, lines } }`; the page drops an answer older than its view (B-5) |
| 9 | `POST /g/v1/quote { drop_refused?, for?, serve? }` | §3.4 (1) → `{ quote_hash, lines, totals: [{ total_minor, modes }], choosing, promise_ms }`: the cart's lines with `blocked` and `left`, which also marks a line that asks for more than there is (C-5, B-6) |
| 10 | `POST /g/v1/send { send_id, quote_hash, serve }` | §3.4 (2) → `{ state: 'pending', send_id, by, remaining_ms }`, or for a repeat `{ state: 'sent', order_id }`, `{ state: 'undone' }`, `{ state: 'not_sent', reason }` (B-6) |
| 11 | `POST /g/v1/undo { send_id }` | → `{ undone, state }`; `state` = `sent` when it already went, `not_sent` or `unknown` when nothing did (B-6). The visit's limit does not count it |
| 12 | `POST /g/v1/call { shortcut_id }` | B-1 → `{ first_at, repeated }` |
| 13 | `POST /g/v1/ask-bill { mode_id }` | B-3 → `{ first_at, repeated }`; an inactive or unknown mode → `VALIDATION_FAILED` |
| 14 | `GET /g/v1/bill` | M-4 |
| 15 | `GET /g/v1/bill.pdf` (B) | §3.12 |
| 16 | `POST /g/v1/suggestion-shown { from_item_id, item_id }` (B) | G-4 |

**Order of checks on every route:** host → ingress limit → `guest.enabled` and provisioned → token → member not removed → member's limit → `table_qr.enabled` (off refuses `join` of a phone that is not at the table yet, `cart`, `quote` and `send`; a `SEATED` visit keeps `call`, `ask-bill`, status and bill, R12-2) → visit state → handler.

**Allowed by state** (the "shown" table of §3.2):

| | open | being cleaned | with the order taker, removed, paused | paid | ended |
|---|---|---|---|---|---|
| menu, stream | ✓ | ✓ | ✓ | ✓ | stream says ended |
| cart, name | ✓ | ✓ | paused: no cart; else ✓ | name | — |
| quote, send | ✓ | `table_dirty` | `ask_staff` / `paused` | `bill_paid` | `ended` |
| call | ✓ | ✓ | ✓ | ✓ | — |
| ask-bill | the party has an order | — | paused: as open; else the party has an open bill | — | — |
| bill, pdf | the party's | — | the party's | ✓ | 2 h |

A forbidden one → `409 QR_NOT_ALLOWED { reason }`.

### 6.2 Stream

Events: `view` (the whole visit view, at once on connect and after each change, at most 5 a second per visit, the last always sent), `availability` (`{ version, menu, day_open, unavailable: [{ item_id, why }], times?: { item_id: minutes }, best_item_id: string | null }`, the whole of it at once on connect, then at most one a second to all phones), `ping` every 20 s, `replaced` before the hub closes a phone's oldest stream (§7.1: the page then waits until somebody looks at it, B-5). The view:

```json
{
  "version": 41, "state": "SEATED", "shown": "open", "tables": ["T7"], "party_size": 4,
  "me": { "member_id": "01J…", "name": "Sara" },
  "members": [{ "member_id": "01J…", "name": "Ali", "here": true }],
  "cart": { "lines": [{ "line_id": "01J…", "item_id": "01H…", "name": "Naan", "quantity": 6, "price_minor": 24000, "options": [], "note": null,
                         "added_by": "Sara", "last_change": { "by": "Ali", "what": "quantity" }, "blocked": null }] },
  "pending": null,  // or { "send_id", "by", "remaining_ms", "lines": [{ "name", "quantity", "wanted_g" }] }
  "rounds": [{ "order_id": "01J…", "by": "Ali", "source": "qr", "placed_at": 1798475640000, "promise_ms": null,
               "lines": [{ "name": "Chicken karahi", "quantity": 1, "status": "cooking" }] }],
  "again": [{ "item_id": "01H…", "name": "Naan", "options": [], "quantity": 4, "price_minor": 16000 }],
  "calls": [{ "shortcut_id": "01J…", "at": 1798475640000, "done": false }], "bill_asked": { "mode_id": "card", "at": 1798475640000 }, "notice": null, "settings": { "show_status": true }
}
```

`notice` (B-6) = `{ kind: 'not_sent', reason, items, at }` until the next Send, or after a restart until the cart is used; the answer for an ended visit carries it too. `reason`: `off`, `day_closed`, `ended`, `table_dirty`, `ask_staff`, `paused`, `bill_paid`, `items` (with their names in `items`), `price_changed`, `restart`, `failed` (the hub could not write; the lines are back). A round of another party of the seating is not in `rounds` (V-8).

`calls` (B-8): the shortcuts that wait, and for ten minutes those that are done. `bill_asked`: while the bill is asked for (02a `bill_requested_at`), with the mode when a guest chose one.

`availability.menu` is the menu's present `ETag`: a page that holds another one loads the menu again (B-4). Rebuilt from: the visit and cart in memory; rounds in 2 statements by `seating_id` and the sources of §3.6 in 1; live stages from engine state; the rounds part is cached between order events, so a cart tap reads nothing. `again` = what this visit ordered (items and deals with their options), newest first, without what is unavailable (R6-1). The trigger is `addAfterCommit` with a `table`, `order` or `bill` event of a seating that has a visit, plus cart and member changes.

### 6.3 `submitGuestRound` (internal, no route)

In one `writer.run`:
1. `processed_commands` has `send_id` → return the stored result.
2. Load the visit. Ended, not "open" by §3.2's table, QR off or no open day → `not_sent { reason }`, nothing appended.
3. Seating: `SEATED` → the visit's seating. `CHOOSING` → the table is FREE by step 2: `openSeatingForGuest` (`TableOpened`, H-1; no lock).
4. `submitRound` with `actor_id: 'guest'`, the frozen lines, `guest: { visit_id, member_id }`. A `DomainError` → the transaction rolls back → `not_sent { reason, lines }`.
5. A line's price (of a weighed one: per kilo) is another one, or the total of a payment mode has gone up (a charge or a tax switched on) → roll back → `not_sent { price_changed }` (B-6). A lower total goes. ⚠️ Changed by 20 v0.4 (TP-1): the price compared is the dine-in one.
   An error after the commit is no `not_sent`: the row of `processed_commands` decides.
6. Append; `processed_commands`; the stored cart without the frozen lines, in the same transaction (T-7, B-6); visit → `SEATED`; the frozen lines are dropped, the rest of the cart stays; the alert `guest_order` raised.
7. After commit: push the view; drop the pending send.

`not_sent` puts the lines back, unlocks the cart, sets `notice`, and for a sold-out item, a paid bill or V-10a raises `guest_call { reason: 'not_sent' }` with the lines (V-10a: the lines stay in the ended visit or are dropped).

### 6.4 Staff commands and queries (main listener)

| Command | Permission | Script |
|---|---|---|
| `ClaimTable { table_id, seating_id }` | `take-order` | seating as shown, else `TABLE_SEATING_CHANGED`; holder is `unclaimed`, else `409 TABLE_ALREADY_CLAIMED { staff_id }`; the caller may claim (H-2); → `TableHolderChanged` |
| `CloseGuestCall { alert_id }` | `take-order` | the alert is an open `guest_call`, else `ALERT_NOT_FOUND`; closes it `done`; again → `{ done: false }` |
| `RemoveGuestPhone { visit_id, member_id }` | `take-order` | sets `removed_at`, ends its stream; a pending send of the visit stays |
| `PauseGuestOrders { table_id, paused }` | `take-order` | the table exists; sets or deletes its `qr_pauses` row; already so → no event; → `GuestOrdersPaused` |
| `SetTableQrCode { table_id }` | `manage-devices` | new code → `TableQrCodeSet`; the old card answers `QR_CODE_INVALID` at once; phones already in stay |
| `EnsureTableQrCodes { table_ids }` | `manage-devices` | makes the missing codes; the cards page calls it when its query shows tables without one |

⚠️ B-15 `GET /admin/queries/table-cards` (`manage-devices`): `door: { enabled } | null`, `wifi: { ssid, password, qr } | null`, `floors[].tables[]: { table_id, name, card: { url, qr } | null }`; `qr` = the modules as one path. The page `/admin/table-cards/` prints them, four A6 cards on an A4 sheet, all, one floor or one.

Queries: `GET /queries/table-guests?table_id=` (B-9, in place of `guest-visit`): `choosing` for V-4's question, `party { visit_id, items, phones: [{ member_id, name, here }] }` of the visit at the table, seated or not, and `paused`; `table-map` gains `guest?: { last_round_at, last_round_items, items, name }` for a seating with a guest's round on the open bill (+1 statement for the whole map, none with QR off; B-6: phones that choose send no event, so the map would show them late; the question of V-4 reads them, with `sending`); `seating-orders` and `order-view` rounds gain `guest_name?`; for the cards, `table-cards` (B-15, above). ⚠️ B-14 (QA P4-3): `table-guests` also gives `calls: [{ alert_id, reason, word, dishes, raised_at }]`, every open `guest_call` of the table, for whoever opens its sheet, alerted or not.

### 6.5 Alert kinds

| Kind | Raised | To | Closes |
|---|---|---|---|
| `guest_order` | a guest round; an allergy chip goes into `details.reason` | `table_team`, `depth: owner` (H-4 covers unclaimed) | `after_ms` 600 000; dedupe key `guest_order:<order_id>` |
| `guest_call` `{ reason: 'shortcut' \| 'bill' \| 'dirty' \| 'not_sent', shortcut_id?, mode_id? }` | B-1, B-3, B-4, §6.3 | `table_team`; no seating → the assigned order taker when present, else `permission: take-order` narrowed by the kind's `excludesStaff` to those who may claim there (it acts only when `values.reach` is `'floor'`, set on this raise alone, so the managers' step is never trimmed); nobody reached → `managers`, as `CallWaiter` does | `after_ms` 900 000; closed `done` by `CloseGuestCall`, `obsolete` by Paid (`bill` only), Clean or B-1 (B-3a); dedupe key `guest:<visit_id>:<reason>:<shortcut_id>`, for `not_sent` with the `send_id` in its place; an order of the visit that goes, or a newer `not_sent`, closes the older card `obsolete` (B-6) |

Card and lock texts name the table and the call, never the guest's name (lock-safe, 01d §3.12).

⚠️ B-16 (QA P4-5): both kinds carry `for_card` (01d v1.3.46 QR-1): whoever gets the row in another person's place reads the word, the dishes and the allergy too. A phone that is removed from a table is not in the activity log (P4-16): it is not an order and no money, and it can scan again. The number an order taker chose is not kept when a guest's order opened the table first (P4-6).

### 6.6 Cloud (owner)

| Route | Does |
|---|---|
| `GET` / `PUT /v1/admin/branches/:id/table-qr` | the whole §5.3 document, `If-Match` version → `CONFIG_STALE`; references that the stored document does not have are checked → `CONFIG_REFERENCE_INVALID`; one it has and that was archived since stops no save (QA P6-12, the lead 30 Dec) |
| `POST /v1/admin/menu/items/:id/media` (`Idempotency-Key`) | §5.4, replaces the same kind |
| `DELETE /v1/admin/menu/items/:id/media/:media_id` | — |
| item `POST` / `PATCH` `companions` | 01a CP-2 (slice B) |
| item `POST` / `PATCH` `serves` | P-3; `VALIDATION_FAILED` outside its range |
| `GET /v1/sync/media/:sha256` | branch key; only files of its tenant, else 404 |

## 7. Cross-cutting

### 7.1 Limits of the guest listener (in place of M97 – M99's numbers)

| Limit | Value | Why |
|---|---|---|
| Open sockets | 2 400 in all, 16 per address | the restaurant has 350 seats: up to 400 phones × (1 stream + up to 5 loading) (B-36) |
| Streams | 2 per member, oldest closed | reload on a phone |
| Requests | per address 60 burst, 30 / s; over → `429 RATE_LIMITED`, the socket stays | the first load of a menu with photos |
| Cart, quote, send, call | per member 20 burst, 5 / s; per visit 60 burst, 15 / s | fast tapping passes, a script does not, nor many false phones |
| `join` with a right code | new members: per table 20 burst, 10 / min; per address 5 burst, 5 / min | every join is a disk write on the one writer; the answer "Are you together?" makes nobody and gives the table's join back, so a party of 20 gets in (B-4) |
| `join` with a wrong code | per address 10 burst, 6 / min | guessing 60 bits |
| `headersTimeout`, `requestTimeout` | 10 s, not for the stream | slow clients |

### 7.2 Staff first

The guest listener shares the process with the cashier. So: menu and media answers come from memory or the file system, never from a query per phone; one view build serves all phones of a visit; the cart is written once a second for all visits in one transaction; PDF rendering is one at a time, and its drawer is loaded when the guest door opens (never without a door), so that the first bill does not wait (B-36). Measured by T-20a before any page is built, and by T-20 at the end. A worker thread is only a partial way out: it can take files, menu and streams, never cart, quote or send, which need the engine state and the writer.

### 7.3 Day close

Nothing runs before the close: it can be refused (open bills), and guests must not feel that. After `BusinessDayClosed` commits, `CHOOSING` visits end, and a pending send finds no open day in §6.3 step 2 and comes back "Not sent". An open cart never blocks the close (R12-6).

### 7.4 Privacy and logs

Logs carry visit, member and order ids, never a name, note or token. The token is never in a URL. Names are kept 30 days. Traffic on the guest Wi-Fi is plain HTTP; the accepted leak is a cart, a first name and the bill of a table, never staff or card data (HPA OD-4). A card's code stays the same until the owner changes it, so a photo of a card lets someone **on the guest Wi-Fi** join that table's open visit and read its bill; he shows up there as a guest. Accepted (D-21); the owner is told, and "new code" is the remedy (K-15). The page is opened by the hub's **private IPv4**, not by a public name: Chrome 154 warns before plain HTTP on public names, not on private addresses.

### 7.5 Runbook additions to HPA §7.13

Guest Wi-Fi has internet, with a speed cap per phone (a phone on a Wi-Fi without internet may move to mobile data and lose the page). The guest network is routed: each phone reaches the hub with its own address. The hub's address is fixed; a replacement hub takes the same address, or all cards must be printed again. Isolation is tested before `guest.enabled` is set.

## 8. Client contract

### 8.1 Guest page (`apps/client/guest`, its own Vite entry)

- The popup says "only the **staff** can remove an item" (D-16). Budget: first load ≤ 200 KB gzip without photos (⚠️ B-13, measured: 125 KB in English, 245 KB in Urdu, of which 101 KB are the Nastaliq letters; the words stand there before the letters come). The page served for a card (`/q/:code`) carries the table's name and one photo for the first screen, and says at once when the card is dead; who guesses codes gets neither. No service worker (plain HTTP). Photos lazy, 2 columns; video as P-4, muted, `playsinline`.
- Token in `localStorage` (`qr:token`, the last visit; the tokens of paid visits of K-4 are kept beside it once the bill is built, B-4); private mode falls back to memory.
- The stream is read with `fetch` (EventSource cannot send the header). Lost → "Reconnecting…", retry 1, 2, 4, then every 5 s, and at once on `visibilitychange`. While lost, Send is off and the cart is read-only.
- English and Urdu (RTL, Nastaliq as in the staff app), Latin digits; the choice is per phone.
- Tabs: Menu · Cart · Our table (status, bill, calls). The table's name is on every screen (D-22). Where a picture and this spec differ, the spec wins.
- Errors by code; an unknown one: "Something went wrong. Call the order taker."

### 8.2 Staff

Tile: "QR order · 7 items · 8:14" for ten minutes, "Nobody's table · I'll take it". Needs you: `guest_call`, `guest_order`, unclaimed tables. Table sheet: QR rounds with the name; under More, and on the seat sheet of a free table, "Phones at this table" (B-9): who is there, Remove, "Stop phone orders at T7" / "Allow again"; only where `table_qr` is on. "Wrong QR order" is offered as a reason there only. A free tile says "2 phones choosing" (C-6). **As built (B-11):** what the guests of a table asked for stands at the top of its sheet, taken or free, each with Done; the banner, the inbox and a phone's floor lead there, so none of them has a second button. Kitchen and Pass: "QR" beside the table; "ABOUT 1 KG". Hub admin: Table cards (A6, 4 on A4).

## 9. Error codes

| Code | Status | Details |
|---|---|---|
| `QR_CODE_INVALID` | 404 | — |
| `GUEST_TOKEN_INVALID` | 401 | — |
| `QR_NOT_ALLOWED` | 409 | `{ reason: 'off' \| 'table_dirty' \| 'bill_paid' \| 'ended' \| 'day_closed' \| 'cart_locked' \| 'empty' \| 'phones_full' \| 'scan_again' \| 'paused' \| 'ask_staff' }` |
| `QR_LINE_GONE` | 409 | `{ line_id }` |
| `QR_QUOTE_CHANGED` | 409 | `{ quote }` |
| `QR_ITEMS_REFUSED` | 409 | `{ lines: [{ line_id, why, left? }] }`: `why` is the menu's `off`, `out_of_hours`, `sold_out`, or `gone`; `left` = how many there still are (B-6) |
| `QR_CART_FULL` | 422 | `{ max_lines, max_quantity, max_units }` |
| `TABLE_ALREADY_CLAIMED` | 409 | `{ table_id, staff_id, name }` |

## 10. Tests

| # | Test | Covers |
|---|---|---|
| T-1 | V-1's rows, V-1a (yes, no, a pending send), V-1b (own lines only, C-3, a dead token), the same phone twice; V-9b with a fake clock: page closed N, page open but untouched 2 N, a touch in between, a pending send, a visit with an order | R1-1, R1-4 – R1-6, R3-5, K-2, K-9 |
| T-2 | Each row of the "shown" table; pay, reopen in both modes, all items removed, a second bill paid while the first is reopened, Clean, a new party: no phone sees or sends onto another party's bill, a paid phone still reads its own after Clean and after scanning another table | F-03, R10-1, R10-2, V-8a, V-8b, K-3, K-4, K-7, K-8 |
| T-3 | Move, join (both directions, with an older closed bill on each side), split, each with a `CHOOSING` visit on the other table and a pending send; staff open with same, other, no answer; 1 kg + 1 kg stays two lines | V-4 – V-7, V-10a, K-1, K-5, K-10, K-11 |
| T-3b | **Property test**: the checks of `docs/reviews/02q_visit_model.py`, run against the real folds with random staff and guest actions, on every CI run | §3.2 |
| T-3a | A crash between commit and boot at each fold, and a forced error before and after the commit: the staff command answers success, its events are published, `reconcileVisits` repairs each row of its list, the next scan works | V-9a |
| T-4 | Six members, 100 operations in random order with repeats: one cart, equal on all, counts right | R3-3 |
| T-5 | Two sends at once; ten taps; the same `send_id` after a lost answer: one order | R4-3, S-1 |
| T-6 | §3.4's result table, each row, with a fake clock; phones gone when the timer ends | R4-4, F-01 |
| T-7 | Restart before the save, after the save, and right after the commit of a pending send: never lost, never twice | R4-7 |
| T-8 | Guest and staff open one FREE table in both orders: one seating, no lost draft | R11-3 |
| T-9 | Property: random menus, tax by mode, inclusive / exclusive, service charge (also removed by the manager), a config change after the first order, rounding, deals, options, one share of a split already paid: bill after − before = quote ± one step | M-2 |
| T-10 | Unclaimed: the order cooks, alerts reach the floor, else managers, also for food ready and running late; two claims: one wins; each command H-3 names claims, the others work for an `own_tables` caller and leave the table nobody's; a cashier who prints and takes payment never becomes the holder | H-1 – H-4 |
| T-11 | `guestLineStatus` for tap, inferred, estimated, zone, printer-only, held, removed | R5-1 |
| T-12 | M-4: a bill with every field set gives only allow-listed keys (fails on a new key) | F-17 |
| T-13 | Calls: ten taps one alert; again after 6 min rings; again after Done rings; Water then Clean two; before seating; Done reaches the phone | R8 |
| T-14 | Ask-bill: queue, mode change, no payment, no orders | R9-3 |
| T-15 | Day close with carts and a pending send closes and sends nothing; a **refused** close changes nothing for guests | R12-6 |
| T-16 | The state table of §6.1, each cell; QR off mid-visit; removed phone | R10-1, R12-2 |
| T-17 | The main listener has no new route without the guest guard; the guest listener has exactly §6.1's | R13-1 |
| T-18 | The staff `SubmitOrder` suite passes unchanged after X-6 | §2 |
| T-19 | E2E: two phones, a tablet and a kitchen screen, English and Urdu, scan to Paid; Wi-Fi cut during Send | stories' "done when" |
| T-20a | On the pilot PC right after build batch 4, by a script, no page: T-20's load without the video | R13-5, §7.2 |
| T-24 | Limits: each row of §7.1; the 51st phone; 200 / 201 units, before and after `expandParts`, also as deals; 41 lines; 81 characters | §7.1, V-1, C-2, C-3 |
| T-25 | Names: empty, too long, control characters, a second Ali (V-10); a new table code refuses the old card at once and keeps phones already in (R12-4); "Clean T7" once per visit (B-4); a removed phone may scan again; a paused table: every row of V-12, a rescan, a pending send, move, merge, split, Clean | V-10, V-11, V-12, B-4, R12-4 |
| T-26 | 30 days: visits and carts deleted, names blank, orders still readable; `wrong_qr_order` and the audit words in both languages | §5.1, §7.4, X-8 |
| T-27 | Desk: "is sending" appears and goes; a card payment meets a changed due | S-1a |
| T-20 | On the pilot PC: 200 phones, 5 cart taps a second in all, 20 sends a minute, one of them the largest cart of C-3, 60 scans with a first menu load within a minute, a quote after each cart change, all views, 60 of them loading a 1.5 MB video within a minute: p95 of staff `SubmitOrder` and of `CloseSplit` each at most 1.2 × or 30 ms more than without them, whichever allows more, and no staff command fails; 20 minutes without the phones, 20 with them (B-36; `docs/runbooks/qr-load.md`). Then a second run on a new hub, the largest cart only at the start, in the middle and at the end, everything else the same: shown beside it, the verdict stays with the first (B-37) | R13-4, R13-5 |
| T-23 | PR-1: every add control has a price; the notice for all 8 mixes of tax on, inclusive, service charge; PR-2: popup total equals the quote, and the same with the popup off; PR-3: no amount in `rounds[]` or on the status screen; PR-4: 9 live units → no tag, 10 → tag, a removal takes it away, bread outside the list never wins, sold out → gone, equal after a restart; PR-5: cheapest size on the card, nothing preselected; PR-6: tap, zone, printer-only and estimated lines, each alone and mixed | R2-10 – R2-12, R5-9, R5-10 |
| T-22 | P-1: both templates show every field of a full menu, both languages, 360 – 430 px, no clipped text; P-2: a busy station raises the time, a paused one removes it; no guest phone → no work | R2-3, R2-6, R2-8, R2-9 |
| T-21 | On the real router: guest Wi-Fi reaches only the guest port; 10 phones on one point | R13-1 |

Acceptance: QR-1 → T-1, T-2, T-19; QR-2 → T-19, T-22, T-23; QR-3 → T-3, T-4; QR-4 → T-5 – T-9; QR-5 → T-11, T-23; QR-6 → T-19; QR-7 → unit tests of G-2 and G-4, T-19; QR-8 → T-13; QR-9 → T-9, T-12, T-14; QR-10 → T-2, T-16; QR-11 → T-8, T-10; QR-12 → T-15, T-16; QR-13 → T-17, T-20, T-20a, T-21, T-24. Also: QR-1 → T-25; QR-9 → T-27; QR-11, QR-12 → T-25, T-26.

## 11. Build order

**Slice A**
1. Spec bumps X-1 – X-9, X-7a (docs).
2. Domain: reserved ids, `guestLineStatus`, error codes; events and fixtures (§5.2).
3. X-6: `submitRound` extracted; T-18 green before anything else.
4. X-5: `openSeatingForGuest`, unclaimed holder, `ClaimTable`; T-8, T-10.
5. Migration; `guest/visits.ts`, `guest/visit-folds.ts` (§3.2); T-3b first, then T-1 – T-3a.
6. `guest/cart.ts`; T-4.
7. `guest/quote.ts`, `guest/pending.ts`, `guest/submit.ts`; T-5 – T-7, T-9, T-15.
8. The listener, limits, stream, menu; T-16, T-17, T-24, T-25.
9. Calls, ask-bill, bill, desk lines, X-8, the 30-day clean-up; T-12 – T-14, T-26, T-27; then T-20a.
10. Cloud: settings, `serves`, photos, hub media fetch; owner screens.
11. Guest page, both templates, prices, item time; T-22, T-23 (slice A rows).
12. Staff screens, kitchen marks, note pictures, table cards.
13. T-19; T-20 and T-21 on the pilot hardware; then the owner's trial on one floor.

**Slice B:** companions, highlights, counters, PR-4, PR-6; video; PDF; per-name sums; X-10.

## 12. Done, questions, deferred

### 12.1 Definition of Done

Every rule of the stories has a passing test; CI green; T-20 and T-21 on file from the pilot site; both languages checked by the owner; with QR off the golden day gives the same texts and the same events as today.

### 12.2 Open questions

None for the owner: O-4 → yes (D-49); O-3 → yes, V-12 (D-45); O-1 → scan again (D-42, V-8a); O-2 → the restaurant's owner picks the categories in the owner panel, §6.6 (D-43, PR-4). For the build: The guest page's private address changes when the hub's does: confirm the fixed address at the pilot site.

### 12.3 Deferred until needed

Files, menu and streams in a worker thread (T-20a is near its limit); `nat_router_ipv4` (a site whose router hides the phones); media in object storage (> 20 tenants, or the database backup grows past its window); HTTPS on the LAN (README R16); a manager's local off-switch for QR without internet; time-, rush- or stock-based suggestions; Urdu dish names.

### 12.4 Hostile run 3: where each finding is answered

| Finding | Where | | Finding | Where |
|---|---|---|---|---|
| H-1 | V-1, V-8, V-8b, V-9a, T-2 | | H-12 | T-24 – T-26, plan |
| H-2 | C-3, T-20, T-24 | | H-13 | §6.1 |
| H-3 | V-9a, T-3a | | H-14 | S-1a, T-27 |
| H-4 | V-1, §7.1, T-24 | | H-15 | H-3, X-7, X-9, T-10 |
| H-5 | V-1, T-2 | | H-16 | V-9b |
| H-6 | V-4, T-3 | | H-17 | §3.4 (1), P-2 |
| H-7 | V-8a | | H-18 | §3.4 table |
| H-8 | C-2, T-3 | | H-19 | H-5 |
| H-9 | V-11, V-12 (D-45) | | H-20 | X-9 |
| H-10 | §7.2, T-20, T-20a | | H-21 | §8.1, pictures; C's missing screens: plan task 17 |
| H-11 | plan | | H-22 | plan |

Cuts taken: folding of waiting visits, adding up carts, `nat_router_ipv4`, live counters for PR-4. Kept: the "shown" counter (D-18).

### 12.5 Hostile run 4: where each finding is answered

| Finding | Where | | Finding | Where |
|---|---|---|---|---|
| K-1 | V-6, V-8b | | K-9 | V-1 row 2 |
| K-2 | V-1a (O-4), V-1b | | K-10 | V-6 |
| K-3 | V-9a, `qr_bills` | | K-11 | gone: "being cleaned" is not stored |
| K-4 | V-3 | | K-12 | V-12, `qr_pauses` |
| K-5 | V-4, V-10a, §3.4 | | K-13 | C-3, T-24 |
| K-6 | H-3 | | K-14 | gone: both visits end at a join |
| K-7 | "shown" table | | K-15 | §7.4 |
| K-8 | "shown" table | | K-16 | X-10a |

The model covers scan, "together", add, send, undo, open, staff order, pay, reopen, clean, move, join, leave, idle, pause and restart. It does not cover split, a removed phone, items removed, or real timing; T-2, T-3 and T-3b do. §12.4 names v0.7's answers; where §3.2 says otherwise, §3.2 holds.

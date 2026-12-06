> **30 Nov record — DELTA.md / GAPS.md / CHANGES.md win where they differ.**

# 02a-DINE · Brief — Phase 1b (Chrome QA folded in) and Phase 2 (the work)

## Phase 1b — what the Chrome QA run added (30 Nov 2026, 47 findings: 5 blocker · 17 major · 18 minor · 7 nit)

**Coverage.** Landscape only (viewport 1704×958 at 90 % zoom). Portrait, rotation, the phone and kiosk sizes, pay at the table and split were **not run**. They stay as gaps in TAPS. Rerun portrait with an un-maximised window at 67 % zoom, or use the Playwright `tablet-portrait` project.

**Confirmed on a device** (Phase 1 pain-point # → QA id):
- e1 No zone → D37
- e2 floor filter resets → D17
- e4 tiny text → D29
- e6 legend → D43
- e8 Needs you: no empty state, no "seated, nothing ordered" → D22, D23
- e9 ghost seats → D2
- e11 Force move title → D32
- e12 Ask for bill reason → QA log
- e14 More pushes orders → QA log
- e15 button order changes → D19
- e17 red toast after my own action → D26
- e18 New order → D13
- e19 Open orders → D12
- e20 no table name, no Back → D7
- e23 serve asked twice → D21
- e24 flat pickers → D24
- f25 no pay at the table → D6
- f27 a new round un-asks the bill → D14
- f31 no quantity entry → D31

**Cleared:** e21. Leaving through a tab **keeps** the cart ("Your unsent order is back"). The real cart loss is D3 (below).

**New from the QA:**

| QA id | What | Likely cause (to check before building) | What the design must do |
|---|---|---|---|
| D1 BLOCKER | Kitchen shows the **previous party's** ticket under a reused table number | The scenario paid tables whose food was never cooked or served. Their orders stay live in the engine and print / show by table code ("T13"), so a new party at T13 looks like the owner of the old karahi. Real life: a party that pays and leaves before every line is served. **Hypothesis**: confirm in 03b (ticket label) and 02a `CleanTable` (allowed with unserved lines). | The tile and Clean warn "2 dishes not served yet". The kitchen ticket names the party, not only the table ("T13 · seated 8:05 · 6 guests"). → GAPS (03b label, 02a Clean guard). |
| D3 BLOCKER | A manager gives T13 to Owais while Bilal's cart is open → Send greys, **the cart is gone** | 02a §8 promises "Ali now has this table. Keep as draft". The draft isn't kept. | The holder-changed banner keeps the cart as a held draft. "Send it to Owais" / "Keep it" on the card. |
| D4 BLOCKER | Cancel table offered on **someone else's** table; "Remove 2" live, no approval | Not-started lines are removable without approval (04). The client shows Cancel table on a seating Bilal doesn't hold. The hub guard wasn't tried. | Cancel table only on my table (or with the manager grant). Destructive styling and confirm. Recheck the hub-side holder rule (02a v1.1.10 `requireLockHolder` covers CLOSED only). |
| D5 BLOCKER | Offline: tapping T1+T3 opens **T10's old drawer** with a live Mark clean; the queued clean is dropped on reconnect | Stale sheet / map cache offline. | Offline, the sheet shows "as of 9:02 PM". Destructive actions are off. A queued action is pinned to the seating it was made on, and a dropped one is shown, never silent. |
| D8 | Kitchen Done → **nothing** reaches either tablet; no served control found | No Pass device in the kit (`ready_to_serve` comes from the Pass). Mark served sits behind a hidden line tap (D38). | "Food ready" on the tile and in Needs you. A visible **Serve** button per round. Ask the owner how the pilot runs the pass (Q4). |
| D9 | "Running late" ACTION popups 1 s after Send, 14–18 in the inbox, covering buttons, no ✕ | The slip warning fires from a kitchen jammed by the stale lines (D1). Popups use the alert layer over the primary action. | Late lives **on the tile / round**, not as blocking popups. Cards never over the primary action (inherited S-14). |
| D10 | Paid / free tables show "3 min late"; "Check bill printed" on 7 tables; states wrong | Same stale orders. `check_printed_at` from seeded prints. | A free table never carries a late chip. Late belongs to the seating. |
| D11 | Takeaway + Parking tabs and the Takeaway pay panel on the waiter tablet | The kit's tablet device profile lists those screens. 05a lets the owner pick screens per device. | **Owner rule (30 Nov): the order-taker tablet is Dine in only.** Product default: the "Order taker tablet" profile = Dine in (+ pay at the table inside it). New order / Open orders on Dine in become dine-in things. |
| D15 | T12 tablet Rs 1,560 vs desk Rs 3,086; whole line struck for a void of 1 of 2; T11 no part-paid | The tablet table view still subtracts a pending void (05 DB-41 changed the rule on the desk branch only). | The table sheet uses the bill's numbers (`GET /queries/bill?seating_id=`): "Void waiting" on that unit, the price kept, "Part paid Rs 603 · Rs 1,177 left". |
| D16 | Layout shifts → wrong taps (banner disappears, tabs move ±120 px between screens, buttons jump 36 px) | Banners in the flow above the menu; tab bar differs per screen. | Fixed slots: banners never push the menu while a cart is open (they sit in a reserved row); the tab bar is identical on every screen. |
| D18 | Idle sign-out ~15 min (order-taker role `session_idle_ttl_ms` 900 000) and **reload signs out** | Role setting; session not kept on reload. | Lock (name tile + PIN) instead of sign-out on the order taker's own tablet, longer during the open day. → Phase 3 idea; owner setting. |
| D20 | Merged tables drawn as two identical tiles; T4+T5 twice in Needs you | The map lists every table of a seating. Needs you is per tile. | One merged tile (spans both), Needs you per seating. |
| D21 | Naan timed for 12:42 vs karahi 1:56; serve asked twice; defaults differ per table | 03a has no "after group X" relation. Two serve controls. | One plain serve question. Hot-bread waves → Phase 3 (03a). |
| D25 | Ask for bill allowed again on an asked table; inline confirm crushed; check bill auto-printed on T13 | 02a `RequestBill` returns `requested: false` (no event); the client still asks. | "Bill asked 6 min · Print again" instead of Ask again. |
| D27 | Sent dialog blocks; its times differ from the cart (1:53 vs 1:56) | Dialog shows the result's promise, cart showed the preview. | Toast with the hub's stored promise. Cart preview labelled "about". |
| D30 | Urdu: dish / category / floor names English; stepper mirrored "+ 1 −"; "Rs2,400" | Owner data English; stepper not isolated. | Steppers always LTR (− 1 +). `Rs` + nbsp. Menu names are owner data. |
| D33 | Offline dialog on dine-in says "Token after sending" | Takeaway string reused. | Dine-in string "F4's order waits here and goes when the hub is back". |
| D34, D35, D40, D41, D42, D44–D47 | Discount % base, kiosk wording on a phone, late card without a table, full roster on a waiter tablet, PIN needs a Sign in tap, "1 orders", opens on Breakfast at dinner, chip overflow, Held page wording | Small. | Each listed in CHANGES at Phase 4. The menu opens on the category of the hour. |

**Data caveat.** D1, D9 and D10 are made much louder by the `rush` scenario: paid tables with food never cooked. They are still real risks: a party that pays and leaves early, or a cook who never taps Done. Phase 4's hostile review keeps them.

**Taps measured (landscape, from the floor):** J1 25 · J2 12 · J3 not possible on the tablet · J4 shift 3 + ask 3 + pay impossible · J5 impossible · J6a 5 · J6b 8 before the first item. My code count for J1 (21) left out the category taps (+4).

## Phase 2 — the real dine-in jobs (Arif Chatkhara, dinner rush)

People: **order taker (OT)** with a tablet, covering ~8 tables, often also serving; **waiter / helper (W)**; **floor manager (FM)** per floor; **cashier (C)**; **kitchen / pass (K)**.

| # | Job (how it really happens) | Who | How often at rush | What they need in that moment | Today (code + QA) | Risk if wrong |
|---|---|---|---|---|---|---|
| 1 | **Family of 9 arrives, two tables pushed together** | OT (FM helps) | several / night | Pick 2–3 free tables on the same floor → seat as one party with a guest count, one tap each, before any order | Seat one table first (ghost), then More → Join; flat cross-floor list (D36, D24) | Wrong pairing, a ghost table, the bill on one half only |
| 2 | **Guests arrive in parts** ("4 abhi, 5 aur aa rahe hain") | OT | common | Seat 4 now with "+5 coming", keep the joined table held, start drinks | No guest count, no "hold a table" | The 2nd table given to another party |
| 3 | **"Pehle drinks le aao"** | OT | very common | Drinks go now; food sent now but fired to land later, or a second send | Serve switch Together / As ready; drinks often "Later" with the food (QA J1) | Drinks arrive with the food, an angry table |
| 4 | **Karahi + naan in waves** (naan hot, after the karahi lands; "aur 4 naan" mid-meal) | OT, tandoor | every karahi table | One order, the naan timed behind the karahi; a 1-tap "4 more naan" on a running table | No relation between groups (D21); 4 naan = 4+ taps (D31) | Cold naan, or naan 70 min early |
| 5 | **"Aur 4 naan" / "2 more Pepsi"** in the middle of the meal | OT (anyone passing) | many per table | From the floor in ≤ 3 taps, without opening the whole menu; doesn't kick the table out of the bill queue | Tile → Add items → category → ×4 → Send → Done = 9–12 (QA J2); a bill-asked table drops off the desk (D14) | Slow; the bill queue forgets the table |
| 6 | **A dish sent back** ("karahi thandi hai", "namak zyada") | OT → kitchen | a few / night | Fix / Remake in 2 taps on the round; comp later if needed | Exists but hidden behind a line tap (D38) | Shouting across the floor instead |
| 7 | **Kid's plain order** ("bachay ke liye daal, mirch nahi") | OT | common | A quick note chip on the line ("no chilli", "less oil", "kid") | Note sheet exists; not tested | Spicy food to a child |
| 8 | **Tables on different floors**, stairs between the kitchen and Family Hall / Rooftop | OT, W | always | Know when food is ready **before** walking down; who is bringing it | No ready signal on the tablet (D8) | Food dies on the pass; extra trips up and down the stairs |
| 9 | **One OT covering 8 tables** | OT | always | One glance: which table needs me now and why (waiting to order, food in 4 min, ready, bill asked 6 min, late) | Needs you misses most of it; tiles show minutes open only | The OT forgets a table, and it waits 25 min to order |
| 10 | **Waiter serving someone else's table** | W | constant | Pick up the ready food for "T7", mark it served from their own phone / tablet, and the owner sees who served it | Mark served exists; no ready signal; nobody sees who served | Food served to the wrong table, double serving |
| 11 | **A table that wants to leave fast** ("jaldi hai") | OT | several / night | Tell the kitchen "hurry" + bill right after the food, pay at the table | Boost exists (takeaway wording); no pay at the table (D6) | They walk to the counter, and the counter queue grows |
| 12 | **Bill asked by waving** | OT / W | every table | One tap "Bill" on the tile, the check bill ready (printed / on the tablet), the table at the top of the cashier's queue with its time | Ask works (3 taps); asking again prints again (D25); adding a chai un-asks (D14) | Waiting for the bill is the #1 complaint |
| 13 | **Split between friends** ("3 log alag alag") | OT at the table / C | weekend nights | Equal / by items at the table, each person cash or card, the change right there | Desk only (D6); split not on the tablet | 10 minutes at the counter, wrong change |
| 14 | **Shift ends: the manager gives an OT's tables to another** | FM | daily | Move all of Bilal's tables to Owais in one go; Bilal's unsent cart goes with them; both tablets say so | One table at a time ("Force move"); the cart is lost (D3) | Lost orders, unowned tables |
| 15 | **A table that ordered by QR** | guest → OT | (if in the pilot) | The tile shows "QR order sent · 3 items" with who joined; the OT confirms / adds; can't remove after sending | Not specced | The OT orders the same karahi twice |
| 16 | **A table sitting 30 min with nothing ordered** | OT / FM | a few / night | The floor flags it at a threshold (e.g. 5 min), names the OT, escalates to the FM | Not flagged (D22) | A lost customer, a bad review |
| 17 | **Clean-up between turns at rush** | W | every turn | "To clean" list by floor, 1 tap Clean, the table free on the map; warn if food is still in the kitchen for it | Mark clean works; no warning (D1); offline stale drawer (D5) | The next party gets the last party's food (D1) |
| 18 | **Approvals while working** (void, comp, discount) | OT → FM phone | several / night | Ask and keep working; the answer comes back on the round | Works (QA: keeps Bilal working) | — keep |
| 19 | **Paying at the table** (cash / card / wallet) | OT (if allowed) | every table | The right total for the method, change, receipt, the card machine with them | Not on the tablet (D6); the OT needs their own shift (DG-6) | Walking to the desk, the wrong total said |
| 20 | **Rush lull / idle** | OT | many | Not signed out; a quick unlock | Signed out after ~15 min and on reload (D18) | A PIN after every lull; mis-sign-ins |

## Owner questions (max 5) — the design can't infer these

1. **Payment at the table**: in the Lake City pilot, does the **order taker** take money at the table, or does the cashier walk over, or does the guest go to the counter? If the OT takes money: cash too, or card / wallet only (cash stays with the cashier)?
2. **Bills on paper**: every bill prints in the pilot. From where: one printer per floor, or a **portable Bluetooth printer per order taker**? How many order takers on a Saturday night?
3. **Table QR ordering**: in the 28 Feb pilot, or later?
4. **"Food ready" at Lake City**: is there a pass / expo person who taps Ready, or does each station's Done mean ready? How should waiters hear it for the pilot: Android app on their own phone, the order taker's tablet only, or the pager watch (01e, not built yet)?
5. **Card machines**: how many at Lake City, and do they walk to the tables?

## Owner answers (30 Nov 2026, 01:00 PKT)

| # | Question | Answer | What it decides |
|---|---|---|---|
| A1 | Payment at the table | The guest hands cash or card to the order taker **at the table**; the order taker takes it to the cashier, who records it. | Pilot default = **collect and carry**: the order taker never records money; the cashier's shift takes it (no order-taker shift, DG-6 stays simple). The tablet tells the desk what is coming. Real pay-at-table (05 D-17) stays a **setting** for other restaurants. |
| A2 | Printing | Today one counter printer. Wanted: a **small Bluetooth printer per order taker**, printing from the tablet. | Device-level printer route on the tablet (05b Capacitor plugin + 03c). Fallback: the counter / floor printer. A setting per device. |
| A3 | Table QR ordering | Wants it in the pilot; asked how big it is. | Size below (idea 13). |
| A4 | Food ready | Don't build it Arif-only: make it **dynamic**. Normally the pass / food picker presses Ready. | Settings: ready source = pass Ready (default) or station Done; alert channel per restaurant (tablet / staff app / pager). The whole design stays generic; Arif Chatkhara is sample data and theme only. |
| A5 | Card machines | 2 for now. | Cards are taken to the counter machines (with A1). The tablet only says "card coming". |

## Phase 3 — features (ranked)

Taps are counted from the floor in **portrait one-handed**, against the QA's landscape counts (J1 25, J2 12, J3 not possible, J4 / J5 impossible, J6b 8). Effort: S < ½ day · M 1–3 days · L ≥ 1 week (design + spec + build + tests, our pace). **UI** = client only. **Spec** = names the spec that changes.

| Rank | Feature | Who it helps | Faster / better | UI or backend (spec) | Effort | When |
|---|---|---|---|---|---|---|
| 1 | **Order-taker tablet = Dine in only.** Default device profile "Order taker tablet" with Dine in alone; New order on Dine in = "Seat a table"; Open orders = this floor's open tables and their rounds; no token / plate words anywhere | OT | Removes 5 leak paths (D11–D13, D33), no wrong-tab taps (D16b) | Profile default (05a), client | S | **Pilot** |
| 2 | **Seat → order in one flow, no ghost tables.** Tap a free tile → guests chips (2 · 4 · 6 · 8 · 10 · more) → menu. The table becomes "Seated · 6" only on the first Send, or after an explicit "Seat now" (drinks later). Leave with nothing sent = the table stays free | OT, FM | J1 seat part 2 taps; no ghost seats (D2); guest count on every screen | 02a: `SubmitOrder` may open the seating (`open_table: { table_id, party_size }`), atomic, with the lock; or `OpenTable` + auto-release after N min with no items (smaller). **02a + 02b** | M | **Pilot** |
| 3 | **Floor heat view.** Each tile: state word + **one number that matters** (Waiting 12 min to order · Food 8:27 · Ready 2 · Late 6 min · Bill 6 min · Clean, food still in kitchen). Late tiles pulse. "Needs you" = one sorted list with real rules (waiting-to-order threshold, ready, late, bill age, clean, QR order waiting), per seating (merged once), with an empty state. Density toggle (24+ tiles on one screen). Floor chips incl. **All**, kept across the drawer | OT, FM, C | Finding the table that needs you: from scanning 14 tiles to the top row (≈ 5–10 s → 1 s); fixes D10, D17, D20, D22, D23, D37 | `MapTile` gains `next_promise_ms`, `ready_count`, `late_min` (floor-wide, not only my slips), `unserved_count`. **02a §6.17 + 02b read + 03a** (no event change) | M | **Pilot** |
| 4 | **"Food together at 8:27 PM" promise everywhere.** In the cart before Send (exists), in the Sent toast, on the round, on the tile; one clock (the hub's stored promise, "about" before Send) | OT, guest | Answers "kitna time?" at the table with 0 taps; fixes D27 mismatch | Data from #3; UI | S | **Pilot** |
| 5 | **Ready → Serve loop.** Pass Ready → tile "Ready · Karahi + 6 naan", Needs you row on the OT's and the floor's waiters' devices, sound; one **Serve** button on the tile / round / staff app; the round shows "Served by Owais 8:29" | OT, W, K | J3: waiter 1 tap (was not possible); no walking down the stairs to check | `MapTile.ready_count` (#3) from 03b `ReadyToServe`; served-by from `MarkServed` actor on `seating-orders`. Ready source + channel = settings (A4). **03b, 01d settings, 02b read** | M | **Pilot** |
| 6 | **Quick add from the floor ("aur 4 naan").** A ＋ on every seated tile / round opens a strip of this table's items + the hour's top items with ×1 ×2 ×4 chips and Send. "Same again" repeats a round | OT, W | J2: 12 → **4** (＋ · Naan ×4 · Pepsi ×2 · Send) | UI on `SubmitOrder`; top items by hour (`top-items` gains `order_type=dine_in`, hour) **02b** | S | **Pilot** |
| 7 | **One-hand portrait ordering.** Bottom tab bar + bottom Send; search "4n" / "8 naan" works on dine-in; ×2–×8 chips and a stepper on cart lines; Half / Full on the tile; menu opens on the hour's category; companion hint "Half karahi usually: 4 naan" → one tap | OT | J1: 25 → **≈ 12** (tile · 6 guests · Full on tile · Naan ×6 (2) · Raita ×2 (2) · Drinks ×6 (2) · Send · + 2 category taps) | UI (TK patterns); companions = 02b-TK G-5 (**01c**) | M | **Pilot** (companions if 01c lands) |
| 8 | **Drinks now, food later / naan in waves — manual for the pilot.** One plain question per cart: "Drinks first?" (drinks go now, food times itself); per line "Bring after karahi" → the naan is **held** and the tile / round shows "Naan waiting · send"; one tap "Naan bhejo" (or auto when the karahi is Ready at the pass) | OT, tandoor, guest | Hot naan; no 70-min-early naan (D21); one serve question, never two | Manual hold = 03a held lines + `ReleaseItems` (exists for slips) — **03a check needed** that a line can be sent held. Auto "naan fires when karahi is ~3 min from ready" = 03a `serve_after { group, lead_ms }` | M (manual) · L (auto) | **Pilot manual** · auto later |
| 9 | **Bill in one tap, and the bill stays asked.** Tile / drawer "Bill" → no confirm, 5 s Undo; prints on the OT's Bluetooth printer (else the floor / counter printer); an extra chai after the ask **keeps** the table in the cash queue (prints an updated bill); asking twice = "Print again" | OT, C, guest | 3 → **1** tap; fixes D14, D25 | 02a §3.1 (`bill_requested_at` not cleared by a later round while BILL_REQUESTED, the round marked "after the bill") **02a + 05 queue** | S | **Pilot** |
| 10 | **Collect and carry (A1).** At the table: "Guest is paying" → Cash (amount the guest gave: chips Exact / 5,000 / 10,000) or Card or Split plan (equal / by items, who pays how). The desk row turns "T7 · Bilal bringing Rs 10,000 cash · 2 min" with the method and tendered pre-filled; the cashier taps Paid; the tablet shows "Take back Rs 3,376 change to T7" (from the hub) | OT, C, guest | J4: ask 1 + collect 2 on the tablet + desk 2 (was impossible / walk-and-explain); J5: split planned at the table, desk = 3 person cards with methods pre-picked | New bill note `PaymentComing { bill_ref, method, tendered_minor?, split_plan? }` (no money recorded; cleared by Paid or after N min); desk reads it on `open-bills`. Setting `dine_in_payment: 'collect_and_carry' \| 'pay_at_table'`. **05 + 02a** | M | **Pilot** |
| 11 | **Bluetooth printer per order taker (A2).** Pair once in the person / device menu; check bill (and an optional "kitchen copy") prints from the tablet; printer offline → falls back to the floor printer with a toast | OT | No walk to the counter for the paper bill (≈ 40–60 s per table) | **05b** Capacitor ESC/POS-over-Bluetooth plugin; **03c** route kind `device` (the hub builds the doc, the tablet prints it, the job is still logged); one model tested on the pilot hardware | M–L | **Pilot** (hardware spike first) |
| 12 | **Party changes done right.** Multi-select free tiles on the same floor → "Seat together · 9 guests" before any order; "+5 coming" holds the 2nd table; Move / Join pickers grouped by floor with seats and a capacity warning; a merged party is **one** tile; cross-floor join refused | OT, FM | J6b: 8 → **4** (tile · tile · Seat together · guests); fixes D20, D24, D36 | Client sequence on `OpenTable` + `MergeTables`, or atomic `OpenTable { table_ids[] }` (**02a**); hold = a seating with party_size and no order (fits #2) | S–M | **Pilot** |
| 13 | **Table QR ordering (A3).** Guest scans the table QR on the restaurant Wi-Fi → menu (prices, times), cart, Send → straight to the kitchen into that table's seating, can't be removed after sending; the tile shows "QR order · 3 items · 8:12"; the OT sees it in Needs you and can add on top; the bill is the same bill | guest, OT | Rush relief: the OT only confirms / upsells | **New spec 02q** (guest web app, signed per-table QR token rotated per seating, rate limit, guest actor on `SubmitOrder`, menu subset, abuse rules). Reuses the 02b-TK R5 pattern (public LAN route, HMAC link, guest-network exemption — specced; I didn't find it built on `main`). Touches 00 HPA, 02a (QR seats a free table?), 02b, 05 (same bill), 01d (alert to the OT) | **L — ≈ 3–4 weeks** total (spec + hostile review ≈ 4–5 days; hub ≈ 1 week; guest app ≈ 1 week; floor integration + Urdu ≈ 3 days; QA on the real Wi-Fi ≈ 3 days) | **Owner call** — fits before 28 Feb only if started in early January and after the pilot blockers (PRA adapter, desk QA blockers). Smallest pilot slice: QR on an **already-seated** table only, guest adds to it, kill switch per branch |
| 14 | **Shift end: give all my tables at once.** FM picks Bilal → "Give his 7 tables to Owais" (one confirm, on the FM's own phone); Bilal's tablet: unsent carts are **held and shown** ("2 unsent orders: send them or give them") — never lost (D3) | FM, OT | 7 × 5 taps → **3**; no lost carts | Bulk `ForceMoveTable` (loop or batch, **02a**); the cart stays device-local (held draft) — UI | S–M | **Pilot** |
| 15 | **Waiting-to-order alarm.** A seated table with no order: tile "Waiting 6 min" amber at 5, red at 10 (settings), in Needs you; at 15 → the FM's phone | OT, FM | Kills "30 min, nothing ordered" (D22) | Client rule from `opened_at` (S); escalation = a 01d kind (M) | S / M | **Pilot** (flag) · escalation later |
| 16 | **Clean safely.** "To clean" grouped by floor; Clean warns "2 dishes for this party not served — cancel them / they were taken"; offline: the drawer is "as of", Clean queued for **that** seating only, a dropped one shown | W | Stops the next party getting the last party's karahi (D1, D5) | Clean guard / warning reads unserved lines (**02a §3.13** + 03b ticket label names the party) | S–M | **Pilot** |
| 17 | **Stay signed in on my tablet.** On the OT's listed tablet during an open day: idle = **Lock** (tap your name, PIN), not sign out; reload keeps the session | OT | A PIN + tap after every lull (D18, D42: PIN of 4 digits submits itself) | **01b** role idle + **00 HPA** session on reload; listed-device rule (05a) | S–M | **Pilot** |
| 18 | **Fixed slots, no layout shift.** The drawer's action grid in the same positions for every owner (an unavailable one is shown with its reason, never moved); banners in a reserved row that never pushes the menu; tab bar identical everywhere | OT | Wrong taps and wrong dishes (D16, D19) | UI | S | **Pilot** |
| 19 | **Sent = toast, stay on the table.** "T13 · sent · food 8:27 PM" for 4 s; the drawer stays open on the table | OT | −1 tap and −1 screen per send | UI | S | **Pilot** |
| 20 | **Send back, notes, comps in 2 taps** on the round line (visible, not hidden behind a tap); note chips: No chilli · Less oil · Kid · Extra hot · Pack it | OT | 3–4 → 2 taps; kid's plain order safe | UI (`ReturnToKitchen`, `CompLine`, note) | S | **Pilot** |
| 21 | **Floor manager phone.** My floor only: late tables, waiting-to-order, bills waiting, approvals, "give tables" | FM | Floor control without walking the floor | UI on #3 + 01d | S–M | **Pilot** |
| 22 | **Turn time + "frees around 9:40".** On the kiosk / FM view: per table the stage (ordered / eating / bill) and a predicted free time from today's average turn for that party size | FM, host | Seating the waiting family 5–10 min sooner | New read on seating history (`opened_at` → `TableCleaned`), **02a** | M | Later |
| 23 | **"Sell these first"** (yesterday's cooked stock) on order-taker tiles with a count | OT, owner | Waste ↓ | Stock age / leftover flag on zone stock (**02b / 03a**, new) | M | Later (owner call) |
| 24 | **Show the bill on the tablet to the guest** (turn the tablet: total, items, wallet QR) as a paperless step | OT, guest | Paper ↓ | 05 D-19 / G-18 on a tablet | S | Later (every bill prints in the pilot) |

### Settings this adds (dynamic, any restaurant — A4)

| Setting | Default | Where |
|---|---|---|
| Dine-in payment | `collect_and_carry` (Arif pilot) · or `pay_at_table` | branch, 05 |
| Food ready comes from | `pass_ready` · or `station_done` | branch, 03b |
| Ready alert reaches | order taker's tablet + staff app; pager when 01e exists | branch, 01d / 01e |
| Waiting-to-order amber / red / escalate | 5 / 10 / 15 min | branch, 02a |
| Bill printer for a tablet | its Bluetooth printer, else the floor printer | device, 03c / 05b |
| Table QR ordering | off · on (seated tables only) · on (any table) | branch, 02q |
| Idle on an order taker's own tablet | lock, not sign out | role, 01b |
| Service charge default | off (05 DB-6) | branch, 05 |

### Recommended pilot set

**Ranks 1–12, 14–21** (all S–M). Plus **11 Bluetooth printing** after a one-day hardware spike with the printer you'll buy. **8** in the manual version (auto naan waves later).

**13 QR ordering**: in the pilot only as the small slice (seated tables, kill switch), and only if it can start by the first week of January. Otherwise first thing after the pilot.

**Later:** 22, 23, 24, and the auto version of 8.

**Expected taps after (portrait, one hand):**

| Journey | Before (QA) | After |
|---|---|---|
| J1 | 25 | ≈ 12 |
| J2 | 12 | 4 |
| J3 | — | 1 |
| J4 | — | 1 + 2 on the tablet, 2 at the desk |
| J5 | — | 4 at the table + 6 at the desk |
| J6a | 5 | 4 |
| J6b | 8 | 4 |


## Owner pick (30 Nov 2026, 01:07 PKT)

- **QR table ordering: on hold.**
- **Pilot = Phase 3 ranks 1–10.** The other small items from the recommended set are **Suggestions**: designed later, not built now. That covers join before seating, bulk give-all-tables, the waiting-to-order alarm, the full clean flow, lock instead of sign-out, the fixed-slots rule, the sent toast, send-back chips and the FM phone view.
- **Kept as bug fixes** (not features): QA D3 (cart lost on a hand-over → DN-G12) and QA D1 (clean with unserved food → DN-G11). Also D4 and D5 (→ DN-G13, DN-G14).
- **Bluetooth printer (rank 11)** is in the pilot as A2 asked, after a hardware spike (DN-G9).

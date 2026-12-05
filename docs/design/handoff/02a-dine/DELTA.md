# 02a-DINE — delta vs `module-02b-tk` (3 Dec 2026)

The hand-off was written on 30 Nov against 05 v1.0.46, 02b v1.0.37 and 03a v1.2.12. This note brings it up to date with the branch it now lives on, and with the owner and lead rulings since then. Design only: no app code and no spec changed here.

## 1. Versions

| Spec | Hand-off (30 Nov) | This branch (`module-02b-tk` @ `a41c3029`) | Fix lane `lane-05/dinein-qa1` (running) | 02a-dine takes |
|---|---|---|---|---|
| 02a | v1.1.12 | v1.1.12 | v1.1.13 | ≥ v1.1.14 |
| 02b | v1.0.37 | v1.0.40 | v1.0.42 (Phase 2) | v1.0.42, or v1.0.43 if the fix lane's Phase 2 lands first (desk lane-05/qa7-screens takes v1.0.41) |
| 03a | v1.2.12 | v1.2.15 | v1.2.16 | ≥ v1.2.17 |
| 03b | v1.0.22 | v1.0.22 | v1.0.23 | ≥ v1.0.24 |
| 03c | — | v1.0.18 | v1.0.19 | ≥ v1.0.20 |
| 05 | v1.0.46 | v1.0.58 | — (desk lanes: v1.0.59 qa7-money, v1.0.60 qa7-screens) | none: DRAFT for desk lead |
| 05a | v1.0.11 | v1.0.11 | — | none: DRAFT for desk lead |
| 01d | v1.3.14 | v1.3.18 | v1.3.20 (Phase 2) | none: DRAFT for desk lead |

The fix lane had not pushed when this was written; its rows here come from the D1 lead rulings in `docs/reviews/02-dinein-qa1.md`.

## 2. Binding corrections applied (owner / lead, 3 Dec)

| # | Correction | What changed in this hand-off |
|---|---|---|
| 1 | **"Ask for bill" never prints** (R7-4). The Bill slot only asks. The taker's Bluetooth printer (DN-G9) is post-pilot. | `gen/dine.py` slot sub-label "ask · no print"; `gen/frames_dine.py` SheetBill: "Bill asked 8:58 PM · the counter has it · Nothing printed", Bill slot "asked · 6 min", a separate **Print check bill · at the counter printer** button; the Needs-you bill row no longer says "printed on your printer"; SheetCooking's Bill slot no longer says "print + counter". HostileReview row 9. CHANGES DN-14, O-3; GAPS DN-G5, DN-G9, DN-G19; TAPS J4. |
| 2 | **Collect and carry is post-pilot.** Keep its frames; the pilot Bill sheet shows the cash / card totals and "Pay at the counter". | SheetBill P/L redrawn (no "Guest is paying"); CollectCash P/L/ur, CollectCard L, CollectSplit P, ChangeBack P/L, DeskCarry K moved to the INDEX group **"Post-pilot · collect and carry"** with state `post-pilot` and a "POST-PILOT" title. The pilot floor has no "Paying" tile (F4 is now "Bill · 2 min") and Needs you / Floor now have no "At the counter" row. RotatePay now rotates the bill sheet. HostileReview row 4. CHANGES O-2, DN-15 – DN-17, §6, §8; GAPS DN-G6; TAPS J4c, J5; README; MAPPING. |
| 3 | **Held rounds exist** (02b S6b). DN-G7 reuses them. | GAPS DN-G7 rewritten (per round, what is missing). SheetNaan now draws the naan as its own "2nd order" with the "After karahi" stage and "Send naan" (= `SendHeldOrder`). CHANGES DN-8. |
| 4 | **Owner column** in GAPS. | GAPS rewritten. |
| 5 | **Every GAPS row re-checked** (DONE / CHANGED / STILL NEEDED + §). | GAPS "Status" column. |
| 6 | **QA findings mapped.** | §3 below. |
| 7 | **Build plan split into lanes.** | §6 below and `PROMPT.md`. |

Rebuilt with `python3 gen/build.py && python3 gen/docs.py`: 67 frames, strings table regenerated (keys that no frame draws any more, such as `sl.print_again` and `ny.going*` on the pilot floor, dropped out; `bl.print`, `bl.counter*`, `sl.bill_asked` added).

## 3. Dine-in QA round 1 → frame / DN-G row / lane

"fix lane" = `lane-05/dinein-qa1`. "desk lane" = the 05 QA7 lanes (`lane-05/qa7-money`, `lane-05/qa7-screens`). U-lanes are in §6.

| Finding | Sev | Goes to | Note |
|---|---|---|---|
| D1-1 multi-qty bump finishes 1 unit | BLOCKER | fix lane (03a / 03b) | Frames assume "3 of 4 done" text on the sheet when units differ; not drawn. |
| D1-2 paid table freed with food cooking | BLOCKER | fix lane → **DN-G11**, DN-G3 (`food_pending`, `unserved_count`) | CleanWarn must use the fix lane's wording + manager step (§5 C-3). |
| D1-3 held round paid → not on station screen | BLOCKER | fix lane | Needed before DN-G7 relies on Paid firing a held naan round. |
| D1-4 split back leaves a round on T7 | BLOCKER | fix lane | Split is not redrawn here (as-built dialog). |
| D1-5 late alerts on wrong tables | MAJOR | fix lane (late rules) → feeds **DN-G3** `late_min` | The tile's "Late 6 min" must use the same rule. |
| D1-6 Ask for bill prints | MAJOR | desk lane (R7-4) | Frames now: SheetBill, Bill slot (correction 1). |
| D1-7 modifiers missing on bills | MAJOR | desk lane (05) | SheetBill lines show no modifiers; add them at build (05 bill view). |
| D1-8 anyone frees another's locked table | MAJOR | fix lane → **DN-G13** hub half | Client half (holder only) is U3. |
| D1-9 weight never reaches the kitchen | MAJOR | fix lane | Not UI of this hand-off. |
| D1-10 order screen doesn't name the table | MAJOR | frame **OrderNew / OrderCart** (context slot, "Send to G5") · U2 | |
| D1-11 alerts don't name the table | MAJOR | fix lane (01d Phase 2) | Frames name the table on every Needs-you row and WaiterReady. |
| D1-12 held lines on the Pass as Cooking | MAJOR | fix lane | Prerequisite for DN-G7. |
| D1-13 Pass ready with lines waiting | MAJOR | fix lane (Pass readiness) → **DN-G4** | |
| D1-14 Ask-for-bill confirm squashed | MINOR | frame **SheetBill** (one-tap ask, no confirm) ⚠️ **approved D7** (desk lead 3 Dec; owner 5 Dec Option 1, 02a v1.1.15 DN-19c): one tap, held 5 s on the tablet with Undo, sent when the 5 s end (at once if the page hides, the sheet closes or the app navigates), nothing prints; frame redrawn with the Undo toast in U3 (GAPS DN-G20 done). · U3 | |
| D1-15 KDS "Done already?" grows under the finger | MINOR | fix lane (03b) | not UI here |
| D1-16 Tandoor banner count | MINOR | fix lane (03b) | not UI here |
| D1-17 three different times | MINOR | fix lane (03a / 03c) | Frames show one "Food together" time on tile, sheet and cart. |
| D1-18 order note not in the cart | MINOR | U2 (02b order screen client) | Not drawn; add a note row in the cart head at build. |
| D1-19 counter item "Sent to kitchen", counts late | MINOR | fix lane (D1-5) · frame **OrderNew** ("Now · from the counter" group) | |
| D1-20 no quantity cap | MINOR | fix lane (02b Phase 2) | |
| D1-21 Urdu note in monospace | MINOR | fix lane (client font) | not UI here |
| D1-22 Undo resets the cooking timer | MINOR | fix lane (03b) | not UI here |
| D1-23 no table-level Mark served | MINOR | frame **SheetReady** ("Served all 3 to G2") → **DN-G4** · U3 | |
| D1-24 off-step weight, no reason | MINOR | fix lane (D1-9) | not UI here |
| D1-25 handover card pre-tax total | MINOR | frame **GiveTable** (no running total) · U3; as-built card: fix lane | |
| D1-26 offline: sent round hidden, queued round misnumbered | MINOR | frame **SheetOffline** → **DN-G14** · U3 | |
| D1-27 broken bullet on tickets | MINOR | fix lane (03c) | not UI here |
| D1-28 service charge 79.50 vs 80 | MINOR | desk lane (05) | not UI here |
| D1-29 Start on an unfired line does nothing | MINOR | fix lane (03b) | not UI here |
| D1-30 late toast covers Add items | MINOR | shell rule: banners in the reserved row (CHANGES §2) · U1a | |
| D1-31 held lines read "Later" | MINOR | frame **SheetNaan** (stage "After karahi" on a held round) → **DN-G7** · U3 | 02b S6b-4 says "Held"; see §5 C-5. |
| D1-32 merged table = two cards | NIT | frame **Floor** (F1 + F2 one wide tile) → **DN-G15** · U1a | |
| D1-33 "T1 + T7" vs "T7 + T1" | NIT | **DN-G15** (one label order) · U1a | |
| D1-34 late alert labelled "T5" | NIT | fix lane (01d) | |
| D1-35 Check bill no feedback (counter) | NIT | desk lane · tablet: **DN-G19** toast · U3 | |
| D1-36 paise on check bills | NIT | desk lane (05) | |
| D1-37 tickets without guest count | NIT | fix lane (03c) · **DN-G2** records `party_size` | |
| D1-38 "1 x" on its own line | NIT | fix lane (03c) | |
| D1-39 batch labels "round 3 / 4 / 7 / 8" | NIT | fix lane (03b) | Frames say "1st order / 2nd order". |
| D1-40 Ask for bill stays enabled | NIT | frame **SheetBill** (Bill slot "asked · 6 min") → **DN-G5** · U3 | |
| D1-41 Call waiter "Nobody else is working" | Q | fix lane (ruling D1-41) | |
| D1-42 offline round on an open table | Q | fix lane (ruling) → **DN-G14** | Opening a new table offline stays blocked (matches DN-G2). |
| D1-43 desk opens the next bill | Q | not UI (by design) | |
| D1-44 "Give me more" vs "Later: 1" | Q | fix lane (03b) | |
| D1-45 "Coming up" repeats Now | Q | fix lane (03b) | |
| D1-46 "x" vs "×" | Q | not UI (ruling: screens use "×") | Frames already use "×". |
| D1-47 "printed by Bill asked" | Q | not UI (kit seed; R7-4) | |
| D1-48 Later counts | Q | not UI (re-check after D1-1) | |

## 4. Drafts for the desk lead (05 / 05a / 01d) — not numbered

Each is text the desk lead may take into the next 05 / 05a / 01d bump. Nothing here is a ruling.

**Draft A — 05a, order-taker tablet profile (DN-G1).**
> The device form gains a preset **"Order taker tablet"**: hardware `tablet`, access `everyone`, screens `['dine_in']`. The owner can add screens. The existing `tablet` default (`dine_in` + `manager`) stays for other tablets. A profile whose only screen is `dine_in` hides the tab bar (02b §8 shell, client only). No new command, event or migration.

**Draft B — 05, desk row after a new round on an asked bill (DN-G5).**
> With 02a keeping `bill_requested_at` when a new order lands on a BILL_REQUESTED seating, the `open-bills` row keeps its asked time and its place in the queue (DB-13). The row shows **"+ new items"** while the bill holds lines added after `bill_requested_at` (from the bill's orders, no new statement). Nothing prints on the ask or on the new round (R7-4); the cashier's Check bill prints the updated bill.

**Draft C — 01d, ready-to-serve names the table (DN-G4, D1-11).**
> `ready_to_serve` display carries the table label (and the order taker's name) so the toast, the inbox row and the waiter's phone read "G2 · 3 dishes · Bilal's table". The waiter's phone "I served G2" sends `MarkServed` for the alert's lines. (If the fix lane's 01d v1.3.20 already names the table for D1-11, only the phone action is left.)

**Draft D — 05, collect and carry (DN-G6), post-pilot.** Kept as written in GAPS DN-G6; to be drafted only when the owner brings it back.

## 5. Conflicts with a spec or a ruling (all ruled 3 Dec — see §5a)

| # | Where in the design | Conflicts with | Proposed resolution |
|---|---|---|---|
| C-1 | DN-G5 "keep the ask after a new round" | 02a §3.1 / §6.12 / test 31 (a new order clears `bill_requested_at`) | 02a-dine bump (spec-first); desk Draft B. |
| C-2 | 02a §6.12 text "RequestBill prints the check bill from `BillRequested`" (05 v1.0.8 T-2) | R7-4 (never prints) | The desk lane changes 05; 02a §6.12 needs a "Changed by" marker — in the fix lane's 02a v1.1.13 if it touches §6.12, else in ours. |
| C-3 | CleanWarn (P/L): "packed / cancel with a manager" choices, "Clean" by the order taker | D1-2: clean with food pending says "N items still in the kitchen" and **needs a manager**; D1-8: Clean anyway on another's table needs a manager | Redraw CleanWarn after the fix lane merges, with its exact wording and approval step. Not redrawn now (the fix lane's text isn't pushed). |
| C-4 | Tile states: a paid table with food still coming | D1-2: "Paid · food coming" state, not NEEDS_CLEANING | No frame shows a paid-but-cooking table; add a tile state "Paid · food coming" in U1b once the fix lane names it. |
| C-5 | SheetNaan / OrderNaanAfter stage word "After karahi" | 02b S6b-4: a held round reads **"Held"** with **"Send to kitchen"**; D1-31 wants "Held" on the tablet | Keep "Send naan" as the button for a naan-only held round; the stage chip should read "Held · after karahi" so it matches S6b-4. Decide in the 02b §8 bump. |
| C-6 | DN-G7 "one Send for karahi + naan" | S6b-1: a held round needs an open bill; it can't be a table's first round | Two commands, chained (GAPS DN-G7 (a)); or a 02b change to allow a hold in the same submit — needs an owner ruling. |
| C-7 | OrderRefused offers "Send it to Owais" | 02a §8: Send on someone else's table only with `take-order-anywhere` | Show "Send it to Owais" only with that grant (as GAPS DN-G12 says); the frame shows the granted case. |
| C-8 | FEATURES-AUDIT.md, INHERITED.md, brief/ | Written on the 30 Nov specs; they still mention collect and carry / Bluetooth as pilot | Left as the historical Phase 1 record; this file and GAPS / CHANGES win. |

## 5a. Owner rulings on §5 (3 Dec 2026, binding)

| # | Ruling | Where |
|---|---|---|
| C-1 | Keep the bill ask after a new round. 02a ≥ v1.1.14, test 31 rewritten. Desk "+ new items" = DRAFT for desk lead (Draft B). Built in U3. | GAPS DN-G5 |
| C-2 | Our first 02a bump (v1.1.14) adds "⚠️ Changed by R7-4: RequestBill never prints" to §6.12. | GAPS DN-G5 |
| C-3 | CleanWarn follows D1-2 / D1-8: "N items still in the kitchen" + a manager step on the manager's own device; packed / cancel dropped. Marked **TO REDRAW** (U3, after the fix lane's wording); the frame is a placeholder in that shape now. | GAPS DN-G11; CleanWarn P/L (state `to-redraw`) |
| C-4 | U1b adds a "Paid · food coming" tile, big number "N items", from `food_pending` / `unserved_count`. | GAPS DN-G3; U1b below |
| C-5 | Held naan: chip **"Held · after karahi"**, button **"Send naan"**. | `stg.hold`; SheetNaan, SheetLate, OrderNaanAfter |
| C-6 | Naan after karahi = the client chains two commands; no 02b change; if the second fails the naan stays in the cart as "not sent" (test). | GAPS DN-G7 |
| C-7 | OrderRefused: "Send it to Owais" only with `take-order-anywhere`; otherwise only "Keep as held". | OrderRefused L; GAPS DN-G12 |
| C-8 | FEATURES-AUDIT.md, INHERITED.md and brief/dine-brief.md carry "30 Nov record — DELTA.md / GAPS.md / CHANGES.md win where they differ." | those files |
| G4 | No "food ready" setting in the pilot: ready always comes from the Pass (`pass_ready`); the setting is post-pilot, no 01a owner. | GAPS DN-G4 |

## 6. Build lanes

| Lane | Can start | Scope | GAPS rows | Frames |
|---|---|---|---|---|
| **U1a · floor (client only)** | **now** | Floor heading = floor name (+ zone); merged party = one wide tile, one label order; legend as filter; density toggle; fixed tile layout (code · guests · state word · one number from today's data: opened / bill minutes); banners in a reserved row (D1-30); All floors chip kept in the route; rotation keeps the floor filter and scroll; kiosk "Floor now" for bills + clean; the one-screen shell (no tab bar for a Dine-in-only profile — the client half of DN-G1). | DN-G15, DN-G17, DN-G18 (bills / clean part), DN-G1 (client shell) | Floor P/L/ur, FloorEmpty P/L, FloorOffline P/L, FloorRush P/L (density), FloorKiosk K (partial), RotateSheet (floor half) |
| **U1b · tile numbers** | after the fix lane merges | The DN-G3 fields (ours: `next_promise_ms`, `ready_lines`, `late_min`, `held_orders`; the fix lane's `food_pending`, `unserved_count`) and the tile / Needs-you rules on them; the **"Paid · food coming" tile, big number "N items"** from `food_pending` / `unserved_count` (ruling C-4); kiosk late / ready rows. | DN-G3, DN-G18 (rest) | Floor*, FloorRush*, FloorKiosk K, Needs you rows |
| **U2 · seat + order screen** | after the fix lane merges | Seat a party with no ghost seating; context slot + Back + "Send to G5" (D1-10); LeaveGuard and the cart kept on a hand-over / refusal; "Seat a table" replaces New order; one "Drinks first?" question; top items for dine-in; companion hint (if built); order note in the cart (D1-18). | DN-G2, DN-G1 (02b §8), DN-G8, DN-G10, DN-G12 | SeatParty P/L, OrderNew P/L/ur, OrderCart P, LeaveGuard P/L, OrderRefused L, RotateCart |
| **U3 · table sheet + serve + quick add + naan** | after U2's 02b bump (shares 02b §8); hub rows after the fix lane | 4 fixed slots; promise card; stages; Bill slot asks only + Print check bill + Pay at the counter (DN-G5, DN-G19); Serve all n (DN-G4); quick add; naan as a held round (DN-G7); More sheet with holder-only Cancel / Clean (DN-G13 client); Move / Join grouped by floor, same floor only (DN-G16); Give the table to…; offline sheet pinned (DN-G14); approvals waiting; CleanWarn after C-3. | DN-G4, DN-G5, DN-G7, DN-G11 (label), DN-G13 (client), DN-G14, DN-G16, DN-G19 | SheetCooking P/L/ur, SheetLate P/L, SheetReady P/L, SheetNaan P/L, OrderNaanAfter P/L, QuickAdd P/L, SheetBill P/L, SheetLocked P/L, SheetApproval P/L, SheetOffline P/L, SheetMore P/L, MovePick P/L, JoinPick P/L, GiveTable P/L, CleanWarn P/L, WaiterReady Ph/ur, WaiterEmpty Ph, RotatePay |
| **Post-pilot** | when the owner brings it back | Collect and carry; Bluetooth printer per taker; auto naan waves; the "food ready from station Done" setting (DN-G4). | DN-G6, DN-G9, DN-G7b, DN-G4 setting | CollectCash P/L/ur, CollectCard L, CollectSplit P, DeskCarry K, ChangeBack P/L |

Order of spec bumps: fix lane (02a v1.1.13, 03a v1.2.16, 03b v1.0.23, 03c v1.0.19, then 02b v1.0.42 / 01d v1.3.20) → desk lane 02b v1.0.41 → **02a-dine**: one 02a bump (DN-G2, DN-G3, DN-G5, DN-G16, DN-G11 label), one 02b bump (DN-G1 client, DN-G2, DN-G4, DN-G7, DN-G8, DN-G12, DN-G14 client), one 03b / 03c bump (DN-G4 served-by / table name, DN-G11 label). Each cites "owner 2026-11-30 DINE" + "owner 2026-12-03 delta", gets a test list and a hostile review in a fresh session, then STOP for owner approval.

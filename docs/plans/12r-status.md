# 12r status

**State:** QA CLEAN 9c03de46e (2027-01-01 04:22), on `rider/with-08e` = our lane + all of `main` (ff5af3df1: inventory, PR #766 and #767). Every money repair is read by the lead. Now: the PR `rider/with-08e` → `main`, the full CI once, a merge commit, the rider app switched off (12-Q73). Nothing is installed at the restaurant. All seven phases are written. Before the trial, still open: real phones, and a carried order number in the Android app (not played by hand). After the trial: R-77, 78, 80, 91, 93, 94, 96 to 98, 102 to 104, the double tap on Skip in the buyer's form, the card method's name on the day report when one of two differs, and Manager tools that stay still when a notification comes (R-71: taken back on 1 January, because inventory moved the card to the top right of these pages, where `main`'s rule makes room for it, 05 v1.0.50 QD-13, P9-54).

**Branch `rider/with-08e` (owner, 2026-12-31 21:44; replaces his 21:32 message):** our lane 162135229 with `origin/lane-05/inventory-08e` 456fa91ea (build 20). The lane itself stays at READY FOR MERGE. Order: build 21 in as well → this branch on the QA kit, QA's four places with the switch on and off and the money of one day → when 08e is on `main`, `main` into this branch; if `main` brings nothing new QA is not repeated → PR from this branch, full CI, merge commit, switched off. Nothing is pushed to the inventory lane. If 08e is not on `main` by 1 January, 12:00, the lead tells the owner.
- **Kept from both sides:** the desk knows its own rider settle AND the buyer's details form; the delivery board has 08e's tabs and its narrow counter, and our map tab, one column under 1,100 px, and three columns that share the width from 1,100 to 1,500 px; `rider-cash` has our columns and 08e's date for a carried number.
- **Taken further:** 08e's rule for a number carried onto the same date (12 v1.8.1 SD-1) now also holds in our own reads: the rider's phone, door payments, the map, Rider trips, the return's request and slip, a number that is used already, the phone's row on Devices. Else the counter said "D1 2026-12-31" and the phone only "D1".
- **Build 21 is in (219906aae, 23:32):** it changes only `main`'s settle window (`RiderSettle.tsx`, switch off). Ours (`DoorSettle.tsx`, switch on) now asks for the buyer's details in the same way (`use-settle-buyers.tsx`, 05 v1.0.114 BD-5): before anything is sent and before a stop is marked; one that came back or is checked later is not asked.
- **Numbers:** cloud 0049 to 0051 (names only, the same bytes); 01 v2.28, v2.29; 03c v1.0.46; 05 v1.0.115, v1.0.116 and 12 v1.9 to v1.11 hold 08e's rows too.
- **Green:** typecheck, lint, the full set: hub 7,479, screens 7,039, cloud 1,363, shared 2,558 (after build 21: all screens, the hub's delivery and billing; it changes no hub or cloud code). The browser files ran at the fixer's, on build 20.

| Phase | Written | Left |
|---|---|---|
| 1. Ground | 12 of 12 | QA |
| 2. App on a real phone | 9 of 10 | 2.9 on the owner's phone |
| 3. Door payments | 11 of 11 | QA |
| 4. Money back | 7 of 8 | 4.7: the run of 20,000 evenings (`node tools/local/door-evenings.mjs 20000 1`), on the QA server |
| 5. Clean-up, STOP 1 | 2 of 4 | 5.2 by hand, 5.3 real phones |
| 6. Where is he? | 7 of 7 | QA |
| 7. Online, STOP 2 | 6 of 7 | 7.6 with the owner's word |

Last checked together by the lead (2026-12-30): typecheck of every package; the kit from an empty machine with all 12 of its checks; one busy evening right to the rupee; the APK and its native tests on GitHub (before the last merges).

**Checked by the fixer on the QA server (2026-12-30, code of `ac0701e3b`):**
- The wide test set: 4,115 passed, 1 skipped.
- Every `12-`, `12r-`, `05-` and `02-golden-` browser file, kiosk and tablet-landscape: green, two exceptions, both green when run again alone. The files the lead could not judge (02-golden-service-a, -b, 05-desk-qa17, -qa5-desk, -qa5-hold) are green, g and h too.
- `05-desk-qa6-screens:274` (the holder's tab asleep) red once with two runs side by side, then 3 of 3: this machine's load.
- `05-desk-qa6-phone:106` (Urdu) red once in the long run, green alone: see Later.
- `door-evenings` 20,000 from seed 1, on the code of `49df6c633`: 299,705 calls, 0 wrong, 58 minutes (two side by side). Again on the final code before READY FOR MERGE.
- Machine: 4 cores, 16 GB; the line "Machine" below is the lead's.

**Later (old, small, no money):**
- To verify on an upright tablet (800x1280): list and totals stand side by side, amount and buttons only by scrolling sideways; a notice on top pushes the page down. Not in 12r's code. **05 lane**, from QA R-77.
- The owner app's open day shows no riders and no door payments (**07 lane**, from R-34).
- A wrong PIN on an Urdu counter says "Wrong PIN" in English: the hub's own text (`strings.ts` pin.wrong, **00**, from R-66).
- "Close bill · already paid" on the desk shows "Enter", but with no method picked Enter goes to the search: only the tap closes. The same on `main`. Seen while mending R-30.
- Shift screen on a phone, Urdu: "{n} payments" is 13px, the guard wants 14. Only seen when the shift has payments, so the guard's own run does not meet it. `ShiftScreen.tsx` is the same on `main`.
- From QA R-26, all the same on `main` (the numbers are QA's): **01d lane** 4 (a void request on the phone and "Your requests waiting" show no order number), 9 (Counter 2 and the tablet say "No requests waiting" while one waits on the manager's phone); **02b lane** 8 (the title "Your table" for a delivery); **05 lane**, day close page 5 (date as 2026-12-30), 6 ("Paid deliveries on the road" has no age), 7 (a cancelled paid order stands in two warnings), 13 (wallet rows wrap); **12 lane** 11, 12 (Settle: amounts near the Change button, buttons near the line), 15 (Came back window: chips and the blacklist box).
- From QA R-91, all the same on `main`, not in 12r's code: on a 360x640 phone the activity log shows one line of its list at a time, and the header's "Live" and "Day" lie over each other (**07 lane** / **01d lane**); in "Why did D3 come back?" the tick stands far from its words (`DeliveryDrawer.tsx`, **12 lane**).
- From QA R-93, the same on `main` (`ShiftScreen.tsx` b5-blind): closing or handing over a shift on a phone in Urdu, the hint "count first" and the hand-over note have no Urdu line height, so their lines lie on each other. **05 lane**.
- From QA R-94, the same on `main` (`.tok-carry`, 13px/1.2): in Urdu the two lines of "Carried, 31 Dec" under an order's number lie on each other. **12 lane**.
- From QA R-96, the same lines on `main` (`RiderSettle.tsx`, a bare label right above its box): in Urdu the settle window's "Why short?" and "Amount (Rs)" lose their lowest letters; QA saw the same in the windows for a new address and for the delivery charge. **12 lane**.
- From QA R-98, the same on `main` (`audit/labels.ts`, `ANY_REASON_PREFIXES` has no `ds.r.`): in the activity log the request for a rider's short shows the raw code ("lost") as its reason. **07 lane**.
- The delivery board on a window under about 1,500 wide: its columns are fixed (360, rest, 900), so "Ready to go" is very narrow. The counters are 1,920. **12 lane**, seen while mending R-21.

**For the owner:** on `main` today "Paid at the door" by a wallet fails with `BILL_TOTAL_CHANGED` when its tax rate differs from cash. Fixed in `93d508afb`; it goes to `main` with the rest, after QA (owner 2026-12-30).

**Open points for later tasks (lead):**
- 3.1: the money hole "too much is paid twice" is fixed in spec v0.10, the function, its tests and `door-money.mjs`.
- 4.2: `ZReportIssued.after_close[].amount_minor` is not negative today, but B-1 needs a minus. Settle it before 4.2 (05 v1.0.107 marks it).
- 4.0: the `rider_settled` audit map changes old rows on a rebuild: the migration of phase 3 deletes the `audit` checkpoint, or the map is applied only when the new field is there.
- 4.3: "found under another number" may point at an EARLIER trip's payment. Then the manager must be asked "Did Bilal take cash?" as the cashier is at the settle (`door-money.mjs 0 12682`; 1 of 20,000 loaded evenings).
- 3.4 builds `numberCountsAt`; its counter use stands in B-1 (phase 4): both reach `main` together.
- 3.5: `door_card_enabled` must not be switched on before Q2 and #8 know the card (rider-cash.ts passes no `card`; settle.ts refuses `card_mode`).
- STOP 1: the Urdu texts (approve page, owner switch, notifications) get a native read by the owner.
- CLAUDE.md's e2e list does not name `12r-` yet; `e2e-shard.mjs` does.
- **ORDER, FINAL (owner, 2026-12-30 19:44; replaces 19:37): inventory 8C and 9 first, then the rider app.** `main` must stay fit for the restaurant. The inventory lane is not touched.
  - **State 2026-12-31:** 8C and 9 (PR #761) and PR #760 are on `main`; `main` ff350cb37 is in this lane since 03919ef77. Next: the switch, then QA's last full round.
  - **PR #762 (owner, 2026-12-31 01:33)** goes into `main` tonight and into this lane before QA's last full round; no migration, so no kit reset. Its spec numbers stay, ours take the next: 01d v1.3.52; 03c v1.0.46; 05 v1.0.115, v1.0.116; 12 v1.9 – v1.11. Rehearsed on `rider/try-762` against its head c25082e64: `main`'s Urdu words for the PIN title stay (so R-26 (18) leaves the off-list), `useMedia` stands once in `shell/layout.ts`. **Done 2026-12-31 03:10: `main` 08ec46bb6 is in this lane.**
  1. **Now:** the lead brings `main` (26ed7838c) in on `rider/main-in`; the fixer finishes R-36, R-65, R-70, R-72 on the lane. In a conflict no side simply wins: both meanings stay (`main`'s: 05 v1.0.107 and v1.0.108, the allergy note, "food is ready", table QR ordering switched off, purchase orders and petty cash joined to deliveries, the kitchen tick). A contradiction about money goes to the owner with a rupee example.
  2. **Numbers:** inventory keeps cloud 0046, 0047. Ours: hub 0054–0061 → 0059–0066, cloud 0041–0042 → 0048–0049. Before renumbering look again: the next free ones on `main` count.
  3. **After the merge:** typecheck, lint, the whole test set of both sides, the random evenings. No test of `main` is changed or loosened to get green.
  4. `rider/main-in` → the lane when QA stands between two scenarios; one kit reset; QA goes on with the merged code.
  5. **When 8C and 9 are on `main`:** `main` in once more. QA's last full round on that build, the money first (settle, door payments, refund, day close, petty cash), then a normal day without the rider app.
  6. QA CLEAN, the lead's review, PR, full CI, merge commit. One line to the owner before and one after.
  - **The rider app reaches `main` switched off, and with it off nothing changes for the counter, delivery and the kitchen.** One test proves it and is shown to the owner. **12-Q72 (2026-12-31):** repairs of `main`'s faults stay on for everyone, listed in `12r-off-list.md`; the owner sees that list in Hinglish before the merge, PAISA lines marked, each with a test, and QA looks at those with the rider app OFF. PR #760 (kitchen, 03a v1.2.28) is taken in before the kit's reset. **12-Q73 (2026-12-31 21:08): the owner approved the list and the merge.** Conditions: 08e on `main`, QA CLEAN, the full CI green, switched off. He is asked again only for a new line that changes money.
- **Merge day (owner 2026-12-30, 15:41; replaces his 13:22 numbers):** 02q is on `main` (4f0004eab). The order and the numbers stand in the point above; this list holds for the rest:
  - migrations: ours (cloud 0041, 0042; hub 0054 to 0061) take the next free numbers of `main` on that day, in the same order. Inventory takes the ones after hub 0058 and cloud 0045, so nothing is fixed now;
  - spec versions, the next free ones: 05 (our v1.0.105 to v1.0.107; `main` has v1.0.107, v1.0.108; 02q v1.0.106), 01d (v1.3.46 is 02q's), and 00 v1.27, 01a v2.25, 04 v1.0.15, 05a v1.0.18, which `main` has too;
  - 40 files conflict with `main` 4f0004eab (27 with 33f19b1be). The ones known at 33f19b1be: AnswerSheet.tsx, `billing/defaults.ts` (its rules moved to `packages/events/src/billing-rules.ts`), lane-e2e.yml, e2e-shard.mjs, errors.ts, `packages/events/src/index.ts`, two client / events tests, eleven migration tests, seven specs with the README;
  - 05 v1.0.108 PC-5 (after a give-back no payment "in" of that split goes alone) does not touch the door returns: a return is a shift event (`DoorPaymentReturned`), never a payment "out" on the bill, and `cash_given_back` stands beside PC-5 in `requireRemovable`; row 9 works on a REOPENED bill, which PC-5 leaves as it was. On merge day: run the J scenarios 57 to 60 again on the merged code.

- Foundation v1.26 DRAFT (relay token; was v1.24) needs the owner's yes before online is switched on.
- Release: cloud first, then hub (Z reports may carry a minus after close).

**Owner's to-do:** Google developer account (later; does not hold up STOP 1). Owner 2026-12-30: "I will use .apk for now no play store stuff". Google's check of apps from outside the Play Store goes worldwide during 2027 (first stores in January, then every install source): the free limited account or a registered one before it reaches these phones (spec §7).
**Machine:** 7 GB, 2 cores: one heavy command at a time (`flock /tmp/pos-gate.lock`), `turbo --concurrency=1`. Android cannot be built here: `rider.yml` on GitHub.

# 02q status

Method: `docs/plans/02q-loop.md`. The lead writes this file until `READY FOR QA`; the fixer adds the kit's state with every push until `READY FOR MERGE`.

**State: READY FOR QA. Phase 1.** From now only the fixer pushes code; the server was created on 29 Dec 2026, sign-ins done (owner's yes to the phases, 28 Dec 2026).

| Phase | State |
|---|---|
| 1. Ground | tasks 2, 3 done; 5 done; reviewed; full CI green |
| 2. Scan and choose | – |
| 3. To the kitchen | – |
| 4. Bill and calls | – |
| 5. The look | – |
| Load, isolation, trial | – |
| 6. Design C and comforts | – |
| 7. Suggestions | – |
| 8. PDF, report | – |

## QA kit (the fixer writes this part)

**KIT READY, Phase 1, 29 Dec 2026. Tested commit: `05a17d55a6d6`** since 29 Dec 2026, 02:59 (before it `11ff8bc0126e`; later commits are docs only until the next RESTART READY). Decisions: none yet.

**Bugs** (29 Dec 2026). Open for the fixer: none. Fixed, waits for QA: P1-4 (A, major; 05 v1.0.105 PC-1 – PC-3), P1-13 (A, minor; 02q §3.5: Split showed an empty name for a guest's round). Fixed, in the next build: P1-22 (A, minor; 02q T-26: the activity log called "I'll take it" a phone order; now "Took a table that a guest opened". The Urdu of "Table holder changed" stays on `main`'s Urdu to-do list). For the lead: P1-14, P1-15, P1-18, P1-19. Closed: P1-3 (C, kit). Later: P1-1, P1-2, P1-5 – P1-12, P1-16, P1-17, P1-20. A later task: P1-21.

**FOR THE LEAD: P1-14, which rule wins?** Kamran (takes orders anywhere, no manager) joins R2, a guest's table that nobody holds but that is assigned to Owais, who is not signed in. The list offers it as "Nobody's table"; the hub then refuses: "R2 is Owais's table". 02q H-3 lets Kamran claim R2 and pass as its holder; 02a R23 / T6 (`r23Offender` in `merge-tables.ts`) still wants the force right for a table assigned to somebody else. Nothing changes on a refused join. Either H-3 wins (hub), or the list marks the table and the text names a manager (client). Nothing done yet.

**FOR THE LEAD: P1-19 (major), two parts.** A guest's round at R4 (nobody's, no order taker assigned) ran late. (1) New with 02q: the alert went first to Naveed, signed in nowhere, because 03a X-7a says "the first manager of the directory" and `receiverOf` takes `managers(directory)[0]` without looking who is present. The code follows the row, so the row must say if a present manager comes first. (2) After 2 minutes the hub did tell Imran, who was signed in: the kit's hub has Imran's inbox row and the route to that phone at 10:55:40 (set `informed`). QA did not see it in that Inbox until 10:58, nor R2 and R3 in Naveed's. Cause not found yet; `features/alerts` and the hub's `alerts` are the same as on `main`. Nothing changed yet.

**FOR THE LEAD: P1-18 (major, money, but `main`'s).** Delivery, cash at the door: before Send the cashier reads out "Rs 600 cash, bring change Rs 400"; after Send the board says "Collect Rs 696, bring Rs 304" (QA's numbers, 16 % tax). 12 DR-3 wants the cash due. By QA's finding `delivery/shared/intake-model.ts` gets a due without tax from `DeliveryPanel.tsx`; that folder is the same as on `main`. The hub refuses a tender under the due (`below_due`) by the spec; not tested here. Fix it on this branch like P1-4, or leave it for `main`?

**FOR THE LEAD: P1-15 (major, but `main`'s).** "Open orders" on the dine-in floor always says "No open orders", with nine tables open, against 02b DN-B45 and DN-B46. Cause: `orders/queries/open-orders.ts` (the same file as on `main`) answers `all` with takeaway, parking and delivery only; a dine-in order comes only when it is abandoned. Fix it on this branch like P1-4, or leave it for `main`?

- P1-4: the cause is the one the rows assume. Checked: every `features/desk`, `features/billing` and `i18n` test, `05-desk-*` and `05-golden-day` on the kiosk, and a new e2e file `05-desk-pc-close-blocked.spec.ts` (a void asked between the money and the close; another counter closes; the drawer has the bill once). The new e2e file has no time in `tools/ci/e2e-timings.json` yet (about 20 s here): to add after its first CI run.
- P1-4, e2e on this server: all of `05-desk-*` and `05-golden-day` pass but two tests, `05-desk-qa5-hold` QA5-15 and `05-desk-qa6-screens` QA6-28 ("· offline"). Both also fail here with the client from before the fix. In QA6-28 the test's hub clock runs slower than real time (11 s in 16 s in the log), so the other counter reads "offline" too early. `05-desk-qa17` QA17-1 failed twice under load, then passed. No existing test of the desk was changed. In the unit run beside the typecheck five desk tests failed, four on the 5 s limit and one new one on a fixed wait (it now waits for the text); run without the typecheck, all pass.
- P1-4, two things to know. The change from the first payment is said when the money is in, not again on the done screen. Split stays possible while a dish is not weighed, so the other people can pay their part.

**Later: faults that `main` has too, not 02q's** (P1-1, P1-2, P1-5 and the rest: read in the code; `apps/client/src/features/staff/orders` on this branch is the same as on `main`; nothing was run on a build of `main`)

- P1-6 (minor, no row known): the answer card on the tablet cuts its last word ("Rs 180 · Rej"). `features/alerts` is the same as on `main`.
- P1-7 (minor, 02a DN-32): "Held" stays on the tile after Send now. Cause: `HeldOrderSent` is not in the list of `tables/map/map-store.ts`, same as on `main`.
- P1-8 (minor, near 02a DN-54): after my own Move the sheet of the table just left opens as "Seat at G2". Cause: `onMoved` in `TableSheet.tsx` calls `done()`, which reads the old table again; 02q changed other lines of this file, not these.
- P1-9 (minor, 05 T-1): Join with a payment on the bill says only "That did not work". Cause: `tables/errors.ts` does not know BILL_HAS_PAYMENTS.
- P1-10 (minor, words, no row): some texts call staff "he" or "she" ("she can move it").
- P1-11 (minor, **a question for the lead**): a late alert keeps the old table's name after a move. 03a R-2 fixes the name when the alert is raised, and no row says it follows a move.
- P1-12 (minor, **a question for the lead**): "Hand over to someone else" on a declined hand-over does nothing visible when that table's sheet is open. Cause: `handOverAgain` in `cards/ResultBanner.tsx` (the same file as on `main`) only goes to the table's address. No row found that names the screen it opens.
- P1-16 (minor, **a question for the lead**): Split of a joined party tags every table with the primary table's order taker (R6 reads "Owais's"). `tables/queries.ts` is the same as on `main`; 02a §3.6 gives a seating its primary table's order taker.
- P1-17 (minor, 02a §8, a grey slot says why): for a waiter without take-order the grey Bill says "order first" on a table that has ordered. Cause: `bill_off` in `sheet/u3-model.ts` and `U3Parts.tsx` has one text for every reason; both files are the same as on `main`.
- P1-20 (minor, 02a §3.13): "Call sent, 14 min" stays on the tile after the call has ended, also on the next guests. Cause: `local-flags.ts` keeps it by table, and `Clean.tsx` clears it only on the device that cleans; both files are the same as on `main`.
- Found by the fixer: the button "Close bill · already paid" shows "Enter", but the key does nothing there (`keymap.ts`, phase `bill`).
- P1-1 (minor, 02a DN-103): a line on the table sheet still reads "Ready", not "Ready at the Pass" or "With you". Cause by the code: `OrdersPart.tsx` takes the tile from the last catch-up (`shell.live.part('tables')`), so a table opened after it has another `seating_id` there and `placeOf` gives null; the box and the Serve slot read the refreshed map. Idea: `TableSheet` hands its own tile down.
- P1-5 (minor, 02b DN-B24): Mark served of a line that waits for its weight is on, and the hub's refusal reads "This item has moved on". Cause: `servedCandidatesOf` and Mark served in `view/LineActions.tsx` do not leave out a weight-pending line, and ITEM_WRONG_STAGE always reads `line.err.stage`, whatever its `stage`. The hub is right: nothing is served.
- P1-2 (minor, near 02b QR3-3): the badge on a weighed dish's menu card counts grams ("1250") and covers the name. Cause: `unitsOf` in `order-screen/cart.ts` adds the quantity; `cartCount` counts a weighed line as 1. `unitsOf` is also the stock cap, where grams are right, so the badge needs its own count.

- The kit is outside the repo, started as `pos-qa kit ...`; README in its folder. "Guest opens a table" is a stand-in: it calls `openSeatingForGuest` and `submitRound` inside the hub.
- Checked: the six devices, the owner app, the frames, a guest's table with the round in the kitchen and on paper, "I'll take it" with its answer lost, one device cut and back, reset, hub-stop and hub-start, next-day, a restart with its data.
- An order left unfinished overnight leaves the kitchen screen: the product's own rule (03a §3.3, abandoned), not a fault.

Server: created 29 Dec 2026; next the sign-ins (`docs/runbooks/qr-server.md` §2). Open Decisions: none. Later: –

## Phase 1: what is done and what is open

| Part | State | Proof |
|---|---|---|
| 2. Ids, status words, codes, events | done | `packages/domain`, `packages/events` tests |
| 3. `submitRound` out of `SubmitOrder` | done | every hub test under `test/orders` and `test/delivery` passes, none of them changed |
| 5. Nobody's table, on the hub | done | `apps/hub/test/tables/claim-table.int.test.ts` (18), all of `test/tables` |
| 5. Nobody's table, on the tablet: "Nobody's table · I'll take it", names in lists and the audit | done | `actions.test.ts`, `TableSheet.test.tsx`, `FloorTile.test.tsx`, `api.test.ts` |
| H-4: a late alert (`slip_warning`) for a guest's order; the assigned order taker, else a manager | done | `fires-alerts-tick.int.test.ts` [02q H-4] |
| Task 1 rows: 02a X-5, 02b X-6, 03a X-7a | done | 02a v1.1.37, 02b v1.0.70, 03a v1.2.26, 02q v1.2 |
| Two fresh reviews of tasks 3 and 5 | done, 29 Dec 2026: no blocker; 4 major and 6 minor found and fixed (below) | `claim-table.int.test.ts`, `filters.test.ts`, `move-join-split.test.tsx` |
| Server script, guide, prompts | done, tried only against a stand-in for Azure | `docs/runbooks/qr-server.md` |
| Full CI by hand | green at `8f02723c`, 29 Dec 2026 | gate 52367555714 ("test hub (1/2)" hung at checkout on GitHub's side, run again: green); lane-e2e 52367620051 (05-desk-qa6-screens R6-22 failed once, green on its one re-run and 4 of 4 in the lead's session: flaky) |

**Found by the two reviews and fixed:** nobody's bills missing from an order taker's bill list; nobody's tables hidden under "Mine"; a ready dish at nobody's table told nobody when no order taker was signed in (now the managers); "I'll take it" on a table somebody else was ordering at; a claim lost when my lock was on my other tablet; a handover asked for a table of nobody; corrections on a closed seating nobody took; Join and Clean without a name; the clock read twice in one order; the error codes missing from Foundation §6.2.

**Carried to later tasks:**
- 02q H-5, `TABLE_NOT_FREE.details.guest` (02a v1.1.37 says: its own task and bump). Until then a waiter with an open draft for a table that a guest just opened reads only "G5 was just seated", with Send grey (QA P1-21); the draft is kept. **For the lead:** `02q-plan.md` does not name H-5; please put it into a task.
- Before the first writer of `TableQrCodeSet`, `GuestBillAsked`, `GuestOrdersPaused` (tasks 6, 13, 13b): their socket audience (`tables/audiences.ts`) and their audit words.
- Task 21: "Needs you" rows of a table of nobody under Mine (its bill, its ready food).
- Phase 3: `submitRound` gets the guest fields and its own name in the log.
- Before the first install: an older hub build does not know the new events, so an update that is rolled back after the first QR event cannot read its log. To be answered with 10's rollback rules.

**CI and merge:** nothing goes into `main` until the owner says so (29 Dec 2026); the full CI runs then, on the pull request (loop §1). The next phase is built on this branch without waiting for it.

## From the lead

- 29 Dec 2026, fixer: your prompt file has changed. No CI during QA; check on the server, build, "RESTART READY". Do not ask the owner for the right to start workflows.
- 29 Dec 2026, QA: begin Phase 1 with the commit the kit shows.
- 29 Dec 2026, 02:15, fixer: **P1-4 is class A now. Fix it on this branch, first of all**, test-first, by 05 v1.0.105 rows PC-1 – PC-3 (client only, `features/desk`). It is `main`'s fault, but it is money and this branch goes to `main` anyway. One commit of its own, so that it can be taken alone. Run every `features/desk` and `features/billing` test, and the `05-desk-*` and `05-golden-day` e2e files on the kiosk. If the code shows another cause than the rows assume, write it here and stop.
- Same time, fixer: P1-1 and P1-2 stay under "Later".
- Same time, QA (please post in the kit): after the fix re-test P1-4 with cash, card and a mixed payment, a waiting void instead of the weight, leaving the bill and coming back, a second counter, and the shift's cash at the end. Money taken once, said rightly, change once.
- 29 Dec 2026, 03:15, fixer, the answers:
  - **P1-14:** H-3 wins, on the hub: who has just claimed the table is its holder, R23 / T6 does not refuse it (02a v1.1.37 X-5b). Look at Move and Split for the same.
  - **P1-19 (1):** a signed-in person first (03a v1.2.26 X-7a, 02q H-4, both changed now). **(2):** after that fix let QA look once more, with the time of the hub's inbox row beside it. Seen again: find the cause. Not seen again: close it.
  - **P1-18:** money, so fix it on this branch, a commit of its own, by 12 DR-3: the sum read out before Send is the cash due with tax, the same number as on the board after it.
  - **P1-15, P1-11, P1-12, P1-16:** Later, not 02q's. The rule from now on: a fault of `main` is fixed here only when money is wrong.
- Same time, QA (fixer: refresh QA's folder and post this in the kit): your prompt has a new part, HOW FAR. Finish 02q's scenarios first; old faults get one entry and no digging.

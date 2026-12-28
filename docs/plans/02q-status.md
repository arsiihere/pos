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

**KIT READY, Phase 1, 29 Dec 2026. Tested commit: `11ff8bc0126e`** (later commits on the branch are docs only until the next RESTART READY). Decisions: none yet.

**Bugs** (29 Dec 2026, 02:15). Open: none. Closed: P1-3 (C, kit: a dish that runs out). Later: P1-1, P1-2, P1-4, P1-5.

**FOR THE LEAD: P1-4 is a money fault and `main` has it** (major). It is not 02q's, so it is not fixed here; it looks worth a fix of its own soon. A cashier who believes the line gives the money back or takes it twice.

**Later: faults that `main` has too, not 02q's** (P1-1, P1-2, P1-5: `apps/client/src/features/staff/orders` on this branch is the same as on `main`; read in the code, not run on a build of `main`)

- P1-4 (**major**, near 05 QA4-3, QB-12, QA21-1): a dine-in bill with a dish not weighed yet, Cash, Final bill. The payment is written (`addPayment`), then `closeSplit` is refused with BILL_CLOSE_BLOCKED, and the desk says "Not paid — nothing was taken · Can't close yet: {reasons}". The money is on the bill, and the amount field stays full, so the desk also offers the whole sum as change. Cause: `DeskScreen.tsx` sends both steps in one go and shows a refused close with the payment's `errText`, which does not fill `{reasons}` (`BillScreen.tsx` does). `features/desk` and the hub's billing commands on this branch are the same as on `main`.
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

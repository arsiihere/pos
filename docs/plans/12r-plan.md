# 12r Rider App: build phases

Spec: `docs/specs/12r_Rider_App_Spec_v0.11.md` (v0.8 approved 2026-12-29; v0.9, v0.10 technical corrections). Pseudocode: `docs/plans/12r-pseudocode/`. State: `docs/plans/12r-status.md`. Method: the owner's for 08e and 02q (`docs/plans/08e-loop.md` on `main`).
Written 2026-12-29 against `lane-05/rider-app` @ `fd0e7aa89`. **Every phase ends with something a person can tap.**

## 1. The phases

| Phase | In one line | Spec steps | What can be tapped at the end |
|---|---|---|---|
| **1. Ground** | The hub knows a rider phone, and what a rider may do on it | 0, 1, 2, 4 (`my-trips`), 8 | Approve "Rider phone"; the bag question; "It was delivered after all". The whole delivery path of today works as before |
| **2. App on a real phone** | Pair, PIN, trip, Delivered, Came back, without a signal. Cash only | 12, 13 (no payments) | The owner's own phone: a trip arrives in the pocket; flight mode; taps; back on the Wi-Fi the board is right |
| **3. Door payments** | "How did they pay?", number, picture, card; the cashier ticks, or checks later | 3, 5a, 6, 7, 11 (settle) | A trip with cash, JazzCash and card, settled to the rupee |
| **4. Money back** | Returns, the manager's card, Received / Not received, day close | 5b, 5c, 11 (rest) | Every row of the spec's §3.7a, by hand, in rupees |
| **5. Clean-up** | Archive a customer; everything from phase 1 to 4 together | 9, 14 | A full evening |
| **STOP 1** | Phone checks M1 – M7, the owner's dry run. **The owner decides: into the restaurant or not** | 14 | |
| **6. Where is he?** | Location, trail, map, stops | 15, 16, 17 | A real ride: the road and each stop on the map |
| **7. Online** | The same over mobile data, through the sealed mailbox | 18 | The board follows a rider who is outside |
| **STOP 2** | Phone checks M8 – M12. The owner switches it on, or not | 19 | |

**Why this order and not the spec's step order:** the phone is the part nobody has tested. In phase 2 it is on a real phone with the smallest possible app, before the money work leans on it. If a cheap phone kills the service, we learn it then.

**Phases 3 and 4 go to `main` together, after phase 4.** Phase 3 alone changes what a cashier types today for a paper-slip rider ("paid at the door"), and its ways out come only in phase 4. `main` is also what other modules are installed from, so half of it must never be there.

**No rider phone is paired in the restaurant before STOP 1.**

## 2. Rules

- **Lane** `lane-05/rider-app`. One task = one commit, cites the spec. Failing test first; its failure line goes in the commit or the status file. Batches of 3 – 5 tasks.
- **Git:** no amend, rebase, force-push, `git add -A`. Fetch before each push; stage by name.
- **Before a push:** `pnpm -w typecheck && pnpm -w lint`, the tests of the changed files (`TMPDIR=/dev/shm`, under the flock), the browser files of changed screens.
- **CI and route:** see §5, decision 1.
- **Migrations:** the numbers in the spec are old. `main` has hub `0053` and cloud `0040`; 08e and 02q both hold `0054` – `0056` and cloud `0041` – `0043` on their branches. Ours take the next free number **on the day of the merge**. The spec's migration (b) is cut in two, because a merged migration never changes: **(b1)** `delivery_trip_orders`, `rider_said`, `bag`, `delivery_texts` (phase 1); **(b2)** every money table (phase 3).
- **Money tasks (marked M):** the rule is checked against `door-money.mjs`, then a fresh review of the diff before the phase goes to QA.
- **A gap in the spec:** a technical one is fixed by the lead, spec first. A money, policy or legal one goes to the owner.
- **Two traps found now:** the browser test set takes files by prefix, and `12-` does not match `12r-…`: `12r-` must be added to `SET` in `tools/ci/e2e-shard.mjs`, or the rider tests never run. And GitHub starts a workflow by hand only when its file is on `main`: `rider.yml` therefore goes in with phase 1.

### A phase is DONE when

1. Its spec rows are in the other modules' specs (new version, "Changed by"), `docs/specs/README.md` updated.
2. Every test named in its table exists and passes; none skipped, none loosened.
3. Chrome QA's last full round finds no class A bug of blocker or major severity. Every phase re-tests the main path of the ones before, in English and Urdu.
4. Full CI green on the PR; merge commit. One line to the owner before `main`.

A merge is not an install.

## 3. The tasks

"M" = money task. File names without a path are in `apps/hub/src`.

### Phase 1. Ground

| # | Task | Files | Tests |
|---|---|---|---|
| 1.0 | Merge `main` into the lane (97 commits ahead, no conflict on 2026-12-29). Rows H-1 – H-5, A-1, D-1 (RC part), U-1 (bag, correction) into 00, 05a, 12, 04 | `docs/specs` | – |
| 1.1 | Migration (a): `rider` in `devices` and `pair_requests`, `app_releases` per app; every old row kept | `db/migrations` | R13, R12 (rows) |
| 1.2 | `DeviceType 'rider'` at every place of Annex A; the allow-list in `requireDevice`; `/ws` closed | `auth/{guards,rider-allow-list}.ts`, `ws/server.ts`, `packages/domain/src/enums.ts` | R5 |
| 1.3 | Pair, approve, profile, revoke on an emptied list, PIN, M95 | `commands/{approve-pairing-request,set-device-profile}.ts`, `auth/{pair-requests,staff-session,session-store,apply-directory}.ts`, `ApproveForm.tsx`, `DeviceList.tsx` | R5, R16 |
| 1.4 | `queuedFloor`, `actor.deviceType` | `commands/{route,registry}.ts` | R1 |
| 1.5 | Migration (b1), folds of Delivered / Came back / trip orders / bag; refold of old trips | `db/migrations`, `delivery/projection.ts`, `packages/events` | R15 (trips) |
| 1.6 | #3 and #4 by the rider; RC-9 | `delivery/commands/mark.ts` | R1 – R4, R8d |
| 1.7 | #18 `ConfirmBag`, both freeze guards, #8's `bag_not_checked` | `delivery/commands`, `billing/delivery-locks.ts`, `voids/delivery.ts` | R8d |
| 1.8 | `my-trips` | `delivery/queries/my-trips.ts` | R11 |
| 1.9 | Releases per app, CLI `--app` | `app-update/` | R12 |
| 1.10 | Counter: the bag question, "It was delivered after all", Delivered or Came back per OUT stop | `features/staff/orders/delivery` | client, `12r-counter.spec.ts` |
| 1.11 | `rider.yml` (builds nothing until `apps/rider` exists); `12r-` in `SET` | `.github/workflows`, `tools/ci` | – |

**QA:** a kit script plays the phone. Every delivery path of today again: nothing may look different until a rider phone marks something.

### Phase 2. App on a real phone

| # | Task | Files | Tests |
|---|---|---|---|
| 2.0 | **Owner's OK on pictures A** (below) | canvas | – |
| 2.1 | Project, package `pk.arifchatkhara.rider`, signing, bundle copied in at build, debug APK in CI | `apps/rider`, `rider.yml` | build |
| 2.2 | Pure rules: `HubClock`, `AnswerRule`, `QueuePlan`, `TripMerge` | `apps/rider` | Gradle, one case per line of the pseudocode |
| 2.3 | `Store` (SQLite), `HubHttp` (Wi-Fi only, `/health` before a token) | `apps/rider` | Gradle |
| 2.4 | `RiderService`: loop, locks, watchdog, boot, notifications | `apps/rider` | Gradle |
| 2.5 | `RiderNative` and its browser stand-in | `apps/rider`, `features/rider` | client |
| 2.6 | Screens: pair, PIN, first run, no trip, stop, what happened, stops, finished, card | `features/rider` | client en + ur |
| 2.7 | `12r-rider.spec.ts`: dispatch → trip → taps → settle in cash | `apps/client/e2e` | e2e |
| 2.8 | Updates while no trip is open | `apps/rider` | Gradle |
| 2.9 | **On the owner's phone: M1, M2, M3, M5, M6** in short form | – | written in the status file |

Without the payment screen, "Delivered" on an unpaid order asks only "Cash: Rs 1,740. Did you take it?" and sends `rider_said: 'cash'`; "No" tells him to say it at the counter.

### Phase 3. Door payments

| # | Task | Files | Tests |
|---|---|---|---|
| 3.0 | Owner's OK on pictures B. Rows D-1 (rest), B-3, P-1, S-1 (card) | `docs/specs` | – |
| 3.1 M | `doorMoney` in the domain, checked by the runnable evenings | `packages/domain/src/delivery/door-money.ts` | R8b |
| 3.2 M | Migration (b2), all money events and folds, rebuild = live | `db/migrations`, `packages/events`, `delivery/projection.ts` | R15 |
| 3.3 M | #16 | `delivery/commands/record-door-payment.ts` | R6 |
| 3.4 M | `numberCountsAt`; switched-off modes through the settle | `billing/{number-counts,delivery-reads}.ts`, `billing/commands/payments.ts`, `compute.ts` | R9 (numbers), R17 |
| 3.5 M | #8: ticks, seen amount, extra cash, Check later | `delivery/commands/settle.ts` | R7, R8c, R8e, R18 |
| 3.6 | `door_card_enabled` in the cloud, the owner page and the snapshot; card price on slip and bill | `apps/cloud/…/delivery-settings`, `door-modes.ts`, `slips.ts` | R9 |
| 3.7 | Pictures: upload, view, 30-day sweep | `delivery/door-photos.ts`, `auth/session-sweeper.ts` | R10 |
| 3.8 | `my-trips` and Q2 with payments, `door-payments` | `delivery/queries` | R11, R8 (reads) |
| 3.9 | Phone: "How did they pay?", "Already paid", number, camera, the rider's rules page | `features/rider`, `apps/rider` | client, Gradle, M4 |
| 3.10 | RiderSettle: rows, Check later, "Which order is this for?", "Did Bilal take cash?", "He has no cash" | `…/delivery/cash` | client, `12r-settle.spec.ts` |

QA runs on the lane. **Not merged yet.**

### Phase 4. Money back

| # | Task | Files | Tests |
|---|---|---|---|
| 4.0 | Rows B-1, B-2, B-4, K-1, K-2, O-2, U-1 | `docs/specs` | – |
| 4.1 M | #17 and #19; the request kind; a read-only approval; each kind's own `decision_values` | `delivery/{commands,kinds.ts}`, `alerts/commands/answer-request.ts` | R8 |
| 4.2 M | Drawer, shift close, day-close warning, X / Z lines | `billing/{projections/shifts,commands/shift-close,lanes/day-close,queries}` | R8 |
| 4.3 M | `VerifyPayment`: who carries it, corrections, "under another number"; a closed shift never changes; card total; the owner's list | `billing/commands/desk-money.ts`, `billing/{projections,queries}`, `owner-view/fold.ts` | R9b |
| 4.4 M | Rider ledger: covered, lifted, given back; every reader of `rider_receivables` | `delivery/{commands/rider-shorts,queries/rider-cash}.ts`, `billing/queries` | R8, R9b |
| 4.5 | The return slip | `print/render`, `delivery` | golden, both widths |
| 4.6 | Screens: Door payments list, Return, the manager's card with both amounts, To verify | `…/delivery/cash`, `features/alerts`, desk | client, `12r-returns.spec.ts` |
| 4.7 M | **The 20,000 random evenings on the real commands** (R8b), and the reviewer's fixed cases as hub tests | `apps/hub/test` | R8b |

**QA:** all ten rows of §3.7a by hand against a sheet of expected rupees. Then 3 + 4 go to `main` in one PR.

### Phase 5. Clean-up, then STOP 1

| # | Task | Tests |
|---|---|---|
| 5.1 | Row C-1; `ArchiveCustomer`: fold, erase, refusals, confirm screen | R14 |
| 5.2 | QA: one busy evening, 5 riders, 40 orders, hub restarted in the middle, day close | the kit |
| 5.3 | M1 – M7 in full on two phones, one of them cheap | status file |
| 5.4 | The owner's dry run (§12.1), and one page: how to install, what riders and cashiers do on day one, how to go back to the paper slip | – |

### Phase 6. Where is he?

| # | Task | Tests |
|---|---|---|
| 6.0 | Owner's OK on pictures C. Rows S-1 (rest), T-1, W-1 | – |
| 6.1 | Migration (c), track upload, live position, sweep | R19, R22 |
| 6.2 | Trail and stops, pure | R20 |
| 6.3 | Settings with the restaurant's point; the notice to the rider | R21 |
| 6.4 | GPS in the app: only during a trip, honest gaps | Gradle, M9, M10 |
| 6.5 | `map install`, the map route, header | R27 |
| 6.6 | Board map, Find line, Rider trips | client, `12r-map.spec.ts` |

### Phase 7. Online, then STOP 2

| # | Task | Tests |
|---|---|---|
| 7.0 | Rows O-1, Y-1; foundation §3 by a version bump the owner sees | – |
| 7.1 | Sealing, the same test vectors in Kotlin and TypeScript | R24 |
| 7.2 | Cloud mailbox, memory only | R25 |
| 7.3 | Hub worker with its five calls | R23 |
| 7.4 | The relay path in the app; `rider_online_enabled` | Gradle, R25 |
| 7.5 | An attack on it by a fresh reviewer: what can a stranger with the cloud's address do? | R23, R24 |
| 7.6 | A cloud release (the owner's word), then M8, M11, M12 | status file |

## 4. When the owner is needed

| When | What | How long it blocks |
|---|---|---|
| **Now, no hurry** | Google developer account in the name of whoever sells the POS | Only STOP 1. It may take Google some days |
| During phase 1 | **Pictures A:** pair, PIN, first run, no trip, stop, what happened, stops, finished, card; the bag question at the counter | Phase 2's screens |
| End of phase 2 | An Android phone for 20 minutes on the same Wi-Fi as the test hub | – |
| During phase 2 | **Pictures B:** how did they pay, picture, rider's rules; settle; return; manager's card; To verify | Phase 3's and 4's screens |
| STOP 1 | A second, cheap phone; one dry run; the decision to install | Everything in the restaurant |
| During phase 5 | **Pictures C:** location notice, map, Rider trips | Phase 6's screens |
| Phase 6 | The restaurant's exact point on the map | Tracking |
| STOP 2 | The decision to switch tracking and online on | – |

Hub work goes on while pictures wait. The lead draws them on the delivery canvas from the four rider screens that are already there.

## 5. Decisions

**Decision 1 is answered (owner, 2026-12-29): yes.** No CI while working; the full CI once, on the PR lane → `main`. Work at full pace in parallel lanes.

1. **CI and route like 08e and 02q (owner's rule of 2026-12-28 is written for 08e only):** this lane's pushes start no CI; one PR lane → `main` per phase with one full CI; not through `module-02b-tk`, which is 97 commits behind. *Lead's recommendation: yes.* Without it: full CI at every push, and the longer route.
2. **Where QA runs:** the QA server is busy with 08e. Decided before phase 1 is READY FOR QA: a second kit on it, or the laptop.

Not ours, but it stops every merge into `main`: `gate` was red there twice on 2026-12-29, by browser tests outside delivery (Parking "New car order" in the later run; a tablet banner in the earlier one, of which only the first failed job was read). It is re-run once at our first PR, and reported to the lane that owns it if it stays.
